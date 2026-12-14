import type { NodeAiModel } from "@lum/nodes-scaffold/nodeAi";

/** 本机 Codex 必须手动选用或设为默认，不在 API 模型缺失时自动切换账号。 */
export function defaultTextModel(models: readonly NodeAiModel[]) {
  return models.find(model => model.isDefault) ?? models.find(model => model.protocol !== "lum-codex");
}

export function groupNodeModels<T extends Pick<NodeAiModel, "providerId" | "providerLabel" | "isDefault">>(models: readonly T[]) {
  return [...Map.groupBy([...models].sort((left,right)=>Number(!!right.isDefault)-Number(!!left.isDefault)), item => item.providerId)].map(([id, items]) => ({
    id, label: items[0]!.providerLabel, models: items,
  })).sort((left, right) => Number(right.models.some(model=>model.isDefault))-Number(left.models.some(model=>model.isDefault))||Number(right.id.toLowerCase() === "lum") - Number(left.id.toLowerCase() === "lum"));
}
