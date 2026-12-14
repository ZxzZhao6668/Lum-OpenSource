export const mediaMimeTypes: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
  avif: "image/avif", apng: "image/apng", bmp: "image/bmp", svg: "image/svg+xml", ico: "image/x-icon",
  tif: "image/tiff", tiff: "image/tiff", heic: "image/heic", heif: "image/heif",
  mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mov: "video/quicktime", mkv: "video/x-matroska", avi: "video/x-msvideo", ts: "video/mp2t", ogv: "video/ogg",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", opus: "audio/ogg", flac: "audio/flac", m4a: "audio/mp4", aac: "audio/aac", pcm: "audio/pcm",
};

export function getMediaMimeType(file: Pick<File, "name" | "type">) {
  const type = file.type.split(";")[0]?.trim().toLowerCase() ?? "";
  return !type || type === "application/octet-stream" ? mediaMimeTypes[file.name.split(".").at(-1)?.toLowerCase() ?? ""] ?? type : type;
}

export function videoDownloadName(label: string | undefined, file?: { url: string; mimeType: string }) {
  if (!file) return undefined;
  const sourceName = file.url.split(/[\\/]/).at(-1) ?? "";
  const sourceExt = /\.([a-z0-9]{1,10})$/i.exec(sourceName)?.[1]?.toLowerCase();
  const mime = file.mimeType.split(";")[0]?.trim().toLowerCase();
  const mimeExt = Object.keys(mediaMimeTypes).find(ext => mediaMimeTypes[ext] === mime && mime?.startsWith("video/"));
  const extension = sourceExt && mediaMimeTypes[sourceExt]?.startsWith("video/") ? sourceExt : mimeExt || sourceExt;
  const suffix = extension ? "." + extension : "";
  const name = (label?.trim() || sourceName || "视频").replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").replace(/[. ]+$/, "");
  const stem = name.replace(/\.([a-z0-9]{1,10})$/i, (ending, ext: string) =>
    ext.toLowerCase() === extension || (extension && mediaMimeTypes[ext.toLowerCase()]?.startsWith("video/")) ? "" : ending);
  const safeStem = /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\s*\.|$)/i.test(stem.trimEnd()) ? "_" + stem : stem;
  // 为扩展名留出空间，同时满足桌面保存框和文件系统的名称长度限制。
  const { read } = new TextEncoder().encodeInto(safeStem, new Uint8Array(240 - suffix.length));
  return (safeStem.slice(0, read).replace(/[. ]+$/, "") || "视频") + suffix;
}

export type ReferenceImageInfo = { width?: number; height?: number; sizeBytes: number };
export type ReplaceNodeImage = (file: File, signal: AbortSignal) => Promise<void>;
export type OpenNodeImagePicker = (nodeId: string, apply: ReplaceNodeImage, signal: AbortSignal) => void;
export const nodeImageSizeLimit = 100 * 1024 ** 2;
export const seedanceImageBytesLimit = 30 * 1024 ** 2;

export function isSeedance25Model(model: { modelId: string; label?: string }) {
  return /\bseedance[ ._-]*2[ ._-]*5(?!\d)/iu.test(`${model.modelId}\n${model.label ?? ""}`);
}

export function seedanceReferenceImageDimensionIssues({ width, height }: Pick<ReferenceImageInfo, "width" | "height">) {
  const issues: string[] = [];
  if (!width || !height) issues.push("无法读取图片宽高");
  else {
    if (width < 300) issues.push("宽度低于 300 px");
    else if (width > 6000) issues.push("宽度超过 6000 px");
    if (height < 300) issues.push("高度低于 300 px");
    else if (height > 6000) issues.push("高度超过 6000 px");
    if (width * 5 < height * 2 || width * 2 > height * 5) issues.push("宽高比超出 0.4–2.5");
  }
  return issues;
}

export function seedanceReferenceImageIssues(info?: ReferenceImageInfo) {
  if (!info) return ["无法读取参考图，请重新选择素材"];
  const issues = seedanceReferenceImageDimensionIssues(info);
  const { sizeBytes } = info;
  if (!sizeBytes) issues.push("图片文件为空");
  else if (sizeBytes > seedanceImageBytesLimit) issues.push("单图文件不能超过 30 MB");
  return issues;
}
