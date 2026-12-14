import type { NodeMediaModel, NodeVideoRequest } from "@lum/nodes-scaffold/nodeAi";
import { normalizePerformance, type PerformanceDirection } from "@lum/node-shared/performance";
import { validReferenceUses, type ReferenceUses } from "@lum/node-shared/referenceUse";
import { isBoardAssetPath, type BoardAsset, type BoardShot } from "./boardProject";
import { groupBoardAssetReferences } from "./boardAssetCatalog";

export type BoardVideoVersion = {
  id: string;
  createdAt: string;
  modelLabel: string;
  prompt: string;
  ratio: string;
  duration?: number;
  resolution?: string;
  state: "pending" | "ready" | "failed" | "interrupted";
  path?: string;
  mimeType?: string;
  message?: string;
  favorite?: boolean;
  original?: string;
  performance?: PerformanceDirection;
  directionText?: string;
  request?: Omit<NodeVideoRequest, "directory" | "outputDirectory">;
};
export type BoardVideoWorkflow = "multi" | "first" | "both";
export type BoardVideoState = {
  performance?: PerformanceDirection;
  referenceUses?: ReferenceUses;
  workflow?: BoardVideoWorkflow;
  promptOverride?: string;
  automaticModelSettings?: string;
  model: string;
  mode: string;
  resolution: string;
  other: Record<string, unknown>;
  generateAudio: boolean;
  versions: BoardVideoVersion[];
  adoptedId?: string;
  cardRefs?: string[];
  cardFirst?: string;
  cardLast?: string;
  cardFirstPath?: string;
  cardLastPath?: string;
};
export function createBoardVideoState(): BoardVideoState {
  return { model: "", mode: "", resolution: "", other: {}, generateAudio: true, versions: [] };
}
export function videoModelSettings(video: BoardVideoState) {
  return JSON.stringify([video.model, video.mode, video.resolution, video.other]);
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function isVersion(v: unknown): v is BoardVideoVersion {
  return isRecord(v) && typeof v.id === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v.id)
    && typeof v.prompt === "string" && typeof v.createdAt === "string" && typeof v.ratio === "string" && typeof v.modelLabel === "string"
    && ["pending", "ready", "failed", "interrupted"].includes(String(v.state))
    && (v.favorite === undefined || typeof v.favorite === "boolean")
    && (v.original === undefined || typeof v.original === "string")
    && (v.directionText === undefined || typeof v.directionText === "string")
    && (v.performance === undefined || !!normalizePerformance(v.performance))
    && (v.message === undefined || typeof v.message === "string") && (v.duration === undefined || typeof v.duration === "number" && Number.isFinite(v.duration))
    && (v.resolution === undefined || typeof v.resolution === "string")
    && (v.request === undefined || isRecord(v.request) && typeof v.request.providerId === "string"
      && typeof v.request.modelId === "string" && typeof v.request.prompt === "string")
    && (v.state !== "ready" || isBoardAssetPath(v.path) && typeof v.mimeType === "string" && /^video\/[a-z0-9.+-]+$/i.test(v.mimeType));
}
export function isBoardVideoState(value: unknown): value is BoardVideoState {
  return isRecord(value) && typeof value.model === "string" && typeof value.mode === "string" && typeof value.resolution === "string"
    && typeof value.generateAudio === "boolean" && isRecord(value.other) && Array.isArray(value.versions) && value.versions.every(isVersion)
    && new Set(value.versions.map(v => v.id)).size === value.versions.length
    && (value.promptOverride === undefined || typeof value.promptOverride === "string")
    && (value.automaticModelSettings === undefined || typeof value.automaticModelSettings === "string")
    && (value.performance === undefined || !!normalizePerformance(value.performance)) && validReferenceUses(value.referenceUses)
    && (value.workflow === undefined || ["multi", "first", "both"].includes(String(value.workflow)))
    && (value.cardRefs === undefined || Array.isArray(value.cardRefs) && value.cardRefs.every(id => typeof id === "string"))
    && (value.cardFirst === undefined || typeof value.cardFirst === "string")
    && (value.cardLast === undefined || typeof value.cardLast === "string")
    && (value.cardFirstPath === undefined || isBoardAssetPath(value.cardFirstPath))
    && (value.cardLastPath === undefined || isBoardAssetPath(value.cardLastPath))
    && (value.adoptedId === undefined || value.versions.some(v => v.id === value.adoptedId && v.state === "ready"));
}
function requireBoardAsset(assets: BoardAsset[], id: string) {
  const asset = assets.find(item => item.id === id);
  if (!asset || !isBoardAssetPath(asset.path)) throw Error("引用素材已失效，请重新选择");
  return asset;
}
export function boardVideoReferences(shot: BoardShot, assets: BoardAsset[]) {
  return groupBoardAssetReferences(shot.refs.map(id => requireBoardAsset(assets, id)));
}
export function boardVideoMedia(shot: BoardShot, assets: BoardAsset[]) {
  const media = ({ path, mimeType }: BoardAsset) => ({ path, mimeType });
  const refs = boardVideoReferences(shot, assets).map(({ asset }) => media(asset));
  if (refs.some(ref => !/^(image|video|audio)\//.test(ref.mimeType))) throw Error("视频生成仅支持图片、视频及音频素材");
  const firstFrame = shot.frames.first ? media(requireBoardAsset(assets, shot.frames.first)) : undefined;
  const lastFrame = shot.frames.last ? media(requireBoardAsset(assets, shot.frames.last)) : undefined;
  if ([firstFrame, lastFrame].some(frame => frame && !frame.mimeType.startsWith("image/"))) throw Error("首尾帧需要图片素材");
  const images = refs.filter(i => i.mimeType.startsWith("image/"));
  const videos = refs.filter(i => i.mimeType.startsWith("video/"));
  const audios = refs.filter(i => i.mimeType.startsWith("audio/"));
  return { images, videos, audios, firstFrame, lastFrame };
}
export function availableBoardModes(model: NodeMediaModel, media: ReturnType<typeof boardVideoMedia>) {
  const { firstFrame, lastFrame, images, videos, audios } = media;
  const counts = { image: images.length, video: videos.length, audio: audios.length };
  const refs = counts.image + counts.video + counts.audio;
  return (model.mode ?? []).filter(mode => {
    if (firstFrame || lastFrame) {
      if (refs) return false;
      if (mode === "startEndRequired") return !!firstFrame && !!lastFrame;
      if (mode === "endFrameOptional") return !!firstFrame;
      if (mode === "startFrameOptional") return !!lastFrame || !!firstFrame;
      return false;
    }
    if (mode === "text") return !refs;
    if (mode === "singleImage") return refs === 1 && counts.image === 1;
    return Array.isArray(mode) && refs > 0 && Object.entries(counts).every(([type, count]) =>
      count <= Number(mode.find(rule => rule.startsWith(type + "Reference:"))?.split(":")[1] ?? 0));
  }) as NonNullable<NodeVideoRequest["mode"]>[];
}

export { isSeedance25Model, seedanceReferenceImageIssues,
  type ReferenceImageInfo as BoardReferenceImageInfo } from "@lum/node-shared/mediaTypes";
