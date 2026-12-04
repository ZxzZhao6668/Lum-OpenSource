<template>
  <div class="wheelColumn" :class="{ mirrored: side === 'right' }">
    <span class="wheelLabel" :id="id">{{ label }}</span>
    <div ref="wheel" class="genreWheel" role="listbox" tabindex="0" :aria-labelledby="id"
      :aria-activedescendant="id + '-' + selectedIndex" @wheel="onWheel"
      @keydown.up.prevent="step(-1)" @keydown.down.prevent="step(1)"
      @keydown.home.prevent="select(0)" @keydown.end.prevent="select(options.length - 1)">
      <div v-for="{ index, offset, option, art } in visibleOptions" :id="id + '-' + index" :key="option.label"
        role="option" class="genreOption" :class="{ current: !offset, far: Math.abs(offset) === 2 }"
        :aria-selected="!offset" :aria-posinset="index + 1" :aria-setsize="options.length"
        :title="option.hint" @click="wheel?.focus({ preventScroll: true }); select(index)">
        <span class="genreThumbnail" aria-hidden="true">
          <img v-if="art" :src="art" alt="" draggable="false" />
          <icon-minus v-else-if="option.label === '无融合'" :size="14" />
          <icon-photo v-else :size="14" />
        </span>
        <span class="genreName">{{ option.label }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { IconMinus, IconPhoto } from "@tabler/icons-vue";
import type { SetupOption } from "./scriptSetupCatalog";

const props = defineProps<{
  label: string;
  options: SetupOption[];
  selected: string;
  artUrl?: (item: SetupOption) => string | undefined;
  side?: "left" | "right";
}>();
const emit = defineEmits<{ select: [label: string] }>();
const id = useId();
const wheel = ref<HTMLDivElement>();
const selectedIndex = computed(() => props.options.findIndex(option => option.label === props.selected));
const indexAt = (offset: number) => (selectedIndex.value + offset + props.options.length) % props.options.length;
const visibleOptions = computed(() => [-2, -1, 0, 1, 2].map(offset => {
  const index = indexAt(offset);
  const option = props.options[index]!;
  return { index, offset, option, art: props.artUrl?.(option) };
}));

function select(index: number) {
  const label = props.options[index]!.label;
  if (label !== props.selected) emit("select", label);
}
function step(offset: number) { select(indexAt(offset)); }

let lastWheelTime = -Infinity;
let distance = 0;
let stepped = false;
function onWheel(event: WheelEvent) {
  if (event.ctrlKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
  event.preventDefault();
  const now = performance.now();
  // 一次触控板滑动包含连续的惯性事件，只跨过一个题材。
  if (now - lastWheelTime > 110 || Math.sign(event.deltaY) !== Math.sign(distance)) {
    distance = 0;
    stepped = false;
  }
  lastWheelTime = now;
  distance += event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 160 : 1);
  if (!stepped && Math.abs(distance) >= 16) {
    step(Math.sign(distance));
    stepped = true;
  }
}
</script>

<style lang="scss" scoped>
.wheelColumn {
  min-width: 0;

  .wheelLabel {
    display: block;
    margin: 0 8px 8px;
    color: var(--setupSecondaryText, var(--el-text-color-regular));
    font-size: 12px;
    font-weight: 500;
  }

  .genreWheel {
    display: grid;
    gap: 2px;
    border-radius: 12px;
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }

    .genreOption {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 40px;
      padding: 4px 7px;
      border: 1px solid transparent;
      border-radius: 10px;
      color: var(--el-text-color-regular);
      font-size: 13px;
      line-height: 1.35;
      cursor: pointer;
      touch-action: manipulation;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;

      .genreThumbnail {
        display: grid;
        flex: none;
        place-items: center;
        width: 28px;
        aspect-ratio: 1;
        overflow: hidden;
        border: 1px solid var(--el-border-color-light);
        border-radius: 50%;
        background-color: var(--el-fill-color);
        color: var(--el-text-color-secondary);
        opacity: .76;

        img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
      }

      .genreName {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      &::after {
        flex: none;
        width: 5px;
        aspect-ratio: 1;
        border-radius: 50%;
        background-color: transparent;
        content: "";
      }

      &.far {
        color: var(--setupSecondaryText, var(--el-text-color-regular));
        .genreThumbnail { opacity: .52; }
      }

      &:hover { background: var(--el-fill-color-light); }
      &.current {
        background: var(--el-color-primary-light-9);
        border-color: var(--el-color-primary-light-7);
        color: var(--el-text-color-primary);
        font-weight: 620;

        .genreThumbnail { opacity: 1; border-color: var(--el-color-primary-light-5); }
        &::after { background-color: var(--el-color-primary); }
      }

      @media (prefers-reduced-motion: reduce) {
        transition: none;
      }
    }
  }

  &.mirrored {
    text-align: right;
    .genreOption { flex-direction: row-reverse; }
  }
}

@container (max-width: 430px) {
  .wheelColumn .genreWheel .genreOption {
    gap: 3px;
    padding-inline: 4px;

    .genreThumbnail { width: 20px; }
    &::after { display: none; }
  }
}
</style>
