<template>
  <section class="revisionReview" aria-label="画布修改预览">
    <header><strong>修改预览</strong><span>{{ rows.length }} 项</span></header>
    <div class="revisionRows">
      <article v-for="row in rows" :key="row.key">
        <label><input v-model="checked" type="checkbox" :value="row.key" :disabled="running || row.status !== 'ready'" />
          <strong>{{ row.target }}</strong> · {{ row.change }}
        </label>
        <small v-if="row.linkedInputs?.length">已连接的输入 · {{ row.linkedInputs.join('、') }}</small>
        <small v-if="row.references.length">参考素材 · {{ row.references.join('、') }}</small>
        <small v-if="row.generation">按当前参数估价 · {{ row.price || '暂无供应商报价' }} · 耗时未知</small>
        <details v-if="row.before !== undefined || row.after"><summary>{{ row.generation ? '生成模型' : '查看改动' }}</summary>
          <div v-if="row.before !== undefined">原文<pre>{{ row.before }}</pre></div>
          <div v-if="row.after !== undefined">{{ row.generation ? '模型' : '修改后' }}<pre>{{ row.after }}</pre></div>
        </details>
        <small v-if="row.error || row.status !== 'ready'" role="status">{{ row.error || (row.status === 'running' ? '正在执行…' : row.generation ? '生成请求已提交' : '已应用') }}</small>
      </article>
    </div>
    <footer><button type="button" :disabled="running" @click="emit('close')">关闭预览</button>
      <button type="button" class="applyButton" :disabled="disabled || running || !pending.length" @click="apply">执行勾选项（{{ pending.length }}）</button></footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from "vue";
import type { RevisionRow } from "../canvasRevision";
const props = defineProps<{ rows: RevisionRow[]; disabled: boolean; codexChat?: boolean }>();
const emit = defineEmits<{ close: []; running: [value: boolean]; applied: [row: RevisionRow, result: unknown] }>();
const checked = ref<string[]>([]);
const running = ref(false);
let controller: AbortController | undefined;
const pending = computed(() => props.rows.filter(row => row.status === "ready" && checked.value.includes(row.key)));
watch(() => props.rows, rows => { checked.value = rows.filter(row => !props.codexChat || !row.generation).map(row => row.key); }, { immediate: true });
async function apply() {
  if (running.value || props.disabled) return;
  running.value = true;
  emit("running", true);
  controller = new AbortController();
  const failed = new Set(props.rows.filter(row => row.status === "error").map(row => row.nodeId));
  try {
    for (const row of [...pending.value]) {
      if (controller.signal.aborted) break;
      const nodeId = row.nodeId;
      if (failed.has(nodeId)) continue;
      row.status = "running";
      try {
        row.error = undefined;
        const updated = await row.refreshGeneration?.(controller.signal);
        if (updated) {
          Object.assign(row, updated, { status: "ready", error: "生成参数已更新，请核对素材和估价后再次确认。" });
          continue;
        }
        const result = await row.apply(controller.signal);
        row.status = "done";
        emit("applied", row, result);
      }
      catch (cause) { failed.add(nodeId); row.status = "error"; row.error = cause instanceof Error ? cause.message : "执行失败，请核对节点后重新预览"; }
    }
  } finally { running.value = false; emit("running", false); }
}
onBeforeUnmount(() => controller?.abort());
</script>

<style scoped lang="scss">
.revisionReview {
  margin: 4px 12px; padding: 10px; border: 1px solid var(--el-border-color); border-radius: 8px; font-size: 12px; overflow: auto; max-height: 42%;
  header, footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .revisionRows { margin: 5px 0; }
  article { padding: 7px 0; border-top: 1px solid var(--el-border-color-lighter); overflow-wrap: anywhere; }
  label { cursor: pointer; }
  small, details { display: block; margin: 3px 0 0 19px; }
  small { color: var(--el-text-color-secondary); }
  pre { white-space: pre-wrap; margin: 2px 0 6px; font: inherit; }
  button { border: 1px solid var(--el-border-color); border-radius: 5px; background: var(--el-bg-color); color: inherit; padding: 4px 8px; cursor: pointer; }
  .applyButton { color: var(--el-color-primary); }
  button:disabled { opacity: .55; cursor: default; }
}
</style>
