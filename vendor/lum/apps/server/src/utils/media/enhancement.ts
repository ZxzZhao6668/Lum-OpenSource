import { createHash } from "node:crypto";
import { hasDirectEnhancementPricing } from "@lum/tools-scaffold/runtime";
import type { MediaGenerationRequest, GeneratedMedia } from "@lum/tools-scaffold/runtime";
import type { EnhancementSource, ProviderTaskData } from "@lum/providers";
import { z } from "zod";
import conf from "@/utils/conf";
import { accountVideoUpscaleModels, getMediaProvider, loadMediaProviderSource } from "./provider";
import { enhancementCapabilitiesSchema, enhancementMetadataSchema, enhancementQuoteSchema } from "./enhancementSchemas";
import { inspectEnhancementFile, createEnhancementSource, validateEnhancementOptions, downloadEnhancementOutput, verifyPublicEnhancementSource } from "./enhancementFiles";
import { resolveWorkspacePath } from "@/utils/workspace/files";
import type { MediaGenerationTask } from "./generation";
import { getTosSettings } from "./tosSettings";
import { uploadTosVideo } from "./tosUpload";

export const frozenEnhancementSchema = z.strictObject({
  preparationId: z.uuid(), source: z.strictObject({ path: z.string(), metadata: enhancementMetadataSchema }),
  revision: z.string(), configRevision: z.string(), capabilities: enhancementCapabilitiesSchema,
  quote: enhancementQuoteSchema.optional(), validUntil: z.number().optional(),
});
export type FrozenEnhancement = z.infer<typeof frozenEnhancementSchema>;
type ApiKeyRule = Record<string, unknown>;
export function hasEnhancementConfiguration(rules: readonly ApiKeyRule[], config: Record<string, unknown>) {
  const rule = rules.find(item => item.field === "apiKey");
  if (!rule) return true;
  const apiKey = Object.hasOwn(config, "apiKey") ? config.apiKey : rule.value;
  return typeof apiKey === "string" && !!apiKey.trim();
}
// The shipped legacy adapter calculates its receipt locally, without calling a pricing API.
export function legacyFlashUnitPrice(id: string, model: string, revision: string | undefined) {
  return id === "a7w" && model === "flashvsr" && revision === "8bf8dca4acbf1fb7039ce63e857a0de1ec92b89665e94b38f8c39213b20f1c18"
    ? { pointsPerSecond: 8, minimumSeconds: 5, pointsPerQuery: 2 } : undefined;
}
function invalid(message: string): never { throw Object.assign(new Error(message), { status: 409 }); }
function stable(value: unknown): string { return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item); }
export async function enhancementProvider(cwd: string, type: "video", request: MediaGenerationRequest,
  save?: (data: ProviderTaskData) => Promise<void>, frozen?: FrozenEnhancement, signal?: AbortSignal, resumeAccepted = false) {
  if (type !== "video") invalid("当前仅支持视频超分");
  if (request.operation !== "upscale" || !request.enhancement) invalid("缺少明确的增强源和参数");
  const allowed = new Set(["operation", "enhancement", "providerId", "modelId", "prompt", "outputDirectory"]);
  if (Object.keys(request).some(key => !allowed.has(key) && request[key as keyof MediaGenerationRequest] !== undefined)) invalid("增强请求不能混入生成或编辑参数");
  const info = await getMediaProvider(request.providerId);
  const configs = conf.get("settings", {}).mediaProviderConfigs as Record<string, Record<string, unknown>> | undefined;
  const config = configs?.[info.id] ?? {};
  if (!hasEnhancementConfiguration(info.rules, config)) invalid("请先在媒体模型设置中配置供应商 API Key");
  const revision = createHash("sha256").update(info.source).digest("hex");
  const configRevision = createHash("sha256").update(stable(config)).digest("hex");
  if (frozen && (frozen.revision !== revision || frozen.configRevision !== configRevision)) invalid("供应商代码或配置已变化，不能推进原任务");
  let capabilities: FrozenEnhancement["capabilities"];
  if (info.supportsUpscaleCatalog && frozen && resumeAccepted) {
    // 上游已接单。当前账号可选模型可能变化，按已冻结的能力取回原任务。
    capabilities = frozen.capabilities;
  } else {
    const models = info.supportsUpscaleCatalog ? await accountVideoUpscaleModels(info, config, signal) : info.models;
    const model = models.find(model => model.id === request.modelId && model.type === type && model.operation === "upscale");
    if (!model?.enhancementCapabilities) invalid(info.supportsUpscaleCatalog ? "当前账号没有此超分模型，请刷新后重新选择" : "模型没有明确的增强能力");
    capabilities = enhancementCapabilitiesSchema.parse(model.enhancementCapabilities);
    if (frozen && stable(frozen.capabilities) !== stable(capabilities)) invalid("模型能力已变化，请重新选择超分参数");
  }
  const source = await inspectEnhancementFile(cwd, request.enhancement!.source.path, type, Math.min(500000000, capabilities.maxInputBytes), signal);
  if (request.enhancement.sourceSha256 && request.enhancement.sourceSha256 !== source.metadata.sha256) invalid("原视频内容已变化，请重新读取源视频");
  if (frozen && stable(source) !== stable(frozen.source)) invalid("增强源已变化，不能提交或恢复原任务");
  validateEnhancementOptions(source.metadata, request.enhancement!.options, capabilities, type);
  await resolveWorkspacePath(cwd, request.outputDirectory ?? "assets/generated", true);
  const allowA7wUpload = info.id === "a7w" || (info.id === "a7wSeedance25" && request.modelId === "flashvsr");
  const temporaryUploadKey = allowA7wUpload && typeof config.apiKey === "string" ? config.apiKey.trim().replace(/^Bearer\s+/i, "") : undefined;
  const scoped = await createEnhancementSource(cwd, source, signal, fetch, temporaryUploadKey);
  const provider = await loadMediaProviderSource(info.source, config, signal, undefined, cwd, save, scoped);
  const direct = hasDirectEnhancementPricing(capabilities);
  const executable = direct ? typeof provider.startVideoUpscale === "function"
    : typeof provider.upscaleVideo === "function" && typeof provider.prepareVideoUpscale === "function";
  if (!executable || typeof provider.resumeTask !== "function") invalid("供应商缺少实际增强或同 ID 恢复方法");
  return { provider, source, scoped, revision, configRevision, capabilities };
}

export async function executeEnhancement(cwd: string, type: "video", request: MediaGenerationRequest, frozen: FrozenEnhancement,
  task: MediaGenerationTask, signal?: AbortSignal, getSourceUrl?: () => Promise<string | undefined>): Promise<GeneratedMedia[]> {
  const hasCheckpoint = !!(task.checkpoint.providerData || task.checkpoint.assets?.length || task.checkpoint.files?.length);
  const context = await enhancementProvider(cwd, type, request, data => {
    const previous = task.checkpoint.providerData;
    if (data.kind === "a7wFlashVsr" && previous?.kind === data.kind && previous.taskId === data.taskId
      && data.stage === "poll" && data.remoteStatus === undefined && previous.remoteStatus === "processing") {
      data = { ...data, remoteStatus: previous.remoteStatus };
    }
    return task.save({ providerData: data, enhancementFileStage: undefined });
  }, frozen, signal, task.resume && hasCheckpoint).catch((cause: unknown) => {
    if (task.resume || hasCheckpoint || frozen.quote) throw cause;
    // Direct submission starts below. A failed local or catalog preflight cannot have created a paid order.
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw Object.assign(new Error(`超分任务未提交：${detail}`, { cause }), { code: "MEDIA_TASK_FAILED" });
  });
  let source: EnhancementSource = context.scoped.uploadTemporary ? { ...context.scoped, uploadTemporary: async () => {
    await task.save({ enhancementFileStage: "upload" });
    const result = await context.scoped.uploadTemporary!();
    await task.save({ enhancementFileStage: "accept" });
    return result;
  } } : context.scoped;
  if (context.capabilities.requiresPublicSourceUrl && !task.resume && !task.checkpoint.files?.length) {
    try {
      const input = request.enhancement!;
      let publicUrl = input.publicSourceUrl || await getSourceUrl?.();
      if (publicUrl) {
        await verifyPublicEnhancementSource(publicUrl, frozen.source.metadata, signal);
      } else if (input.uploadToTos && request.providerId === "starcubeTopaz") {
        const settings = await getTosSettings();
        if (!settings) throw Error("请在媒体模型设置中配置火山 TOS，或为原片填写公网直链");
        await task.save({ enhancementFileStage: "upload" });
        publicUrl = await uploadTosVideo(settings, context.scoped, signal);
        signal?.throwIfAborted();
        await task.save({ enhancementFileStage: "accept" });
      } else {
        throw Error("此供应商需要原片公网地址，请在超分节点填写视频直链");
      }
      source = { ...source, publicUrl };
    } catch (cause) {
      signal?.throwIfAborted();
      throw Object.assign(Error(cause instanceof Error ? cause.message : "公网原片校验失败"), { code: "MEDIA_TASK_FAILED" });
    }
  }
  const options = request.enhancement!.options;
  const saved = task.checkpoint.files;
  if (saved?.length) {
    const file = saved[0]!;
    const checked = await inspectEnhancementFile(cwd, file.path, type, Math.min(2000000000, frozen.capabilities.maxOutputBytes), signal);
    if (checked.metadata.sha256 !== file.hash) invalid("已验证的增强输出已变化");
    return [{ path: file.path, mediaType: type, mimeType: checked.metadata.mimeType, width: checked.metadata.width, height: checked.metadata.height }];
  }
  let assets: MediaAsset[];
  if (task.resume && task.checkpoint.assets?.length === 1) {
    assets = task.checkpoint.assets;
  } else if (task.resume) {
    if (!task.checkpoint.providerData) invalid("缺少同 ID 恢复凭据；不得重新提交增强任务");
    assets = await context.provider.resumeTask!(task.checkpoint.providerData);
  } else if (hasDirectEnhancementPricing(context.capabilities)) {
    assets = await context.provider.startVideoUpscale!({ operation: "upscale", model: request.modelId, source, options });
  } else if (!frozen.quote && legacyFlashUnitPrice(request.providerId, request.modelId, context.revision)) {
    const input = { operation: "upscale" as const, model: request.modelId, source, options };
    const preparation = await context.provider.prepareVideoUpscale!(input);
    assets = await context.provider.upscaleVideo!({ ...input, preparation });
  } else {
    if (!frozen.quote) invalid("缺少已准备的供应商报价");
    assets = await context.provider.upscaleVideo!({ operation: "upscale", model: request.modelId, source, options, preparation: frozen.quote });
  }
  if (assets.length !== 1 || assets[0]?.type !== "url" || assets[0].mediaType !== type) invalid("增强供应商须返回一个可流式下载的结果 URL");
  await task.save({ assets: [assets[0]], assetCount: 1 });
  const output = await downloadEnhancementOutput(cwd, request.outputDirectory ?? "assets/generated", assets[0].url, type,
    frozen.source.metadata, options, frozen.capabilities,
    path => task.save({ partialPaths: [...(task.checkpoint.partialPaths ?? []), path], enhancementFileStage: "download" }), signal,
    () => task.save({ enhancementFileStage: "validate" })).catch(async error => {
      // On the next explicit retry only, ask the original upstream task for a fresh download link.
      if (task.checkpoint.providerData && /HTTP (401|403|404|410)\b/.test(String(error))) await task.save({ assets: undefined });
      throw error;
    });
  const file = { path: output.path, mimeType: output.metadata.mimeType, mediaType: type, index: 0, hash: output.metadata.sha256 };
  await task.save({ files: [file] });
  return [{ path: file.path, mimeType: file.mimeType, mediaType: type, width: output.metadata.width, height: output.metadata.height }];
}
