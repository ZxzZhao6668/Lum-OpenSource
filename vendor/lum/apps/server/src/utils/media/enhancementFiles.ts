import { createHash, randomUUID } from "node:crypto";
import { join, relative } from "node:path";
import { Readable } from "node:stream";
import { enhancementRouteRate, enhancementShortEdgeFits } from "@lum/tools-scaffold/runtime";
import { mkdir, open, realpath, stat, type FileHandle } from "@lum/file";
import type { EnhancementCapabilities, EnhancementMetadata, EnhancementOptions, EnhancementSource } from "@lum/providers";
import { getStatus } from "@/utils/ffmpeg";
import { lockWorkspaceFiles, resolveWorkspacePath } from "@/utils/workspace/files";
import { detectMimeType } from "./priceReference";
import { readBounded } from "@/lib/readBounded";
import { openPublicFile, remoteAddress } from "@/utils/workspace/download";
import { enhancementCapabilitiesSchema, enhancementOptionsSchema, enhancementMetadataSchema } from "./enhancementSchemas";

export const enhancementLimits = Object.freeze({ inputBytes: 500000000, outputBytes: 2000000000 });
export type EnhancementFile = { path: string; metadata: EnhancementMetadata };
export interface LocalEnhancementSource extends EnhancementSource {
  upload(url: string, range?: { start: number; end: number }, tosAcl?: "private"): ReturnType<EnhancementSource["upload"]>;
}
export async function verifyPublicEnhancementSource(url: string, metadata: EnhancementMetadata, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(300000);
  const response = await openPublicFile(url, { signal: signal ? AbortSignal.any([timeout, signal]) : timeout, label: "超分原片" });
  const hash = createHash("sha256");
  let bytes = 0;
  try {
    for await (const chunk of response) {
      bytes += chunk.length;
      if (bytes > metadata.size) invalid("公网视频与画布原片大小不符，请更换链接");
      hash.update(chunk);
    }
    if (bytes !== metadata.size || hash.digest("hex") !== metadata.sha256) invalid("公网视频与画布原片内容不符，请更换链接");
  } finally { response.destroy(); }
}
function invalid(message: string): never { throw Object.assign(new Error(message), { status: 400 }); }
function revision(info: NonNullable<Awaited<ReturnType<typeof stat>>>) { return `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`; }

async function hashFile(handle: FileHandle, cap: number, signal?: AbortSignal) {
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(256 * 1024);
  let size = 0;
  while (true) {
    signal?.throwIfAborted();
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, size);
    if (!bytesRead) break;
    size += bytesRead;
    if (size > cap) invalid("增强媒体超过允许的大小");
    hash.update(buffer.subarray(0, bytesRead));
  }
  if (!size) invalid("增强媒体为空");
  return { sha256: hash.digest("hex"), size };
}

async function probeVideo(path: string, signal?: AbortSignal) {
  const { tools } = await getStatus();
  if (tools.ffprobe.error || !tools.ffprobe.path) invalid("增强视频需要可用的 FFprobe，请先配置媒体工具");
  const child = Bun.spawn([tools.ffprobe.path, "-v", "error", "-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm",
    "-count_frames", "-show_entries", "stream=codec_type,width,height,duration,avg_frame_rate,nb_read_frames,sample_aspect_ratio:stream_tags=rotate:stream_side_data=rotation:format=duration", "-of", "json", "-i", path], {
    stdin: "ignore", stdout: "pipe", stderr: "ignore", windowsHide: true, timeout: 120000, signal,
    env: Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toUpperCase() !== "FFREPORT")),
  });
  const [text, code] = await Promise.all([child.stdout.text(), child.exited]);
  signal?.throwIfAborted();
  if (code !== 0 || text.length > 1024 * 1024) invalid("无法完整探测增强视频");
  const data = JSON.parse(text);
  const streams = data.streams as Record<string, unknown>[];
  const video = streams?.filter(stream => stream.codec_type === "video");
  if (video?.length !== 1) invalid("增强视频必须包含一个实际视频流");
  const audio = streams.filter(stream => stream.codec_type === "audio");
  if (audio.length > 1 || audio.length === 1 && (!Number.isFinite(Number(audio[0]!.duration)) || Number(audio[0]!.duration) <= 0)) invalid("增强视频仅支持时长可验证的单音轨");
  const stream = video[0]!;
  const sar = String(stream.sample_aspect_ratio ?? "1:1");
  const rotations = (stream.side_data_list as { rotation?: number }[] | undefined) ?? [];
  if (!["1:1", "N/A"].includes(sar) || Number((stream.tags as { rotate?: string } | undefined)?.rotate ?? 0) !== 0
    || rotations.some(item => Number(item.rotation ?? 0) !== 0)) invalid("增强暂不支持非方形像素或旋转视频，请先明确转换为正向方形像素视频");
  const [n, d = "1"] = String(stream.avg_frame_rate).split("/");
  const result = { width: Number(stream.width), height: Number(stream.height), duration: Number(stream.duration ?? data.format?.duration),
    fps: Number(n) / Number(d), frameCount: Number(stream.nb_read_frames), hasAudio: audio.length === 1, ...(audio.length ? { audioDuration: Number(audio[0]!.duration) } : {}) };
  if (Object.entries(result).some(([key, value]) => key !== "hasAudio" && (typeof value !== "number" || !Number.isFinite(value) || value <= 0))) invalid("增强视频的实际尺寸、时长、帧率或帧数未知");
  return result;
}

/** cwd 必须来自 resolveWorkspace(req, directory)，不得直接使用请求正文目录。 */
export async function inspectEnhancementFile(cwd: string, sourcePath: string, mediaType: "video", cap: number = enhancementLimits.inputBytes, signal?: AbortSignal): Promise<EnhancementFile> {
  if (mediaType !== "video") invalid("当前仅支持视频超分");
  const directory = await realpath(cwd);
  const { path } = await resolveWorkspacePath(directory, sourcePath);
  const release = lockWorkspaceFiles([path]);
  try { return await inspectUnlocked(directory, path, mediaType, cap, signal); }
  finally { release(); }
}
async function inspectUnlocked(directory: string, path: string, mediaType: "video", cap: number, signal?: AbortSignal): Promise<EnhancementFile> {
  signal?.throwIfAborted();
  if (!Number.isSafeInteger(cap) || cap <= 0 || cap > enhancementLimits.outputBytes) invalid("增强文件大小上限无效");
  const before = await stat(path);
  if (!before.isFile() || !before.size || before.size > cap) invalid("增强媒体不是允许大小范围内的普通文件");
  const handle = await open(path, "r");
  try {
    const header = Buffer.alloc(16);
    await handle.read(header, 0, header.length, 0);
    // 不以调用方 MIME 作为 fallback，未知文件不能伪装成视频。
    const mimeType = detectMimeType(header, "");
    if (!["video/mp4", "video/quicktime", "video/webm"].includes(mimeType)) invalid("增强源不是支持的真实媒体格式");
    const digest = await hashFile(handle, cap, signal);
    const dimensions = await probeVideo(path, signal);
    if (!dimensions.width || !dimensions.height) invalid("增强媒体尺寸未知");
    if (revision(before) !== revision(await stat(path)) || revision(before) !== revision(await handle.stat()) || digest.size !== before.size) invalid("增强媒体在检查期间已变化");
    return { path: relative(directory, path).replace(/\\/g, "/"), metadata: enhancementMetadataSchema.parse({ ...digest, mimeType, ...dimensions }) };
  } finally { await handle.close(); }
}

export function validateEnhancementOptions(metadata: EnhancementMetadata, options: EnhancementOptions, capabilities: EnhancementCapabilities, mediaType: "video") {
  metadata = enhancementMetadataSchema.parse(metadata);
  const value = enhancementOptionsSchema.parse(options);
  const bounds = enhancementCapabilitiesSchema.parse(capabilities);
  if (metadata.size > bounds.maxInputBytes || !bounds.interpolation.includes(value.interpolation)
    || !bounds.slowMotion.includes(value.slowMotion) || !bounds.audio.includes(value.audio)) invalid("增强参数不符合模型实际能力");
  const preset = outputPreset(bounds, value);
  if (bounds.routePricing && (!value.outputPreset || enhancementRouteRate(bounds.routePricing, metadata, value.outputPreset) === undefined))
    invalid("当前片源和目标分辨率之间没有可用的升档价格");
  if (preset?.shortEdge && !enhancementShortEdgeFits(bounds, metadata, preset.shortEdge)) invalid("目标短边须至少等于原片短边，且输出尺寸须符合模型限制");
  if (value.bitRate !== undefined && (!bounds.bitRateRange || value.bitRate < bounds.bitRateRange.min || value.bitRate > bounds.bitRateRange.max)) invalid("输出码率超出模型范围");
  if (preset?.scale && (value.width !== metadata.width * preset.scale || value.height !== metadata.height * preset.scale)) invalid("目标尺寸与所选放大档位不一致");
  if ((preset ? !preset.scale : bounds.outputSize === "provider") && (value.width !== metadata.width || value.height !== metadata.height)) invalid("此模型由平台决定输出尺寸，请按原视频准备");
  validateEnhancementSize(value, metadata, bounds);
  if (mediaType !== "video") invalid("当前仅支持视频超分");
  const fps = value.fps ?? metadata.fps;
  if (!metadata.duration || !metadata.fps || !metadata.frameCount || !fps || fps < bounds.minFps || fps > bounds.maxFps || metadata.duration > bounds.maxDuration
    || metadata.duration * value.slowMotion > bounds.maxDuration) invalid("视频时长或帧率超过模型能力");
  if (value.interpolation === "none" && (value.slowMotion !== 1 || Math.abs(fps - metadata.fps) > 0.001)) invalid("不补帧模式必须保持原始帧率和速度");
  if (value.slowMotion !== 1 && value.audio !== "mute") invalid("慢放增强须明确静音，不能声称原声仍同步");
  return value;
}

function outputPreset(capabilities: EnhancementCapabilities, options: EnhancementOptions) {
  if (options.outputPreset === undefined) return capabilities.outputPresets?.[0];
  const preset = capabilities.outputPresets?.find(item => item.id === options.outputPreset);
  if (!preset) invalid("所选分辨率档位不属于此模型");
  return preset;
}

function validateEnhancementSize(size: { width: number; height: number }, source: EnhancementMetadata, bounds: EnhancementCapabilities) {
  const { width, height } = size;
  if (width > bounds.maxWidth || height > bounds.maxHeight || width * height > bounds.maxPixels
    || width < source.width || height < source.height || width / source.width > bounds.maxScale || height / source.height > bounds.maxScale
    || Math.abs(width * source.height - height * source.width) > Math.max(source.width, source.height)) invalid("增强尺寸不符合模型实际能力或原始宽高比");
  const multiple = bounds.dimensionMultiple ?? 1;
  if (width % multiple || height % multiple) invalid(`输出宽和高都必须是 ${multiple} 的倍数`);
}

/** 每次上传前后重验整个源，区间结束不含 end。 */
export async function createEnhancementSource(cwd: string, frozen: EnhancementFile, signal?: AbortSignal, fetcher: typeof fetch = fetch, temporaryUploadKey?: string): Promise<LocalEnhancementSource> {
  const directory = await realpath(cwd);
  const metadata = Object.freeze(enhancementMetadataSchema.parse(frozen.metadata));
  const sourcePath = frozen.path;
  if (metadata.size > enhancementLimits.inputBytes) invalid("增强输入超过 500 MB");
  async function transfer<T>(range: { start: number; end: number }, send: (stream: ReadableStream<Uint8Array>) => Promise<T>, multipart?: { prefix: Buffer; suffix: Buffer }) {
    if (!Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end) || range.start < 0 || range.end <= range.start || range.end > metadata.size) invalid("增强上传范围越界");
    const start = range.start, end = range.end;
    const { path } = await resolveWorkspacePath(directory, sourcePath);
    const release = lockWorkspaceFiles([path]);
    let handle: FileHandle | undefined;
    try {
      handle = await open(path, "r");
      const before = await handle.stat();
      const digest = await hashFile(handle, enhancementLimits.inputBytes, signal);
      if (digest.sha256 !== metadata.sha256 || digest.size !== metadata.size) invalid("原视频已变化，请重新选择源视频");
      const input = handle;
      let sent = 0;
      const stream = Readable.from((async function* () {
        if (multipart) yield multipart.prefix;
        while (start + sent < end) {
          signal?.throwIfAborted();
          const chunk = Buffer.alloc(Math.min(256 * 1024, end - start - sent));
          const { bytesRead } = await input.read(chunk, 0, chunk.length, start + sent);
          if (!bytesRead) invalid("增强上传源被截断");
          sent += bytesRead;
          yield chunk.subarray(0, bytesRead);
        }
        if (multipart) yield multipart.suffix;
      })());
      let result: T;
      try { result = await send(Readable.toWeb(stream) as ReadableStream<Uint8Array>); }
      finally { stream.destroy(); }
      if (sent !== end - start) invalid("增强上传未完整发送原视频");
      const latest = await hashFile(handle, enhancementLimits.inputBytes, signal);
      const resolved = await resolveWorkspacePath(directory, sourcePath);
      if (resolved.path !== path || latest.sha256 !== metadata.sha256 || latest.size !== metadata.size || revision(before) !== revision(await stat(path)) || revision(before) !== revision(await handle.stat())) invalid("增强源在上传期间变化，禁止确认上传完成");
      return result;
    } finally { await handle?.close(); release(); }
  }
  return Object.freeze({
    metadata,
    async upload(url: string, range = { start: 0, end: metadata.size }, tosAcl?: "private") {
      const target = new URL(url);
      if (target.protocol !== "https:" || target.username || target.password) invalid("增强上传须使用 HTTPS 地址");
      return transfer(range, async body => {
        const headers = { "content-length": String(range.end - range.start), "content-type": metadata.mimeType,
          ...(tosAcl === "private" ? { "x-tos-acl": "private" } : {}) };
        const response = await fetcher(url, { method: "PUT", headers, body, duplex: "half", redirect: "error", signal });
        const eTag = response.headers.get("etag");
        await response.body?.cancel();
        if (!response.ok) invalid(`增强上传未完成（HTTP ${response.status}）`);
        return { eTag };
      });
    },
    ...(temporaryUploadKey ? { async uploadTemporary() {
      if (metadata.mimeType !== "video/mp4") invalid("A7W 超分当前请使用 MP4 视频");
      const boundary = `lumA7w${randomUUID()}`;
      const prefix = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="source.mp4"\r\nContent-Type: video/mp4\r\n\r\n`);
      const suffix = Buffer.from(`\r\n--${boundary}--\r\n`);
      return transfer({ start: 0, end: metadata.size }, async body => {
        const uploadTimeout = AbortSignal.timeout(300000);
        const response = await fetcher("https://api.a7w.cn/api/v1/upload", {
          method: "POST", redirect: "error", body, duplex: "half",
          signal: signal ? AbortSignal.any([signal, uploadTimeout]) : uploadTimeout,
          headers: { Authorization: `Bearer ${temporaryUploadKey}`, Accept: "application/json",
            "content-type": `multipart/form-data; boundary=${boundary}`, "content-length": String(prefix.length + metadata.size + suffix.length) },
        });
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          invalid(`A7W 视频上传失败（HTTP ${response.status}）`);
        }
        const data = JSON.parse((await readBounded(response.body, 128 * 1024, "A7W 上传响应过大")).toString("utf8"));
        const value = data?.data;
        if (data?.code !== 1 || typeof value?.url !== "string" || value.url.length > 16384 || value.size !== metadata.size || value.type !== "video") invalid("A7W 未确认完整的临时视频上传");
        remoteAddress(value.url, true);
        return value.url;
      }, { prefix, suffix });
    } } : {}),
  });
}

/** 唯一新文件；任何失败均保留部分文件。onCreated 应先持久保存路径，便于任务恢复/人工检查。 */
export async function downloadEnhancementOutput(cwd: string, outputDirectory: string, url: string, mediaType: "video", source: EnhancementMetadata,
  options: EnhancementOptions, capabilities: EnhancementCapabilities, onCreated: (path: string) => Promise<void>, signal?: AbortSignal,
  onValidating?: () => Promise<void>): Promise<EnhancementFile> {
  validateEnhancementOptions(source, options, capabilities, mediaType);
  const target = new URL(url);
  if (target.protocol !== "https:" || target.username || target.password) invalid("增强结果须使用 HTTPS 地址");
  const directory = await realpath(cwd);
  const output = await resolveWorkspacePath(directory, outputDirectory, true);
  const preset = outputPreset(capabilities, options);
  const automatic = preset ? !preset.scale : capabilities.outputSize === "provider";
  const dimensions = automatic ? "" : `${options.width}x${options.height}`;
  const { path } = await resolveWorkspacePath(directory, join(outputDirectory, `enhanced${dimensions}${randomUUID()}.mp4`), true);
  const release = lockWorkspaceFiles([path]);
  try {
    await mkdir(output.path, { recursive: true });
    const relativePath = relative(directory, path).replace(/\\/g, "/");
    await onCreated(relativePath);
    const response = automatic
      ? await openPublicFile(url, { signal: signal ?? AbortSignal.timeout(20 * 60 * 1000), label: "增强视频", httpsOnly: true, accept: "video/*, application/octet-stream" }).then(stream => {
        const length = stream.headers["content-length"];
        return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { headers: typeof length === "string" ? { "content-length": length } : undefined });
      })
      : await fetch(url, { signal, redirect: "error" });
    const cap = Math.min(capabilities.maxOutputBytes, enhancementLimits.outputBytes);
    if (!response.ok || Number(response.headers.get("content-length")) > cap || !response.body) { await response.body?.cancel().catch(() => {}); invalid("增强结果下载失败或超过大小限制"); }
    const reader = response.body.getReader();
    let handle: FileHandle | undefined;
    const hash = createHash("sha256");
    let size = 0;
    try {
      handle = await open(path, "wx");
      while (true) {
        signal?.throwIfAborted();
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > cap) invalid("增强结果超过允许的大小");
        hash.update(value);
        let offset = 0;
        while (offset < value.byteLength) {
          const { bytesWritten } = await handle.write(value, offset, value.byteLength - offset);
          if (!bytesWritten) invalid("增强结果写入未完成");
          offset += bytesWritten;
        }
      }
      await handle.sync();
    } finally { await reader.cancel().catch(() => {}); await handle?.close(); }
    await onValidating?.();
    const result = await inspectUnlocked(directory, path, mediaType, cap, signal);
    const actual = result.metadata;
    if (actual.sha256 !== hash.digest("hex") || actual.size !== size || actual.mimeType !== "video/mp4"
      || !automatic && (actual.width !== options.width || actual.height !== options.height)) invalid("增强结果的内容、格式或尺寸校验失败，已保留文件");
    if (automatic) validateEnhancementSize(actual, source, capabilities);
    if (preset?.shortEdge !== undefined && Math.min(actual.width, actual.height) !== preset.shortEdge)
      invalid("增强结果的实际短边与所选分辨率不一致，已保留文件");
    {
      const fps = options.fps ?? source.fps!;
      const duration = source.duration! * options.slowMotion;
      if (!actual.fps || !actual.duration || Math.abs(actual.fps - fps) > 0.01 || Math.abs(actual.duration - duration) > Math.max(0.1, 2 / fps)
        || !actual.frameCount || (options.interpolation === "none" ? actual.frameCount !== source.frameCount : Math.abs(actual.frameCount - Math.round(duration * fps)) > 2)
        || actual.hasAudio !== (options.audio === "preserve" && source.hasAudio)
        || actual.hasAudio && (!actual.audioDuration || !source.audioDuration || Math.abs(actual.audioDuration - source.audioDuration) > 0.1)) invalid("增强结果时长、帧率或音轨校验失败，已保留文件");
    }
    return result;
  } finally { release(); }
}
