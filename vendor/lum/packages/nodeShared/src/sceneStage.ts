import type { DirectorAsset, SceneDirecting } from "./sceneDirector";

export type SceneMedia = { path: string; mimeType: string };
export function isSceneImage(media?: SceneMedia | null): media is SceneMedia {
  return !!media && typeof media.path === "string" && media.path.startsWith("assets/") && !/[:\\?#\u0000-\u001f]/.test(media.path)
    && media.path.split("/").every(part => part && part !== ".." && part !== ".")
    && /^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(media.mimeType);
}

export type SceneShot = {
  id: string; number: number; description: string; duration: number;
  camera: string; lens: string; lighting: string; shotSize: string;
};
export type SceneView = {
  id: string; name: string; version: string; overviewId: string; image: SceneMedia; instruction: string;
  directing?: SceneDirecting;
  capture?: { point: [number, number]; target: [number, number]; lens: number; box: [number, number, number, number] };
};

// 宿主维护私有的片场工程。脚本与节点只读已采用的画面及分配，不依赖故事板内部格式。
export type SceneStage = {
  name: string;
  description: string;
  mode: "normal" | "precise";
  ratio?: string;
  shots: SceneShot[];
  cast?: DirectorAsset[];
  project?: unknown;
  overview?: SceneMedia;
  overviewId?: string;
  views: SceneView[];
  assignments: Record<string, string>;
  source?: { scriptId: string; nodeId: string; sceneId: string; canvasPath: string };
};

export function createSceneStage(name = "新片场"): SceneStage {
  return { name, description: "", mode: "normal", shots: [], views: [], assignments: {} };
}
