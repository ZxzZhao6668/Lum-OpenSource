import type { GraphNode, useVueFlow } from "@vue-flow/core";
import { addGroupedNodes } from "@lum/node-shared/canvasBatch";
import type { AssetPicture } from "./assetTransfer";
import { assetKindLabels } from "./shotData";

export function staticAssetImages(flow: ReturnType<typeof useVueFlow>, ownerId?: string) {
  const incoming = new Set(flow.getEdges.value.map(edge => edge.target));
  const nodes = new Map<string, { nodeId: string; mimeType: string }>();
  for (const node of flow.getNodes.value) {
    if (node.type !== "remote-imageNode" || node.hidden || node.connectable === false || node.data.mediaTask || incoming.has(node.id)) continue;
    const output = node.data.outputs?.image;
    const path = output?.value?.url;
    if (output?.dataType !== "IMAGE" || typeof path !== "string" || !path || nodes.has(path)) continue;
    // 老版从资产中心放入的节点没有来源标记，同时核对导出方式和图片目录，避免绑定普通上传或重拍节点。
    const legacyBoardImage = node.id.startsWith("stageOutput-") && path.startsWith("assets/storyboardRefs/") && !node.data.boardRetake;
    if (ownerId && !legacyBoardImage && node.data.boardAssetImage !== true && node.data.shotAsset?.ownerId !== ownerId) continue;
    nodes.set(path, { nodeId: node.id, mimeType: output.value.mimeType || "image/png" });
  }
  return nodes;
}

export function placeAssetNodes(flow: ReturnType<typeof useVueFlow>, images: (AssetPicture & { assetId?: string })[], title: string, owner?: GraphNode) {
  const pictures = new Map<string, typeof images[number]>();
  for (const image of images) {
    if (!image.unavailable && !pictures.has(image.path)) pictures.set(image.path, image);
  }
  const skipped = new Set(images.map(image => image.path)).size - pictures.size;
  const nodes = new Map<string, string>();
  const existing = staticAssetImages(flow, owner?.id);
  for (const [path, image] of pictures) {
    const node = existing.get(path);
    if (node?.mimeType !== image.mimeType) continue;
    nodes.set(path, node.nodeId);
    pictures.delete(path);
  }
  const fresh = [...pictures.values()];
  let groupId: string | undefined;
  if (fresh.length) {
    const group = addGroupedNodes(flow, owner, "资产组 · " + title, fresh.map(image => ({
      type: "remote-imageNode", label: assetKindLabels[image.kind] + " · " + image.name, height: 260,
      data: {
        outputs: { image: { dataType: "IMAGE", value: { url: image.path, mimeType: image.mimeType } } },
        ...(owner ? { shotAsset: { ownerId: owner.id, assetId: image.assetId } } : { boardAssetImage: true }),
      },
    })), { columns: 5 });
    groupId = group.groupId;
    fresh.forEach((item, index) => nodes.set(item.path, group.ids[index]!));
  }
  return { nodes, added: fresh.length, skipped, groupId };
}
