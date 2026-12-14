<template>
  <section class="performancePreview" :class="{ submissionReview: expanded && !history }">
    <div v-if="!history" class="reviewStatus" role="status">
      <strong>交付检查 · {{ input.duration ? input.duration + ' 秒' : '平台时长' }} · {{ [...input.prompt].length }} 字</strong>
      <span v-if="issue" class="reviewError">{{ issue }}</span>
      <span v-for="warning in warnings" :key="warning" class="reviewWarning">{{ warning }}</span>
      <span v-if="!issue && !warnings.length">未发现明显文字冲突，仍需核对素材与调度。</span>
    </div>
    <div v-if="expanded && !history" class="reviewPanes">
      <div class="sourceCopy">
        <h4>原稿</h4>
        <pre>{{ original || '未填写' }}</pre>
        <h4>导演要求</h4>
        <pre>{{ requirements || '未附加' }}</pre>
      </div>
      <div class="submittedCopy">
        <h4>本次提交文本</h4>
        <pre>{{ input.prompt || '未填写' }}</pre>
      </div>
    </div>
    <details v-else :open="expanded">
      <summary>原稿 → 导演要求 → {{ history ? '已提交文本' : '提交预览' }}</summary>
      <h4>原稿</h4>
      <pre>{{ original || '未填写' }}</pre>
      <h4>导演要求</h4>
      <pre>{{ requirements || '未附加' }}</pre>
      <h4>{{ history ? '已提交文本' : '本次提交文本' }}</h4>
      <pre>{{ input.prompt }}</pre>
    </details>
  </section>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { performanceProblem, performanceWarnings, performanceText, type PerformanceDirection, type PerformanceInput, type PreviousPerformance } from "../performance";

const props = defineProps<{
  input: PerformanceInput;
  original: string;
  direction?: PerformanceDirection;
  model?: NodeMediaModel;
  previous?: PreviousPerformance;
  extra?: string;
  expanded?: boolean;
  history?: boolean;
}>();
const requirements = computed(() => [props.extra, performanceText(props.direction)].filter(Boolean).join("\n\n"));
const issue = computed(() => performanceProblem(props.input, props.direction, props.model, props));
const warnings = computed(() => performanceWarnings(props.input, props.direction, props.previous));
</script>
<style scoped>
.performancePreview {
  margin: 10px 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--lum-text, var(--el-text-color-primary));
  overflow-wrap: anywhere;
  .reviewStatus {
    display: grid;
    gap: 3px;
    color: var(--lum-muted, var(--el-text-color-regular));
    .reviewError { color: var(--el-color-danger); }
    .reviewWarning { color: var(--el-color-warning-dark-2); }
  }
  summary { cursor: pointer; padding: 6px 0; }
  h4 { font-size: 12px; margin: 8px 0 4px; }
  pre {
    margin: 0;
    font: inherit;
    white-space: pre-wrap;
    padding: 8px;
    border-radius: 6px;
    background: var(--lum-glass-input, var(--el-fill-color-light));
    max-height: 180px;
    overflow: auto;
  }
}
.performancePreview.submissionReview {
  margin: 16px 0 0;
  color: var(--directorText);
  font-size: 14px;
  .reviewStatus {
    padding-block: 15px;
    border-top: 1px solid var(--directorBorder);
    font-size: 13px;
    color: var(--directorMuted);
    strong { color: var(--directorText); font-size: 15px; font-weight: 600; }
  }
  .reviewPanes {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
    gap: 16px;
    h4 { margin: 0 0 6px; font-size: 14px; font-weight: 600; }
    pre { padding: 12px 14px; max-height: 148px; white-space: pre-wrap; overflow-wrap: anywhere; background: var(--directorFill); border-radius: 8px; }
    pre + h4 { margin-top: 12px; }
    .submittedCopy {
      display: flex;
      flex-direction: column;
      pre { flex: 1 1 auto; max-height: 344px; background: var(--directorSubtle); }
    }
    @media (max-width: 680px) { grid-template-columns: 1fr; }
  }
}
</style>
