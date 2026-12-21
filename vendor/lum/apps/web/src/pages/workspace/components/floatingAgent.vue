<template>
  <teleport to="body">
    <transition enterActiveClass="lumAgentEnterActive" enterFromClass="lumAgentEnterFrom" leaveActiveClass="lumAgentLeaveActive" leaveToClass="lumAgentLeaveTo">
    <aside
      v-bind="$attrs"
      v-show="visible"
      id="agentPanel"
      class="floatingAgent"
      :class="{ docked, studioAgent: studio, shortPanel: height < 240, dragging: interaction?.mode === 'move' }"
      :style="panelStyle"
      aria-label="AI 对话"
      @pointerdown="startMenuMove"
      @pointermove="moveInteraction"
      @pointerup="stopInteraction"
      @pointercancel="stopInteraction"
      @lostpointercapture="stopInteraction">
      <div
        v-for="handle in resizeHandles"
        :key="handle.edge"
        class="resizeHandle"
        :class="handle.edge"
        role="separator"
        :aria-label="handle.label"
        :aria-orientation="handle.edge === 'bottom' ? 'horizontal' : 'vertical'"
        :aria-valuemin="Math.min(resizeMinimum(handle.edge), resizeLimit(handle.edge))"
        :aria-valuemax="resizeLimit(handle.edge)"
        :aria-valuenow="handle.edge === 'bottom' ? height : width"
        tabindex="0"
        @pointerdown.stop="startInteraction($event, handle.edge)"
        @keydown="resizeWithKeyboard($event, handle.edge)" />
      <agent
        v-for="scope in agentScopes"
        :key="scope.key"
        :ref="view => bindAgent(scope.key, view)"
        :modelValue="visible && scope.key === activeKey"
        :suspended="scope.key !== activeKey"
        :canvasId="scope.codexCanvasId || (studio ? undefined : canvasId)"
        :codexCanvasId="scope.codexCanvasId"
        :preferredModel="studio && !scope.codexCanvasId ? undefined : preferredModel"
        @update:modelValue="visible = $event"
        @selectModel="chooseModel">
        <template #menuActions>
          <el-button
            text
            circle
            :aria-label="docked ? '切换为悬浮' : '停靠到右侧'"
            :title="docked ? '切换为悬浮' : '停靠到右侧'"
            @click="docked = !docked">
            <icon-app-window-bottom-right v-if="docked" :size="17" aria-hidden="true" />
            <icon-layout-sidebar-right v-else :size="17" aria-hidden="true" />
          </el-button>
        </template>
      </agent>
    </aside>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, provide, reactive, ref, shallowReactive, shallowRef, watch, type ComponentPublicInstance } from "vue";
import { IconLayoutSidebarRight, IconAppWindowBottomRight } from "@tabler/icons-vue";
import agent from "@/components/agent/index.vue";
import { codexTextModels } from "@/stores/settings";
import { isCanvasCodex } from "@/components/agent/canvasCodex";
import { useWorkspaceStore } from "@/stores/workspace";

const visible = defineModel<boolean>({ default: false });
const props = defineProps<{ canvasId?: string; balanceVisible?: boolean; hasHostProjectTools?: boolean; studio?: boolean }>();
const emit = defineEmits<{ resize: [size: { width: number; docked: boolean; gutter: number }] }>();
const workspace = useWorkspaceStore();
// 只保留本次工作区的未发送内容，不让旧画布的工具继续运行。
provide("codexDrafts", new Map());
const preferenceKey = computed(() => workspace.project?.directory && props.canvasId
  ? "lum.canvasAgent.model." + JSON.stringify([workspace.project.directory, props.canvasId]) : undefined);
const savedModel = ref("");
const preferredModel = computed(() => savedModel.value || (preferenceKey.value && codexTextModels.value.find(model => model.isDefault)?.value) || "");
watch(preferenceKey, key => {
  try { savedModel.value = key ? localStorage.getItem(key) ?? "" : ""; }
  catch { savedModel.value = ""; }
}, { immediate: true, flush: "sync" });
function chooseModel(value: string) {
  if (props.studio || !preferenceKey.value) return;
  savedModel.value = value;
  try { localStorage.setItem(preferenceKey.value, value); } catch { /* Keep this tab's choice when storage is unavailable. */ }
}
// 面板切换只改变前台。移除画布会话会触发 stopProject，必须保留到实际切换画布或模型时。
const codexKey = computed(() => isCanvasCodex(preferredModel.value) ? preferenceKey.value : undefined);
const activeKey = computed(() => props.studio ? "project" : codexKey.value ?? "project");
const agentScopes = computed(() => [
  { key: "project", codexCanvasId: undefined },
  ...(codexKey.value ? [{ key: codexKey.value, codexCanvasId: props.canvasId }] : []),
]);
const agentViews = shallowReactive(new Map<string, InstanceType<typeof agent>>());
function bindAgent(key: string, view: Element | ComponentPublicInstance | null) {
  if (view) agentViews.set(key, view as InstanceType<typeof agent>);
  else agentViews.delete(key);
}
const agentView = computed(() => agentViews.get(activeKey.value));
defineExpose({ getSelectedModel: () => agentView.value?.getSelectedModel(),
  openFeedbackAgent: async () => {
    if (!agentView.value) throw new Error("总 Agent 面板尚未就绪");
    await agentView.value.openFeedbackAgent();
  },
  addNodeMention: (mention: import("@lum/server/agent/types").AgentMention) => agentView.value?.addNodeMention(mention) ?? Promise.resolve(false),
});
const docked = ref(false);
const viewport = reactive({ width: window.innerWidth, height: window.innerHeight });
const compact = computed(() => viewport.width <= 760);
const gap = computed(() => compact.value ? 8 : 15);
const compactBounds = reactive({ top: 8, bottom: viewport.height - 8 });
const railWidth = computed(() => Math.min(172, Math.max(94, viewport.width * 0.29)));
const leftLimit = computed(() => compact.value ? railWidth.value : Math.min(390, viewport.width * 0.44));
const bottomLimit = computed(() => {
  if (compact.value) return compactBounds.bottom;
  // 拉宽悬浮面板时保持底部工具栏可点，不改变画布视口。
  return viewport.height - (!props.studio && !docked.value ? 58 : gap.value);
});
const maxWidth = computed(() => {
  if (docked.value && !compact.value) return viewport.width * 0.45;
  return Math.max(0, viewport.width - leftLimit.value - (docked.value ? 0 : gap.value));
});
const initialWidth = 420;
const preferredWidth = ref(initialWidth);
const width = computed(() => Math.min(preferredWidth.value, maxWidth.value));
const preferredHeight = ref<number>();
const height = computed(() => {
  if (docked.value && !compact.value) return Math.max(0, viewport.height - topLimit.value);
  const available = Math.max(0, bottomLimit.value - topLimit.value);
  return docked.value ? available : Math.min(preferredHeight.value ?? (props.studio ? available : viewport.height * 0.88), available);
});
const resizeHandles = computed(
  () =>
    [
      { edge: "left", label: "从左侧调整对话宽度" },
      ...(docked.value
        ? []
        : [
            { edge: "right", label: "从右侧调整对话宽度" },
            { edge: "bottom", label: "从下方调整对话高度" },
          ]),
    ] as { edge: ResizeEdge; label: string }[]
);
const right = ref(15);
const bottom = ref(15);
const left = computed(() => Math.max(leftLimit.value, Math.min(viewport.width - width.value - right.value, viewport.width - gap.value - width.value)));
const panelLeft = computed(() => docked.value ? viewport.width - width.value : left.value);
const topLimit = computed(() => {
  if (compact.value) return compactBounds.top;
  if (props.studio && !props.balanceVisible) return viewport.width <= 880 ? 102 : 60;
  if (props.hasHostProjectTools) return props.balanceVisible ? 104 : 54;
  // The right-aligned balance cards can include a horizontal scrollbar.
  if (props.balanceVisible) return 64;
  // Leave the centered tabs reachable when the panel extends into the middle of the window.
  const center = viewport.width / 2;
  if (panelLeft.value < center + 170 && panelLeft.value + width.value > center - 170) return 56;
  return docked.value ? 0 : gap.value;
});
const top = computed(() => Math.max(topLimit.value, Math.min(viewport.height - height.value - bottom.value, bottomLimit.value - height.value)));
const panelStyle = computed(() => ({
  left: `${panelLeft.value}px`,
  top: `${docked.value ? topLimit.value : top.value}px`,
  width: `${width.value}px`,
  height: `${height.value}px`,
}));
const interaction = shallowRef<{
  mode: "move" | ResizeEdge;
  pointerId: number;
  element: HTMLElement;
  x: number;
  y: number;
  left: number;
  top: number;
  right: number;
  width: number;
  height: number;
}>();
type ResizeEdge = "left" | "right" | "bottom";

function movePanel(x: number, y: number) {
  right.value = viewport.width - width.value - Math.max(leftLimit.value, Math.min(x, viewport.width - gap.value - width.value));
  bottom.value = viewport.height - height.value - Math.max(topLimit.value, Math.min(y, bottomLimit.value - height.value));
}

function resizeAnchor(edge: ResizeEdge) {
  if (docked.value) return viewport.width;
  return edge === "left" ? left.value + width.value : edge === "right" ? left.value : top.value;
}

function resizeLimit(edge: ResizeEdge, anchor = resizeAnchor(edge)) {
  if (edge === "left") return Math.max(0, Math.min(maxWidth.value, anchor - leftLimit.value));
  return Math.max(0, (edge === "right" ? viewport.width - gap.value : bottomLimit.value) - anchor);
}

function resizeMinimum(edge: ResizeEdge) {
  if (edge === "bottom") return compact.value ? 128 : 240;
  return compact.value ? 208 : 320;
}

function resizePanel(edge: ResizeEdge, value: number, anchor = resizeAnchor(edge)) {
  const x = left.value;
  const y = top.value;
  const limit = resizeLimit(edge, anchor);
  const size = Math.min(limit, Math.max(Math.min(resizeMinimum(edge), limit), value));
  if (edge === "bottom") preferredHeight.value = size;
  else preferredWidth.value = size;
  if (!docked.value) movePanel(edge === "left" ? anchor - width.value : edge === "right" ? anchor : x, edge === "bottom" ? anchor : y);
}

function resizeWithKeyboard(event: KeyboardEvent, edge: ResizeEdge) {
  const keys = edge === "bottom" ? ["ArrowUp", "ArrowDown"] : ["ArrowLeft", "ArrowRight"];
  const direction = keys.indexOf(event.key);
  if (direction < 0) return;
  event.preventDefault();
  const delta = (direction === 0 ? -16 : 16) * (edge === "left" ? -1 : 1);
  resizePanel(edge, (edge === "bottom" ? height.value : width.value) + delta);
}

function startMenuMove(event: PointerEvent) {
  const target = event.target as HTMLElement;
  if (!target.closest(".agentMenu") || target.closest("button, input, textarea, select, a, [contenteditable], .el-input, .conversationTitle")) return;
  startInteraction(event, "move");
}

function startInteraction(event: PointerEvent, mode: "move" | ResizeEdge) {
  if (event.button !== 0 || interaction.value || (docked.value && mode !== "left")) return;
  event.preventDefault();
  const element = event.currentTarget as HTMLElement;
  element.setPointerCapture(event.pointerId);
  interaction.value = {
    mode,
    pointerId: event.pointerId,
    element,
    x: event.clientX,
    y: event.clientY,
    left: left.value,
    top: top.value,
    right: docked.value ? viewport.width : left.value + width.value,
    width: width.value,
    height: height.value,
  };
}

function moveInteraction(event: PointerEvent) {
  const current = interaction.value;
  if (!current || current.pointerId !== event.pointerId) return;
  if (current.mode === "move") movePanel(current.left + event.clientX - current.x, current.top + event.clientY - current.y);
  else if (current.mode === "left") resizePanel("left", current.width + current.x - event.clientX, current.right);
  else if (current.mode === "right") resizePanel("right", current.width + event.clientX - current.x, current.left);
  else resizePanel("bottom", current.height + event.clientY - current.y, current.top);
}

function stopInteraction(event?: PointerEvent) {
  const current = interaction.value;
  if (event && current?.pointerId !== event.pointerId) return;
  interaction.value = undefined;
  if (current?.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
  if (current?.element === document.activeElement) current.element.blur();
}

function resizeViewport() {
  stopInteraction();
  viewport.width = window.innerWidth;
  viewport.height = window.innerHeight;
}

watch([visible, docked], () => stopInteraction());

watch([visible, compact], ([open, narrow], _, onCleanup) => {
  if (!open || !narrow) return;
  const workspacePage = document.querySelector<HTMLElement>(".workspacePage");
  if (!workspacePage) return;
  const workspace = workspacePage;

  const topControls = ".panelSwitcher, .canvasMenuPanel, .workspacePage > .workspaceMenu";
  const bottomControls = ".bottomTools, .canvasControlsPanel, .canvasViewportHint";
  const tracked = new Set<Element>();
  let frame = 0;
  const resizeObserver = new ResizeObserver(scheduleMeasure);
  const mutations = new MutationObserver(scheduleMeasure);
  mutations.observe(workspace, { childList: true, subtree: true });

  function scheduleMeasure() {
    if (!frame) frame = requestAnimationFrame(measure);
  }

  function measure() {
    frame = 0;
    const controls = new Set(workspace.querySelectorAll(`${topControls}, ${bottomControls}, .balanceMenuPanel`));
    for (const control of tracked) {
      if (controls.has(control)) continue;
      resizeObserver.unobserve(control);
      tracked.delete(control);
    }
    let top = gap.value;
    let bottom = viewport.height - gap.value;
    for (const control of controls) {
      if (!tracked.has(control)) {
        resizeObserver.observe(control);
        tracked.add(control);
      }
      if (getComputedStyle(control).visibility === "hidden") continue;
      const rect = control.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      if (control.matches(topControls) || (control.matches(".balanceMenuPanel") && rect.top < viewport.height / 2)) {
        top = Math.max(top, rect.bottom + gap.value);
      } else {
        bottom = Math.min(bottom, rect.top - gap.value);
      }
    }
    compactBounds.top = top;
    compactBounds.bottom = Math.max(top, bottom);
    workspace.style.setProperty("--agentRailWidth", `${railWidth.value}px`);
    workspace.style.setProperty("--agentRailTop", `${top}px`);
    workspace.style.setProperty("--agentRailBottom", `${viewport.height - compactBounds.bottom}px`);
  }

  workspace.dataset.agentCompact = "";
  measure();
  const stopResize = watch(() => [viewport.width, viewport.height], scheduleMeasure);
  onCleanup(() => {
    stopResize();
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    mutations.disconnect();
    delete workspace.dataset.agentCompact;
    workspace.style.removeProperty("--agentRailWidth");
    workspace.style.removeProperty("--agentRailTop");
    workspace.style.removeProperty("--agentRailBottom");
  });
}, { flush: "post" });

watch(
  () => {
    const expanded = visible.value && !compact.value;
    return {
      width: expanded ? (docked.value ? width.value : viewport.width - left.value) : 0,
      docked: docked.value,
      // 悬浮时只为快捷入口预留初始位置，拖动和缩放不改变工作流视口。
      gutter: expanded && !docked.value ? Math.min(initialWidth, maxWidth.value) + gap.value : 0,
    };
  },
  size => emit("resize", size),
  { immediate: true }
);
window.addEventListener("resize", resizeViewport);
onBeforeUnmount(() => {
  stopInteraction();
  window.removeEventListener("resize", resizeViewport);
});
</script>

<style scoped lang="scss">
.floatingAgent {
  position: fixed;
  z-index: 1001;
  box-sizing: border-box;
  max-width: 100vw;
  max-height: 100dvh;
  border: 1px solid var(--el-border-color-light);
  border-radius: var(--ui-radius-large, 12px);
  background: color-mix(in srgb, var(--el-bg-color-overlay) 88%, transparent);
  backdrop-filter: blur(8px);
  box-shadow: var(--el-box-shadow-light);

  &.docked {
    border-width: 0 0 0 1px;
    border-radius: 0;
    background: var(--el-bg-color-overlay);
    box-shadow: none;
  }

  :deep(.agent) {
    border-radius: inherit;
  }
  &.shortPanel {
    :deep(.agent) {
      overflow: hidden auto;
      overscroll-behavior: contain;
    }

    :deep(.agentConversation) { flex: 1 0 240px; }

    :deep(.agentMenu) {
      position: sticky;
      z-index: 1;
      top: 0;
      background: var(--el-bg-color-overlay);
    }
  }

  &:not(.docked) :deep(.agentMenu) {
    cursor: grab;
    touch-action: none;
  }

  &.dragging {
    user-select: none;
    :deep(.agentMenu) {
      cursor: grabbing;
    }
  }

  .resizeHandle {
    position: absolute;
    z-index: 1;
    touch-action: none;

    &.left,
    &.right {
      top: 0;
      bottom: 5px;
      width: 5px;
      cursor: ew-resize;
    }

    &.left {
      left: 0;
    }
    &.right {
      right: 0;
    }
    &.bottom {
      right: 0;
      bottom: 0;
      left: 0;
      height: 5px;
      cursor: ns-resize;
    }

    &:focus-visible {
      outline: none;

      &::after {
        content: "";
        position: absolute;
        inset: 0;
        margin: auto;
        width: 3px;
        height: min(40px, 80%);
        border-radius: 3px;
        background: var(--el-color-primary);
        pointer-events: none;
      }

      &.bottom::after {
        width: min(40px, 80%);
        height: 3px;
      }
    }
  }
}
</style>
