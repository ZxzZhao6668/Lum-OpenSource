import { z } from "zod";
import { enhancementOptionsSchema } from "./enhancementSchemas";

const publicReceiptId = z.string().max(128).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/)
  .refine(id => !/^(?:https?:|data:|file:|blob:|sk-|bearer|basic:|token:|api[_-]?key:|eyJ[A-Za-z0-9_-]*\.|AKIA[0-9A-Z]{16})/i.test(id));
export const generationProgressSchema = z.discriminatedUnion("stage", [
  z.strictObject({ stage: z.enum(["uploading", "submitting"]) }),
  z.strictObject({ stage: z.literal("accepted"), externalTaskId: publicReceiptId.optional() }),
]);

const relativePath = z.string().min(1).max(2048).refine(
  path => !/^[\\/]|[:\u0000-\u001f]/.test(path) && path.split(/[\\/]/).every(part => part && part !== "." && part !== ".."),
  "路径必须是工作区内的相对路径，不能包含空路径段或 ..",
);
const imageReference = z.strictObject({ path: relativePath, mimeType: z.string().regex(/^image\/[a-z0-9.+-]+$/i) });
const videoReference = z.strictObject({ path: relativePath, mimeType: z.string().regex(/^video\/[a-z0-9.+-]+$/i) });
const audioReference = z.strictObject({ path: relativePath, mimeType: z.string().regex(/^audio\/[a-z0-9.+-]+$/i) });
const sharedFields = {
  operation: z.enum(["generate", "edit", "upscale"]).optional(),
  providerId: z.string().regex(/^[a-z][a-zA-Z0-9]{0,95}$/),
  modelId: z.string().trim().min(1).max(256),
  prompt: z.string().trim().min(1).max(100000),
  other: z.record(z.string(), z.json()).optional(),
  outputDirectory: relativePath.optional(),
  images: z.array(imageReference).max(64).optional(),
  ratio: z.string().regex(/^[1-9]\d{0,3}:[1-9]\d{0,3}$/).optional(),
};
const referenceMode = z.templateLiteral([z.enum(["image", "video", "audio"]), "Reference:", z.number()])
  .refine(value => /Reference:(?:[1-9]\d?|1\d{2}|2[0-4]\d|25[0-6])$/.test(value), "参考数量必须在 1 到 256 之间");

export const imageGenerationSchema = z.strictObject({
  ...sharedFields,
  n: z.number().int().min(1).max(4).optional(),
  providerId: z.union([sharedFields.providerId, z.literal("lum-mcp-models"), z.literal("lum-codex")]),
  size: z.string().trim().min(1).max(64).optional(),
  ratio: z.string().trim().min(1).max(64).optional(),
}).refine(request => request.providerId === "lum-mcp-models" || sharedFields.ratio.safeParse(request.ratio).success, { path: ["ratio"], message: "图片比例格式无效" });
export const videoGenerationSchema = z.strictObject({
  enhancement: z.strictObject({ source: z.strictObject({ path: relativePath, mimeType: z.string().regex(/^video\/[a-z0-9.+-]+$/i) }), sourceNodeId: z.string().min(1).max(512), sourceHandleId: z.string().min(1).max(512), sourceSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    sourceTaskId: z.uuid().optional(), publicSourceUrl: z.httpUrl().max(16384).optional(), uploadToTos: z.boolean().optional(), options: enhancementOptionsSchema }).optional(),
  sourceClip: videoReference.optional(),
  sourceRange: z.strictObject({ start: z.number().finite().nonnegative(), end: z.number().finite().positive() }).refine(range => range.end > range.start).optional(),
  ...sharedFields,
  referenceOrder: z.array(z.union([
    z.strictObject({ type: z.enum(["image", "video", "audio"]), index: z.number().int().min(0).max(63) }),
    z.strictObject({ type: z.enum(["firstFrame", "lastFrame", "text"]) }),
  ])).max(256).optional().describe("提示词引用标记与素材的对应关系，是否支持及具体转换方式由供应商适配器决定。referenceOrder[0] 对应 {{ref 1}}；image/video/audio 的 index:0 指对应媒体数组的第1项；firstFrame/lastFrame 指对应首尾帧；text 指 prompt 中已包含的同号参考 N 文本。"),
  videos: z.array(videoReference).max(64).optional(),
  audios: z.array(audioReference).max(64).optional(),
  firstFrame: imageReference.optional(),
  lastFrame: imageReference.optional(),
  prepareJpegReferences: z.boolean().optional(),
  resolution: z.string().trim().min(1).max(64).optional(),
  duration: z.number().finite().positive().max(3600).optional(),
  generateAudio: z.boolean().optional(),
  mode: z.union([
    z.enum(["singleImage", "startEndRequired", "endFrameOptional", "startFrameOptional", "text"]),
    z.array(referenceMode).min(1).max(3),
  ]).optional(),
});
export const audioGenerationSchema = z.strictObject({
  providerId: sharedFields.providerId,
  modelId: sharedFields.modelId,
  prompt: sharedFields.prompt,
  other: sharedFields.other,
  outputDirectory: sharedFields.outputDirectory,
  images: sharedFields.images,
  audios: z.array(audioReference).max(64).optional(),
  voice: z.string().trim().min(1).max(256).optional(),
  speed: z.number().finite().positive().optional(),
  volume: z.number().finite().optional(),
  pitch: z.number().finite().optional(),
  language: z.string().trim().min(1).max(64).optional(),
  format: z.string().trim().min(1).max(64).optional(),
  sampleRate: z.number().int().positive().optional(),
});
