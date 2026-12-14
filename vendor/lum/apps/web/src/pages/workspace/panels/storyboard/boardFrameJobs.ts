import { onScopeDispose, shallowReactive } from "vue";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";

// 生命周期跟随故事板工作台，切换镜头或关闭预览不会中断风格化取图。
export function useBoardFrameJobs() {
  const ai = useNodeAi();
  const lifetime = new AbortController();
  const running = shallowReactive(new Set<string>());
  const errors = shallowReactive(new Map<string, string>());
  onScopeDispose(() => lifetime.abort());

  async function run(key: string, work: (signal: AbortSignal) => Promise<void>) {
    if (running.has(key) || lifetime.signal.aborted) return;
    running.add(key);
    errors.delete(key);
    try {
      await work(lifetime.signal);
    } catch (error) {
      if (!lifetime.signal.aborted) errors.set(key, error instanceof Error ? error.message : String(error));
    } finally {
      running.delete(key);
    }
  }
  return { ai, running, errors, run };
}
