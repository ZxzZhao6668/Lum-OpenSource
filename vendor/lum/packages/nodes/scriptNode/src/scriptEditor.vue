<template>
  <div class="scriptEditor">
    <aside class="tocPanel" aria-label="剧本目录">
      <el-input v-model="document.title" class="titleInput" :disabled="disabled" maxlength="120" aria-label="剧本标题" @input="emit('change')" />
      <div v-if="document.kind === 'script'" class="plan">
        <label>计划集数<el-input-number :modelValue="plannedCount" size="small" :min="1" :max="100" :precision="0" :disabled="disabled" controlsPosition="right" aria-label="计划集数" @change="updatePlan($event, plannedMinutes)" /></label>
        <label>每集分钟<el-input-number :modelValue="plannedMinutes" size="small" :min="1" :max="60" :precision="2" :step="0.5" :disabled="disabled || !!tasks?.size" controlsPosition="right" aria-label="默认每集分钟数" @change="updatePlan(plannedCount, $event)" /></label>
        <small>已写 {{ document.episodes.length }} 集 · 计划调整保留全部正文</small>
      </div>
      <nav class="tocTree">
        <template v-for="section in scriptSections" :key="section.key">
          <button type="button" class="tocItem" :class="{ active: isActive({ type: 'section', key: section.key }) }" @click="select({ type: 'section', key: section.key })">
            <small v-if="rewrites?.has(section.key)">{{ rewriteStatus(section.key) }}</small>{{ section.label }}
          </button>
          <template v-if="isActive({ type: 'section', key: section.key })">
            <button v-for="heading in currentHeadings" :key="heading.line" type="button" class="tocChild" :class="`level${heading.level}`" @click="jumpTo(heading.text)">{{ heading.text }}</button>
          </template>
        </template>
        <div class="tocGroup">
          <span>{{ episodeLabel(document.kind) }}</span>
          <el-button text size="small" :icon="IconPlus" :disabled="disabled || document.episodes.length >= 200" title="新增一集" aria-label="新增一集" @click="addEpisode" />
        </div>
        <template v-for="(episode, index) in document.episodes" :key="episode.id">
          <button type="button" class="tocItem episode" :class="{ active: isActive({ type: 'episode', id: episode.id }) }" @click="select({ type: 'episode', id: episode.id })">
            <small v-if="rewrites?.has('episode:' + episode.id)">{{ rewriteStatus('episode:' + episode.id) }}</small>
            <small v-else-if="tasks?.has(episode.id)">生成中</small>
            <small v-else-if="episode.draft">候选稿</small>
            <span>{{ episode.title || `第${index + 1}集` }}</span>
          </button>
          <template v-if="isActive({ type: 'episode', id: episode.id })">
            <button v-for="heading in currentHeadings" :key="heading.line" type="button" class="tocChild" :class="`level${heading.level}`" @click="jumpTo(heading.text)">{{ heading.text }}</button>
          </template>
        </template>
        <p v-if="!document.episodes.length" class="tocEmpty">暂无分集，可点「＋」新增，或让 Agent 逐集写作。</p>
      </nav>
    </aside>
    <section class="bodyPanel">
      <header v-if="activeEpisode" class="episodeHeader">
        <el-input v-model="activeEpisode.title" class="episodeTitle" :disabled="disabled || !!activeTask" maxlength="120" aria-label="本集标题" @input="emit('change')" />
        <template v-if="document.kind === 'script'">
          <label class="duration">本集
            <el-input-number :key="activeEpisode.id" :modelValue="episodeSeconds(document, activeEpisode)" :disabled="disabled || !!activeTask" size="small" :precision="0" :min="1" :max="3600" controlsPosition="right" aria-label="本集目标秒数" @change="updateDuration" /> 秒
          </label>
          <el-button v-if="activeEpisode.durationSeconds" text size="small" :disabled="disabled || !!activeTask" @click="updateDuration(undefined)">恢复默认</el-button>
          <el-button v-if="generate" :type="studioVisible ? 'default' : 'primary'" :aria-expanded="studioVisible" @click="studioVisible = !studioVisible">{{ studioVisible ? '收起工作室' : 'AI 编剧工作室' }}</el-button>
        </template>
        <el-button text type="danger" :icon="IconTrash" :disabled="disabled || !!activeTask || !!proposal" @click="removeEpisode(activeEpisode.id)">删除本集</el-button>
      </header>
      <div ref="editorHost" class="editorHost" @mouseup="updateSelection" @keyup="updateSelection">
        <markdownEditor ref="markdown" :key="partKey" :modelValue="currentText" :active="active" :disabled="disabled || !!proposal || !!activeTask" :ariaLabel="`编辑${partTitle}`" @update:modelValue="setCurrentText" />
        <div v-if="selection && !proposal" class="selectionBar nodrag" :style="{ top: `${selection.top}px` }" @mousedown.stop @mouseup.stop @keyup.stop>
          <el-input v-model="instruction" size="small" :disabled="rewriting" placeholder="输入修改要求…" aria-label="选区修改要求" @keydown.enter.prevent="sendSelection" />
          <el-button size="small" :disabled="!addToChat || rewriting" @click="sendToChat">添加到聊天</el-button>
          <el-button size="small" type="primary" :loading="rewriting" :disabled="!instruction.trim() || !rewrite" @click="sendSelection">发送</el-button>
        </div>
      </div>
      <div v-if="rewriting" class="proposal" role="status">
        <footer>
          <span>正在改写选段，可切换分区或关闭窗口，完成后回到本处核对。</span>
          <el-button size="small" @click="emit('endRewrite', partKey)">停止改写</el-button>
        </footer>
      </div>
      <div v-else-if="proposal" class="proposal" role="region" aria-label="修改对照">
        <div class="proposalColumns">
          <div><small>原文</small><p>{{ proposal.before }}</p></div>
          <div><small>修改后</small><el-input v-model="proposal.after" type="textarea" :autosize="{ minRows: 3, maxRows: 10 }" aria-label="修改后的文字" /></div>
        </div>
        <footer>
          <span v-if="markdown?.sourceMode">切换回富文本后可采用。</span>
          <span v-else-if="currentText !== proposal.source">原文已变化，请手动复制需要的建议。</span>
          <el-button @click="emit('endRewrite', partKey)">放弃建议</el-button>
          <el-button type="primary" :disabled="!proposal.after.trim() || disabled || !!activeTask || markdown?.sourceMode || currentText !== proposal.source" @click="applyProposal">采用</el-button>
        </footer>
      </div>
    </section>
    <episodeStudio v-if="studioVisible && activeEpisode && generate && document.kind === 'script'" :key="activeEpisode.id" :document="document" :episode="activeEpisode" :generate="generate" :task="activeTask" :disabled="disabled || !!proposal || rewriting" @change="emit('change')" @close="studioVisible = false" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from "vue";
import { ElButton, ElInput, ElInputNumber, ElMessage, ElMessageBox } from "element-plus";
import { IconPlus, IconTrash } from "@tabler/icons-vue";
import markdownEditor from "@lum/node-text/markdownEditor";
import { markdownDom } from "@lum/node-text/markdownContent";
import { episodeLabel, episodeSeconds, headingsOf, scriptSections, type ScriptDocument, type ScriptSectionKey } from "@lum/node-shared/scriptDocument";
import episodeStudio from "./episodeStudio.vue";
import { setPlan, snapshotEpisode, type StudioGenerate, type StudioTask } from "./studio";

export type ScriptPart = { type: "section"; key: ScriptSectionKey } | { type: "episode"; id: string };
type RewriteRange = { key: string; source: string; structure: string; from: number; to: number };
export type RewriteInput = RewriteRange & { selected: string; instruction: string; context: string; partTitle: string };
export type RewriteTask = RewriteRange & { before: string; after: string; controller?: AbortController };

const props = withDefaults(defineProps<{
  document: ScriptDocument;
  active?: boolean;
  disabled?: boolean;
  generate?: StudioGenerate;
  tasks?: ReadonlyMap<string, StudioTask>;
  rewrites?: ReadonlyMap<string, RewriteTask>;
  rewrite?: (input: RewriteInput) => Promise<void>;
  /** 把选区作为引用带入 Agent 对话。 */
  addToChat?: (input: { selected: string; partTitle: string }) => void;
}>(), { active: true });
const emit = defineEmits<{ change: []; endRewrite: [key: string] }>();
const part = defineModel<ScriptPart>("part", { default: () => ({ type: "section", key: "outline" }) });
const markdown = ref<{ editor?: import("@tiptap/core").Editor; sourceMode?: boolean }>();
const editorHost = ref<HTMLElement>();
type SelectionRange = { from: number; to: number; text: string; top: number; valid: () => boolean };
const selection = shallowRef<SelectionRange>();
const instruction = ref("");
const studioVisible = ref(false);
const plannedCount = computed(() => props.document.setup?.episodes ?? Math.min(100, props.document.episodes.length || 5));
const plannedMinutes = computed(() => props.document.setup?.episodeMinutes ?? 3);

const activeEpisode = computed(() => part.value.type === "episode" ? props.document.episodes.find(item => item.id === (part.value as { id: string }).id) : undefined);
const activeTask = computed(() => activeEpisode.value ? props.tasks?.get(activeEpisode.value.id) : undefined);
const partKey = computed(() => part.value.type === "section" ? part.value.key : `episode:${part.value.id}`);
const proposal = computed(() => props.rewrites?.get(partKey.value));
const rewriting = computed(() => !!proposal.value?.controller);
function rewriteStatus(key: string) { return props.rewrites?.get(key)?.controller ? "改写中" : "待核对"; }
const partTitle = computed(() => part.value.type === "section" ? scriptSections.find(item => item.key === (part.value as { key: string }).key)!.label : activeEpisode.value?.title ?? "本集");
const currentText = computed(() => part.value.type === "section" ? props.document.sections[part.value.key] : activeEpisode.value?.content ?? "");
const currentHeadings = computed(() => headingsOf(currentText.value, [2, 3]).slice(0, 80));
watch([partKey, currentText, () => markdown.value?.sourceMode], () => {
  selection.value = undefined;
  instruction.value = "";
});
watch(activeEpisode, episode => {
  if (!episode && part.value.type === "episode") select({ type: "section", key: "outline" });
}, { immediate: true });

function isActive(target: ScriptPart) {
  return target.type === "section" ? part.value.type === "section" && part.value.key === target.key : part.value.type === "episode" && part.value.id === target.id;
}
function select(target: ScriptPart) {
  selection.value = undefined;
  part.value = target;
}
function setCurrentText(value: string) {
  if (part.value.type === "section") props.document.sections[part.value.key] = value;
  else if (activeEpisode.value) activeEpisode.value.content = value;
  props.document.updatedAt = new Date().toISOString();
  emit("change");
}
function updatePlan(count?: number, minutes?: number) {
  if (!count || !minutes || props.disabled) return;
  setPlan(props.document, count, minutes);
  emit("change");
}
function updateDuration(seconds?: number) {
  if (!activeEpisode.value || props.disabled) return;
  activeEpisode.value.durationSeconds = seconds;
  emit("change");
}
function addEpisode() {
  const index = props.document.episodes.length + 1;
  const title = props.document.kind === "novel" ? `第${index}章` : `第${index}集`;
  const episode = { id: crypto.randomUUID(), title, content: `# ${title}\n\n` };
  props.document.episodes.push(episode);
  emit("change");
  select({ type: "episode", id: episode.id });
}
async function removeEpisode(id: string) {
  const episode = props.document.episodes.find(item => item.id === id);
  if (!episode) return;
  const confirmed = await ElMessageBox.confirm(`删除「${episode.title}」后，本集正文会从剧本节点移除。`, "删除本集", { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消" }).then(() => true, () => false);
  if (!confirmed || props.tasks?.has(id) || props.rewrites?.has("episode:" + id) || !props.document.episodes.includes(episode)) return;
  props.document.episodes = props.document.episodes.filter(item => item.id !== id);
  emit("change");
  select({ type: "section", key: "outline" });
}
async function jumpTo(text: string) {
  await nextTick();
  const headings = editorHost.value?.querySelectorAll<HTMLElement>("h2, h3, h1");
  const target = [...headings ?? []].find(item => item.textContent?.trim() === text.trim());
  target?.scrollIntoView({ block: "start", behavior: "smooth" });
}

function updateSelection() {
  const editor = markdown.value?.editor;
  if (!editor || markdown.value?.sourceMode || proposal.value || props.disabled || activeTask.value) { selection.value = undefined; return; }
  const { from, to, empty } = editor.state.selection;
  if (empty) { selection.value = undefined; return; }
  const doc = editor.state.doc;
  const source = currentText.value;
  const key = partKey.value;
  const text = doc.textBetween(from, to, "\n");
  if (!text.trim()) { selection.value = undefined; return; }
  const valid = () => props.active && !props.disabled && partKey.value === key && source === currentText.value &&
    markdown.value?.editor === editor && !editor.isDestroyed && !markdown.value?.sourceMode && doc === editor.state.doc;
  const host = editorHost.value!.getBoundingClientRect();
  const coords = editor.view.coordsAtPos(to);
  selection.value = { from, to, text, valid, top: Math.max(8, Math.min(host.height - 56, coords.bottom - host.top + 8)) };
}
async function sendSelection() {
  const current = selection.value;
  const doc = markdown.value?.editor?.state.doc;
  if (!doc || !current?.valid() || !props.rewrite || !instruction.value.trim() || proposal.value || activeTask.value) return;
  const before = doc.textBetween(Math.max(0, current.from - 5800), current.from, "\n");
  const next = doc.textBetween(current.to, Math.min(doc.content.size, current.to + 5800), "\n");
  const context = before + "\n【选区位置】\n" + next;
  selection.value = undefined;
  await props.rewrite({ key: partKey.value, source: currentText.value, structure: JSON.stringify(doc.toJSON()),
    from: current.from, to: current.to, selected: current.text, instruction: instruction.value.trim(), context, partTitle: partTitle.value });
}
function applyProposal() {
  const value = proposal.value;
  const editor = markdown.value?.editor;
  if (!editor || editor.isDestroyed || !props.active || props.disabled || activeTask.value || !value || value.controller || !value.after.trim()) return;
  const { from, to, after } = value;
  // 重新打开后编辑器实例已变。核对正文、富文本结构以及原坐标的文字，避免替换同文的另一处。
  const doc = editor.state.doc;
  if (value.key !== partKey.value || currentText.value !== value.source || from < 0 || from >= to || to > doc.content.size ||
      JSON.stringify(doc.toJSON()) !== value.structure || doc.textBetween(from, to, "\n") !== value.before) {
    ElMessage.warning("原稿或选段位置已变化，建议已保留，请手动复制需要的内容。");
    return;
  }
  if (activeEpisode.value) snapshotEpisode(activeEpisode.value);
  const chain = editor.chain().focus();
  if (!after.includes("\n") && !/[*_~#]/.test(after)) {
    chain.command(({ tr }) => { tr.insertText(after, from, to); return true; }).run();
  } else {
    const dom = markdownDom(after);
    const content = dom.children.length === 1 && dom.firstElementChild?.tagName === "P" ? dom.firstElementChild.innerHTML : dom.innerHTML;
    if (!content.trim() || !chain.insertContentAt({ from, to }, content).run()) { ElMessage.warning("无法插入这段内容，请检查格式。"); return; }
  }
  emit("endRewrite", value.key);
  instruction.value = "";
}
function sendToChat() {
  const current = selection.value;
  if (!current?.valid() || !props.addToChat) return;
  props.addToChat({ selected: current.text, partTitle: partTitle.value });
  selection.value = undefined;
}
defineExpose({ select });
</script>

<style lang="scss" scoped>
.scriptEditor {
  position: relative;
  display: flex;
  gap: 16px;
  height: 100%;
  min-height: 0;

  .tocPanel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 220px;
    flex-shrink: 0;
    min-height: 0;

    .titleInput :deep(.el-input__inner) { font-weight: 600; }

    .plan {
      display: grid;
      gap: 6px;
      padding: 10px;
      background: var(--el-fill-color-lighter);
      border-radius: 8px;
      font-size: 12px;
      label { display: flex; align-items: center; justify-content: space-between; }
      .el-input-number { width: 100px; }
      small { color: var(--el-text-color-secondary); }
    }

    .tocTree {
      flex: 1;
      min-height: 0;
      overflow: auto;
      display: flex;
      flex-direction: column;
      gap: 2px;

      .tocItem, .tocChild {
        flex-shrink: 0;
        display: block;
        width: 100%;
        padding: 6px 10px;
        border: 0;
        border-radius: 6px;
        background: transparent;
        color: var(--el-text-color-regular);
        font: inherit;
        font-size: 13px;
        text-align: left;
        cursor: pointer;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;

        small { float: right; margin-left: 6px; color: var(--el-color-primary); }
        &:hover { background: var(--el-fill-color-light); }
        &.active { color: var(--el-color-primary); background: var(--el-color-primary-light-9); font-weight: 600; }
      }

      .tocChild {
        padding: 3px 10px 3px 22px;
        color: var(--el-text-color-secondary);
        font-size: 12px;

        &.level3 { padding-left: 34px; }
      }

      .tocGroup {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 8px;
        padding: 4px 10px;
        color: var(--el-text-color-secondary);
        font-size: 12px;
      }

      .tocEmpty { margin: 4px 10px; color: var(--el-text-color-placeholder); font-size: 12px; line-height: 1.6; }
    }
  }

  .bodyPanel {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    min-height: 0;

    .episodeHeader {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
      flex-shrink: 0;
      .episodeTitle { flex: 1 1 120px; min-width: 100px; }
      .duration { display: flex; align-items: center; gap: 5px; font-size: 13px; }
      .el-input-number { width: 90px; }
      .el-button + .el-button { margin-left: 0; }
    }

    .editorHost {
      position: relative;
      flex: 1;
      min-height: 0;

      .selectionBar {
        position: absolute;
        left: 50%;
        z-index: 3;
        display: flex;
        gap: 6px;
        width: min(560px, 90%);
        padding: 8px;
        border: 1px solid var(--el-border-color);
        border-radius: 10px;
        background: var(--el-bg-color-overlay);
        box-shadow: var(--el-box-shadow);
        transform: translateX(-50%);

        .el-button { margin: 0; }
      }
    }

    .proposal {
      flex-shrink: 0;
      padding: 12px;
      border: 1px solid var(--el-color-primary-light-5);
      border-radius: 10px;
      background: var(--el-fill-color-lighter);

      .proposalColumns {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 12px;

        small { color: var(--el-text-color-secondary); }
        p { max-height: 210px; overflow: auto; margin: 4px 0 0; white-space: pre-wrap; color: var(--el-text-color-secondary); text-decoration: line-through; }
      }

      footer {
        display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 8px;
        span { margin-right: auto; color: var(--el-text-color-secondary); font-size: 13px; }
      }
    }
  }
}
</style>
