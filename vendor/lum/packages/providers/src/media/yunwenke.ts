const baseUrl = "https://api.yunwenke.com";
const fixedModel = "xingyun-2.5-tiao";
const secondModel = "xingyun-2.5";
const discountModel = "tehui-2.5";
const rates: Record<string, Record<string, number>> = {
  [fixedModel]: { "480p": 45, "720p": 55, "1080p": 80, "4k": 100 },
  [secondModel]: { "480p": 2.4, "720p": 3.6, "1080p": 9.6, "4k": 24 },
  [discountModel]: { "480p": 30, "720p": 38, "1080p": 60, "4k": 98 },
};
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const modelRatios: Record<string, string[]> = {
  [fixedModel]: [...ratios, "21:9"],
  [secondModel]: ratios,
  [discountModel]: ["16:9", "9:16"],
};
const rules = [
  { type: "input", field: "apiKey", title: "供应商卡密", value: "", props: { type: "password", showPassword: true, autocomplete: "off" } },
] as const;
type Context = ProviderContext<{ apiKey: string }>;
type Kind = "image" | "video" | "audio";
const kindNames = { image: "图片", video: "视频", audio: "音频" };
type Json = Record<string, unknown>;
const mib = 1024 * 1024;

function object(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
}
function failed(message: string) {
  return Object.assign(new Error(message), { code: "MEDIA_TASK_FAILED" });
}
function key(ctx: Context) {
  const value = ctx.config.apiKey?.trim();
  if (!value) throw failed("请先在星云的媒体模型设置中填写供应商卡密。");
  return value;
}
function uniqueId() {
  return "lum-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + "-" + Math.random().toString(36).slice(2);
}
function isTaskId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}
function httpsLink(value: unknown) {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.port && !url.username && !url.password) return url.href;
  } catch { /* Invalid URL. */ }
  return undefined;
}
function resultLink(value: unknown) {
  const link = httpsLink(value);
  if (link && !link.startsWith(baseUrl + "/api/video/")) return link;
}
function settings(request: { model: string; resolution?: string; duration?: number; ratio?: string }) {
  if (!Object.hasOwn(rates, request.model)) throw failed("请选择此供应商已接入的视频模型。");
  const duration = request.duration ?? 5;
  const resolution = (request.resolution || "720p").toLowerCase();
  const ratio = request.ratio || "16:9";
  if (!Number.isInteger(duration) || duration < 4 || duration > 30) throw failed("星云视频时长须为 4 至 30 整秒。");
  if (!Object.hasOwn(rates[request.model]!, resolution)) throw failed("星云支持 480p、720p、1080p 和 4K。");
  const supportedRatios = modelRatios[request.model]!;
  if (!supportedRatios.includes(ratio)) throw failed("所选星云模型支持的画幅为 " + supportedRatios.join("、") + "。");
  return { model: request.model, duration, resolution, ratio };
}
function videoPrompt(request: VideoRequest, media: Record<Kind, MediaInput[]>) {
  if (request.firstFrame || request.lastFrame) throw failed("请使用星云的多素材参考模式传入图片。");
  const discount = request.model === discountModel;
  if (discount && media.video.length) throw failed("特惠 2.5 仅支持图片与音频参考。请移除参考视频，或选择星云 2.5。");
  if (media.image.length > 30 || media.audio.length > 10) throw failed("每条最多支持 30 张参考图和 10 段参考音频。");
  if (media.video.length > 10) throw failed("星云 2.5 每条最多支持 10 段参考视频。");
  if (media.audio.length && !media.image.length && !media.video.length) {
    throw failed(discount ? "特惠 2.5 使用参考音频时，须同时添加至少一张参考图。" : "使用参考音频时，请至少添加一张图片或一段视频。");
  }
  if (!request.prompt.trim()) throw failed("请填写视频提示词。");
  const order = request.referenceOrder ?? (["image", "video", "audio"] as const)
    .flatMap(type => media[type].map((_, index) => ({ type, index })));
  const prompt = request.prompt.trim().replace(/@?\{\{\s*ref\s+(\d+)\s*\}\}/gi, (token, n) => {
    const item = order[Number(n) - 1];
    if (item?.type === "text") return "参考文本";
    if (!item || !("index" in item) || !media[item.type][item.index]) throw failed("提示词中的 " + token + " 缺少对应素材。");
    return "@" + kindNames[item.type] + (item.index + 1);
  });
  for (const match of prompt.matchAll(/@(图片|视频|音频)(\d+)/g)) {
    const inputs = media[match[1] === "图片" ? "image" : match[1] === "视频" ? "video" : "audio"];
    if (!inputs[Number(match[2]) - 1]) throw failed("提示词中的 " + match[0] + " 缺少对应素材。");
  }
  return prompt;
}

async function api(ctx: Context, path: string, init: RequestInit = {}, timeout = 30_000) {
  const response = await ctx.tool.fetch(baseUrl + path, {
    ...init, headers: { "X-License-Key": key(ctx), ...init.headers }, redirect: "error", signal: AbortSignal.timeout(timeout),
  });
  const body = await response.json().catch(() => null);
  const data = object(body);
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body) || data.status === "error") {
    const detail = ctx.tool.errorMessage(data.message || data.code || "") || "响应未包含有效的业务结果";
    throw Object.assign(new Error("星云 HTTP " + response.status + "，" + detail), {
      httpStatus: response.status, rejected: response.status < 500 && response.status !== 408 && data.status === "error",
    });
  }
  return data;
}
function wait(ctx: Context) {
  ctx.signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(ctx.signal?.reason); };
    const timer = setTimeout(() => { ctx.signal?.removeEventListener("abort", abort); resolve(); }, 8000);
    ctx.signal?.addEventListener("abort", abort, { once: true });
  });
}
async function readTask(ctx: Context, path: string) {
  for (let attempt = 1; ; attempt++) {
    try { return await api(ctx, path); }
    catch (error) {
      ctx.signal?.throwIfAborted();
      const status = Number(object(error).httpStatus);
      if (attempt >= 4 || (status >= 400 && status < 500 && status !== 408 && status !== 429)) throw error;
      await wait(ctx);
    }
  }
}

const formats: Record<Kind, Record<string, string>> = {
  image: { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/bmp": "bmp", "image/gif": "gif" },
  video: { "video/mp4": "mp4", "video/quicktime": "mov" },
  audio: { "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/wave": "wav", "audio/vnd.wave": "wav" },
};
function prepareInput(input: MediaInput, kind: Kind) {
  if (input.type === "url") {
    const url = httpsLink(input.url);
    if (!url) throw failed("星云参考素材需要标准 443 端口的公网 HTTPS 文件直链。");
    return { url, size: 0 };
  }
  let mime = input.mimeType.split(";")[0]!.trim().toLowerCase();
  if (!mime || mime === "application/octet-stream") {
    const suffix = input.name?.split(".").pop()?.toLowerCase();
    mime = Object.keys(formats[kind]).find(type => formats[kind][type] === suffix || (type === "image/jpeg" && suffix === "jpeg")) || mime;
  }
  const ext = formats[kind][mime];
  if (!ext) throw failed("星云参考" + kindNames[kind] + "支持 " + [...new Set(Object.values(formats[kind]))].join("、").toUpperCase() + "。");
  const bytes = input.type === "binary" ? input.data : Buffer.from(input.data.replace(/^data:[^;]+;base64,/i, ""), "base64");
  const limit = { image: 30, video: 200, audio: 15 }[kind];
  if (!bytes.byteLength || bytes.byteLength > limit * mib) throw failed("每份星云参考" + kindNames[kind] + "须有内容且不能超过 " + limit + " MB。");
  return { bytes, size: bytes.byteLength, mime, ext };
}
// MP4 and MOV store the presentation duration in moov/mvhd. Other layouts and remote links defer to supplier preflight.
function movieSeconds(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  function child(type: number, begin: number, end: number) {
    for (let offset = begin; offset + 8 <= end;) {
      let size = view.getUint32(offset);
      const header = size === 1 ? 16 : 8;
      if (offset + header > end) break;
      if (size === 1) size = Number(view.getBigUint64(offset + 8));
      else if (size === 0) size = end - offset;
      if (size < header || size > end - offset) break;
      if (view.getUint32(offset + 4) === type) return { start: offset + header, end: offset + size };
      offset += size;
    }
  }
  const movie = child(0x6d6f6f76, 0, bytes.byteLength);
  const header = movie && child(0x6d766864, movie.start, movie.end);
  if (!header || header.start + 20 > header.end) return;
  const version = view.getUint8(header.start);
  if (version > 1 || (version === 1 && header.start + 32 > header.end)) return;
  const time = header.start + (version === 1 ? 20 : 12);
  const scale = view.getUint32(time);
  const ticks = version === 1 ? view.getBigUint64(time + 4) : BigInt(view.getUint32(time + 4));
  if (scale && ticks > 0n && ticks !== (version === 1 ? 0xffffffffffffffffn : 0xffffffffn)) return Number(ticks) / scale;
}
function checkVideoDuration(files: ReturnType<typeof prepareInput>[], duration: number) {
  let total = 0;
  for (const file of files) {
    if (!file.bytes) continue;
    const seconds = movieSeconds(file.bytes);
    if (seconds === undefined) continue;
    if (seconds < 2 || seconds > 30.200001) throw failed("星云参考视频须为 2–30 秒，当前素材为 " + seconds.toFixed(3) + " 秒。");
    const whole = Math.floor(seconds);
    // Studio allows a small container tail at whole-second boundaries.
    total += seconds - whole <= 0.050001 ? whole : seconds;
  }
  if (total <= duration + 0.000001) return;
  const hint = Math.ceil(total) <= 30 ? "可将生成时长设为 " + Math.ceil(total) + " 秒，或裁短参考视频。" : "请裁短参考视频后重试。";
  throw failed("参考视频合计 " + Number(total.toFixed(3)) + " 秒，超过当前生成时长 " + duration + " 秒。" + hint);
}
async function upload(ctx: Context, inputs: ReturnType<typeof prepareInput>[], kind: Kind) {
  const links: string[] = [];
  for (const input of inputs) {
    if (input.url) { links.push(input.url); continue; }
    const boundary = uniqueId();
    const body = new Blob([
      "--" + boundary + '\r\nContent-Disposition: form-data; name="media_type"\r\n\r\n' + kind + "\r\n",
      "--" + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + kind + "." + input.ext + '"\r\nContent-Type: ' + input.mime + "\r\n\r\n",
      new Uint8Array(input.bytes!), "\r\n--" + boundary + "--\r\n",
    ]);
    const response = await api(ctx, "/api/media/server-upload", {
      method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=" + boundary }, body,
    }, 120_000);
    const link = httpsLink(object(response.upload).public_url);
    if (!link) throw failed("星云素材上传未返回 HTTPS 文件直链。");
    links.push(link);
  }
  return links;
}

async function poll(ctx: Context, id: string): Promise<MediaAsset[]> {
  const path = "/api/task/" + encodeURIComponent(id);
  const deadline = Date.now() + 2 * 60 * 60 * 1000;
  do {
    const task = await readTask(ctx, path);
    if (task.status === "failed") {
      const detail = [task.error_stage, task.error_code, task.error_message].filter(Boolean).map(v => ctx.tool.errorMessage(v)).join(" · ");
      throw failed("星云任务 " + id + " 生成失败。" + detail);
    }
    if (task.status === "success") {
      // Prefer the delivery endpoint, which resolves authenticated relative paths into public links.
      let url: string | undefined;
      try { url = resultLink((await readTask(ctx, path + "/video-link?check=0")).video_url); }
      catch (error) {
        ctx.signal?.throwIfAborted();
        if (!resultLink(task.stable_video_url) && !resultLink(task.video_url)) throw error;
      }
      url ??= resultLink(task.stable_video_url) ?? resultLink(task.video_url);
      if (!url) throw new Error("星云任务 " + id + " 已完成，暂未取得成片直链，请取回原任务。");
      return [{ mediaType: "video", type: "url", mimeType: "video/mp4", url }];
    }
    if (!["pending", "running", "submitted", "polling"].includes(String(task.status))) throw new Error("星云任务 " + id + " 返回未知状态，请核对原任务。");
    await wait(ctx);
  } while (Date.now() < deadline);
  throw new Error("星云任务 " + id + " 仍在处理中，请稍后取回原任务。");
}
async function accepted(ctx: Context, clientId: string, taskId: string) {
  try { await ctx.saveTaskData?.({ clientId, taskId }); }
  catch { throw new Error("星云已接单，本地保存失败。请保留供应商任务号 " + taskId + "。"); }
  await ctx.reportProgress?.({ stage: "accepted", externalTaskId: taskId });
  return poll(ctx, taskId);
}
async function recover(ctx: Context, clientId: string, submissionDetail = "") {
  for (let offset = 0; ; ) {
    let page: Json;
    try {
      page = await readTask(ctx, "/api/studio/tasks?q=" + encodeURIComponent(clientId) + "&limit=50&offset=" + offset);
    } catch (error) {
      ctx.signal?.throwIfAborted();
      throw new Error("星云查单失败，请保留业务编号 " + clientId + " 并稍后取回原任务。" + ctx.tool.errorMessage(error));
    }
    const tasks = Array.isArray(page.tasks) ? page.tasks.map(object) : [];
    const match = tasks.find(task => task.client_task_id === clientId && isTaskId(task.task_id));
    if (match && isTaskId(match.task_id)) return accepted(ctx, clientId, match.task_id);
    if (!page.has_more || !tasks.length) break;
    offset += tasks.length;
  }
  throw new Error("星云暂未查到业务编号 " + clientId + " 的任务，请稍后取回原任务。" + submissionDetail);
}

export default {
  id: "yunwenke", label: "星云", version: "1.2.0", apiUrl: "https://api.yunwenke.com",
  readme: "填写映界 Studio 客户卡，三个模型共用此卡，生成时长为 4–30 整秒。特惠 2.5（按条）支持 16:9 和 9:16，可用纯文字、最多 30 张图片，或图片搭配最多 10 段音频。星云 2.5（按条）与星云 2.5（按秒）还可使用最多 10 段参考视频，视频画幅须与任务一致，总时长不能超过生成时长。用 @图片1、@视频1、@音频1 引用各类素材，本地素材会自动上传。结算以当前卡密账单为准。文档 https://api.yunwenke.com/static/studio/api-docs.html",
  rules,
  models: [{
    id: "xingyun-2.5-tiao", label: "星云 2.5（按条）", type: "video",
    mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
    imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"],
    durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p", "480p", "1080p", "4K"] }],
  }, {
    id: "xingyun-2.5", label: "星云 2.5（按秒）", type: "video",
    mode: ["text", ["imageReference:30", "videoReference:10", "audioReference:10"]],
    imageRatios: ["16:9", "9:16", "1:1", "4:3", "3:4"],
    durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p", "480p", "1080p", "4K"] }],
  }, {
    id: "tehui-2.5", label: "特惠 2.5（按条）", type: "video",
    mode: ["text", ["imageReference:30", "audioReference:10"]],
    imageRatios: ["16:9", "9:16"],
    durationResolutionMap: [{ duration: [5,4,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30], resolution: ["720p", "480p", "1080p", "4K"] }],
  }],
  async getPrice(this: Context, request: ProviderPriceRequest) {
    if (request.type !== "video" || !Object.hasOwn(rates, request.model)) return null;
    const { model, resolution, duration } = settings(request);
    let unit = rates[model]![resolution]!;
    let perSecond = model === secondModel;
    let source = "文档参考价";
    if (this.config.apiKey?.trim()) {
      try {
        const billing = object((await api(this, "/api/me", {}, 6000)).billing_rules);
        const raw = object(object(billing.model_resolution_customer_prices)[model])[resolution];
        const type = object(billing.model_resolution_price_types)[model];
        const chargeType = typeof type === "string" ? type : object(type)[resolution];
        if ((typeof raw === "number" || typeof raw === "string" && raw.trim()) && Number.isFinite(Number(raw)) && Number(raw) >= 0) {
          unit = Number(raw);
          if (chargeType === "fixed" || chargeType === "per_second") perSecond = chargeType === "per_second";
          source = "当前卡密报价";
        }
      } catch { this.signal?.throwIfAborted(); }
    }
    const total = Number((unit * (perSecond ? duration : 1)).toFixed(2));
    return { price: total + " 积分", tips: source + "，" + (perSecond ? unit + " 积分/秒 × " + duration + " 秒" : unit + " 积分/条") + "。" };
  },
  async generateVideo(this: Context, request: VideoRequest) {
    key(this);
    const params = settings(request);
    const media = { image: request.images ?? [], video: request.videos ?? [], audio: request.audios ?? [] };
    const prompt = videoPrompt(request, media);
    const imageFiles = media.image.map(input => prepareInput(input, "image"));
    const videoFiles = media.video.map(input => prepareInput(input, "video"));
    checkVideoDuration(videoFiles, params.duration);
    const audioFiles = media.audio.map(input => prepareInput(input, "audio"));
    const audioBytes = audioFiles.reduce((n, file) => n + file.size, 0);
    if (audioBytes > 64 * mib) throw failed("星云参考音频合计不能超过 64 MB。");
    if (imageFiles.reduce((n, file) => n + file.size, audioBytes) > 200 * mib) throw failed("星云参考图与音频合计不能超过 200 MB。");
    let imageUrls: string[], videoUrls: string[], audioUrls: string[];
    try {
      if ([...imageFiles, ...videoFiles, ...audioFiles].some(file => !file.url)) await this.reportProgress?.({ stage: "uploading" });
      imageUrls = await upload(this, imageFiles, "image");
      videoUrls = await upload(this, videoFiles, "video");
      audioUrls = await upload(this, audioFiles, "audio");
    } catch (error) {
      this.signal?.throwIfAborted();
      throw failed("尚未提交生成。" + this.tool.errorMessage(error));
    }
    const clientId = uniqueId();
    const body = { ...params, prompt, client_task_id: clientId,
      ...(imageUrls.length ? { image_urls: imageUrls } : {}), ...(videoUrls.length ? { video_urls: videoUrls } : {}), ...(audioUrls.length ? { audio_urls: audioUrls } : {}) };
    // Signed reference links may grant access to private media. The business ID alone is sufficient for recovery.
    const hasSignedLink = [...imageUrls, ...videoUrls, ...audioUrls].some(url => new URL(url).search);
    await this.saveTaskData?.(hasSignedLink ? { clientId } : { clientId, submission: body });
    await this.reportProgress?.({ stage: "submitting" });
    let response: Json;
    try {
      response = await api(this, "/api/generate-video", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 60_000);
    } catch (error) {
      this.signal?.throwIfAborted();
      if (object(error).rejected) throw failed(this.tool.errorMessage(error));
      return recover(this, clientId, this.tool.errorMessage(error));
    }
    if (response.status !== "success" || !isTaskId(response.task_id)) return recover(this, clientId);
    return accepted(this, clientId, response.task_id);
  },
  async resumeTask(this: Context, data: ProviderTaskData) {
    key(this);
    if (isTaskId(data.taskId)) return poll(this, data.taskId);
    if (isTaskId(data.clientId)) return recover(this, data.clientId);
    throw new Error("缺少星云原任务的任务号或业务编号。");
  },
} satisfies ProviderDefinition<typeof rules>;
