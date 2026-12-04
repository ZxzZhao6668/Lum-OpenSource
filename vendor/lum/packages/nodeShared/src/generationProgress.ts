export type GenerationProgress =
  | { stage: "uploading" | "submitting" }
  | { stage: "accepted"; externalTaskId?: string };

export interface GenerationProgressSnapshot {
  taskId?: string;
  providerId?: string;
  mediaType?: string;
  modelId?: string;
  state?: string;
  generationProgress?: unknown;
  providerData?: unknown;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function publicId(value: unknown, localId?: string): string | undefined {
  const id = typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : value;
  if (typeof id !== "string" || id.toLowerCase() === localId?.toLowerCase() || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(id)) return;
  if (/^(?:https?:|data:|file:|blob:|sk[-_]|bearer|basic:|token[:_-]|api[_-]?key[:_-]|eyJ[A-Za-z0-9_-]*\.|AKIA[0-9A-Z]{16}|gh[pousr]_|github_pat_|xox[baprs]-|AIza[0-9A-Za-z_-]{35})/i.test(id)) return;
  return id;
}

function reported(value: unknown, localId?: string): GenerationProgress | undefined {
  const progress = record(value);
  if (progress?.stage === "accepted") {
    const externalTaskId = publicId(progress.externalTaskId, localId);
    return externalTaskId ? { stage: "accepted", externalTaskId } : { stage: "accepted" };
  }
  if (progress?.stage === "uploading" || progress?.stage === "submitting") return { stage: progress.stage };
}

function knownReceipt(task: GenerationProgressSnapshot, data: Record<string, unknown>): boolean {
  const { providerId, mediaType, modelId } = task;
  const isVideo = mediaType === "video";
  if (providerId === "toonflow") {
    return (isVideo || mediaType === "image" || mediaType === "audio") && data.mediaType === mediaType
      && data.kind === undefined;
  }
  if (typeof data.model !== "string" || !data.model) return false;
  // Early TokenHub files saved the upstream model instead of the canvas alias.
  if (modelId && data.model !== modelId && !(providerId === "ctyunTokenHub" && (
    modelId === "minimaxH3" && data.model === "minimax-h3" || modelId === "seedance25" && data.model === "cdance2.5-0807"
  ))) return false;
  switch (providerId) {
    case "apiMart": return data.kind === "media" && data.mediaType === mediaType && (isVideo || mediaType === "image");
    case "a7wSeedance25": return isVideo && data.kind === undefined && /^seedance-2\.5-(480p|720p|ref)$/.test(data.model);
    case "a7w": return isVideo && (data.kind === "video" || data.kind === undefined && data.stage === "polling");
    case "metaso": return isVideo && data.kind === "video";
    case "compshare": return isVideo && (data.kind === "modelVerseVideo" || data.kind === "h3Video");
    case "ctyunTokenHub": {
      const tag = data.task ?? data.api;
      return mediaType === "image" && tag === "wanImage" || isVideo && (tag === "seedanceVideo" || tag === "minimaxVideo");
    }
    case "s65535": return mediaType === "image" && data.kind === "image";
    case "chinaMobileMoma": return isVideo && data.kind === "video" && (data.protocol === "minimax" || data.protocol === "seedance");
    default: return false;
  }
}

/** Old hosts only expose providerData. A review, upload, local handle or unrecognised checkpoint cannot prove remote acceptance. */
export function readGenerationProgress(task: GenerationProgressSnapshot): GenerationProgress | undefined {
  const data = record(task.providerData);
  const progress = reported(task.generationProgress, task.taskId) ?? reported(data?.generationProgress, task.taskId);
  if (progress?.stage === "accepted" || !data) return progress;
  if (knownReceipt(task, data)) {
    const externalTaskId = publicId(data.taskId, task.taskId);
    if (externalTaskId) return { stage: "accepted", externalTaskId };
  }
  if (progress) return progress;
  if (task.providerId === "apiMart" && task.mediaType === "video" && data.mediaType === "video" && data.kind === "submitting"
    && typeof data.model === "string" && (!task.modelId || data.model === task.modelId)
    && data.imageUrls === undefined && data.reviewedUrls === undefined && data.body === undefined) return { stage: "submitting" };
}
