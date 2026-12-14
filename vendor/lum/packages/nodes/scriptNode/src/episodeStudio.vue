<template>
  <aside class="episodeStudio nodrag nowheel" aria-label="AI 编剧工作室">
    <header>
      <strong>AI 编剧工作室</strong>
      <span>{{ episodeSeconds(document, episode) }} 秒</span>
      <el-button text :icon="IconX" aria-label="收起工作室" @click="emit('close')" />
    </header>
    <div class="studioBody">
      <div class="controls">
        <el-radio-group v-model="mode" size="small" :disabled="busy || disabled" aria-label="编剧模式">
          <el-radio-button v-for="(value, key) in modes" :key="key" :value="key">{{ value.label }}</el-radio-button>
        </el-radio-group>
        <p>{{ modes[mode].tip }}</p>
        <el-input v-model="instruction" type="textarea" :rows="2" :disabled="busy || disabled" placeholder="例如保留结尾反转，让争执更克制" aria-label="本集创作要求" />
        <el-select v-if="readCharacters" v-model="actorIds" multiple filterable clearable collapseTags collapseTagsTooltip size="small" placeholder="选用资产中心角色图（可选）" aria-label="角色参考图" :disabled="busy || disabled" :loading="loadingActors" @visibleChange="loadActors">
          <el-option v-for="actor in actors" :key="actor.id" :value="actor.id" :label="actor.name" />
        </el-select>
        <p>使用所选文本模型、项目手册和已连接的参考资料。切集或收起面板会停止生成。</p>
        <div class="actions">
          <el-button type="primary" size="small" :loading="busy" :disabled="disabled || !episode.content.trim()" @click="generateDraft">{{ episode.draft ? '重新生成候选稿' : '生成本集候选稿' }}</el-button>
          <el-button v-if="busy" size="small" @click="controller?.abort()">停止</el-button>
          <el-button v-else text size="small" :disabled="disabled" @click="saveVersion">保存当前版本</el-button>
        </div>
      </div>
      <nav aria-label="本集稿件">
        <button v-for="(label, key) in pages" :key="key" :aria-pressed="page === key" type="button" @click="page = key">{{ label }}</button>
      </nav>
      <template v-if="page === 'draft'">
        <template v-if="episode.draft">
          <p class="meta">{{ modes[episode.draft.design.mode].label }} · {{ dateLabel(episode.draft.savedAt) }} · 随剧本保存</p>
          <p v-if="stale" class="warning">本集标题、正文或时长已变更。请重新生成，或恢复原版本后采用。</p>
          <template v-if="episode.draft.design.mode !== 'protect'">
            <strong>候选正文</strong>
            <el-input :modelValue="episode.draft.content" type="textarea" :rows="10" :disabled="busy || disabled || stale" aria-label="候选正文" maxlength="2000000" @input="editDraft" />
          </template>
          <div class="actions">
            <el-button size="small" type="primary" :disabled="busy || disabled || stale" @click="adopt">{{ episode.draft.design.mode === 'protect' ? '采用设计，保留原稿' : '采用正文与设计' }}</el-button>
            <el-button text size="small" :disabled="busy || disabled" @click="discard">丢弃候选稿</el-button>
          </div>
          <designView :design="episode.draft.design" />
        </template>
        <p v-else class="meta">生成后可在这里核对本集设计。采用前不会变更正文或拆镜依据。</p>
      </template>
      <template v-else-if="page === 'design'">
        <template v-if="episode.design">
          <p v-if="activeDesign" class="meta">{{ modes[episode.design.mode].label }} · 拆镜时可使用此设计</p>
          <p v-else class="warning">当前内容与已采用设计不匹配，拆镜时将跳过该设计。</p>
          <designView :design="episode.design">
            <el-button v-if="episode.design.assets.length" type="primary" plain size="small" :disabled="busy || disabled || !activeDesign" @click="mergeAssets">追加至资产清单，跳过同名项</el-button>
          </designView>
        </template>
        <p v-else class="meta">暂无已采用的设计。</p>
      </template>
      <template v-else>
        <p class="meta">采用和回退时会先保存当前版本，保留最近 {{ episodeHistoryLimit }} 个版本。历史不含全剧设置和资产清单。</p>
        <details v-for="version in episode.versions" :key="version.id" class="version">
          <summary>{{ dateLabel(version.savedAt) }} · {{ version.content.length }} 字</summary>
          <p>{{ version.title }}</p>
          <pre>{{ version.content }}</pre>
          <el-button size="small" :disabled="busy || disabled" @click="restore(version.id)">恢复此版本</el-button>
          <designView v-if="version.design" :design="version.design" />
        </details>
      </template>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, inject, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElButton, ElInput, ElMessage, ElMessageBox, ElOption, ElRadioButton, ElRadioGroup, ElSelect } from "element-plus";
import { IconX } from "@tabler/icons-vue";
import { episodeDesignPrompt, episodeHistoryLimit, episodeSeconds, type ScriptDocument, type ScriptEpisode } from "@lum/node-shared/scriptDocument";
import { stageCharactersKey, type StageCharacter } from "@lum/node-shared/stageCharacters";
import designView from "./designView.vue";
import {
  adoptDraft, extractAssets, modes, parseStudioResponse, restoreVersion, saveDraft, snapshotEpisode, studioRequest, studioSource,
  type StudioGenerate, type StudioMode,
} from "./studio";

const props = defineProps<{ document: ScriptDocument; episode: ScriptEpisode; generate: StudioGenerate; disabled?: boolean }>();
const emit = defineEmits<{ change: []; close: [] }>();
const pages = { draft: "候选稿", design: "已采用", versions: "历史版本" };
const page = ref<keyof typeof pages>(props.episode.draft || !props.episode.design ? "draft" : "design");
const mode = ref<StudioMode>(props.episode.draft?.design.mode ?? "protect");
const instruction = ref("");
const controller = shallowRef<AbortController>();
const busy = computed(() => !!controller.value);
const source = computed(() => studioSource(props.document, props.episode));
const stale = computed(() => props.episode.draft?.source !== source.value);
const activeDesign = computed(() => !!episodeDesignPrompt(props.episode));
const readCharacters = inject(stageCharactersKey, undefined);
const actors = ref<StageCharacter[]>([]);
const actorIds = ref<string[]>([]);
const loadingActors = ref(false);
let disposed = false;
onScopeDispose(() => { disposed = true; controller.value?.abort(); });
watch(() => props.episode.draft, draft => { if (draft) page.value = "draft"; });

function dateLabel(value: string) {
  return new Date(value).toLocaleString("zh-CN", { hour12: false });
}
function report(error: unknown) {
  if (!disposed) ElMessage.error(error instanceof Error ? error.message : "编剧操作失败。");
}
async function loadActors(open: boolean) {
  if (!open || !readCharacters || loadingActors.value) return;
  loadingActors.value = true;
  try { actors.value = await readCharacters(); }
  catch (error) { report(error); }
  finally { loadingActors.value = false; }
}
async function confirmChange(message: string, action: string) {
  const current = source.value;
  const draftId = props.episode.draft?.id;
  const confirmed = await ElMessageBox.confirm(message, action, { confirmButtonText: action, cancelButtonText: "取消", type: "warning" }).then(() => true, () => false);
  if (!confirmed || disposed || props.disabled || busy.value) return false;
  if (current === source.value && draftId === props.episode.draft?.id) return true;
  ElMessage.warning("本集已有变化，请重新确认。");
  return false;
}
async function generateDraft() {
  if (busy.value || props.disabled) return;
  const previousId = props.episode.draft?.id;
  if (previousId && !await confirmChange("新稿生成成功后会替换当前候选稿，已采用版本保持不变。", "重新生成")) return;
  const { document, episode } = props;
  const selected = mode.value;
  const original = source.value;
  const task = new AbortController();
  controller.value = task;
  try {
    const { prompt, system } = studioRequest(document, episode, selected, instruction.value);
    const result = await props.generate(prompt, system, task.signal, [...actorIds.value]);
    if (disposed || task.signal.aborted || props.episode !== episode || props.document !== document) return;
    saveDraft(document, episode, original, previousId, parseStudioResponse(result, selected));
    emit("change");
    page.value = "draft";
    ElMessage.success("候选稿已生成，请核对后采用。");
  } catch (error) { if (!task.signal.aborted) report(error); }
  finally { controller.value = undefined; }
}
function editDraft(content: string) {
  const draft = props.episode.draft;
  if (!draft || busy.value || props.disabled || stale.value || draft.design.mode === "protect") return;
  Object.assign(draft, { content, id: crypto.randomUUID(), savedAt: new Date().toISOString() });
  emit("change");
}
async function adopt() {
  const draft = props.episode.draft;
  if (!draft || !await confirmChange(draft.design.mode === "protect" ? "只更新本集设计，正文保持原样。" : "用候选稿替换本集正文。当前版本会自动保存，之后可在历史版本中恢复。", "采用")) return;
  try {
    adoptDraft(props.document, props.episode, draft.id);
    emit("change");
    page.value = "design";
  } catch (error) { report(error); }
}
async function discard() {
  if (!await confirmChange("丢弃后无法恢复这份候选稿。正文和已采用的设计均保留。", "丢弃")) return;
  delete props.episode.draft;
  emit("change");
}
function saveVersion() {
  snapshotEpisode(props.episode);
  emit("change");
  page.value = "versions";
}
async function restore(id: string) {
  if (!await confirmChange("恢复当时的正文、标题、单集时长设置和设计。当前版本会先保存。", "恢复版本")) return;
  try {
    restoreVersion(props.episode, id);
    emit("change");
    ElMessage.success("已恢复版本。");
  } catch (error) { report(error); }
}
function mergeAssets() {
  try {
    const added = extractAssets(props.document, props.episode);
    if (added.length) emit("change");
    ElMessage.info(added.length ? "已追加 " + added.length + " 项，可在节点工具栏生成设定图。" : "这些资产已在清单中。");
  } catch (error) { report(error); }
}
</script>

<style lang="scss" scoped>
.episodeStudio {
  display: flex;
  flex-direction: column;
  flex: 0 0 clamp(340px, 30vw, 460px);
  min-height: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 10px;
  overflow: hidden;
  background: var(--el-bg-color);
  font-size: 13px;
  line-height: 1.65;
  header {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--el-border-color-light);
    strong { color: var(--el-text-color-primary); font-size: 15px; }
    span { flex: 1; color: var(--el-text-color-secondary); }
  }
  .studioBody {
    padding: 14px;
    min-height: 0;
    overflow: auto;
    overflow-wrap: anywhere;
    .controls {
      display: grid;
      gap: 8px;
      p { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; }
    }
    .actions {
      display: flex;
      gap: 8px;
      align-items: center;
      margin: 8px 0;
      .el-button { margin-left: 0; }
    }
    nav {
      display: flex;
      position: sticky;
      top: -14px;
      z-index: 1;
      background: var(--el-bg-color);
      border-bottom: 1px solid var(--el-border-color);
      button {
        flex: 1;
        border: 0;
        border-bottom: 2px solid transparent;
        padding: 9px 4px;
        cursor: pointer;
        color: var(--el-text-color-regular);
        font: inherit;
        background: transparent;
        &[aria-pressed="true"] { border-color: currentColor; color: var(--el-color-primary); font-weight: 600; }
      }
    }
    .warning { color: var(--el-color-warning); }
    .meta { color: var(--el-text-color-secondary); font-size: 12px; }
    .version {
      padding: 8px 0;
      border-top: 1px solid var(--el-border-color-light);
      summary { cursor: pointer; }
      pre { max-height: 280px; overflow: auto; white-space: pre-wrap; font: inherit; }
    }
  }
  @media (max-width: 1120px) {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 4;
    width: min(390px, 100%);
    box-shadow: var(--el-box-shadow);
  }
}
</style>
