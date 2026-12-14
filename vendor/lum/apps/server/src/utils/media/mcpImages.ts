import { callMcpModel, getMcpModelBinding, listMcpModelBindings } from "@/utils/mcp/modelBindings";
import { remoteAddress } from "@/utils/workspace/download";
import type { MediaGenerationRequest, MediaModel } from "@lum/tools-scaffold/runtime";

export const mcpImageProviderId = "lum-mcp-models";

export function listMcpImageModels(): MediaModel[] {
  return listMcpModelBindings("image").map(binding => ({
    providerId: mcpImageProviderId, providerLabel: "MCP", modelId: binding.id, label: binding.label, type: "image",
    supportsPrice: false, mode: binding.inputs.images ? ["text", "multiReference"] : ["text"],
    mcpImageInputs: { size: !!binding.inputs.size, aspectRatio: !!binding.inputs.aspectRatio },
    imageSizes: binding.imageSizes, imageRatios: binding.imageRatios, imageBatchMax: 1,
  }));
}

export function resolveMcpImageModel(request: MediaGenerationRequest, mediaType: string) {
  const binding = getMcpModelBinding(request.modelId, "image");
  if (!binding || mediaType !== "image" || request.operation && request.operation !== "generate")
    throw Object.assign(new Error("所选 MCP 生图模型已停用、被删除或不支持此操作"), { status: 400 });
  if (request.n !== undefined && request.n !== 1)
    throw Object.assign(new Error("此 MCP 图片模型每次请求仅支持一张图片"), { status: 400 });
  if (request.images?.length && !binding.inputs.images)
    throw Object.assign(new Error("此 MCP 模型未映射参考图参数，请移除参考图或选择支持图片输入的模型"), { status: 400 });
  for (const [key, value, choices, label] of [
    ["size", request.size, binding.imageSizes, "分辨率"],
    ["aspectRatio", request.ratio, binding.imageRatios, "比例"],
  ] as const) {
    if (binding.requiredInputs?.includes(key) && !value)
      throw Object.assign(new Error(`请设置此 MCP 模型要求的${label}`), { status: 400 });
    if (value && choices?.length && !choices.includes(value))
      throw Object.assign(new Error(`所选${label}不在此 MCP 工具的可选值内`), { status: 400 });
  }
  return binding;
}

type ImageBinding = ReturnType<typeof resolveMcpImageModel>;

function imageUrl(url: string): MediaAsset {
  return { type: "url", mediaType: "image", url: remoteAddress(url, true).href };
}

// Only inspect documented image fields, never fetch URLs embedded in explanatory text.
function structuredImages(value: unknown, depth = 0): MediaAsset[] {
  if (depth > 12 || !value) return [];
  if (typeof value === "string") {
    const header = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(value);
    if (header) return [{ type: "base64", mediaType: "image", data: value, mimeType: header[1]! }];
    if (/^https:\/\/\S+$/i.test(value)) return [imageUrl(value)];
    return [];
  }
  if (Array.isArray(value)) return value.flatMap(item => structuredImages(item, depth + 1));
  if (typeof value !== "object") return [];
  const item = value as Record<string, unknown>;
  if (typeof item.b64_json === "string") return [{ type: "base64", mediaType: "image", data: item.b64_json, mimeType: "" }];
  const mime = item.mimeType ?? item.mime_type;
  if (typeof mime === "string" && mime.startsWith("image/") && typeof item.data === "string")
    return [{ type: "base64", mediaType: "image", data: item.data, mimeType: mime }];
  if (typeof item.url === "string") return [imageUrl(item.url)];
  for (const key of ["images", "image", "data", "result", "candidates", "content", "parts", "inlineData", "inline_data", "image_url"]) {
    const images = structuredImages(item[key], depth + 1);
    if (images.length) return images;
  }
  return [];
}

export async function generateMcpImages(binding: ImageBinding, request: MediaGenerationRequest, images: string[] | undefined, signal?: AbortSignal): Promise<MediaAsset[]> {
  const result = await callMcpModel(binding, { prompt: request.prompt, images, size: request.size, aspectRatio: request.ratio }, signal);
  signal?.throwIfAborted();
  const direct = result.content.flatMap((part): MediaAsset[] => {
    if (part.type === "image") return [{ type: "base64", mediaType: "image", mimeType: part.mimeType, data: part.data }];
    if (part.type === "resource" && "blob" in part.resource && part.resource.mimeType?.startsWith("image/"))
      return [{ type: "base64", mediaType: "image", data: part.resource.blob, mimeType: part.resource.mimeType }];
    return [];
  });
  if (direct.length) return direct;
  const structured = structuredImages(result.structuredContent);
  if (structured.length) return structured;
  const assets = result.content.flatMap((part): MediaAsset[] => {
    if (part.type === "resource_link" && (!part.mimeType || part.mimeType.startsWith("image/")) && /^https:\/\//i.test(part.uri)) return [imageUrl(part.uri)];
    if (part.type !== "text") return [];
    const value = part.text.trim();
    if (!/^[\[{]/.test(value)) return structuredImages(value);
    let parsed: unknown;
    try { parsed = JSON.parse(value); } catch { return []; }
    return structuredImages(parsed);
  });
  if (!assets.length) throw new Error("MCP 工具未返回可用图片。需要图片内容、包含图片数据的 JSON 或公网 HTTPS 图片地址。");
  return assets;
}
