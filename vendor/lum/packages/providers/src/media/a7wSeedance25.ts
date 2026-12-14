// A7W 图像生成、Seedance 2.5 视频生成和 FlashVSR 视频超分。
type SeedContext = ProviderContext<{ apiKey: string; flashQueryLimit?: number }>;
const apiBase = "https://api.a7w.cn/api/v1";
type VideoSpec = {
  defaultSeconds: number; minSeconds: number; defaultResolution: string; ratios: string[]; images: number; clips: number;
  rates: Record<string, readonly [number, number]>; perTask?: boolean;
};
const standardVideo = { defaultSeconds: 5, minSeconds: 4, ratios: ["16:9","9:16","1:1","4:3","3:4","21:9"], images: 30, clips: 5 };
const modelSpecs: Record<string, VideoSpec> = {
  "seedance-2.5-480p": { ...standardVideo, defaultResolution: "480p", rates: { "480p": [34.5, 42] } },
  "seedance-2.5-720p": { ...standardVideo, defaultResolution: "720p", rates: { "720p": [49.5, 57] } },
  "seedance-2.5-ref": { ...standardVideo, clips: 10, defaultResolution: "720p", perTask: true, rates: { "720p": [930, 930] } },
  "SK-sd2.5-u": {
    defaultSeconds: 10, minSeconds: 5, defaultResolution: "480p", ratios: ["16:9","9:16"], images: 24, clips: 10,
    rates: { "480p": [34.5, 34.5], "720p": [49.5, 49.5], "1080p": [97.5, 97.5] },
  },
};
function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function httpsUrl(value: unknown): string | undefined {
  return webUrl(value, false);
}
function webUrl(value: unknown, allowHttp: boolean): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const url = new URL(value.trim());
    return (url.protocol === "https:" || (allowHttp && url.protocol === "http:")) && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}
function getKey(ctx: SeedContext): string {
  const key = ctx.config.apiKey?.trim();
  if (!key) throw new Error("请在 Lum 设置 → 媒体模型 → A7W · Seedance 2.5 中填写 API Key。");
  return key;
}
function originalId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = value.trim();
  return id && id !== "." && id !== ".." && !/[\x00-\x1f]/.test(id) ? id : undefined;
}
function responseDetail(ctx: SeedContext, body: Record<string, unknown>): string {
  const data = object(body.data);
  for (const value of [body.failure_reason, data.failure_reason, object(body.error).message,
    object(data.error).message, body.error, data.error, body.message, data.message, body.msg, body.code]) {
    if (typeof value !== "string" || !value.trim() || /^HTTP\s*200(?:\s*OK)?[.!。 ]*$/i.test(value.trim())) continue;
    return ctx.tool.errorMessage(value.trim());
  }
  return "";
}
async function readJson(ctx: SeedContext, response: Response, label: string): Promise<Record<string, unknown>> {
  const raw = await response.text();
  let body: Record<string, unknown> = {};
  let valid = false;
  try {
    const value = JSON.parse(raw);
    valid = !!value && typeof value === "object" && !Array.isArray(value);
    body = object(value);
  } catch { /* 网关可能返回 HTML。 */ }
  const failedStatus = body.status === "failed" || object(body.data).status === "failed";
  const code = body.code;
  const rejected = body.success === false || (code != null && ![1, 200, "1", "200", "success", "ok"].includes(code as string | number));
  if (!response.ok || !valid || (!failedStatus && rejected)) {
    const detail = responseDetail(ctx, body) || (!valid ? "平台未返回有效的 JSON 对象" : "平台未提供错误说明");
    const error = Object.assign(new Error(label + "失败（HTTP " + response.status + "）：" + detail), { status: response.status });
    if (label === "A7W 生图" && ([400,401,402,403,404,405,413,415,422,429].includes(response.status) ||
        (response.status === 502 && object(body.error).code === "upstream_error") || (valid && response.ok && rejected))) {
      throw Object.assign(error, { code: "MEDIA_TASK_FAILED" });
    }
    if (label === "提交视频任务" && [400,401,402,403,413,422].includes(response.status)) {
      throw Object.assign(error, { code: "MEDIA_TASK_FAILED" });
    }
    throw error;
  }
  return body;
}
function taskObject(body: Record<string, unknown>): Record<string, unknown> {
  const data = object(body.data);
  for (const record of [body, data]) {
    if (originalId(record.id) && typeof record.status === "string" && record.status.trim()) return record;
  }
  // 按条回执可能把状态放进 task/upstream；外层 taskId 仍是向 A7W 查单的凭证。
  for (const record of [object(data.task), object(body.task), object(data.upstream), object(body.upstream), data, body]) {
    if (typeof record.status === "string" && record.status.trim()) return record;
  }
  return Object.keys(data).length ? data : body;
}
function receiptId(body: Record<string, unknown>): string | undefined {
  const data = object(body.data);
  // 先取平台回执号。参考素材任务的 task.id 可能是另一套上游 UUID。
  for (const record of [body, data, object(data.task), object(body.task), object(data.upstream), object(body.upstream)]) {
    for (const value of [record.taskId, record.id, record.task_id]) {
      const id = originalId(value);
      if (id) return id;
    }
  }
  return undefined;
}
function waitInterval(signal?: AbortSignal, interval = 5000): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, interval);
    function stop() { clearTimeout(timer); reject(signal?.reason); }
    signal?.addEventListener("abort", stop, { once: true });
  });
}
function transient(error: unknown): boolean {
  const status = Number(object(error).status);
  if (status) return status >= 500 || status === 408 || status === 425 || status === 429;
  const name = String(object(error).name || "");
  const code = String(object(error).code || "");
  return ["TypeError", "TimeoutError","AbortError"].includes(name) || /^(?:E(?:CONN|TIMEDOUT|HOST|NET|PIPE|AI_AGAIN)|UND_ERR)/.test(code)
    || /fetch failed|network error|socket|connection (?:reset|closed)|timed out/i.test(String(object(error).message || ""));
}
function outputUrl(url: string): MediaAsset[] {
  return [{ type: "url", url, mediaType: "video", mimeType: "video/mp4" }];
}
async function fetchContent(ctx: SeedContext, key: string, path: string): Promise<MediaAsset[] | undefined> {
  const response = await ctx.tool.fetch(path + "/content", { headers: { Authorization: "Bearer " + key },
    redirect: "manual", signal: AbortSignal.timeout(60000) });
  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    const url = location ? httpsUrl(new URL(location, path + "/content").href) : undefined;
    if (url && url !== path + "/content") return outputUrl(url);
    return undefined;
  }
  if ([202,204,404,409,425].includes(response.status)) return undefined;
  if (!response.ok) throw Object.assign(new Error("成片下载接口返回 HTTP " + response.status), { status: response.status });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type?.startsWith("video/") || type === "application/octet-stream") {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length) return [{ type: "binary", mediaType: "video", mimeType: type.startsWith("video/") ? type : "video/mp4", data: bytes }];
  }
  return undefined;
}
async function pollTask(ctx: SeedContext, key: string, id: string, initial?: Record<string, unknown>): Promise<MediaAsset[]> {
  const path = apiBase + "/videos/" + encodeURIComponent(id);
  const deadline = Date.now() + 30 * 60 * 1000;
  let deliveryDeadline = 0;
  let snapshot = initial;
  let lastError = "";
  while (Date.now() < (deliveryDeadline || deadline)) {
    if (ctx.signal?.aborted) throw ctx.signal.reason;
    try {
      const record = snapshot || taskObject(await readJson(ctx, await ctx.tool.fetch(path, {
        headers: { Authorization: "Bearer " + key }, signal: AbortSignal.timeout(30000),
      }), "查询视频任务"));
      snapshot = undefined;
      const status = String(record.status || "").toLowerCase();
      if (status === "failed" || status === "cancelled" || status === "canceled") {
        throw Object.assign(new Error("A7W 视频任务失败：" + (responseDetail(ctx, record) || "平台未提供具体原因") + "（任务号 " + id + "）"), { code: "MEDIA_TASK_FAILED" });
      }
      if (status === "completed") {
        if (!deliveryDeadline) deliveryDeadline = Date.now() + 120000;
        const apiOrigin = new URL(apiBase).origin;
        for (const value of [record.url, record.video_url, record.content_url]) {
          const url = httpsUrl(value);
          if (!url) continue;
          const parsed = new URL(url);
          if (parsed.origin === apiOrigin && /\/content\/?$/.test(parsed.pathname)) continue;
          return outputUrl(url);
        }
        const asset = await fetchContent(ctx, key, path);
        if (asset) return asset;
      } else if (!["submitting","queued","running","pending","in_progress","processing"].includes(status)) {
        throw new Error("平台返回未识别的任务状态 " + (status || "（空）"));
      }
    } catch (error) {
      if (ctx.signal?.aborted) throw ctx.signal.reason;
      if (object(error).code === "MEDIA_TASK_FAILED") throw error;
      lastError = ctx.tool.errorMessage(object(error).message || String(error));
      if (!transient(error)) throw new Error(lastError + "。原任务号 " + id + "，请按此任务号查询。");
    }
    await waitInterval(ctx.signal);
  }
  const reason = deliveryDeadline ? "平台已完成任务，但尚未交付成片链接，请凭任务号联系 A7W 补交付" : "等待 A7W 任务超时，可在 Lum 继续查询原任务";
  throw new Error(reason + "（任务号 " + id + "）" + (lastError ? "。最后一次查询：" + lastError : ""));
}

type ReferenceKind = "image" | "video" | "audio";
type TimedReference = { url: string; duration: number };
type PreparedReferences = { image_urls?: string[]; videos?: TimedReference[]; audios?: TimedReference[] };
const maxUploadBytes = 200 * 1024 * 1024;
const referenceLabels = { image: "参考图片", video: "参考视频", audio: "参考音频" };
const uploadFormats: Record<ReferenceKind, Record<string, string>> = {
  image: { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" },
  video: { mp4: "video/mp4", mov: "video/quicktime" },
  audio: { mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4" },
};

function referencePrompt(request: VideoRequest): string {
  const names = { image: "图片", video: "视频", audio: "音频" } as const;
  const files = { image: request.images ?? [], video: request.videos ?? [], audio: request.audios ?? [] };
  // 旧请求可能只有按类型分组的附件；有连线顺序时，用其中的下标定位实际上传的文件。
  const order = request.referenceOrder?.length ? request.referenceOrder :
    (["image", "video", "audio"] as const).flatMap(type => files[type].map((_, index) => ({ type, index })));
  const prompt = request.prompt.replace(/@?\{\{\s*ref\s+(\d+)\s*\}\}/gi, (token, digits) => {
    const item = order[Number(digits) - 1];
    if (item?.type === "text") return "参考 " + Number(digits);
    if (!item || !("index" in item) || !Number.isInteger(item.index) || !files[item.type][item.index]) {
      throw new Error("提示词中的 " + token + " 没有对应的参考素材，请重新 @ 选择素材。");
    }
    return "@" + names[item.type] + (item.index + 1);
  });
  if (/\{\{\s*ref\b/i.test(prompt)) throw new Error("参考标记格式无效，请重新 @ 选择素材。");
  const counts: Record<string, number> = { 图片: files.image.length, 视频: files.video.length, 音频: files.audio.length };
  for (const match of prompt.matchAll(/@(图片|视频|音频)(\d+)/g)) {
    const number = Number(match[2]);
    if (number < 1 || number > counts[match[1]!]!) throw new Error(match[0] + " 没有对应的上传素材，请核对参考列表。");
  }
  return prompt;
}

function measuredSeconds(value: unknown): number | undefined {
  if (typeof value !== "number" && typeof value !== "string") return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

// A WAVE container can include tags before or after audio. Only count complete, uncompressed sample frames.
function waveSeconds(bytes: Uint8Array): number | undefined {
  if (bytes.length < 44) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number) => String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return undefined;
  const end = 8 + view.getUint32(4, true);
  if (end < 44 || end > bytes.length) return undefined;
  let byteRate = 0;
  let alignment = 0;
  let sampleBytes = 0;
  let offset = 12;
  while (offset < end) {
    if (offset + 8 > end) return undefined;
    const name = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const start = offset + 8;
    const next = start + size + (size % 2);
    if (next > end) return undefined;
    if (name === "fmt ") {
      if (size < 16 || byteRate) return undefined;
      const codec = view.getUint16(start, true);
      const channels = view.getUint16(start + 2, true);
      const sampleRate = view.getUint32(start + 4, true);
      byteRate = view.getUint32(start + 8, true);
      alignment = view.getUint16(start + 12, true);
      const bits = view.getUint16(start + 14, true);
      const validFormat = (codec === 1 && bits >= 8 && bits <= 64 && bits % 8 === 0) ||
        (codec === 3 && (bits === 32 || bits === 64));
      if (!validFormat || !channels || !sampleRate || alignment !== channels * bits / 8 ||
          byteRate !== sampleRate * alignment) return undefined;
    } else if (name === "data") {
      if (sampleBytes || !size) return undefined;
      sampleBytes = size;
    }
    offset = next;
  }
  return byteRate > 0 && sampleBytes > 0 && sampleBytes % alignment === 0 ? sampleBytes / byteRate : undefined;
}

function uploadFormat(kind: ReferenceKind, media: MediaInput, mime: string | undefined, label: string) {
  const aliases: Record<string, string> = {
    "image/jpg": "image/jpeg", "audio/mp3": "audio/mpeg", "audio/x-wav": "audio/wav",
    "audio/wave": "audio/wav", "audio/vnd.wave": "audio/wav", "audio/x-m4a": "audio/mp4",
    "audio/m4a": "audio/mp4", "video/mov": "video/quicktime",
  };
  const supplied = (mime || media.mimeType || "").split(";")[0].trim().toLowerCase();
  const canonical = aliases[supplied] || supplied;
  const formats = uploadFormats[kind];
  const name = media.name || (media.type === "url" ? new URL(media.url).pathname : "");
  const extension = name.toLowerCase().split(".").pop() || "";
  const generic = !canonical || canonical === "application/octet-stream" || canonical === "binary/octet-stream";
  const entry = Object.entries(formats).find(([ext, type]) => generic ? ext === extension : type === canonical);
  if (entry) return { extension: entry[0], mimeType: entry[1] };
  if (!generic && !new RegExp("^" + kind + "/[a-z0-9.+-]+$").test(canonical)) {
    throw new Error(label + "的实际内容类型与节点类型不符。请检查链接是否指向媒体文件。");
  }
  const suffix = /^[a-z0-9]{1,10}$/.test(extension) ? extension : "bin";
  return { extension: suffix, mimeType: generic ? "application/octet-stream" : canonical };
}

function localMediaBytes(media: Exclude<MediaInput, { type: "url" }>, label: string) {
  if (media.type === "binary") {
    if (!media.data?.byteLength || media.data.byteLength > maxUploadBytes) throw new Error(label + "为空或超过 200 MB。");
    return { bytes: media.data, mime: media.mimeType };
  }
  const prefix = /^data:([^;,]+);base64,/i.exec(media.data);
  const encoded = (prefix ? media.data.slice(prefix[0].length) : media.data).replace(/\s/g, "");
  if (!encoded || encoded.length > Math.ceil(maxUploadBytes / 3) * 4) throw new Error(label + "为空或超过 200 MB。");
  if (encoded.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error(label + "的 Base64 数据无效。");
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > maxUploadBytes) throw new Error(label + "为空或超过 200 MB。");
  return { bytes, mime: prefix?.[1] || media.mimeType };
}

function referenceSignal(ctx: SeedContext) {
  const timeout = AbortSignal.timeout(4 * 60 * 1000);
  return ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
}

function isPublicHost(url: string) {
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, "");
  let publicHost = host.includes(".") && !/(?:^|\.)(?:localhost|local|internal|test|invalid|home|lan)$/.test(host);
  if (/^\d+(?:\.\d+){3}$/.test(host)) {
    const [a, b, c] = host.split(".").map(Number);
    publicHost = a > 0 && a < 224 && a !== 10 && a !== 127 &&
      !(a === 100 && b >= 64 && b <= 127) && !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) && !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)))) &&
      !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) && !(a === 203 && b === 0 && c === 113);
  } else if (host.startsWith("[")) {
    publicHost = /^\[[23][0-9a-f]{3}:/.test(host) && !/^\[(?:2001:db8:|2002:|2001:0:)/.test(host);
  }
  return publicHost;
}

async function readRemoteMedia(ctx: SeedContext, url: string, label: string) {
  if (!isPublicHost(url)) {
    throw new Error(label + "需要公网 HTTPS 文件地址。也可以下载素材后拖入画布。");
  }
  const fallback = label + "链接无法直接读取。请下载原文件后拖入画布，再重新生成。";
  let response: Response;
  try {
    response = await ctx.tool.fetch(url, { credentials: "omit", redirect: "error", signal: referenceSignal(ctx) });
  } catch (error) {
    if (ctx.signal?.aborted) throw error;
    throw new Error(fallback);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(fallback + "（HTTP " + response.status + "）");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    if (Number(response.headers.get("content-length")) > maxUploadBytes) throw new Error(label + "超过 200 MB。");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxUploadBytes) throw new Error(label + "超过 200 MB。");
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  if (!total) throw new Error(fallback);
  return { bytes: Buffer.concat(chunks, total), mime: response.headers.get("content-type") || undefined };
}

async function prepareReference(ctx: SeedContext, key: string, media: MediaInput, kind: ReferenceKind, index: number, forImageGeneration = false, allowHttp = false) {
  const label = referenceLabels[kind] + (index + 1);
  let payload: { bytes: Uint8Array; mime?: string };
  if (media.type === "url") {
    const url = webUrl(media.url, allowHttp);
    if (!url || (forImageGeneration && !isPublicHost(url))) throw new Error(label + "需要有效的公网 " + (allowHttp ? "HTTP(S)" : "HTTPS") + " 地址，也可以直接将原文件拖入画布。");
    if (forImageGeneration && media.mimeType && !/^image\/(?:jpe?g|png|webp)(?:;|$)/i.test(media.mimeType)) {
      throw new Error(label + "请使用 JPG、PNG 或 WebP 图片。");
    }
    const duration = measuredSeconds(object(media).duration);
    if (kind === "image" || duration !== undefined) return { url, duration };
    payload = await readRemoteMedia(ctx, url, label);
  } else {
    payload = localMediaBytes(media, label);
  }
  const format = uploadFormat(kind, media, payload.mime, label);
  if (forImageGeneration && !Object.values(uploadFormats.image).includes(format.mimeType)) {
    throw new Error(label + "请使用 JPG、PNG 或 WebP 图片。");
  }
  const boundary = "----LumSeedance" + Date.now().toString(36) + Math.random().toString(36).slice(2);
  const heading = "--" + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' +
    kind + "-" + (index + 1) + "." + format.extension + '"\r\nContent-Type: ' + format.mimeType + "\r\n\r\n";
  const body = Buffer.concat([Buffer.from(heading), payload.bytes, Buffer.from("\r\n--" + boundary + "--\r\n")]);
  await ctx.reportProgress?.({ stage: "uploading" });
  const response = await ctx.tool.fetch(apiBase + "/upload", {
    method: "POST", redirect: "error", signal: referenceSignal(ctx),
    headers: { Authorization: "Bearer " + key, "Content-Type": "multipart/form-data; boundary=" + boundary },
    body,
  });
  const result = await readJson(ctx, response, label + "上传");
  const data = object(result.data);
  const url = httpsUrl(data.url ?? result.url);
  if (!url) throw new Error(label + "上传后未取得有效的 HTTPS 地址。");
  const duration = measuredSeconds(data.duration) ?? measuredSeconds(result.duration) ??
    measuredSeconds(object(media).duration) ?? (kind === "audio" ? waveSeconds(payload.bytes) : undefined);
  if (kind !== "image" && duration === undefined) {
    throw new Error(label + "已上传，但 A7W 未返回有效时长。请检查素材是否可播放，或重新导出后再试。");
  }
  return { url, duration };
}

async function prepareReferences(ctx: SeedContext, key: string, request: VideoRequest): Promise<PreparedReferences> {
  const result: PreparedReferences = {};
  for (const [index, input] of (request.images ?? []).entries()) {
    const ref = await prepareReference(ctx, key, input, "image", index);
    (result.image_urls ??= []).push(ref.url);
  }
  for (const kind of ["video", "audio"] as const) {
    const field = kind === "video" ? "videos" : "audios";
    for (const [index, input] of (request[field] ?? []).entries()) {
      const ref = await prepareReference(ctx, key, input, kind, index);
      if (ref.duration === undefined) throw new Error(referenceLabels[kind] + (index + 1) + "缺少有效的时长。");
      (result[field] ??= []).push({ url: ref.url, duration: ref.duration });
    }
  }
  return result;
}

const imageModels = ["gpt-image-2.6", "gpt-image-2.6-flare", "gpt-image-2.6-sunburst", "gpt-image-2"];
const nanoModel = "nano-banana-2.1";
// A7W 的档位取值来自实测尺寸表，横竖规格有独立舍入。
const imagePresetPixels: Record<string, Record<"1k" | "2k" | "4k", string>> = {
  "1:1":  { "1k": "832x832",  "2k": "1536x1536", "4k": "2880x2880" },
  "16:9": { "1k": "1120x624", "2k": "2048x1152", "4k": "3840x2160" },
  "9:16": { "1k": "624x1104", "2k": "1152x2048", "4k": "2160x3840" },
  "4:3":  { "1k": "960x720",  "2k": "1776x1328", "4k": "3312x2480" },
  "3:4":  { "1k": "720x960",  "2k": "1328x1776", "4k": "2480x3312" },
  "21:9": { "1k": "1280x544", "2k": "2352x1008", "4k": "4384x1872" },
  "3:2":  { "1k": "1024x688", "2k": "1888x1264", "4k": "3520x2352" },
  "2:3":  { "1k": "688x1040", "2k": "1248x1872", "4k": "2336x3504" },
  "4:5":  { "1k": "752x944",  "2k": "1376x1728", "4k": "2576x3216" },
  "5:4":  { "1k": "928x736",  "2k": "1712x1376", "4k": "3216x2576" },
};

function imageDimensions(request: ImageRequest) {
  const custom = request.other?.pixelSize;
  if (custom !== undefined && typeof custom !== "string") throw new Error("精确像素须填写宽×高，例如 2560x1440。");
  const exact = typeof custom === "string" ? custom.trim() : "";
  const size = (exact || request.size || "1K").trim().toLowerCase();
  if (!exact && (size === "1k" || size === "2k" || size === "4k")) {
    if (request.model === "gpt-image-2" && size !== "1k") throw new Error("GPT Image 2 普通版仅支持 1K，请改用 GPT Image 2.6 获取更高分辨率。");
    const ratio = request.ratio || "1:1";
    if (!Object.hasOwn(imagePresetPixels, ratio)) throw new Error("不支持的图片比例：" + ratio);
    return { resolution: size, aspect_ratio: ratio, size: imagePresetPixels[ratio]![size] };
  }
  if (request.model === "gpt-image-2") throw new Error("GPT Image 2 普通版仅支持 1K 档位，精确像素请使用 GPT Image 2.6 系列。");
  const pixels = /^(\d+)\s*[x×]\s*(\d+)$/.exec(size);
  if (!pixels) throw new Error("图片尺寸须选择 1K、2K、4K，或填写宽×高，例如 2560x1440。");
  const width = Number(pixels[1]), height = Number(pixels[2]);
  const area = width * height;
  if (width < 1 || height < 1 || area < 655360 || area > 8294400) {
    throw new Error("自定义图片尺寸须在 655360 至 8294400 像素之间。");
  }
  return { size: width + "x" + height };
}

async function prepareImagePayload(ctx: SeedContext, key: string, request: ImageRequest) {
  const nano = request.model === nanoModel;
  if (!nano && !imageModels.includes(request.model)) throw new Error("请选择此供应商支持的图片模型。");
  const prompt = request.prompt?.trim();
  if (!prompt) throw new Error("请填写图片提示词。");
  if (request.mask) throw new Error("A7W 生图接口支持参考图，未提供蒙版参数。");
  const n = request.n ?? 1;
  if (!Number.isSafeInteger(n) || n < 1) throw new Error("生成张数须为正整数。");
  const imageSize = (request.size || "1K").trim().toUpperCase();
  if (nano) {
    if (n !== 1) throw new Error("Nano-Banana 2.1 每个任务生成一张图，请选择 1 张。");
    if (!["1K", "2K", "4K"].includes(imageSize)) throw new Error("Nano-Banana 2.1 请选择 1K、2K 或 4K。");
    if (request.ratio && !["1:1", "16:9", "9:16", "4:3", "3:4"].includes(request.ratio)) throw new Error("Nano-Banana 2.1 不支持所选画幅。");
  }
  const dimensions = nano ? undefined : imageDimensions(request);
  const references = request.images ?? [];
  const limit = nano ? 10 : 9;
  if (references.length > limit) throw new Error("该模型最多支持 " + limit + " 张参考图。");
  const urls: string[] = [];
  for (const [index, input] of references.entries()) {
    const reference = await prepareReference(ctx, key, input, "image", index, true, nano);
    urls.push(reference.url);
  }
  if (nano) return { model: request.model, prompt, image_size: imageSize, ...(request.ratio ? { aspect_ratio: request.ratio } : {}), ...(urls.length ? { urls } : {}) };
  return { model: request.model, prompt, n, ...dimensions, ...(urls.length ? { image_urls: urls } : {}) };
}

async function pollNanoImage(ctx: SeedContext, key: string, id: string, initial?: Record<string, unknown>): Promise<MediaAsset[]> {
  const deadline = Date.now() + 5 * 60_000;
  let record = initial;
  while (Date.now() < deadline) {
    ctx.signal?.throwIfAborted();
    if (!record) {
      try {
        const response = await ctx.tool.fetch(apiBase + "/tasks/" + encodeURIComponent(id), {
          headers: { Authorization: "Bearer " + key }, redirect: "error", signal: AbortSignal.timeout(30_000),
        });
        record = taskObject(await readJson(ctx, response, "查询 Nano-Banana 图片"));
      } catch (error) {
        ctx.signal?.throwIfAborted();
        if (!transient(error)) throw error;
      }
    }
    if (record) {
      const returnedId = originalId(record.task_id) ?? originalId(record.id);
      if ((returnedId && returnedId !== id) || (record.model && record.model !== nanoModel)) throw new Error("A7W 返回的任务与原图片任务 " + id + " 不匹配。");
      if (record.status === "failed") throw Object.assign(new Error("Nano-Banana 生图失败：" + (responseDetail(ctx, record) || "请在平台查看任务 " + id)), { code: "MEDIA_TASK_FAILED" });
      if (record.status === "completed") {
        const url = [record.url, record.image_url, record.result_url].map(httpsUrl).find(value => value && isPublicHost(value));
        if (!url) throw new Error("A7W 已完成任务 " + id + "，但未返回有效的成图地址，可复查原任务。");
        return [{ type: "url", mediaType: "image", url }];
      }
      if (record.status !== "processing" && record.status !== "queued" && record.status !== "pending") throw new Error("A7W 图片任务状态未确认，可复查原任务 " + id + "。");
    }
    record = undefined;
    await waitInterval(ctx.signal);
  }
  throw new Error("等待 Nano-Banana 成图超时，可复查原任务 " + id + "。");
}

const flashTiers: Record<string, number> = { "480p": 480, "720p": 720, "1080p": 1080, "4k": 2160 };
const flashPollInterval = 20000;

function flashOptions(ctx: SeedContext, request: VideoUpscalePreparationRequest) {
  getKey(ctx);
  const { metadata } = request.source;
  const { options } = request;
  const preset = options.outputPreset ?? "default";
  const tier = preset === "default" ? undefined : preset;
  if (request.operation !== "upscale" || request.model !== "flashvsr" || (tier !== undefined && !Object.hasOwn(flashTiers, tier))) throw new Error("请选择 A7W FlashVSR 支持的超分档位。");
  if (metadata.mimeType !== "video/mp4" || !Number.isSafeInteger(metadata.size) || metadata.size < 1 || metadata.size > 200000000) throw new Error("Lum 的 FlashVSR 接入支持 200 MB 以内的 MP4 视频。");
  const duration = metadata.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0 || duration > 30) throw new Error("FlashVSR 需要可识别时长的视频，最长 30 秒。较长的视频请先切段。");
  const scale = tier ? 1 : 2;
  if (options.width !== metadata.width * scale || options.height !== metadata.height * scale) throw new Error(tier ? "固定档的实际尺寸由平台决定，请保留源视频尺寸设置。" : "FlashVSR 默认档须选择原视频宽高各 2 倍。");
  if (tier) {
    const shortEdge = Math.min(metadata.width, metadata.height);
    if (flashTiers[tier]! < shortEdge || flashTiers[tier]! > shortEdge * 16) throw new Error("所选档位超过 Lum 对原视频的 1–16 倍增强范围，请选择适合源尺寸的档位。");
  }
  if (options.interpolation !== "none" || options.slowMotion !== 1 || options.audio !== "preserve" ||
    (options.fps !== undefined && (!metadata.fps || Math.abs(options.fps - metadata.fps) > 0.001))) throw new Error("FlashVSR 保持原速、原帧率和音轨。");
  const bitRate = options.bitRate ?? 10;
  const queryLimit = ctx.config.flashQueryLimit ?? 12;
  if (!Number.isInteger(bitRate) || bitRate < 1 || bitRate > 20) throw new Error("FlashVSR 码率须为 1–20 的整数。");
  if (!Number.isInteger(queryLimit) || queryLimit < 1 || queryLimit > 120) throw new Error("FlashVSR 自动查询上限须为 1–120 的整数。");
  return { tier, duration, bitRate, queryLimit };
}

function flashReceipt(value: unknown): string | number {
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) return value;
  if (typeof value === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(value)) return value;
  throw new Error("A7W 未返回有效的 FlashVSR 原始任务号。");
}

async function flashCall(ctx: SeedContext, action: "submit" | "query", payload: object) {
  const response = await ctx.tool.fetch(apiBase + "/apps/flashvsr/" + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { Authorization: "Bearer " + getKey(ctx), Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  const body = object(await response.json().catch(() => null));
  const ok = body.code === undefined || body.code === 1 || body.code === "1";
  if (!response.ok || !ok || body.success === false || body.error || !Object.keys(body).length) {
    const message = responseDetail(ctx, body) || "平台未提供具体原因";
    const error = new Error("FlashVSR " + (action === "submit" ? "提交" : "查询") + "失败（HTTP " + response.status + "）：" + message);
    const rejected = [400,401,402,403,404,405,413,415,422,429].includes(response.status) ||
      response.ok && (body.code === 0 || body.code === "0" || ["invalid_request","insufficient_points","unauthorized","config_error"].includes(String(object(body.error).code)));
    if (action === "submit" && rejected) throw Object.assign(error, { code: "MEDIA_TASK_FAILED" });
    throw error;
  }
  return body;
}

async function flashPoll(ctx: SeedContext, taskId: string | number, limit: number, nextQueryAt: number): Promise<MediaAsset[]> {
  for (let attempt = 0; attempt < limit; attempt++) {
    const delay = Math.min(flashPollInterval, nextQueryAt - Date.now());
    if (delay > 0) await waitInterval(ctx.signal, delay);
    ctx.signal?.throwIfAborted();
    nextQueryAt = Date.now() + flashPollInterval;
    const checkpoint = { kind: "a7wFlashVsr", taskId, stage: "poll", nextQueryAt };
    await ctx.saveTaskData?.(checkpoint);
    let body: Record<string, unknown>;
    try { body = await flashCall(ctx, "query", { task_id: taskId }); }
    catch (error) {
      ctx.signal?.throwIfAborted();
      throw new Error(ctx.tool.errorMessage(object(error).message || String(error)) + "。请复查原任务 " + taskId + "。");
    }
    const data = object(body.data);
    const nested = object(data.result);
    const record = nested.status !== undefined ? nested : data.status !== undefined ? data : body;
    for (const item of [body, data, record]) {
      if (item.task_id !== undefined && String(flashReceipt(item.task_id)) !== String(taskId)) throw new Error("平台查询返回了不同任务号，请核对原任务 " + taskId + "。");
    }
    if (record.status === "failed" || record.status === "cancelled") throw Object.assign(new Error("FlashVSR 任务 " + taskId + (record.status === "failed" ? " 失败：" : " 已取消：") + (responseDetail(ctx, record) || "请查看供应商任务记录")), { code: "MEDIA_TASK_FAILED" });
    if (record.status === "completed") {
      const url = httpsUrl(object(record.result).video_url ?? record.video_url);
      if (!url || !isPublicHost(url)) throw new Error("FlashVSR 原任务 " + taskId + " 已完成，平台未返回可下载的公网 HTTPS 成片。");
      await ctx.saveTaskData?.({ ...checkpoint, stage: "download", remoteStatus: "completed" });
      return outputUrl(url);
    }
    if (record.status !== "pending" && record.status !== "processing") throw new Error("FlashVSR 原任务 " + taskId + " 的状态无法识别，请复查原任务。");
    await ctx.saveTaskData?.({ ...checkpoint, remoteStatus: record.status });
  }
  throw new Error("FlashVSR 原任务 " + taskId + " 仍在排队或处理中。已达到本轮查询上限，稍后可复查同一任务，每次查询 2 点。");
}

export default {
  id: "a7wSeedance25",
  label: "A7W · Seedance 2.5",
  version: "1.5.0",
  apiUrl: "https://api.a7w.cn/api/v1",
  readme: "填写一个 A7W API Key，可在资产中心和图片生成节点使用 GPT Image 或 Nano-Banana 2.1（雪天），在视频生成节点使用 Seedance 2.5。\n\nNano-Banana 2.1 支持文生图和最多 10 张参考图编辑，每次生成 1 张，1K、2K、4K 均为 9.5 点/张。提交后按任务号查询，断线可复查原任务。[Nano-Banana 2.1 接口文档](https://api.a7w.cn/docs.html#/docs/nano-banana-2-1)\n\nGPT Image 支持文生图和 1–9 张 JPG、PNG、WebP 参考图，按接入顺序发送。GPT Image 2 普通版支持 1K，2.6 系列支持 1K、2K、4K 和精确像素。选择档位和画幅时，Lum 一并提交目标像素，如 4K 竖版 9:16 提交 2160×3840。手填精确像素时优先采用手填值。交付尺寸以上游实际返回的图片文件为准。每次生成只提交一次，尺寸不符也不会触发二次生成或扣费。实际费用以 A7W 账户结算为准。\n\nM-Seedance2.5 Pro（SK-sd2.5-u / seedance-2.5-pro）使用同一 A7W API Key。支持 5–30 整秒，默认 10 秒，画幅为 16:9 或 9:16。480p、720p、1080p 每秒分别为 34.5、49.5、97.5 点。可输入纯文本，或引用最多 24 张图、10 段视频、10 段音频。[A7W 视频接口文档](https://api.a7w.cn/api-doc-sd.html)\n\n原有 Seedance 2.5 线路支持 4–30 秒，默认 5 秒。480p、720p 按秒计费，多参考版固定 720p、930 点/条。视频提示词建议不超过 1200 字，参考图建议每张不超过 2 MB。本地参考素材将上传到 A7W 用于本次生成。提示词用 @图片1、@视频1、@音频1 对应各类上传列表，各自从 1 开始编号；画布和故事板中选定的素材引用会在提交前转换。\n\n视频节点的「超分」提供 FlashVSR 默认宽高 2 倍及 480P、720P、1080P、4K 档。固定清晰度由平台按源画幅输出。Lum 支持 200 MB 以内、最长 30 秒的 MP4，保留原声，输出 H.264 MP4。点击开始超分后，Lum 校验并上传源片，向 A7W 提交一次。普通档每秒 8 点，4K 每秒 16 点，最低按 5 秒计。Lum 每 20 秒查询一次，每次 2 点；默认最多自动查 12 次。主动复查只查原任务一次。平台任务失败按文档退还提交费，已发生的查询费不退。\n\n[FlashVSR 官方接口、价格与示例](https://api.a7w.cn/docs.html#/docs/flashvsr)",
  rules: [
    { type: "input", field: "apiKey", title: "A7W API Key", value: "", props: { type: "password", showPassword: true, autocomplete: "off", placeholder: "填写 A7W 提供的 API Key" } },
    { type: "inputNumber", field: "flashQueryLimit", title: "FlashVSR 每笔任务自动查询上限（2 点/次）", value: 12, props: { min: 1, max: 120, step: 1, precision: 0 } },
  ],
  models: [
    {
      id: "seedance-2.5-480p", label: "Seedance 2.5 480p（按秒）", type: "video",
      mode: ["text", ["imageReference:30", "videoReference:5", "audioReference:5"]], audio: false,
      imageRatios: ["16:9","9:16","1:1","4:3","3:4","21:9"],
      durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["480p"] }],
    },
    {
      id: "seedance-2.5-720p", label: "Seedance 2.5 720p（按秒）", type: "video",
      mode: ["text", ["imageReference:30", "videoReference:5", "audioReference:5"]], audio: false,
      imageRatios: ["16:9","9:16","1:1","4:3","3:4","21:9"],
      durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p"] }],
    },
    {
      id: "seedance-2.5-ref", label: "Seedance 2.5 多参考 · 720p（按条）", type: "video",
      mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]], audio: false,
      imageRatios: ["16:9","9:16","1:1","4:3","3:4","21:9"],
      durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p"] }],
    },
    {
      id: "SK-sd2.5-u", label: "M-Seedance2.5 Pro（按秒）", type: "video",
      mode: ["text", ["imageReference:24", "videoReference:10", "audioReference:10"]], audio: false,
      imageRatios: ["16:9", "9:16"],
      durationResolutionMap: [{ duration: [10,5,6,7,8,9,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["480p","720p","1080p"] }],
    },
    {
      id: "gpt-image-2.6", label: "GPT Image 2.6", type: "image", mode: ["text", ["imageReference:9"]], imageBatchMax: 4,
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "3:2", "2:3", "4:5", "5:4"],
      rules: [{ type: "input", field: "pixelSize", title: "精确像素（可选）", value: "", props: { placeholder: "例如 2560x1440，将覆盖画幅和档位" } }],
    },
    {
      id: "gpt-image-2.6-flare", label: "GPT Image 2.6 Flare", type: "image", mode: ["text", ["imageReference:9"]], imageBatchMax: 4,
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "3:2", "2:3", "4:5", "5:4"],
      rules: [{ type: "input", field: "pixelSize", title: "精确像素（可选）", value: "", props: { placeholder: "例如 2560x1440，将覆盖画幅和档位" } }],
    },
    {
      id: "gpt-image-2.6-sunburst", label: "GPT Image 2.6 Sunburst", type: "image", mode: ["text", ["imageReference:9"]], imageBatchMax: 4,
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "3:2", "2:3", "4:5", "5:4"],
      rules: [{ type: "input", field: "pixelSize", title: "精确像素（可选）", value: "", props: { placeholder: "例如 2560x1440，将覆盖画幅和档位" } }],
    },
    {
      id: "gpt-image-2", label: "GPT Image 2", type: "image", mode: ["text", ["imageReference:9"]], imageBatchMax: 4,
      imageSizes: ["1K"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4", "21:9", "3:2", "2:3", "4:5", "5:4"],
    },
    {
      id: "nano-banana-2.1", label: "Nano-Banana 2.1（雪天）", type: "image", mode: ["text", ["imageReference:10"]],
      imageSizes: ["1K", "2K", "4K"], imageRatios: ["1:1", "16:9", "9:16", "4:3", "3:4"],
    },
    {
      id: "flashvsr", label: "FlashVSR 视频超分", type: "video", operation: "upscale",
      enhancementCapabilities: {
        unitPricing: { pointsPerSecond: 8, minimumSeconds: 5, pointsPerQuery: 2 },
        outputPresets: [
          { id: "default", label: "宽高 2 倍", pointsPerSecond: 8, scale: 2 },
          { id: "480p", label: "480P", pointsPerSecond: 8 },
          { id: "720p", label: "720P", pointsPerSecond: 8 },
          { id: "1080p", label: "1080P", pointsPerSecond: 8 },
          { id: "4k", label: "4K", pointsPerSecond: 16 },
        ],
        bitRateRange: { min: 1, max: 20, default: 10 },
        maxInputBytes: 200000000, maxOutputBytes: 2000000000, maxWidth: 32000, maxHeight: 32000, maxPixels: 1024000000,
        maxScale: 16, maxDuration: 30, minFps: 0.01, maxFps: 240, interpolation: ["none"], slowMotion: [1], audio: ["preserve"],
      },
    },
  ],
  async getPrice(request: ProviderPriceRequest): Promise<ProviderPrice | null> {
    if (request.type === "image" && request.model === nanoModel) return (request.n ?? 1) === 1
      ? { price: "9.5 点", tips: "每个任务一张，1K、2K、4K 同价。" } : null;
    if (request.type === "image" && imageModels.includes(request.model)) {
      const n = request.n ?? 1;
      if (!Number.isSafeInteger(n) || n < 1) return null;
      return { price: request.model === "gpt-image-2" ? (4.6 * n).toFixed(1) + " 点（参考）" : (6 * n) + " 点起",
        tips: "按 " + n + " 张估算，具体模型、分辨率和实际扣费以 A7W 账户为准。" };
    }
    if (request.type !== "video" || !Object.hasOwn(modelSpecs, request.model)) return null;
    const spec = modelSpecs[request.model];
    const seconds = request.duration ?? spec.defaultSeconds;
    const resolution = request.resolution?.toLowerCase() || spec.defaultResolution;
    if (!Number.isInteger(seconds) || seconds < spec.minSeconds || seconds > 30 || !Object.hasOwn(spec.rates, resolution)) return null;
    const [min, max] = spec.rates[resolution];
    if (spec.perTask) return { price: min + " 点", tips: "按条计费，930 点/条（¥9.30）。" };
    if (min === max) return { price: (seconds * min) + " 点", tips: resolution + " · " + seconds + " 秒 × " + min + " 点/秒。" };
    return { price: (seconds * min) + "–" + (seconds * max) + " 点",
      tips: seconds + " 秒 × " + min + "–" + max + " 点/秒。实际扣费以接单返回的点数为准。" };
  },
  async generateImage(this: SeedContext, request: ImageRequest): Promise<MediaAsset[]> {
    const nano = request.model === nanoModel;
    let key: string;
    let payload: Awaited<ReturnType<typeof prepareImagePayload>>;
    try {
      key = getKey(this);
      payload = await prepareImagePayload(this, key, request);
    } catch (error) {
      if (this.signal?.aborted) throw this.signal.reason;
      throw Object.assign(new Error("尚未提交生图：" + this.tool.errorMessage(object(error).message || String(error))), { code: "MEDIA_TASK_FAILED" });
    }
    this.signal?.throwIfAborted();
    const timeout = AbortSignal.timeout(300_000);
    const signal = this.signal ? AbortSignal.any([this.signal, timeout]) : timeout;
    let result: Record<string, unknown>;
    try {
      await this.reportProgress?.({ stage: "submitting" });
      const response = await this.tool.fetch(apiBase + (nano ? "/tasks" : "/images/generations"), {
        method: "POST", redirect: "error", signal,
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      result = await readJson(this, response, "A7W 生图");
    } catch (error) {
      if (this.signal?.aborted) throw this.signal.reason;
      if (object(error).code === "MEDIA_TASK_FAILED") throw error;
      const detail = this.tool.errorMessage(object(error).message || String(error));
      if (nano) throw new Error(detail + "。Nano-Banana 接单结果未确认，请先在 A7W 核对任务记录。");
      throw new Error(detail + "。A7W 生图为同步接口，请先在平台确认出图和扣点记录再重新生成。");
    }
    if (nano) {
      const record = taskObject(result);
      const id = originalId(record.task_id) ?? receiptId(result);
      if (!id && record.status === "failed") throw Object.assign(new Error("Nano-Banana 生图失败：" + responseDetail(this, record)), { code: "MEDIA_TASK_FAILED" });
      if (!id) throw new Error("A7W 未返回 Nano-Banana 任务号，请先在平台核对接单记录。");
      try { await this.saveTaskData?.({ model: nanoModel, taskId: id }); }
      catch { throw new Error("Nano-Banana 任务已接单，但任务号未保存，请按 " + id + " 查询。"); }
      if (record.status !== "failed") await this.reportProgress?.({ stage: "accepted", externalTaskId: id });
      return pollNanoImage(this, key, id, record.status ? record : undefined);
    }
    if (result.error || result.status === "failed") {
      throw Object.assign(new Error("A7W 生图失败：" + (responseDetail(this, result) || "平台未提供错误说明")), { code: "MEDIA_TASK_FAILED" });
    }
    if (!Array.isArray(result.data) || !result.data.length) {
      throw new Error("A7W 生图响应缺少 data 中的图片地址，请在平台核对出图记录。");
    }
    return result.data.map(item => {
      const url = httpsUrl(object(item).url);
      if (!url || !isPublicHost(url)) throw new Error("A7W 返回了无效的图片地址，请核对平台出图记录。");
      return { type: "url", mediaType: "image", url };
    });
  },
  async generateVideo(this: SeedContext, request: VideoRequest): Promise<MediaAsset[]> {
    const key = getKey(this);
    if (!Object.hasOwn(modelSpecs, request.model)) throw new Error("请选择 A7W Seedance 2.5 供应商中的一个视频模型。");
    const spec = modelSpecs[request.model];
    const seconds = request.duration ?? spec.defaultSeconds;
    if (!Number.isInteger(seconds) || seconds < spec.minSeconds || seconds > 30) throw new Error("视频时长须为 " + spec.minSeconds + "–30 之间的整数秒。");
    const resolution = request.resolution?.toLowerCase() || spec.defaultResolution;
    if (!Object.hasOwn(spec.rates, resolution)) throw new Error("所选模型支持的分辨率为 " + Object.keys(spec.rates).join("、") + "。");
    const ratio = request.ratio || "16:9";
    if (!spec.ratios.includes(ratio)) throw new Error("不支持的画面比例：" + ratio);
    if (request.firstFrame || request.lastFrame) throw new Error("该接口支持参考图，请使用参考模式连接图片。");
    if ((request.images?.length || 0) > spec.images || (request.videos?.length || 0) > spec.clips || (request.audios?.length || 0) > spec.clips) {
      throw new Error("所选模型最多支持 " + spec.images + " 张参考图、" + spec.clips + " 段参考视频和 " + spec.clips + " 段参考音频。");
    }
    if (!request.prompt?.trim()) throw new Error("请填写视频提示词。");
    const prompt = referencePrompt(request).trim();
    if (!prompt) throw new Error("请填写视频提示词。");
    if (request.model === "SK-sd2.5-u" && Array.from(prompt).length > 10000) throw new Error("M-Seedance2.5 Pro 的提示词最多 10000 个字符。");
    const references = await prepareReferences(this, key, request);
    const payload = { model: request.model, prompt, seconds, resolution, aspect_ratio: ratio, ...references };
    if (this.signal?.aborted) throw this.signal.reason;
    await this.reportProgress?.({ stage: "submitting" });
    const result = await readJson(this, await this.tool.fetch(apiBase + "/videos/generations", {
      method: "POST", headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify(payload), signal: AbortSignal.timeout(60000),
    }), "提交视频任务");
    const record = taskObject(result);
    if (result.ok === false || object(result.data).ok === false) {
      throw new Error("A7W 提交视频任务失败：" + (responseDetail(this, result) || "平台未提供错误说明"));
    }
    const taskId = receiptId(result);
    if (!taskId) throw new Error("A7W 未返回原始任务号。请先在平台核对是否接单，再决定是否重新生成。");
    const saved: ProviderTaskData = { taskId, model: request.model };
    const points = result.points ?? object(result.data).points ?? record.points;
    if (typeof points === "number" && Number.isFinite(points)) saved.points = points;
    try { await this.saveTaskData?.(saved); }
    catch { throw new Error("A7W 已接单，但 Lum 未能保存原任务号 " + taskId + "。请按此号查询，避免重复提交。"); }
    const status = String(record.status || "").toLowerCase();
    const failed = ["failed","cancelled","canceled"].includes(status);
    if (!failed) await this.reportProgress?.({ stage: "accepted", externalTaskId: taskId });
    const terminal = status === "completed" || failed;
    return pollTask(this, key, taskId, terminal ? record : undefined);
  },
  async startVideoUpscale(this: SeedContext, request: VideoUpscalePreparationRequest): Promise<MediaAsset[]> {
    let settings: ReturnType<typeof flashOptions>;
    try { settings = flashOptions(this, request); }
    catch (error) { throw Object.assign(new Error(error instanceof Error ? error.message : String(error)), { code: "MEDIA_TASK_FAILED" }); }
    const { tier, duration, bitRate, queryLimit } = settings;
    if (!this.saveTaskData || !request.source.uploadTemporary) throw new Error("当前 Lum 缺少 FlashVSR 安全上传或保存原任务号的能力，请更新 Lum。");
    this.signal?.throwIfAborted();
    const inputUrl = httpsUrl(await request.source.uploadTemporary());
    if (!inputUrl || !isPublicHost(inputUrl)) throw new Error("A7W 临时上传未返回有效的公网 HTTPS 视频地址。");
    this.signal?.throwIfAborted();
    let taskId: string | number;
    try {
      const body = await flashCall(this, "submit", { input_url: inputUrl, ...(tier ? { resolution: tier } : {}), bit_rate: bitRate, duration });
      taskId = flashReceipt(object(body.data).task_id ?? body.task_id);
    } catch (error) {
      if (object(error).code === "MEDIA_TASK_FAILED") throw error;
      throw new Error("FlashVSR 接单结果未确认。请先在 A7W 核对订单，避免重复计费。" + this.tool.errorMessage(object(error).message || String(error)));
    }
    const nextQueryAt = Date.now() + flashPollInterval;
    try { await this.saveTaskData({ kind: "a7wFlashVsr", taskId, stage: "poll", nextQueryAt }); }
    catch { throw new Error("FlashVSR 已接单 " + taskId + "，但 Lum 未能保存任务号，请到平台核对。"); }
    return flashPoll(this, taskId, queryLimit, nextQueryAt);
  },
  async resumeTask(this: SeedContext, data: ProviderTaskData): Promise<MediaAsset[]> {
    if (data.kind === "a7wFlashVsr") {
      return flashPoll(this, flashReceipt(data.taskId), 1, typeof data.nextQueryAt === "number" ? data.nextQueryAt : 0);
    }
    const id = originalId(data.taskId);
    if (!id) throw new Error("缺少 A7W 提交接口返回的原始任务号，无法恢复。");
    if (data.model === nanoModel) return pollNanoImage(this, getKey(this), id);
    return pollTask(this, getKey(this), id);
  },
};
