import { randomUUID } from "node:crypto";
import { z } from "zod";
import { runCodexSubscription } from "./codexSubscription";

const functionCall = z.object({ id: z.string().min(1), type: z.literal("function"),
  function: z.object({ name: z.string().min(1), arguments: z.string() }) });
const contentPart = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text"), text: z.string() }),
  z.object({ type: z.literal("image_url"), image_url: z.object({ url: z.string().regex(/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/]+=*$/i, "订阅对话需要 PNG、JPEG、WebP 或 GIF 内联参考图") }) }),
]);
const inputSchema = z.object({
  messages: z.array(z.object({
    role: z.enum(["system", "developer", "assistant", "user", "tool"]),
    content: z.union([z.string(), z.array(contentPart)]).nullable(),
    tool_call_id: z.string().optional(), tool_calls: z.array(functionCall).optional(), reasoning_content: z.string().optional(),
  })).min(1),
  tools: z.array(z.object({ type: z.literal("function"), function: z.object({
    name: z.string().min(1), description: z.string(), parameters: z.record(z.string(), z.unknown()),
  }) })).default([]),
});

const decision = z.object({
  text: z.string(),
  calls: z.array(z.object({ name: z.string(), arguments: z.string() })),
});

export async function codexSubscriptionChat(model: string, args: Record<string, unknown>, signal: AbortSignal) {
  signal.throwIfAborted();
  const { messages, tools } = inputSchema.parse(args);
  const images: { type: "image"; url: string }[] = [];
  const history = messages.map(message => {
    if (!Array.isArray(message.content)) return message;
    const content = message.content.map(part => {
      if (part.type === "text") return part;
      images.push({ type: "image", url: part.image_url.url });
      return { type: "text", text: `[参考图片 ${images.length}]` };
    });
    return { ...message, content };
  });
  const outputSchema = tools.length ? z.toJSONSchema(decision, { target: "draft-7" }) : undefined;
  const instructions = [
    "你是 Lum 的对话模型。输入 JSON 的 messages 按角色和时间描述对话，图片按编号附在后面。按当前请求回答。不要自行访问本机、联网或调用 Codex 工具。",
    tools.length ? "可用的 Lum 函数在 tools 中。需要调用时用 calls 返回函数名和符合该函数 parameters 的 JSON 对象字符串。Lum 负责执行并提供工具结果。直接回复时只填写 text，calls 为空数组。" : "本轮仅可回复文字。",
  ].join("\n");
  const { text, usage } = await runCodexSubscription({ model, signal, instructions, outputSchema,
    input: [{ type: "text", text: JSON.stringify({ messages: history, ...(tools.length ? { tools } : {}) }) }, ...images] });
  if (!text.trim()) throw new Error("Codex 订阅未返回对话内容");
  const reply = tools.length ? decision.parse(JSON.parse(text)) : { text, calls: [] };
  const calls = reply.calls.map(call => {
    if (!tools.some(tool => tool.function.name === call.name)) throw new Error("订阅模型选择了本轮未提供的工具");
    if (!z.record(z.string(), z.unknown()).safeParse(JSON.parse(call.arguments)).success) throw new Error("订阅模型返回的工具参数必须是 JSON 对象");
    return { id: `call_${randomUUID()}`, type: "function", function: call };
  });
  if (!reply.text.trim() && !calls.length) throw new Error("Codex 订阅返回了空回复");
  const structuredContent = { ...(usage ? { usage } : {}), choices: [{ message: { role: "assistant", content: reply.text || null,
    ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: calls.length ? "tool_calls" : "stop" }] };
  return { content: [{ type: "text" as const, text: JSON.stringify(structuredContent) }], structuredContent };
}
