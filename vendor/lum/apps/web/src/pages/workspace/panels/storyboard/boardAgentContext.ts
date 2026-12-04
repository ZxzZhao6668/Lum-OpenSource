import { inject, provide, ref, shallowRef, type InjectionKey } from "vue";
import type { AssetTab } from "./boardAssetCatalog";

export type BoardAgentScope =
  | { kind: "shot"; id: string; label: string; frameId?: string; episodeId?: string; sceneId?: string }
  | { kind: AssetTab; id?: string; label: string };

function createBoardAgent() {
  const visible = ref(false);
  const scope = ref<BoardAgentScope>();
  const host = shallowRef<HTMLElement>();
  const trigger = shallowRef<HTMLElement>();
  function open(target: BoardAgentScope, mount?:HTMLElement) {
    trigger.value = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    host.value = mount;
    scope.value = target;
    visible.value = true;
  }
  function follow(target: BoardAgentScope, mount?:HTMLElement) {
    if (!visible.value) return;
    host.value = mount;
    scope.value = target;
  }
  return { visible, scope, host, trigger, open, follow };
}

const boardAgentKey: InjectionKey<ReturnType<typeof createBoardAgent>> = Symbol("boardAgent");

export function provideBoardAgent() {
  const agent = createBoardAgent();
  provide(boardAgentKey, agent);
  return agent;
}

export function useBoardAgent() {
  const agent = inject(boardAgentKey);
  if (!agent) throw new Error("需要打开故事板才能使用此 Agent");
  return agent;
}
