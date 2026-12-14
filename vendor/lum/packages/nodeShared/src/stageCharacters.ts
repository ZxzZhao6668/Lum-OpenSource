import type { InjectionKey } from "vue";

export type StageCharacter = { id: string; name: string; path: string; mimeType: string };

// 画布宿主和远程节点可以独立打包，两侧必须使用同一个注入键。
export const stageCharactersKey: InjectionKey<() => Promise<StageCharacter[]>> = Symbol.for("lum:stageCharacters");
