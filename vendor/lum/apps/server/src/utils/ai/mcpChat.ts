import { createAssistantMessageEventStream, type Api, type AssistantMessage, type Context, type ImageContent, type Model, type SimpleStreamOptions, type TextContent, type ToolCall } from "@earendil-works/pi-ai";
import { z } from "zod";
import { callMcpModel, type McpModelBinding } from "@/utils/mcp/modelBindings";

export const mcpChatProvider = "lum-mcp-models";
export const mcpChatApi = "lum-mcp-chat";

type ContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } } | { type: "video_url"; video_url: { url: string } };
type ChatMessage = { role: string; content: string | ContentPart[] | null; tool_calls?: unknown[]; tool_call_id?: string; reasoning_content?: string };

function chatContent(parts: (TextContent | ImageContent)[]): ContentPart[] {
  return parts.map(part => part.type === "text" ? { type: "text", text: part.text }
    : { type: "image_url", image_url: { url: `data:${part.mimeType};base64,${part.data}` } });
}

function chatMessages(context: Context) {
  const messages: ChatMessage[] = [];
  const toolImages: ContentPart[] = [];
  if (context.systemPrompt) messages.push({ role: "system", content: context.systemPrompt });
  for (const message of context.messages) {
    if (message.role !== "toolResult" && toolImages.length) messages.push({ role: "user", content: toolImages.splice(0) });
    if (message.role === "user") {
      messages.push({ role: "user", content: typeof message.content === "string" ? message.content : chatContent(message.content) });
    } else if (message.role === "assistant") {
      const text = message.content.filter(part => part.type === "text").map(part => part.text).join("\n");
      const reasoning = message.content.flatMap(part => part.type === "thinking" && !part.redacted ? [part.thinking] : []).join("\n");
      const calls = message.content.filter(part => part.type === "toolCall").map(part => ({
        id: part.id, type: "function", function: { name: part.name, arguments: JSON.stringify(part.arguments) },
      }));
      messages.push({ role: "assistant", content: text || null, ...(reasoning ? { reasoning_content: reasoning } : {}), ...(calls.length ? { tool_calls: calls } : {}) });
    } else {
      const parts = chatContent(message.content);
      const text = parts.filter(part => part.type === "text").map(part => part.text).join("\n");
      messages.push({ role: "tool", tool_call_id: message.toolCallId, content: (message.isError ? "工具执行失败。\n" : "") + text });
      const images = parts.filter(part => part.type === "image_url");
      // OpenAI 要求并行工具的结果连续出现，图片观察放在这一批结果之后。
      if (images.length) toolImages.push({ type: "text", text: `工具 ${message.toolName} 的结果图片（${message.toolCallId}）` }, ...images);
    }
  }
  if (toolImages.length) messages.push({ role: "user", content: toolImages });
  return messages;
}

const responseMessage = z.object({
  role: z.literal("assistant").optional(),
  content: z.union([z.string(), z.array(z.object({ type: z.literal("text"), text: z.string() }))]).nullish(),
  refusal: z.string().nullish(),
  tool_calls: z.array(z.object({
    id: z.string().min(1), type: z.literal("function"),
    function: z.object({ name: z.string().min(1), arguments: z.string() }),
  })).optional(),
});
const completionSchema = z.object({
  choices: z.array(z.object({ message: responseMessage, finish_reason: z.enum(["stop", "length", "tool_calls", "content_filter"]).nullish() })).min(1),
  usage: z.object({ prompt_tokens: z.number().nonnegative(), completion_tokens: z.number().nonnegative(), total_tokens: z.number().nonnegative() }).nullish(),
});

function readCompletion(result: Awaited<ReturnType<typeof callMcpModel>>): z.infer<typeof completionSchema> {
  let value: unknown = result.structuredContent;
  if (value && typeof value === "object" && "result" in value && !("choices" in value)) value = value.result;
  if (value === undefined) {
    if (result.content.some(part => part.type !== "text")) throw new Error("MCP 对话工具返回了不支持的非文本内容");
    value = result.content.map(part => part.type === "text" ? part.text : "").join("\n");
  }
  if (typeof value === "string") {
    let decoded: unknown;
    try { decoded = JSON.parse(value); } catch { /* 普通文本回复。 */ }
    if (decoded && typeof decoded === "object" && "choices" in decoded) value = decoded;
    else return { choices: [{ message: { content: value } }] };
  }
  const parsed = completionSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  const plain = z.object({ text: z.string() }).safeParse(value);
  if (plain.success && value && typeof value === "object" && !("choices" in value) && !("tool_calls" in value))
    return { choices: [{ message: { content: plain.data.text } }] };
  throw new Error("MCP 对话工具须返回文本或 OpenAI choices[].message 格式的结果");
}

function mappedInput(binding: McpModelBinding, body: { messages: ChatMessage[]; tools: unknown[] }) {
  const images: string[] = [];
  const messages = body.messages.map(message => {
    if (!Array.isArray(message.content)) return message;
    const content = message.content.map(part => {
      if (part.type === "text") return part;
      if (part.type !== "image_url") throw new Error("此 MCP 对话映射仅支持文本和图片参考");
      if (!binding.inputs.images && !binding.inputs.messages) throw new Error("此 MCP 对话模型没有图片输入。请映射图片或消息参数后重试");
      if (!binding.inputs.images) return part;
      images.push(part.image_url.url);
      return { type: "text" as const, text: `[参考图片 ${images.length}]` };
    });
    return { ...message, content };
  });
  // 同时映射两项时 prompt 提供当前问题，messages 提供完整会话；仅映射 prompt 时保留所有角色与历史。
  let prompt: string | undefined;
  if (binding.inputs.prompt) {
    const current = messages.findLast(message => message.role === "user")?.content;
    prompt = binding.inputs.messages
      ? (Array.isArray(current) ? current.map(part => part.type === "text" ? part.text : "[参考图片见 messages]").join("\n") : current ?? "")
      : JSON.stringify(messages);
  }
  return { messages, prompt, images, tools: body.tools };
}

export function streamMcpChat(binding: McpModelBinding, model: Model<Api>, context: Context, options?: SimpleStreamOptions) {
  const stream = createAssistantMessageEventStream();
  const message: AssistantMessage = {
    role: "assistant", api: mcpChatApi, provider: mcpChatProvider, model: binding.id, content: [], stopReason: "pending", timestamp: Date.now(),
    usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
  void (async () => {
    try {
      options?.signal?.throwIfAborted();
      const tools = options?.toolChoice === "none" ? [] : context.tools ?? [];
      if (tools.length && !binding.inputs.tools) throw new Error("此 MCP 模型仅支持对话。当前操作需要 Agent 工具，请映射消息和工具参数或选择其他模型");
      const payload = { messages: chatMessages(context), tools: tools.map(tool => ({
        type: "function", function: { name: tool.name, description: tool.description, parameters: tool.parameters },
      })) };
      // 使用标准消息载体触发 Lum 的附件、历史引用和请求预算处理，再映射目标工具参数。
      const body = (await options?.onPayload?.(payload, model) ?? payload) as typeof payload;
      const result = await callMcpModel(binding, mappedInput(binding, body), options?.signal);
      options?.signal?.throwIfAborted();
      const completion = readCompletion(result);
      const { message: reply, finish_reason: finish } = completion.choices[0]!;
      if (finish === "content_filter") throw new Error("MCP 模型的内容过滤器终止了回复");
      const text = (typeof reply.content === "string" ? reply.content : reply.content?.map(part => part.text).join("\n")) || reply.refusal || "";
      const ids = new Set<string>();
      const calls: ToolCall[] = (reply.tool_calls ?? []).map(call => {
        if (!tools.some(tool => tool.name === call.function.name)) throw new Error(`MCP 模型请求了本轮未提供的工具：${call.function.name}`);
        if (ids.has(call.id)) throw new Error("MCP 模型返回了重复的工具调用 ID");
        ids.add(call.id);
        const args = z.record(z.string(), z.unknown()).safeParse(JSON.parse(call.function.arguments));
        if (!args.success) throw new Error("MCP 工具调用的 arguments 必须是 JSON 对象");
        return { type: "toolCall", id: call.id, name: call.function.name, arguments: args.data };
      });
      if (finish === "tool_calls" && !calls.length || finish === "length" && calls.length) throw new Error("MCP 模型未返回完整的工具调用");
      if (!text.trim() && !calls.length) throw new Error("MCP 对话工具返回了空回复");
      if (completion.usage) Object.assign(message.usage, { input: completion.usage.prompt_tokens, output: completion.usage.completion_tokens, totalTokens: completion.usage.total_tokens });
      stream.push({ type: "start", partial: message });
      if (text) {
        const part: TextContent = { type: "text", text: "" };
        message.content.push(part);
        stream.push({ type: "text_start", contentIndex: 0, partial: message });
        part.text = text;
        stream.push({ type: "text_delta", contentIndex: 0, partial: message, delta: text });
        stream.push({ type: "text_end", contentIndex: 0, partial: message, content: text });
      }
      for (const call of calls) {
        const index = message.content.push(call) - 1;
        stream.push({ type: "toolcall_start", contentIndex: index, partial: message });
        stream.push({ type: "toolcall_end", contentIndex: index, toolCall: call, partial: message });
      }
      message.stopReason = calls.length ? "toolUse" : finish === "length" ? "length" : "stop";
      stream.push({ type: "done", reason: message.stopReason, message });
    } catch (error) {
      message.errorMessage = error instanceof Error ? error.message : String(error);
      message.stopReason = options?.signal?.aborted ? "aborted" : "error";
      stream.push({ type: "error", reason: message.stopReason, error: message });
    } finally { stream.end(); }
  })();
  return stream;
}
