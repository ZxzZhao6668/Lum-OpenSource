import { onScopeDispose, ref, shallowRef, type Ref } from "vue";
import useWorkspaceFiles, { type TextSnapshot } from "@/lib/workspaceFiles";
import { directionArt, directionMaxBytes, directionPath, directionText, emptyDirection, emptyTaste, readDirection, readTaste,
  type Direction, type Taste } from "@lum/node-shared/filmDirection";
import { personalKey } from "./visualLooks";

export function useDirectionProject(directory: string, visible: Ref<boolean>) {
  const files = useWorkspaceFiles(directory);
  const saved = shallowRef(emptyDirection());
  const personal = shallowRef(emptyTaste());
  const failure = ref(""), personalFailure = ref("");
  const controller = new AbortController();
  const { signal } = controller;
  let snapshot: TextSnapshot | undefined;
  let personalSource: string | null;
  let opening: Promise<void> | undefined;

  function loadPersonal() {
    try {
      personalSource = localStorage.getItem(personalKey);
      personal.value = personalSource === null ? emptyTaste() : readTaste(JSON.parse(personalSource));
      personalFailure.value = "";
    } catch {
      personal.value = emptyTaste();
      personalFailure.value = "无法读取本机个人偏好，仍可使用项目偏好。";
    }
  }
  async function read() {
    loadPersonal();
    try {
      const exists = (await files.list("", signal)).entries.some(file => file.name === directionPath);
      const next = exists ? await files.readTextSnapshot(directionPath, {maxBytes: directionMaxBytes, signal}) : undefined;
      signal.throwIfAborted();
      saved.value = next ? readDirection(next.text) : emptyDirection();
      snapshot = next;
      failure.value = "";
    } catch {
      failure.value = "无法读取项目视觉设定。请检查 filmDirection.json，原文件不会被覆盖。";
      saved.value = emptyDirection();
    }
  }
  function reload() {
    return opening ??= read().finally(() => { opening = undefined; });
  }
  async function write(next: Direction) {
    if (failure.value) throw Error(failure.value);
    const text = JSON.stringify(next, null, 2);
    const checked = readDirection(text);
    if (new TextEncoder().encode(text).length > directionMaxBytes) throw Error("项目视觉设定超过 2 MB，请精简内容。");
    try {
      if (snapshot) {
        const revision = await files.writeTextSnapshot(directionPath, text, snapshot);
        snapshot = { ...snapshot, text, revision };
      } else {
        await files.writeJson(directionPath, next, true);
        const created = await files.readTextSnapshot(directionPath, {maxBytes: directionMaxBytes, signal});
        if (JSON.stringify(readDirection(created.text)) !== JSON.stringify(checked)) throw Error();
        snapshot = created;
      }
    } catch { throw Error("视觉设定保存失败。文件可能已被其他窗口修改，请保留本次编辑并重新打开。"); }
    signal.throwIfAborted();
    saved.value = checked;
  }
  function writePersonal(value: Taste) {
    if (personalFailure.value) throw Error(personalFailure.value);
    try {
      if (localStorage.getItem(personalKey) !== personalSource) throw Error();
      const next = readTaste(value);
      const serialized = JSON.stringify(next);
      localStorage.setItem(personalKey, serialized);
      personalSource = serialized;
      personal.value = next;
    } catch { throw Error("本机偏好保存失败，请检查浏览器存储或重新打开以获取其他窗口的修改。"); }
  }
  window.addEventListener("focus", () => { if (!visible.value) void reload(); }, {signal});
  window.addEventListener("storage", e => { if (!visible.value && e.key === personalKey) loadPersonal(); }, {signal});
  onScopeDispose(() => controller.abort());
  void reload();
  return { saved, personal, reload, write, writePersonal, failure, personalFailure,
    art: (target?: string) => directionArt(saved.value, target),
    prompt: (target?: string, limit?: number, skipArt?: boolean, assetOnly?: "scene" | "character") => directionText(saved.value, target, personal.value, limit, skipArt, assetOnly) };
}
