<template>
  <div class="generationPreview" :data-lum-submission="uploading ? 'uploading' : notice?.kind">
    <slot :waitText="waitText" />
    <div class="generationNotice" role="status" aria-live="polite" aria-atomic="true">
      <span v-if="waitText" class="spokenStatus">{{ waitText }}</span>
      <div v-else-if="notice" class="noticeBadge">
        <icon-alert-circle v-if="notice.kind === 'warning'" :size="15" aria-hidden="true" />
        <icon-circle-check v-else :size="15" aria-hidden="true" />
        <span>
          {{ notice.text }}
          <code v-if="notice.taskId" class="receiptId nodrag nopan" :title="notice.taskId" @pointerdown.stop @click.stop>任务号 {{ notice.taskId }}</code>
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { IconAlertCircle, IconCircleCheck } from "@tabler/icons-vue";
import type { NodeSubmissionNotice } from "../useNodeGeneration";

const props = defineProps<{ notice: NodeSubmissionNotice | null; generating: boolean; uploading: boolean; mediaLabel: string }>();
const waitText = computed(() => {
  if (props.uploading) return `正在上传${props.mediaLabel}`;
  if (!props.generating) return "";
  const notice = props.notice;
  if (!notice) return `正在准备生成${props.mediaLabel}`;
  return notice.taskId ? `${notice.text}\n任务号 ${notice.taskId}` : notice.text;
});
</script>

<style scoped lang="scss">
.generationPreview {
  position: relative;
  .nodeSkeleton.resized & { height: 100%; }

  > :deep([aria-busy]) { isolation: isolate; }
  :deep(.el-loading-mask.generationWait .el-loading-spinner::before) { content: none; }
  :deep(.generationWait .el-loading-text) {
    margin: 0;
    padding-inline: 8px;
    color: white;
    font: 13px/1.4 var(--lum-font-ui, sans-serif);
    white-space: pre-line;
    overflow-wrap: anywhere;
    text-shadow: 0 1px 3px #161719;
  }
  &[data-lum-submission="accepted"] :deep(.generationWait .el-loading-text) {
    pointer-events: auto;
    user-select: text;
    cursor: text;
  }
  &[data-lum-submission="warning"] .noticeBadge svg { color: #f6c573; }
  &[data-lum-submission="success"] .noticeBadge svg { color: #a5e0b7; }
}
.generationNotice {
  position: absolute;
  inset: 8px 8px auto;
  z-index: 2;
  display: flex;
  justify-content: center;
  pointer-events: none;

  .spokenStatus {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .noticeBadge {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    max-width: 100%;
    padding: 5px 9px;
    border: 1px solid rgb(255 255 255 / 18%);
    border-radius: 8px;
    background: rgb(28 30 33 / 95%);
    color: #f5f5f5;
    font-size: 12px;
    line-height: 17px;
    overflow-wrap: anywhere;

    svg { flex: none; margin-top: 1px; }

    .receiptId {
      display: block;
      color: #d2d5da;
      font-size: 11px;
      user-select: text;
      pointer-events: auto;
      cursor: text;
    }
  }
}
</style>
