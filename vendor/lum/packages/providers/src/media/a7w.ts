const rules = [
  {
    type: "input",
    field: "apiKey" as const,
    title: "API Key",
    value: "",
    props: { type: "password", showPassword: true, autocomplete: "off" },
  },
  {
    type: "inputNumber", field: "flashBitRate" as const, title: "FlashVSR 输出码率", value: 10,
    props: { min: 1, max: 20, step: 1, stepStrictly: true },
  },
  {
    type: "inputNumber", field: "flashQueryLimit" as const, title: "FlashVSR 每笔任务自动查询上限（2 点/次）", value: 12,
    props: { min: 1, max: 120, step: 1, stepStrictly: true },
  },
] as const;

type A7wContext = ProviderContext<ProviderConfig<typeof rules>>;
type RemoteStatus = "pending" | "processing" | "completed";

const apiBase = "https://api.a7w.cn/api/v1";
const modelId = "topaz-video-upscale";
const flashModel = "flashvsr";
const pollInterval = 5000;
const pollWindow = 10 * 60_000;
const maxResponseBytes = 1024 * 1024;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function httpsUrl(value: unknown, message: string) {
  if (typeof value === "string") {
    const url = URL.parse(value);
    if (url?.protocol === "https:" && !url.username && !url.password && !url.hash) return value;
  }
  throw new Error(message);
}

function readTaskId(value: unknown) {
  if (typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value)) return value;
  throw new Error("A7W 任务 ID 无法识别");
}

async function readJson(response: Response) {
  if (!response.body || Number(response.headers.get("content-length")) > maxResponseBytes) {
    await response.body?.cancel().catch(() => {});
    throw new Error("A7W 响应为空或超出大小上限");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0, body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxResponseBytes) throw new Error("A7W 响应超出大小上限");
      body += decoder.decode(value, { stream: true });
    }
    return object(JSON.parse(body + decoder.decode()));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function api(context: A7wContext, path: string, action: string, body?: object) {
  const key = typeof context.config.apiKey === "string" && context.config.apiKey.trim();
  if (!key) throw new Error("请先在 Lum 的 A7W 算力集市面板绑定 API Key");
  const response = await context.tool.fetch(apiBase + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + key, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(25_000),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`A7W ${action}失败（HTTP ${response.status}），请核对账号或稍后查看原任务`);
  }
  const result = await readJson(response);
  if (path === "/user/balance" && result.code === undefined) return result;
  if (result.code !== 1) throw new Error(`A7W ${action}未确认成功`);
  return object(result.data);
}

function checkRequest(request: VideoUpscalePreparationRequest) {
  const { source, options } = request;
  if (request.operation !== "upscale" || request.model !== modelId) throw new Error("A7W 供应商仅接入 Topaz 视频超分");
  if (source.metadata.mimeType !== "video/mp4") throw new Error("A7W Topaz 暂只接入 MP4 视频，请先转换格式");
  if (options.interpolation !== "none" || options.slowMotion !== 1 || options.audio !== "preserve"
    || (options.fps !== undefined && Math.abs(options.fps - (source.metadata.fps ?? 0)) > 0.001)) {
    throw new Error("A7W Topaz 接口由平台决定输出规格，本接入仅支持原速、不补帧，沿用原音轨设置");
  }
}

function wait(signal: AbortSignal | undefined, ms: number) {
  signal?.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

function saver(context: A7wContext, taskId: string) {
  if (!context.saveTaskData) throw new Error("当前宿主不能保存 A7W 任务 ID，请先更新 Lum");
  const save = context.saveTaskData;
  return (remoteStatus?: RemoteStatus) => save({ kind: "a7wTopazVideo", taskId,
    stage: remoteStatus === "completed" ? "download" : "poll", ...(remoteStatus ? { remoteStatus } : {}) });
}

async function poll(context: A7wContext, taskId: string, save: ReturnType<typeof saver>): Promise<MediaAsset[]> {
  const deadline = Date.now() + pollWindow;
  let previous: RemoteStatus | undefined;
  for (;;) {
    context.signal?.throwIfAborted();
    let data: Record<string, unknown>;
    try {
      data = await api(context, "/tasks/" + encodeURIComponent(taskId), "状态查询");
    } catch {
      context.signal?.throwIfAborted();
      throw new Error("A7W 查询中断，可以复查原任务");
    }
    if (data.task_id !== taskId || data.model !== modelId) throw new Error("A7W 返回的任务信息不匹配，可以复查原任务");
    const status = data.status;
    if (status === "failed" || status === "cancelled") {
      throw Object.assign(new Error(status === "failed" ? "A7W 确认视频超分失败" : "A7W 已取消视频超分任务"), { code: "MEDIA_TASK_FAILED" });
    }
    if (status !== "pending" && status !== "processing" && status !== "completed") throw new Error("A7W 返回未知任务状态，可以复查原任务");
    if (status !== previous) await save(status);
    previous = status;
    if (status === "completed") {
      const address = httpsUrl(object(data.result).video_url, "A7W 任务已完成，但未返回可识别的视频地址，可以复查原任务");
      return [{ type: "url", mediaType: "video", mimeType: "video/mp4", url: address }];
    }
    if (Date.now() >= deadline) throw new Error("A7W 视频超分尚未完成，可以复查原任务");
    await wait(context.signal, pollInterval);
  }
}

function flashInteger(value: unknown, max: number, name: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error("FlashVSR " + name + "须为 1–" + max + " 的整数。");
  }
  return value;
}

function flashRequest(context: A7wContext, request: VideoUpscalePreparationRequest) {
  const { metadata } = request.source;
  const { options } = request;
  if (!context.config.apiKey?.trim()) throw new Error("请先在 A7W 算力集市设置中填写 API Key。");
  if (request.operation !== "upscale" || request.model !== flashModel) throw new Error("FlashVSR 需要视频超分请求。");
  if (metadata.mimeType !== "video/mp4") throw new Error("请选择 MP4 视频用于 FlashVSR 超分。");
  if (!Number.isSafeInteger(metadata.size) || metadata.size < 1 || metadata.size > 200000000) throw new Error("FlashVSR 输入文件须在 200 MB 以内。");
  const duration = metadata.duration;
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0 || duration > 30) {
    throw new Error("FlashVSR 需要可识别时长的视频，最长 30 秒。较长的视频请先切段。");
  }
  if (options.width !== metadata.width * 2 || options.height !== metadata.height * 2) throw new Error("FlashVSR 输出宽高固定为原视频的 2 倍。");
  if (options.interpolation !== "none" || options.slowMotion !== 1 || options.audio !== "preserve"
    || (options.fps !== undefined && (!metadata.fps || Math.abs(options.fps - metadata.fps) > 0.001))) {
    throw new Error("FlashVSR 保留原速、原帧率和音轨，请使用原视频设置。");
  }
  const bitRate = flashInteger(context.config.flashBitRate ?? 10, 20, "输出码率");
  const queryLimit = flashInteger(context.config.flashQueryLimit ?? 12, 120, "自动查询次数");
  const requestId = ["a7w-flashvsr", metadata.sha256, duration, bitRate, queryLimit].join("-");
  const quote: ProviderEnhancementQuote = {
    requestId,
    cost: {
      min: 8 * Math.max(5, Math.floor(duration)) + 2,
      max: 8 * Math.max(5, Math.ceil(duration)) + 2 * queryLimit,
      unit: "点（含自动查询，手动复查每次另计 2 点）",
    },
    seconds: duration <= 5 ? { min: 120, max: 240 } : duration <= 15 ? { min: 480, max: 900 } : { min: 1200, max: 2400 },
  };
  return { duration, bitRate, queryLimit, quote };
}

function flashTaskId(value: unknown): string | number {
  if (typeof value === "number" && Number.isSafeInteger(value)) return value;
  if (typeof value === "string" && value.trim() && value.length <= 512 && !/[\x00-\x1f\x7f]/.test(value)) return value;
  throw new Error("A7W 未返回有效的 FlashVSR 原始任务号。");
}

function flashDetail(context: A7wContext, body: Record<string, unknown>) {
  const nested = object(body.error);
  const fields = [body.failure_reason, body.error_message, nested.message, body.error, body.message, body.msg, nested.code, body.code];
  for (const field of fields) {
    if (typeof field === "string" && field.trim() && !/^(success|ok)$/i.test(field.trim())) {
      return context.tool.errorMessage(field);
    }
  }
  return "平台未提供具体原因";
}

async function flashCall(context: A7wContext, action: "submit" | "query", payload: object) {
  const key = context.config.apiKey?.trim().replace(/^Bearer\s+/i, "");
  if (!key) throw new Error("请填写 A7W API Key。");
  const response = await context.tool.fetch(apiBase + "/apps/flashvsr/" + action, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(30000),
    headers: { Authorization: "Bearer " + key, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const body = await readJson(response).catch(() => ({} as Record<string, unknown>));
  const ok = body.code === undefined || body.code === 1 || body.code === "1";
  if (!response.ok || !ok || body.success === false || !Object.keys(body).length) {
    const detail = flashDetail(context, body);
    const err = new Error("FlashVSR " + (action === "submit" ? "提交" : "查询") + "失败（HTTP " + response.status + "）：" + detail);
    if (action === "submit" && [400,401,402,403,413,415,422].includes(response.status)) {
      throw Object.assign(err, { code: "MEDIA_TASK_FAILED" });
    }
    throw err;
  }
  return body;
}

async function flashPoll(context: A7wContext, taskId: string | number, limit: number, manual = false): Promise<MediaAsset[]> {
  let priorStatus: unknown;
  for (let index = 0; index < limit; index++) {
    if (!manual) await wait(context.signal, 20000);
    context.signal?.throwIfAborted();
    let body: Record<string, unknown>;
    try { body = await flashCall(context, "query", { task_id: taskId }); }
    catch (error) {
      context.signal?.throwIfAborted();
      throw new Error(context.tool.errorMessage(object(error).message || String(error)) + "。请复查原任务 " + taskId + "，复查一次计 2 点。");
    }
    // 文档格式为 data.result.status / data.result.result.video_url。兼容省略封装的任务对象。
    const data = object(body.data);
    const nested = object(data.result);
    const record = nested.status !== undefined ? nested : data.status !== undefined ? data : body;
    for (const item of [body, data, record]) {
      if (item.task_id !== undefined && String(flashTaskId(item.task_id)) !== String(taskId)) {
        throw new Error("A7W 返回的任务号与 FlashVSR 原任务 " + taskId + " 不一致，请在平台核对。");
      }
    }
    const status = record.status;
    if (status === "failed" || status === "cancelled") {
      const label = status === "failed" ? "失败" : "已取消";
      throw Object.assign(new Error("FlashVSR 任务 " + taskId + " " + label + "：" + flashDetail(context, record)), { code: "MEDIA_TASK_FAILED" });
    }
    if (status === "completed") {
      const result = object(record.result);
      const url = httpsUrl(result.video_url ?? record.video_url, "FlashVSR 任务 " + taskId + " 已完成，但平台未提供有效的 HTTPS 成片链接。");
      await context.saveTaskData?.({ kind: "a7wFlashVsr", taskId, stage: "download", remoteStatus: "completed" });
      return [{ type: "url", url, mimeType: "video/mp4", mediaType: "video" }];
    }
    if (status !== "pending" && status !== "processing") throw new Error("FlashVSR 任务 " + taskId + " 的状态无法识别，请复查原任务。");
    if (status !== priorStatus) {
      await context.saveTaskData?.({ kind: "a7wFlashVsr", taskId, stage: "poll", remoteStatus: status });
      priorStatus = status;
    }
  }
  throw new Error("FlashVSR 原任务 " + taskId + " 仍在排队或处理中，本轮查询已结束。可稍后复查同一任务，复查一次计 2 点。");
}

async function flashSubmit(context: A7wContext, request: VideoUpscaleRequest): Promise<MediaAsset[]> {
  const { quote, bitRate, duration, queryLimit } = flashRequest(context, request);
  if (quote.requestId !== request.preparation.requestId) throw new Error("FlashVSR 的视频或报价参数已变更，请重新报价。");
  if (!context.saveTaskData || !request.source.uploadTemporary) throw new Error("当前 Lum 缺少 FlashVSR 上传或任务保存能力。");
  context.signal?.throwIfAborted();
  const url = httpsUrl(await request.source.uploadTemporary(), "A7W 临时上传未返回有效的 HTTPS 视频地址。");
  context.signal?.throwIfAborted();
  let taskId: string | number;
  try {
    const body = await flashCall(context, "submit", { input_url: url, bit_rate: bitRate, duration });
    taskId = flashTaskId(object(body.data).task_id ?? body.task_id);
  } catch (error) {
    if (object(error).code === "MEDIA_TASK_FAILED") throw error;
    throw new Error("FlashVSR 接单结果未确认。请先在 A7W 核对订单，避免重复计费。" + context.tool.errorMessage(object(error).message || String(error)));
  }
  try { await context.saveTaskData({ kind: "a7wFlashVsr", taskId, stage: "poll" }); }
  catch { throw new Error("FlashVSR 已接单 " + taskId + "，但 Lum 未能保存任务号，请到平台查询。"); }
  return flashPoll(context, taskId, queryLimit);
}

export default {
  id: "a7w",
  label: "A7W 算力集市",
  version: "1.1.0",
  readme: "在设置中绑定 A7W API Key 后，可在视频节点选择 FlashVSR 或 Topaz 超分。FlashVSR 处理最长 30 秒的 MP4，宽高各放大两倍，保留原音轨。提交 8 点/秒，最低 40 点，每次查询另计 2 点。准备报价免费，确认后才上传并提交。自动查询达到上限后可在原任务手动复查。Topaz 的价格和输出规格由平台提供。\n\n[FlashVSR 接口文档](https://api.a7w.cn/docs.html#/docs/flashvsr) · [Topaz 接口文档](https://api.a7w.cn/docs.html#/docs/topaz-video-upscale)",
  rules,
  models: [{
    id: "topaz-video-upscale",
    label: "Topaz 视频超分",
    type: "video",
    operation: "upscale",
    enhancementCapabilities: {
      maxInputBytes: 500000000,
      maxOutputBytes: 2000000000,
      maxWidth: 4096,
      maxHeight: 4096,
      maxPixels: 16777216,
      maxScale: 8,
      maxDuration: 600,
      minFps: 1,
      maxFps: 120,
      interpolation: ["none"],
      slowMotion: [1],
      audio: ["preserve"],
      outputSize: "provider",
    },
  }, {
    id: "flashvsr",
    label: "FlashVSR 视频超分 · 2 倍",
    type: "video",
    operation: "upscale",
    enhancementCapabilities: {
      maxInputBytes: 200000000,
      maxOutputBytes: 2000000000,
      maxWidth: 32000,
      maxHeight: 32000,
      maxPixels: 1024000000,
      maxScale: 2,
      maxDuration: 30,
      minFps: 0.01,
      maxFps: 240,
      interpolation: ["none"],
      slowMotion: [1],
      audio: ["preserve"],
    },
  }],
  async getBalance(): Promise<ProviderBalance> {
    const { available_points: balance } = await api(this, "/user/balance", "余额查询");
    if (typeof balance !== "number" || !Number.isFinite(balance) || balance < 0) throw new Error("A7W 未返回有效的可用点数");
    return { balance, unit: "点" };
  },
  async prepareVideoUpscale(request: VideoUpscalePreparationRequest): Promise<ProviderEnhancementQuote> {
    if (request.model === flashModel) return flashRequest(this, request).quote;
    checkRequest(request);
    const pricing = await api(this, "/pricing?" + new URLSearchParams({ type: "model", model: modelId }), "价格查询");
    const points = pricing.fixedPoints;
    if (pricing.model !== modelId || pricing.available !== true || typeof points !== "number" || !Number.isFinite(points) || points < 0) {
      throw new Error("A7W 未返回可用的固定点数，暂不能准备报价");
    }
    // 这是本地报价标识。只有显式提交才会创建 A7W 任务。
    return { requestId: `a7w-price-${request.source.metadata.sha256}`, cost: { min: points, max: points, unit: "点" } };
  },
  async upscaleVideo(request: VideoUpscaleRequest): Promise<MediaAsset[]> {
    if (request.model === flashModel) return flashSubmit(this, request);
    checkRequest(request);
    if (request.preparation.requestId !== `a7w-price-${request.source.metadata.sha256}`) throw new Error("原视频与 A7W 报价不匹配");
    if (!this.saveTaskData || !request.source.uploadTemporary) throw new Error("当前宿主缺少 A7W 上传或任务保存能力，请先更新 Lum");
    const video = httpsUrl(await request.source.uploadTemporary(), "A7W 临时上传未返回可访问的视频地址");
    let taskId: string;
    try {
      taskId = readTaskId((await api(this, "/tasks", "提交", { model: modelId, video })).task_id);
    } catch {
      throw new Error("A7W 提交结果未知，请先核对平台任务记录，避免重复扣费");
    }
    const save = saver(this, taskId);
    try { await save(); }
    catch { throw new Error(`A7W 已创建任务 ${taskId}，但 Lum 无法保存任务 ID，请到平台查询原任务`); }
    return await poll(this, taskId, save);
  },
  async resumeTask(data: ProviderTaskData): Promise<MediaAsset[]> {
    if (data.kind === "a7wFlashVsr") return flashPoll(this, flashTaskId(data.taskId), 1, true);
    if (data.kind !== "a7wTopazVideo") throw new Error("A7W 恢复数据无效");
    const taskId = readTaskId(data.taskId);
    return await poll(this, taskId, saver(this, taskId));
  },
} satisfies ProviderDefinition<typeof rules>;
