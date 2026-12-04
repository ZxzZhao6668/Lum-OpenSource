import { callLocalModelTool } from "@lum/mcp/localModel";
import conf from "@/utils/conf";
import type { McpModelBinding } from "./modelBindings";
import { checkCodexSubscription, findCodexExecutable } from "./codexSubscription";
import { codexSubscriptionChat } from "./codexSubscriptionChat";
import { subscriptionImage } from "./subscriptionImage";
import { checkGeminiSubscription, geminiSubscriptionChat } from "./geminiSubscription";
import { geminiSubscriptionImage } from "./geminiSubscriptionImage";
import { getRuntimePlatform } from "@/lib/platform";

const serverId = "lum-local-subscriptions";
const codexModels: McpModelBinding[] = [
  { id: "codex-subscription-chat", label: "ChatGPT 订阅 · Codex 对话", kind: "chat", serverId, family: "openai",
    model: "", tool: "chatgpt_subscription_chat", inputs: { messages: "messages", tools: "tools" } },
  { id: "codex-subscription-image", label: "ChatGPT 订阅 · 尝试生图", kind: "image", serverId, family: "openai",
    model: "", tool: "chatgpt_subscription_image", inputs: { prompt: "prompt", images: "images" } },
];
const geminiChat: McpModelBinding = { id: "gemini-subscription-chat", label: "Gemini 订阅 · 文本对话", kind: "chat", serverId,
  family: "gemini", model: "", tool: "gemini_subscription_chat", inputs: { prompt: "prompt" } };
const geminiImage: McpModelBinding = { id: "gemini-subscription-image", label: "Gemini 订阅 · 尝试生图", kind: "image", serverId,
  family: "gemini", model: "", tool: "gemini_subscription_image", inputs: { prompt: "prompt" } };
type ClientId = "chatgpt" | "gemini";
const configKeys = { chatgpt: "codexSubscriptionEnabled", gemini: "geminiSubscriptionEnabled" } as const;
const available: Record<ClientId, boolean | undefined> = { chatgpt: undefined, gemini: undefined };
const imageAvailable = { chatgpt: false, gemini: false };
const checkedAt = { chatgpt: 0, gemini: 0 };
const pending = new Map<ClientId, Promise<void>>();
const revisions = { chatgpt: 0, gemini: 0 };
function enabled(id: ClientId) {
  return !getRuntimePlatform().mobile && conf.get(configKeys[id], false);
}
export function subscriptionModels() {
  return [...(enabled("chatgpt") && available.chatgpt !== false ? codexModels.filter(model => model.kind === "chat" || imageAvailable.chatgpt) : []),
    ...(enabled("gemini") && available.gemini !== false ? [geminiChat, ...(imageAvailable.gemini ? [geminiImage] : [])] : [])];
}
async function codexStatus(signal: AbortSignal) {
  let installed = false;
  try {
    await findCodexExecutable(signal);
    installed = true;
    const capabilities = await checkCodexSubscription(signal);
    return { installed, authenticated: true, chat: true, image: capabilities.imageGeneration, detail: "已确认 ChatGPT 登录。生图需要此账号和模型在 Codex 中取得生图权限。" };
  } catch (error) {
    const detail = signal.aborted ? "Codex 连接超时，请重新检测。" : error instanceof Error ? error.message : "无法连接本机 Codex。";
    return { installed, authenticated: detail.includes("codex login") && installed ? false : null, chat: false, image: false, detail };
  }
}
async function inspect(id: ClientId) {
  const snapshot = revisions[id];
  const signal = AbortSignal.timeout(25_000);
  try {
    const state = id === "chatgpt" ? await codexStatus(signal) : await checkGeminiSubscription(signal);
    const image = "image" in state && state.image === true;
    if (snapshot === revisions[id]) {
      available[id] = state.chat;
      imageAvailable[id] = image;
      checkedAt[id] = Date.now();
    }
    return { ...state, image };
  } catch (error) {
    if (snapshot === revisions[id]) {
      available[id] = false;
      imageAvailable[id] = false;
      checkedAt[id] = Date.now();
    }
    return { installed: null, authenticated: null, chat: false, image: false,
      detail: signal.aborted ? "客户端检测超时，请重新检测。" : error instanceof Error ? error.message : "检测失败，请重试。" };
  }
}
export async function refreshEnabledSubscriptions() {
  await Promise.all((["chatgpt", "gemini"] as const).map(async id => {
    if (!enabled(id) || Date.now() - checkedAt[id] < 60_000) return;
    let probe = pending.get(id);
    if (!probe) {
      probe = inspect(id).then(() => {}).finally(() => pending.delete(id));
      pending.set(id, probe);
    }
    await probe;
  }));
}
export async function subscriptionStatus() {
  const [codex, gemini] = await Promise.all([inspect("chatgpt"), inspect("gemini")]);
  return { clients: [
    { id: "chatgpt", label: "ChatGPT · Codex", ...codex, enabled: enabled("chatgpt") },
    { id: "gemini", label: "Gemini · Antigravity", ...gemini, enabled: enabled("gemini") },
    { id: "doubao", label: "豆包", installed: null, authenticated: null, chat: false, image: false, enabled: false,
      detail: "Lum 尚未取得豆包开放平台的应用授权。仅登录桌面豆包，当前无法在画布调用会员对话或生图。" },
  ] };
}
export async function enableSubscription(id: ClientId, value: boolean) {
  if (getRuntimePlatform().mobile) throw Object.assign(new Error("请在运行 Lum 的电脑上连接订阅。"), { status: 409 });
  const snapshot = ++revisions[id];
  if (value) {
    const state = await inspect(id);
    if (!state.authenticated || !state.chat) throw Object.assign(new Error(state.detail), { status: 409 });
  }
  if (revisions[id] !== snapshot) throw Object.assign(new Error("订阅设置已改变，请刷新。"), { status: 409 });
  conf.set(configKeys[id], value);
}
export function isSubscriptionBinding(binding: McpModelBinding) {
  return binding.serverId === serverId;
}
export async function callSubscriptionTool(binding: McpModelBinding, args: Record<string, unknown>, signal?: AbortSignal) {
  if (!subscriptionModels().some(model => model.id === binding.id)) throw new Error("请先在 设置 → MCP 中启用客户端订阅。");
  const execute = binding.id === geminiImage.id ? geminiSubscriptionImage : binding.id === geminiChat.id ? geminiSubscriptionChat : binding.kind === "image" ? subscriptionImage
    : (input: Record<string, unknown>, abort: AbortSignal) => codexSubscriptionChat("", input, abort);
  return callLocalModelTool(binding.tool, args, execute, signal);
}
