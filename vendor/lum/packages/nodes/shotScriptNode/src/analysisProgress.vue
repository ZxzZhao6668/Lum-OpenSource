<template>
  <div class="analysisProgress" :class="{ compact }">
    <div class="analysisHeading"><strong>AI 分析原稿</strong><span v-if="total">{{ percent }}%</span></div>
    <progress aria-label="已保存的镜头分析进度" :max="total || 1" :value="total ? saved : undefined" />
    <div class="stage" role="status">{{ [batch, stage].filter(Boolean).join(" · ") }}</div>
    <div class="analysisFooter">
      <span>{{ total ? `已保存 ${saved}/${total} 镜 · ` : "" }}{{ clock }}</span>
      <button v-if="canCancel" type="button" class="nodrag nopan" @pointerdown.stop @click.stop="emit('cancel')">取消分析</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{ stage: string; batch: string; total: number; saved: number; elapsed: number; canCancel: boolean; compact?: boolean }>();
const emit = defineEmits<{ cancel: [] }>();
const percent = computed(() => Math.floor(props.saved * 100 / (props.total || 1)));
const clock = computed(() => `${Math.floor(props.elapsed / 60)}:${String(props.elapsed % 60).padStart(2, "0")}`);
</script>

<style scoped>
.analysisProgress { width: 100%; box-sizing: border-box; margin: auto 0; display: grid; gap: 9px; font-variant-numeric: tabular-nums; }
.analysisHeading, .analysisFooter { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.analysisHeading { font-size: 14px; }
progress { display: block; width: 100%; height: 5px; border: 0; border-radius: 6px; overflow: hidden; appearance: none; }
progress::-webkit-progress-bar { background: var(--el-fill-color-darker); }
progress::-webkit-progress-value { background: var(--el-text-color-primary); border-radius: 6px; transition: width .2s ease; }
.stage { color: var(--el-text-color-regular); font-size: 12px; }
.analysisFooter { color: var(--el-text-color-secondary); font-size: 12px; min-height: 22px; }
button { color: var(--el-text-color-regular); font: inherit; cursor: pointer; background: none; border: 0; padding: 3px 6px; border-radius: 4px; }
button:hover { background: var(--el-fill-color); }
.compact { max-width: 560px; margin: 0 auto 8px; }
@media (prefers-reduced-motion: reduce) { progress::-webkit-progress-value { transition: none; } }
</style>
