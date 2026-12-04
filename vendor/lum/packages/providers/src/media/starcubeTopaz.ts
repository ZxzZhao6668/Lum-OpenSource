const rules = [
  { type: "input", field: "apiKey", title: "星立方访问密钥", value: "", props: { type: "password", showPassword: true, autocomplete: "off", placeholder: "sk-ap-…" } },
] as const;

type Context = ProviderContext<ProviderConfig<typeof rules>> & { models?: ProviderModel[] };
const gateway = "https://maas.starcube.art";

function catalog(ctx: Context): ProviderModel[] {
  if (!ctx.models) throw new Error("当前 Lum 未提供星立方模型目录。");
  return ctx.models;
}
function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function failed(message: string) {
  return Object.assign(new Error(message), { code: "MEDIA_TASK_FAILED" });
}

async function api(ctx: Context, path: string, body?: object) {
  const key = ctx.config.apiKey?.trim().replace(/^Bearer\s+/i, "");
  if (!key) throw failed("请先在媒体模型设置填写星立方访问密钥。");
  const timeout = AbortSignal.timeout(30000);
  const response = await ctx.tool.fetch(gateway + path, {
    method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${key}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), signal: ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout, redirect: "error",
  });
  const data = record(await response.json().catch(() => undefined));
  if (!response.ok) {
    const err = record(data.error);
    const detail = ctx.tool.errorMessage(err.detail ?? err.message ?? data.detail ?? "");
    const message = `星立方 HTTP ${response.status}${detail ? " · " + detail : ""}`;
    if (body && [400, 401, 402, 403].includes(response.status)) throw failed(message);
    throw new Error(message);
  }
  return data;
}

async function authorizedTargets(ctx: Context) {
  const models = catalog(ctx);
  const list = await api(ctx, "/v1/models");
  if (!Array.isArray(list.topaz)) throw new Error("星立方模型列表缺少 topaz 数组。");
  const byModel = new Map<string, Map<string, string>>();
  for (const entry of list.topaz) {
    const { id, resolution } = record(entry);
    const available = models.find(item => item.id === id);
    if (!available || typeof resolution !== "string") continue;
    const canonical = resolution.toLowerCase();
    if (!available.enhancementCapabilities!.outputPresets!.some(target => target.id === canonical)) continue;
    const allowed = byModel.get(available.id) ?? new Map<string, string>();
    allowed.set(canonical, resolution);
    byModel.set(available.id, allowed);
  }
  return byModel;
}

function checkId(id: unknown): string {
  if (typeof id !== "string" || !/^topaz_[a-z\d_-]{1,200}$/i.test(id)) throw new Error("星立方未返回有效的 topaz_ 任务号，请在控制台核对接单记录。");
  return id;
}
function mediaUrl(value: unknown) {
  if (typeof value !== "string") return;
  const url = URL.parse(value);
  if (url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password && !url.hash) return url.href;
}

async function waitForPoll(signal?: AbortSignal) {
  signal?.throwIfAborted();
  await new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal?.reason); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", abort); resolve(); }, 10000);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
async function poll(ctx: Context, id: string, first?: Record<string, unknown>, once = false): Promise<MediaAsset[]> {
  const checkpoint = { kind: "starcubeTopaz", taskId: id };
  for (let attempt = 0; attempt < (once ? 1 : 60); attempt++) {
    ctx.signal?.throwIfAborted();
    const data = attempt === 0 && first ? first : await api(ctx, "/v1/video/upscale/" + encodeURIComponent(id));
    if (data.id !== id) throw new Error(`星立方返回的任务号不匹配，请复查原任务 ${id}。`);
    const status = String(data.status ?? "").toLowerCase();
    if (["succeeded", "completed", "success"].includes(status)) {
      const url = mediaUrl(data.video_url);
      if (!url?.startsWith("https://")) throw new Error(`星立方原任务 ${id} 已结束，尚无可下载的 HTTPS 视频地址。`);
      await ctx.saveTaskData!({ ...checkpoint, stage: "download", remoteStatus: "succeeded" });
      return [{ type: "url", mediaType: "video", mimeType: "video/mp4", url }];
    }
    if (["failed", "cancelled", "canceled"].includes(status)) {
      const error = record(data.error);
      throw failed(`星立方任务 ${id} ${status === "failed" ? "失败" : "已取消"}。${ctx.tool.errorMessage(error.detail ?? error.message ?? data.error ?? "")}`);
    }
    if (status !== "queued" && status !== "running") throw new Error(`星立方原任务 ${id} 的状态暂时无法识别，请复查原任务。`);
    await ctx.saveTaskData!({ ...checkpoint, stage: "poll", remoteStatus: status });
    if (!once && attempt < 59) await waitForPoll(ctx.signal);
  }
  throw new Error(`星立方原任务 ${id} 仍在排队或处理中，可继续查询同一任务。`);
}

export default {
  id: "starcubeTopaz", label: "星立方 · Topaz 视频超分", version: "1.0.1", rules,
  models: [
    {
      id: "prob-4", label: "Topaz · prob-4", type: "video", operation: "upscale",
      enhancementCapabilities: {
        requiresPublicSourceUrl: true, outputSize: "provider",
        outputPresets: [
          { id: "720p", label: "720P", shortEdge: 720 },
          { id: "1080p", label: "1080P", shortEdge: 1080 },
          { id: "2k", label: "2K", shortEdge: 1440 },
          { id: "4k", label: "4K", shortEdge: 2160 },
          { id: "8k", label: "8K", shortEdge: 4320 },
        ],
        routePricing: {
          currency: "CNY", minimumAmount: 1, minimumSeconds: 1,
          sourceTiers: [
            { id: "480", minPixels: 0 },
            { id: "720p", minPixels: 921600 },
            { id: "1080p", minPixels: 2073600 },
            { id: "2k", minPixels: 3686400 },
            { id: "4k", minPixels: 8294400 },
            { id: "8k", minPixels: 33177600 },
          ],
          rates: {
            "480": { "720p": 0.0805, "1080p": 0.0805, "2k": 0.299, "4k": 0.3105, "8k": 0.3105 },
            "720p": { "1080p": 0.15525, "2k": 0.15525, "4k": 0.575, "8k": 0.5405 },
            "1080p": { "2k": 0.3105, "4k": 0.3105, "8k": 0.92 },
            "2k": { "4k": 0.575, "8k": 0.92 },
            "4k": { "8k": 0.92 },
          },
        },
        maxInputBytes: 500000000, maxOutputBytes: 2000000000, maxWidth: 32000, maxHeight: 32000, maxPixels: 1024000000,
        maxScale: 16, maxDuration: 600, minFps: 0.01, maxFps: 240,
        interpolation: ["none"], slowMotion: [1], audio: ["preserve"],
      },
    },
    {
      id: "slp-2.6", label: "Topaz · slp-2.6", type: "video", operation: "upscale",
      enhancementCapabilities: {
        requiresPublicSourceUrl: true, outputSize: "provider",
        outputPresets: [
          { id: "720p", label: "720P", shortEdge: 720 },
          { id: "1080p", label: "1080P", shortEdge: 1080 },
          { id: "2k", label: "2K", shortEdge: 1440 },
          { id: "4k", label: "4K", shortEdge: 2160 },
        ],
        routePricing: {
          currency: "CNY", minimumAmount: 1, minimumSeconds: 1,
          sourceTiers: [
            { id: "480", minPixels: 0 },
            { id: "720p", minPixels: 921600 },
            { id: "1080p", minPixels: 2073600 },
            { id: "2k", minPixels: 3686400 },
            { id: "4k", minPixels: 8294400 },
            { id: "8k", minPixels: 33177600 },
          ],
          rates: {
            "480": { "720p": 1.012, "1080p": 1.012, "2k": 2.0539, "4k": 2.1321 },
            "720p": { "1080p": 0.86825, "2k": 1.8975, "4k": 1.75605 },
            "1080p": { "2k": 1.6859, "4k": 1.6859 },
            "2k": { "4k": 1.75605 },
          },
        },
        maxInputBytes: 500000000, maxOutputBytes: 2000000000, maxWidth: 32000, maxHeight: 32000, maxPixels: 1024000000,
        maxScale: 16, maxDuration: 600, minFps: 0.01, maxFps: 240,
        interpolation: ["none"], slowMotion: [1], audio: ["preserve"],
      },
    },
  ] satisfies ProviderModel[],
  readme: "在星立方控制台开通 Topaz，填写访问密钥。画布使用与原片一致的公网视频链接，按账户已开放的型号和清晰度提交。支持 1–600 秒视频。目标计费档须高于片源，输出按目标短边保持原比例。\n\n价格按片源档位到目标档位的公开元/秒显示，最低 1 元。创建时平台预扣并冻结价格，最终按账户账单结算。已接单的任务支持凭原任务号查询。\n\n[输出短边档位](https://maas.starcube.art/) · [视频超分](https://maas.starcube.art/docs/upscale) · [模型档位](https://maas.starcube.art/docs/models) · [公开单价](https://maas.starcube.art/docs/billing)",
  async listVideoUpscaleModels(this: Context): Promise<ProviderModel[]> {
    const allowed = await authorizedTargets(this);
    return catalog(this).filter(item => allowed.has(item.id)).map(item => {
      const cap = item.enhancementCapabilities!;
      return { ...item, enhancementCapabilities: { ...cap, outputPresets: cap.outputPresets!.filter(target => allowed.get(item.id)!.has(target.id)) } };
    });
  },
  async startVideoUpscale(this: Context, request: VideoUpscalePreparationRequest): Promise<MediaAsset[]> {
    const { model: id, source, options } = request;
    const { width, height, duration, fps } = source.metadata;
    const cap = catalog(this).find(item => item.id === id)?.enhancementCapabilities;
    const target = cap?.outputPresets?.find(item => item.id === options.outputPreset);
    const sourceUrl = mediaUrl(source.publicUrl);
    if (!this.saveTaskData) throw failed("请先更新 Lum 以保存星立方原任务号。");
    if (!sourceUrl) throw failed("星立方需要与原视频一致的公网链接。");
    if (request.operation !== "upscale" || !cap?.routePricing) throw failed("不支持的星立方超分模型。");
    if (!duration || duration < 1 || duration > 600 || !fps || !width || !height) throw failed("星立方需要完整片源信息，视频时长须在 1–600 秒内。");
    if (options.audio !== "preserve" || options.interpolation !== "none" || options.slowMotion !== 1 || options.bitRate !== undefined || (options.fps !== undefined && options.fps !== fps)) throw failed("星立方超分保留片源速度和帧率，不接受补帧、码率或音轨参数。");
    const sourceTier = cap.routePricing.sourceTiers.filter(tier => tier.minPixels <= width * height).at(-1);
    if (!sourceTier || !target?.shortEdge || target.shortEdge < Math.min(width, height) || cap.routePricing.rates[sourceTier.id]?.[target.id] === undefined) throw failed("请选择高于片源且有公开单价的星立方输出档位。");
    let allowed: Awaited<ReturnType<typeof authorizedTargets>>;
    try { allowed = await authorizedTargets(this); }
    catch (error) { throw failed("读取星立方授权模型失败，任务未提交。" + this.tool.errorMessage(String(error))); }
    const resolution = allowed.get(id)?.get(target.id);
    if (!resolution) throw failed("本账户尚未开放所选星立方模型或档位。请刷新模型或在平台开通。");
    this.signal?.throwIfAborted();
    let data: Record<string, unknown>;
    let taskId: string;
    try {
      data = await api(this, "/v1/video/upscale", { source_url: sourceUrl, model: id, target: resolution, width, height, duration_seconds: duration, frame_rate: fps });
      taskId = checkId(data.id);
    } catch (error) {
      if (record(error).code === "MEDIA_TASK_FAILED") throw error;
      throw new Error("星立方接单结果未确认，请到平台核对后再决定是否重建。" + this.tool.errorMessage(String(error)));
    }
    try { await this.saveTaskData({ kind: "starcubeTopaz", taskId, stage: "poll" }); }
    catch { throw new Error(`星立方已接单 ${taskId}，但 Lum 未能保存任务号，请在平台核对。`); }
    return poll(this, taskId, data.status ? data : undefined);
  },
  async resumeTask(this: Context, data: ProviderTaskData): Promise<MediaAsset[]> {
    if (data.kind !== "starcubeTopaz" || !this.saveTaskData) throw new Error("无法恢复星立方任务记录。");
    return poll(this, checkId(data.taskId), undefined, true);
  },
} satisfies ProviderDefinition<typeof rules>;
