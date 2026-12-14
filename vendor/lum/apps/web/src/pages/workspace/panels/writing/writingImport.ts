import { embeddedHostOrigin } from "@/lib/embeddedProject";
import type { Chapter, Draft } from "./useWritingProject";

export const writingHost = embeddedHostOrigin();
export type ProjectChoice = { id: string; name: string; kind: "novel" | "script" };
type BookCommand = { action: "list" } | { action: "open"; projectId: string } | { action: "create"; name: string; kind: ProjectChoice["kind"] }
  | { action: "verify"; token: string; chapterId: string }
  | { action: "save"; token: string; chapters: Chapter[] };
type BookReply = { projects: ProjectChoice[]; linked?: string; projectId: string; name: string; token: string; chapters: Chapter[]; saved?: boolean; current?: boolean };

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
      reject(Error("未收到项目的保存回应。请检查连接，保留未保存的内容后刷新整个页面。"));
    }, command.action === "list" ? 8000 : 20000);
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
