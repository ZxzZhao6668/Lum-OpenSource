<template>
  <div v-if="hasOutput && !forceOpen" class="mediaPanel">
    <button type="button" :aria-expanded="expanded" @click.stop="node.data.mediaPanelOpen = !expanded">
      <icon-sparkles :size="15" aria-hidden="true" />
      {{ kind }}生成
      <icon-chevron-down :size="14" aria-hidden="true" />
    </button>
    <span v-if="expanded">新结果将更新本节点输出，当前素材不会自动作为参考。</span>
  </div>
  <slot :expanded="expanded" />
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useNode } from "@vue-flow/core";
import { IconChevronDown, IconSparkles } from "@tabler/icons-vue";

const props = defineProps<{ kind: "图片" | "视频" | "音频"; hasOutput: boolean; forceOpen?: boolean }>();
const { node } = useNode();
const expanded = computed(() => !props.hasOutput || !!props.forceOpen ||
  (node.data.mediaPanelOpen ?? !!(node.data.prompt || node.data.mediaTask || node.data.continuation || node.data.shotSource || node.data.imageBatch)));
</script>

<style scoped lang="scss">
.mediaPanel {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  margin-bottom: 6px;
  pointer-events: none;
  button, span {
    background: var(--el-bg-color-overlay);
    border: 1px solid var(--el-border-color);
    border-radius: 8px;
    white-space: nowrap;
    font-size: 13px;
    padding: 7px 11px;
  }
  button {
    cursor: pointer;
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--el-text-color-primary);
    &[aria-expanded="true"] svg:last-child { transform: rotate(180deg); }
    &:hover { border-color: var(--el-color-primary); }
  }
  span { color: var(--el-text-color-regular); font-size: 12px; }
}
</style>
