import type { GraphNode } from "@vue-flow/core";
import { normalizePerformance, performanceText } from "@lum/node-shared/performance";
import { parseVideoContinuity } from "@lum/node-shared/videoContinuity";
import { parseWritingSetup, writingSetupStyle } from "@lum/node-shared/writingSetup";
import { nodeTitle, type RevisionCanvas } from "./canvasRevision";
import { isVisionPath, type VisionSource } from "./codexVision";

type Asset = { name: string; kind: "character" | "scene" | "prop"; description?: string; hasImage: boolean };
type Shot = {
  id: string; index: number; duration: number; description: string; shotSize: string; lens?: string; camera: string;
  lighting: string; sound: string; imagePrompt: string; videoPrompt: string; originalAssets?: string[];
  dialogues: { kind: string; speaker?: string; text: string }[];
  direction?: Record<string, unknown>; directionDraft?: Record<string, unknown>; directionLocks?: string[];
};
type ShotTable = { shots: Shot[]; assets: Asset[]; episodeTitle: string; style: string };
type Studio = { shotId: string; ratio: string; stale: boolean; locks: string[]; assets: Asset[]; draft?: Shot["direction"]; adopted?: Shot["direction"] };
type Output = { dataType?: string; value?: { url?: string; mimeType?: string } };
type Reference = { source: string; handle: string; path?: string; label: string };
const scriptType = "remote-shotScriptNode";
const videoType = "remote-videoGenerationNode";
const imageType = "remote-imageGenerationNode";
const previous = "上一镜尾帧", next = "下一镜首帧";
const assetRoles = { character: "角色定妆", scene: "场景参考", prop: "道具参考" };

function clip(value: unknown, limit: number) {
  if (typeof value !== "string") return "";
  const text = value.trim();
  return text.length <= limit ? text : text.slice(0, limit - 1) + "…";
}

function shotNumber(prompt: string) {
  const match = /第\s*([0-9零一二两三四五六七八九十百]+)\s*(?:个\s*)?(?:分)?镜|(?:镜头|镜号|分镜)\s*[:：#]?\s*(\d+)(?!\d|\s*(?:秒|帧|度|毫米|mm|s\b))/i.exec(prompt.normalize("NFKC"));
  if (!match) return;
  const raw = match[1] || match[2];
  if (/^\d+$/.test(raw)) return Number(raw);
  let value = 0, digit = 0;
  for (const ch of raw) {
    if (ch === "百" || ch === "十") {
      value += (digit || 1) * (ch === "百" ? 100 : 10);
      digit = 0;
    } else digit = ch === "两" ? 2 : "零一二三四五六七八九".indexOf(ch);
  }
  return value + digit;
}

function shotText(shot: Shot, before = false) {
  const scene = before ? shot.description?.slice(-600) : clip(shot.description, 1000);
  return ["第 " + shot.index + " 镜", shot.duration + " 秒", clip(shot.shotSize, 80), scene || "无画面描述",
    clip(shot.lens, 160), clip(shot.camera, 200), clip(shot.lighting, 200), clip(shot.sound, 160),
    clip(shot.direction?.continuity, 240)].filter(Boolean).join(" · ");
}

function shotNotes(table: ShotTable, shot: Shot, studio?: Studio) {
  const locks = studio?.locks ?? shot.directionLocks ?? [];
  const draft = shot.directionDraft && (studio?.draft ?? shot.directionDraft);
  const adopted = studio?.adopted ?? shot.direction;
  const lines = [
    "当前镜头 ID " + shot.id + " · " + shotText(shot),
    "导演锁定项 " + (locks.length ? locks.map(key => key + "＝" + (clip((draft ?? adopted ?? studio?.draft)?.[key], 200) || "留空")).join("、") : "未设置"),
    studio ? [studio.ratio, studio.stale && "原提示词已过期，请核对"].filter(Boolean).join(" · ") : "未能读取导演工作台，以下内容来自镜头表",
    table.style && "脚本风格 " + clip(table.style, 400),
    clip(shot.dialogues?.map(item => (item.kind === "narration" ? "旁白" : item.speaker || "对白") + "「" + item.text + "」").join("\n"), 800),
  ];
  for (const [title, design] of [["已采用导演设计", adopted], ["未采用草稿", draft]] as const) {
    if (design) lines.push(title + " " + clip(JSON.stringify(design), 1200));
  }
  if (shot.imagePrompt) lines.push("本镜图片提示词 " + clip(shot.imagePrompt, 900));
  if (shot.videoPrompt) lines.push("本镜视频提示词 " + clip(shot.videoPrompt, 1200));
  return lines.filter(Boolean).join("\n");
}

function nodeVersion(node: GraphNode) {
  const data = node.data;
  const outputs: Record<string, Output> = data.outputs ?? {};
  return JSON.stringify([node.id, node.type, node.parentNode, nodeTitle(node), data.prompt, data.duration, data.ratio, data.mediaTask?.taskId,
    data.shotSource, data.shotBatchStamp, data.shotBatchReferences, data.shotBlocking, data.shotAsset, data.performance,
    data.writingProduction, data.writingSource?.imageSource, data.writingSource?.sourceKey, data.writingSource?.setupSnapshot,
    data.continuation, data.videoRetakeAttempt?.taskId, data.videoRetakeAttempt?.sourceRange, data.videoRetakeAttempt?.sourcePath,
    Object.entries(outputs).map(([key, output]) => [key, output?.dataType, output?.value?.url, output?.value?.mimeType])]);
}

export async function collectCodexShots(canvas: RevisionCanvas, ids: string[], prompt: string, signal: AbortSignal):
  Promise<{ text: string; sources: VisionSource[]; targets: string[]; valid: () => boolean }> {
  signal.throwIfAborted();
  const canvasId = canvas.id;
  const { nodes, edges } = canvas.revisionGraph();
  const byId = new Map(nodes.map(node => [node.id, node]));
  const requested = new Set(ids);
  const selected = [...requested].map(id => byId.get(id)).filter((node): node is GraphNode => !!node);
  const targets = new Set(selected.map(node => "node:" + node.id));
  const tracked = new Map<GraphNode, () => boolean>();
  const inputs = new Set<string>();
  const assetsByScript = new Map<string, Asset[]>();
  const resolved = new Set<string>();
  const sources: VisionSource[] = [], notes: string[] = [], shots: string[] = [], details: string[] = [];
  const number = shotNumber(prompt);

  function track(node: GraphNode) {
    if (tracked.has(node)) return;
    const version = nodeVersion(node), data = node.data;
    const text = () => node.data.outputs?.text?.value ?? node.data.textSnapshot;
    const original = text();
    tracked.set(node, () => data === node.data && version === nodeVersion(node) && original === text());
  }
  function add(node: GraphNode, role: string, kind: VisionSource["kind"], path: unknown, label = nodeTitle(node), range?: { start: number; end: number }) {
    track(node);
    if (!isVisionPath(path, kind)) return false;
    if (!sources.some(item => item.path === path && item.start === range?.start && item.end === range?.end)) {
      sources.push({ nodeId: node.id, label: clip(label, 160), role, kind, path, ...range });
    }
    return true;
  }
  function output(node: GraphNode, role: string, handle?: string, label?: string) {
    const outputs: Record<string, Output> = node.data.outputs ?? {};
    let found = false;
    for (const [id, item] of Object.entries(outputs)) {
      if (handle && handle !== id) continue;
      const kind = item?.dataType === "VIDEO" ? "video" : ["IMAGE", "MASK"].includes(item?.dataType ?? "") ? "image" : undefined;
      if (kind && add(node, role, kind, item.value?.url, label)) found = true;
    }
    return found;
  }
  function neighbor(node: GraphNode | undefined, role: string) {
    if (!node || !output(node, role, "video")) {
      notes.push("缺少可核对的" + role);
      return;
    }
    details.push(role + "来源 " + nodeTitle(node) + " · " + clip(node.data.prompt, 360));
  }

  function selectedMedia(node: GraphNode, role: string) {
    track(node);
    if (inputs.has(node.id)) return;
    inputs.add(node.id);
    targets.add("node:" + node.id);
    const data = node.data;
    const label = clip(nodeTitle(node), 140);
    const media = output(node, role);
    if (!media && [videoType, imageType, "remote-videoNode", "remote-imageNode"].includes(node.type)) notes.push(label + " 暂无可读取的本地画面");
    const text = node.type === "remote-textNode" ? data.outputs?.text?.value ?? data.textSnapshot : data.prompt;
    const plan = normalizePerformance(data.performance);
    const blocking = data.shotBlocking;
    const info = [role + "「" + label + "」 ID " + node.id, data.duration && data.duration + " 秒", data.ratio,
      plan?.locked && "锁定要求 " + clip(plan.locked, 600),
      clip(performanceText(plan), 1200), clip(blocking?.video || blocking?.image, 480), clip(text, 1800)];
    const production = data.writingProduction;
    const writing = data.writingSource;
    const prefix = "shot:" + writing?.episodeId + ":";
    if (typeof writing?.sourceKey === "string" && writing.sourceKey.startsWith(prefix)) targets.add("shot:" + writing.sourceKey.slice(prefix.length));
    try {
      const snapshots = production?.setupSnapshots ?? (data.writingSource?.setupSnapshot ? [data.writingSource.setupSnapshot] : []);
      for (const raw of snapshots) {
        const setup = parseWritingSetup(raw);
        targets.add("shot:" + setup.shotId);
        if (setup.locked) info.push("镜头 " + setup.shotId + " 已锁定画风");
        for (const character of setup.characters ?? []) {
          if (character.lockedFields.length) info.push(character.name + " 锁定 " + character.lockedFields.map(key => key + "＝" + clip(character[key], 200)).join("、"));
        }
      }
      const style = writingSetupStyle({ ...production, setupSnapshots: snapshots });
      if (style.text) info.push(style.label + " " + clip(style.text, 480));
    } catch { notes.push(label + " 的写作设定快照无效"); }
    details.push(clip(info.filter(Boolean).join("\n"), 3400));
    if (blocking?.startFrame) add(node, "本镜起幅", "image", blocking.startFrame.url);
    if (blocking?.endFrame) add(node, "本镜尾帧", "image", blocking.endFrame.url);

    const link = data.continuation;
    const retake = data.videoRetakeAttempt;
    const binding = link ?? retake;
    if (binding) {
      const source = byId.get(binding.sourceNodeId);
      const file = source?.data.outputs?.[binding.sourceHandleId];
      if (!source || file?.dataType !== "VIDEO" || file.value?.url !== binding.sourcePath) {
        notes.push(label + " 绑定的原片已替换或不可用，未引用");
      } else {
        const range = link?.previousShot ?? retake?.sourceRange;
        const frame = link?.tailFramePath ?? (link?.method === "frame" && range?.referencePath);
        if (frame) {
          track(source);
          const tail = link.tailFrameNodeId && link.tailFrameNodeId !== source.id ? byId.get(link.tailFrameNodeId) : source;
          if (!tail || (tail !== source && tail.data.outputs?.image?.value?.url !== frame) || !add(tail, previous, "image", frame)) {
            notes.push(label + " 的上一镜衔接帧不可用");
          }
        }
        else if (!range || (Number.isFinite(range.start) && Number.isFinite(range.end) && range.start >= 0 && range.end > range.start)) {
          add(source, link ? previous : "重拍原片", "video", binding.sourcePath, nodeTitle(source), range && { start: range.start, end: range.end });
        } else notes.push(label + " 绑定的原片时段无效");
      }
    }
    try {
      const story = parseVideoContinuity(production?.continuity);
      if (!story) return;
      for (const id of story.shotIds) targets.add("shot:" + id);
      for (const [item, frame] of [[story.previous, previous], [story.next, next]] as const) {
        if (!item) continue;
        shots.push("写作分镜 " + label + " · " + (frame === previous ? "上一镜" : "下一镜") + "「" + item.label + "」" +
          (item.sceneId === story.sceneId ? "同场 " : "换场 ") + clip(item.text, 640));
        if (link && frame === previous) continue;
        const matches = nodes.filter(other => {
          if (other === node || other.type !== videoType) return false;
          const related = other.data.writingProduction?.continuity;
          return related?.episodeId === story.episodeId && Array.isArray(related.shotIds) && related.shotIds.includes(item.shotId);
        });
        const batch = matches.filter(other => production.batchId && other.data.writingProduction.batchId === production.batchId);
        neighbor(batch.length === 1 ? batch[0] : matches.length === 1 ? matches[0] : undefined, frame);
      }
    } catch { notes.push(label + " 的写作镜头衔接资料无效"); }
  }

  const scripts = new Set<GraphNode>();
  function scriptFor(node?: GraphNode) {
    if (node?.type === scriptType) scripts.add(node);
  }
  for (const node of selected) {
    scriptFor(node);
    scriptFor(byId.get(node.data.shotSource?.ownerId));
    if (number !== undefined) scriptFor(byId.get(node.data.shotAsset?.ownerId));
    if (node.type !== scriptType) selectedMedia(node, "选中或引用");
    for (const edge of edges) if (edge.target === node.id) {
      const source = byId.get(edge.source);
      scriptFor(source);
      if (!node.data.shotSource) scriptFor(byId.get(source?.data.shotSource?.ownerId));
    }
  }

  async function read(script: GraphNode, shotId?: string) {
    signal.throwIfAborted();
    if (canvas.id !== canvasId || !canvas.revisionGraph().nodes.includes(script)) throw Error("分镜脚本已切换，请重新选择");
    try {
      return await canvas.call({ name: "nodeTools", args: { nodeId: script.id,
        name: shotId ? "node:getShotStudio" : "node:getShots", args: shotId ? { shotId } : {} } }, signal);
    } catch (error) {
      signal.throwIfAborted();
      if ((error as { code?: string })?.code === "CANVAS_UNAVAILABLE") throw error;
    }
  }
  for (const script of scripts) {
    track(script);
    const table = await read(script) as ShotTable | undefined;
    const title = "脚本「" + clip(nodeTitle(script), 100) + "」 ID " + script.id;
    if (!Array.isArray(table?.shots) || !table.shots.length) {
      notes.push(title + (table?.shots?.length === 0 ? " 暂无镜头" : " 镜头表不可用，请检查加载状态和读取权限"));
      continue;
    }
    assetsByScript.set(script.id, table.assets);
    const linked = selected.filter(node => node.data.shotSource?.ownerId === script.id);
    const chosen = linked.length ? linked : edges.filter(edge => requested.has(edge.target))
      .map(edge => byId.get(edge.source)).filter((node): node is GraphNode => node?.data.shotSource?.ownerId === script.id);
    const selectedIds = new Set(chosen.map(node => node.data.shotSource.shotId));
    const current = table.shots.filter(shot => number !== undefined ? shot.index === number : selectedIds.size ? selectedIds.has(shot.id) : table.shots.length === 1);
    if (!current.length) {
      const reason = number !== undefined ? " 没有第 " + number + " 镜" : selectedIds.size ? " 选中的原镜头已不在脚本中" : " 请指定第几镜或选中对应的分镜、视频节点";
      notes.push(title + " 共 " + table.shots.length + " 镜。" + reason);
      continue;
    }
    resolved.add(script.id);
    // 只按脚本与镜头标识反查归属，重拍保留多组时不依据名称、顺序猜版本。
    const related = nodes.filter(node => (node.type === videoType || node.type === imageType) && node.data.shotSource?.ownerId === script.id);
    function match(type: string, id: string, group?: string) {
      const candidates = related.filter(node => node.type === type && node.data.shotSource.shotId === id &&
        (!group || node.parentNode === group) && (type === videoType ? node.data.shotSource.nodeId === node.id : !node.data.shotEndSource && !node.data.shotGridSource));
      const explicit = candidates.filter(node => requested.has(node.id));
      return explicit.length === 1 ? explicit[0] : candidates.length === 1 ? candidates[0] : undefined;
    }
    for (const shot of current) {
      targets.add("shot:" + shot.id);
      const studio = await read(script, shot.id) as Studio | undefined;
      const validStudio = studio?.shotId === shot.id ? studio : undefined;
      const index = table.shots.indexOf(shot);
      const before = table.shots[index - 1], after = table.shots[index + 1];
      const assets = validStudio?.assets ?? table.assets.filter(asset => shot.description.includes("@" + asset.name) || shot.originalAssets?.includes(asset.name));
      const lines = [title + " · " + clip(table.episodeTitle, 100), clip(shotNotes(table, shot, validStudio), 6000),
        before ? "上一镜落点 " + clip(shotText(before, true), 760) : "首镜，无上一镜", after ? "下一镜起势 " + clip(shotText(after), 760) : "末镜，无下一镜"];
      for (const item of assets) {
        const asset = table.assets.find(entry => item.kind === entry.kind && item.name === entry.name);
        lines.push(assetRoles[item.kind] + "「" + item.name + "」" + (item.hasImage ? "脚本已登记图片" : "缺图") + " " + clip(asset?.description, 280));
      }
      shots.push(clip(lines.join("\n"), 9400));

      const video = match(videoType, shot.id), image = match(imageType, shot.id);
      if (video) selectedMedia(video, "当前镜头视频");
      if (image && !video) selectedMedia(image, "当前镜头分镜");
      if (!video && !image && !linked.length) notes.push("第 " + shot.index + " 镜没有唯一对应的画面节点");
      if (before && !video?.data.continuation) {
        const source = video?.data.shotSource;
        const prev = match(videoType, before.id, video?.parentNode);
        neighbor(!video || (source.previousShotId === before.id && source.previousNodeId === prev?.id) ? prev : undefined, previous);
      }
      if (after) {
        const following = match(videoType, after.id, video?.parentNode);
        const source = following?.data.shotSource;
        neighbor(!video || (source?.previousShotId === shot.id && source.previousNodeId === video.id) ? following : undefined, next);
      }
    }
  }

  for (const node of selected) {
    const ref = node.data.shotSource;
    if (!ref?.ownerId || !ref.shotId || resolved.has(ref.ownerId) || number !== undefined) continue;
    targets.add("shot:" + ref.shotId);
    if (ref.nodeId !== node.id || node.data.continuation || !ref.previousNodeId || !ref.previousShotId) continue;
    const prev = byId.get(ref.previousNodeId);
    const link = prev?.data.shotSource;
    neighbor(prev?.type === videoType && prev.parentNode === node.parentNode && link?.ownerId === ref.ownerId &&
      link?.nodeId === prev.id && link?.shotId === ref.previousShotId ? prev : undefined, previous);
  }
  const connections = (graph: typeof edges) => graph.filter(edge => inputs.has(edge.target));
  const incoming = connections(edges);
  const edgeVersion = (list: typeof edges) => JSON.stringify(list.map(edge => [edge.id, edge.source, edge.sourceHandle, edge.target, edge.targetHandle]));
  const baseline = edgeVersion(incoming);
  for (const edge of incoming) {
    const node = byId.get(edge.source), target = byId.get(edge.target)!;
    if (!node || node.type === scriptType || !edge.sourceHandle) continue;
    const link = target.data.continuation;
    if (link && (node.id === link.sourceNodeId || node.id === link.tailFrameNodeId)) continue;
    const references: Reference[] = target.data.shotBatchReferences;
    const binding = Array.isArray(references) && references.find(ref => ref.source === node.id && ref.handle === edge.sourceHandle);
    if (binding && binding.path && binding.path !== node.data.outputs?.[edge.sourceHandle]?.value?.url) {
      notes.push("参考「" + binding.label + "」已更换，未自动带入");
      continue;
    }
    track(node);
    const writing = node.data.writingSource;
    const asset = binding && assetsByScript.get(target.data.shotSource?.ownerId)?.find(item => item.name === binding.label);
    const role = asset ? assetRoles[asset.kind] : writing?.sourceKey?.startsWith("styleRef:") ? "画风参考" :
      writing?.entityKind === "character" || /^角色\s*·/.test(nodeTitle(node)) ? "角色定妆" :
      writing?.entityKind === "location" || /^场景\s*·/.test(nodeTitle(node)) ? "场景参考" :
      node.data.shotSource || writing?.sourceKey?.startsWith("shot:") ? "分镜参考" : "连线参考";
    const label = binding && binding.label || nodeTitle(node);
    const hasMedia = output(node, role, edge.sourceHandle, label);
    const text = node.type === "remote-textNode" ? node.data.outputs?.[edge.sourceHandle]?.value ?? node.data.textSnapshot : "";
    if (hasMedia || text) details.push(nodeTitle(target) + " ← " + role + "「" + label + "」" + clip(text, 800));
    else if (binding) notes.push("参考「" + label + "」缺图");
  }

  function valid() {
    try {
      if (signal.aborted || canvas.id !== canvasId || selected.length !== requested.size) return false;
      const graph = canvas.revisionGraph();
      if (edgeVersion(connections(graph.edges)) !== baseline) return false;
      return [...tracked].every(([node, same]) => graph.nodes.includes(node) && same());
    } catch { return false; }
  }
  signal.throwIfAborted();
  const text = [clip([...new Set(notes)].join("\n"), 1400), clip(shots.join("\n\n"), 10400), details.join("\n\n")].filter(Boolean).join("\n\n");
  return { text: clip(text, 16000), sources, targets: [...targets], valid };
}
