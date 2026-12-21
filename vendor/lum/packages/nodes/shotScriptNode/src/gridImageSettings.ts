import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { modelKey } from "@lum/node-shared/useMediaModels";
import { sizesOf } from "./imageSettings";
import { batchRatio } from "./shotBatch";
import type { GridSettings } from "./storyboardGrid";

// 与图片节点一致。Codex 默认保留原图，MCP 只声明了尺寸参数时允许手动填写。
export function gridImageOptions(grid: GridSettings, models: NodeMediaModel[], fallback: NodeMediaModel | undefined, ratio: string) {
  const followDefaultModel = grid.imageModel === "auto";
  const selected = followDefaultModel ? fallback : models.find(model => modelKey(model) === grid.imageModel);
  const sizes = !selected || selected.mcpImageInputs && (!selected.mcpImageInputs.size || !selected.imageSizes?.length) ? [] : sizesOf(selected);
  const customSize = !!selected?.mcpImageInputs?.size && !sizes.length;
  const invalidSize = grid.imageSize !== "auto" && (grid.imageSize.length > 64 || !customSize && !sizes.includes(grid.imageSize));
  const outputRatio = batchRatio(ratio, selected);
  // 部分供应商优先使用固定像素尺寸，画幅选项不会覆盖像素值。
  const [width, height] = (outputRatio || ratio).split(":").map(Number);
  const distance = (size: string) => {
    const pixels = /^(\d+)\s*[x×*]\s*(\d+)$/i.exec(size);
    if (!pixels || !width || !height) return 0;
    const relative = Number(pixels[1]) / Number(pixels[2]) / (width / height);
    return Math.abs(relative - 1) <= 0.02 ? 0 : Math.abs(Math.log(relative));
  };
  const defaultSize = selected?.mcpImageInputs ? "" : selected?.providerId === "lum-codex" && sizes.includes("自动") ? "自动"
    : sizes.toSorted((left, right) => distance(left) - distance(right))[0] ?? "";
  const size = grid.imageSize === "auto" ? defaultSize : grid.imageSize;
  const model = selected ? modelKey(selected) : "";
  const label = selected ? [selected.providerLabel, selected.label, size || "默认分辨率"].filter(Boolean).join(" · ") : "未选择图片模型";
  const output = { model, size, followDefaultModel, ratio: outputRatio };
  return { selected, sizes, customSize, invalidSize, defaultSize, label, output, sizeRatioMismatch: distance(size) > 0 };
}

export type GridOutput = ReturnType<typeof gridImageOptions>["output"];

/** 仅复用与本次设置一致的空节点，换模型或分辨率时保留原节点和手动修改。 */
export function gridOutputMatches(output: GridOutput, data: Record<string, unknown>) {
  return output.model === (data.model ?? "") && output.size === (data.size ?? "") &&
    output.ratio === data.ratio && output.followDefaultModel === (data.followDefaultModel !== false) &&
    (data.imageCount ?? 1) === 1;
}
