import { directionKeys, directionText, normalizeDirection, shotRatios, type DirectionKey, type ShotDirection } from "./shotDirection";
import { normalizeDirectionBatch, type DirectionBatch } from "./directionBatch";
import type { BlockingPlan } from "./blockingTypes";
import { normalizeBlocking } from "./shotBlocking";
import { normalizeGrid, type GridSettings } from "./storyboardGrid";

/** 脚本节点的数据格式（assets/<节点ID>/shots.json），说明见实施记录 dataFormat.md。 */
export type AssetKind = "character" | "scene" | "prop";
export interface ShotDialogue { kind: "line" | "narration"; speaker?: string; text: string }
export interface Shot {
  id: string;
  duration: number;
  description: string;
  shotSize: string;
  lighting: string;
  lens?: string;
  direction?: ShotDirection;
  directionDraft?: ShotDirection;
  directionLocks?: DirectionKey[];
  promptSource?: string;
  originalAssets?: string[];
  originalScene?: string;
  dialogues: ShotDialogue[];
  sound: string;
  camera: string;
  color: string;
  imagePrompt: string;
  videoPrompt: string;
  promptMode: "smart" | "concat";
}
export interface ShotAsset {
  characterForm?: "auto" | "human" | "nonhuman";
  customImagePrompt?: string;
  /** 仅在组装本镜请求时用定版机位替换场景，不写回原资产表。 */
  scenePlate?: boolean;
  id: string;
  kind: AssetKind;
  name: string;
  description: string;
  image: { path: string; mimeType: string } | null;
  nodeId: string | null;
}
export interface WritingScriptContext {
  sourceId: string;
  notes: string;
  guidance: string;
  assets: Pick<ShotAsset, "kind" | "name" | "description">[];
}
export interface ShotDocument {
  lumShots: 1;
  toonflowShots?: 1;
  sourceNodeId: string | null;
  episodeId: string | null;
  episodeTitle: string;
  ratio?: string;
  previsNodeId?: string;
  mode: "script" | "character" | "manual" | "original" | null;
  originalScript?: string;
  /** 顺序对应 originalScript 的镜号。手动删镜后仍保留 ID，防止下次同步还原。 */
  writingSync?: {
    sourceId: string; title: string; shotIds: string[]; legacyKeys?: Record<string, string>; removed?: Shot[];
    assetStamps?: Record<string, string>;
  };
  originalAnalysisRun?: string;
  directionBatch?: DirectionBatch;
  step: 1 | 2 | 3;
  style: string;
  shots: Shot[];
  assets: ShotAsset[];
  blocking?: BlockingPlan;
  grid?: GridSettings;
  batch: {
    assetGroupId: string | null; imageGroupId: string | null; videoGroupId: string | null;
    imageNodes: Record<string, string>; videoNodes: Record<string, string>;
    endFrameNodes?: Record<string, string>; gridImageNodes?: Record<string, string>;
    gridAnchors?: Record<string, string>;
  };
}

export const shotSizes = ["大远景", "远景", "全景", "中远景", "中景", "中近景", "近景", "特写", "大特写"];
export const originalShotMaxDuration = 3600;
export const shotCountLimit = 300;
export const cameraPresets = ["推镜", "拉镜", "摇镜", "移镜", "跟镜", "升降", "俯拍", "仰拍", "固定镜头", "手持晃动"];
export const assetKindLabels: Record<AssetKind, string> = { character: "角色", scene: "场景", prop: "道具" };
export const rowColors = ["", "#e5484d33", "#f5a52433", "#30a46c33", "#3e63dd33", "#8e4ec633"];

export function createShot(partial: Partial<Shot> = {}): Shot {
  return { id: crypto.randomUUID(), duration: 5, description: "", shotSize: "中景", lighting: "", dialogues: [], sound: "", camera: "", color: "", imagePrompt: "", videoPrompt: "", promptMode: "smart", ...partial };
}
export function createShotDocument(): ShotDocument {
  return {
    lumShots: 1, toonflowShots: 1, sourceNodeId: null, episodeId: null, episodeTitle: "", mode: null, step: 1, style: "", shots: [], assets: [],
    batch: { assetGroupId: null, imageGroupId: null, videoGroupId: null, imageNodes: {}, videoNodes: {} },
  };
}

const str = (value: unknown, max = 20000) => typeof value === "string" ? value.slice(0, max) : "";
function normalizeDialogues(value: unknown): ShotDialogue[] {
  if (typeof value === "string") return value.trim() && value.trim() !== "—" ? [{ kind: "line", text: value.trim() }] : [];
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap(item => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    const text = str(raw.text, 2000).trim();
    if (!text) return [];
    const kind = raw.kind === "narration" ? "narration" : "line";
    return [{ kind, ...(kind === "line" && str(raw.speaker, 60).trim() ? { speaker: str(raw.speaker, 60).trim() } : {}), text }];
  });
}
export function normalizeShot(value: unknown, maxDuration = 60): Shot {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const duration = typeof raw.duration === "number" ? raw.duration : Number.parseFloat(String(raw.duration ?? ""));
  return createShot({
    id: str(raw.id, 64) || crypto.randomUUID(),
    duration: Number.isFinite(duration) && duration > 0 ? Math.min(maxDuration, Math.round(duration * 10) / 10) : 5,
    description: str(raw.description, 4000),
    ...(raw.direction ? { direction: normalizeDirection(raw.direction) } : {}),
    ...(raw.directionDraft ? { directionDraft: normalizeDirection(raw.directionDraft) } : {}),
    ...(Array.isArray(raw.directionLocks) ? { directionLocks: directionKeys.filter(key => (raw.directionLocks as unknown[]).includes(key)) } : {}),
    ...(raw.promptSource ? { promptSource: str(raw.promptSource, 64) } : {}),
    shotSize: str(raw.shotSize, 2000) || "中景",
    ...(typeof raw.lens === "string" ? { lens: str(raw.lens, 8000) } : {}),
    ...(Array.isArray(raw.originalAssets) ? { originalAssets: [...new Set(raw.originalAssets.filter((name): name is string => typeof name === "string" && !!name && name.length <= 80))].slice(0, 150) } : {}),
    ...(typeof raw.originalScene === "string" && raw.originalScene.trim() ? { originalScene: str(raw.originalScene, 200).trim() } : {}),
    lighting: str(raw.lighting, 8000),
    dialogues: normalizeDialogues(raw.dialogues),
    sound: str(raw.sound, 8000),
    camera: str(raw.camera, 8000),
    color: str(raw.color, 20),
    imagePrompt: str(raw.imagePrompt, 100000),
    videoPrompt: str(raw.videoPrompt, 100000),
    promptMode: raw.promptMode === "concat" ? "concat" : "smart",
  });
}
function normalizeWritingSync(value: unknown): ShotDocument["writingSync"] {
  if (value === undefined) return;
  const { sourceId, title, shotIds, legacyKeys, removed, assetStamps } = (value ?? {}) as NonNullable<ShotDocument["writingSync"]>;
  const error = Error("脚本的写作来源或镜头关联记录已损坏，无法安全同步");
  if (typeof sourceId !== "string" || !sourceId || sourceId.length > 200 || typeof title !== "string" || title.length > 200
    || !Array.isArray(shotIds) || shotIds.length > shotCountLimit
    || removed !== undefined && (!Array.isArray(removed) || removed.length > shotCountLimit)) throw error;
  const ids = [...shotIds, ...(removed ?? []).map(shot => shot?.id)];
  if (ids.some(id => typeof id !== "string" || !id || id.length > 64) || new Set(ids).size !== ids.length) throw error;
  if (legacyKeys !== undefined && (!legacyKeys || typeof legacyKeys !== "object" || Array.isArray(legacyKeys)
    || Object.keys(legacyKeys).length > shotCountLimit || Object.entries(legacyKeys).some(([id, key]) =>
      !id || id.length > 64 || typeof key !== "string" || !/^(?:clip:\d+|time:\d+(?:\.\d+)?-\d+(?:\.\d+)?)$/.test(key))
    || new Set(Object.values(legacyKeys)).size !== Object.keys(legacyKeys).length)) throw error;
  if (assetStamps !== undefined && (!assetStamps || typeof assetStamps !== "object" || Array.isArray(assetStamps)
    || Object.keys(assetStamps).length > 200 || Object.entries(assetStamps).some(([id, stamp]) =>
      !id || id.length > 64 || typeof stamp !== "string" || !/^[0-9a-z]{1,7}\.[0-9a-z]{1,7}$/.test(stamp)))) throw error;
  return { sourceId, title, shotIds: [...shotIds], ...(legacyKeys && { legacyKeys: { ...legacyKeys } }),
    ...(assetStamps && { assetStamps: { ...assetStamps } }),
    ...(removed && { removed: removed.map(shot => normalizeShot(shot, originalShotMaxDuration)) }) };
}

export function normalizeShotDocument(value: unknown): ShotDocument {
  if (!value || typeof value !== "object") throw new Error("不是脚本节点文件");
  const raw = value as Record<string, unknown>;
  if (raw.lumShots !== 1 && raw.toonflowShots !== 1) throw new Error("不是脚本节点文件");
  const base = createShotDocument();
  const batch = (raw.batch && typeof raw.batch === "object" ? raw.batch : {}) as Record<string, unknown>;
  const ids = (item: unknown) => Object.fromEntries(Object.entries(item && typeof item === "object" ? item : {}).filter(([, id]) => typeof id === "string")) as Record<string, string>;
  const maxDuration = raw.mode === "original" ? originalShotMaxDuration : 60;
  const shots = (Array.isArray(raw.shots) ? raw.shots : []).slice(0, shotCountLimit).map(shot => normalizeShot(shot, maxDuration));
  const writing = raw.mode === "original" ? normalizeWritingSync(raw.writingSync) : undefined;
  return {
    ...base,
    sourceNodeId: str(raw.sourceNodeId, 64) || null,
    episodeId: str(raw.episodeId, 64) || null,
    episodeTitle: str(raw.episodeTitle, 200),
    ...(shotRatios.includes(String(raw.ratio)) ? { ratio: String(raw.ratio) } : {}),
    ...(raw.previsNodeId ? { previsNodeId: str(raw.previsNodeId, 64) } : {}),
    mode: raw.mode === "script" || raw.mode === "character" || raw.mode === "manual" || raw.mode === "original" ? raw.mode : null,
    ...(raw.mode === "original" && typeof raw.originalAnalysisRun === "string" ? { originalAnalysisRun: str(raw.originalAnalysisRun, 64) } : {}),
    ...(typeof raw.originalScript === "string" && raw.mode === "original" ? { originalScript: raw.originalScript } : {}),
    ...(writing ? { writingSync: writing } : {}),
    step: raw.step === 2 || raw.step === 3 ? raw.step : 1,
    style: str(raw.style, 2000),
    blocking: normalizeBlocking(raw.blocking),
    directionBatch: normalizeDirectionBatch(raw.directionBatch, shots),
    ...(raw.grid ? { grid: normalizeGrid(raw.grid, shots) } : {}),
    shots,
    assets: (Array.isArray(raw.assets) ? raw.assets : []).slice(0, 200).flatMap(item => {
      if (!item || typeof item !== "object") return [];
      const asset = item as Record<string, unknown>;
      const name = str(asset.name, 80).trim();
      if (!name) return [];
      const image = asset.image && typeof asset.image === "object" ? asset.image as Record<string, unknown> : null;
      return [{
        id: str(asset.id, 64) || crypto.randomUUID(),
        kind: asset.kind === "scene" || asset.kind === "prop" ? asset.kind : "character",
        name, description: str(asset.description, 2000),
        ...(asset.kind === "character" && (asset.characterForm === "human" || asset.characterForm === "nonhuman") ? {characterForm: asset.characterForm} : {}),
        ...(typeof asset.customImagePrompt === "string" && asset.customImagePrompt.trim() ? {customImagePrompt: asset.customImagePrompt} : {}),
        image: image && str(image.path, 500) ? { path: str(image.path, 500), mimeType: str(image.mimeType, 80) || "image/png" } : null,
        nodeId: str(asset.nodeId, 64) || null,
      } satisfies ShotAsset];
    }),
    batch: {
      assetGroupId: str(batch.assetGroupId, 64) || null, imageGroupId: str(batch.imageGroupId, 64) || null, videoGroupId: str(batch.videoGroupId, 64) || null,
      imageNodes: ids(batch.imageNodes), videoNodes: ids(batch.videoNodes),
      ...(batch.endFrameNodes ? {endFrameNodes: ids(batch.endFrameNodes)} : {}),
      ...(batch.gridImageNodes ? {gridImageNodes: ids(batch.gridImageNodes)} : {}),
      ...(batch.gridAnchors ? {gridAnchors: ids(batch.gridAnchors)} : {}),
    },
  };
}

/** 画面描述里的 `@名字`，按资产名最长优先匹配。 */
export function mentionedAssets(text: string, assets: ShotAsset[], originalNames?: string[]) {
  const names = [...assets].sort((a, b) => b.name.length - a.name.length);
  const found: ShotAsset[] = [];
  let rest = text;
  for (const asset of names) {
    if (originalNames?.includes(asset.name) || rest.includes(`@${asset.name}`)) { found.push(asset); rest = rest.split(`@${asset.name}`).join(" "); }
  }
  return found;
}
export function plainDescription(text: string) {
  return text.replace(/@(\S)/g, "$1");
}
export function dialogueText(shot: Shot) {
  return shot.dialogues.map(item => item.kind === "narration" ? `旁白：${item.text}` : `${item.speaker ? `${item.speaker}：` : ""}${item.text}`).join("\n");
}
export function totalDuration(shots: Shot[]) {
  return Math.round(shots.reduce((total, shot) => total + shot.duration, 0));
}

/** 自动拼接：不调用模型，按模板把画面、资产、光影、运镜和对白拼起来。 */
export function concatImagePrompt(shot: Shot, document: ShotDocument) {
  const assets = mentionedAssets(shot.description, document.assets, shot.originalAssets);
  const scene = assets.find(item => item.kind === "scene");
  const people = assets.filter(item => item.kind !== "scene");
  return [
    `${document.ratio ?? "16:9"}，${shot.shotSize}。${plainDescription(shot.description)}`,
    scene && `场景：${scene.name}，${scene.description}`,
    ...people.map(item => `${item.name}：${item.description}`),
    shot.lens && `摄影参数：${shot.lens}`,
    shot.lighting && `光影氛围：${shot.lighting}`,
    document.style && `【视觉风格：${document.style}】`,
    directionText(shot.direction, true),
    "画面中不出现文字、字幕和水印。",
  ].filter(Boolean).join("\n");
}
export function concatVideoPrompt(shot: Shot, document: ShotDocument) {
  const assets = mentionedAssets(shot.description, document.assets, shot.originalAssets);
  const people = assets.filter(item => item.kind === "character");
  const scene = assets.find(item => item.kind === "scene");
  const props = assets.filter(item => item.kind === "prop");
  return [
    people.length && `出场角色：${people.map(item => `@${item.name}（${item.description.slice(0, 60)}）`).join("　")}`,
    scene && `背景场景：@${scene.name}（${scene.description.slice(0, 80)}）`,
    props.length && `道具：${props.map(item => `@${item.name}`).join("、")}`,
    `画面（${document.ratio ?? "16:9"}，${shot.duration} 秒，${shot.shotSize}）：${plainDescription(shot.description)}`,
    directionText(shot.direction),
    shot.camera && `运镜：${shot.camera}`,
    shot.lens && `摄影参数：${shot.lens}`,
    shot.lighting && `光影氛围：${shot.lighting}`,
    shot.dialogues.length && `对白：\n${dialogueText(shot)}`,
    shot.sound && `音效：${shot.sound}`,
    "参考图使用规则：角色参考图只参考形象，不参考角度、构图、姿势、表情；场景参考图只参考空间结构与光线；首帧图决定构图与起始姿态。",
    document.style && `【视觉风格：${document.style}】`,
  ].filter(Boolean).join("\n");
}

export function shotsMarkdown(document: ShotDocument) {
  const cell = (value: string) => value.replace(/\|/g, "／").replace(/\r?\n/g, "<br>") || "—";
  const original = document.mode === "original";
  const rows = document.shots.map((shot, index) => `| ${index + 1} | ${shot.duration}s | ${cell(shot.description)} | ${cell(shot.shotSize)} |${original ? ` ${cell(shot.lens || "")} |` : ""} ${cell(shot.lighting)} | ${cell(dialogueText(shot))} | ${cell(shot.sound)} | ${cell(shot.camera)} |`);
  return [
    `# 分镜脚本 · ${document.episodeTitle || "未命名"}`,
    document.style ? `> 全局风格：${document.style}` : "",
    "",
    `| 镜号 | 时长 | 画面描述 | 景别 |${original ? " 摄影参数 |" : ""} 光影氛围 | 对白·旁白 | 音效 | 运镜 |`,
    `|${" --- |".repeat(original ? 9 : 8)}`,
    ...rows,
  ].join("\n");
}

/** 模型返回的 JSON 可能包了代码块或前后有说明，取第一个完整的 JSON 对象。 */
export function parseJsonReply(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = (fenced ? fenced[1]! : text).trim();
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error("模型没有返回 JSON");
  const open = body[start]!, close = open === "{" ? "}" : "]";
  let depth = 0, quoted = false, escaped = false;
  for (let index = start; index < body.length; index++) {
    const char = body[index]!;
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === "\"") quoted = false;
      continue;
    }
    if (char === "\"") quoted = true;
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return JSON.parse(body.slice(start, index + 1));
  }
  throw new Error("模型返回的 JSON 不完整，可能输出被截断，请减少镜头数或换用输出更长的模型");
}
