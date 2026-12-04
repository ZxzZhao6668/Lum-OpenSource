import { parseJsonReply } from "@lum/node-shot-script/shotData";
import { isBoardAssetPath } from "./boardProject";

export type BoardPace = "ai" | 1 | 1.5 | 2 | 3;
export type BoardImageRecord = { id:string; at:string; state:"pending"|"ready"|"interrupted"|"failed"; message?:string; path?:string };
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
  imageTaskId?: string;
  imageResult?: BoardImageRecord;
  imageHistory?: BoardImageRecord[];
};

function isImageRecord(value: unknown): value is BoardImageRecord {
  if (!value || typeof value !== "object") return false;
  const item=value as Record<string,unknown>;
  return typeof item.id === "string" && typeof item.at === "string" && ["pending","ready","interrupted","failed"].includes(String(item.state))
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

export function composeBoardVideoPrompt(shot: {prompt: string; segments: BoardFrame[]}, stylePrompt = "") {
  if (!shot.prompt.trim() && !shot.segments.some(frame => frame.scene.trim() || frame.dialogue.trim() || frame.camera.trim())) return "";
  return [
    shot.prompt.trim(),
    stylePrompt.trim() && `视觉风格：${stylePrompt.trim()}`,
    ...shot.segments.map(frame => [
      `${frame.from}–${frame.to} 秒`,
      frame.scene,
      frame.shotSize && `景别：${frame.shotSize}`,
      frame.camera && `运镜：${frame.camera}`,
      frame.dialogue && `台词：${frame.dialogue}`,
      frame.cut && `衔接：${frame.cut}`,
      frame.note && `备注：${frame.note}`,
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

type FrameFields = Pick<BoardFrame, "scene" | "shotSize" | "camera" | "dialogue" | "cut" | "note">;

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
