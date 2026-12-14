import { computed, ref, watch } from "vue";
import type { GraphNode } from "@vue-flow/core";
import type { NodeGenerationTask } from "@lum/node-shared/useNodeGeneration";
import { nodeTitle, type RevisionCanvas } from "./canvasRevision";

type Media = NodeGenerationTask["mediaType"];
type State = "running" | "succeeded" | "failed" | "recovery";
type Status = {
  status: "running" | "succeeded" | "failed" | "idle";
  task?: Pick<NodeGenerationTask, "taskId" | "state" | "resumable">;
  outputs?: Record<string, { value?: { url?: string } }>;
  error?: unknown;
};
type RecordItem = {
  nodeId: string; media: Media; taskId?: string; batchId?: string;
  starting?: { node: GraphNode; previous?: string; expires: number };
  state: State; note?: string; path?: string; next: number;
};
export type CodexTask = Pick<RecordItem, "nodeId" | "media" | "taskId" | "state" | "note" | "path"> & {
  title: string; directory: string;
};
export const taskStates = { running: "进行中", succeeded: "成功", failed: "失败", recovery: "待恢复" };
export const taskMedia = { image: "图片", video: "视频", audio: "音频" };
const storagePrefix = "lum.canvasAgent.tasks.v1.";
const idPattern = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const isId = (id: unknown): id is string => typeof id === "string" && idPattern.test(id);
const isNodeId = (id: unknown): id is string => typeof id === "string" && (isId(id) ||
  /^writing-[a-f0-9]{32}$/i.test(id) || /^(?!sk[-_]|token|api[-_]?key|AKIA|gh[pousr]_)[\w-]{1,32}$/i.test(id));
const maxTasks = 128;

function restore(key: string): RecordItem[] {
  try {
    const list = JSON.parse(localStorage.getItem(storagePrefix + key) ?? "[]");
    if (!Array.isArray(list)) return [];
    return list.slice(0, maxTasks).flatMap(item => {
      if (!Array.isArray(item)) return [];
      const [nodeId, media, taskId, batchId] = item;
      if (!isNodeId(nodeId) || (media !== "image" && media !== "video" && media !== "audio") || !isId(taskId)) return [];
      return [{ nodeId, media, taskId, batchId: isId(batchId) ? batchId : undefined, state: "recovery", note: "正在核对原任务", next: 0 }];
    });
  } catch { return []; }
}

// 供应商报错可能包含请求正文、临时链接或凭据。只摘录可识别的原因。
function failureNote(value: unknown) {
  const text = typeof value === "string" ? value.slice(0, 500) : "";
  if (/取消|cancel/i.test(text)) return "任务已取消";
  if (/余额|额度|quota|insufficient/i.test(text)) return "可用额度不足";
  if (/鉴权|凭据|密钥|权限|401|403|unauthorized/i.test(text)) return "请检查模型权限与凭据";
  if (/审核|违规|moderation|safety/i.test(text)) return "请核对内容审核结果";
  if (/超时|网络|timeout|network/i.test(text)) return "网络中断或请求超时";
  if (/频率|限流|429|rate limit/i.test(text)) return "请求频率受限";
  if (/保存|写入|磁盘/.test(text)) return "保存结果时遇到问题";
  return "请在原节点查看错误详情";
}

function progressNote(task?: NodeGenerationTask) {
  if (!task) return "等待任务号";
  if (task.state === "succeeded") return "正在保存结果";
  switch (task.generationProgress?.stage) {
    case "uploading": return "正在上传参考素材";
    case "submitting": return "正在提交请求";
    case "accepted": return "供应商已接单";
  }
}

function ownedTask(node: GraphNode | undefined, row: RecordItem, directory: string, canvasId: string) {
  const task = node?.data.mediaTask as NodeGenerationTask | undefined;
  if (task && isId(task.taskId) && task.directory === directory && task.canvasPath === canvasId &&
    task.nodeId === row.nodeId && task.mediaType === row.media && node?.type === `remote-${row.media}GenerationNode`) return task;
}

function outputPath(row: RecordItem, node: GraphNode, reported: unknown) {
  // 服务端生成文件名包含本地任务号。节点复用时 outputs 可能仍是上一次的文件。
  if (!row.taskId) return;
  const prefix = `assets/${row.nodeId}/${row.media}${row.taskId.replaceAll("-", "")}`;
  const valid = (path: unknown): path is string => typeof path === "string" && path.startsWith(prefix)
    && /^\d{1,4}\.[a-z0-9]{2,5}$/i.test(path.slice(prefix.length));
  const current = node.data.outputs?.[row.media]?.value?.url;
  if (reported === current && valid(current)) return current;
  // 多图分次提交时，节点主输出可能指向第一张，按本次任务号在同一批候选中核对。
  const batch = node.data.imageBatch;
  if (row.batchId && row.batchId === batch?.id && Array.isArray(batch.slots)) {
    for (const slot of batch.slots.slice(0, 4)) if (valid(slot?.file?.url)) return slot.file.url as string;
  }
}

export function useCodexTasks(options: {
  canvas: () => RevisionCanvas | undefined; key: () => string | undefined; active: () => boolean;
}) {
  const records = ref<RecordItem[]>([]);
  const scope = computed(() => {
    const key = options.key();
    if (!key) return;
    const [directory, canvasId, file] = JSON.parse(key) as string[];
    const canvas = options.canvas();
    if (directory && file && canvas && canvas.id === canvasId) return { key, directory, canvasId, canvas };
  });
  const nodes = computed(() => {
    if (!scope.value || !records.value.length) return;
    try { return new Map(scope.value.canvas.revisionGraph().nodes.map(node => [node.id, node])); }
    catch { return; } // 切换画布时旧上下文已失效。
  });
  watch(options.key, key => { records.value = key ? restore(key) : []; }, { immediate: true, flush: "sync" });

  function persist() {
    const key = options.key();
    if (!key) return;
    const ids = records.value.filter(row => row.taskId).map(row => [row.nodeId, row.media, row.taskId, row.batchId]);
    try { localStorage.setItem(storagePrefix + key, JSON.stringify(ids)); } catch { /* 禁用本地存储时仅在本页跟踪。 */ }
  }

  function track(nodeId: string, result?: unknown, previousTaskId?: string | null) {
    if (!scope.value || !isNodeId(nodeId)) return;
    let node: GraphNode | undefined;
    try { node = scope.value.canvas.revisionGraph().nodes.find(item => item.id === nodeId); } catch { return; }
    const media = (Object.keys(taskMedia) as Media[]).find(type => node?.type === `remote-${type}GenerationNode`);
    if (!node || !media) return;
    const receipt = (result as { taskId?: unknown } | undefined)?.taskId;
    const taskId = isId(receipt) && receipt !== previousTaskId ? receipt : undefined;
    const prior = node.data.mediaTask;
    const previous = previousTaskId === undefined && (prior?.applied || ["failed", "cancelled"].includes(prior?.state))
      ? prior.taskId : previousTaskId;
    const starting = taskId ? undefined : { node, previous: previous ?? undefined, expires: Date.now() + 30000 };
    const row: RecordItem = { nodeId, media, taskId, starting, state: "running", next: 0 };
    records.value = [row, ...records.value.filter(item => item.nodeId !== nodeId)].slice(0, maxTasks);
    persist();
  }

  // 工具返回 generating 时节点可能还在读取工作区，旧任务号和结果都不能归给本轮。
  watch(() => records.value.map(row => {
    const node = nodes.value?.get(row.nodeId);
    const task = scope.value && ownedTask(node, row, scope.value.directory, scope.value.canvasId);
    return { row, node, task, id: task?.taskId, state: task?.state, applied: task?.applied };
  }), (items, previous) => {
    const prior = new Map(previous?.map(item => [item.row, item]));
    let changed = false;
    for (const { row, node, task, id } of items) {
      if (!task || !id || !node) continue;
      const batch = (task.recoveryData as { batchId?: unknown } | undefined)?.batchId;
      const batchId = row.media === "image" && isId(batch) && node.data.imageBatch?.id === batch ? batch : undefined;
      const first = row.starting && row.starting.node === node && row.starting.expires >= Date.now() && id !== row.starting.previous;
      if (first || (row.state === "running" && batchId && batchId === row.batchId && id !== row.taskId)) {
        Object.assign(row, { taskId: id, batchId, starting: undefined, next: 0 });
        changed = true;
      }
      const old = prior.get(row);
      if (id === row.taskId && (old?.node !== node || old.id !== id || old.state !== task.state || old.applied !== task.applied)) {
        row.next = 0;
      }
    }
    if (changed) persist();
  }, { immediate: true, flush: "sync" });

  async function refresh(row: RecordItem, context: NonNullable<typeof scope.value>, signal: AbortSignal) {
    const node = nodes.value?.get(row.nodeId);
    const { canvas, directory, canvasId } = context;
    const taskId = row.taskId;
    const current = () => !signal.aborted && scope.value === context && records.value.includes(row)
      && nodes.value?.get(row.nodeId) === node && row.taskId === taskId;
    const recover = (note: string, retry = false) => Object.assign(row, {
      state: "recovery", note, next: retry ? Date.now() + 20000 : Infinity,
    });
    row.next = Date.now() + 5000;
    if (!node || (row.starting && (row.starting.node !== node || row.starting.expires < Date.now()))) {
      row.starting = undefined;
      return recover("未找到原节点或任务号，请核对原任务");
    }
    if (taskId && ownedTask(node, row, directory, canvasId)?.taskId !== taskId) return recover("节点已切换任务，请核对原任务");
    try {
      const status = await canvas.call({ name: "nodeTools", args: { nodeId: row.nodeId, name: "node:getGenerationStatus", args: {} } },
        AbortSignal.any([signal, AbortSignal.timeout(8000)])) as Status;
      if (!current()) return;
      if (!taskId) {
        if (status.status === "failed") Object.assign(row, { state: "failed", starting: undefined, note: failureNote(status.error), next: Infinity });
        return;
      }
      const task = ownedTask(node, row, directory, canvasId);
      if (task?.taskId !== taskId || status.task?.taskId !== taskId) return recover("任务号不一致，请核对原任务");
      if (status.status === "running" && task.state !== "interrupted") {
        row.state = "running";
        row.note = undefined;
      } else if (task.state === "failed" || task.state === "cancelled") {
        row.state = "failed";
        row.note = task.state === "cancelled" ? "任务已取消" : failureNote(status.error);
        row.next = Infinity;
      } else if (row.batchId && status.status === "failed" && task.state === "succeeded" && task.applied) {
        row.state = "failed";
        row.note = "部分候选图未生成，请在原节点核对";
        row.next = Infinity;
      } else if (task.state === "succeeded" && task.applied && (status.status === "succeeded" || status.status === "idle")) {
        row.path = outputPath(row, node, status.outputs?.[row.media]?.value?.url);
        if (!row.path) return recover("原输出已更换或无法确认");
        row.state = "succeeded";
        row.note = undefined;
        row.next = Infinity;
      } else {
        recover(task.resumable === false ? "结果未知，请先向供应商核实" : status.error ? failureNote(status.error) : "请在原节点核对任务", task.resumable !== false);
      }
    } catch { if (current()) recover("暂时无法查询，请检查节点及工具权限", true); }
  }

  watch([scope, options.active, () => records.value.some(row => row.next < Infinity)], ([context, active, pending], _, cleanup) => {
    if (!context || !active || !pending) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    cleanup(() => { clearTimeout(timer); controller.abort(); });
    async function poll() {
      if (!document.hidden) {
        const due = records.value.filter(row => row.next <= Date.now()).sort((a, b) => a.next - b.next).slice(0, 4);
        await Promise.all(due.map(row => refresh(row, context!, controller.signal)));
      }
      if (!controller.signal.aborted) timer = setTimeout(poll, 1200);
    }
    timer = setTimeout(poll, 250);
  }, { immediate: true, flush: "sync" });

  const tasks = computed<CodexTask[]>(() => {
    const context = scope.value;
    if (!context || !options.active()) return [];
    return records.value.map(row => {
      const { nodeId, taskId, media } = row;
      const node = nodes.value?.get(nodeId);
      const task = ownedTask(node, row, context.directory, context.canvasId);
      const changed = !node || (taskId && task?.taskId !== taskId) || (row.state === "succeeded" &&
        (!task?.applied || task.state !== "succeeded" || outputPath(row, node, row.path) !== row.path));
      const note = row.state === "running" ? progressNote(taskId ? task : undefined) : row.note;
      return { nodeId, taskId, media, directory: context.directory, title: node && !changed ? nodeTitle(node).slice(0, 60) : nodeId,
        state: changed ? "recovery" : row.state, note: changed ? "原节点、任务或输出已变化，请核对" : note,
        path: !changed && row.state === "succeeded" ? row.path : undefined };
    });
  });

  function summary() {
    return tasks.value.slice(0, 10).map(item => [
      taskMedia[item.media], item.nodeId, item.taskId, taskStates[item.state], item.note, item.path,
    ].filter(Boolean).join(" · ")).join("\n");
  }
  return { tasks, track, summary };
}
