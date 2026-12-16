<template>
  <dialog ref="dialog" class="writingAnalysisDialog" :aria-label="title" @cancel.prevent="close" @keydown.stop>
    <header>
      <icon-sparkles :size="19" aria-hidden="true" />
      <h2>{{ title }}</h2>
      <button type="button" aria-label="关闭" @click="close"><icon-x :size="18" /></button>
    </header>
    <section v-if="!reviewing" class="analysisSource">
      <strong>{{ sourceLabel }} · {{ source.length.toLocaleString() }} 字符</strong>
      <p>{{ summary }}</p>
      <label>关注重点（可选）
        <textarea v-model="focus" rows="3" :disabled="busy" :placeholder="placeholder" />
      </label>
      <div class="modelSelection">
        <label>语言模型
          <select :value="config.model || ''" :disabled="busy || loading || !models.length" @change="choose(($event.target as HTMLSelectElement).value)">
            <option value="" disabled>{{ loading ? '读取模型中…' : models.length ? '选择语言模型' : '请先在设置中添加语言模型' }}</option>
            <option v-for="item in models" :key="modelKey(item)" :value="modelKey(item)">
              {{ item.providerLabel }} · {{ item.label }}{{ item.isDefault ? '（默认）' : '' }}
            </option>
          </select>
        </label>
        <label v-if="reasoningLevels.length">推理档位
          <select :value="thinkingLevel" :disabled="busy" @change="chooseThinking(($event.target as HTMLSelectElement).value)">
            <option value="">默认</option>
            <option v-for="level in reasoningLevels" :key="level" :value="level">{{ thinkingLevelLabels[level] || level }}</option>
          </select>
        </label>
      </div>
      <label v-if="context" class="consent">
        <input v-model="withContext" type="checkbox" :disabled="busy" />同时参考项目设定和记忆
      </label>
      <div v-if="busy" role="status">
        {{ received ? '正在整理 · 已收到 ' + received + ' 字符' : '等待模型回复…' }}
        <progress aria-label="正在分析" />
      </div>
      <p v-else-if="!source.trim()">请先填写{{ sourceLabel }}。</p>
      <p v-else>将发送{{ sourceLabel }}和关注重点{{ withContext && context ? '，附带项目资料' : '' }}，可能消耗模型额度。</p>
    </section>
    <slot v-else />
    <p v-if="stale" role="alert">原稿或项目已变更，请重新打开并核对。</p>
    <p v-else-if="message" role="alert">{{ message }}</p>
    <details v-if="raw">
      <summary>查看模型原文</summary>
      <textarea :value="raw" rows="4" readonly aria-label="模型原文" />
    </details>
    <footer>
      <button v-if="busy" type="button" @click="stop">停止分析</button>
      <template v-else-if="!reviewing">
        <button type="button" @click="close">取消</button>
        <button class="primary" type="button" :disabled="!source.trim() || stale || !selected || loading" @click="analyze">开始分析</button>
      </template>
      <template v-else>
        <slot name="footer" />
      </template>
    </footer>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, onScopeDispose, ref, toRef, watch } from "vue";
import { IconSparkles, IconX } from "@tabler/icons-vue";
import type { NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { thinkingLevelLabels, useTextModel } from "@lum/node-shared/useTextModel";

const props = defineProps<{
  title: string;
  summary: string;
  placeholder: string;
  sourceLabel: string;
  source: string;
  directory: string;
  context: string;
  config: { model?: string; followDefaultModel?: boolean; thinkingLevel?: string };
  instruction: string;
  stale: boolean;
  reviewing: boolean;
  readResult: (text: string) => string | void;
}>();
const emit = defineEmits<{ close: [] }>();
const dialog = ref<HTMLDialogElement>();
const focus = ref(""), message = ref(""), raw = ref("");
const withContext = ref(true);
const busy = ref(false), received = ref(0);
const { models, selected, loading, choose, generate, reasoningLevels, thinkingLevel, chooseThinking } =
  useTextModel(toRef(props, "config"), busy, "写作 · " + props.title);
const modelKey = (item: NodeAiModel) => JSON.stringify([item.providerId, item.modelId]);
let task: AbortController | undefined;
onMounted(() => dialog.value?.showModal());
onScopeDispose(() => task?.abort());
watch(() => props.stale, changed => { if (changed && busy.value) stop(); });

function stop() {
  task?.abort();
  task = undefined;
  busy.value = false;
  message.value = "分析已停止，项目资料未变更。";
}
function close() {
  if (busy.value) stop();
  emit("close");
}

async function analyze() {
  if (busy.value || props.stale || !props.source.trim() || !selected.value) return;
  const job = new AbortController();
  task = job;
  busy.value = true;
  message.value = raw.value = "";
  received.value = 0;
  try {
    const input = { 来源: props.sourceLabel, 原稿: props.source, 项目资料: withContext.value ? props.context : undefined, 关注重点: focus.value };
    const prompt = JSON.stringify(input);
    // 服务端按序列化后的上下文计算 8 MB，稿件中的换行、段号及引号也占用额度。
    if (prompt.length > 1000000 && new Blob([JSON.stringify(prompt), props.instruction]).size >= 8000000) {
      message.value = "本次内容超过 8 MB，尚未发送。请先按标题或数量在本地拆分正文，或减少附带资料后再分析。";
      return;
    }
    const text = await generate(prompt, props.instruction, part => {
      if (!job.signal.aborted) received.value = part.length;
    }, job.signal, { directory: props.directory });
    if (job.signal.aborted || props.stale) return;
    raw.value = text;
    message.value = props.readResult(text) || "";
    if (!message.value) raw.value = "";
  } catch (error) {
    if (!job.signal.aborted) message.value = raw.value
      ? "未能整理为有效结果，可展开模型原文核对，或调整要求后重试。"
      : error instanceof Error ? error.message : "分析未完成，请检查语言模型后重试。";
  } finally {
    if (task === job) { busy.value = false; task = undefined; }
  }
}
</script>

<style lang="scss">
.writingAnalysisDialog {
  width: min(860px, calc(100vw - 40px));
  max-height: calc(100dvh - 48px);
  margin: auto;
  padding: 20px;
  border-radius: 18px;
  border: 1px solid var(--studio-edge);
  background: var(--studio-paper);
  backdrop-filter: var(--studio-blur);
  box-shadow: var(--studio-shadow), 0 26px 80px #07171740;
  color: var(--studio-ink);
  font-size: 14px;
  line-height: 1.55;
  overflow-wrap: anywhere;
  &::backdrop { background: #04171859; backdrop-filter: blur(5px); }
  &:has(.analysisSource) { width: min(550px, calc(100vw - 40px)); }
  button, select, textarea, input:not([type="checkbox"]) {
    border-radius: 8px;
    border: 1px solid var(--studio-line);
    background: var(--studio-soft);
    min-height: 34px;
    min-width: 0;
    padding: 6px 10px;
    font: inherit;
    color: inherit;
    &:focus-visible { outline: 2px solid var(--studio-accent); outline-offset: 1px; }
    &:disabled { opacity: .55; cursor: not-allowed; }
  }
  button, select { cursor: pointer; }
  button:hover:enabled { background: var(--studio-hover); }
  input[type="checkbox"], progress { accent-color: var(--studio-accent); }
  input[type="checkbox"] { width: 16px; height: 16px; cursor: pointer; flex: none; }
  textarea, select, progress { width: 100%; }
  textarea { resize: vertical; line-height: 1.75; }
  select option { background: var(--studio-solid); }
  label { display: grid; gap: 5px; font-size: 13px; min-width: 0; }
  p, small, summary { margin: 0; color: var(--studio-muted); font-size: 13px; }
  > p, > details { margin-top: 10px; }
  > p[role="alert"] { color: var(--el-color-danger); }
  summary { cursor: pointer; }
  header, footer, .toolbar, .consent { display: flex; align-items: center; gap: 10px; }
  header {
    margin-bottom: 18px;
    svg { color: var(--studio-accent); }
    h2 { font-weight: 650; margin: 0 auto 0 0; font-size: 18px; }
    button { display: grid; place-items: center; padding: 6px; background: transparent; border-color: transparent; }
  }
  .analysisSource {
    display: grid;
    gap: 12px;
    .modelSelection {
      display: flex;
      gap: 10px;
      label:first-child { flex: 1; }
    }
    .consent { cursor: pointer; }
  }
  .analysisReview {
    display: grid;
    grid-template-columns: minmax(180px, 32%) minmax(0, 1fr);
    gap: 18px;
    aside, article { max-height: 58dvh; overflow: auto; }
    aside {
      border-radius: 12px;
      border: 1px solid var(--studio-line);
      background: var(--studio-soft);
      padding: 0 6px 6px;
      .toolbar {
        position: sticky;
        top: 0;
        padding: 6px;
        justify-content: space-between;
        background: var(--studio-solid);
        font-size: 12px;
        button { padding: 3px 6px; min-height: 28px; color: var(--studio-accent); }
      }
      .entry {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 0 8px;
        border-radius: 8px;
        &:hover { background: var(--studio-hover); }
        &.active { background: var(--studio-tint); }
        button {
          flex: 1;
          display: grid;
          padding: 8px 0;
          background: transparent;
          border: none;
          text-align: left;
          strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 550; }
          small { font-size: 12px; }
        }
      }
    }
    article {
      display: grid;
      align-content: start;
      padding: 4px;
      gap: 12px;
      .fields {
        display: grid;
        grid-template-columns: minmax(95px, 26%) 1fr;
        gap: 10px;
        &.pair { grid-template-columns: 1fr 1fr; }
      }
      .existing {
        border-left: 2px solid var(--studio-accent);
        padding-left: 12px;
        font-size: 13px;
        p { white-space: pre-wrap; margin-top: 4px; max-height: 15dvh; overflow: auto; }
      }
      .consent { cursor: pointer; }
    }
    @media (max-width: 650px) {
      grid-template-columns: minmax(0, 1fr);
      aside { max-height: 23dvh; }
      article { max-height: none; }
    }
  }
  footer {
    justify-content: flex-end;
    flex-wrap: wrap;
    border-top: 1px solid var(--studio-line);
    margin-top: 18px;
    padding-top: 14px;
    small { margin-right: auto; }
    button { padding: 7px 14px; }
    button.primary {
      color: var(--studio-solid);
      background: var(--studio-accent);
      &:enabled:hover { filter: brightness(1.08); }
    }
  }
}
</style>
