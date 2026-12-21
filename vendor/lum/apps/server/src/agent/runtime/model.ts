import { InMemoryCredentialStore } from "@earendil-works/pi-ai";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import type { ThinkingLevel } from "@/lib/modelReasoning";
import { getConfiguredModel } from "@/utils/ai";
import { streamMcpChat } from "@/utils/ai/mcpChat";
import { codexTextProvider, listCodexTextModels, streamCodexChat } from "@/utils/ai/codexChat";
import { t } from "@/lib/i18n";

export function getAgentModelConfiguration(providerId: string, modelId: string, thinkingLevel?: ThinkingLevel) {
  const configured = getConfiguredModel(providerId, modelId);
  // ACT: 旧版用 off 保存默认档位；模型未声明关闭能力时按默认处理，显式支持 off 的模型仍可关闭。
  if (thinkingLevel === "off" && !configured.model.reasoningLevels.includes("off")) thinkingLevel = undefined;
  if (thinkingLevel !== undefined && !configured.model.reasoningLevels.includes(thinkingLevel)) {
    throw Object.assign(new Error(t`模型 ${configured.model.label} 不支持推理等级 ${thinkingLevel}`), { status: 400, code: "UNSUPPORTED_REASONING_EFFORT" });
  }
  return { ...configured, thinkingLevel, effectiveThinkingLevel: thinkingLevel ?? "off" };
}

// 仅供已验证本机来源的临时 Agent 使用。画布对话仍由独立的会话管理器处理。
export async function createCodexAgentModel(modelId: string, thinkingLevel?: ThinkingLevel) {
  const selected = (await listCodexTextModels()).find(model => model.modelId === modelId);
  if (!selected) throw new Error("当前 Codex 模型不可用，请在场景 Agent 中重新选择本机模型");
  if (thinkingLevel !== undefined && !selected.reasoningLevels.some(level => level === thinkingLevel))
    throw new Error("当前 Codex 模型不支持所选思考强度，请切换为默认或其他档位");
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false });
  runtime.registerProvider(codexTextProvider, {
    api: codexTextProvider, baseUrl: "local://codex",
    streamSimple: streamCodexChat.bind(undefined, thinkingLevel),
    models: [{
      id: selected.modelId, name: selected.label, input: ["text", "image"], reasoning: false,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: "contextWindow" in selected ? selected.contextWindow ?? 128000 : 128000, maxTokens: 32768,
    }],
  });
  // 仅用于 SDK 的内存校验，实际登录由本机 Codex 处理。推理档位由上面的适配器透传。
  await runtime.setRuntimeApiKey(codexTextProvider, "local-codex");
  return { runtime, effectiveThinkingLevel: "off" as const };
}

export async function createAgentModel(providerId: string, modelId: string, thinkingLevel?: ThinkingLevel) {
  const configured = getAgentModelConfiguration(providerId, modelId, thinkingLevel);
  const { provider, model, baseUrl } = configured;
  const binding = configured.binding;
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsPath: null, refreshOnCreate: false });
  runtime.registerProvider(providerId, {
    api: provider.protocol,
    baseUrl,
    ...(binding ? { streamSimple: streamMcpChat.bind(undefined, binding) } : {}),
    models: [{
      // ACT: 默认不传推理参数，避免 SDK 把内部 off 升到模型支持的首档。
      id: model.id, name: model.label, reasoning: configured.thinkingLevel === undefined ? false : model.reasoning, thinkingLevelMap: model.thinkingLevelMap,
      compat: configured.thinkingLevel === undefined ? { ...model.compat, supportsMidConvoEffort: false } : model.compat,
      // ACT: 保留图片输入，由实际供应方判断该模型是否支持。
      input: binding && !binding.inputs.images && !binding.inputs.messages ? ["text"] : ["text", "image"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: model.contextWindow, maxTokens: model.maxOutputTokens,
    }],
  });
  // SDK 先检查凭据，再分发到自定义 streamSimple。此内存标记不参与上游请求。
  await runtime.setRuntimeApiKey(providerId, binding ? "mcp" : provider.apiKey);
  return { ...configured, runtime };
}
