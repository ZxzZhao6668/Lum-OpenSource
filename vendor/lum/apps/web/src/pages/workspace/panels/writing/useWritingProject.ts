import { computed, onScopeDispose, ref, watch } from "vue";
import axios from "axios";
import useWorkspaceFiles, { type TextSnapshot } from "@/lib/workspaceFiles";

import { requestBook, writingHost, type ProjectChoice } from "./writingImport";

export type Chapter = { id: string; title: string; outline: string; text: string };
export type Draft = Omit<Chapter, "id">;
const path = "writingDrafts.json";
const maxBytes = 20 * 1024 ** 2;
const createChapter = (draft: Draft): Chapter => ({ ...draft, id: crypto.randomUUID() });

function decode(source: string): Chapter[] {
  const book = JSON.parse(source);
  const ids = new Set<string>();
  if (book?.version !== 1 || !Array.isArray(book.chapters) || !book.chapters.length) throw Error();
  for (const row of book.chapters) {
    if (typeof row?.id !== "string" || !/^[a-f0-9-]{36}$/i.test(row.id) || ids.has(row.id)
      || typeof row.title !== "string" || typeof row.outline !== "string" || typeof row.text !== "string") throw Error();
    ids.add(row.id);
  }
  return book.chapters;
}

function serialize(chapters: Chapter[]) {
  const text = JSON.stringify({ version: 1, chapters });
  if (new Blob([text]).size > maxBytes) throw Error("本项目稿件超过 20 MB，请缩短正文或分项目保存。");
  return text;
}

export function useWritingProject(directory: string) {
  const files = useWorkspaceFiles(directory);
  const lifetime = new AbortController();
  const chapters = ref<Chapter[]>([]);
  const currentId = ref("");
  const current = computed(() => chapters.value.find(row => row.id === currentId.value) ?? chapters.value[0]);
  const loading = ref(false), saving = ref(false), dirty = ref(false);
  const problem = ref(""), conflict = ref(false);
  const choices = ref<ProjectChoice[]>([]);
  const choosing = ref(false), bookName = ref(""), bookId = ref("");
  const preference = "lum:writing:" + directory;
  let token = "";
  let initialEpisode = new URLSearchParams(location.search).get("episode");
  const savedRows = new Map<string, Chapter>();
  function remember(key: string, value: string) {
    try { localStorage.setItem(key, value); } catch { /* 当前会话仍能正常编辑。 */ }
  }
  function recall(key: string) {
    try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
  }
  watch(currentId, id => { if (id) remember(preference + ":" + bookId.value, id); });
  let snapshot: TextSnapshot | undefined;
  let timer: number | undefined, pending: Promise<void> | undefined;
  let edit = 0;

  function accept(rows: Chapter[], id = "") {
    const selected = initialEpisode ?? (bookId.value !== id || !currentId.value ? recall(preference + ":" + id) : currentId.value);
    initialEpisode = null;
    bookId.value = id;
    currentId.value = selected;
    chapters.value = rows;
    currentId.value = current.value!.id;
    dirty.value = conflict.value = choosing.value = false;
    problem.value = "";
  }

  async function openBook(choice: { projectId: string } | { name: string; kind: ProjectChoice["kind"] }) {
    const data = await requestBook("projectId" in choice ? { action: "open", ...choice } : { action: "create", ...choice }, lifetime.signal);
    lifetime.signal.throwIfAborted();
    token = data.token;
    savedRows.clear();
    for (const row of data.chapters) savedRows.set(row.id, { ...row });
    bookName.value = data.name;
    remember(preference, data.projectId);
    accept(data.chapters, data.projectId);
  }

  async function choose(choice?: Parameters<typeof openBook>[0]) {
    if (loading.value || dirty.value || saving.value) return;
    loading.value = true;
    choosing.value = true;
    problem.value = "";
    try {
      if (choice) await openBook(choice);
      else choices.value = (await requestBook({ action: "list" }, lifetime.signal)).projects;
    } catch (error) { problem.value = error instanceof Error ? error.message : "写作项目暂时不可用"; }
    finally { loading.value = false; }
  }

  async function load() {
    if (loading.value || saving.value) return;
    clearTimeout(timer);
    loading.value = true;
    const { signal } = lifetime;
    try {
      if (writingHost) {
        if (bookId.value) return await openBook({ projectId: bookId.value });
        const { projects, linked } = await requestBook({ action: "list" }, signal);
        choices.value = projects;
        const projectId = linked || recall(preference);
        if (projectId && projects.some(item => item.id === projectId)) await openBook({ projectId });
        else choosing.value = true;
        return;
      }
      // 直接打开独立画布服务时没有首页宿主，文稿保存在当前工作区。
      const exists = (await files.list("", signal)).entries.some(item => item.name.toLowerCase() === path.toLowerCase());
      const next = exists ? await files.readTextSnapshot(path, { maxBytes, signal }) : undefined;
      signal.throwIfAborted();
      const rows = next ? decode(next.text) : [createChapter({ title: "第 1 集", text: "", outline: "" })];
      if (next?.revision !== snapshot?.revision || !chapters.value.length || dirty.value) accept(rows);
      problem.value = "";
      snapshot = next;
    } catch (error) {
      if (signal.aborted) return;
      if (writingHost && !current.value) choosing.value = true;
      problem.value = writingHost && error instanceof Error ? error.message : "无法读取工作区文稿，请检查项目文件。原稿已保留。";
    } finally { loading.value = false; }
  }

  function append(drafts: Draft[], replaceBlank = false) {
    if (!drafts.length || loading.value) return;
    const added = drafts.map(createChapter);
    const empty = replaceBlank && !writingHost && !snapshot && !dirty.value && !saving.value && chapters.value.length === 1;
    const next = empty ? added : [...chapters.value, ...added];
    if (!writingHost) serialize(next);
    chapters.value = next;
    currentId.value = added[0]!.id;
  }

  async function saveChanges() {
    saving.value = true;
    try {
      while (dirty.value && !lifetime.signal.aborted) {
        const version = edit;
        if (writingHost) {
          // 连续写长篇时仅传输已修改章节，保存期间的新输入将进入下一轮。
          const changes = chapters.value.filter(row => {
            const old = savedRows.get(row.id);
            return !old || old.text !== row.text || old.title !== row.title || old.outline !== row.outline;
          }).map(row => ({ ...row }));
          if (changes.length) {
            const { saved } = await requestBook({ action: "save", token, chapters: changes }, lifetime.signal);
            if (!saved) throw Error("尚未确认保存，请重试。");
            for (const row of changes) savedRows.set(row.id, row);
          }
        } else {
          const text = serialize(chapters.value);
          if (snapshot) {
            const revision = await files.writeTextSnapshot(path, text, snapshot);
            snapshot = { ...snapshot, revision, text };
          } else {
            await files.write(path, text, true);
            const created = await files.readTextSnapshot(path, { maxBytes });
            if (created.text !== text) { conflict.value = true; throw Error(); }
            snapshot = created;
          }
        }
        dirty.value = edit !== version;
        problem.value = "";
      }
    } catch (error) {
      if ((error instanceof Error && error.name === "WritingConflict") || (axios.isAxiosError(error) && error.response?.status === 409)) conflict.value = true;
      problem.value = conflict.value ? "其他窗口已修改文稿。请先下载本次编辑，再重新载入。"
        : error instanceof Error && !axios.isAxiosError(error) && error.message || "写作保存失败，已保留编辑内容，请重试。";
      throw Error(problem.value);
    } finally { saving.value = false; }
  }
  function flushSave(): Promise<void> {
    clearTimeout(timer);
    if (pending) return pending;
    if (!dirty.value) return Promise.resolve();
    if (conflict.value) return Promise.reject(Error(problem.value));
    return pending = saveChanges().finally(() => { pending = undefined; });
  }
  async function verifyChapter(row: Chapter) {
    await flushSave();
    const { signal } = lifetime;
    const latest = writingHost
      ? (await requestBook({ action: "verify", token, chapterId: row.id }, signal)).current
      : (await files.readTextSnapshot(path, { maxBytes, signal })).revision === snapshot?.revision;
    signal.throwIfAborted();
    if (dirty.value || loading.value || saving.value || current.value !== row) throw Error("稿件正在变动，请稍后重新送入。");
    if (!latest) {
      await load();
      throw Error(problem.value || "稿件已在其他窗口更新。请核对最新内容后重新送入。");
    }
  }
  watch(chapters, () => {
    if (loading.value) return;
    edit++;
    dirty.value = true;
    clearTimeout(timer);
    timer = window.setTimeout(() => { void flushSave().catch(() => {}); }, 500);
  }, { deep: true, flush: "sync" });

  window.addEventListener("beforeunload", event => {
    if (!dirty.value) return;
    event.preventDefault();
    event.returnValue = true;
  }, { signal: lifetime.signal });
  onScopeDispose(() => { clearTimeout(timer); lifetime.abort(); });
  void load();
  return { chapters, current, currentId, choosing, choices, choose, bookName, bookId, dirty, saving, loading, problem, conflict, append, flushSave, verifyChapter, load };
}
