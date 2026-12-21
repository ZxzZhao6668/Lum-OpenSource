import axios from "axios";
import { computed, ref, shallowRef } from "vue";
import useWorkspaceFiles, { boardProjectPath, isStoryboardStoragePath, type TextSnapshot } from "@/lib/workspaceFiles";
import { styleTemplates } from "@lum/node-video-generation/styleTemplates";
import { artPrompt, artStyles, type ArtStyleId } from "@lum/node-shared/artStyle";
import { isStoryDirecting, type StoryDirecting, type DirectingMode } from "./boardDirecting";
import { isBoardFrame, validDirectingVersions, type BoardFrame, type BoardPace } from "./boardTimelineModel";
import { isBoardVideoState, type BoardVideoState } from "./boardVideoModel";

import { validAssetCatalog, type AssetEntry } from "./boardAssetCatalog";
import { isScriptSource, type ScriptSource } from "./boardScriptSync";

export const boardRatios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];
export const boardCustomStyleId = "custom";
export const boardCustomStyleLimit = 4000;
export const boardStyles = [
  ...styleTemplates.map(style => ({ ...style, prompt: artPrompt(style.id) || style.prompt })),
  ...artStyles.filter(style => style.id !== boardCustomStyleId && !styleTemplates.some(item => item.id === style.id))
    .map(({ id, name }) => ({ id, name, prompt: artPrompt(id), image: undefined })),
];

// 单镜或项目的美术设定由 film.append 注入。此时不再叠加作品创建时的旧画风。
export function boardArt(work: Pick<BoardProject, "styleId" | "stylePrompt"> | null, override?: ArtStyleId) {
  const id = override ?? work?.styleId;
  const preset = artStyles.find(style => style.id === id);
  return {
    id, name: preset?.name ?? boardStyles.find(style => style.id === id)?.name ?? id,
    prompt: override ? "" : work?.stylePrompt ?? "",
    follow: !!override || !!preset?.animated,
  };
}
export type BoardArt = ReturnType<typeof boardArt>;

export interface BoardSetupInput {
  title: string;
  synopsis: string;
  kind: "film" | "series";
  ratio: string;
  styleId: string;
  customStyle?: string;
}

export class BoardSaveOutcomeUnknown extends Error {
  constructor(cause: unknown) {
    super("分镜作品的保存结果无法确认，画布已保留本次视频。请重新打开分镜作品，核对采用状态后重试。", { cause });
  }
}

export type BoardProjectChange = () => {
  undo: () => void;
  confirms: (works: readonly BoardProject[]) => boolean;
};

export interface BoardAsset {
  id: string;
  name: string;
  path: string;
  mimeType: string;
  kind?: "character" | "scene" | "prop" | "reference";
}

export type BoardPreviewImageStyle = "follow" | "sketch" | "realistic";

export interface BoardShot {
  id: string;
  name: string;
  prompt: string;
  imagePrompt?: string;
  duration: number;
  frames: { first: string; last: string };
  refs: string[];
  directedAsset?: string;
  segments: BoardFrame[];
  previousTimeline?: { prompt?: string; imagePrompt?: string; segments: BoardFrame[]; pace?: BoardPace; cardRefs?: string[] };
  directorStories?: Partial<Record<DirectingMode, StoryDirecting>>;
  pace?: BoardPace;
  previewImageStyle?: BoardPreviewImageStyle;
  video?: BoardVideoState;
  canvasLink?: { canvasPath: string; nodeId: string };
  mergedFrom?: BoardShot[];
  scriptSource?: ScriptSource;
  scriptAssets?: string[];
}

export interface BoardScene { id: string; name: string; shots: BoardShot[]; transition?: string; openingBlocking?: string }
export interface BoardEpisode { id: string; name: string; scenes: BoardScene[] }
export interface BoardProject extends BoardSetupInput {
  /** 画布片场只存入节点，不写入故事板作品。 */
  canvasStage?: { mode: "normal" | "precise"; guides: Record<string, { path:string; mimeType:string; label:string }> };
  lumStoryboard: true;
  version: 1;
  id: string;
  stylePrompt: string;
  episodes: BoardEpisode[];
  assets: BoardAsset[];
  assetCatalog?: AssetEntry[];
}

export function createBoardShot(name = "镜头 1"): BoardShot {
  return { id: crypto.randomUUID(), name, prompt: "", duration: 5, frames: { first: "", last: "" }, refs: [], segments: [] };
}

export function createBoardScene(name = "场景 1"): BoardScene {
  return { id: crypto.randomUUID(), name, shots: [createBoardShot()] };
}

export function createBoardEpisode(name = "第 1 集"): BoardEpisode {
  return { id: crypto.randomUUID(), name, scenes: [createBoardScene()] };
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isBoardAssetPath(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !/[:\\\u0000-\u001f]/.test(value) &&
    value.split("/").every(part => !!part && part !== "." && part !== "..");
}

function hasName(value: unknown): value is Record<string, unknown> & { id: string; name: string } {
  return object(value) && typeof value.id === "string" && !!value.id && typeof value.name === "string";
}

function isAsset(value: unknown): value is BoardAsset {
  return hasName(value) && isBoardAssetPath(value.path) && typeof value.mimeType === "string" &&
    (value.kind === undefined || ["character", "scene", "prop", "reference"].some(kind => kind === value.kind));
}

export function snapshotTimeline(shot: BoardShot): NonNullable<BoardShot["previousTimeline"]> {
  // 快照只保留最近一次分段，不嵌套更早的快照，也不复制实际媒体文件。
  return JSON.parse(JSON.stringify({ prompt: shot.prompt, imagePrompt: shot.imagePrompt, segments: shot.segments, pace: shot.pace, cardRefs: shot.video?.cardRefs }));
}

function validTimeline(segments: unknown, pace: unknown) {
  return Array.isArray(segments) && segments.every(isBoardFrame) &&
    segments.every((frame, index) => frame.from === (segments[index - 1]?.to ?? 0)) &&
    new Set(segments.map(frame => frame.id)).size === segments.length &&
    (pace === undefined || ["ai", 1, 1.5, 2, 3].some(option => option === pace));
}

function isShot(value: unknown, depth = 0): value is BoardShot {
  if (!hasName(value) || typeof value.prompt !== "string" || typeof value.duration !== "number" || !Number.isFinite(value.duration) || value.duration <= 0) return false;
  const { frames, refs, segments, pace, imagePrompt, previewImageStyle, video, canvasLink, mergedFrom, previousTimeline } = value;
  return object(frames) && typeof frames.first === "string" && typeof frames.last === "string" &&
    Array.isArray(refs) && refs.every(id => typeof id === "string") &&
    (value.directedAsset === undefined || typeof value.directedAsset === "string") &&
    validDirectingVersions(value.directorStories, isStoryDirecting) &&
    validTimeline(segments, pace) &&
    (previousTimeline === undefined || object(previousTimeline) &&
      (previousTimeline.prompt === undefined || typeof previousTimeline.prompt === "string") &&
      (previousTimeline.imagePrompt === undefined || typeof previousTimeline.imagePrompt === "string") &&
      validTimeline(previousTimeline.segments, previousTimeline.pace) &&
      (previousTimeline.cardRefs === undefined || Array.isArray(previousTimeline.cardRefs) && previousTimeline.cardRefs.every(id => typeof id === "string"))) &&
    (value.scriptSource === undefined || isScriptSource(value.scriptSource)) &&
    (value.scriptAssets === undefined || Array.isArray(value.scriptAssets) && value.scriptAssets.every(name => typeof name === "string")) &&
    (imagePrompt === undefined || typeof imagePrompt === "string") &&
    (previewImageStyle === undefined || previewImageStyle === "follow" || previewImageStyle === "sketch" || previewImageStyle === "realistic") &&
    (video === undefined || isBoardVideoState(video)) &&
    (mergedFrom === undefined || depth < 64 && Array.isArray(mergedFrom) && mergedFrom.length >= 2 && mergedFrom.length <= 24 &&
      mergedFrom.every(shot => isShot(shot, depth + 1))) &&
    (canvasLink === undefined || (object(canvasLink) && isBoardAssetPath(canvasLink.canvasPath) && typeof canvasLink.nodeId === "string"));
}

function isScene(value: unknown): value is BoardScene {
  return hasName(value) && (value.transition === undefined || typeof value.transition === "string") &&
    (value.openingBlocking === undefined || typeof value.openingBlocking === "string") &&
    Array.isArray(value.shots) && value.shots.every(shot => isShot(shot));
}

function isEpisode(value: unknown): value is BoardEpisode {
  return hasName(value) && Array.isArray(value.scenes) && value.scenes.every(isScene);
}

function isProject(value: unknown): value is BoardProject {
  if (!object(value) || value.lumStoryboard !== true || value.version !== 1 || typeof value.id !== "string" || !value.id ||
    typeof value.title !== "string" || !value.title.trim() || typeof value.synopsis !== "string" ||
    (value.kind !== "film" && value.kind !== "series") || !boardRatios.some(ratio => ratio === value.ratio) ||
    typeof value.styleId !== "string" || typeof value.stylePrompt !== "string" ||
    !Array.isArray(value.assets) || !value.assets.every(isAsset) ||
    !Array.isArray(value.episodes) || !value.episodes.every(isEpisode) || (value.kind === "film" && value.episodes.length !== 1)) return false;
  const ids = new Set<string>();
  const assets = new Set(value.assets.map(asset => asset.id));
  function unique(id: string) {
    if (ids.has(id)) return false;
    ids.add(id);
    return true;
  }
  function validReferences(shot: BoardShot): boolean {
    return unique(shot.id) && shot.refs.every(id => assets.has(id)) &&
      (!shot.frames.first || assets.has(shot.frames.first)) && (!shot.frames.last || assets.has(shot.frames.last)) &&
      (shot.mergedFrom?.every(validReferences) ?? true);
  }
  return assets.size === value.assets.length && (value.assetCatalog === undefined || validAssetCatalog(value.assetCatalog, assets)) && value.episodes.every(episode => unique(episode.id) && episode.scenes.every(scene =>
    unique(scene.id) && scene.shots.every(validReferences)));
}

interface BoardCollection {
  lumStoryboardCollection: true;
  version: 1;
  works: BoardProject[];
}

function isBoardCollection(value: unknown): value is BoardCollection {
  if (!object(value) || value.lumStoryboardCollection !== true || value.version !== 1 ||
    !Array.isArray(value.works) || !value.works.every(isProject)) return false;
  return new Set(value.works.map(work => work.id)).size === value.works.length;
}

function parseWorks(text: string) {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error("分镜作品文件的 JSON 格式有误，请检查文件后重新打开。"); }
  const collection = isBoardCollection(value) ? value : undefined;
  const items = collection?.works ?? (isProject(value) ? [value] : undefined);
  if (!items) throw new Error("分镜作品文件的结构或版本无法读取，请检查文件后重新打开。");
  return { items, collectionFormat: !!collection };
}

export async function readBoardProjects(directory: string, signal: AbortSignal) {
  const files = useWorkspaceFiles(directory);
  const { entries } = await files.list("", signal);
  if (!entries.some(entry => isStoryboardStoragePath(entry.path, directory))) return [];
  return parseWorks((await files.readTextSnapshot(boardProjectPath, { signal })).text).items;
}

export function useBoardProject(directory: string) {
  const files = useWorkspaceFiles(directory);
  const project = ref<BoardProject | null>(null);
  const savedWorks = shallowRef<BoardProject[]>([]);
  const works = computed(() => savedWorks.value.map(({ id, title, kind }) => ({ id, title, kind })));
  const loading = ref(false), saving = ref(false), error = ref("");
  let snapshot: TextSnapshot | undefined;
  let collectionFormat = false;
  let pending: Promise<void> = Promise.resolve();
  let reads = 0, writes = 0;

  function enqueue(action: "read" | "write", run: () => Promise<void>) {
    if (action === "read") { reads++; loading.value = true; }
    else { writes++; saving.value = true; }
    const result = pending.then(async () => {
      try {
        await run();
        error.value = "";
      } catch (cause) {
        const message = axios.isAxiosError(cause) ? cause.response?.data?.message ?? cause.message : cause instanceof Error ? cause.message : String(cause);
        error.value = message;
        throw cause instanceof BoardSaveOutcomeUnknown ? cause : new Error(message);
      } finally {
        if (action === "read") loading.value = --reads > 0;
        else saving.value = --writes > 0;
      }
    });
    pending = result.catch(() => {});
    return result;
  }

  function selectWork(work?: BoardProject) {
    project.value = work ? structuredClone(work) : null;
  }

  async function readWorks(preferredId?: string, requireMatch = false) {
    const disk = await files.readTextSnapshot(boardProjectPath);
    const parsed = parseWorks(disk.text);
    const { items } = parsed;
    const selected = items.find(work => work.id === preferredId);
    if (requireMatch && !selected) throw new Error("此作品已被移除，请刷新页面后重试。");
    snapshot = disk;
    collectionFormat = parsed.collectionFormat;
    savedWorks.value = items;
    selectWork(selected ?? items[0]);
  }

  async function writeWorks(items: BoardProject[], useCollection: boolean, confirms?: ReturnType<BoardProjectChange>["confirms"]) {
    // ACT: 保持旧的单作品格式，第一次增删时才切换到集合格式。
    const value: BoardProject | BoardCollection = useCollection
      ? { lumStoryboardCollection: true, version: 1, works: items }
      : items[0]!;
    const text = `${JSON.stringify(value, null, 2)}\n`;
    if (snapshot) {
      if (text !== snapshot.text || confirms) {
        try {
          const revision = await files.writeStoryboard(text, snapshot);
          snapshot = { encoding: snapshot.encoding, revision, text };
        } catch (cause) {
          // 请求没有响应时核对内容，避免服务端已写入但客户端误回滚画布。
          if (!axios.isAxiosError(cause) || cause.response) throw cause;
          const disk = await files.readTextSnapshot(boardProjectPath).catch(() => undefined);
          if (disk?.text === text) snapshot = disk;
          else {
            if (!confirms) throw cause;
            let confirmed = false;
            try { if (disk) confirmed = confirms(parseWorks(disk.text).items); }
            catch { /* 文件已变化且无法读取，保留画布节点等待核对。 */ }
            // 确认镜头已提交后保留原版本戳，防止后续自动保存覆盖同时写入的其他修改。
            if (confirmed) return;
            throw new BoardSaveOutcomeUnknown(cause);
          }
        }
      }
    } else {
      await files.writeStoryboard(text);
      const disk = await files.readTextSnapshot(boardProjectPath);
      if (disk.text !== text) throw new Error("分镜作品已在其他窗口修改，请重新打开。");
      snapshot = disk;
    }
    collectionFormat = useCollection;
    savedWorks.value = items;
  }

  function load(preferredId?: string) {
    return enqueue("read", async () => {
      const { entries } = await files.list();
      if (entries.some(entry => isStoryboardStoragePath(entry.path, directory))) {
        await readWorks(preferredId ?? project.value?.id);
      } else if (snapshot) {
        throw new Error("分镜作品文件已移走，请核对项目目录。");
      }
    });
  }

  function open(id: string) {
    return enqueue("read", () => readWorks(id, true));
  }

  function create(input: BoardSetupInput) {
    return enqueue("write", async () => {
      const { customStyle, ...setup } = input;
      const style = input.styleId === boardCustomStyleId ? customStyle?.trim() : boardStyles.find(item => item.id === input.styleId)?.prompt;
      if (!style || style.length > boardCustomStyleLimit) throw new Error("请选择作品风格，或填写有效的自定义风格。");
      const next: BoardProject = {
        ...setup, title: input.title.trim(), synopsis: input.synopsis.trim(), id: crypto.randomUUID(), lumStoryboard: true, version: 1,
        stylePrompt: style, assets: [], episodes: [createBoardEpisode(input.kind === "film" ? "正片" : "第 1 集")],
      };
      if (!isProject(next)) throw new Error("请核对作品名、作品类型和画幅。");
      const items = [...savedWorks.value, next];
      await writeWorks(items, collectionFormat || items.length > 1);
      selectWork(next);
    });
  }

  function save(change?: BoardProjectChange) {
    const current = project.value;
    return enqueue("write", async () => {
      if (!current || !snapshot || current !== project.value) throw new Error("请先打开需要保存的分镜作品。");
      const index = savedWorks.value.findIndex(work => work.id === current.id);
      if (index < 0) throw new Error("此作品已被移除，无法保存。");
      const patch = change?.();
      try {
        if (!isProject(current)) throw new Error("作品资料或镜头引用不完整，修改尚未保存。");
        const items = [...savedWorks.value];
        items[index] = JSON.parse(JSON.stringify(current)) as BoardProject;
        await writeWorks(items, collectionFormat, patch?.confirms);
      } catch (cause) {
        patch?.undo();
        throw cause;
      }
    });
  }

  function remove(id: string) {
    return enqueue("write", async () => {
      const index = savedWorks.value.findIndex(work => work.id === id);
      if (!snapshot || project.value?.id !== id || index < 0) throw new Error("请先打开需要删除的分镜作品。");
      const items = savedWorks.value.filter(work => work.id !== id);
      await writeWorks(items, true);
      selectWork(items[index] ?? items[index - 1]);
    });
  }

  return { project, works, loading, saving, error, load, open, create, save, remove };
}
