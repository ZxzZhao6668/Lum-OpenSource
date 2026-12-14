import type { Edge, Node, XYPosition } from "@vue-flow/core";
import { remapNodeReferences } from "./canvasFiles";

export type CanvasWorkflow = { version: 1; name: string; nodes: Node[]; edges: Edge[] };
export type WorkflowInputKind = "text" | "prompt" | "image" | "audio" | "video";
const storagePrefix = "lum.canvasWorkflow.v1.";
const port = /^[\w-]{1,100}$/;
const resourceLocation = /(?:\w:[\\/]|\\\\|(?:file|https?|ftp|s3|blob|data):|(?:^|[^\w])(?:~|\.\.?|assets|virtualStages)[\\/]|(?:^|[\s"'(（【\[=：:])\/[\w\p{L}.~-])/iu;
const fileName = /(?<=[\p{L}\p{N}_-])\.(?:jpe?g|png|webp|gif|avif|svg|bmp|tiff?|mp4|webm|mov|mkv|m4[av]|mp3|wav|ogg|flac|aac|md|txt|json|ya?ml|pem|env)(?!\w)|[\\/][\p{L}\p{N}._-]{1,200}\.[a-z][a-z0-9]{0,10}(?!\w)/iu;
const credentialField = /(?:authorization|cookie|credential|(?:api|access|private|secret)[-_ ]?key|(?:access|refresh|session|auth)[-_ ]?token|signature|password|secret|token|密码|密钥|令牌|授权码)["']?\s*[:=：]/i;
const credentialValue = /(?:\bBearer\s+[a-z\d+/_.=-]{8,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?<![a-z\d])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-)[a-z\d_-]{8,}|(?:AKIA|ASIA)[A-Z\d]{16}|AIza[\w-]{35}|eyJ[\w-]{8,}\.[\w-]+\.[\w-]+)/i;

function safeText(value: unknown, limit: number) {
  if (typeof value !== "string" || value.length > limit) return "";
  const text = value.normalize("NFKC");
  if (resourceLocation.test(text) || fileName.test(text) || credentialField.test(text) || credentialValue.test(text)) return "";
  for (const match of text.matchAll(/\bBasic\s+([a-z\d+/]+={0,2})/gi)) {
    try { if (atob(match[1]!).includes(":")) return ""; } catch { /* “Basic lighting” 等普通文字保留。 */ }
  }
  return value;
}

export function workflowInputs(node: Node): WorkflowInputKind[] {
  if (node.type === "remote-textNode") return ["text", ...(node.data?.prompt ? ["prompt" as const] : [])];
  for (const kind of ["image", "audio", "video"] as const) {
    if (node.type === `remote-${kind}Node`) return [kind];
    if (node.type === `remote-${kind}GenerationNode` && node.data?.mediaImported === true) {
      return node.data.prompt ? [kind, "prompt"] : [kind];
    }
  }
  return node.type?.endsWith("GenerationNode") ? ["prompt"] : [];
}

function referenceList(value: unknown, incoming: Edge[]) {
  if (!Array.isArray(value)) return [];
  const valid = new Set(incoming.map(edge => encodeURIComponent(JSON.stringify([edge.source, edge.sourceHandle]))));
  return value.filter((id): id is string => typeof id === "string" && valid.has(id));
}

function generationData(node: Node, incoming: Edge[], allIncoming: Edge[]) {
  const source = node.data ?? {};
  const data: Record<string, unknown> = {};
  if (node.type !== "remote-textNode" && !node.type?.endsWith("GenerationNode")) return data;
  if (source.mediaImported === true && node.type?.endsWith("GenerationNode")) data.mediaImported = true;
  // 用户可改写提示词；跨选区的旧参考编号不能指向另一个素材。
  const prompt = safeText(source.prompt, 60000);
  if (prompt && (allIncoming.length === incoming.length || !/\{\{ref\s+\d+\}\}/.test(prompt))) data.prompt = prompt;
  for (const key of ["size", "ratio", "resolution", "mode", "language", "format"]) {
    const value = safeText(source[key], 80);
    if (value && /^[\w\p{L}.: ×-]+$/u.test(value)) data[key] = value;
  }
  for (const key of ["duration", "sampleRate"]) if (Number.isFinite(source[key]) && source[key] > 0) data[key] = source[key];
  for (const key of ["generateAudio", "followDefaultModel", "promptReferenceSelection"]) if (typeof source[key] === "boolean") data[key] = source[key];
  if (typeof source.model === "string") {
    try {
      const model = JSON.parse(source.model);
      if (Array.isArray(model) && model.length === 2 && model.every(id => typeof id === "string" && /^[\w.:-]+(?:\/[\w.:-]+)*$/.test(id) && safeText(id, 200))) data.model = JSON.stringify(model);
    } catch { /* 仅保留可在模型选择器中重新解析的供应商与模型 ID。 */ }
  }
  if (source.identityReferences) data.identityReferences = referenceList(source.identityReferences, incoming);
  if (source.referenceOrder && typeof source.referenceOrder === "object") {
    data.referenceOrder = Object.fromEntries([...new Set(incoming.map(edge => edge.targetHandle).filter((id): id is string => !!id && port.test(id)))]
      .map(handle => [handle, referenceList(source.referenceOrder[handle], incoming.filter(edge => edge.targetHandle === handle))]));
  }
  if (source.shotDesign && typeof source.shotDesign === "object") {
    const preset = (object: Record<string, unknown> | undefined, keys: string[]) => Object.fromEntries(keys.flatMap(key => {
      const value = object?.[key];
      return typeof value === "string" && /^[\w-]{1,80}$/.test(value) && safeText(value, 80) ? [[key, value]] : [];
    }));
    data.shotDesign = { ...preset(source.shotDesign, ["style", "palette", "composition", "rhythm"]),
      camera: preset(source.shotDesign.camera, ["body", "lens", "focal", "aperture"]) };
  }
  return data;
}

/** Store only graph structure, replaceable text and known generation controls. Plugin runtime data stays on its source canvas. */
export function prepareCanvasWorkflow(name: string, nodes: Node[], edges: Edge[]): CanvasWorkflow {
  if (!nodes.length || new Set(nodes.map(node => node.id)).size !== nodes.length) throw new Error("工作流选区无效");
  const ids = new Map(nodes.map((node, index) => [node.id, "n" + (index + 1)]));
  const internal = edges.filter(edge => ids.has(edge.source) && ids.has(edge.target));
  const cleanNodes: Node[] = nodes.map(node => {
    if (!node.type || !/^(?:canvasGroup|remote-[\w-]+)$/.test(node.type) || !safeText(node.type, 160) || !Number.isFinite(node.position.x) || !Number.isFinite(node.position.y)) throw new Error("工作流节点类型或位置无效");
    const style = typeof node.style === "object" ? node.style : {};
    const sizes = Object.fromEntries(["width", "height"].filter(key => /^(?:\d+(?:\.\d+)?)(?:px)?$/.test(String(style?.[key]))).map(key => [key, style?.[key]]));
    if (node.type === "canvasGroup") {
      if (/^#[\da-f]{6}$/i.test(String(style?.["--groupColor"]))) sizes["--groupColor"] = style?.["--groupColor"];
      if (/^\d{1,3}%$/.test(String(style?.["--groupOpacity"]))) sizes["--groupOpacity"] = style?.["--groupOpacity"];
    }
    const allIncoming = edges.filter(edge => edge.target === node.id);
    const data = generationData(node, allIncoming.filter(edge => ids.has(edge.source)), allIncoming);
    const copy: Node = { id: ids.get(node.id)!, type: node.type, position: { x: node.position.x, y: node.position.y },
      parentNode: ids.get(node.parentNode ?? ""), style: sizes, ...(node.type === "canvasGroup" && { connectable: false, expandParent: false }),
      data: { ...data, label: safeText(node.data?.label, 160) || (node.type === "canvasGroup" ? "分组" : "节点") } };
    remapNodeReferences(copy, ids);
    return copy;
  });
  return { version: 1, name, nodes: cleanNodes, edges: internal.map((edge, index) => {
    if ([edge.sourceHandle, edge.targetHandle].some(handle => handle != null && (!port.test(handle) || !safeText(handle, 100)))) throw new Error("工作流连线端口不适合保存，请检查节点插件");
    return { id: "e" + (index + 1), source: ids.get(edge.source)!, target: ids.get(edge.target)!,
      sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle };
  }) };
}

export function cloneCanvasGraph(nodes: Node[], edges: Edge[], position: XYPosition) {
  const ids = new Map(nodes.map(node => [node.id, crypto.randomUUID()]));
  const roots = nodes.filter(node => !node.parentNode);
  const left = Math.min(...roots.map(node => node.position.x)), top = Math.min(...roots.map(node => node.position.y));
  const copies = nodes.map(original => {
    const node: Node = JSON.parse(JSON.stringify(original));
    remapNodeReferences(node, ids);
    return { ...node, id: ids.get(node.id)!, parentNode: ids.get(node.parentNode ?? ""), selected: true,
      position: node.parentNode ? node.position : { x: position.x + node.position.x - left, y: position.y + node.position.y - top } };
  });
  return { nodes: copies, edges: edges.map(edge => ({ ...edge, id: crypto.randomUUID(), source: ids.get(edge.source)!, target: ids.get(edge.target)! })) };
}

// 每个模板有独立记录，同名模板和同时打开的画布不会互相覆盖。
export function saveCanvasWorkflow(workflow: CanvasWorkflow) {
  const name = workflow.name.trim();
  if (!name || name.length > 100) throw new Error("请输入 1 至 100 字的工作流名称");
  if (!safeText(name, 100)) throw new Error("工作流名称含文件路径或凭据信息，请换一个名称");
  localStorage.setItem(storagePrefix + crypto.randomUUID(), JSON.stringify(prepareCanvasWorkflow(name, workflow.nodes, workflow.edges)));
}

export function listCanvasWorkflows() {
  return Object.keys(localStorage).filter(key => key.startsWith(storagePrefix)).map(key => {
    const original = localStorage.getItem(key)!;
    const saved = JSON.parse(original);
    if (saved?.version !== 1 || typeof saved.name !== "string" || !Array.isArray(saved.nodes) || !Array.isArray(saved.edges)) throw new Error("保存的工作流格式无效");
    const workflow = prepareCanvasWorkflow(safeText(saved.name, 100) || "未命名工作流", saved.nodes, saved.edges);
    const cleaned = JSON.stringify(workflow);
    if (original !== cleaned) localStorage.setItem(key, cleaned);
    return { key, workflow };
  }).sort((a, b) => a.workflow.name.localeCompare(b.workflow.name, "zh-CN"));
}
