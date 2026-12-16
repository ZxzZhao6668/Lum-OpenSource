import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { readFile, realpath, stat } from "@lum/file";
import { detectMimeType } from "@/utils/media/priceReference";
import { runCodexSession, type ImageResult } from "./codexCanvas";

type ImageData = { data: string; mimeType: string };
const maxImageBytes = 64 * 1024 * 1024;
const longEdges = new Map([["1K", 1024], ["2K", 2048], ["4K", 3840]]);
export const codexImageSizes = ["自动", ...longEdges.keys()];

// Codex 的图片工具没有独立尺寸参数。只处理生成结果，保留原始构图和透明通道。
export async function resizeCodexImage(bytes: Uint8Array, size?: string, ratio?: string, signal?: AbortSignal) {
  if (!size || size === "自动") return bytes;
  const edge = longEdges.get(size);
  if (!edge) throw new Error("请选择 Codex 支持的图片分辨率");
  signal?.throwIfAborted();
  const image = new Bun.Image(bytes);
  const { width, height } = await image.metadata();
  const longer = Math.max(width, height);
  const shorter = Math.min(width, height);
  let scale = shorter / longer;
  const [x, y] = (ratio ?? "").split(":").map(Number);
  if (x && y && (x > y) === (width > height)) {
    const requested = Math.min(x, y) / Math.max(x, y);
    // 容忍原图的单像素取整误差，明显偏离指定比例时优先保留完整画面。
    if (Math.abs(longer * requested - shorter) <= 1) scale = requested;
  }
  const shortEdge = Math.max(1, Math.round(edge * scale));
  const w = width > height ? edge : shortEdge;
  const h = width > height ? shortEdge : edge;
  if (width === w && height === h) return bytes;
  signal?.throwIfAborted();
  const output = await image.resize(w, h, { fit: "fill" }).png().buffer();
  signal?.throwIfAborted();
  return output;
}

async function imageData(item: ImageResult, threadId: string) {
  if (item.failure?.type === "usageLimitExceeded") throw new Error("Codex 图片生成额度已用完，请在额度恢复后重试。");
  if (item.failure || item.status === "failed") throw new Error("本机 Codex 生图失败。");
  const base64 = item.result?.replace(/^data:image\/[a-z]+;base64,/i, "");
  let bytes: Buffer;
  if (base64 && base64.length > 128 && base64.length <= Math.ceil(maxImageBytes / 3) * 4) {
    bytes = Buffer.from(base64, "base64");
  } else if (item.savedPath && /^[a-zA-Z0-9_-]+$/.test(threadId)) {
    // 只接受本轮原生生图事件中的文件，不能把普通回复中的本机路径当成成图。
    const home = await realpath(process.env.CODEX_HOME || join(homedir(), ".codex"));
    const file = await realpath(item.savedPath);
    if (dirname(file) !== resolve(home, "generated_images", threadId)) throw new Error("Codex 图片不属于当前生成任务。");
    const info = await stat(file);
    if (!info.isFile() || info.size > maxImageBytes) throw new Error("Codex 图片文件无效或超过 64 MB。");
    bytes = await readFile(file);
  } else {
    throw new Error("Codex 未返回可读取的图片数据。请核对本机 Codex 版本及图片生成权限。");
  }
  const mimeType = detectMimeType(bytes, "");
  if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) throw new Error("Codex 返回的图片格式无效。");
  return bytes;
}

export async function runCodexImage(options: {
  prompt: string; images: ImageData[]; ratio?: string; size?: string; signal: AbortSignal;
  onProgress?: (stage: "waiting" | "generating" | "saving") => void;
}) {
  let output: { item: ImageResult; threadId: string } | undefined;
  let explanation = "";
  const ratio = options.ratio && /^\d+:\d+$/.test(options.ratio) ? `\n画幅宽高比为 ${options.ratio}，请按此构图。` : "";
  const edge = longEdges.get(options.size ?? "");
  const resolution = edge ? `\n请尽量生成长边为 ${edge} 像素的图片，尺寸要求不要写进画面。` : "";
  await runCodexSession({
    mode: "image", signal: options.signal, prompt: options.prompt + ratio + resolution,
    images: options.images.map(image => `data:${image.mimeType};base64,${image.data}`),
    onText: delta => { if (explanation.length < 300) explanation += delta; },
    onImageStage: stage => { if (!output) options.onProgress?.(stage); },
    onImage: (item, threadId) => {
      if (output) return;
      output = { item, threadId };
      if (!item.failure && item.status !== "failed" && (item.result || item.savedPath)) options.onProgress?.("saving");
    },
  });
  options.signal.throwIfAborted();
  if (!output) throw new Error(`Codex 未生成图片。${explanation.trim().slice(0, 300) || "请检查当前账号的图片生成权限。"}`);
  return imageData(output.item, output.threadId);
}
