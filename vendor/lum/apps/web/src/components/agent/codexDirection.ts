import { ref, watch } from "vue";
import { castForPrompt, filmMemoryMaxBytes, filmMemoryPath, parseFilmMemory } from "@lum/node-shared/filmMemory";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { RevisionCanvas, RevisionRow } from "./canvasRevision";
import type { AgentAttachment } from "./types";
import { collectCodexShots } from "./codexShotContext";
import { isVisionPath, prepareCodexVision, type VisionSource } from "./codexVision";

type Decision = { key: string; nodeId: string; label: string; text: string };
const clean = (value: string) => value.replace(/data:[^,\s]+;base64,[\w+/=]+/gi, "[已略去媒体]")
  .replace(/https?:\/\/\S+/gi, "[链接]").replace(/(?:sk-|Bearer\s+)[\w.-]{12,}/gi, "[已隐藏]").trim();

export function useDirectionHistory(session: () => string | undefined) {
  const decisions = ref<Decision[]>([]);
  // 会话名中的前 64 位是包含项目、画布和文件身份的散列。新画布即便重名也不会复用。
  const storageKey = () => {
    const hash = /^codex-([a-f0-9]{64})(?:-[a-f0-9]{32})?\.jsonl$/.exec(session() ?? "")?.[1];
    return hash && "lum:codexDirections:v1:" + hash;
  };
  watch(storageKey, key => {
    decisions.value = [];
    if (!key) return;
    try {
      const rows = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(rows)) decisions.value = rows.filter(item => item && [item.nodeId, item.key, item.text, item.label].every(v => typeof v === "string")).slice(0, 12);
    } catch { /* 本地记录不可用时仍可审片。 */ }
  }, { immediate: true, flush: "sync" });
  function save(items: Decision[]) {
    decisions.value = items;
    const key = storageKey();
    if (key) try { localStorage.setItem(key, JSON.stringify(items)); } catch { /* 当前页继续使用。 */ }
  }
  function remember(row: RevisionRow) {
    if (row.status !== "done" || row.generation || row.after === undefined) return;
    const { key, nodeId } = row;
    const item = { key, nodeId, label: clean(row.target + " · " + row.change).slice(0, 120), text: clean(row.after).slice(0, 450) || "清空内容" };
    save([item, ...decisions.value.filter(previous => previous.key !== key)].slice(0, 12));
  }
  function summarize(ids: string[]) {
    return decisions.value.filter(item => ids.includes(item.nodeId)).map(item => item.label + "：" + item.text).join("\n").slice(0, 4000);
  }
  return { decisions, remember, summarize, forget: (key: string) => save(decisions.value.filter(item => item.key !== key)) };
}

async function castImages(directory: string, prompt: string, sources: VisionSource[], signal: AbortSignal) {
  try {
    const raw = await useWorkspaceFiles(directory).readText(filmMemoryPath, filmMemoryMaxBytes, signal);
    const book = parseFilmMemory(raw);
    if (!book.enabled || !book.media) return;
    for (const entry of castForPrompt(book, prompt).filter(item => item.image).slice(0, 3)) {
      const path = entry.image?.path;
      if (isVisionPath(path, "image") && !sources.some(item => item.path === path)) {
        sources.push({ nodeId: ("cast:" + entry.id).slice(0, 256), label: entry.name, kind: "image", role: "导演手册定妆参考", path });
      }
    }
  } catch { signal.throwIfAborted(); }
}

export async function prepareDirection(input: {
  directory: string; canvas: RevisionCanvas; ids: string[]; prompt: string; review: boolean; includeImages: boolean;
  attachments?: AgentAttachment[];
  signal: AbortSignal; progress: (text: string) => void; current: () => boolean; tasks: string; decisions: string;
}) {
  const { directory, canvas, ids, prompt, review, includeImages, attachments = [], signal, progress, current, decisions } = input;
  if (attachments.length && !includeImages) throw new Error("请开启「附带相关画面」后再分析图片或视频，或移除附件。");
  const tasks = clean(input.tasks).slice(0, 4000);
  const shots = ids.length ? await collectCodexShots(canvas, ids, prompt, signal) : undefined;
  const verify = () => {
    signal.throwIfAborted();
    if (!current() || (shots && !shots.valid())) throw new Error("会话、镜头或素材已变化，请核对后重新发送。");
  };
  verify();
  const text = clean(shots?.text ?? "").slice(0, 16000);
  const sources = shots?.sources ?? [];
  if (includeImages && sources.length) await castImages(directory, prompt + "\n" + text, sources, signal);
  verify();
  const { images, notes } = includeImages && (sources.length || attachments.length)
    ? await prepareCodexVision(directory, sources, signal, progress, review, attachments) : { images: [], notes: [] as string[] };
  verify();
  if (!includeImages && sources.length) notes.push("本轮已关闭画面输入，仅参考文字。");
  if (review) {
    const primary = sources.filter(item => ["选中或引用", "当前镜头视频", "当前镜头分镜"].includes(item.role ?? ""));
    const videos = primary.filter(item => item.kind === "video");
    const required = videos.length ? videos : primary;
    if (!required.length || !required.some(item => images.some(image => image.nodeId === item.nodeId))) {
      throw new Error(notes[0] || "没有读到本镜画面。请选中或 @ 有成片的图片、视频节点，再进行审片。");
    }
  }
  const targets = (shots?.targets ?? []).filter(id => /^(node|shot):.+$/.test(id) && id.length <= 300).slice(0, 24);
  const context = text || images.length || tasks || decisions || notes.length || targets.length
    ? { review, text, tasks, decisions, images, targets, notes: notes.slice(0, 24).map(note => clean(note).slice(0, 400)) } : undefined;
  return { context, verify };
}
