import { parseJsonReply } from "@lum/node-shot-script/shotData";
import { validReferenceUses, type ReferenceUses } from "@lum/node-shared/referenceUse";
import { cameraDirectionText, validCameraDirection, type CameraDirection } from "./boardCameraDirection";
import { isBoardAssetPath, type BoardShot } from "./boardProject";
import { isFrameDirecting, type DirectingMode, type FrameDirecting } from "./boardDirecting";

export type BoardPace = "ai" | 1 | 1.5 | 2 | 3;
export type FrameStylization = { source: string; modelKey: string; direction: string; size?: string };
export type BoardImageRecord = { id:string; at:string; state:"pending"|"ready"|"interrupted"|"failed"; message?:string; path?:string; stylization?: FrameStylization; referenceIds?: string[] };
export type BoardFrame = {
  id: string;
  from: number;
  to: number;
  scene: string;
  shotSize?: string;
  camera: string;
  dialogue: string;
  cut: string;
  note?: string;
  imagePath?: string;
  imageReferenceIds?: string[];
  imageTaskId?: string;
  imageResult?: BoardImageRecord;
  imageHistory?: BoardImageRecord[];
  referenceUses?: ReferenceUses;
  direction?: CameraDirection;
  directing?: FrameDirecting;
  directingMode?: DirectingMode;
  directingDrafts?: Partial<Record<DirectingMode, FrameDirecting>>;
  directingPrevious?: Partial<Record<DirectingMode, FrameDirecting>>;
};

// 时间边界或脚本发生变化时保留两版草稿，重新核对后再采用。
export function suspendDirecting(frame: BoardFrame) {
  if (!frame.directing) return;
  const mode = frame.directingMode ?? "locked";
  const draft = frame.directingDrafts?.[mode];
  if (!draft) frame.directingDrafts = { ...frame.directingDrafts, [mode]: frame.directing };
  else if ((Object.keys(draft) as (keyof FrameDirecting)[]).some(key => draft[key] !== frame.directing![key])) {
    frame.directingPrevious = { ...frame.directingPrevious, [mode]: frame.directing };
  }
  delete frame.directing;
  delete frame.directingMode;
}

export function hasFrameTask(frame: BoardFrame) {
  return !!frame.imageTaskId || frame.imageResult?.state === "pending" || !!frame.imageHistory?.some(item => item.state === "pending");
}

export function hasFrameDirection(frame: BoardFrame) {
  return !!frame.direction || !!frame.directing || !!frame.directingDrafts || !!frame.directingPrevious || Object.keys(frame.referenceUses ?? {}).length > 0;
}

export function validDirectingVersions(value: unknown, valid: (item: unknown) => boolean) {
  return value === undefined || !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([mode, item]) => (mode === "locked" || mode === "creative") && valid(item));
}

// 合并镜只携带已采用的画面，任务记录仍属于原镜。空数组表示实际出图没有素材，旧图则没有快照。
export function setFrameImage(frame: BoardFrame, path?: string, ids?: string[]) {
  if (path) frame.imagePath = path;
  else delete frame.imagePath;
  if (path && ids) frame.imageReferenceIds = [...ids];
  else delete frame.imageReferenceIds;
}

function validImageReferenceIds(ids: unknown) {
  return ids === undefined || Array.isArray(ids) && ids.length <= 10 && ids.every(id => typeof id === "string" && !!id);
}
function isImageRecord(value: unknown): value is BoardImageRecord {
  if (!value || typeof value !== "object") return false;
  const item=value as Record<string,unknown>;
  if (item.stylization !== undefined) {
    if (!item.stylization || typeof item.stylization !== "object") return false;
    const style = item.stylization as Record<string, unknown>;
    if (!isBoardAssetPath(style.source) || typeof style.direction !== "string" || typeof style.modelKey !== "string" || (style.size !== undefined && typeof style.size !== "string")) return false;
  }
  return typeof item.id === "string" && typeof item.at === "string" && ["pending","ready","interrupted","failed"].includes(String(item.state))
    && validImageReferenceIds(item.referenceIds)
    && (item.path === undefined || isBoardAssetPath(item.path)) && (item.message === undefined || typeof item.message === "string");
}
export function boardImageRecords(frame:BoardFrame): BoardImageRecord[] {
  const current=frame.imageResult;
  const records=[...(frame.imageHistory ?? [])];
  if (current) records.unshift(current.state === "ready" && !current.path ? {...current,path:frame.imagePath} : current);
  if (frame.imageTaskId && !records.some(record=>record.id===frame.imageTaskId)) {
    records.unshift({id:frame.imageTaskId,at:"",state:"interrupted"});
  }
  return records;
}
export function isBoardFrame(value: unknown): value is BoardFrame {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const frame = value as Record<string, unknown>;
  return (frame.imageResult === undefined || isImageRecord(frame.imageResult))
    && validImageReferenceIds(frame.imageReferenceIds)
    && validReferenceUses(frame.referenceUses)
    && validCameraDirection(frame.direction)
    && (frame.directing === undefined || isFrameDirecting(frame.directing))
    && (frame.directingMode === undefined || frame.directingMode === "locked" || frame.directingMode === "creative")
    && validDirectingVersions(frame.directingDrafts, isFrameDirecting)
    && validDirectingVersions(frame.directingPrevious, isFrameDirecting)
    && (frame.imageHistory === undefined || Array.isArray(frame.imageHistory) && frame.imageHistory.every(isImageRecord))
    && typeof frame.id === "string" && !!frame.id
    && typeof frame.from === "number" && Number.isFinite(frame.from) && frame.from >= 0
    && typeof frame.to === "number" && Number.isFinite(frame.to) && frame.to > frame.from
    && ["scene", "camera", "dialogue", "cut"].every(field => typeof frame[field] === "string")
    && (frame.shotSize === undefined || typeof frame.shotSize === "string")
    && (frame.note === undefined || typeof frame.note === "string")
    && (frame.imagePath === undefined || isBoardAssetPath(frame.imagePath))
    && (frame.imageTaskId === undefined || (typeof frame.imageTaskId === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(frame.imageTaskId)));
}

// 只编排已采用的字段。静帧不带对白、声音或跨格的连续动作。
export function directedFrameText(frame: BoardFrame, design: FrameDirecting, kind: "image" | "video") {
  const video = kind === "video";
  const camera = design.camera.trim() || frame.camera;
  return [
    design[kind].trim(),
    video && design.performance.trim() && "表演：" + design.performance.trim(),
    design.environment.trim() && "环境与光影：" + design.environment.trim(),
    cameraDirectionText(frame.direction, video) || (video ? camera : camera.split(/(?:\n\s*|[。；;]\s*)运镜\s*[:：]/u)[0]),
    video && frame.dialogue.trim() && "原台词：" + frame.dialogue,
    video && design.sound.trim() && "声音（本格起点为 0 秒）：" + design.sound.trim(),
    video && (design.continuity.trim() || frame.cut) && "接戏：" + (design.continuity.trim() || frame.cut),
  ].filter(Boolean).join("\n");
}

export function composeBoardVideoPrompt(shot: {prompt: string; segments: BoardFrame[]}, stylePrompt = "", references?: Map<string, string[]>) {
  if (!shot.prompt.trim() && !shot.segments.some(frame => frame.directing || frame.scene.trim() || frame.dialogue.trim() || frame.camera.trim())) return "";
  const source = shot.prompt.trim();
  const hasDesign = shot.segments.some(row => row.directing);
  return [
    source && hasDesign
      ? "整镜背景（仅用于设定和未分配到各格的原台词，已列台词不重复，动作、镜头与声音以下方逐格设计为准）\n" + source + "\n逐格拍摄要求"
      : source,
    stylePrompt.trim() && `视觉风格：${stylePrompt.trim()}`,
    ...shot.segments.map(frame => [
      `${frame.from}–${frame.to} 秒`,
      frame.directing ? directedFrameText(frame, frame.directing, "video") : [
        frame.scene,
        frame.shotSize && !frame.direction && `景别：${frame.shotSize}`,
        frame.camera && !frame.direction?.path.length && !frame.direction?.motion.trim() && `运镜：${frame.camera}`,
        cameraDirectionText(frame.direction),
        frame.dialogue && `台词：${frame.dialogue}`,
        frame.cut && `衔接：${frame.cut}`,
        frame.note && `备注：${frame.note}`,
      ].filter(Boolean).join(" · "),
      references?.get(frame.id)?.length && "\n参考资产：" + references.get(frame.id)!.map(name => "@" + name).join("、"),
    ].filter(Boolean).join(" · ")),
  ].filter(Boolean).join("\n");
}

export function fixedBoardSegments(duration: number, pace: Exclude<BoardPace, "ai">, prior: BoardFrame[]) {
  const count = Math.ceil(duration / pace);
  if (!Number.isSafeInteger(count) || count < 1 || count > 120) throw new Error("单镜最多拆分 120 格，请调整时长或间隔");
  return Array.from({ length: count }, (_, index) => {
    const from = index * pace;
    const to = Math.min(duration, from + pace);
    const original = prior.find(frame => frame.from === from && frame.to === to);
    if (original) return { ...original };
    return { id: crypto.randomUUID(), from, to, scene: "", shotSize: "", camera: "", dialogue: "", cut: index ? "延续" : "起始" };
  });
}

export const frameFields = ["scene", "shotSize", "camera", "dialogue", "cut", "note"] as const;
type FrameFields = Pick<BoardFrame, typeof frameFields[number]>;

type ShotScript = Pick<BoardShot, "prompt" | "imagePrompt" | "segments">;

// 分格改写由 refillFrame 逐格处理。只改整镜时，即使同时返回了原分格，也要撤下旧设计。
export function suspendForPromptChange(previous: ShotScript, next: ShotScript) {
  if (previous.prompt === next.prompt && (previous.imagePrompt ?? "") === (next.imagePrompt ?? "")) return;
  if (previous.segments.length !== next.segments.length || previous.segments.some((a, index) => {
    const b = next.segments[index];
    return !b || a.from !== b.from || a.to !== b.to || frameFields.some(key => (a[key] ?? "") !== (b[key] ?? ""));
  })) return;
  next.segments = next.segments.map(frame => {
    if (!frame.directing) return frame;
    const copy = { ...frame };
    suspendDirecting(copy);
    return copy;
  });
}

export function updateFrameScript(frame: BoardFrame, changes: Partial<FrameFields>) {
  for (const key of frameFields) {
    if (changes[key] === undefined || (frame[key] ?? "") === changes[key]) continue;
    suspendDirecting(frame);
    frame[key] = changes[key];
  }
}

// 只接收新稿的剧本文字。保留原格标识、图片记录、构图及手动引用。
export function refillFrame(original: BoardFrame, incoming: BoardFrame) {
  const result = { ...original };
  updateFrameScript(result, incoming);
  return result;
}

export { parseJsonReply as parseBoardReply };

export function readFrameFields(value: unknown): FrameFields {
  if (!value || typeof value !== "object") throw new Error("模型返回的分镜格式无效");
  const raw = value as Record<string, unknown>;
  function field(key: string) {
    if (typeof raw[key] !== "string") throw new Error("模型返回的分镜缺少画面或镜头字段");
    return raw[key].trim();
  }
  const scene = field("scene");
  if (!scene) throw new Error("模型返回的画面为空");
  return { scene, shotSize: field("shotSize"), camera: field("camera"), dialogue: field("dialogue"),
    cut: field("cut"), note: typeof raw.note === "string" ? raw.note.trim() : "" };
}

export function readBoardSegments(reply: string, duration: number): BoardFrame[] {
  const parsed = parseJsonReply(reply);
  const rows = parsed && typeof parsed === "object" && "segments" in parsed ? parsed.segments : undefined;
  if (!Array.isArray(rows) || !rows.length || rows.length > 120) throw new Error("模型应返回 1 至 120 个时间段");
  let end = 0;
  const frames = rows.map(row => {
    const fields = readFrameFields(row);
    if (row.from !== end || !Number.isFinite(row.to) || row.to <= end || row.to > duration) {
      throw new Error("分镜时间存在空档、重叠或超出镜头时长，请重新拆分");
    }
    end = row.to;
    return { id: crypto.randomUUID(), from: row.from, to: row.to, ...fields };
  });
  if (end !== duration) throw new Error("分镜时间没有覆盖镜头全长，请重新拆分");
  return frames;
}
