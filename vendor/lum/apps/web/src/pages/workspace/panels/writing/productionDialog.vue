<template>
  <el-dialog :modelValue="true" title="送入制作" class="writingProductionDialog" width="min(860px, 94vw)" alignCenter appendToBody
    :showClose="!busy" :closeOnClickModal="false" :closeOnPressEscape="!busy" @close="emit('close')">
    <div class="productionLayout">
      <section>
        <h3><icon-send :size="16" />发送目标</h3>
        <label class="target" :class="{ selected: script }">
          <input v-model="script" type="checkbox" :disabled="busy || !hasText" />
          <span>
            <strong>工作流 · 脚本节点</strong>
            <small v-if="hasText && shooting">按原稿时码拆镜，保留正文节点、手改内容和已有素材。</small>
            <small v-else-if="hasText">将本集正文放入文本节点并连接脚本。选中资料可在脚本的「编剧资料」查看。</small>
            <small v-else>填写{{ manuscript }}后可送入脚本。</small>
            <small v-if="script && breakdown.summary" class="breakdown">{{ breakdown.summary }}</small>
          </span>
        </label>
        <div v-if="shooting && script" class="target boardTarget" :class="{ selected: storyboard }">
          <input id="sendStoryboard" v-model="storyboard" type="checkbox" :disabled="busy" />
          <div>
            <label for="sendStoryboard"><strong>同步到故事板</strong></label>
            <template v-if="storyboard">
              <small v-if="!board">{{ boardError || '读取当前作品…' }}</small>
              <small v-else-if="!board.workId">送入后先创建作品，选择画幅和风格，再核对分镜。</small>
              <template v-else>
                <small>作品 · {{ board.title }}</small>
                <select v-model="episodeId" :disabled="busy" aria-label="接收分镜的剧集">
                  <option v-for="ep in board.episodes" :key="ep.id" :value="ep.id">
                    {{ ep.name }}{{ ep.linked ? ' · 已关联' : ep.empty ? ' · 空白' : '' }}
                  </option>
                  <option v-if="board.series" value="">＋ 新建一集</option>
                </select>
                <small>{{ targetHint }}</small>
              </template>
            </template>
            <small v-else>仅更新脚本，之后可从节点送入故事板。</small>
          </div>
        </div>
        <label class="target" :class="{ selected: handbook }">
          <input v-model="handbook" type="checkbox" :disabled="busy" />
          <span>
            <strong>导演手册</strong>
            <small>用大纲和设定补充空白项，保留已有内容。单项最多保留 1200 字。</small>
          </span>
        </label>
        <label class="target" :class="{ selected: assets }">
          <input v-model="assets" type="checkbox" :disabled="busy" />
          <span>
            <strong>{{ production.board ? '另存所选设定到资产中心' : '故事板 · 当前作品资产中心' }}</strong>
            <small v-if="production.board">分镜自带本镜引用。勾选后另存所选的 {{ assetCount }} 项角色、场景和道具，跳过同类同名资产。</small>
            <small v-else>仅添加所选角色、场景和道具。共 {{ assetCount }} 项，跳过同类同名资产。</small>
          </span>
        </label>
      </section>
      <section>
        <h3><icon-books :size="16" />{{ chapter.title || '当前集' }}</h3>
        <div class="scope">
          <span>{{ script ? '附带' + manuscript + ' · ' + chapter.text.length.toLocaleString() + ' 字符' : '不发送' + manuscript }}</span>
          <label v-if="script && chapter.outline.trim()">
            <input v-model="episodeOutline" type="checkbox" :disabled="busy" />
            分集大纲
          </label>
          <label title="全剧大纲包含跨集信息">
            <input v-model="outline" type="checkbox" :disabled="busy || !studio.outline.trim() || (!script && !handbook)" />
            全剧大纲
          </label>
        </div>
        <div class="selection">
          <strong>设定与记忆 {{ selected.length }} / {{ available.length }}</strong>
          <button type="button" :disabled="busy || selected.length === available.length" @click="selectAll">全选</button>
          <button type="button" :disabled="busy || !selected.length" @click="ids = []">全不选</button>
        </div>
        <div v-if="available.length" class="records" aria-label="选择要发送的编剧资料">
          <div v-for="note in available" :key="note.id" class="record">
            <input v-model="ids" type="checkbox" :value="note.id" :disabled="busy" :aria-label="'选择' + note.title" />
            <details>
              <summary>
                <span>{{ noteLabels[note.kind] }}</span>{{ note.title }}
                <small>{{ note.chapterId ? '本集' : '公用' }}</small>
              </summary>
              <p>{{ note.body }}</p>
            </details>
          </div>
        </div>
        <p v-else>本集和公用资料中暂无完整条目。</p>
        <small>只列出本集和公用条目，其他集的正文和专属资料不会发送。</small>
      </section>
    </div>
    <p v-if="message" class="feedback" role="status">{{ message }}</p>
    <p v-if="issue" class="feedback issue" role="alert">{{ issue }}</p>
    <template #footer>
      <div class="productionFooter">
        <small>{{ script && shooting ? '本地解析拍摄稿，不调用 AI，不生成图片或视频。' : '保留写作原稿，不自动生成分镜、图片或视频。' }}</small>
        <el-button :disabled="busy" @click="emit('close')">关闭</el-button>
        <el-button type="primary" :loading="busy" :disabled="busy || !!issue" @click="send">
          {{ busy ? '正在发送' : script ? '送入制作' : '同步资料' }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { ElButton, ElDialog } from "element-plus";
import { IconBooks, IconSend } from "@tabler/icons-vue";
import { importOriginalScript } from "@lum/node-shot-script/importOriginalScript";
import type { Chapter } from "./useWritingProject";
import { noteLabels, type WritingStudio } from "./writingStudio";
import { writingAssets, writingScriptContext, type WritingBoardOptions, type WritingProduction } from "./writingProduction";

const props = defineProps<{ chapter: Chapter; studio: WritingStudio; busy: boolean; message: string; shooting: boolean; changed: boolean;
  sendByDefault: boolean; readBoard: () => Promise<WritingBoardOptions>; pendingDraft: boolean }>();
const manuscript = computed(() => props.shooting ? "拍摄剧本" : "本集正文");
const emit = defineEmits<{ close: []; send: [production: WritingProduction, script: boolean] }>();
const chapterId = props.chapter.id;
const bookId = props.studio.bookId;
const hasText = computed(() => !!props.chapter.text.trim());
const script = ref(props.sendByDefault && hasText.value);
const episodeOutline = ref(true);
const storyboard = ref(props.shooting);
const board = ref<WritingBoardOptions>();
const episodeId = ref(""), boardError = ref("");
const targetHint = computed(() => {
  const target = board.value?.episodes.find(ep => ep.id === episodeId.value);
  if (!target) return "以当前集名新建，不改动其他集。";
  if (target.linked) return "只更新对应镜头，双方都改过的内容先核对。";
  return target.empty ? "按场次和切镜时码写入本集。" : "此集已有其他内容，将先打开分镜预览。";
});
onMounted(async () => {
  if (!props.shooting) return;
  try {
    const info = await props.readBoard();
    board.value = info;
    const existing = info.episodes.find(ep => ep.linked) ?? info.episodes.find(ep => ep.empty);
    episodeId.value = existing?.id ?? (info.series ? "" : info.episodes[0]?.id ?? "");
  } catch (cause) {
    boardError.value = cause instanceof Error ? cause.message : "故事板读取失败，可取消勾选后单独送入工作流。";
  }
});
const breakdown = computed(() => {
  const { text, title } = props.chapter;
  if (!props.shooting || !text.trim() || text.length > 100000) return {};
  try {
    const missing: number[] = [];
    const doc = importOriginalScript(text, title, { onDefaultDuration: n => missing.push(n) });
    const seconds = Math.round(doc.shots.reduce((sum, shot) => sum + shot.duration, 0) * 10) / 10;
    if (missing.length) return { error: "第 " + missing[0] + " 镜缺少时长，请补充起止时间码或单镜时长。" };
    return { summary: doc.shots.length + " 镜 · " + seconds + " 秒 · " + doc.assets.length + " 项剧本资产" };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "请检查拍摄剧本格式。" };
  }
});
const handbook = ref(false), assets = ref(false), outline = ref(false);
const available = computed(() => props.studio.notes.filter(note => (!note.chapterId || note.chapterId === chapterId)
  && note.title.trim() && note.body.trim()));
const ids = ref(available.value.map(note => note.id));
const selected = computed(() => {
  const checked = new Set(ids.value);
  return available.value.filter(note => checked.has(note.id));
});
const assetCount = computed(() => selected.value.filter(note => ["character", "scene", "prop"].includes(note.kind)).length);
const production = computed<WritingProduction>(() => ({
  notes: selected.value.map(note => ({ ...note })),
  outline: (script.value || handbook.value) && outline.value ? props.studio.outline : "",
  episodeOutline: script.value && episodeOutline.value ? props.chapter.outline : undefined,
  board: script.value && storyboard.value && board.value
    ? { canvasPath: board.value.canvasPath, workId: board.value.workId, episodeId: episodeId.value } : undefined,
  assets: assets.value,
  handbook: handbook.value,
}));
const issue = computed(() => {
  if (chapterId !== props.chapter.id || bookId !== props.studio.bookId) return "当前稿件已切换，请重新选择资料。";
  if (!script.value && !handbook.value && !assets.value) return "请选择发送目标。";
  if (script.value && !hasText.value) return "请先填写" + manuscript.value + "。";
  if (script.value && props.pendingDraft) return "请先等待当前稿件生成完成并核对结果。";
  if (script.value && storyboard.value && !board.value) return boardError.value ? "可先取消勾选故事板，单独送入工作流。" : "正在准备故事板。";
  if (script.value && props.changed) return "正文已修改，请先核对拍摄稿或重新转换。";
  if (script.value && breakdown.value.error) return breakdown.value.error;
  if (script.value && props.chapter.text.length > 100000) return "单次送入脚本最多 10 万个字符，请先拆分稿件。";
  if (handbook.value && !production.value.outline.trim() && !selected.value.length) return "请为导演手册选择大纲或设定。";
  if (assets.value && !assetCount.value) return "请为资产中心选择角色、场景或道具。";
  if (assets.value && production.value.board && !production.value.board.workId) return "请先取消另存设定。创建作品后可单独同步资产中心。";
  try {
    if (script.value) writingScriptContext(production.value);
    else if (assets.value) writingAssets(selected.value);
  } catch (error) {
    return error instanceof Error ? error.message : "请核对所选资料。";
  }
  return "";
});
function selectAll() {
  ids.value = available.value.map(note => note.id);
}
function send() {
  if (!props.busy && !issue.value) emit("send", production.value, script.value);
}
</script>

<style lang="scss">
.el-dialog.writingProductionDialog {
  --el-dialog-bg-color: var(--studio-paper);
  --el-text-color-primary: var(--studio-ink);
  --el-dialog-padding-primary: 20px;
  --el-dialog-border-radius: 18px;
  border: 1px solid var(--studio-edge);
  backdrop-filter: var(--studio-blur);
  box-shadow: var(--studio-shadow), 0 28px 90px #07171738;
  color: var(--studio-ink);
  line-height: 1.6;
  overflow-wrap: anywhere;
  small { font-size: 12px; color: var(--studio-muted); }
  p { margin: 0; }
  .productionLayout {
    color: var(--studio-ink);
    max-height: 64dvh;
    overflow-y: auto;
    display: grid;
    grid-template-columns: 2fr 3fr;
    gap: 20px;
    section { min-width: 0; }
    h3, .target, .scope, .selection, .record { display: flex; gap: 9px; align-items: center; }
    h3 { margin: 0 0 12px; font-weight: 600; font-size: 15px; svg { color: var(--studio-accent); flex: none; } }
    input { accent-color: var(--studio-accent); width: 16px; height: 16px; cursor: pointer; }
    .target {
      padding: 12px;
      align-items: flex-start;
      margin-bottom: 8px;
      border: 1px solid var(--studio-line);
      background: var(--studio-soft);
      border-radius: 12px;
      cursor: pointer;
      &.selected { background: var(--studio-tint); }
      input { flex: none; margin-top: 3px; }
      small { display: block; margin-top: 4px; }
      .breakdown { color: var(--studio-accent); font-weight: 600; }
    }
    .boardTarget {
      cursor: default;
      > div { min-width: 0; flex: 1; }
      label { cursor: pointer; }
      select {
        width: 100%;
        margin-top: 6px;
        padding: 6px 8px;
        font: inherit;
        font-size: 13px;
        border: 1px solid var(--studio-line);
        border-radius: 7px;
        color: var(--studio-ink);
        background: var(--studio-soft);
        option { background: var(--el-bg-color); color: var(--el-text-color-primary); }
      }
    }
    .scope, .selection {
      flex-wrap: wrap;
      font-size: 13px;
      margin-bottom: 8px;
      > :first-child { margin-right: auto; }
    }
    .scope {
      border-bottom: 1px solid var(--studio-line);
      padding-bottom: 8px;
      label { cursor: pointer; display: inline-flex; align-items: center; gap: 6px; }
    }
    .selection button {
      padding: 3px 8px;
      cursor: pointer;
      color: var(--studio-accent);
      border: none;
      border-radius: 6px;
      background: var(--studio-soft);
      &:hover:enabled { background: var(--studio-hover); }
    }
    :disabled { cursor: not-allowed; opacity: .55; }
    .records {
      max-height: min(36dvh, 320px);
      overflow: auto;
      background: var(--studio-soft);
      border: 1px solid var(--studio-line);
      border-radius: 10px;
      margin-bottom: 8px;
      .record {
        padding: 8px 10px;
        align-items: flex-start;
        &:hover { background: var(--studio-hover); }
        & + .record { border-top: 1px solid var(--studio-line); }
        input { margin-top: 3px; flex: none; }
        details {
          flex: 1;
          min-width: 0;
          summary {
            cursor: pointer;
            span { font-size: 12px; color: var(--studio-accent); margin-right: 7px; }
            small { float: right; }
          }
          p { margin: 5px 4px; font-size: 13px; color: var(--studio-muted); white-space: pre-wrap; }
        }
      }
    }
    @media (max-width: 690px) { grid-template-columns: 1fr; gap: 10px; }
  }
  .feedback { margin-top: 10px; color: var(--studio-ink); &.issue { color: var(--el-color-danger); } }
  .productionFooter {
    border-top: 1px solid var(--studio-line);
    padding-top: 14px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    small { margin-right: auto; }
    .el-button { margin: 0; }
    .el-button--primary { color: var(--studio-solid); background: var(--studio-accent); border-color: var(--studio-accent); }
  }
}
</style>
