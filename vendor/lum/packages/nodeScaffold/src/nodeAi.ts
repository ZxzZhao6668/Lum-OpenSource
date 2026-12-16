import { onScopeDispose } from "vue";
import { runAgentLoop, type AgentTool, type AgentToolResult } from "@earendil-works/pi-agent-core";
import { createAssistantMessageEventStream, type AssistantMessage, type Context, type Message, type Model } from "@earendil-works/pi-ai";
import { EventSourceParserStream } from "eventsource-parser/stream";
import type { EnhancementTaskOwner, EnhancementTaskSnapshot, EnhancementVideoSource, MediaGenerationRequest, MediaModel, MediaOperation } from "@lum/tools-scaffold/runtime";
import type { NodeOutput } from "./values";
import { startCodexActivity } from "./codexActivity";
export { codexActivities, startCodexActivity, type CodexStage } from "./codexActivity";

export type NodeAiModel = {
  isDefault?: boolean;
  providerId: string;
  providerLabel: string;
  modelId: string;
  label: string;
  protocol: "openai-completions" | "openai-responses" | "anthropic-messages" | "lum-codex";
  contextWindow?: number;
  maxOutputTokens?: number;
  /** 模型可选的推理档位；为空表示不可调。 */
  reasoningLevels?: string[];
};
export type NodeMediaModel = Omit<MediaModel, "mode"> & {
  mode?: (string | string[])[];
};
export type { MediaOperation } from "@lum/tools-scaffold/runtime";
export { enhancementRouteRate, enhancementShortEdgeFits, hasDirectEnhancementPricing } from "@lum/tools-scaffold/runtime";
export type { EnhancementTaskOwner, EnhancementTaskSnapshot, EnhancementVideoSource } from "@lum/tools-scaffold/runtime";
export type NodeUpscaleRequest = import("@lum/tools-scaffold/runtime").MediaUpscaleRequest & { directory: string; outputDirectory: string };
export type NodeImageRequest = {
  operation?: MediaOperation;
  directory: string;
  providerId: string;
  modelId: string;
  prompt: string;
  outputDirectory: string;
  images?: { path: string; mimeType: string }[];
  ratio?: string;
  size?: string;
  n?: number;
  other?: Record<string, unknown>;
};
export type NodeImageResult = { path: string; mimeType: string; mediaType: "image" };
export type NodeVideoRequest = Omit<MediaGenerationRequest, "size" | "n"> & { directory: string; outputDirectory: string };
export type NodeVideoEditRequest = import("@lum/tools-scaffold/runtime").VideoEditRequest & { directory: string; outputDirectory: string };
export type NodeVideoResult = { path: string; mimeType: string; mediaType: "video" };
export type NodeMediaPriceRequest = (NodeImageRequest & { mediaType: "image" }) | (NodeVideoRequest & { mediaType: "video" }) | (NodeAudioRequest & { mediaType: "audio" });
export type NodeMediaPrice = { price: string; tips: string };
export type NodeAudioRequest = Pick<MediaGenerationRequest, "providerId" | "modelId" | "prompt" | "images" | "audios" | "voice" | "speed" | "volume" | "pitch" | "language" | "format" | "sampleRate" | "other"> & { directory: string; outputDirectory: string };
export type NodeAudioResult = { path: string; mimeType: string; mediaType: "audio" };
export type NodeAiRequest = {
  /** 仅用于本地进度，不随请求发送。 */
  activityTitle?: string;
  providerId: string;
  modelId: string;
  prompt: string;
  systemPrompt?: string;
  requireComplete?: boolean;
  maxResponseBytes?: number;
  /** 推理档位，取自所选模型的 reasoningLevels；不传则由模型决定。 */
  thinkingLevel?: string;
  directory?: string;
  references?: Extract<NodeOutput, { dataType: "STRING" | "IMAGE" | "VIDEO" | "FILE" }>[];
  requireImageReferences?: boolean;
  tools?: NodeAiTool[];
  onEvent?: (event: NodeAiEvent) => void;
  signal?: AbortSignal;
};
export type NodeAiResult = {
  text: string;
  reasoning?: string;
};
export type NodeAiEvent = { type: "text" | "reasoning"; delta: string }
  | { type: "toolStart"; id: string; name: string; args: unknown }
  | { type: "toolEnd"; id: string; name: string; result: unknown; isError: boolean };
export type NodeAiTool = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  execute(args: Record<string, unknown>, signal?: AbortSignal): unknown | Promise<unknown>;
};

async function readResult<T>(response: Response): Promise<T> {
  const result = await response.json();
  if (!response.ok || result.code !== 200) throw Object.assign(new Error(result.message || `AI 请求失败（HTTP ${response.status}），请稍后重试。`), { status: response.status, data: result.data });
  return result.data;
}

// ACT: 独立 UMD 各有模块作用域，共用宿主缓存；模型设置保存后失效，不按节点重复请求。
const modelCacheKey = Symbol.for("toonflow.nodeModels");
const modelCacheHost = globalThis as typeof globalThis & { [modelCacheKey]?: Map<string, Promise<unknown[]>> };
const modelCache = modelCacheHost[modelCacheKey] ??= new Map<string, Promise<unknown[]>>();

type MediaPriceCache = {
  prices: Map<string, { expires: number; value: Promise<NodeMediaPrice | null> }>;
  requestedAt: Map<string, number>;
};
const mediaPriceCacheKey = Symbol.for("toonflow.nodeMediaPrices");
const mediaPriceCacheHost = globalThis as typeof globalThis & { [mediaPriceCacheKey]?: MediaPriceCache };
const mediaPriceCache = mediaPriceCacheHost[mediaPriceCacheKey] ??= (() => {
  const cache: MediaPriceCache = { prices: new Map(), requestedAt: new Map() };
  if (typeof window !== "undefined") {
    const invalidate = (event: Event) => {
      if (event.type === "lum:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
      cache.prices.clear();
    };
    window.addEventListener("lum:provider-config-changed", invalidate);
    window.addEventListener("lum:plugin-installed", invalidate);
  }
  return cache;
})();

export type NodeMediaResult = NodeImageResult | NodeVideoResult | NodeAudioResult;
export type NodeGenerationProgress = { stage: "uploading" | "submitting" | "accepted"; externalTaskId?: string };
type MediaTaskResult = { code: number; data: NodeMediaResult[] | null; message: string };
export type NodeMediaTaskStatus = {
  taskId: string;
  state?: "preparing" | "prepared" | "preparationUnknown" | "running" | "interrupted" | "succeeded" | "failed" | "cancelled";
  preparation?: import("@lum/tools-scaffold/runtime").EnhancementTaskSnapshot["preparation"];
  resumable?: boolean;
  providerData?: unknown;
  generationProgress?: NodeGenerationProgress;
  codexImageProgress?: { stage: "preparing" | "connecting" | "waiting" | "generating" | "saving"; startedAt: number };
  nodeId?: string;
  canvasPath?: string;
  result?: MediaTaskResult;
};
export type NodeMediaTaskOptions = {
  activityTitle?: string;
  activityStartedAt?: number;
  taskId?: string;
  nodeId?: string;
  canvasPath?: string;
  /** Lum 已确认本地任务号；上游接单信息另由 onStatus 提供。 */
  onSubmitted?: () => void;
  onStatus?: (status: NodeMediaTaskStatus) => void | Promise<void>;
  onPollDelay?: () => void;
  isCancelled?: () => boolean;
};
type PendingMediaTask = Pick<NodeMediaTaskOptions, "onStatus" | "onPollDelay"> & {
  key: string;
  taskId: string;
  directory: string;
  failedAt?: number;
  resume?: boolean;
  saving?: boolean;
  finish: (result: MediaTaskResult) => void;
  fail: (error: unknown) => void;
};
const mediaTasksKey = Symbol.for("toonflow.nodeMediaTasks.v2");
const mediaTasksHost = globalThis as typeof globalThis & { [mediaTasksKey]?: ReturnType<typeof createMediaTasks> };
// ACT: 图片、视频等独立 UMD 共用短轮询；每批最多 100 项，不按节点占用长连接。
const mediaTasks = mediaTasksHost[mediaTasksKey] ??= createMediaTasks();

function createMediaTasks() {
  const pending = new Map<string, PendingMediaTask>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let polling = false;

  function schedule(delay = 1000) {
    if (polling || timer !== undefined || !pending.size) return;
    timer = setTimeout(poll, delay);
  }

  function delayed(task: PendingMediaTask, error: unknown) {
    // 状态查询允许 90 秒临时断线。缺少某条回执不能把整批任务判为断线。
    task.failedAt ??= Date.now();
    if (task.failedAt + 5000 <= Date.now()) {
      try { task.onPollDelay?.(); } catch { /* 展示异常不影响任务轮询 */ }
    }
    if (task.failedAt + 90000 <= Date.now()) task.fail(Object.assign(error instanceof Error ? error : new Error("生成状态查询中断"), { mediaTaskDisconnected: true }));
  }

  async function deliver(task: PendingMediaTask, item: NodeMediaTaskStatus) {
    task.resume = false;
    task.failedAt = undefined;
    // 节点可能正在等待画布落盘。只暂停这条任务，其他节点继续接收结果。
    task.saving = true;
    try {
      await task.onStatus?.(item);
      if (pending.get(task.key) === task && item.result) task.finish(item.result);
    } catch (error) {
      if (pending.get(task.key) === task) task.fail(error);
    } finally {
      task.saving = false;
    }
  }

  async function poll() {
    timer = undefined;
    polling = true;
    try {
      const groups = new Map<string, PendingMediaTask[]>();
      for (const task of pending.values()) {
        if (task.saving) continue;
        const key = JSON.stringify([task.directory, !!task.resume]);
        const group = groups.get(key);
        if (group) group.push(task);
        else groups.set(key, [task]);
      }
      for (const tasks of groups.values()) {
        for (let offset = 0; offset < tasks.length; offset += 100) {
          const batch = tasks.slice(offset, offset + 100).filter(task => pending.get(task.key) === task);
          if (!batch.length) continue;
          const { directory, resume } = batch[0]!;
          try {
            const results = await fetch("/api/ai/media/tasks/status", {
              method: "POST", headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
              body: JSON.stringify({ directory, taskIds: batch.map(task => task.taskId), ...(resume ? { resume: true } : {}) }), signal: AbortSignal.timeout(10000),
            }).then(readResult<NodeMediaTaskStatus[]>);
            const byId = new Map(results.map(result => [result.taskId, result]));
            for (const task of batch) {
              if (pending.get(task.key) !== task) continue;
              const item = byId.get(task.taskId);
              if (item) void deliver(task, item);
              else delayed(task, new Error("生成任务响应不完整，请重试"));
            }
          } catch (error) {
            for (const task of batch) if (pending.get(task.key) === task) delayed(task, error);
          }
        }
      }
    } finally {
      polling = false;
      schedule();
    }
  }

  function wait(directory: string, taskId: string, signal: AbortSignal, options: NodeMediaTaskOptions = {}, resume = false) {
    signal.throwIfAborted();
    const key = JSON.stringify([directory, taskId]);
    if (pending.has(key)) throw new Error("生成任务已在当前窗口查询，请等待查询结束");
    return new Promise<NonNullable<MediaTaskResult["data"]>>((resolve, reject) => {
      const cleanup = () => {
        if (pending.get(key) === task) pending.delete(key);
        signal.removeEventListener("abort", abort);
        if (!pending.size) { clearTimeout(timer); timer = undefined; }
      };
      const abort = () => { cleanup(); reject(signal.reason); };
      const task: PendingMediaTask = {
        key,
        taskId,
        directory,
        resume,
        onStatus: options.onStatus,
        onPollDelay: options.onPollDelay,
        finish(result) {
          cleanup();
          if (result.code === 200 && result.data) resolve(result.data);
          else reject(new Error(result.message || "媒体生成失败"));
        },
        fail(error) { cleanup(); reject(error); },
      };
      pending.set(key, task);
      signal.addEventListener("abort", abort, { once: true });
      schedule();
    });
  }

  return { wait };
}

export function invalidateNodeModels(type: "language" | "media") {
  modelCache.delete(type === "language" ? "/api/ai/models" : "/api/ai/media/models");
  if (type === "media") mediaPriceCache.prices.clear();
}

async function readModels<T>(url: string, signal: AbortSignal): Promise<T[]> {
  signal.throwIfAborted();
  let pending = modelCache.get(url);
  if (!pending) {
    const request = fetch(url, { cache: "no-store", headers: { "x-lum-workspace": "1" } }).then(readResult<unknown[]>).catch(error => {
      if (modelCache.get(url) === request) modelCache.delete(url);
      throw error;
    });
    pending = request;
    modelCache.set(url, request);
  }
  // 单个节点关闭只取消自己的等待，不能中断其他节点共用的请求。
  let cancel = () => {};
  try {
    const models = await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        cancel = () => reject(signal.reason);
        signal.addEventListener("abort", cancel, { once: true });
      }),
    ]);
    signal.throwIfAborted();
    return modelCache.get(url) === pending ? models as T[] : readModels<T>(url, signal);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}

async function requestModel(input: NodeAiRequest, context: Context, model: Model<NodeAiModel["protocol"]>, signal: AbortSignal, activity?: ReturnType<typeof startCodexActivity>) {
  const { providerId, modelId, references, directory, onEvent, requireImageReferences, thinkingLevel } = input;
  const stream = createAssistantMessageEventStream();
  try {
    signal.throwIfAborted();
    activity?.update("connecting");
    let response = await fetch("/api/ai/generate", {
      method: "POST", headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ providerId, modelId, context, directory, references, requireImageReferences, thinkingLevel }), signal,
    });
    if (input.maxResponseBytes !== undefined && response.body) {
      // 在解码 SSE 之前限制字节数，超大的单个事件也不会在页面累积到 JSON.parse。
      const limit = input.maxResponseBytes;
      let received = 0;
      const bounded = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, output) {
          received += chunk.byteLength;
          if (received > limit) throw new Error("模型返回的数据过大，已停止接收。可降低推理档位或更换文本模型后再试。");
          output.enqueue(chunk);
        },
      }));
      response = new Response(bounded, { headers: response.headers, status: response.status, statusText: response.statusText });
    }
    if (!response.ok) await readResult(response);
    if (!response.body || !response.headers.get("content-type")?.includes("text/event-stream")) throw new Error("AI 未返回预期的 SSE 数据流，无法接收生成内容。");
    const reader = response.body.pipeThrough(new TextDecoderStream()).pipeThrough(new EventSourceParserStream()).getReader();
    activity?.update("waiting");
    try {
      while (true) {
        const { value, done } = await reader.read();
        signal.throwIfAborted();
        if (done) throw new Error("AI 数据流提前结束，生成内容可能不完整，请重试。");
        const event = JSON.parse(value.data);
        if (event.type === "error") throw new Error(event.message || "AI 生成失败");
        if (event.type === "text" || event.type === "reasoning") {
          activity?.update(event.type === "text" ? "writing" : "reasoning");
          onEvent?.(event);
        }
        if (event.type !== "done") continue;
        const message = event.message as AssistantMessage;
        if (message?.role !== "assistant" || !Array.isArray(message.content)) throw new Error("AI 返回的消息不完整，请确认 Lum 服务端已更新后重试。");
        if (message.stopReason === "deferred" || message.stopReason === "pending") throw new Error("AI 返回的任务尚未完成，本次生成未能正常结束。");
        if (message.stopReason === "error" || message.stopReason === "aborted") throw new Error(message.errorMessage || "AI 请求失败");
        // ACT: 增量直接通知 UI；SDK 只消费完整单轮消息，避免每个 token 传输全量快照。
        stream.push({ type: "start", partial: { ...message, content: [], stopReason: "pending" } });
        stream.push({ type: "done", reason: message.stopReason, message });
        break;
      }
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } catch (error) {
    const reason = signal.aborted ? "aborted" : "error";
    stream.push({ type: "error", reason, error: {
      role: "assistant", content: [], api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
      stopReason: reason, errorMessage: error instanceof Error ? error.message : "AI 请求失败",
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    } });
  }
  return stream;
}

export function useNodeAi(activityTitle?: string | (() => string | undefined)) {
  const taskTitle = (fallback: string) => (typeof activityTitle === "function" ? activityTitle() : activityTitle) || fallback;
  const controller = new AbortController();
  onScopeDispose(() => controller.abort());
  const requestSignal = (signal?: AbortSignal) => signal ? AbortSignal.any([controller.signal, signal]) : controller.signal;

  async function getModels(signal?: AbortSignal) {
    return readModels<NodeAiModel>("/api/ai/models", requestSignal(signal));
  }

  async function getVideoUpscaleCatalog(signal?: AbortSignal) {
    const response = await fetch("/api/ai/media/models?operation=upscale&catalog=1", { cache: "no-store", signal: requestSignal(signal) });
    const data = await readResult<NodeMediaModel[] | { models: NodeMediaModel[]; warnings: string[] }>(response);
    // 旧宿主忽略查询参数并返回所有媒体模型。
    return Array.isArray(data) ? { models: data.filter(model => model.operation === "upscale"), warnings: [] } : data;
  }

  async function getMediaModels(signal?: AbortSignal, operation: MediaOperation = "generate") {
    if (operation === "upscale") return (await getVideoUpscaleCatalog(signal)).models;
    return (await readModels<NodeMediaModel>("/api/ai/media/models", requestSignal(signal))).filter(model => (model.operation ?? "generate") === operation);
  }

  async function getMediaPrice(input: NodeMediaPriceRequest, signal?: AbortSignal): Promise<NodeMediaPrice | null> {
    const waitingSignal = requestSignal(signal);
    waitingSignal.throwIfAborted();
    const now = Date.now();
    const { prices, requestedAt } = mediaPriceCache;
    for (const [key, entry] of prices) if (entry.expires <= now) prices.delete(key);
    for (const [key, time] of requestedAt) if (time + 2000 <= now) requestedAt.delete(key);
    const key = JSON.stringify({ ...input, outputDirectory: undefined });
    let entry = prices.get(key);
    if (!entry) {
      // ACT: 节流状态跨节点面板重建保留；每个节点最多每 2 秒发起一次新报价。
      const nodeKey = JSON.stringify([input.directory, input.outputDirectory, input.providerId]);
      const delay = (requestedAt.get(nodeKey) ?? 0) + 2000 - now;
      if (delay > 0) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let cancel = () => {};
        try {
          await new Promise<void>((resolve, reject) => {
            timer = setTimeout(resolve, delay);
            cancel = () => reject(waitingSignal.reason);
            waitingSignal.addEventListener("abort", cancel, { once: true });
          });
          return await getMediaPrice(input, signal);
        } finally {
          clearTimeout(timer);
          waitingSignal.removeEventListener("abort", cancel);
        }
      }
      requestedAt.set(nodeKey, now);
      if (requestedAt.size > 500) requestedAt.delete(requestedAt.keys().next().value!);
      if (prices.size >= 500) prices.delete(prices.keys().next().value!);
      const hasReferences = !!(("enhancement" in input && input.enhancement) || input.images?.length || ("videos" in input && input.videos?.length) || ("audios" in input && input.audios?.length)
        || ("firstFrame" in input && input.firstFrame) || ("lastFrame" in input && input.lastFrame));
      const pending = { expires: Infinity, value: Promise.resolve<NodeMediaPrice | null>(null) };
      // ACT: 最多缓存 500 条 / 30 秒；参考文件没有前端修订号，只合并进行中的查询，避免同路径覆盖后复用旧价。
      pending.value = fetch("/api/ai/media/price", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(15000),
      }).then(readResult<NodeMediaPrice | null>).then(price => {
        if (price !== null && (!price || typeof price.price !== "string" || !price.price.trim() || typeof price.tips !== "string")) {
          throw new Error("价格响应格式不正确");
        }
        pending.expires = hasReferences ? 0 : Date.now() + 30000;
        return price;
      }).catch(error => {
        pending.expires = Date.now() + 5000;
        throw error;
      });
      prices.set(key, pending);
      entry = pending;
    }
    // 单个节点退出只取消自己的等待，共用请求继续为其他节点提供结果。
    let cancel = () => {};
    try {
      const price = await Promise.race([entry.value, new Promise<never>((_resolve, reject) => {
        cancel = () => reject(waitingSignal.reason);
        waitingSignal.addEventListener("abort", cancel, { once: true });
      })]);
      waitingSignal.throwIfAborted();
      return prices.get(key) === entry ? price : getMediaPrice(input, signal);
    } finally {
      waitingSignal.removeEventListener("abort", cancel);
    }
  }

  async function generateMedia<T extends "image" | "video" | "audio">(mediaType: T, input: NodeImageRequest | NodeVideoRequest | NodeAudioRequest, signal?: AbortSignal, options: NodeMediaTaskOptions = {}) {
    const waitingSignal = requestSignal(signal);
    waitingSignal.throwIfAborted();
    const taskId = options.taskId ?? crypto.randomUUID();
    // 提交使用独立超时；断线或卸载只结束等待，任务仍可按提交前保存的 ID 查询。
    const submitted = fetch("/api/ai/media/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ ...input, mediaType, taskId, nodeId: options.nodeId, canvasPath: options.canvasPath }), signal: AbortSignal.timeout(30000),
    }).then(response => readResult<{ taskId: string }>(response).catch(error => {
      // 仅标记提交响应的明确拒绝；取消请求和后续状态查询失败不能释放任务身份。
      if (!waitingSignal.aborted && error instanceof Error && [400, 401, 403, 404, 405, 413, 415, 422, 429].includes(response.status)) {
        Object.assign(error, { mediaTaskRejected: true });
      }
      throw error;
    })).then(async result => {
      if (options.isCancelled?.()) await cancelMedia(input.directory, taskId);
      return result;
    });
    const explicitCancel = () => {
      if (!options.taskId) void submitted.then(() => cancelMedia(input.directory, taskId), () => cancelMedia(input.directory, taskId)).catch(() => {});
    };
    waitingSignal.addEventListener("abort", explicitCancel, { once: true });
    let abort = () => {};
    try {
      const started = await Promise.race([submitted, new Promise<never>((_resolve, reject) => {
        abort = () => reject(waitingSignal.reason);
        waitingSignal.addEventListener("abort", abort, { once: true });
      })]);
      waitingSignal.throwIfAborted();
      if (started.taskId !== taskId) throw new Error("生成任务响应无效，无法确认任务状态，请确认 Lum 服务端已更新后重试。");
      try { options.onSubmitted?.(); }
      catch { /* 提示渲染失败不改变后台生成任务。 */ }
    } catch (error) {
      if (!waitingSignal.aborted) explicitCancel();
      waitingSignal.removeEventListener("abort", explicitCancel);
      throw error;
    } finally {
      waitingSignal.removeEventListener("abort", abort);
    }
    try {
      return await mediaTasks.wait(input.directory, taskId, waitingSignal, options) as { path: string; mimeType: string; mediaType: T }[];
    } catch (error) {
      if (!options.taskId && (error as { mediaTaskDisconnected?: boolean })?.mediaTaskDisconnected) void cancelMedia(input.directory, taskId).catch(() => {});
      throw error;
    } finally {
      waitingSignal.removeEventListener("abort", explicitCancel);
    }
  }

  async function trackImage<T>(codex: boolean, options: NodeMediaTaskOptions | undefined, start: (tracked: NodeMediaTaskOptions) => Promise<T>) {
    const title = options?.activityTitle || taskTitle("图片生成");
    let activity = codex ? startCodexActivity("image", title, { id: options?.taskId, startedAt: options?.activityStartedAt }) : undefined;
    try {
      return await start({
        ...options,
        onSubmitted() {
          activity?.update("waiting");
          options?.onSubmitted?.();
        },
        onPollDelay() {
          activity?.update("delayed");
          options?.onPollDelay?.();
        },
        onStatus(value) {
          const update = value.codexImageProgress;
          if (update) {
            activity ??= startCodexActivity("image", title, { id: value.taskId, startedAt: update.startedAt });
            activity.update(update.stage);
          } else if (value.state === "succeeded") activity?.update("saving");
          else if (value.state === "running") activity?.update("waiting");
          return options?.onStatus?.(value);
        },
      });
    } finally { activity?.finish(); }
  }

  function generateImage(input: NodeImageRequest, signal?: AbortSignal, options?: NodeMediaTaskOptions) {
    if (input.providerId !== "lum-codex") return generateMedia("image", input, signal, options);
    return trackImage(true, options, tracked => generateMedia("image", input, signal, tracked));
  }

  function generateVideo(input: NodeVideoRequest, signal?: AbortSignal, options?: NodeMediaTaskOptions) {
    return generateMedia("video", input, signal, options);
  }

  function generateAudio(input: NodeAudioRequest, signal?: AbortSignal, options?: NodeMediaTaskOptions) {
    return generateMedia("audio", input, signal, options);
  }

  function resumeMedia(directory: string, taskId: string, signal?: AbortSignal, options?: NodeMediaTaskOptions) {
    return trackImage(false, options, tracked => mediaTasks.wait(directory, taskId, requestSignal(signal), tracked, true));
  }

  async function cancelMedia(directory: string, taskId: string) {
    await fetch("/api/ai/media/tasks/cancel", {
      method: "POST", headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ directory, taskIds: [taskId] }), signal: AbortSignal.timeout(10000),
    }).then(readResult);
  }

  async function enhancementRequest<T = EnhancementTaskSnapshot>(action: "prepare" | "submit" | "read", body: Record<string, unknown>, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(action === "read" && !body.inspect && !body.resume && !body.abandon ? 15000 : 180000);
    return fetch(`/api/ai/media/enhancement/${action}`, {
      method: "POST", headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    }).then(readResult<T>);
  }
  function startEnhancement(mediaType: "video", input: NodeUpscaleRequest, owner: EnhancementTaskOwner) {
    const { directory, ...request } = input;
    return enhancementRequest("submit", { directory, mediaType, request, ...owner });
  }
  function prepareEnhancement(mediaType: "video", input: NodeUpscaleRequest, owner: EnhancementTaskOwner) {
    const { directory, ...request } = input;
    return enhancementRequest("prepare", { directory, mediaType, request, ...owner });
  }
  function submitEnhancement(mediaType: "video", input: NodeUpscaleRequest, owner: EnhancementTaskOwner, preparationId: string) {
    const { directory, ...request } = input;
    return enhancementRequest("submit", { directory, mediaType, request, ...owner, preparationId });
  }
  function readEnhancement(directory: string, owner: EnhancementTaskOwner, resume = false, signal?: AbortSignal) {
    return enhancementRequest("read", { directory, ...owner, resume }, signal);
  }
  function inspectEnhancement(directory: string, path: string, signal?: AbortSignal, origin?: EnhancementTaskOwner) {
    return enhancementRequest<EnhancementVideoSource>("read", { directory, inspect: path, origin }, requestSignal(signal));
  }
  function abandonEnhancement(directory: string, owner: EnhancementTaskOwner) {
    return enhancementRequest("read", { directory, ...owner, abandon: true });
  }

  async function generate(input: NodeAiRequest): Promise<NodeAiResult> {
    const activity = input.providerId === "lum-codex" ? startCodexActivity("text", input.activityTitle || taskTitle("文本生成")) : undefined;
    try { return await generateText(input, activity); }
    finally { activity?.finish(); }
  }

  async function generateText(input: NodeAiRequest, activity?: ReturnType<typeof startCodexActivity>): Promise<NodeAiResult> {
    const signal = requestSignal(input.signal);
    const callSignal = input.tools?.length ? AbortSignal.any([signal, AbortSignal.timeout(600000)]) : signal;
    const { providerId, modelId, prompt, systemPrompt, onEvent } = input;
    if (!prompt.trim()) throw new Error("请输入提示词");
    const definitions = input.tools ?? [];
    if (new Set(definitions.map(tool => tool.name)).size !== definitions.length) throw new Error("工具名称不能重复");
    const selected = (await getModels(callSignal)).find(model => model.providerId === providerId && model.modelId === modelId);
    if (!selected) throw new Error("所选模型不存在，请重新选择");
    const model: Model<NodeAiModel["protocol"]> = {
      id: modelId, name: selected.label, provider: providerId, api: selected.protocol, baseUrl: "",
      reasoning: false, input: ["text", "image"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: selected.contextWindow ?? 262144, maxTokens: selected.maxOutputTokens ?? 32768,
    };
    const tools: AgentTool[] = definitions.map(tool => ({
      name: tool.name, label: tool.name, description: tool.description, parameters: tool.parameters,
      async execute(_id, args, toolSignal) {
        callSignal.throwIfAborted();
        activity?.update("tool");
        if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("工具参数格式错误：必须是对象。");
        const result = await tool.execute(args as Record<string, unknown>, toolSignal) ?? null;
        callSignal.throwIfAborted();
        return { content: [{ type: "text", text: JSON.stringify(result) ?? "null" }], details: undefined };
      },
    }));
    let turns = 0;
    const messages = await runAgentLoop([{ role: "user", content: prompt, timestamp: Date.now() }], {
      systemPrompt: systemPrompt ?? "", messages: [], tools,
    }, {
      model, convertToLlm: messages => messages as Message[], toolExecution: "sequential",
      shouldStopAfterTurn: ({ message }) => ++turns >= 40 || message.stopReason === "length",
    }, event => {
      callSignal.throwIfAborted();
      if (event.type === "tool_execution_start") onEvent?.({ type: "toolStart", id: event.toolCallId, name: event.toolName, args: event.args });
      if (event.type === "tool_execution_end" && onEvent) {
        const text = (event.result as AgentToolResult<unknown>).content.filter(part => part.type === "text").map(part => part.text).join("\n");
        onEvent({ type: "toolEnd", id: event.toolCallId, name: event.toolName, result: event.isError ? text : JSON.parse(text), isError: event.isError });
      }
    }, callSignal, (_model, context) => requestModel(input, context, model, callSignal, activity));
    callSignal.throwIfAborted();
    const message = messages.findLast((message): message is AssistantMessage => message.role === "assistant");
    if (!message) throw new Error("AI 未返回结果");
    if (message.stopReason === "error" || message.stopReason === "aborted") throw new Error(message.errorMessage || "AI 请求失败");
    if ((input.requireComplete || definitions.length) && message.stopReason === "length") throw new Error("模型输出达到上限，请精简任务后重试");
    if (message.content.some(part => part.type === "toolCall")) throw new Error("AI 已达到 40 轮调用上限，请缩小任务后重试");
    const text = message.content.filter(part => part.type === "text").map(part => part.text).join("");
    const reasoning = message.content.filter(part => part.type === "thinking").map(part => part.thinking).join("");
    return { text, ...(reasoning ? { reasoning } : {}) };
  }

  return { startEnhancement, prepareEnhancement, submitEnhancement, readEnhancement, inspectEnhancement, abandonEnhancement, getModels, getMediaModels, getMediaPrice, generateImage, generateVideo, generateAudio, resumeMedia, cancelMedia, getVideoUpscaleCatalog, generate };
}
