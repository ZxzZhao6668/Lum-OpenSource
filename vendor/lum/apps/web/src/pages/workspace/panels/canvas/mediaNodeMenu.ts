import { filterNodeMenu, resolveNodeMenu, type NodeMenuItem } from "@lum/server/nodeMenu";

const mediaNames = { image: "图片", video: "视频", audio: "音频" };
export const libtvImportType = "remote-libtvImportNode";

function leaves(items: NodeMenuItem[]): NodeMenuItem[] {
  return items.flatMap(item => item.type ? [item] : leaves(item.children ?? []));
}

export function mediaNodeMenu(saved: NodeMenuItem[], nodes: { type: string; label: string }[]) {
  const types = new Set(nodes.map(node => node.type));
  // 导入入口在工具栏，旧配置和自定义分组中也不再重复显示。
  types.delete(libtvImportType);
  const menu = filterNodeMenu(resolveNodeMenu(saved, nodes), types);
  const visible = leaves(menu);
  const tail = visible.find(item => item.type === "remote-videoTailReference");
  if (tail && visible.some(item => item.type === "remote-videoGenerationNode")
    && !leaves(saved).some(item => item.type === tail.type)) tail.hidden = true;

  // 只合并已显示且连线兼容的菜单项。旧画布、插件注册和菜单设置均保留原类型。
  const media = Object.entries(mediaNames).flatMap(([kind, label]) => {
    const base = visible.find(item => item.type === `remote-${kind}Node`);
    const generation = visible.find(item => item.type === `remote-${kind}GenerationNode`);
    const target = generation ?? base;
    if (!target?.type) return [];
    const pair = visible.filter(item => item === base || item === generation);
    const slot = pair.find(item => !menu.includes(item)) ?? pair.find(item => item.alias) ?? pair[0]!;
    for (const item of pair) item.hidden = item !== slot;
    slot.label = slot.alias || target.alias || base?.alias || label;
    slot.type = target.type;
    return [{ kind, type: slot.type, label: slot.label }];
  });
  return { items: filterNodeMenu(menu, types), media };
}
