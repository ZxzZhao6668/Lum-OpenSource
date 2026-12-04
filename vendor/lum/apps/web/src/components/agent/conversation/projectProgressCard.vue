<template>
  <details class="projectProgressCard" :open="active">
    <summary>
      <span class="progressHeading">项目进度</span>
      <span class="progressSummary" aria-live="polite">{{ summary }}</span>
    </summary>
    <section :aria-label="progress.title">
      <header>
        <strong>{{ progress.title }}</strong>
        <span v-if="estimate" class="estimate">{{ estimate }}</span>
      </header>
      <ul>
        <li v-for="(step, index) in progress.steps" :key="index">
          <span class="stepState" :class="step.status === 'inProgress' && !active ? 'pending' : step.status">{{ step.status === 'inProgress' && !active ? '待继续' : labels[step.status] }}</span>
          <div>
            <span>{{ step.title }}</span>
            <small v-if="step.note">{{ step.note }}</small>
          </div>
        </li>
      </ul>
    </section>
  </details>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { ProjectProgress } from "@lum/server/agent/projectProgress";

const props = defineProps<{ progress: ProjectProgress; active: boolean; estimateTarget?: string; awaitingConfirmation?: boolean }>();
const labels = { pending: "待办", inProgress: "进行中", completed: "已完成", blocked: "受阻" };
const completed = computed(() => props.progress.steps.filter(step => step.status === "completed").length);
const blocked = computed(() => props.progress.steps.some(step => step.status === "blocked"));
const summary = computed(() => {
  const total = props.progress.steps.length;
  if (completed.value === total) return `全部完成 · ${total} 项`;
  const state = props.active ? "执行中" : blocked.value ? "有阻塞" : props.awaitingConfirmation ? "待确认" : "待继续";
  return `${state} · ${completed.value}/${total} 项完成`;
});

const now = ref(Date.now());
watch([() => props.active, () => props.progress.estimatedFinishAt], ([active, finish], _previous, cleanup) => {
  now.value = Date.now();
  if (!active || !finish) return;
  const timer = window.setInterval(() => { now.value = Date.now(); }, 15000);
  cleanup(() => window.clearInterval(timer));
}, { immediate: true });

const timeFormat = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
const estimate = computed(() => {
  if (completed.value === props.progress.steps.length) return "";
  if (blocked.value) return "有阻塞，完成时间待更新";
  if (props.awaitingConfirmation) return "审阅稿已生成";
  if (!props.active) return "继续执行后更新预计时间";
  const finish = props.progress.estimatedFinishAt;
  if (!finish) return "暂无可靠的预计完成时间";
  if (finish <= now.value) return "已到预计时间，等待更新";
  return `预计 ${timeFormat.format(finish)} ${props.estimateTarget ? "生成" + props.estimateTarget : "完成"}`;
});
</script>

<style scoped lang="scss">
.projectProgressCard {
  flex: 0 0 auto;
  min-width: 0;
  margin: 0 12px 8px;
  border: 1px solid var(--lum-line, var(--el-border-color-light));
  border-radius: 8px;
  background: var(--lum-panel, var(--el-fill-color-extra-light));
  font-size: 12px;
  overflow-wrap: anywhere;

  summary { cursor: pointer; padding: 7px 9px; }
  summary:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; border-radius: 8px; }
  .progressHeading { margin-inline-start: 3px; font-weight: 650; }
  .progressSummary { margin-inline-start: 8px; color: var(--lum-muted, var(--el-text-color-secondary)); }

  section { max-height: min(24vh, 190px); overflow-y: auto; overscroll-behavior: contain; padding: 0 10px 8px; }
  header { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px 8px; }
  .estimate, small { color: var(--lum-muted, var(--el-text-color-secondary)); }
  ul { list-style: none; padding: 0; margin: 6px 0 0; }
  li { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 8px; padding: 3px 0; align-items: start; }
  small { display: block; margin-top: 2px; }
  .stepState { color: var(--lum-muted, var(--el-text-color-secondary)); white-space: nowrap; }
  .stepState.completed { color: var(--el-color-success); }
  .stepState.inProgress { color: var(--el-color-primary); }
  .stepState.blocked { color: var(--el-color-warning); }
}
</style>
