export type ModelKind = "chat" | "image";
export type ModelFamily = "gemini" | "openai" | "doubao" | "custom";
export type ModelInput = "prompt" | "messages" | "model" | "images" | "tools" | "size" | "aspectRatio";
type PropertySchema = { type?: string | string[]; enum?: unknown[]; items?: PropertySchema; anyOf?: PropertySchema[]; oneOf?: PropertySchema[] };
export type ModelTool = { name: string; title?: string; description?: string; inputSchema: { properties?: Record<string, PropertySchema>; required?: string[] } };
export type ModelBinding = { id?: string; serverId: string; kind: ModelKind; family: ModelFamily; label: string; model: string; tool: string; inputs: Partial<Record<ModelInput, string>> };

export const familyLabels = { gemini: "Google Gemini", openai: "OpenAI GPT", doubao: "豆包（火山方舟）", custom: "自定义" };
export const inputLabels = {
  prompt: "提示词", messages: "对话消息（role / content 数组）", model: "远端模型 ID",
  images: "参考图（data URL 数组）", tools: "Agent 工具（OpenAI tools 数组）", size: "图片尺寸", aspectRatio: "宽高比",
};
const aliases: Record<ModelInput, string[]> = {
  prompt: ["prompt", "text", "query", "instruction", "input", "userprompt", "message"],
  messages: ["messages", "chatmessages", "history", "conversation"],
  model: ["model", "modelid", "modelname", "endpointid"],
  images: ["images", "imageurls", "referenceimages", "inputimages", "imagedataurls"],
  tools: ["tools", "tooldefinitions"], size: ["size", "imagesize", "resolution"],
  aspectRatio: ["aspectratio", "ratio"],
};

export function suggestFamily(name: string): ModelFamily {
  if (/gemini|imagen|google/i.test(name)) return "gemini";
  if (/openai|gpt|dall.?e/i.test(name)) return "openai";
  if (/doubao|seedream|火山|豆包/i.test(name)) return "doubao";
  return "custom";
}

function accepts(schema: PropertySchema | undefined, type: string): boolean {
  if (!schema) return true;
  const variants = schema.anyOf ?? schema.oneOf;
  if (Array.isArray(variants) && !variants.some(option => accepts(option, type))) return false;
  return !schema.type || [schema.type].flat().includes(type);
}

export function inputOptions(tool: ModelTool, kind: ModelKind) {
  const fields: ModelInput[] = kind === "chat" ? ["messages", "prompt", "model", "images", "tools"] : ["prompt", "model", "images", "size", "aspectRatio"];
  return fields.map(key => {
    const isArray = ["messages", "images", "tools"].includes(key);
    const options = Object.entries(tool.inputSchema.properties ?? {}).filter(([name, schema]) =>
      !/password|secret|apikey|authorization|credential|accesstoken|^token$/i.test(name.replace(/[_-]/g, ""))
      && accepts(schema, isArray ? "array" : "string") && (!isArray || accepts(schema?.items, key === "images" ? "string" : "object"))
    ).map(([name]) => name);
    return { key, options };
  }).filter(field => field.options.length);
}

export function suggestInputs(tool: ModelTool, kind: ModelKind): ModelBinding["inputs"] {
  const result: ModelBinding["inputs"] = {};
  for (const { key, options } of inputOptions(tool, kind)) {
    const match = aliases[key].map(alias => options.find(name => name.replace(/[_-]/g, "").toLowerCase() === alias)).find(Boolean);
    if (match) result[key] = match;
  }
  return result;
}
