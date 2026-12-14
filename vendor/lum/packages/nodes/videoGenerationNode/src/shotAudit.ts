import type { GraphNode } from "@vue-flow/core";
import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { castForPrompt, type FilmMemory } from "@lum/node-shared/filmMemory";
import { normalizePerformance, stateKeys, stateLabels } from "@lum/node-shared/performance";
import { readPreviousPerformance } from "./videoPromptContext";
import { referenceLimits } from "./trumanReferences";

export function modeLabel(mode: unknown) {
  if (Array.isArray(mode)) {
    const limits = referenceLimits(mode);
    return [limits.image && `图 ×${limits.image}`, limits.video && `视频 ×${limits.video}`, limits.audio && `音频 ×${limits.audio}`].filter(Boolean).join(" / ") || "无参考";
  }
  switch (mode) {
    case "text": return "纯文本";
    case "singleImage": return "单图";
    case "startEndRequired": return "首尾帧必填";
    case "startFrameOptional": return "尾帧必填，首帧可选";
    case "endFrameOptional": return "首帧必填，尾帧可选";
    default: return "";
  }
}

export function modelLimits(model: NodeMediaModel | undefined) {
  return [...new Set((model?.mode ?? []).map(modeLabel).filter(Boolean))].join(" 或 ");
}

function compareShots(first: GraphNode, second: GraphNode, book: FilmMemory, match: string, current: GraphNode) {
  const a = normalizePerformance(first.data.performance);
  const b = normalizePerformance(second.data.performance);
  const transition = b?.continuity ? b.transition : undefined;
  const changes: string[] = [];
  const checks: string[] = [];
  const sameTime = !transition || transition === "连续" || transition === "换装";
  const compare = (label: string, left?: string, right?: string, expected = false) => {
    if (typeof left !== "string" || typeof right !== "string" || !left.trim() || !right.trim()) return;
    if (left.trim() === right.trim()) checks.push(label + "一致");
    else (expected ? checks : changes).push(label + " · " + left + " → " + right + (expected ? "（剧情变化）" : ""));
  };
  // 导入的上一镜采用素材实际画幅。本镜仍按待生成的目标画幅核对。
  compare("画幅", first.data.mediaImported ? first.data.importedRatio : first.data.ratio, second.data.ratio);
  if (a?.continuity && b?.continuity) {
    for (const key of stateKeys) {
      const planned = !sameTime || b.changes.includes(key) || (transition === "换装" && (key === "face" || key === "costume"));
      compare(stateLabels[key], a.end[key]?.trim() || a.start[key], b.start[key], planned);
    }
  }
  if (book.enabled && book.media) {
    const roles = (item: GraphNode) => castForPrompt(book, item === current ? match : String(item.data.prompt || ""), item.data.castStages);
    const before = roles(first);
    for (const after of roles(second)) {
      const prior = before.find(role => role.id === after.id);
      if (!prior) continue;
      const stageName = (role: typeof prior) => role.activeStage ? role.stages?.find(s => s.id === role.activeStage)?.name || "造型已移除" : "基础造型";
      const sameName = stageName(prior) === stageName(after) && prior.activeStage !== after.activeStage;
      compare(after.name + "造型", stageName(prior), stageName(after) + (sameName ? "（同名不同阶段）" : ""), !sameTime || transition === "换装");
    }
  }
  const previous = current === second;
  const label = (previous ? "前镜 · " : "后镜 · ") + String((previous ? first : second).data.label || "视频") + (transition ? " · " + transition : "");
  return { id: previous ? first.id : second.id, label, changes, checks };
}

export function continuityAudit(current: GraphNode, nodes: GraphNode[], previousId: string | undefined, book: FilmMemory, match: string) {
  const previous = previousId ? nodes.find(item => item.id === previousId) : undefined;
  const rows = previous ? [compareShots(previous, current, book, match, current)] : [];
  for (const next of nodes) {
    if (next.type !== "remote-videoGenerationNode" || next.id === current.id) continue;
    const linked = next.data.continuation?.sourceNodeId ?? next.data.shotSource?.previousNodeId;
    const story = next.data.writingProduction?.continuity;
    const adjacent = story?.previous?.shotId && current.data.writingProduction?.continuity?.episodeId === story.episodeId
      && current.data.writingProduction?.continuity?.shotIds?.includes?.(story.previous.shotId);
    if (linked !== current.id && !adjacent) continue;
    // 复用承接校验，跳过失效的脚本关系或绑定后已换片的续写。
    if (readPreviousPerformance(next,nodes)?.sourceId === current.id) rows.push(compareShots(current, next, book, match, current));
  }
  return rows;
}
