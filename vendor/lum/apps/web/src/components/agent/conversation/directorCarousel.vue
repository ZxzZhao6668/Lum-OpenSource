<template>
  <div class="directorCarousel" role="group" aria-label="导演角色" aria-roledescription="轮播" @keydown="navigate">
    <div v-if="expanded" :id="railId" class="directorRail" role="group" aria-label="切换导演角色">
      <button type="button" class="directorStep" aria-label="上一个导演" :disabled="disabled" :aria-disabled="activeIndex === 0" @click="select(activeIndex - 1)">
        <icon-chevron-left :size="17" aria-hidden="true" />
      </button>
      <div
        ref="track"
        class="directorTrack"
        :class="{ dragging, locked: disabled }"
        @scroll.passive="scheduleSelection"
        @pointerdown="startDrag"
        @pointermove="dragTrack"
        @pointerup="endDrag"
        @pointercancel="endDrag"
        @lostpointercapture="endDrag"
        @click.capture="guardDragClick">
        <button
          v-for="(choice, index) in choices"
          :key="choice.id"
          type="button"
          class="directorTile"
          :style="tileAppearance[index]"
          :aria-label="choice.name"
          :aria-pressed="index === activeIndex"
          :tabindex="index === activeIndex ? 0 : -1"
          :disabled="disabled"
          :title="choice.name"
          @click="select(index)">
          <directorAvatar class="directorMedallion" :directorId="choice.id" />
        </button>
      </div>
      <button type="button" class="directorStep" aria-label="下一个导演" :disabled="disabled" :aria-disabled="activeIndex === choices.length - 1" @click="select(activeIndex + 1)">
        <icon-chevron-right :size="17" aria-hidden="true" />
      </button>
    </div>
    <button
      v-else
      ref="switchButton"
      class="directorCurrent"
      type="button"
      :disabled="disabled"
      :aria-label="`切换导演，当前角色：${activeChoice.name}`"
      :aria-expanded="expanded"
      @click="toggleRoles">
      <directorAvatar class="directorMedallion" :directorId="activeChoice.id" />
      <span class="directorSwitchText" aria-hidden="true">切换导演</span>
      <span class="directorSwitchIcon" aria-hidden="true">
        <icon-arrows-exchange :size="12" />
      </span>
    </button>

    <button
      v-if="expanded"
      class="directorSwitch"
      type="button"
      :disabled="disabled"
      :aria-expanded="expanded"
      :aria-controls="railId"
      @click="toggleRoles">
      <icon-arrows-exchange :size="14" aria-hidden="true" />
      收起导演选择
    </button>

    <div class="directorCaption" aria-live="polite" aria-atomic="true">
      <strong>{{ activeChoice.name }}</strong>
      <small>{{ activeChoice.description }}</small>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from "vue";
import { IconArrowsExchange, IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import { lumMotionOff } from "@/lib/lumAppearance";
import directorAvatar from "./directorAvatar.vue";
import type { DirectorProfile } from "./directorProfiles";

const props = defineProps<{ profiles: readonly DirectorProfile[]; disabled?: boolean }>();
const modelValue = defineModel<string>();
const expanded = defineModel<boolean>("expanded", { default: false });
const autoChoice = { id: "auto", name: "自动匹配", description: "根据当前任务选择导演角色" };
const choices = computed(() => [autoChoice, ...props.profiles]);
const activeIndex = computed(() => Math.max(0, choices.value.findIndex(choice => choice.id === modelValue.value)));
const activeChoice = computed(() => choices.value[activeIndex.value] ?? autoChoice);
const railId = useId();
const track = ref<HTMLElement>();
const switchButton = ref<HTMLButtonElement>();
const visiblePosition = ref(0);
const tileAppearance = computed(() => choices.value.map((_, index) => {
  const distance = Math.abs(index - visiblePosition.value);
  const near = Math.min(1, distance);
  const far = Math.min(1, Math.max(0, distance - 1));
  return { "--directorScale": 1 - 0.4 * near - 0.2 * far, "--directorOpacity": 1 - 0.32 * near - 0.32 * far };
}));
const dragging = ref(false);
let drag: { pointerId: number; x: number; scroll: number } | undefined;
let selectionTimer: number | undefined;
let ignoreClickUntil = 0;

function itemOffset(element: HTMLElement, index: number) {
  const tile = element.children[index] as HTMLElement;
  return tile.offsetLeft + (tile.offsetWidth - element.clientWidth) / 2;
}

function getVisiblePosition(element: HTMLElement) {
  if (element.children.length < 2) return 0;
  const start = itemOffset(element, 0);
  const distance = itemOffset(element, 1) - start;
  if (distance <= 0) return activeIndex.value;
  return Math.max(0, Math.min(choices.value.length - 1, (element.scrollLeft - start) / distance));
}

function center(animate: boolean) {
  const element = track.value;
  if (!element?.children[activeIndex.value]) return;
  const left = itemOffset(element, activeIndex.value);
  if (Math.abs(element.scrollLeft - left) < 1) {
    visiblePosition.value = activeIndex.value;
    return;
  }
  const smooth = animate && !lumMotionOff.value;
  element.scrollTo({ left, behavior: smooth ? "smooth" : "auto" });
  if (!smooth) visiblePosition.value = activeIndex.value;
}

function select(index: number) {
  const choice = choices.value[index];
  if (props.disabled || !choice) return;
  if (index === activeIndex.value) center(true);
  modelValue.value = choice.id;
}

function scheduleSelection() {
  const element = track.value;
  if (!element) return;
  visiblePosition.value = getVisiblePosition(element);
  window.clearTimeout(selectionTimer);
  if (props.disabled || dragging.value) return;
  selectionTimer = window.setTimeout(() => {
    const index = Math.round(visiblePosition.value);
    if (index !== activeIndex.value) select(index);
  }, 140);
}

function toggleRoles() {
  const opening = !expanded.value;
  expanded.value = opening;
  if (opening) {
    visiblePosition.value = activeIndex.value;
    void nextTick(() => (track.value?.children[activeIndex.value] as HTMLElement | undefined)?.focus({ preventScroll: true }));
  } else {
    void nextTick(() => switchButton.value?.focus({ preventScroll: true }));
  }
}

function navigate(event: KeyboardEvent) {
  if (!expanded.value || props.disabled || event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    toggleRoles();
    return;
  }
  let index: number;
  switch (event.key) {
    case "ArrowLeft": index = Math.max(0, activeIndex.value - 1); break;
    case "ArrowRight": index = Math.min(choices.value.length - 1, activeIndex.value + 1); break;
    case "Home": index = 0; break;
    case "End": index = choices.value.length - 1; break;
    default: return;
  }
  event.preventDefault();
  event.stopPropagation();
  select(index);
  if (event.target instanceof Node && track.value?.contains(event.target)) {
    void nextTick(() => (track.value?.children[index] as HTMLElement | undefined)?.focus({ preventScroll: true }));
  }
}

function startDrag(event: PointerEvent) {
  if (props.disabled || event.pointerType !== "mouse" || event.button !== 0 || !track.value) return;
  drag = { pointerId: event.pointerId, x: event.clientX, scroll: track.value.scrollLeft };
}

function dragTrack(event: PointerEvent) {
  if (!drag || drag.pointerId !== event.pointerId || !track.value) return;
  if (!(event.buttons & 1)) return endDrag(event);
  const change = event.clientX - drag.x;
  if (!dragging.value && Math.abs(change) < 5) return;
  if (!dragging.value) {
    dragging.value = true;
    track.value.setPointerCapture(event.pointerId);
  }
  track.value.scrollLeft = drag.scroll - change;
}

function endDrag(event: PointerEvent) {
  if (drag?.pointerId !== event.pointerId) return;
  drag = undefined;
  if (!dragging.value) return;
  dragging.value = false;
  ignoreClickUntil = performance.now() + 80;
  scheduleSelection();
}

function guardDragClick(event: MouseEvent) {
  if (performance.now() < ignoreClickUntil) {
    event.preventDefault();
    event.stopPropagation();
  }
}

watch([activeIndex, () => choices.value.length], () => center(true), { flush: "post" });
watch(lumMotionOff, off => { if (off) center(false); }, { flush: "post" });
watch(track, (element, _, onCleanup) => {
  if (!element) return;
  center(false);
  const observer = new ResizeObserver(() => center(false));
  observer.observe(element);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });
watch(expanded, value => {
  if (value) return;
  window.clearTimeout(selectionTimer);
  drag = undefined;
  dragging.value = false;
});
onBeforeUnmount(() => window.clearTimeout(selectionTimer));
</script>

<style lang="scss" scoped>
.directorCarousel {
  --directorAvatarSize: 76px;
  display: grid;
  gap: 8px;
  min-width: 0;
  color: var(--el-text-color-primary);

  button:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
  }

  .directorMedallion {
    border-color: var(--el-color-primary-light-5);
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
  }

  .directorCurrent {
    position: relative;
    display: grid;
    width: var(--directorAvatarSize);
    height: var(--directorAvatarSize);
    margin-block: 9px;
    justify-self: center;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:disabled { cursor: default; }
    &:disabled .directorSwitchIcon { opacity: 0.46; }
  }

  .directorSwitchText {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    border-radius: inherit;
    background: rgb(0 0 0 / 48%);
    color: #fff;
    font-size: 12px;
    opacity: 0;
    pointer-events: none;
  }

  .directorCurrent:hover:not(:disabled) .directorSwitchText,
  .directorCurrent:focus-visible .directorSwitchText { opacity: 1; }

  .directorSwitchIcon {
    position: absolute;
    right: 0;
    bottom: 0;
    display: grid;
    width: 22px;
    height: 22px;
    place-items: center;
    border: 1px solid var(--el-border-color);
    border-radius: 50%;
    background: var(--el-bg-color-overlay);
    color: var(--el-text-color-primary);
    pointer-events: none;
  }

  .directorSwitch {
    display: inline-flex;
    align-items: center;
    justify-self: center;
    gap: 4px;
    min-height: 28px;
    padding: 0 8px;
    border: 1px solid var(--el-border-color-light);
    border-radius: var(--el-border-radius-base);
    background: var(--el-fill-color-light);
    color: var(--el-text-color-regular);
    font: inherit;
    font-size: 12px;
    cursor: pointer;

    &:hover:not(:disabled) { border-color: var(--el-color-primary-light-5); color: var(--el-color-primary); }
    &:disabled { opacity: 0.46; cursor: default; }
  }

  .directorRail {
    display: grid;
    grid-template-columns: 28px minmax(0, 1fr) 28px;
    align-items: center;
    gap: 4px;

    .directorStep {
      display: grid;
      width: 28px;
      height: 28px;
      place-items: center;
      padding: 0;
      border: 1px solid var(--el-border-color-light);
      border-radius: var(--el-border-radius-base);
      background: var(--el-fill-color-light);
      color: var(--el-text-color-regular);
      cursor: pointer;

      &:hover:not(:disabled):not([aria-disabled="true"]) { border-color: var(--el-color-primary-light-5); color: var(--el-color-primary); }
      &:disabled, &[aria-disabled="true"] { opacity: 0.46; cursor: default; }
    }

    .directorTrack {
      --directorTile: 76px;
      --directorGap: 4px;
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--directorGap);
      min-width: 0;
      height: 94px;
      overflow: auto hidden;
      overscroll-behavior-inline: contain;
      scrollbar-width: none;
      scroll-snap-type: x mandatory;
      user-select: none;

      &::-webkit-scrollbar { display: none; }
      &::before, &::after {
        flex: 0 0 max(0px, calc((100% - var(--directorTile)) / 2 - var(--directorGap)));
        content: "";
      }
      &.dragging { scroll-snap-type: none; cursor: grabbing; }
      &.locked { overflow-x: hidden; }

      .directorTile {
        display: grid;
        flex: 0 0 var(--directorTile);
        min-width: 0;
        height: 90px;
        place-items: center;
        padding: 0;
        border: 0;
        border-radius: calc(var(--el-border-radius-base) * 2);
        background: transparent;
        scroll-snap-align: center;
        cursor: grab;

        &:disabled { cursor: default; }
        .directorMedallion {
          transform: scale(var(--directorScale, 1));
          opacity: var(--directorOpacity, 1);
        }
      }
    }
  }

  .directorCaption {
    display: grid;
    gap: 4px;
    padding: 0 8px;
    text-align: center;
    overflow-wrap: anywhere;
    strong { font-size: 14px; }
    small { color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.45; }
  }
}

</style>
