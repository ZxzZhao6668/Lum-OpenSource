import { inject } from "vue";
import { emptyFilmMemory, formatFilmMemory, type FilmMemory, type FilmUse } from "./filmMemory";
import type { DirectionImage } from "./filmDirection";
import type { ArtStyleId } from "./artStyle";

export const filmMemoryKey = "lum:filmMemory";
export type FilmMemoryAccess = {
  read: () => FilmMemory;
  open: () => void;
  direct?: (target?: string, label?: string, image?: DirectionImage) => void;
  visual?: (target?: string, limit?: number, skipArt?: boolean, assetOnly?: "scene" | "character") => string;
  art?: (target?: string) => ArtStyleId | undefined;
};

export function filmPromptLimit(modelId?: string): number {
  return modelId === "midjourney-v8.2" ? 1024 : modelId === "gemini-nano-banana-2.1" ? 32000
    : modelId === "SK-sd2.5-u" || modelId?.startsWith("model-") ? 10000 : 100000;
}

export function useFilmMemory() {
  const access = inject<FilmMemoryAccess>(filmMemoryKey, { read: emptyFilmMemory, open: () => {} });
  function append(prompt: string, kind: FilmUse = "media", match = prompt, modelId?: string, target?: string, skipArt=false, choices?:Record<string,string>) {
    if (!prompt.trim()) return prompt;
    const original = access.read();
    const artId = access.art?.(target);
    // 指定画法时保留世界观和角色，跳过旧手册的全片摄影风格。
    const book = (skipArt || artId) && original.style ? { ...original, style: "" } : original;
    if (kind === "script" && prompt.trimStart().startsWith("{")) {
      // 给结构化创作请求附带参考字段，匹配时跳过候选资产清单。
      let object: Record<string, unknown> | undefined;
      try { object = JSON.parse(prompt); } catch { /* 普通文本也可以以花括号开头 */ }
      if (object) {
        const { suppliedAssets, catalog, assets, ...scene } = object;
        const context = [formatFilmMemory(book, match === prompt ? JSON.stringify(scene) : match, kind),
          access.visual?.(target, undefined, skipArt)].filter(Boolean).join("\n");
        return context ? JSON.stringify({ ...object, filmReference: context }) : prompt;
      }
    }
    // 保留原始提示词和引用编号。已知短提示词模型只使用剩余的字符空间。
    const maximum = filmPromptLimit(modelId);
    const reserve = !skipArt && artId ? 180 : 0;
    const context = formatFilmMemory(book, match, kind, maximum - prompt.length - 7 - reserve, choices);
    const room = maximum - prompt.length - context.length - 4;
    const visual = access.visual?.(target, Math.min(room, 1600), skipArt);
    return [prompt, context, visual].filter(Boolean).join("\n\n");
  }
  // 空场和原型设定图不能混入剧情、人物手册、全剧构图或偏好中的演员要求。
  function appendAsset(prompt: string, modelId?: string, target?: string, kind: "scene" | "character" = "scene") {
    if (!prompt.trim()) return prompt;
    const room = Math.min(1200, filmPromptLimit(modelId) - prompt.length - 2);
    const visual = access.visual?.(target, room, false, kind);
    return visual ? prompt + "\n\n" + visual : prompt;
  }
  return { ...access, append, appendAsset, art: access.art ?? (() => undefined), direct: access.direct ?? (() => access.open()) };
}
