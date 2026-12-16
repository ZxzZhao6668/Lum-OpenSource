<template>
  <dialog ref="dialog" class="versionHistory" aria-label="版本历史" @cancel.prevent="emit('close')" @click.self="emit('close')">
    <div class="versionShell">
      <header>
        <icon-history :size="20" />
        <h2>版本历史</h2>
        <span :title="title">{{ title }}</span>
        <button type="button" aria-label="关闭版本历史" @click="emit('close')"><icon-x :size="17" /></button>
      </header>
      <div v-if="selected" class="historyBody">
        <nav aria-label="已保存版本">
          <button v-for="version in versions" :key="version.at" type="button" :aria-pressed="selected === version"
            @click="selectedAt = version.at">
            <strong>{{ version.label }}</strong>
            <small>{{ dateLabel(version.at) }}</small>
            <small>{{ count(version.text) }} 字{{ version.text === currentText ? ' · 与当前相同' : '' }}</small>
          </button>
        </nav>
        <section>
          <div class="comparisonTools">
            <span role="status">{{ identical ? '两份内容相同' : '已标出两稿间的变化' }}</span>
            <label v-if="!identical"><input v-model="changesOnly" type="checkbox" />仅看差异</label>
          </div>
          <div class="columns">
            <div><i></i>所选版本 <small>{{ count(selected.text) }} 字</small></div>
            <div><i></i>当前稿件 <small>{{ count(currentText) }} 字</small></div>
          </div>
          <div :key="selected.at + '-' + changesOnly" class="comparison" tabindex="0" aria-label="版本内容对照">
            <div v-for="(row, index) in rows" :key="index" class="pair">
              <div>{{ row.prefix }}<mark v-if="row.before">{{ row.before }}</mark>{{ row.suffix }}</div>
              <div>{{ row.prefix }}<mark v-if="row.after">{{ row.after }}</mark>{{ row.suffix }}</div>
            </div>
          </div>
        </section>
      </div>
      <div v-else class="noVersions">
        <icon-history :size="34" />
        <strong>还没有保存过版本</strong>
        <span>{{ currentText.trim() ? '保存当前版本后，即可对照和恢复这份稿件。' : '写下内容后，即可保存第一份版本。' }}</span>
      </div>
      <footer>
        <button type="button" :disabled="!currentText.trim() || versions[0]?.text === currentText" @click="snapshot">
          <icon-bookmark-plus :size="16" />保存当前版本
        </button>
        <button v-if="selected" type="button" @click="downloadDraft(title + ' ' + dateLabel(selected.at), selected.text)">
          <icon-download :size="16" />下载所选版本
        </button>
        <small v-if="selected && !identical">恢复前会保留当前稿件</small>
        <button v-if="selected" type="button" class="restore" :disabled="identical" @click="emit('restore', selected.text)">
          <icon-restore :size="16" />恢复此版本
        </button>
      </footer>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { IconBookmarkPlus, IconDownload, IconHistory, IconRestore, IconX } from "@tabler/icons-vue";
import { downloadDraft } from "./writingImport";
import type { WritingStudio } from "./writingStudio";

const props = defineProps<{ versions: WritingStudio["versions"]; currentText: string; title: string }>();
const emit = defineEmits<{ close: []; snapshot: []; restore: [text: string] }>();
const dialog = ref<HTMLDialogElement>();
const selectedAt = ref<number>();
const changesOnly = ref(false);
const selected = computed(() => props.versions.find(row => row.at === selectedAt.value) ?? props.versions[0]);
const identical = computed(() => selected.value?.text === props.currentText);
const dateLabel = (at: number) => new Date(at).toLocaleString("zh-CN", { hour12: false });
const count = (text: string) => text.replace(/\s/g, "").length.toLocaleString();
onMounted(() => dialog.value?.showModal());
onBeforeUnmount(() => dialog.value?.close());

function snapshot() {
  selectedAt.value = undefined;
  emit("snapshot");
}

function changedSpan(left: string, right: string) {
  if (left === right) return { prefix: left, suffix: "", before: "", after: "" };
  let start = 0, end = 0;
  const shorter = Math.min(left.length, right.length);
  while (start < shorter && left[start] === right[start]) start++;
  while (start + end < shorter && left.at(-end - 1) === right.at(-end - 1)) end++;
  if (start && /[\uD800-\uDBFF]/.test(left[start - 1]!)) start--;
  if (end && /[\uDC00-\uDFFF]/.test(left.at(-end)!)) end--;
  return {
    prefix: left.slice(0, start), suffix: left.slice(left.length - end),
    before: left.slice(start, left.length - end), after: right.slice(start, right.length - end),
  };
}

// 先按相同的段落对齐，再高亮每个改动段内的不同文字。超长稿件退回整段比较，限制对照表的内存。
const comparison = computed(() => {
  const left = selected.value?.text ?? "", right = props.currentText;
  if (left === right || left.length + right.length > 500000) return [changedSpan(left, right)];
  const a = left.split("\n"), b = right.split("\n");
  const width = b.length + 1, size = (a.length + 1) * width;
  if (size > 1000000 || a.length + b.length > 4000) return [changedSpan(left, right)];
  const common = new Uint16Array(size);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const k = i * width + j;
      common[k] = a[i] === b[j] ? common[k + width + 1]! + 1 : Math.max(common[k + width]!, common[k + 1]!);
    }
  }
  const result: ReturnType<typeof changedSpan>[] = [];
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (a[i] === b[j]) {
      result.push(changedSpan(a[i++]!, b[j++]!));
      continue;
    }
    const first = i, second = j;
    while ((i < a.length || j < b.length) && a[i] !== b[j]) {
      const k = i * width + j;
      if (j === b.length || (i < a.length && common[k + width]! >= common[k + 1]!)) i++;
      else j++;
    }
    for (let n = 0; n < Math.max(i - first, j - second); n++) {
      const before = first + n < i ? a[first + n]! : undefined;
      const after = second + n < j ? b[second + n]! : undefined;
      const row = changedSpan(before ?? "", after ?? "");
      if (before === "" && after === undefined) row.before = "↵";
      if (after === "" && before === undefined) row.after = "↵";
      result.push(row);
    }
  }
  return result;
});
const rows = computed(() => changesOnly.value && !identical.value
  ? comparison.value.filter(row => row.before || row.after) : comparison.value);
</script>

<style scoped lang="scss">
.versionHistory {
  --old: color-mix(in srgb, #d18c48 27%, transparent);
  --new: color-mix(in srgb, var(--studio-accent) 20%, transparent);
  width: min(1160px, 95vw);
  height: min(790px, 88dvh);
  padding: 0;
  margin: auto;
  border-radius: 18px;
  color: var(--studio-ink);
  background: var(--studio-paper);
  border: 1px solid var(--studio-edge);
  box-shadow: var(--studio-shadow), 0 26px 100px #06161738;
  backdrop-filter: var(--studio-blur);
  &::backdrop { background: #071a215c; }
  .versionShell { display: grid; grid-template-rows: auto minmax(0, 1fr) auto; height: 100%; font-size: 14px; }
  button, header, footer, .comparisonTools, label, .columns div {
    display: flex; align-items: center; gap: 8px;
  }
  button {
    padding: 8px 12px;
    color: inherit;
    font: inherit;
    border: 1px solid var(--studio-line);
    border-radius: 9px;
    background: var(--studio-soft);
    cursor: pointer;
    &:hover:enabled { background: var(--studio-hover); }
    &:disabled { opacity: .5; cursor: not-allowed; }
    &:focus-visible { outline: 2px solid var(--studio-accent); }
  }
  small { font-size: 12px; color: var(--studio-muted); }
  header, footer { padding: 14px 20px; }
  header {
    border-bottom: 1px solid var(--studio-line);
    > svg { color: var(--studio-accent); flex: none; }
    h2 { margin: 0; font-size: 17px; flex: none; }
    span { color: var(--studio-muted); text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
    button { margin-left: auto; padding: 7px; border: none; background: transparent; }
  }
  .historyBody {
    display: grid;
    grid-template-columns: 210px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    nav {
      padding: 10px;
      overflow: auto;
      border-right: 1px solid var(--studio-line);
      button {
        text-align: left; width: 100%; margin-bottom: 5px;
        flex-direction: column; align-items: start; gap: 4px;
        border-color: transparent; background: transparent; overflow-wrap: anywhere;
        &[aria-pressed="true"] { color: var(--studio-accent); background: var(--studio-tint); }
      }
    }
    section { display: grid; grid-template-rows: auto auto minmax(0, 1fr); min-height: 0; }
    .comparisonTools {
      justify-content: space-between; padding: 15px 20px; color: var(--studio-muted); font-size: 13px;
      label, input { cursor: pointer; accent-color: var(--studio-accent); }
    }
    .columns, .pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .columns {
      border-block: 1px solid var(--studio-line);
      background: var(--studio-soft);
      div { flex-wrap: wrap; padding: 10px 20px; }
      i { height: 12px; width: 12px; border-radius: 3px; background: var(--old); }
      div:last-child i { background: var(--new); }
    }
    .comparison { overflow: auto; padding-block: 14px; }
    .pair {
      line-height: 1.95;
      div { min-height: 1lh; padding-inline: 20px; overflow-wrap: anywhere; white-space: pre-wrap; }
      div + div { border-left: 1px solid var(--studio-line); }
      mark { color: inherit; background: var(--old); border-radius: 3px; }
      div:last-child mark { background: var(--new); }
    }
  }
  .noVersions {
    display: grid; place-content: center; justify-items: center; gap: 10px; color: var(--studio-muted);
    strong { font-size: 17px; color: var(--studio-ink); }
    svg { color: var(--studio-accent); }
  }
  footer {
    border-top: 1px solid var(--studio-line);
    flex-wrap: wrap;
    small { margin-left: auto; }
    .restore {
      color: var(--studio-solid); background: var(--studio-accent);
      &:hover:enabled { background: color-mix(in srgb, var(--studio-accent) 85%, var(--studio-ink)); }
    }
    .restore:not(small + button) { margin-left: auto; }
  }
  @media (max-width: 760px) {
    .historyBody {
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto minmax(0, 1fr);
      nav { display: flex; overflow: auto; button { flex: 0 0 172px; } }
      .pair div, .columns div { padding-inline: 10px; }
    }
    footer { padding: 10px; small { display: none; } button { padding: 7px; font-size: 13px; } }
  }
}
</style>
