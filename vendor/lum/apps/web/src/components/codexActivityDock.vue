<template>
  <Teleport to="body">
    <section v-if="current" ref="dock" class="codexDock" :style="position" aria-label="Codex 任务进度"
      @keydown.esc.stop="expanded = false" @pointerdown.stop @click.stop>
      <div class="summary">
        <button type="button" class="grip" title="拖动进度栏，双击回到原位" aria-label="重置进度栏位置"
          @pointerdown="beginMove" @pointermove="move" @lostpointercapture="drag = undefined"
          @dblclick="reset" @keydown.enter.prevent="reset" @keydown.space.prevent="reset">
          <icon-grip-vertical :size="14" />
        </button>
        <button type="button" class="toggle" :aria-expanded="expanded" :title="expanded ? '收起任务详情' : '展开任务详情'" @click="expanded = !expanded">
          <modelIcon model="codex" :size="16" aria-hidden="true" />
          <b>Codex</b>
          <span v-if="rows.length > 1" class="count">{{ rows.length }}</span>
          <span class="status" role="status">{{ current.label }}</span>
          <span class="elapsed" role="timer">{{ elapsed(current.startedAt) }}</span>
          <icon-chevron-down :size="14" :class="{ open: expanded }" />
        </button>
        <div class="line" :class="{ delayed: current.stage === 'delayed' }" aria-hidden="true"></div>
      </div>
      <div v-if="expanded" class="jobs" :style="{ maxHeight: availableHeight + 'px' }" @wheel.stop>
        <div v-for="row in rows" :key="row.id" class="job">
          <div class="heading">
            <component :is="icons[row.kind]" :size="15" aria-hidden="true" />
            <strong :title="row.title">{{ row.title }}</strong>
            <span class="elapsed">{{ elapsed(row.startedAt) }}</span>
          </div>
          <div class="description">
            <span>{{ row.label }}</span>
            <span v-if="now - row.startedAt >= 120000 && row.stage !== 'delayed'">用时较长</span>
          </div>
          <div class="line" :class="{ delayed: row.stage === 'delayed' }" aria-hidden="true"></div>
        </div>
      </div>
    </section>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from "vue";
import { IconChevronDown, IconGripVertical, IconMessageCircle, IconPhoto, IconWriting } from "@tabler/icons-vue";
import { modelIcon } from "@lum/model-icons";
import { codexActivities, type CodexStage } from "@lum/nodes-scaffold/nodeAi";

const icons = { agent: IconMessageCircle, text: IconWriting, image: IconPhoto };
const stages: Record<CodexStage, string> = {
  preparing: "正在准备", connecting: "正在连接", waiting: "等待回复", writing: "正在输出文字", reasoning: "正在思考",
  tool: "正在使用工具", checking: "正在核对任务", delayed: "状态更新延迟", generating: "正在生成图片", saving: "正在保存图片",
};
const rows = computed(() => Array.from(codexActivities.values(), task => ({
  ...task, label: task.kind === "image" && task.stage === "waiting" ? "等待绘图" : stages[task.stage],
})));
const current = computed(() => rows.value[0]);
const expanded = ref(false);
const now = ref(Date.now());
watch(() => !!current.value, (active, _, cleanup) => {
  if (!active) { expanded.value = false; return; }
  now.value = Date.now();
  const timer = setInterval(() => { now.value = Date.now(); }, 1000);
  cleanup(() => clearInterval(timer));
}, { immediate: true });
function elapsed(start: number) {
  const seconds = Math.max(0, Math.floor((now.value - start) / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");
}

const dock = ref<HTMLElement>();
const location = ref<{ x: number; y: number }>();
const viewportHeight = ref(window.innerHeight);
const availableHeight = computed(() => Math.max(88, viewportHeight.value - (location.value?.y ?? 52) - 58));
const position = computed(() => location.value ? { left: location.value.x + "px", top: location.value.y + "px", transform: "none" } : {});
let drag: { x: number; y: number; id: number } | undefined;
function reset() { location.value = undefined; }
function beginMove(event: PointerEvent) {
  if (event.button !== 0 || !dock.value) return;
  const rect = dock.value.getBoundingClientRect();
  drag = { x: event.clientX - rect.x, y: event.clientY - rect.y, id: event.pointerId };
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function place(x: number, y: number) {
  location.value = {
    x: Math.max(8, Math.min(x, window.innerWidth - (dock.value?.offsetWidth ?? 280) - 8)),
    y: Math.max(8, Math.min(y, window.innerHeight - 146)),
  };
}
function move(event: PointerEvent) {
  if (drag?.id === event.pointerId) place(event.clientX - drag.x, event.clientY - drag.y);
}
function fit() {
  viewportHeight.value = window.innerHeight;
  if (location.value) place(location.value.x, location.value.y);
}
window.addEventListener("resize", fit);
onScopeDispose(() => window.removeEventListener("resize", fit));
</script>

<style scoped lang="scss">
.codexDock {
  position: fixed;
  z-index: 1003;
  width: min(280px, calc(100vw - 16px));
  left: 50%;
  top: 52px;
  transform: translateX(-50%);
  font: 12px/1.4 var(--lum-font-ui, sans-serif);
  color: #f2f6f5;
  color-scheme: dark;
  user-select: none;
  @media (min-width: 1040px) {
    :global(body:has(.workspacePage.studioWorkspace) .codexDock) {
      top: 13px;
      left: calc(50% + 180px);
      transform: none;
    }
  }
  @media (max-width: 560px) {
    :global(body:has(.workspacePage.studioWorkspace) .codexDock) {
      width: min(280px, calc(100vw - 164px));
      left: calc(50% + 20px);
      top: 54px;
    }
  }
  @media (max-width: 420px) {
    .summary .toggle b, .summary .toggle .elapsed { display: none; }
  }
  .summary, .jobs {
    background: linear-gradient(110deg, #34635a30, transparent 57%), #181d20e8;
    border: 1px solid #ffffff26;
    border-radius: 13px;
    box-shadow: inset 0 1px #ffffff09, 0 6px 20px #0002;
    backdrop-filter: blur(18px);
  }
  .line {
    height: 3px;
    border-radius: 3px;
    background: linear-gradient(95deg, #ffffff1f 24%, #7be3c6 50%, #ffffff1f 76%);
    background-size: 220% 100%;
    animation: codexActivityFlow 1.8s ease-in-out infinite;
    &.delayed { animation: none; background: #eec47f; }
  }
  .elapsed { font-variant-numeric: tabular-nums; color: #d6dfdf; }
  .summary {
    display: flex;
    align-items: center;
    position: relative;
    overflow: hidden;
    button {
      display: flex;
      align-items: center;
      height: 37px;
      padding: 0;
      border: none;
      color: inherit;
      background: transparent;
      font: inherit;
      cursor: pointer;
      &:focus-visible { outline: 2px solid #91e8ce; outline-offset: -3px; border-radius: 10px; }
    }
    .grip { justify-content: center; width: 24px; color: #a6b3b7; cursor: grab; touch-action: none; &:active { cursor: grabbing; } }
    .toggle {
      flex: 1;
      min-width: 0;
      gap: 6px;
      padding-right: 10px;
      :deep(.modelIcon) { filter: brightness(0) invert(1); }
      .count { border-radius: 6px; padding: 0 4px; color: #a6f6df; background: #7ae2c21c; }
      .status { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .open { transform: rotate(180deg); }
    }
    .line { position: absolute; bottom: 0; left: 7px; right: 7px; pointer-events: none; }
  }
  .jobs {
    margin-top: 5px;
    overflow-y: auto;
    overscroll-behavior: contain;
    .job {
      padding: 12px 14px;
      & + .job { border-top: 1px solid #ffffff15; }
      .heading, .description { display: flex; align-items: center; gap: 7px; }
      strong { flex: 1; font-size: 13px; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
      .description { justify-content: space-between; color: #c2cecf; margin: 6px 0; }
    }
  }
}
@keyframes codexActivityFlow { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .codexDock .line { animation: none; } }
</style>
