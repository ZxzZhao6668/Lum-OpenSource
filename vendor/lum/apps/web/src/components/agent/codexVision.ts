import { getMediaMimeType, nodeImageSizeLimit } from "@lum/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";

export type VisionSource = {
  nodeId: string; label: string; path: string; kind: "image" | "video";
  role?: string; start?: number; end?: number;
};
type VisionImage = { nodeId: string; label: string; url: string };

const imageLimit = 10;
const videoSizeLimit = 256 * 1024 ** 2;
const previous = "上一镜尾帧", next = "下一镜首帧";

function mediaType(path: unknown, kind: VisionSource["kind"]) {
  if (typeof path !== "string" || path.length > 4096 || !/\.[a-z0-9]+$/i.test(path) || /[\\:%?#<>"|*\u0000-\u001f\u007f]/.test(path)
    || path.split("/").some(part => !part || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:[. ]|$)/i.test(part))) return;
  const mime = getMediaMimeType({ name: path, type: "" });
  if (typeof mime === "string" && mime.startsWith(kind + "/") && mime !== "image/svg+xml") return mime;
}

export function isVisionPath(path: unknown, kind: VisionSource["kind"]): path is string {
  return !!mediaType(path, kind);
}

async function waitForMedia(media: EventTarget, event: string, signal: AbortSignal, start: () => void) {
  signal.throwIfAborted();
  const ready = Promise.withResolvers<void>();
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  media.addEventListener(event, () => ready.resolve(), options);
  media.addEventListener("error", () => ready.reject(Error("浏览器无法解码素材")), options);
  signal.addEventListener("abort", () => ready.reject(signal.reason), options);
  try {
    start();
    await ready.promise;
    signal.throwIfAborted();
  } finally { listeners.abort(); }
}

function sampleTimes(source: VisionSource, duration: number, slots: number) {
  const start = source.start ?? 0, end = Math.min(duration, source.end ?? duration);
  if (!Number.isFinite(duration) || !Number.isFinite(start) || !(start >= 0 && end > start)) throw Error("视频时段无效");
  const last = Math.max(start, end - 0.001);
  if (source.role === previous) return [last];
  if (source.role === next) return [start];
  const count = Math.min(slots, Math.max(1, Math.ceil((end - start) / 0.04)));
  if (count === 1) return [(start + end) / 2];
  return Array.from({ length: count }, (_, i) => Math.min(last, start + (end - start) * i / (count - 1)));
}

function capture(media: HTMLImageElement | HTMLVideoElement, limit: number) {
  const width = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const height = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!width || !height) throw Error("未解码出画面");
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("浏览器不支持画面采样");
  try {
    canvas.width = canvas.height = 32;
    ctx.drawImage(media, 0, 0, 32, 32);
    const pixels = ctx.getImageData(0, 0, 32, 32).data;
    if (!pixels.some((value, index) => index % 4 === 3 && value > 0)) throw Error("画面为空");
    // 淡出也可能是有效内容。保留近黑画面，仅提醒不要据此推断细节。
    const dark = pixels.every((value, index) => index % 4 === 3 ? value >= 250 : value <= 8);
    for (const [edge, quality] of [[1280, 0.84], [1024, 0.76], [768, 0.7], [512, 0.65]]) {
      const scale = Math.min(1, edge / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(media, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/jpeg", quality);
      if (url.startsWith("data:image/jpeg;base64,") && url.length <= limit) return { url, dark };
    }
    throw Error("无法压缩画面");
  } finally { canvas.width = canvas.height = 0; }
}

export async function prepareCodexVision(
  directory: string, sources: VisionSource[], signal: AbortSignal, progress: (text: string) => void, review: boolean,
): Promise<{ images: VisionImage[]; notes: string[] }> {
  signal.throwIfAborted();
  const images: VisionImage[] = [], notes: string[] = [];
  if (!directory?.trim()) return { images, notes: ["未选择项目，无法读取画面"] };
  const files = useWorkspaceFiles(directory);
  const batch = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  const candidates = sources.flatMap(source => {
    const label = [source.role, source.label || source.nodeId].filter(Boolean).join(" · ").replace(/[\u0000-\u001f]/g, " ").slice(0, 240);
    const mime = mediaType(source.path, source.kind);
    if (!mime) {
      notes.push(label + "无法读取，需使用项目内支持的图片或视频");
      return [];
    }
    const neighbor = source.role === previous || source.role === next;
    return [{ ...source, label, mime, neighbor, multi: !neighbor && source.kind === "video" }];
  });
  if (!candidates.length) return { images, notes };
  const neighbors = candidates.filter(item => item.neighbor).slice(0, 2);
  const selected = [...candidates.filter(item => !item.neighbor).slice(0, imageLimit - neighbors.length), ...neighbors];
  if (selected.length < candidates.length) notes.push("本次最多提供 10 张画面，部分素材未采样");
  const videoLimit = review ? 8 : 3;
  const planned = selected.reduce((sum, item) => sum + (item.multi ? videoLimit : 1), 0);
  const limit = Math.min(900000, Math.floor(6500000 / Math.min(imageLimit, planned)));

  // 顺序读取，避免多部原片同时驻留。先为每个来源留一张，其余名额均分给待采样视频。
  for (const [index, source] of selected.entries()) {
    signal.throwIfAborted();
    if (batch.aborted) { notes.push("画面读取超时，剩余素材未采样"); break; }
    const pending = selected.slice(index);
    const extra = imageLimit - images.length - pending.length;
    const slots = source.multi ? Math.min(videoLimit, 1 + Math.ceil(extra / pending.filter(item => item.multi).length)) : 1;
    const current = AbortSignal.any([batch, AbortSignal.timeout(20000)]);
    const { nodeId, label, path, mime, kind } = source;
    const media = document.createElement(kind === "video" ? "video" : "img");
    let url = "";
    function addFrame(title: string) {
      const frame = capture(media, limit);
      images.push({ nodeId, label: title, url: frame.url });
      if (frame.dark) notes.push(title + "近乎全黑，无法辨认细节");
    }
    try {
      progress(`读取画面 ${index + 1}/${selected.length} · ${label}`);
      const blob = await files.readBlob(path, mime, kind === "video" ? videoSizeLimit : nodeImageSizeLimit, current);
      current.throwIfAborted();
      url = URL.createObjectURL(blob);
      if (media instanceof HTMLVideoElement) {
        media.muted = true;
        media.preload = "auto";
        await waitForMedia(media, "loadeddata", current, () => { media.src = url; });
        const times = sampleTimes(source, media.duration, slots);
        for (const [frame, time] of times.entries()) {
          progress(`抽取画面 ${frame + 1}/${times.length} · ${label}`);
          if (Math.abs(media.currentTime - time) > 0.000001) {
            await waitForMedia(media, "seeked", current, () => { media.currentTime = time; });
          }
          current.throwIfAborted();
          if (media.readyState < 2 || media.seeking) throw Error("未解码出视频帧");
          addFrame(`${label} · 约 ${media.currentTime.toFixed(3)} 秒`);
        }
      } else {
        await waitForMedia(media, "load", current, () => { media.src = url; });
        addFrame(label);
      }
    } catch (error) {
      signal.throwIfAborted();
      const reason = current.aborted ? "读取超时" : error instanceof Error ? error.message : "请检查素材";
      notes.push(`${label}有画面无法读取（${reason}）`);
    } finally {
      media.removeAttribute("src");
      if (media instanceof HTMLVideoElement) media.load();
      if (url) URL.revokeObjectURL(url);
    }
  }
  signal.throwIfAborted();
  return { images, notes };
}
