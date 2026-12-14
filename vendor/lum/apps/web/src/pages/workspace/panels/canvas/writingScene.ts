import { materialNodeId } from "./writingMaterials";

export type WritingScene = { projectId: string; episodeId: string; sceneBlockId: string };

export function parseWritingScene(value: unknown, projectId: string): WritingScene {
  const scene = value as WritingScene | undefined;
  if (!scene || scene.projectId !== projectId || ![scene.episodeId, scene.sceneBlockId].every(id =>
    typeof id === "string" && /^[\w.-]{1,150}$/.test(id))) throw new Error("来源场次与当前项目不一致");
  return { projectId, episodeId: scene.episodeId, sceneBlockId: scene.sceneBlockId };
}

export function writingSceneGroupId(scene: WritingScene) {
  return materialNodeId(JSON.stringify(["sceneGroup", scene.projectId, scene.episodeId, scene.sceneBlockId]));
}

type SceneNode = { id: string; type?: string; parentNode?: string; data?: Record<string, any> };
export function sceneImageOutput(nodes: SceneNode[], groupId: string, nodeId: string) {
  const node = nodes.find(item => item.id === nodeId);
  if (!node || node.data?.writingSource) return;
  const visited = new Set<string>([node.id]);
  let parent = node.parentNode;
  while (parent && parent !== groupId && !visited.has(parent)) {
    visited.add(parent);
    parent = nodes.find(item => item.id === parent)?.parentNode;
  }
  if (parent !== groupId) return;
  const output = Object.values(node.data?.outputs ?? {}).find((entry: any) => entry?.dataType === "IMAGE" &&
    typeof entry.value?.url === "string" && /^assets\/[^?#:\\]+\.(png|jpe?g|webp)$/i.test(entry.value.url) &&
    !entry.value.url.split("/").some((segment: string) => !segment || segment === "." || segment === "..")) as {value:{url:string;mimeType?:string}} | undefined;
  return output && { path: output.value.url, mimeType: output.value.mimeType || (/\.png$/i.test(output.value.url) ? "image/png" : /\.webp$/i.test(output.value.url) ? "image/webp" : "image/jpeg"), name: String(node.data?.label || "画布图片").slice(0,120) };
}
