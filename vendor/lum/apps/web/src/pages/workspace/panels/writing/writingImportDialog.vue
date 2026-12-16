<template>
  <el-dialog :modelValue="true" :title="correction ? '复制到剧本大纲' : '导入原稿'" class="writingImportDialog"
    width="min(570px, 94vw)" alignCenter appendToBody :showClose="!busy" :closeOnPressEscape="!busy"
    :closeOnClickModal="false" @close="emit('close')">
    <div class="draftPreview">
      <header>
        <icon-file-text :size="17" aria-hidden="true" />
        <strong>{{ sourceTitle || '未命名' }}</strong>
        <small>{{ source.length.toLocaleString() }} 字符</small>
      </header>
      <p>{{ preview }}</p>
    </div>
    <p v-if="correction" class="hint">复制本集完整正文到全剧大纲，保留原章节和正文。</p>
    <template v-else>
      <div class="heading">
        <strong>导入到</strong>
        <small v-if="detected">标题像全剧大纲，可手动改选</small>
      </div>
      <div class="destinations" role="radiogroup" aria-label="导入位置">
        <label v-for="option in destinations" :key="option.id" :class="{ selected: destination === option.id }">
          <input v-model="destination" type="radio" name="destination" :value="option.id" :disabled="busy" />
          <span>
            <strong>{{ option.label }}</strong>
            <small :title="option.hint">{{ option.hint }}</small>
          </span>
        </label>
      </div>
    </template>
    <label v-if="destination === 'script' && !detected && !correction" class="splitChoice">
      <input v-model="previewSplit" type="checkbox" :disabled="busy" />
      {{ foundHeadings ? '已识别多个标题，导入后预览拆分' : '导入后预览拆分，可指定数量或让 AI 建议' }}
    </label>
    <div v-if="existing.trim()" class="merge">
      <strong>{{ destination === 'outline' ? '全剧大纲' : '分集大纲' }}已有 {{ existing.length.toLocaleString() }} 字符</strong>
      <div role="radiogroup" aria-label="已有大纲处理方式">
        <label><input v-model="append" type="radio" name="merge" :value="true" :disabled="busy" />追加到末尾</label>
        <label><input v-model="append" type="radio" name="merge" :value="false" :disabled="busy" />替换原大纲</label>
      </div>
      <small>写入前会备份原大纲，可在版本记录中恢复。</small>
    </div>
    <p v-if="stale" class="warning" role="alert">当前稿件已变更，请关闭后重新核对。</p>
    <template #footer>
      <el-button :disabled="busy" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="busy" :disabled="busy || stale || !source.trim()" @click="accept">
        {{ correction ? '确认复制' : '确认导入' }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElButton, ElDialog } from "element-plus";
import { IconFileText } from "@tabler/icons-vue";
import type { Chapter, Draft } from "./useWritingProject";
import type { WritingStage } from "./writingAi";
import type { WritingStudio } from "./writingStudio";
import { looksLikeOutline, type ImportDestination } from "./writingImport";
import { hasSplitHeadings } from "./writingSplit";

const props = defineProps<{
  draft: Draft;
  stage: WritingStage;
  part: "text" | "outline";
  current: Chapter;
  studio: WritingStudio;
  correction?: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{ close: []; accept: [destination: ImportDestination, append: boolean, previewSplit: boolean] }>();
const chapterId = props.current.id;
const bookId = props.studio.bookId;
const source = props.correction ? props.current.text : props.draft.text;
const sourceTitle = props.correction ? props.current.title : props.draft.title;
const excerpt = source.trimStart().slice(0, 240).split("\n", 4).join("\n").trimEnd();
const preview = excerpt + (excerpt.length < source.trim().length ? "…" : "");
const destinations = [
  { id: "outline", label: "剧本大纲", hint: "全剧共用的故事大纲" },
  { id: "setting", label: "新设定", hint: "默认为剧情，可修改分类" },
  { id: "script", label: "新集正文", hint: "新增一集，保留已有正文" },
  { id: "episodeOutline", label: "本集分集大纲", hint: props.current.title || "当前集" },
] as const;
const detected = !props.correction && looksLikeOutline(source, sourceTitle);
const foundHeadings = !detected && !props.correction && hasSplitHeadings(source);
const previewSplit = ref(foundHeadings);
const destination = ref<ImportDestination>(props.correction || detected || props.stage === "outline" ? "outline"
  : props.stage === "setting" ? "setting" : props.stage === "script" && props.part === "outline" ? "episodeOutline" : "script");
const append = ref(true);
const existing = computed(() => destination.value === "outline" ? props.studio.outline
  : destination.value === "episodeOutline" ? props.current.outline : "");
watch([destination, existing], () => { append.value = true; });
const stale = computed(() => props.current.id !== chapterId || props.studio.bookId !== bookId
  || source !== (props.correction ? props.current.text : props.draft.text));
function accept() {
  if (props.busy || stale.value || !source.trim()) return;
  emit("accept", props.correction ? "outline" : destination.value, !!existing.value.trim() && append.value, previewSplit.value);
}
</script>

<style lang="scss">
.el-dialog.writingImportDialog {
  .splitChoice {
    display: flex; align-items: center; gap: 8px; color: var(--studio-muted); cursor: pointer; font-size: 13px;
    input { accent-color: var(--studio-accent); }
  }
  --el-dialog-bg-color: var(--studio-paper);
  --el-text-color-primary: var(--studio-ink);
  --el-dialog-padding-primary: 20px;
  --el-dialog-border-radius: 18px;
  border: 1px solid var(--studio-edge);
  backdrop-filter: var(--studio-blur);
  box-shadow: var(--studio-shadow), 0 24px 75px #07171738;
  .el-dialog__body {
    display: grid;
    gap: 12px;
    line-height: 1.55;
    color: var(--studio-ink);
    small { font-size: 12px; color: var(--studio-muted); }
    p { margin: 0; }
    input { margin: 0; width: 15px; height: 15px; accent-color: var(--studio-accent); flex: none; }
    label { display: flex; gap: 9px; align-items: center; cursor: pointer; }
    .draftPreview, .destinations label, .merge {
      background: var(--studio-soft);
      border: 1px solid var(--studio-line);
      border-radius: 12px;
      padding: 11px 13px;
    }
    .draftPreview {
      min-width: 0;
      header {
        display: flex;
        align-items: center;
        gap: 7px;
        svg { color: var(--studio-accent); flex: none; }
        strong { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        small { margin-left: auto; flex: none; }
      }
      p {
        margin-top: 7px;
        font-size: 13px;
        color: var(--studio-muted);
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        display: -webkit-box;
        -webkit-line-clamp: 4;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
    }
    .heading { display: flex; align-items: center; justify-content: space-between; }
    .destinations {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      label {
        &:hover { background: var(--studio-hover); }
        &.selected { background: var(--studio-tint); border-color: var(--studio-accent); }
        span { min-width: 0; }
        small { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      }
      @media (max-width: 490px) { grid-template-columns: 1fr; }
    }
    .merge {
      display: grid;
      gap: 6px;
      font-size: 13px;
      div { display: flex; flex-wrap: wrap; gap: 8px 22px; }
    }
    .warning { color: var(--el-color-danger); }
  }
  .el-dialog__footer .el-button--primary { color: var(--studio-solid); background: var(--studio-accent); border-color: var(--studio-accent); }
}
</style>
