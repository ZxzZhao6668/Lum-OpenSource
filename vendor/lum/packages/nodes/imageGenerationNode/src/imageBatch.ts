import type { NodeImageRequest, NodeMediaResult } from "@lum/nodes-scaffold/nodeAi";
import type { NodeMediaValue } from "@lum/nodes-scaffold/values";

export type ImageCandidate = { file?: NodeMediaValue; error?: string; saved?: boolean };
export type ImageBatch = {
  id: string;
  request?: NodeImageRequest;
  nativeMax: number;
  slots: ImageCandidate[];
  active?: number;
};
export type BatchAttempt = { batchId: string; indices: number[] };

export function batchAttempt(value: unknown): BatchAttempt | undefined {
  if (!value || typeof value !== "object" || !("batchId" in value) || typeof value.batchId !== "string"
    || !("indices" in value) || !Array.isArray(value.indices) || !value.indices.length
    || !value.indices.every(i => Number.isInteger(i) && i >= 0 && i < 4)) return;
  return { batchId: value.batchId, indices: value.indices };
}

export function applyBatchResults(group: ImageBatch, attempt: BatchAttempt, results: NodeMediaResult[]) {
  if (attempt.batchId !== group.id || attempt.indices.some(i => !group.slots[i])) throw Error("候选图片与当前生成批次不匹配");
  const images = results.filter(item => item.mediaType === "image");
  for (const [offset, index] of attempt.indices.entries()) {
    const slot = group.slots[index]!;
    const image = images[offset];
    if (image) {
      slot.file = { url: image.path, mimeType: image.mimeType };
      delete slot.error;
      group.active ??= index;
    } else if (!slot.file) {
      slot.error = "供应商未返回此图";
    }
  }
  for (const image of images.slice(attempt.indices.length)) {
    if (group.slots.some(slot => slot.file?.url === image.path)) continue;
    let slot = group.slots.find(item => !item.file);
    if (!slot && group.slots.length < 4) {
      slot = {};
      group.slots.push(slot);
    }
    if (!slot) break;
    slot.file = { url: image.path, mimeType: image.mimeType };
    delete slot.error;
  }
  return group.active === undefined ? undefined : group.slots[group.active]?.file;
}
