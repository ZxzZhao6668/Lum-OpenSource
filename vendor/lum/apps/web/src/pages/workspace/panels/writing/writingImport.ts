import { embeddedHostOrigin } from "@/lib/embeddedProject";
import type { Chapter, Draft } from "./useWritingProject";

export const writingHost = embeddedHostOrigin();
export type ImportDestination = "outline" | "setting" | "script" | "episodeOutline";

// 只看文件名、首个标题和紧随书名的副标题，避免把对白中提到的大纲当作导入目标。
export function looksLikeOutline(text: string, title = ""): boolean {
  const heading = /^(?:全剧|整剧|全季|剧集|短剧|电视剧|电影|小说|剧本)?(?:(?:世界观|人物|角色|背景)(?:设定)?[与及和+&、])?(?:(?:共|全)?[0-9一二三四五六七八九十百两]{1,5}集)?(?:剧情|故事|剧本|分集)?(?:总纲|总?大纲)$/;
  function matches(line: string, named: boolean) {
    if (line.length > 160) return false;
    const value = line.normalize("NFKC").trim().replace(/^#{1,6}\s*/, "").replace(/[*_【】]/g, " ")
      .replace(/[:#\s]+$/, "").replace(/\s*\((?:修订版|初稿|终稿|定稿|第?\d+版)\)$/, "").trim();
    const label = value.replace(/^《[^》]+》[\s:·—-]*/, "");
    if (heading.test(label.replace(/\s/g, ""))) return true;
    if (!named || /[。!?，、“”]|第[0-9一二三四五六七八九十百两]+集/.test(value)) return false;
    return heading.test(value.replace(/^[^:—-]+?[\s:·—-]+/, "").replace(/\s/g, ""));
  }
  if (matches(title.replace(/\.(?:txt|md)$/i, ""), true)) return true;
  const [first = "", second = ""] = text.slice(0, 1200).trimStart().split(/[\r\n]+/, 2);
  if (matches(first, /^#/.test(first))) return true;
  return /^(?:#{1,6}\s*)?[*_]*《[^》]+》[*_]*\s*$/.test(first) && matches(second, false);
}

export type ProjectChoice = { id: string; name: string; kind: "novel" | "script" };
export type ArchivedChapter = { id: string; title: string; at: number };
type BookCommand = { action: "list" } | { action: "open"; projectId: string } | { action: "create"; name: string; kind: ProjectChoice["kind"] }
  | { action: "verify" | "archive" | "restore"; token: string; chapterId: string }
  | { action: "split"; token: string; chapterId: string; parts: Omit<Chapter, "outline">[] }
  | { action: "save"; token: string; chapters: Chapter[] };
type BookReply = { projects: ProjectChoice[]; linked?: string; projectId: string; name: string; token: string; chapters: Chapter[]; archived?: ArchivedChapter[]; saved?: boolean; current?: boolean };

export function requestBook(command: BookCommand, signal: AbortSignal): Promise<BookReply> {
  signal.throwIfAborted();
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const listener = new AbortController();
    const clear = () => {
      window.clearTimeout(timeout);
      listener.abort();
      signal.removeEventListener("abort", cancel);
    };
    const cancel = () => { clear(); reject(signal.reason); };
    const timeout = window.setTimeout(() => {
      clear();
      if (command.action === "split") {
        reject(Object.assign(Error("未收到拆分结果，请重新载入后检查目录。"), { name: "UnknownSplitStatus" }));
        return;
      }
      if (command.action === "archive" || command.action === "restore") {
        reject(Object.assign(Error("未收到回收站操作结果，请重新载入后检查目录。"), { name: "WritingConflict" }));
        return;
      }
      reject(Error("未收到项目的保存回应。请检查连接，保留未保存的内容后刷新整个页面。"));
    }, command.action === "list" ? 8000 : command.action === "split" ? 120000 : 20000);
    signal.addEventListener("abort", cancel, { once: true });
    window.addEventListener("message", event => {
      const data = event.data;
      if (event.origin !== writingHost || event.source !== window.parent || data?.id !== id || data.type !== "lum:writingReply") return;
      clear();
      if (typeof data.problem === "string") {
        const error = Error(data.problem);
        if (data.conflict) error.name = "WritingConflict";
        reject(error);
      } else resolve(data);
    }, { signal: listener.signal });
    window.parent.postMessage({ type: "lum:writingBook", id, ...command }, writingHost);
  });
}

export async function readLocalDraft(file: File): Promise<Draft> {
  if (!/\.(txt|md)$/i.test(file.name) || !file.size || file.size > 20 * 1024 ** 2) {
    throw Error("请选择非空且不超过 20 MB 的 TXT 或 Markdown 文稿。");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? "utf-16le" : bytes[0] === 254 && bytes[1] === 255 ? "utf-16be" : "utf-8";
  let text: string;
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { text = new TextDecoder("gb18030", { fatal: true }).decode(bytes); }
  if (!text.trim() || text.includes("\0")) throw Error("所选文稿没有可读的正文。");
  return { title: file.name.replace(/\.[^.]+$/, ""), text: text.replace(/\r\n?/g, "\n"), outline: "" };
}

export function downloadDraft(title: string, text: string) {
  const link = document.createElement("a");
  link.download = (title.replace(/[<>:"/\\|?*]/g, "_").slice(0, 120) || "写作草稿") + ".txt";
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
