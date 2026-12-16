import { detailBuildings, detailBuildingLevels } from "./detailBuildings";
import { detailProps, detailPropLevels } from "./detailProps";
import type { SceneAsset } from "./sceneDocument";
import type { ModelDefinition } from "./modelGeometry";

// 同一份原创模型，按部件分层。场景只保存稳定配方，烘焙时将分层标记一并带入 GLB。
export const detailModels = new Map<string, ModelDefinition>();
export const detailLevels = new WeakMap<ModelDefinition, [number, number]>();
export const detailAssets: SceneAsset[] = [...detailBuildings, ...detailProps].map(({ model, ...entry }) => {
  const limits = detailBuildingLevels.get(entry.id) ?? detailPropLevels.get(entry.id);
  if (!model || !limits || !(limits[0] > 0 && limits[0] < limits[1] && limits[1] < model.parts.length) || detailModels.has(entry.id)) {
    throw Error("精细白模部件分层无效 · " + entry.name);
  }
  detailModels.set(entry.id, model);
  detailLevels.set(model, limits);
  return { ...entry, recipe: { sourceId: entry.id, variant: 0, state: "原始", revision: 1 } };
});

export function isDetailAsset(asset: SceneAsset) {
  return asset.shape === "riggedPerson" || (!!asset.recipe && detailModels.has(asset.recipe.sourceId));
}

// 旧配方仅识别装饰件名称的结尾。保留“铆钉椅座”等主体，兼容 GLB 重名后缀。
export function trimLevel(name: string): 0 | 1 | 2 {
  if (/(?:铆钉|缝线|刻度线|雕花纹|纹饰|防滑纹|装饰钉)(?:_\d+)?$/.test(name)) return 2;
  if (/(?:踢脚线|檐口线脚|装饰线脚|压边条|窗套线|踏步防滑条|瓦垄|金属饰条)(?:_\d+)?$/.test(name)) return 1;
  return 0;
}
