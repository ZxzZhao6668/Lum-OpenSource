import { onScopeDispose, ref, watch, type Ref } from "vue";
import { shotStamp } from "@lum/node-shot-script/shotDirection";
import useWorkspaceFiles, { type TextSnapshot } from "@/lib/workspaceFiles";
import type { Chapter } from "./useWritingProject";
import { looksLikeOutline, writingHost } from "./writingImport";
import { actions, type WritingRecovery } from "./writingAi";

export const noteLabels = {
  plot: "剧情", world: "世界观", character: "人物", scene: "场景", environment: "环境",
  prop: "道具", style: "风格", memory: "记忆", clue: "伏笔", event: "事件", relation: "关系",
};
export type NoteKind = keyof typeof noteLabels;
export interface StudioNote {
  id: string;
  kind: NoteKind;
  title: string;
  body: string;
  chapterId?: string;
  from?: string;
  to?: string;
  resolvedAt?: string;
}
export interface WritingTurn {
  target: string;
  question: string;
  answer: string;
}
type RecoveryEntry = { target: string; data: WritingRecovery };
export interface WritingStudio {
  version: 1;
  bookId: string;
  outline: string;
  outlineApproval?: string;
  settingsApproval?: string;
  shootingScripts?: Record<string, { text: string; source: string }>;
  notes: StudioNote[];
  emotion: { chapterId: string; value: number }[];
  versions: { key: string; at: number; label: string; text: string }[];
  chats: WritingTurn[];
  recoveries?: RecoveryEntry[];
}
const maxBytes = 20 * 1024 ** 2;
const recoveryBytes = 2 * 1024 ** 2;

export function textStamp(text: string) {
  return shotStamp([text]);
}

function validScriptData(studio: WritingStudio) {
  const stamp = (value: unknown) => typeof value === "string" && value.length <= 64;
  if (studio.outlineApproval !== undefined && !stamp(studio.outlineApproval)) return false;
  if (studio.settingsApproval !== undefined && !stamp(studio.settingsApproval)) return false;
  const scripts = studio.shootingScripts;
  return scripts === undefined || (!!scripts && typeof scripts === "object" && !Array.isArray(scripts)
    && Object.entries(scripts).every(([chapterId, row]) => chapterId.trim() && row && !Array.isArray(row)
      && typeof row.text === "string" && stamp(row.source)));
}

function validRecovery(item: RecoveryEntry, bookId: string) {
  const data = item?.data;
  if (!data || typeof item.target !== "string" || !data.id || typeof data.id !== "string"
    || typeof data.mode !== "string" || !Object.hasOwn(actions, data.mode)
    || typeof data.question !== "string" || typeof data.partial !== "string" || typeof data.source !== "string"
    || !Number.isSafeInteger(data.start) || !Number.isSafeInteger(data.end) || data.start < 0 || data.end < data.start
    || !Number.isFinite(data.at)) return false;
  try {
    const key = JSON.parse(item.target);
    return Array.isArray(key) && key.length === 2 && key[0] === bookId && typeof key[1] === "string";
  } catch { return false; }
}

// 仅保留每个编辑目标最近一次中断，按完整条目限量，避免截断后误作可恢复的选段。
function recentRecoveries(entries: RecoveryEntry[], budget = recoveryBytes) {
  const result: RecoveryEntry[] = [];
  for (const item of entries) {
    if (result.length >= 12) break;
    if (result.some(row => row.target === item.target)) continue;
    const bytes = new Blob([JSON.stringify(item)]).size + 1;
    if (bytes > budget) continue;
    result.push(item);
    budget -= bytes;
  }
  return result;
}
function empty(bookId: string): WritingStudio {
  return { bookId, version: 1, outline: "", shootingScripts: Object.create(null), notes: [], versions: [], chats: [], emotion: [] };
}
function decode(text: string, id: string): WritingStudio {
  const data: WritingStudio = JSON.parse(text);
  const strings = (...items: unknown[]) => items.every(item => typeof item === "string");
  if (!data || data.version !== 1 || data.bookId !== id || !strings(data.outline) || !validScriptData(data)
    || !Array.isArray(data.notes) || new Set(data.notes.map(n => n.id)).size !== data.notes.length
    || !data.notes.every(n => n?.id && strings(n.id, n.title, n.body, n.kind) && Object.hasOwn(noteLabels, n.kind)
      && [n.chapterId, n.from, n.to, n.resolvedAt].every(v => v === undefined || typeof v === "string"))
    || !Array.isArray(data.versions) || !data.versions.every(v => v && strings(v.key, v.label, v.text) && Number.isFinite(v.at))
    || !Array.isArray(data.emotion) || !data.emotion.every(e => e && strings(e.chapterId) && Number.isFinite(e.value))
    || !Array.isArray(data.chats) || !data.chats.every(c => c && strings(c.target, c.question, c.answer))) {
    throw Error("编剧资料格式不匹配，已保留原文件。");
  }
  // 旧项目没有拍摄稿。按分集 ID 独立存取，保留暂未加载或已归档分集的稿件。
  data.shootingScripts = Object.assign(Object.create(null), data.shootingScripts);
  // 可选恢复记录损坏时不阻止打开原稿和历史版本。
  if (data.recoveries !== undefined) {
    data.recoveries = Array.isArray(data.recoveries)
      ? recentRecoveries(data.recoveries.filter(item => validRecovery(item, id)).sort((a, b) => b.data.at - a.data.at))
      : [];
  }
  return data;
}

export function useWritingStudio(directory: string, book: Ref<string>) {
  const files = useWorkspaceFiles(directory);
  const studio = ref(empty(""));
  const recoveryWarning = ref("");
  const ready = ref(false), dirty = ref(false), issue = ref(""), saving = ref(false);
  let snapshot: TextSnapshot | undefined;
  let timer: number | undefined, pending: Promise<void> | undefined;
  let revision = 0, epoch = 0, path = "";
  const scope = new AbortController();
  async function load(discardChanges = false) {
    const id = book.value;
    if (writingHost && !id) return;
    const request = ++epoch;
    if (!discardChanges && (dirty.value || saving.value)) {
      try { await flush(); }
      catch {
        ready.value = false;
        issue.value = "前一稿的编剧资料未保存，请先备份后重试。";
        return;
      }
      if (request !== epoch) return;
    }
    const canReturn = ready.value && studio.value.bookId === id;
    ready.value = false;
    issue.value = "";
    recoveryWarning.value = "";
    try {
      const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(id));
      const suffix = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("");
      const name = "writingStudio" + (id ? suffix : "Local") + ".json";
      const { signal } = scope;
      const exists = (await files.list("", signal)).entries.some(item => item.name === name);
      const saved = exists ? await files.readTextSnapshot(name, { maxBytes, signal }) : undefined;
      if (request !== epoch || signal.aborted) return;
      // 文件读完且通过完整校验后才替换内存稿。读取失败时仍可重试保存或导出原资料。
      const next = saved ? decode(saved.text, id) : empty(id);
      studio.value = next;
      path = name;
      snapshot = saved;
      dirty.value = false;
      ready.value = true;
    } catch (error) {
      if (request === epoch && !scope.signal.aborted) {
        ready.value = canReturn;
        issue.value = "编剧资料未载入，现有内容已保留。请重试或检查文件格式。";
      }
    }
  }
  async function persist() {
    saving.value = true;
    try {
      while (dirty.value && ready.value) {
        const mark = revision;
        if (!validScriptData(studio.value)) throw Error("拍摄稿或确认记录格式无效。");
        let text = JSON.stringify(studio.value);
        if (studio.value.recoveries?.length && new Blob([text]).size > maxBytes) {
          // 临时草稿不能占用正式稿、对话及版本的存储额度。
          const base = JSON.stringify({ ...studio.value, recoveries: [] });
          const available = maxBytes - new Blob([base]).size;
          const recoveries = recentRecoveries(studio.value.recoveries, available);
          text = JSON.stringify({ ...studio.value, recoveries: recoveries.length ? recoveries : undefined });
          recoveryWarning.value = "编剧资料接近容量上限，部分中断草稿仅保留在当前窗口。";
        }
        if (new Blob([text]).size > maxBytes) throw Error("编剧资料超过 20 MB，请缩短内容后重试。");
        if (snapshot) {
          const version = await files.writeTextSnapshot(path, text, snapshot);
          snapshot = { ...snapshot, revision: version, text };
        } else {
          await files.write(path, text, true);
          const saved = await files.readTextSnapshot(path, { maxBytes });
          if (saved.text !== text) throw Error("资料已被其他窗口修改。");
          snapshot = saved;
        }
        dirty.value = mark !== revision;
        issue.value = "";
      }
    } catch (error) {
      issue.value = error instanceof Error && error.message.includes("20 MB") ? error.message : "编剧资料未能保存，请导出备份后重试或重新载入。";
      throw Error(issue.value);
    } finally { saving.value = false; }
  }
  function flush(): Promise<void> {
    clearTimeout(timer);
    if (pending) return pending;
    if (!dirty.value) return Promise.resolve();
    if (!ready.value) return Promise.reject(Error(issue.value || "编剧资料正在重新载入，尚有未保存的修改。"));
    return pending = persist().finally(() => { pending = undefined; });
  }
  watch(studio, () => {
    if (!ready.value) return;
    revision++;
    dirty.value = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => void flush().catch(() => {}), 550);
  }, { deep: true, flush: "sync" });
  watch(book, () => void load(), { immediate: true, flush: "sync" });
  onScopeDispose(() => { scope.abort(); clearTimeout(timer); });

  function preserve(key: string, text: string, label: string) {
    const list = studio.value.versions;
    if (!ready.value || !text.trim() || list.find(item => item.key === key)?.text === text) return;
    list.unshift({ key, text, label, at: Date.now() });
    let length = 0;
    const excess = list.findIndex((v, i) => (length += v.text.length) > 2500000 || i >= 120);
    if (excess > 0) list.splice(excess);
  }
  function addTurn(target: string, question: string, answer: string) {
    const list = studio.value.chats;
    list.push({ target, question, answer });
    let length = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      length += list[i]!.question.length + list[i]!.answer.length;
      if (length > 1500000 || list.length - i > 180) { list.splice(0, i + 1); break; }
    }
  }
  function saveRecovery(target: string, id: string, data?: WritingRecovery) {
    const current = studio.value;
    if (!ready.value || scope.signal.aborted || current.bookId !== book.value) return;
    const list = current.recoveries ?? [];
    const previous = list.find(item => item.target === target);
    if (!data) {
      if (previous?.data.id !== id) return;
      current.recoveries = list.filter(item => item.target !== target);
    } else {
      const entry = { target, data: { ...data } };
      if (data.id !== id || !validRecovery(entry, current.bookId) || previous && previous.data.at > data.at) return;
      const next = recentRecoveries([entry, ...list.filter(item => item.target !== target)]);
      if (next[0] !== entry) recoveryWarning.value = "中断草稿超过 2 MB，仅保留在当前窗口，请及时复制。";
      current.recoveries = next;
    }
    // 回调本身已节流。避免持续输入使常规防抖一直推迟写盘。
    void flush().catch(() => {});
  }
  async function verifyStudio() {
    await flush();
    if (!ready.value || !snapshot) throw Error("请先保存编剧资料后再送入制作。");
    const previous = snapshot.revision;
    const latest = await files.readTextSnapshot(path, { maxBytes, signal: scope.signal });
    if (!ready.value || dirty.value || saving.value || snapshot.revision !== previous) {
      throw Error("编剧资料正在变动，请稍后再试。");
    }
    if (latest.revision !== previous) {
      issue.value = "编剧资料已在其他窗口更新，请重新载入并核对。";
      throw Error(issue.value);
    }
  }
  async function reload() {
    if (saving.value || pending) return;
    clearTimeout(timer);
    await load(true);
  }
  return { studio, ready, dirty, issue, saving, flush, reload, verifyStudio, preserve, addTurn, saveRecovery, recoveryWarning };
}

export function writingContext(studio: WritingStudio, chapters: Chapter[], currentId: string, skip = "") {
  const index = chapters.findIndex(c => c.id === currentId);
  const recent = index > 0 ? chapters.slice(Math.max(0, index - 3), index)
    .filter(c => (c.text.trim() || c.outline.trim()) && !looksLikeOutline(c.text, c.title)) : [];
  const positions = new Map(chapters.map((chapter,i) => [chapter.id, i]));
  const available = (id: string) => (positions.get(id) ?? Infinity) <= index;
  const refs = studio.notes.filter(n => n.id !== skip && n.body.trim() && (!n.chapterId || available(n.chapterId)));
  // 本集、全剧、由近及远的前集。未到的剧情和回收信息不提前注入本集。
  const rank = (note: StudioNote) => note.chapterId === currentId ? -2 : !note.chapterId ? -1 : index - positions.get(note.chapterId)!;
  refs.sort((a,b) => rank(a) - rank(b));
  const summary = (note: StudioNote) => {
    const episode = chapters.find(c => c.id === note.chapterId)?.title;
    const details = [episode, note.from, note.to, note.resolvedAt && available(note.resolvedAt) && "已回收"].filter(Boolean).join(" · ");
    return [noteLabels[note.kind], note.title, details, note.body.slice(0, 1300)].filter(Boolean).join(" / ");
  };
  return [
    skip === "outline" || !studio.outline.trim() ? "" : "全剧大纲\n" + studio.outline.slice(0, 6500),
    recent.length ? "前集衔接\n" + recent.map(c => c.title + "\n" + (c.outline || c.text.slice(-900)).slice(0, 1300)).join("\n") : "",
    refs.length ? "项目设定与记忆\n" + refs.map(summary).join("\n").slice(0, 21000) : "",
  ].filter(Boolean).join("\n\n");
}
