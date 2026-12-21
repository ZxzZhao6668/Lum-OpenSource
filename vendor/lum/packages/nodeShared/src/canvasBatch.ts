import type { GraphNode, Node, useVueFlow } from "@vue-flow/core";
import { useNodeToolsContext } from "@lum/nodes-scaffold/nodeTools";

type Flow = ReturnType<typeof useVueFlow>;

export interface BatchItem {
  id?: string;
  type: string;
  label: string;
  data?: Record<string, unknown>;
  width?: number;
  height?: number;
}

function previewWidth(type: string | undefined, ratio: unknown) {
  if (!/^remote-(?:image|video)(?:Generation)?Node$/.test(type ?? "")) return 0;
  // 媒体节点以 240px 的预览高度按原比例展开。待出图或未知比例按常用横屏预留。
  const match = typeof ratio === "string" && /^([1-9]\d{0,3}):([1-9]\d{0,3})$/.exec(ratio);
  return Math.ceil(240 * (match ? Number(match[1]) / Number(match[2]) : 16 / 9)) + 2;
}

/** 在来源节点右侧找一块空位，按网格放入一个分组；返回分组与子节点 ID。 */
export function addGroupedNodes(flow: Flow, source: GraphNode | undefined, label: string, items: BatchItem[], options: { columns?: number; gap?: number; offsetY?: number; groupData?: Record<string, unknown> } = {}) {
  if (!flow.nodeTypes?.value?.canvasGroup) throw new Error("当前画布不支持分组");
  for (const type of new Set(items.map(item => item.type))) if (!flow.nodeTypes.value[type]) throw new Error(`请先启用节点插件：${type.replace(/^remote-/, "")}`);
  const columns = Math.max(1, Math.min(options.columns ?? 4, items.length));
  const gap = options.gap ?? 32;
  const cellWidth = Math.max(...items.map(item => Math.max(item.width ?? 360, previewWidth(item.type, item.data?.ratio))));
  const cellHeight = Math.max(...items.map(item => item.height ?? 360));
  const rows = Math.ceil(items.length / columns);
  const width = columns * cellWidth + (columns - 1) * gap + 48;
  const height = rows * cellHeight + (rows - 1) * gap + 64;
  const x = source ? source.computedPosition.x + (source.dimensions.width || 420) + 120 : 0;
  let y = (source?.computedPosition.y ?? 80) + (options.offsetY ?? 0);
  // 空节点尚未加载媒体时，画布会按占位图缩小分组。后续批次还要避开成图占用的区域。
  const reserved = new Map<string, { width: number; height: number }>();
  for (const child of flow.getNodes.value) {
    if (!child.parentNode) continue;
    const expected = previewWidth(child.type, child.data?.ratio);
    if (!expected) continue;
    const bounds = reserved.get(child.parentNode) ?? { width: 0, height: 0 };
    bounds.width = Math.max(bounds.width, child.position.x + expected + 24);
    bounds.height = Math.max(bounds.height, child.position.y + 300 + 24);
    reserved.set(child.parentNode, bounds);
  }
  for (const other of flow.getNodes.value.filter(item => !item.parentNode).sort((a, b) => a.computedPosition.y - b.computedPosition.y)) {
    const position = other.computedPosition;
    const bounds = reserved.get(other.id);
    const right = position.x + Math.max(other.dimensions.width || 320, bounds?.width ?? 0);
    const bottom = position.y + Math.max(other.dimensions.height || 300, bounds?.height ?? 0);
    if (position.x < x + width && right > x && position.y < y + height && bottom > y) {
      y = bottom + 48;
    }
  }
  const groupId = crypto.randomUUID();
  const nodes: Node[] = [{
    id: groupId, type: "canvasGroup", position: { x, y },
    style: { width: `${width}px`, height: `${height}px` },
    connectable: false, expandParent: false,
    data: { label, ...options.groupData },
  }];
  const ids = items.map((item, index) => {
    const id = item.id ?? crypto.randomUUID();
    nodes.push({
      id, type: item.type, parentNode: groupId, expandParent: false,
      position: { x: 24 + index % columns * (cellWidth + gap), y: 40 + Math.floor(index / columns) * (cellHeight + gap) },
      data: { label: item.label, ...item.data },
    });
    return id;
  });
  try { flow.addNodes(nodes); }
  catch (error) { flow.removeNodes(nodes.map(item => item.id), true, false); throw error; }
  return { groupId, ids };
}

/** 等节点挂载并注册函数后调用，例如 node:generateImage。 */
export function useNodeCaller() {
  const context = useNodeToolsContext();
  return async function callNode(nodeId: string, name: `node:${string}`, args: Record<string, unknown> = {}, timeout = 15000) {
    const tools = context();
    const started = Date.now();
    while (![...tools.list([nodeId], [name])].length) {
      if (Date.now() - started > timeout) throw new Error(`节点尚未就绪：${name}`);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    return tools.call({ nodeId, name, args });
  };
}
