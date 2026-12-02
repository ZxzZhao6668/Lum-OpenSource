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

export type ReferenceImageInfo = { width?: number; height?: number; sizeBytes: number };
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
