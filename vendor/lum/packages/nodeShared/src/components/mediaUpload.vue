<template>
  <button class="mediaUpload nodrag nopan" type="button" :disabled="disabled" :aria-label="'上传' + kind"
    @pointerdown.stop @dblclick.stop @click.stop="emit('upload')">
    <icon-upload :size="19" stroke="1.7" aria-hidden="true" />
    {{ kind === "图片" ? "选择或上传图片" : "上传" + kind }}
  </button>
</template>

<script setup lang="ts">
import { IconUpload } from "@tabler/icons-vue";
defineProps<{ kind: "图片" | "视频" | "音频"; disabled?: boolean }>();
const emit = defineEmits<{ upload: [] }>();
</script>

<style scoped lang="scss">
.mediaUpload {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 13px;
  border-radius: 8px;
  color: var(--el-text-color-primary);
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color);
  font: inherit;
  cursor: pointer;
  &:hover:not(:disabled) { border-color: var(--el-color-primary); }
  &:disabled { opacity: .6; cursor: default; }
}
</style>
