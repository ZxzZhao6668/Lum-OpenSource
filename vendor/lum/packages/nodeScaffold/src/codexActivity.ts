import { shallowReactive } from "vue";

type Kind = "agent" | "text" | "image";
export type CodexStage = "preparing" | "connecting" | "waiting" | "reasoning" | "tool" | "writing" | "saving" | "generating" | "checking" | "delayed";
type Activity = { id: string; title: string; kind: Kind; stage: CodexStage; startedAt: number };

// 同一窗口的宿主和各节点 UMD 共享展示状态。仅保留正在运行的任务，不写入画布或会话。
const key = Symbol.for("lum.codexActivities");
const host = globalThis as typeof globalThis & { [key]?: Map<string, Activity> };
export const codexActivities = host[key] ??= shallowReactive(new Map<string, Activity>());

export function startCodexActivity(kind: Kind, title: string, options?: { id?: string; startedAt?: number }) {
  const id = options?.id ?? crypto.randomUUID();
  const startedAt = options?.startedAt ?? Date.now();
  let item: Activity = { id, kind, title, startedAt, stage: "preparing" };
  // 同一任务重复查询时由原请求维护进度，避免重复请求被拒绝时移除原进度。
  if (!codexActivities.has(id)) codexActivities.set(id, item);
  return {
    update(stage: CodexStage) {
      if (item.stage === stage || codexActivities.get(id) !== item) return;
      item = { ...item, stage };
      codexActivities.set(id, item);
    },
    finish() {
      if (codexActivities.get(id) === item) codexActivities.delete(id);
    },
  };
}
