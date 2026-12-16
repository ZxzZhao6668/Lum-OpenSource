import { onScopeDispose, ref, shallowReactive, type Ref } from "vue";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import type { BoardProject, BoardShot } from "./boardProject";
import type { DirectingMode } from "./boardDirecting";

export type WritingAction = "plan" | "prompt" | "rewrite" | "assets";
type MediaState = "pending" | "interrupted" | "failed" | "ready";
export function visibleMediaState(state: MediaState, tracking: boolean): MediaState {
  if (state === "failed" || state === "ready") return state;
  return tracking ? "pending" : "interrupted";
}
type TaskKey = "writing" | "references" | "importMedia" | "director" | "video" | "batch" | `frame:${string}`;

// 工作台持有请求和进度。镜头组件可随时卸载，只有原作品中的原镜头可以接收结果。
export function useBoardFrameJobs(project: Ref<BoardProject | null>) {
  const ai = useNodeAi("故事板分镜");
  const running = shallowReactive(new Set<AbortController>());
  // 磁盘中的 pending 可能已停止等待。只标记本次实际提交或查询的任务，包括批量生图中的当前一格。
  const tracking = shallowReactive(new Set<string>());
  async function trackMedia<T>(id: string, request: () => Promise<T>) {
    if (tracking.has(id)) throw new Error("正在查询此任务，请稍候。");
    tracking.add(id);
    try { return await request(); }
    finally { tracking.delete(id); }
  }
  let disposed = false;
  onScopeDispose(() => {
    disposed = true;
    for (const controller of running) controller.abort();
  });

  function createScope(shot: BoardShot) {
    const work = project.value!;
    const active = shallowReactive(new Map<TaskKey, AbortController>());
    const errors = shallowReactive(new Map<TaskKey, string>());
    function verify() {
      if (disposed || work !== project.value || !work.episodes.some(ep => ep.scenes.some(group => group.shots.includes(shot)))) {
        throw new Error("作品或镜头已切换，已停止后续任务");
      }
    }
    async function run(key: TaskKey, action: (signal: AbortSignal) => Promise<void>) {
      if (active.has(key) || disposed) return;
      const controller = new AbortController();
      active.set(key, controller);
      running.add(controller);
      errors.delete(key);
      try {
        verify();
        await action(controller.signal);
      } catch (error) {
        if (!disposed) errors.set(key, controller.signal.aborted ? "已停止等待，已提交的请求仍可能计费。" : error instanceof Error ? error.message : String(error));
      } finally {
        active.delete(key);
        running.delete(controller);
      }
    }
    return {
      ai, work, active, errors, verify, run, tracking, trackMedia,
      writing: ref<WritingAction>(),
      referenceNotice: ref(""), batchStatus: ref(""), stopBatch: ref(false),
      imageKey: ref(""), imageSize: ref(""), textConfig: ref<{model?: string; followDefaultModel?: boolean; codexLevel?: string}>({}),
      director: {
        mode: ref<DirectingMode>(), instructions: ref(""), scope: ref<"all" | "one" | "missing">(),
        total: ref(0), completed: ref(0), progress: ref(""), error: ref(""), message: ref(""),
      },
    };
  }
  const scopes = new WeakMap<BoardShot, ReturnType<typeof createScope>>();
  function forShot(shot: BoardShot) {
    let scope = scopes.get(shot);
    if (!scope) {
      scope = createScope(shot);
      scopes.set(shot, scope);
    }
    return scope;
  }
  return { running, forShot, tracking };
}

export type BoardShotJobs = ReturnType<ReturnType<typeof useBoardFrameJobs>["forShot"]>;
