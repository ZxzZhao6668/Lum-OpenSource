const apiBase = "https://ai.ljvideo.cn/api/open/v1";
const fullModel = "model-380022936238553345";
const packModel = "model-102195989758083702";
const flashModel = "model-2277449619184052938";
const wanModel = "model-179679741658430001";
const imageModel = "model-385837933698625536";
const videoRatios = ["16:9", "9:16", "4:3", "1:1", "3:4", "21:9"];
const imageRatios = [...videoRatios, "3:2", "2:3"];
type VideoModelSpec = {
  variants: Record<string, { minSeconds: number; credits: number }>;
  images: number; videos: number; audios: number; maxReferenceSeconds: number;
  perSecond?: boolean; frames?: "first" | "firstLast"; ratios?: string[];
  maxAudioSeconds?: number; maxCombinedVideoSeconds?: number;
};
const videoModels: Record<string, VideoModelSpec> = {
  [fullModel]: { variants: { "720P": { minSeconds: 4, credits: 5.5 } }, images: 30, videos: 10, audios: 10, maxReferenceSeconds: 15 },
  [packModel]: {
    variants: { "480P": { minSeconds: 4, credits: 0.223 }, "720P": { minSeconds: 4, credits: 0.371 },
      "1080P": { minSeconds: 4, credits: 1.185 }, "4K": { minSeconds: 4, credits: 1.833 } },
    images: 30, videos: 0, audios: 10, maxReferenceSeconds: 0, perSecond: true, frames: "firstLast",
  },
  [flashModel]: {
    variants: { "720P": { minSeconds: 5, credits: 3 }, "1080P": { minSeconds: 4, credits: 3 } },
    images: 10, videos: 5, audios: 5, maxReferenceSeconds: 30,
  },
  [wanModel]: {
    variants: { "720P": { minSeconds: 2, credits: 1.5 }, "1080P": { minSeconds: 2, credits: 1.5 },
      "2K": { minSeconds: 2, credits: 1.5 }, "4K": { minSeconds: 2, credits: 1.5 } },
    ratios: ["16:9","9:16","1:1","4:3","3:4"], frames: "first",
    images: 10, videos: 5, audios: 5, maxReferenceSeconds: 15, maxAudioSeconds: 15, maxCombinedVideoSeconds: 30,
  },
};
const rules = [
  { type: "input", field: "apiKey", title: "灵境创作 API Key", value: "", props: { type: "password", showPassword: true, autocomplete: "off" } },
] as const;
type Context = ProviderContext<{ apiKey: string }>;
type Kind = "image" | "video" | "audio";
type Reference = { type: Kind; role: string; input: MediaInput };
type Parameters = { model: string; variant?: string; resolution: string; aspect_ratio: string; prompt: string; duration?: number };
type RecordData = Record<string, unknown>;

function record(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordData : {};
}
function failed(message: string) {
  return Object.assign(new Error(message), { code: "MEDIA_TASK_FAILED" });
}
function videoSettings(request: { model: string; resolution?: string; duration?: number; ratio?: string }) {
  if (!Object.hasOwn(videoModels, request.model)) throw failed("请选择灵境创作的视频模型。");
  const spec = videoModels[request.model]!;
  if (request.ratio && spec.ratios && !spec.ratios.includes(request.ratio)) throw failed("该模型支持的画幅为 " + spec.ratios.join("、") + "。");
  const variant = (request.resolution || "720p").toUpperCase();
  if (!Object.hasOwn(spec.variants, variant)) throw failed("该模型不支持所选分辨率。");
  const { minSeconds, credits } = spec.variants[variant]!;
  const duration = request.duration ?? 5;
  if (!Number.isInteger(duration) || duration < minSeconds || duration > 30) throw failed(variant + " 视频时长须为 " + minSeconds + " 至 30 的整数秒。");
  return { spec, variant, duration, credits };
}
function uniqueId() {
  return "lum-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
}
function taskId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9]{1,30}$/.test(value);
}
function key(ctx: Context) {
  const value = ctx.config.apiKey?.trim();
  if (!value) throw failed("请先在灵境创作的媒体模型设置中填写 API Key。");
  return value;
}
function publicUrl(value: unknown) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    if (url.username || url.password || (!host.includes(".") && !host.startsWith("[")) ||
        /(?:^|\.)(localhost|local|internal|home|lan)$/.test(host)) return undefined;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      const [a, b] = host.split(".").map(Number);
      if (!a || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 || a === 172 && b! >= 16 && b! <= 31 ||
          a === 192 && b === 168 || a === 100 && b! >= 64 && b! <= 127) return undefined;
    } else if (host.startsWith("[") && (!/^\[[23][a-f0-9]{3}:/.test(host) || /^\[(?:2001:db8:|2002:)/.test(host))) return undefined;
    return url.href;
  } catch { return undefined; }
}

async function api(ctx: Context, path: string, init: RequestInit = {}, timeout = 60000) {
  const response = await ctx.tool.fetch(apiBase + path, { ...init, redirect: "error", signal: AbortSignal.timeout(timeout),
    headers: { "X-API-Key": key(ctx), ...init.headers } });
  const body = record(await response.json().catch(() => null));
  if (!response.ok || body.code !== 200) {
    const detail = ctx.tool.errorMessage(body) || "平台未返回有效响应";
    const message = "灵境创作（HTTP " + response.status + "，业务码 " + (body.code ?? "未知") + "）：" + detail;
    // 仅生成接口的明确请求拒绝属于未接单，其余提交异常保留核对提示。
    if (path.endsWith("/generations") && [400,401,403,404,405,413,415,422,429,1001,1002,1003].includes(Number(body.code ?? response.status))) throw failed(message);
    throw new Error(message);
  }
  return record(body.data);
}

function reference(type: Kind, inputs: MediaInput[] = []): Reference[] {
  return inputs.map(input => ({ type, role: "reference_" + type, input }));
}
function videoSeconds(value: unknown) {
  const duration = Number(value);
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}
function validateReferenceDurations(spec: VideoModelSpec, outputSeconds: number, video: number, audio: number) {
  if (video > spec.maxReferenceSeconds) throw failed("参考视频总时长不能超过 " + spec.maxReferenceSeconds + " 秒。");
  if (spec.maxAudioSeconds !== undefined && audio > spec.maxAudioSeconds) throw failed("参考音频总时长不能超过 " + spec.maxAudioSeconds + " 秒。");
  if (spec.maxCombinedVideoSeconds !== undefined && video + outputSeconds > spec.maxCombinedVideoSeconds) {
    throw failed("参考视频和成片的时长合计不能超过 " + spec.maxCombinedVideoSeconds + " 秒。");
  }
}
function videoPrompt(request: VideoRequest) {
  const files = { image: request.images ?? [], video: request.videos ?? [], audio: request.audios ?? [] };
  const labels = { image: "图片", video: "视频", audio: "音频" };
  const frames: NonNullable<VideoRequest["referenceOrder"]> = [];
  if (request.firstFrame) frames.push({ type: "firstFrame" });
  if (request.lastFrame) frames.push({ type: "lastFrame" });
  const order = request.referenceOrder ?? (frames.length ? frames
    : (["image", "video", "audio"] as const).flatMap(type => files[type].map((_, index) => ({ type, index }))));
  return request.prompt.trim().replace(/@?\{\{\s*ref\s+(\d+)\s*\}\}/gi, (token, number) => {
    const item = order[Number(number) - 1];
    if (item?.type === "text") return "参考文本";
    if (item?.type === "firstFrame" && request.firstFrame) return "首帧";
    if (item?.type === "lastFrame" && request.lastFrame) return "尾帧";
    if (!item || !("index" in item) || !files[item.type][item.index]) throw failed("提示词引用 " + token + " 没有对应素材。");
    return "@" + labels[item.type] + (item.index + 1);
  });
}

const imageUploadLimit = 5_000_000;

async function compressReference(ctx: Context, bytes: Uint8Array) {
  try {
    const image = new ctx.tool.image(bytes);
    const { width, height } = await image.metadata();
    for (const quality of [92, 82, 70]) {
      ctx.signal?.throwIfAborted();
      const result = await image.webp({ quality }).bytes();
      if (result.byteLength <= imageUploadLimit) return result;
    }
    let edge = Math.ceil(Math.max(width, height) * 0.75);
    while (edge >= 1) {
      ctx.signal?.throwIfAborted();
      const result = await image.resize(edge, edge, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).bytes();
      if (result.byteLength <= imageUploadLimit) return result;
      edge = Math.floor(edge / 2);
    }
  } catch {
    ctx.signal?.throwIfAborted();
    throw failed("无法读取或压缩超限参考图，请重新导出为 PNG、JPEG 或 WebP 后再试。");
  }
  throw failed("参考图压缩后仍超过 5 MB，请降低原图尺寸后再试。");
}

async function upload(ctx: Context, item: Reference) {
  const input = item.input;
  if (input.type === "url") {
    const url = publicUrl(input.url);
    if (!url || url.length > 2048) throw failed("参考素材需要可直接下载的公网 HTTPS 链接（最多 2048 字符）。");
    return { url, duration: videoSeconds(record(input).duration) };
  }
  const maxMiB = { image: 100, video: 500, audio: 100 }[item.type];
  const max = maxMiB * 1024 * 1024;
  let mime = input.mimeType;
  let bytes: Uint8Array;
  if (input.type === "binary") bytes = input.data;
  else {
    const prefix = /^data:([^;,]+);base64,/i.exec(input.data);
    const encoded = (prefix ? input.data.slice(prefix[0].length) : input.data).replace(/\s/g, "");
    if (prefix) mime = prefix[1]!;
    if (encoded.length > 4 * Math.ceil(max / 3)) throw failed("参考素材原文件超过 " + maxMiB + " MB。");
    if (!encoded || encoded.length % 4 === 1 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(encoded) ||
        (encoded.endsWith("=") && encoded.length % 4 !== 0)) {
      throw failed("参考素材的 Base64 数据无效，请重新导入素材。");
    }
    bytes = Buffer.from(encoded, "base64");
  }
  if (!bytes.byteLength || bytes.byteLength > max) throw failed("参考素材为空或超过 " + maxMiB + " MB。");
  mime = (mime || "").split(";")[0]!.trim().toLowerCase();
  if (!mime.startsWith(item.type + "/") || !/^[a-z]+\/[a-z0-9.+-]+$/.test(mime)) throw failed("参考素材的 MIME 类型与素材类别不符。");
  await ctx.reportProgress?.({ stage: "uploading" });
  let extension = input.name?.match(/\.([a-z0-9]{1,10})$/i)?.[1] || ({ "image/jpeg": "jpg", "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/mp4": "m4a" } as Record<string,string>)[mime] || mime.split("/")[1]!;
  if (item.type === "image" && bytes.byteLength > imageUploadLimit) {
    bytes = await compressReference(ctx, bytes);
    mime = "image/webp";
    extension = "webp";
  }
  const boundary = uniqueId();
  const header = "--" + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="reference.' + extension + '"\r\nContent-Type: ' + mime + "\r\n\r\n";
  const body = new Blob([header, bytes as Uint8Array<ArrayBuffer>, "\r\n--" + boundary + "--\r\n"]);
  const result = await api(ctx, "/media/upload", { method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=" + boundary }, body }, 300000);
  if (typeof result.storageKey !== "string" || !result.storageKey.trim()) throw failed("灵境创作上传素材后未返回 storageKey。");
  return { url: result.storageKey, duration: videoSeconds(result.durationSeconds) || videoSeconds(record(input).duration) };
}

function wait(ctx: Context) {
  ctx.signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(ctx.signal?.reason); };
    const timer = setTimeout(() => { ctx.signal?.removeEventListener("abort", abort); resolve(); }, 4000);
    ctx.signal?.addEventListener("abort", abort, { once: true });
  });
}
async function poll(ctx: Context, kind: "image" | "video", id: string): Promise<MediaAsset[]> {
  const deadline = Date.now() + 60 * 60 * 1000;
  while (Date.now() < deadline) {
    ctx.signal?.throwIfAborted();
    const task = await api(ctx, "/runs/" + id);
    if (task.id !== id) throw new Error("灵境创作返回的任务号与原任务 " + id + " 不符。");
    if (task.status === "FAILED" || task.status === "CANCELED") throw failed("灵境创作任务 " + id + " " + task.status + "：" + (ctx.tool.errorMessage(task.error) || "平台未提供原因"));
    if (task.status === "SUCCESS") {
      const outputs = record(task.outputs);
      const files = kind === "image" && Array.isArray(outputs.images) && outputs.images.length ? outputs.images : [outputs.asset];
      if (files.length !== 1) throw new Error("灵境创作任务 " + id + " 的结果数量异常，请查询原任务。");
      const asset = record(files[0]);
      const url = publicUrl(asset.url);
      if (!url || (asset.fileType && asset.fileType !== kind.toUpperCase())) throw new Error("灵境创作任务 " + id + " 的结果类型或地址无效，请查询原任务。");
      return [{ type: "url", mediaType: kind, url }];
    }
    if (task.status === "WAITING_INPUT") throw new Error("灵境创作任务 " + id + " 需要补充输入，请在平台处理后恢复原任务。");
    if (task.status === "RESULT_UNKNOWN") throw new Error("灵境创作任务 " + id + " 的执行结果待核实，请稍后恢复原任务。");
    if (!["QUEUED", "RUNNING", "FAILING"].includes(String(task.status))) throw new Error("灵境创作任务 " + id + " 的状态暂时无法识别，请稍后恢复原任务。");
    await wait(ctx);
  }
  throw new Error("等待灵境创作超时，请恢复原任务 " + id + "。");
}

async function generate(ctx: Context, kind: "image" | "video", params: Parameters, refs: Reference[], spec?: VideoModelSpec) {
  key(ctx);
  if (!params.prompt || (kind === "image" && params.prompt.length > 10000)) throw failed("请填写有效提示词，图片提示词最多 10000 个字符。");
  if (!(kind === "image" ? imageRatios : videoRatios).includes(params.aspect_ratio)) throw failed("该模型不支持所选画幅。");
  const media = [];
  let videoDuration = 0;
  let audioDuration = 0;
  try {
    for (const item of refs) {
      const uploaded = await upload(ctx, item);
      if (item.type === "video") videoDuration += uploaded.duration;
      if (item.type === "audio") audioDuration += uploaded.duration;
      if (spec) validateReferenceDurations(spec, params.duration!, videoDuration, audioDuration);
      media.push({ type: item.type, role: item.role, url: uploaded.url });
    }
  } catch (error) {
    ctx.signal?.throwIfAborted();
    throw failed("尚未提交生成：" + ctx.tool.errorMessage(record(error).message ?? String(error)));
  }
  ctx.signal?.throwIfAborted();
  const requestId = uniqueId();
  try { await ctx.saveTaskData?.({ kind, requestId }); }
  catch { throw failed("无法保存灵境创作请求标识，尚未提交生成。"); }
  await ctx.reportProgress?.({ stage: "submitting" });
  let receipt: RecordData;
  try {
    receipt = await api(ctx, "/" + kind + "s/generations", {
      method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": requestId }, body: JSON.stringify({ ...params, media }),
    });
  } catch (error) {
    if (record(error).code === "MEDIA_TASK_FAILED") throw error;
    throw new Error("灵境创作接单结果未确认，请使用请求标识 " + requestId + " 核对后再操作。" + ctx.tool.errorMessage(record(error).message ?? String(error)));
  }
  if (!taskId(receipt.id)) throw new Error("灵境创作未返回有效的字符串任务号，请使用请求标识 " + requestId + " 核对接单记录。");
  const id = receipt.id;
  try { await ctx.saveTaskData?.({ kind, taskId: id }); }
  catch { throw new Error("灵境创作已接单，请保留任务号 " + id + "；本地未能保存恢复信息。"); }
  await ctx.reportProgress?.({ stage: "accepted", externalTaskId: id });
  return poll(ctx, kind, id);
}

export default {
  id: "lingjing", label: "灵境创作", version: "1.2.0", apiUrl: "https://ai.ljvideo.cn/api/open/v1",
  readme: "在灵境创作创建 API Key 并填入下方。特惠版 Wan 3 支持文生视频、单图首帧与多素材参考，支持 720P、1080P、2K、4K，时长 2–30 整秒，1.5 积分/次。最多 10 张图、5 段视频、5 段音频。参考视频和参考音频各自累计最多 15 秒，参考视频与成片合计最多 30 秒。Seedance 2.5 Flash 按次版支持 720P（5–30 秒）和 1080P（4–30 秒），两档均为 3 积分/次。可输入纯文本或使用最多 10 张图、5 段视频、5 段音频，参考视频总时长最多 30 秒。满血满参视频按条计费，参考视频总时长最多 15 秒。十万流量包视频按秒计费。Seedream 每次生成一张图。本地参考图超过 5 MB 时会自动压缩上传副本。参考视频最多 500 MB，参考音频最多 100 MB。也可使用公网 HTTPS 文件链接。任务中断后请恢复原任务。接口文档：https://ai.ljvideo.cn/api-docs",
  rules,
  models: [
    { id: "model-380022936238553345", label: "特惠版 Seedance 2.5 满血满参带视频", type: "video",
      mode: ["text", ["imageReference:30","videoReference:10","audioReference:10"]], imageRatios: ["16:9","9:16","4:3","1:1","3:4","21:9"],
      durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p"] }] },
    { id: "model-102195989758083702", label: "特惠版 Seedance 2.5（十万流量包）", type: "video",
      mode: ["text", ["imageReference:30","audioReference:10"], "endFrameOptional"], imageRatios: ["16:9","9:16","4:3","1:1","3:4","21:9"],
      durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p","480p","1080p","4K"] }] },
    { id: "model-385837933698625536", label: "Seedream 5.5", type: "image", mode: ["text", ["imageReference:10"]], imageBatchMax: 1,
      imageSizes: ["1K","2K"], imageRatios: ["1:1","4:3","3:4","16:9","9:16","3:2","2:3","21:9"] },
    { id: "model-2277449619184052938", label: "特惠版 Seedance 2.5 Flash（按次）", type: "video",
      mode: ["text", ["imageReference:10","videoReference:5","audioReference:5"]], imageRatios: ["16:9","9:16","1:1","4:3","3:4","21:9"],
      durationResolutionMap: [
        { duration: [5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p","1080p"] },
        { duration: [4], resolution: ["1080p"] },
      ] },
    { id: "model-179679741658430001", label: "特惠版 Wan 3（按次）", type: "video",
      mode: ["text","singleImage",["imageReference:10","videoReference:5","audioReference:5"]], imageRatios: ["16:9","9:16","1:1","4:3","3:4"],
      durationResolutionMap: [{ duration: [5,2,3,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p","1080p","2K","4K"] }] },
  ],
  async getPrice(request: ProviderPriceRequest) {
    if (request.type === "image" && request.model === imageModel && (request.n ?? 1) === 1) {
      const size = (request.size || "1K").toUpperCase();
      if (["1K","2K"].includes(size)) return { price: (size === "1K" ? "0.2" : "0.3") + " 积分", tips: "公开单价，每次 1 张；最终扣费以账号结算为准。" };
    }
    if (request.type !== "video") return null;
    let settings: ReturnType<typeof videoSettings>;
    try { settings = videoSettings(request); } catch { return null; }
    const { spec, duration, credits } = settings;
    if (!spec.perSecond) return { price: credits + " 积分", tips: "公开单价，按次计费。最终扣费以账号结算为准。" };
    return { price: Number((credits * duration).toFixed(3)) + " 积分", tips: duration + " 秒 × " + credits + " 积分/秒；最终扣费以账号结算为准。" };
  },
  async generateImage(this: Context, request: ImageRequest) {
    if (request.model !== imageModel || (request.n ?? 1) !== 1 || request.mask) throw failed("请选择 Seedream 5.5，每次生成一张，支持普通参考图。");
    const size = (request.size || "1K").toUpperCase();
    if (!["1K","2K"].includes(size)) throw failed("Seedream 5.5 仅支持 1K 和 2K。");
    if ((request.images?.length ?? 0) > 10) throw failed("Seedream 5.5 最多接受 10 张参考图。");
    return generate(this, "image", { model: request.model, variant: size === "1K" ? "DEFAULT" : "IMAGE_2K", resolution: "IMAGE_" + size,
      aspect_ratio: request.ratio || "1:1", prompt: request.prompt.trim() }, reference("image", request.images));
  },
  async generateVideo(this: Context, request: VideoRequest) {
    const { spec, variant, duration } = videoSettings(request);
    if (spec.frames === "first" && request.mode === "singleImage" && !request.firstFrame) {
      if (request.images?.length !== 1) throw failed("首帧模式需要一张首帧图片。");
      request = { ...request, firstFrame: request.images[0], images: [],
        referenceOrder: (request.referenceOrder ?? [{ type: "image", index: 0 }]).map(item =>
          item.type === "image" && item.index === 0 ? { type: "firstFrame" } : item) };
    }
    if ((request.images?.length || 0) > spec.images || (request.videos?.length || 0) > spec.videos || (request.audios?.length || 0) > spec.audios) {
      throw failed("所选模型最多支持 " + spec.images + " 张参考图、" + spec.videos + " 段参考视频、" + spec.audios + " 段参考音频。");
    }
    validateReferenceDurations(spec, duration,
      (request.videos ?? []).reduce((sum, input) => sum + videoSeconds(record(input).duration), 0),
      (request.audios ?? []).reduce((sum, input) => sum + videoSeconds(record(input).duration), 0));
    if (request.videos?.length && spec.maxCombinedVideoSeconds !== undefined && duration >= spec.maxCombinedVideoSeconds) {
      throw failed("使用参考视频时，成片时长须小于 " + spec.maxCombinedVideoSeconds + " 秒。");
    }
    const refs = [...reference("image", request.images), ...reference("video", request.videos), ...reference("audio", request.audios)];
    if (request.firstFrame || request.lastFrame) {
      if (!spec.frames) throw failed("该模型不支持首尾帧模式。");
      if (request.lastFrame && spec.frames === "first") throw failed("特惠版 Wan 3 当前仅支持首帧。");
      if (!request.firstFrame || refs.length) throw failed("尾帧需要首帧，首尾帧不能与普通参考素材混用。");
      refs.push({ type: "image", role: "first_frame", input: request.firstFrame });
      if (request.lastFrame) refs.push({ type: "image", role: "last_frame", input: request.lastFrame });
    }
    // Wan 3 按 resolution 选档，显式传同名 variant 时高分辨率会被平台拒绝。
    return generate(this, "video", { model: request.model, ...(request.model === wanModel ? {} : { variant }), resolution: "VIDEO_" + variant, duration,
      aspect_ratio: request.ratio || "16:9", prompt: videoPrompt(request) }, refs, spec);
  },
  async resumeTask(this: Context, data: ProviderTaskData) {
    if (!data.taskId && typeof data.requestId === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(data.requestId)) {
      throw new Error("灵境创作接单结果未确认，请在平台核对原请求标识 " + data.requestId + "。");
    }
    if ((data.kind !== "image" && data.kind !== "video") || !taskId(data.taskId)) throw new Error("缺少灵境创作的原始任务号或媒体类型。");
    return poll(this, data.kind, data.taskId);
  },
} satisfies ProviderDefinition<typeof rules>;
