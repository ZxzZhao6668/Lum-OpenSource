import { randomUUID } from "node:crypto";
import { z } from "zod";
import conf from "@/utils/conf";
import { callSubscriptionTool, isSubscriptionBinding, subscriptionModels } from "./subscriptions";
import { enabledMcpServer, getMcpModelTools, runMcpModelTool } from "./servers";

const name = z.string().trim().min(1).max(160).refine(key => !["__proto__", "prototype", "constructor"].includes(key) && !/[\x00-\x1f]/.test(key), "无效的工具参数名");
const inputs = z.strictObject({
  prompt: name.optional(), messages: name.optional(), model: name.optional(), images: name.optional(),
  tools: name.optional(), size: name.optional(), aspectRatio: name.optional(),
});
export const modelBindingInput = z.strictObject({
  id: z.uuid().optional(), serverId: z.uuid(), kind: z.enum(["chat", "image"]),
  family: z.enum(["gemini", "openai", "doubao", "custom"]), label: z.string().trim().min(1).max(120),
  model: z.string().trim().max(250).default(""), tool: name, inputs,
});
export type McpModelBinding = Omit<z.infer<typeof modelBindingInput>, "id"> & {
  id: string; imageSizes?: string[]; imageRatios?: string[]; requiredInputs?: string[];
};
type InputName = keyof McpModelBinding["inputs"];
export type McpModelValues = Partial<Record<InputName, unknown>>;

export function listMcpModelBindings(kind?: McpModelBinding["kind"]) {
  const enabled = new Set(conf.get("mcpServers", []).filter(server => server.enabled).map(server => server.id));
  const bindings = conf.get("mcpModelBindings", []).filter(binding => enabled.has(binding.serverId));
  return [...bindings, ...subscriptionModels()].filter(binding => !kind || binding.kind === kind);
}

export function getMcpModelBinding(id: string, kind?: McpModelBinding["kind"]) {
  return listMcpModelBindings(kind).find(binding => binding.id === id);
}

// Model pickers only see active bindings. Settings can also edit bindings for a temporarily disabled connection.
export function savedMcpModelBindings(serverId?: string) {
  return conf.get("mcpModelBindings", []).filter(binding => !serverId || binding.serverId === serverId);
}

function invalid(message: string): never { throw Object.assign(new Error(message), {status: 400}); }
export async function saveMcpModelBinding(input: z.input<typeof modelBindingInput>) {
  const value = modelBindingInput.parse(input);
  const server = enabledMcpServer(value.serverId);
  const tools = await getMcpModelTools(value.serverId);
  const tool = tools.find(tool => tool.name === value.tool);
  if (!tool) invalid("MCP 服务没有列出这个工具，请刷新工具列表。");
  const fields = value.inputs;
  if (value.kind === "image" ? !fields.prompt : !fields.prompt && !fields.messages)
    invalid(value.kind === "image" ? "生图工具需要映射提示词参数。" : "对话工具需要映射消息或提示词参数。");
  if (fields.tools && !fields.messages) invalid("使用 Agent 工具调用时需要映射结构化消息参数。");
  if (fields.model && !value.model) invalid("请填写需要传给 MCP 工具的远端模型 ID。");
  const entries = Object.entries(fields) as [InputName, string][];
  const names = new Set(entries.map(([,field]) => field));
  if (names.size !== entries.length) invalid("每个 MCP 工具参数只能映射一次。");
  const props = tool.inputSchema.properties ?? {};
  for (const [key, field] of entries) {
    if (value.kind === "image" && ["messages","tools"].includes(key) || value.kind === "chat" && ["size","aspectRatio"].includes(key)) invalid("模型类型与参数不匹配。");
    if (!Object.hasOwn(props, field)) invalid(`工具未声明参数「${field}」。`);
    const schema = props[field] as {type?: string | string[]} | undefined;
    const types = Array.isArray(schema?.type) ? schema.type : schema?.type ? [schema.type] : [];
    const expected = ["messages","tools","images"].includes(key) ? "array" : "string";
    if (types.length && !types.includes(expected)) invalid(`「${field}」的类型应为 ${expected}。`);
  }
  for (const required of tool.inputSchema.required ?? []) {
    if (!names.has(required)) invalid(`必填参数「${required}」尚未映射，当前工具无法作为该类型的模型使用。`);
  }
  if (JSON.stringify(enabledMcpServer(value.serverId)) !== JSON.stringify(server)) throw Object.assign(new Error("MCP 配置已改变，请重新选择工具。"), {status: 409});
  const bindings = conf.get("mcpModelBindings", []);
  const prior = value.id ? bindings.find(item => item.id === value.id) : undefined;
  if (value.id && !prior) throw Object.assign(new Error("模型映射已删除，请刷新列表。"), {status: 404});
  if (prior && (prior.serverId !== value.serverId || prior.kind !== value.kind)) invalid("编辑现有模型时不能切换服务或用途，请另建一条映射。");
  if (!prior && bindings.length >= 256) invalid("最多保存 256 个 MCP 模型。");
  function choices(field?: string) {
    if (!field) return undefined;
    const property = props[field] as {enum?: unknown} | undefined;
    const options = property?.enum;
    return Array.isArray(options) && options.length && options.every(option => typeof option === "string") ? options as string[] : undefined;
  }
  const saved = { ...value, id: prior?.id ?? randomUUID(), imageSizes: choices(fields.size), imageRatios: choices(fields.aspectRatio),
    requiredInputs: entries.filter(([,field]) => tool.inputSchema.required?.includes(field)).map(([key]) => key) };
  conf.set("mcpModelBindings", prior ? bindings.map(item => item.id === prior.id ? saved : item) : [...bindings, saved]);
  return saved;
}

export function removeMcpModelBinding(id: string) {
  conf.set("mcpModelBindings", conf.get("mcpModelBindings", []).filter(item => item.id !== id));
}

export async function callMcpModel(binding: McpModelBinding, values: McpModelValues, signal?: AbortSignal) {
  const current = getMcpModelBinding(binding.id, binding.kind);
  if (!current || JSON.stringify(current) !== JSON.stringify(binding)) throw Object.assign(new Error("MCP 模型已停用或配置已改变，请重新选择。"), {status: 409});
  const args: Record<string, unknown> = Object.create(null);
  for (const [key, field] of Object.entries(binding.inputs) as [InputName, string][]) {
    const value = key === "model" ? binding.model : values[key];
    if (value !== undefined) args[field] = value;
  }
  if (isSubscriptionBinding(binding)) return callSubscriptionTool(binding, args, signal);
  return runMcpModelTool(binding.serverId, binding.tool, args, signal);
}
