import { zlib } from "fflate";

const pngMagic = [137, 80, 78, 71, 13, 10, 26, 10];
// ACT: 为浏览器保留内存余量。超限图片沿用原件，只有较小的 PNG 会额外尝试重选行滤镜。
const pngScanLimit = 128 * 1024 * 1024;
const pngRefilterLimit = 24 * 1024 * 1024;
const channelsByColor: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
const pngCriticalChunks = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);
// 这些块描述未改变的像素、调色板或显示参数，重写 IDAT 后仍然有效。
const pngPreservedUnsafeChunks = new Set(["bKGD", "cHRM", "cICP", "cLLI", "gAMA", "hIST", "iCCP",
  "mDCV", "sBIT", "sPLT", "sRGB", "tIME", "tRNS"]);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});

function crc32(data: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]!;
  return (crc ^ 0xffffffff) >>> 0;
}

function readPng(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes.length < 45 || !pngMagic.every((byte, index) => bytes[index] === byte)) return;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return; // IHDR
  const width = view.getUint32(16), height = view.getUint32(20);
  const depth = bytes[24]!, color = bytes[25]!, channels = channelsByColor[color];
  if (!width || !height || !channels || ![1, 2, 4, 8, 16].includes(depth) || bytes[26] || bytes[27] || bytes[28]) return;
  if ((color === 3 && depth === 16) || (color !== 0 && color !== 3 && depth < 8)) return;
  const stride = Math.ceil(width * channels * depth / 8), scanBytes = (stride + 1) * height;
  if (scanBytes > pngScanLimit) return;
  const idat: Uint8Array<ArrayBuffer>[] = [];
  let start = 0, end = 0, length = 0;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset);
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    const next = offset + 12 + size;
    if (next > bytes.length || !/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(type) || (type === "IHDR" && offset !== 8)) return;
    const ancillary = (bytes[offset + 4]! & 32) !== 0;
    const safeToCopy = (bytes[offset + 7]! & 32) !== 0;
    // 动画、签名及其他未知的不可修改块在重写 IDAT 后可能失效，整图原样保留。
    if (ancillary ? !safeToCopy && !pngPreservedUnsafeChunks.has(type) : !pngCriticalChunks.has(type)) return;
    if (type === "IDAT") {
      if ((end && end !== offset) || crc32(bytes.subarray(offset + 4, next - 4)) !== view.getUint32(next - 4)) return;
      start ||= offset;
      end = next;
      length += size;
      idat.push(bytes.subarray(offset + 8, next - 4));
    }
    if (type === "IEND") {
      if (size || next !== bytes.length || !length) return;
      const compressed = new Uint8Array(length);
      let position = 0;
      for (const chunk of idat) {
        compressed.set(chunk, position);
        position += chunk.length;
      }
      return { start, end, compressed, scanBytes, stride, pixelBytes: Math.ceil(channels * depth / 8) };
    }
    offset = next;
  }
}

async function inflateScanlines(bytes: Uint8Array<ArrayBuffer>, length: number, signal: AbortSignal) {
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate")).getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  let offset = 0;
  const scanlines = new Uint8Array(length);
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return offset === length ? scanlines : undefined;
      if (offset + value.length > length) return;
      scanlines.set(value, offset);
      offset += value.length;
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function deflateScanlines(bytes: Uint8Array, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    const stop = zlib(bytes, { level: 9 }, (error, data) => {
      signal.removeEventListener("abort", cancel);
      if (error) reject(error);
      else resolve(data);
    });
    function cancel() {
      stop();
      reject(signal.reason);
    }
    signal.addEventListener("abort", cancel, { once: true });
  });
}

function filterValue(filter: number, left: number, up: number, upperLeft: number) {
  if (filter === 0) return 0;
  if (filter === 1) return left;
  if (filter === 2) return up;
  if (filter === 3) return (left + up) >>> 1;
  const predicted = left + up - upperLeft;
  const fromLeft = Math.abs(predicted - left), fromUp = Math.abs(predicted - up), fromCorner = Math.abs(predicted - upperLeft);
  if (fromLeft <= fromUp && fromLeft <= fromCorner) return left;
  return fromUp <= fromCorner ? up : upperLeft;
}

async function refilterScanlines(input: Uint8Array, stride: number, pixelBytes: number, signal: AbortSignal) {
  const output = new Uint8Array(input.length);
  let prior = new Uint8Array(stride), row = new Uint8Array(stride);
  let lastYield = 0;
  for (let offset = 0; offset < input.length; offset += stride + 1) {
    const sourceFilter = input[offset]!;
    if (sourceFilter > 4) return;
    const scores = [0, 0, 0, 0, 0];
    for (let column = 0; column < stride; column++) {
      const left = column >= pixelBytes ? row[column - pixelBytes]! : 0, up = prior[column]!;
      const upperLeft = column >= pixelBytes ? prior[column - pixelBytes]! : 0;
      const sample = (input[offset + 1 + column]! + filterValue(sourceFilter, left, up, upperLeft)) & 255;
      row[column] = sample;
      for (let filter = 0; filter < scores.length; filter++) {
        const residual = (sample - filterValue(filter, left, up, upperLeft)) & 255;
        scores[filter] = scores[filter]! + Math.min(residual, 256 - residual);
      }
    }
    let chosen = sourceFilter;
    for (let filter = 0; filter < scores.length; filter++) {
      if (scores[filter]! < scores[chosen]!) chosen = filter;
    }
    output[offset] = chosen;
    for (let column = 0; column < stride; column++) {
      const left = column >= pixelBytes ? row[column - pixelBytes]! : 0;
      const upperLeft = column >= pixelBytes ? prior[column - pixelBytes]! : 0;
      output[offset + 1 + column] = (row[column]! - filterValue(chosen, left, prior[column]!, upperLeft)) & 255;
    }
    [prior, row] = [row, prior];
    if (offset - lastYield >= 512 * 1024) {
      lastYield = offset;
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      signal.throwIfAborted();
    }
  }
  return output;
}

async function compressPng(blob: Blob, bytes: Uint8Array<ArrayBuffer>, signal: AbortSignal) {
  const png = readPng(bytes);
  if (!png || typeof DecompressionStream === "undefined") return blob;
  const scanlines = await inflateScanlines(png.compressed, png.scanBytes, signal);
  if (!scanlines) return blob;
  let compressed = await deflateScanlines(scanlines, signal);
  if (scanlines.length <= pngRefilterLimit) {
    const adapted = await refilterScanlines(scanlines, png.stride, png.pixelBytes, signal);
    if (adapted) {
      const candidate = await deflateScanlines(adapted, signal);
      if (candidate.length < compressed.length) compressed = candidate;
    }
  }
  signal.throwIfAborted();
  if (compressed.length + 12 >= png.end - png.start) return blob;
  const chunk = new Uint8Array(compressed.length + 12);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, compressed.length);
  view.setUint32(4, 0x49444154);
  chunk.set(compressed, 8);
  view.setUint32(chunk.length - 4, crc32(chunk.subarray(4, chunk.length - 4)));
  return new Blob([bytes.subarray(0, png.start), chunk, bytes.subarray(png.end)], { type: blob.type });
}

function stripJpegComments(blob: Blob, bytes: Uint8Array<ArrayBuffer>) {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return blob;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let kept = 0;
  for (let offset = 2; offset + 4 <= bytes.length;) {
    const start = offset;
    if (bytes[offset++] !== 0xff) return blob;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length || !marker || marker === 1 || marker >= 0xd0 && marker <= 0xd9) return blob;
    const length = view.getUint16(offset), end = offset + length;
    if (length < 2 || end > bytes.length) return blob;
    if (marker === 0xda) {
      if (!parts.length) return blob;
      return new Blob([...parts, bytes.subarray(kept)], { type: blob.type });
    }
    if (marker === 0xfe) { // COM
      parts.push(bytes.subarray(kept, start));
      kept = end;
    }
    offset = end;
  }
  return blob;
}

export async function compressVideoReference(blob: Blob, signal: AbortSignal): Promise<Blob> {
  signal.throwIfAborted();
  if (blob.size > pngScanLimit || !["image/png", "image/jpeg", "image/jpg"].includes(blob.type)) return blob;
  const bytes = new Uint8Array(await blob.arrayBuffer());
  signal.throwIfAborted();
  if (blob.type !== "image/png") return stripJpegComments(blob, bytes);
  try {
    return await compressPng(blob, bytes, signal);
  } catch {
    signal.throwIfAborted();
    // 无法安全读出原像素时，原文件仍可按现有提交流程使用。
    return blob;
  }
}
