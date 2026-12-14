import type { AssistantMessage, Context } from "@earendil-works/pi-ai";
import { z } from "zod";
import { thinkingLevels, type ThinkingLevel } from "@/lib/modelReasoning";
import { listCodexModels, runCodexText } from "@/utils/agent/codexText";
import type { readAiReferences } from "@/utils/ai";
import { prepareRequestImages } from "@/utils/ai/imageInput";
import conf from "@/utils/conf";

export const codexTextProvider = "lum-codex";
type References = Awaited<ReturnType<typeof readAiReferences>>;
type CodexInput = { modelId: string; thinkingLevel?: ThinkingLevel; context: Context };

export async function listCodexTextModels() {
  // 未安装或离线时仍可使用其他供应商，选择 Codex 时由实际调用报告原因。
  const models = await listCodexModels().catch(() => [
    { modelId: "codex", label: "Codex（本机默认）", reasoningLevels: [], codexEfforts: [] },
  ]);
  return models.map(model => ({
    providerId: codexTextProvider, providerLabel: "Codex", protocol: codexTextProvider, supportsTools: true, ...model,
  }));
}

async function thinkingLevelFor(input: CodexInput) {
  if (input.thinkingLevel !== undefined) return input.thinkingLevel;
  const saved = z.object({
    providerId: z.literal(codexTextProvider), modelId: z.literal(input.modelId), thinkingLevel: z.enum(thinkingLevels),
  }).safeParse(conf.get("settings.modelDefaults.language"));
  if (!saved.success) return;
  const model = (await listCodexModels()).find(item => item.modelId === input.modelId);
  if (model?.reasoningLevels.includes(saved.data.thinkingLevel)) return saved.data.thinkingLevel;
}

type Part = { type: "input_text"; text: string } | { type: "input_image"; image_url: string };

async function codexPrompt(context: Context, references: References, signal: AbortSignal) {
  const text = (value: string): Part => ({ type: "input_text", text: value });
  const image = (value: string): Part => {
    if (!/^data:image\/[\w.+-]+;base64,.+$/is.test(value)) throw new Error("Codex 参考图片格式无效");
    return { type: "input_image", image_url: value };
  };
  const messages = context.messages.map(message => {
    const content: Part[] = [];
    if (typeof message.content === "string") content.push(text(message.content));
    else for (const part of message.content) {
      if (part.type === "text") content.push(text(part.text));
      if (part.type === "image") content.push(image(`data:${part.mimeType};base64,${part.data}`));
      if (part.type === "toolCall") content.push(text(JSON.stringify({ toolCallId: part.id, toolName: part.name, arguments: part.arguments })));
    }
    return {
      role: message.role, content,
      ...(message.role === "toolResult" ? { toolCallId: message.toolCallId, toolName: message.toolName, isError: message.isError } : {}),
    };
  });
  const first = messages.find(message => message.role === "user");
  if (!first) throw new Error("请先添加用户消息");
  for (const [index, reference] of references.entries()) {
    const label = `{{ref ${index + 1}}}`;
    if (reference.dataType === "STRING") first.content.push(text(`${label}\n${reference.value}`));
    else first.content.push(text(label), image(reference.value));
  }
  await prepareRequestImages({ messages }, { maxRequestImageBytes: 20 * 1024 * 1024, maxRequestBytes: 32 * 1024 * 1024 }, signal);
  const images: string[] = [];
  const transcript = messages.map(({ content, ...info }) => ({
    ...info, content: content.map(part => part.type === "input_text" ? part.text : `[图片 ${images.push(part.image_url)}]`).join("\n"),
  }));
  // 每轮单独启动，无权访问画布 Agent 对话。保留本次调用方传入的历史和已执行工具结果。
  const prompt = transcript.length === 1 ? transcript[0]!.content
    : `以下按顺序记录了本次对话，请接着最后一条消息处理。toolResult 是已执行的工具结果。\n${JSON.stringify(transcript)}`;
  return { prompt, images };
}

export async function generateCodexMessage(input: CodexInput, references: References, signal: AbortSignal, onText: (delta: string) => void) {
  const { context, modelId } = input;
  const message: AssistantMessage = {
    role: "assistant", api: codexTextProvider, provider: codexTextProvider, model: modelId,
    timestamp: Date.now(), content: [], stopReason: "stop",
    usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
  const tools = context.tools?.map(tool => ({ name: tool.name, description: tool.description, inputSchema: { ...tool.parameters } }));
  await runCodexText({
    ...(await codexPrompt(context, references, signal)), modelId, thinkingLevel: await thinkingLevelFor(input),
    systemPrompt: context.systemPrompt, tools, signal,
    onText(delta) {
      signal.throwIfAborted();
      const last = message.content.at(-1);
      if (last?.type === "text") last.text += delta;
      else message.content.push({ type: "text", text: delta });
      onText(delta);
    },
    onToolCall(call) {
      if (!tools?.some(tool => tool.name === call.name)) throw new Error("Codex 请求了本轮未提供的工具");
      if (!call.id || !call.arguments || typeof call.arguments !== "object" || Array.isArray(call.arguments)) throw new Error("Codex 返回的工具参数格式无效");
      message.content.push({ type: "toolCall", id: call.id, name: call.name, arguments: call.arguments });
      message.stopReason = "toolUse";
    },
  });
  signal.throwIfAborted();
  if (!message.content.some(part => part.type === "toolCall" || part.type === "text" && part.text.trim())) throw new Error("Codex 未返回文本内容");
  return message;
}
