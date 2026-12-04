<template>
  <el-dialog
    :modelValue="open"
    class="crewReviewDialog"
    title="剧组分镜审阅"
    width="min(760px, calc(100vw - 32px))"
    alignCenter
    appendToBody
    destroyOnClose
    :closeOnClickModal="false"
    :closeOnPressEscape="!applying"
    :showClose="!applying"
    @update:modelValue="setOpen"
  >
    <div class="reviewScroll" role="region" aria-label="审阅内容" tabindex="0" :aria-busy="applying">
      <header class="reviewHeader">
        <h3>{{ sceneName }}</h3>
        <div v-if="directorNote" class="directorNote">
          <strong>导演意见</strong>
          <p>{{ directorNote }}</p>
        </div>
      </header>
      <ul class="shotList" role="list" aria-label="分镜改动">
        <li v-for="(row, index) in rows" :key="row.id" class="shotReview">
          <div class="shotHeader">
            <label class="shotChoice">
              <input
                v-model="selectedIds"
                type="checkbox"
                :value="row.id"
                :disabled="applying || !isSelectable(row)"
                :aria-describedby="`${reviewId}-status-${index}`"
              />
              <span>{{ row.title }}</span>
            </label>
            <div class="shotStatus">
              <span>{{ row.action === "insert" ? "新增" : "修改" }}</span>
              <el-tag :id="`${reviewId}-status-${index}`" :type="row.applied ? 'info' : reviewStates[row.review].type" size="small">
                {{ row.applied ? "已应用" : reviewStates[row.review].label }}
              </el-tag>
            </div>
          </div>
          <p v-if="row.note" class="reviewNote">{{ row.note }}</p>
          <dl v-if="row.before || row.after" class="shotContent" :class="{ edit: row.action === 'edit' && row.after }">
            <div v-if="row.action === 'edit'">
              <dt>原内容</dt>
              <dd>{{ row.before || "无内容" }}</dd>
            </div>
            <div v-if="row.after">
              <dt>{{ row.action === "insert" ? "新增内容" : "修改后" }}</dt>
              <dd>{{ row.after }}</dd>
            </div>
          </dl>
        </li>
      </ul>
    </div>

    <template #footer>
      <p v-if="error" class="applyError" role="alert" tabindex="0">{{ error }}</p>
      <div class="reviewActions">
        <span class="selectionCount" role="status">
          {{ applying ? "正在应用所选分镜…" : `已选 ${selectedIds.length} 镜` }}
        </span>
        <el-button :disabled="applying" @click="setOpen(false)">关闭</el-button>
        <el-button type="primary" :loading="applying" :disabled="!selectedIds.length" @click="apply">
          应用所选
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import { ElButton, ElDialog, ElTag } from "element-plus";

type ReviewRow = {
  id: string;
  title: string;
  action: "insert" | "edit";
  before?: string;
  after: string;
  review: "pass" | "warning" | "blocked";
  note?: string;
  applied?: boolean;
};

const props = defineProps<{
  open: boolean;
  sceneName: string;
  directorNote: string;
  rows: readonly ReviewRow[];
  applying: boolean;
  error: string;
}>();
const emit = defineEmits<{
  "update:open": [open: boolean];
  apply: [ids: string[]];
}>();

const reviewId = useId();
const reviewStates = {
  pass: { label: "通过", type: "success" },
  warning: { label: "需手动确认", type: "warning" },
  blocked: { label: "已拦截", type: "danger" },
} as const;

const selection = ref<string[]>([]);
const selectedIds = computed({
  get: () => props.rows.filter(row => isSelectable(row) && selection.value.includes(row.id)).map(row => row.id),
  set: (ids: string[]) => { selection.value = ids; },
});
const proposal = computed(() => JSON.stringify(
  props.rows.map(({ id, title, action, before, after, review, note }) => [id, title, action, before, after, review, note]),
));
watch([() => props.open, () => props.sceneName, () => props.directorNote, proposal], ([open]) => {
  if (open) {
    selection.value = props.rows.filter(row => !row.applied && row.review === "pass").map(row => row.id);
  }
}, { immediate: true });

function isSelectable(row: ReviewRow) {
  return !row.applied && row.review !== "blocked";
}

function setOpen(open: boolean) {
  if (!props.applying) emit("update:open", open);
}

function apply() {
  if (!props.applying && selectedIds.value.length) emit("apply", selectedIds.value);
}
</script>

<style lang="scss">
.crewReviewDialog.el-dialog {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 32px);
  overflow: hidden;

  .el-dialog__header, .el-dialog__footer { flex-shrink: 0; }
  .el-dialog__body { display: flex; min-height: 0; color: var(--lum-text); }

  .reviewScroll {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
  }

  .reviewScroll, .applyError {
    &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
  }

  .reviewHeader {
    margin-bottom: 12px;
    h3 { margin: 0; font-size: 16px; }
    .directorNote { margin-top: 8px; }
    p { margin: 4px 0 0; white-space: pre-wrap; }
  }

  .shotList {
    display: grid;
    gap: 8px;
    margin: 0;
    padding: 0;
    list-style: none;

    .shotReview {
      min-width: 0;
      padding: 12px;
      border: 1px solid var(--lum-line);
      border-radius: var(--lum-control-radius);
      background: var(--lum-input);
    }

    .shotHeader { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
    .shotChoice {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      min-width: 0;
      font-weight: 600;

      input { flex: none; margin: 3px 0 0; accent-color: var(--lum-accent); }
      &:has(input:enabled) { cursor: pointer; }
    }

    .shotStatus { display: flex; align-items: center; gap: 8px; color: var(--lum-muted); }
    .reviewNote { margin: 8px 0 0; color: var(--lum-muted); white-space: pre-wrap; }

    .shotContent {
      display: grid;
      gap: 8px;
      margin: 8px 0 0;
      &.edit { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      dt { color: var(--lum-muted); font-size: 12px; }
      dd { margin: 4px 0 0; line-height: 1.5; white-space: pre-wrap; }

      @media (max-width: 600px) {
        &.edit { grid-template-columns: minmax(0, 1fr); }
      }
    }
  }

  .applyError {
    max-height: 20dvh;
    overflow: auto;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
    text-align: start;
    margin: 0 0 8px;
    color: var(--el-color-danger);
  }

  .reviewActions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    flex-wrap: wrap;
    gap: 8px;
    .selectionCount { margin-inline-end: auto; color: var(--lum-muted); }
    .el-button + .el-button { margin-inline-start: 0; }
  }
}
</style>
