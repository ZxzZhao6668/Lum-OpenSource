import type { GraphNode, GraphEdge } from "@vue-flow/core";
import { assertRevisionRequest, canvasRevisionPlan, type CanvasContext, type CanvasRevisionAction, type CanvasRevisionScope } from "@lum/tool-canvas/runtime";

export interface RevisionCanvas extends CanvasContext {
  revisionGraph(): { nodes: GraphNode[]; edges: GraphEdge[] };
}
export type RevisionFeedback = {
  directory: string; canvasId: string; nodeIds: string[]; prompt: string;
  textRange?: CanvasRevisionScope["textRange"]; requestId: string; completion?: Promise<void>; error?: string;
};
export type RevisionRow = {
  key: string; nodeId: string; target: string; change: string; before?: string; after?: string; references: string[];
  generation: boolean; linkedInputs?: string[]; price?: string; status: "ready" | "running" | "done" | "error"; error?: string;
  refreshGeneration?(signal: AbortSignal): Promise<Pick<RevisionRow, "references" | "price" | "after"> | undefined>;
  apply(signal: AbortSignal): Promise<unknown>;
};
export function nodeTitle(node: GraphNode) {
  return String(node.data.label || node.label || node.id);
}

function sceneOf(node: GraphNode, byId: Map<string, GraphNode>) {
  const seen = new Set<string>();
  let parent: GraphNode | undefined = node;
  while (parent && !seen.has(parent.id)) {
    if (parent.type === "canvasGroup" && parent.data.writingScene) return parent;
    seen.add(parent.id);
    parent = parent.parentNode ? byId.get(parent.parentNode) : undefined;
  }
}

export function revisionSelection(canvas: RevisionCanvas) {
  const { nodes } = canvas.revisionGraph();
  const byId = new Map(nodes.map(node => [node.id, node]));
  const selected = nodes.filter(node => node.selected);
  const containing = new Set(selected.map(node => sceneOf(node, byId)));
  const scene = containing.size === 1 ? [...containing][0] : undefined;
  const groupSelected = selected.length === 1 && selected[0] === scene;
  const defaultKind: CanvasRevisionScope["kind"] | "project" = groupSelected ? "scene" : selected.length ? "selection" : "project";
  return { selected, scene, defaultKind,
    sceneNodes: scene ? nodes.filter(node => sceneOf(node, byId) === scene) : [], nodes };
}

const generationTypes = { generateImage: "image", generateVideo: "video", generateAudio: "audio" } as const;
const kinds = { rename: "修改节点名称", setText: "修改正文", setPrompt: "修改提示词", replaceSelection: "替换选中文字", updateShot: "修改镜头", generateImage: "重新生成图片", generateVideo: "重新生成视频", generateAudio: "重新生成音频" };
const shotLabels: Record<string, string> = { duration: "时长", description: "画面描述", shotSize: "景别", lighting: "光线", sound: "声音", camera: "运镜", imagePrompt: "图片提示词", videoPrompt: "视频提示词" };
type Shot = { id: string; index: number; description: string; [field: string]: unknown };
type ShotTable = { shots: Shot[]; assets: { name: string }[] };
const fieldText = (node: GraphNode, field: "text" | "prompt"): string => field === "prompt" ? String(node.data.prompt ?? "") : String(node.data.outputs?.text?.value ?? node.data.textSnapshot ?? "");

export function createRevision(canvas: RevisionCanvas, scope: CanvasRevisionScope, show: (rows: RevisionRow[]) => void, activeCanvasId: () => string | undefined = () => canvas.id, review = false) {
  const canvasId = canvas.id;
  const allowed = new Set(scope.nodeIds);
  const initial = new Map(canvas.revisionGraph().nodes.filter(node => allowed.has(node.id)).map(node => [node.id, node]));
  const callNode = (nodeId: string, name: string, args: Record<string, unknown>, signal?: AbortSignal) => canvas.call({ name: "nodeTools", args: { nodeId, name: "node:" + name, args } }, signal);
  const nodeFor = (id: string) => {
    if (canvas.id !== canvasId || activeCanvasId() !== canvasId) throw new Error("请切回此次修改对应的画布，然后重新预览");
    const graph = canvas.revisionGraph();
    const node = initial.get(id);
    if (!node || !graph.nodes.includes(node)) throw new Error("目标节点已移除或替换，请重新预览");
    if (scope.groupId && sceneOf(node, new Map(graph.nodes.map(item => [item.id, item])))?.id !== scope.groupId) throw new Error("节点已离开原场次，请重新预览");
    return node;
  };
  const inputs = (id: string) => {
    const { nodes, edges } = canvas.revisionGraph();
    const sources = new Map(nodes.map(node => [node.id, node]));
    return edges.filter(edge => edge.target === id).map(edge => {
      const node = sources.get(edge.source);
      return { source: edge.source, label: node ? nodeTitle(node) : edge.source, handle: edge.sourceHandle, targetHandle: edge.targetHandle, output: node?.data.outputs?.[edge.sourceHandle ?? ""]?.value };
    });
  };
  let rangeBaseline: string | undefined;
  if (scope.textRange) {
    const range = scope.textRange;
    rangeBaseline = fieldText(nodeFor(range.nodeId), range.field);
    if (rangeBaseline.slice(range.start, range.end) !== range.original) throw new Error("所选文字已变化，请重新选择");
  }
  let proposed = false;
  async function preview(action: CanvasRevisionAction, signal?: AbortSignal): Promise<RevisionRow> {
    const node = nodeFor(action.nodeId);
    const sources = inputs(node.id);
    const edgeBaseline = JSON.stringify(sources);
    const verify = () => {
      nodeFor(node.id);
      if (JSON.stringify(inputs(node.id)) !== edgeBaseline) throw new Error("节点引用或素材已变化，请重新预览");
    };
    const base = { nodeId: node.id, key: JSON.stringify([node.id, action.kind, action.kind === "updateShot" ? action.shotId : null]), target: nodeTitle(node), change: kinds[action.kind],
      references: [...new Set(sources.map(item => item.label))], generation: false, status: "ready" as const };
    if (action.kind === "rename") {
      const before = nodeTitle(node);
      return { ...base, before, after: action.label, async apply(signal) {
        verify();
        if (nodeTitle(node) !== before) throw new Error("节点名称已变化");
        await canvas.call({ name: "renameNodes", args: { renames: [{ nodeId: node.id, label: action.label }] } }, signal);
      } };
    }
    if (action.kind === "updateShot") {
      if (node.type !== "remote-shotScriptNode") throw new Error("目标不是分镜脚本节点");
      const read = async (signal?: AbortSignal) => await callNode(node.id, "getShots", {}, signal) as ShotTable;
      const table = await read(signal);
      const shot = table.shots.find(item => item.id === action.shotId);
      if (!shot) throw new Error("镜头不存在，请重新读取分镜表");
      const fields = Object.entries(action.fields);
      return { ...base, target: base.target + " · 第 " + shot.index + " 镜",
        before: fields.map(([key]) => shotLabels[key] + "：" + (shot[key] ?? "")).join("\n"),
        after: fields.map(([key, value]) => shotLabels[key] + "：" + value).join("\n"),
        references: [...new Set([...base.references, ...table.assets.filter(asset => (action.fields.description ?? shot.description).includes("@" + asset.name)).map(asset => asset.name)])],
        async apply(signal) {
          verify();
          const current = (await read(signal)).shots.find(item => item.id === shot.id);
          if (!current || fields.some(([key]) => current[key] !== shot[key])) throw new Error("镜头内容已变化，请重新预览");
          await callNode(node.id, "updateShot", { index: current.index, expectedShotId: shot.id, expectedFields: Object.fromEntries(fields.map(([key]) => [key, shot[key]])), ...action.fields }, signal);
        } };
    }
    if (action.kind === "setText" || action.kind === "setPrompt" || action.kind === "replaceSelection") {
      const range = action.kind === "replaceSelection" ? scope.textRange : undefined;
      const field = range?.field ?? (action.kind === "setText" ? "text" : "prompt");
      if (field === "text" ? node.type !== "remote-textNode" : !["remote-imageGenerationNode", "remote-videoGenerationNode", "remote-audioGenerationNode"].includes(node.type ?? "")) throw new Error("目标不支持所选文字操作");
      const before = fieldText(node, field);
      const changed = action.kind === "replaceSelection" ? action.replacement : action.kind === "setText" ? action.text : action.prompt;
      if (range && (before !== rangeBaseline || before.slice(range.start, range.end) !== range.original)) throw new Error("原选区已变化");
      const after = range ? before.slice(0, range.start) + changed + before.slice(range.end) : changed;
      return { ...base, before: range ? range.original : before, after: changed, async apply(signal) {
        verify();
        if (fieldText(node, field) !== before) throw new Error("原文已变化，请重新预览");
        await callNode(node.id, field === "text" ? "setText" : "setPrompt", { [field]: after, expectedText: before }, signal);
      } };
    }
    const media = generationTypes[action.kind];
    if (node.type !== "remote-" + media + "GenerationNode") throw new Error("节点类型与生成操作不符");
    const verifyGeneration = () => {
      const task = node.data.mediaTask;
      if (task && !["failed","cancelled"].includes(task.state) && !(task.state === "succeeded" && task.applied)) throw new Error("节点已有待确认的生成任务，请先复查");
      if (node.data.continuation?.autoCompose || node.data.videoRetakeAttempt || node.data.inpaint) throw new Error("该节点使用拼接、重拍或局部重绘，请在相应节点界面确认");
    };
    verifyGeneration();
    const quote = async (signal?: AbortSignal) => {
      const info = await callNode(node.id, "getGenerationPreview", { quote: true }, signal) as { available: boolean; modelId?: string; price?: string; references?: string[] };
      return { price: info.price, references: [...new Set(info.references ?? [])], after: info.modelId };
    };
    const settings = () => JSON.stringify([node.data.model, node.data.prompt, node.data.promptModel, node.data.ratio, node.data.size, node.data.duration, node.data.resolution,
      node.data.imageCount, node.data.other, node.data.mode, node.data.writingProduction, node.data.shotDesign, node.data.generateAudio, node.data.language, node.data.sampleRate, node.data.format, node.data.mediaTask?.taskId]);
    let originalSettings = settings();
    return { ...base, generation: true, linkedInputs: base.references, ...await quote(signal),
      async refreshGeneration(signal) {
        verify(); verifyGeneration();
        const current = settings();
        if (current === originalSettings) return;
        const next = await quote(signal);
        if (current !== settings()) throw new Error("估价时生成参数发生变化，请重新预览");
        originalSettings = current;
        return next;
      },
      async apply(signal) {
        verify(); verifyGeneration();
        if (settings() !== originalSettings) throw new Error("生成参数或任务已变化，请重新预览");
        const previousTaskId = node.data.mediaTask?.taskId ?? null;
        return { result: await callNode(node.id, action.kind, {}, signal), previousTaskId };
      } };
  }
  const context: CanvasContext = {
    id: canvasId, tools: [],
    async call(request, signal) {
      assertRevisionRequest(scope, request.name, request.args);
      if (request.name !== "proposeCanvasRevision") return canvas.call(request, signal);
      if (proposed) throw new Error("本轮已有修改预览，等待用户审阅");
      const rows: RevisionRow[] = [];
      for (const action of canvasRevisionPlan.parse(request.args).actions) {
        if (review && action.kind !== "setPrompt" && action.kind !== "updateShot") throw new Error("审片仅支持镜头和提示词修改预览");
        signal?.throwIfAborted();
        const row = await preview(action, signal);
        if (rows.some(other => other.key === row.key)) throw new Error("同一目标与操作重复，请合并后提交");
        rows.push(row);
      }
      signal?.throwIfAborted();
      proposed = true;
      show(rows.sort((a,b) => Number(a.generation) - Number(b.generation)));
      return { status: "awaitingUserReview", actions: rows.length };
    },
  };
  return context;
}
