import { lstat, readdir, realpath } from "@lum/file";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { z } from "zod";
import { canAttemptGeminiImage, withGeminiSubscriptionSession } from "./geminiSubscription";
import { decodeSubscriptionImage, readSubscriptionImage, validateSubscriptionImage } from "./subscriptionImageData";

const imageBlock = z.object({ type: z.literal("image"), data: z.string(), mimeType: z.string().regex(/^image\//i) });
const inputs = z.strictObject({ prompt: z.string().trim().min(1).max(100_000) });
const updateSchema = z.object({
  sessionId: z.string(),
  update: z.object({ sessionUpdate: z.string(), content: z.unknown().optional() }),
});
const sessionMeta = z.object({ _meta: z.object({
  "antigravity.google/conversation_id": z.uuid().optional(),
  "antigravity.google/artifacts_dir": z.string().optional(),
}).optional() });

async function sessionArtifacts(directory: string) {
  try {
    const entries = await readdir(directory, { withFileTypes: true });
    return entries.filter(entry => entry.isFile() && /\.(png|jpe?g|webp|gif|avif)$/i.test(entry.name)).map(entry => entry.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export async function geminiSubscriptionImage(args: Record<string, unknown>, signal: AbortSignal) {
  const request = inputs.safeParse(args);
  if (!request.success) throw new Error("Gemini 订阅生图需要提供文字提示词");
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(20 * 60_000)]);
  return withGeminiSubscriptionSession(deadline, async (client, _cwd, sessionId, session, init) => {
    if (!canAttemptGeminiImage(init)) throw new Error("此 Antigravity 客户端版本尚未确认支持原生生图工具");
    // 官方 CLI 将本次会话的产物放在该 UUID 的 brain 子目录。模型文本里出现的文件路径不参与读取。
    const base = await realpath(homedir());
    const meta = sessionMeta.safeParse(session).data?._meta;
    const conversationId = meta?.["antigravity.google/conversation_id"] ?? z.uuid().safeParse(sessionId).data;
    const directory = conversationId ? join(base, ".gemini", "antigravity-cli", "brain", conversationId) : undefined;
    const reported = meta?.["antigravity.google/artifacts_dir"];
    if (directory && reported && relative(directory, reported)) throw new Error("Antigravity 声明的产物目录与本轮会话不一致");
    const existing = new Set(directory ? await sessionArtifacts(directory) : []);
    let image: z.infer<typeof imageBlock> | undefined;
    const result = await client.call("session/prompt", {
      sessionId, prompt: [{ type: "text", text: [
        "Use Antigravity's built-in image-generator / generate_image to generate one final image from the following visual brief.",
        "Return the image or save the resulting image in this conversation's artifacts. Use no shell, external MCP tools, or other image services. Do not repeat the generation.",
        request.data.prompt,
      ].join("\n\n") }],
    }, frame => {
      if (frame.method !== "session/update" || image) return;
      const parsed = updateSchema.safeParse(frame.params);
      if (!parsed.success || parsed.data.sessionId !== sessionId) return;
      const { sessionUpdate, content } = parsed.data.update;
      const blocks = sessionUpdate === "agent_message_chunk" ? [content]
        : (sessionUpdate === "tool_call" || sessionUpdate === "tool_call_update") && Array.isArray(content)
          ? content.flatMap(part => part?.type === "content" ? [part.content] : []) : [];
      for (const part of blocks) {
        const block = imageBlock.safeParse(part);
        if (block.success) { image = block.data; break; }
      }
    });
    deadline.throwIfAborted();
    if (result.stopReason !== "end_turn") throw new Error("Antigravity 生图会话未完成，请核对原任务");
    let bytes: Buffer;
    if (image) {
      bytes = decodeSubscriptionImage(image.data);
    } else {
      const added = directory ? (await sessionArtifacts(directory)).filter(name => !existing.has(name)) : [];
      if (!directory || added.length !== 1) throw new Error("Antigravity 未返回明确的图片结果，请在客户端查看本次生图任务");
      const path = join(directory, added[0]!);
      if (relative(path, await realpath(path)) || !(await lstat(path)).isFile()) throw new Error("Antigravity 图片不在本次会话的结果目录");
      bytes = await readSubscriptionImage(path, deadline);
    }
    const mimeType = await validateSubscriptionImage(bytes);
    if (image && image.mimeType.toLowerCase() !== mimeType) throw new Error("Antigravity 图片内容与声明格式不一致");
    deadline.throwIfAborted();
    return { content: [{ type: "image" as const, data: bytes.toString("base64"), mimeType }] };
  }, true);
}
