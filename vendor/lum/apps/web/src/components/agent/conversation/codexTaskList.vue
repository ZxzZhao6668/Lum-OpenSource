<template>
  <details v-if="tasks.length" class="codexTaskList" open @toggle="handleToggle">
    <summary>
      <strong>生成任务</strong>
      <span role="status">{{ counts }}</span>
    </summary>
    <ul>
      <li v-for="task in tasks" :key="task.nodeId">
        <div class="taskLine">
          <span class="taskState" :class="task.state">{{ taskStates[task.state] }}</span>
          <span class="taskName" :title="task.title">{{ taskMedia[task.media] }} · {{ task.title }}</span>
          <small v-if="task.taskId" :title="task.taskId">{{ task.taskId.slice(-8) }}</small>
          <button v-if="task.path" type="button" :aria-expanded="selected === task.path" :title="task.path"
            @click="selected = selected === task.path ? '' : task.path">
            {{ selected === task.path ? "收起" : "预览" }}
          </button>
        </div>
        <small v-if="task.note" class="taskNote">{{ task.note }}</small>
        <div v-if="task.path && selected === task.path" class="taskPreview">
          <small>{{ task.path }}</small>
          <span v-if="error || !src" role="status">{{ error || "正在读取结果…" }}</span>
          <img v-else-if="task.media === 'image'" :src="src" :alt="task.title" @error="previewFailed" />
          <video v-else-if="task.media === 'video'" :src="src" controls playsinline @error="previewFailed" />
          <audio v-else :src="src" controls @error="previewFailed" />
        </div>
      </li>
    </ul>
  </details>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { taskMedia, taskStates, type CodexTask } from "../codexTasks";

const props = defineProps<{ tasks: CodexTask[] }>();
const counts = computed(() => Object.entries(taskStates).flatMap(([key, label]) => {
  const count = props.tasks.filter(task => task.state === key).length;
  return count ? [label + " " + count] : [];
}).join(" · "));

const selected = ref("");
const src = ref("");
const error = ref("");
const result = computed(() => props.tasks.find(task => task.path === selected.value));
function handleToggle(event: Event) {
  if (!(event.currentTarget as HTMLDetailsElement).open) selected.value = "";
}
function previewFailed() {
  error.value = "无法在对话中预览，请到原节点查看";
}
watch([selected, () => result.value?.directory], async ([path, directory], _, cleanup) => {
  error.value = "";
  src.value = "";
  if (!path || !directory) { selected.value = ""; return; }
  const ext = path.split(".").at(-1) ?? "";
  const mime = ext === "webm" && result.value?.media === "audio" ? "audio/webm" : mediaMimeTypes[ext];
  const preview = useWorkspaceFiles(directory).acquireUrl(path, mime, undefined, 96 * 1024 ** 2);
  let closed = false;
  cleanup(() => { closed = true; preview.release(); });
  try {
    const url = await preview.url;
    if (!closed) src.value = url;
  } catch { if (!closed) previewFailed(); }
});
</script>

<style scoped lang="scss">
.codexTaskList {
  flex: 0 0 auto;
  min-width: 0;
  margin: 4px 12px;
  border: 1px solid var(--lum-line, var(--el-border-color-light));
  border-radius: 8px;
  font-size: 12px;
  overflow-wrap: anywhere;
  summary {
    cursor: pointer;
    padding: 6px 9px;
    span { margin-inline-start: 8px; color: var(--lum-muted, var(--el-text-color-secondary)); }
  }
  summary:focus-visible, button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
  ul { max-height: min(24vh, 200px); margin: 0; padding: 0 9px; overflow-y: auto; overscroll-behavior: contain; list-style: none; }
  li {
    padding: 5px 0;
    border-top: 1px solid var(--el-border-color-lighter);
    small { color: var(--lum-muted, var(--el-text-color-secondary)); font-size: 11px; }
    .taskLine {
      display: flex;
      gap: 7px;
      align-items: center;
      .taskName { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .taskState {
        white-space: nowrap;
        &.running { color: var(--el-color-primary); }
        &.succeeded { color: var(--el-color-success); }
        &.failed { color: var(--el-color-danger); }
        &.recovery { color: var(--el-color-warning); }
      }
      button { padding: 3px; border: none; background: transparent; color: var(--el-color-primary); font: inherit; cursor: pointer; }
    }
    .taskNote { display: block; margin-top: 3px; }
    .taskPreview {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      gap: 4px;
      padding: 5px 0;
      img, video, audio { width: 100%; max-height: 155px; object-fit: contain; }
    }
  }
}
</style>
