import { lstat, realpath } from "@lum/file";
import { homedir } from "node:os";
import { extname, isAbsolute, join, relative, resolve } from "node:path";
import { z } from "zod";
import { decodeSubscriptionImage, imageBase64Limit, readSubscriptionImage, validateSubscriptionImage } from "./subscriptionImageData";
import { runCodexSubscription } from "./codexSubscription";

const inputSchema = z.object({
  prompt: z.string().trim().min(1).max(100_000),
  images: z.array(z.string().max(imageBase64Limit + 128)).max(5).default([]),
});

async function savedImage(item: Record<string, unknown>, threadId: string, cwd: string, signal: AbortSignal) {
  const path = item.savedPath;
  if (typeof path !== "string" || !isAbsolute(path) || typeof item.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(threadId))
    throw new Error("Codex 未提供当前任务可读取的图片");
  const extension = extname(path).toLowerCase();
  if (![".png", ".gif"].includes(extension)) throw new Error("Codex 保存的图片扩展名无法识别");
  const name = item.id.replace(/[^a-zA-Z0-9_-]/g, "_") + extension;
  const home = process.env.CODEX_HOME || join(homedir(), ".codex");
  const locations = [[home, join("generated_images", threadId, name)], [cwd, join("generated_images", name)]] as const;
  const location = locations.find(([base, subpath]) => relative(resolve(base, subpath), path) === "");
  if (!location) throw new Error("Codex 返回的图片路径与当前任务不匹配");
  const [base, subpath] = location;
  if (relative(resolve(await realpath(base), subpath), await realpath(path)) || !(await lstat(path)).isFile())
    throw new Error("Codex 图片不在任务结果目录中");
  return readSubscriptionImage(path, signal);
}

export async function subscriptionImage(args: Record<string, unknown>, signal: AbortSignal) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]);
  deadline.throwIfAborted();
  const parsed = inputSchema.safeParse(args);
  if (!parsed.success) throw new Error("请输入生图提示词，参考图最多 5 张");
  const { prompt, images } = parsed.data;
  if (images.reduce((size, uri) => size + uri.length, 0) > imageBase64Limit + 128 * images.length) throw new Error("参考图合计不能超过 100 MB");
  for (const uri of images) {
    deadline.throwIfAborted();
    const header = /^data:(image\/[a-z0-9.+-]+);base64,/i.exec(uri);
    if (!header || await validateSubscriptionImage(decodeSubscriptionImage(uri.slice(header[0].length))) !== header[1]!.toLowerCase())
      throw new Error("请提供声明类型与实际格式一致的参考图数据");
  }
  const content: { type: "image"; mimeType: string; data: string }[] = [];
  const seen = new Set<string>();
  const { text } = await runCodexSubscription({
    imageGeneration: true, signal: deadline,
    instructions: [
      "Use the official image_gen.imagegen tool exactly once to generate the user's requested image. The user's text is the visual brief.",
      images.length ? `Edit the supplied images using num_last_images_to_include=${images.length}.` : "Create a new image without references.",
      "Use no other tools. Never rerun the generation. Finish the turn after the tool result.",
    ].join(" "),
    input: [{ type: "text", text: prompt, text_elements: [] }, ...images.map(url => ({ type: "image", url }))],
    async onItem(item, { threadId, cwd }) {
      if (item.type !== "imageGeneration" || typeof item.id !== "string" || seen.has(item.id)) return;
      seen.add(item.id);
      if (item.status !== "completed" || item.failure) {
        const failure = item.failure as {type?: string} | undefined;
        throw new Error(failure?.type === "usageLimitExceeded" ? "ChatGPT 订阅当前生图额度已用完" : "Codex 生图工具未成功完成");
      }
      deadline.throwIfAborted();
      const bytes = typeof item.result === "string" && item.result ? decodeSubscriptionImage(item.result) : await savedImage(item, threadId, cwd, deadline);
      const mimeType = await validateSubscriptionImage(bytes);
      deadline.throwIfAborted();
      content.push({ type: "image", mimeType, data: bytes.toString("base64") });
    },
  });
  deadline.throwIfAborted();
  if (!content.length) {
    const detail = text.replace(/https?:\/\/\S+|[\w+/=-]{64,}/g, "…").trim().slice(0, 350);
    throw new Error(detail ? `Codex 未返回生成图片。客户端回复：${detail}` : "Codex 未返回生成图片，请检查该订阅的生图权限与额度");
  }
  return { content };
}
