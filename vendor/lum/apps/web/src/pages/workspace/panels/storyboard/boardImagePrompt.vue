<template>
  <details class="imageRequest" @toggle="open=($event.target as HTMLDetailsElement).open">
    <summary>查看下次生图请求</summary>
    <slot v-if="open" />
    <template v-if="preview?.result">
      <small>{{ preview.result.request.modelId }} · {{ preview.result.request.ratio }} · {{ preview.result.request.size || '默认分辨率' }} ·
        {{ (preview.result.request.images?.length ?? 0) + Number(!!preview.result.guide) + Number(preview.result.detail) }} 张参考图{{ preview.result.guide ? ' · 含起幅构图' : '' }}{{ preview.result.detail ? ' · 含选区细节' : '' }}</small>
      <p v-if="preview.excess" role="status">提示词超过模型上限 {{ preview.excess }} 字，请精简后再生成。</p>
      <pre>{{ preview.result.request.prompt }}</pre>
    </template>
    <p v-else-if="preview?.error" role="status">{{ preview.error }}</p>
  </details>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { filmPromptLimit } from "@lum/node-shared/useFilmMemory";
import type { prepareDirectedImage } from "./boardAssetRequest";

const props = defineProps<{ prepare: () => ReturnType<typeof prepareDirectedImage> }>();
const open = ref(false);
const preview = computed(() => {
  if (!open.value) return;
  try {
    const result = props.prepare();
    return { result, excess: Math.max(0, result.request.prompt.length - filmPromptLimit(result.request.modelId)) };
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : String(cause) };
  }
});
</script>

<style scoped lang="scss">
.imageRequest {
  min-width: 0; max-width: 100%; font-size: 12px; overflow-wrap: anywhere;
  summary { cursor: pointer; margin: 6px 0; }
  summary:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
  small { line-height: 1.6; color: var(--studio-muted); }
  p { color: var(--el-color-warning); }
  pre { padding: 8px; margin: 6px 0; white-space: pre-wrap; font: inherit; line-height: 1.6; max-height: 28dvh; overflow: auto;
    background: var(--studio-paper); border: 1px solid var(--studio-line); border-radius: 9px; }
}
</style>
