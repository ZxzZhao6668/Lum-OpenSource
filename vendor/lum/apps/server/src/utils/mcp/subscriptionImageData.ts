import { open } from "@lum/file";
import { detectMimeType } from "@/utils/media/priceReference";

export const imageByteLimit = 100 * 1024 * 1024;
export const imageBase64Limit = Math.ceil(imageByteLimit / 3) * 4;

export async function validateSubscriptionImage(bytes: Buffer) {
  const mimeType = detectMimeType(bytes, "");
  if (!bytes.length || bytes.length > imageByteLimit || !mimeType.startsWith("image/")) throw new Error("订阅生图收到无效的图片内容");
  const info = await new Bun.Image(bytes).metadata();
  if (!info.width || !info.height) throw new Error("订阅生图无法读取图片尺寸");
  return mimeType;
}

export function decodeSubscriptionImage(data: string) {
  if (!data || data.length > imageBase64Limit || data.length % 4 === 1 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data))
    throw new Error("订阅生图收到无效或过大的 Base64 图片");
  return Buffer.from(data, "base64");
}

export async function readSubscriptionImage(path: string, signal: AbortSignal) {
  signal.throwIfAborted();
  const file = await open(path, "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !stat.size || stat.size > imageByteLimit) throw new Error("订阅图片文件为空或超过 100 MB");
    const bytes = Buffer.allocUnsafe(stat.size);
    let position = 0;
    while (position < bytes.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(bytes, position, Math.min(1024 * 1024, bytes.length - position), position);
      if (!bytesRead) throw new Error("订阅图片文件读取不完整");
      position += bytesRead;
    }
    if ((await file.stat()).size !== bytes.length) throw new Error("订阅图片文件在读取期间发生变化");
    return bytes;
  } finally { await file.close(); }
}
