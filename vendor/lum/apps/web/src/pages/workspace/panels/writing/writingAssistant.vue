<template>
  <section class="writingAssistant" aria-label="AI 编剧">
    <header class="assistantHeader">
      <icon-sparkles :size="18" aria-hidden="true" />
      <strong>AI 编剧</strong>
      <span v-if="turns.length">{{ turns.length }} 轮对话</span>
      <button type="button" class="iconOnly" :title="busy ? '收起后继续生成' : '收起 AI 编剧'" aria-label="收起 AI 编剧" @click="emit('close')">
        <icon-layout-sidebar-right-collapse :size="17" />
      </button>
    </header>
    <div class="targetBar">
      <icon-file-text :size="15" aria-hidden="true" />
      <strong :title="targetLabel">{{ targetLabel }}</strong>
      <select v-if="mode === '对话' && session.text.trim() && !hasSelection && !busy && preview === null" class="scopePicker"
        :value="session.wholeDraft ? 'whole' : 'local'" aria-label="改稿范围" @change="session.wholeDraft = ($event.target as HTMLSelectElement).value === 'whole'">
        <option value="local">局部修改</option>
        <option value="whole">全文改写</option>
      </select>
      <span v-else>{{ sourceLabel }}</span>
      <button v-if="hasSelection && !busy && preview === null" type="button" @click="emit('clearRange')">取消选段</button>
      <button v-if="busy && !following" type="button" @click="scrollToEnd">回到最新</button>
    </div>
    <template v-if="preview === null">
      <div v-if="stage === 'shooting'" class="conversion">
        <div>
          <strong>本集正文</strong>
          <span v-if="scriptReady">{{ scriptLength.toLocaleString() }} 字</span>
          <button type="button" :disabled="!canConvert" :title="conversionHint" @click="generate(undefined, true)">
            <icon-movie :size="15" />{{ session.text.trim() ? '重新转换整集' : '生成拍摄剧本' }}
          </button>
        </div>
        <small>{{ conversionHint }}</small>
      </div>
      <div ref="feed" class="feed" role="log" aria-label="编剧对话" @scroll.passive="trackScroll">
        <div v-if="!turns.length && !busy && !session.recovery" class="starter">
          <h3>{{ starter.title }}</h3>
          <p>{{ starter.note }}</p>
          <button v-for="(tip, i) in starter.tips" :key="tip" type="button" @click="useTip(tip)">
            <icon-messages v-if="!i" :size="16" />
            <icon-pencil v-else-if="i === 1" :size="16" />
            <icon-wand v-else :size="16" />
            <span>{{ tip }}</span>
            <icon-chevron-right :size="14" />
          </button>
        </div>
        <article v-for="(turn, i) in turns" :key="i" class="turn">
          <div class="question">{{ turn.question }}</div>
          <template v-if="turn.directions && i === turns.length - 1 && mode === '对话' && !busy && !session.recovery">
            <p v-if="turn.directions.lead">{{ turn.directions.lead }}</p>
            <fieldset class="directions" :disabled="locked || stale || confirmingRecovery">
              <legend>选择写作方向</legend>
              <div class="directionHeader">
                <strong>选择写作方向</strong>
                <span>{{ chosen.length ? '已选 ' + chosen.length + ' 项' : '可多选' }}</span>
              </div>
              <label v-for="item in turn.directions.items" :key="item" :class="{ chosen: chosen.includes(item) }">
                <input v-model="chosen" type="checkbox" :value="item" />
                <span>{{ item }}</span>
              </label>
            </fieldset>
            <p v-if="turn.directions.tail">{{ turn.directions.tail }}</p>
          </template>
          <p v-else-if="turn.discussion">{{ turn.discussion }}</p>
          <details v-if="turn.draft" class="pastDraft">
            <summary>{{ turn.quote ? '局部改稿' : '编剧稿' }} · {{ turn.draft.length.toLocaleString() }} 字</summary>
            <p v-if="turn.quote">原文 · {{ turn.quote }}</p>
            <p>{{ turn.draft }}</p>
          </details>
          <div class="turnActions">
            <button type="button" title="复制回复" @click="copy(turn.draft || turn.discussion)">
              <icon-copy :size="14" />复制{{ turn.draft ? '稿件' : '' }}
            </button>
            <button v-if="!turn.directions" type="button" :disabled="locked || busy || stale"
              title="预览对照后再决定是否采用" @click="review(turn.draft || turn.discussion, turn.quote)">
              <icon-pencil :size="14" />转为预览
            </button>
          </div>
        </article>
        <article v-if="session.recovery && !busy" class="turn recovery">
          <strong>上次{{ session.recovery.mode }}未完成 · {{ session.recovery.partial.length ? '已保留 ' + session.recovery.partial.length.toLocaleString() + ' 字符' : '尚未收到回复' }}</strong>
          <p v-if="session.recovery.question" class="recoveryQuestion">{{ session.recovery.question }}</p>
          <details v-if="session.recovery.partial" class="pastDraft">
            <summary>查看中断内容</summary>
            <p>{{ partialText }}</p>
          </details>
          <small v-if="!recoveryMatches">原稿已变更。请复制需要的内容，核对后再发送。</small>
          <small v-else-if="!selected">请先选择语言模型，再继续。</small>
          <small v-else>将使用当前模型再次请求，可能计费。改稿先预览。</small>
          <div class="turnActions">
            <button type="button" class="resume" :disabled="!canRecover" @click="resume">
              {{ session.recovery.partial ? '继续生成' : '重新发送' }}
            </button>
            <button v-if="partialText" type="button" @click="copy(partialText)">复制内容</button>
            <button v-if="session.recovery.question" type="button" @click="copy(session.recovery.question)">复制要求</button>
            <button type="button" @click="discardRecovery">放弃</button>
          </div>
        </article>
        <div v-if="busy" class="turn">
          <div class="question">{{ session.recovery?.question || instruction || mode }}</div>
          <p v-if="session.live">{{ session.live }}</p>
          <div class="progress">
            <i aria-hidden="true" />{{ received ? '已收到 ' + received.toLocaleString() + ' 字符' : '正在等待回复…' }}
            <button v-if="session.live" type="button" @click="copy(session.live)"><icon-copy :size="14" />复制当前内容</button>
          </div>
        </div>
      </div>
      <div class="compose">
        <div v-if="message" role="alert" class="feedback">{{ message }}</div>
        <div v-if="stale" class="feedback">原稿已变化，本轮结果将留作预览。</div>
        <div class="actions">
          <label class="chooseMode">
            <icon-wand :size="15" /><span>{{ mode === '对话' ? '编剧对话' : mode }}</span><icon-chevron-down :size="13" />
            <select v-model="mode" aria-label="编剧工具" :disabled="busy">
              <option v-for="name in actionNames" :key="name" :value="name">{{ name === '对话' ? '编剧对话' : name }}</option>
            </select>
          </label>
          <label v-if="context?.trim()" class="settingToggle" title="随本次请求发送项目设定与创作记忆">
            <input v-model="withContext" type="checkbox" :disabled="busy" />参考设定
          </label>
        </div>
        <div class="inputBox">
          <div v-if="chosen.length && !busy" class="choiceSummary">
            <span aria-live="polite">已选 {{ chosen.length }} 个方向 · {{ sourceLabel }}</span>
            <button type="button" @click="chosen = []">清空选择</button>
          </div>
          <textarea ref="input" v-model="instruction" :disabled="busy" :aria-label="mode === '对话' ? '与 AI 编剧对话' : '写作要求'"
            rows="3" :placeholder="chosen.length ? '可补充要求，例如保留结尾悬念…' : placeholder" :title="shortcutHint" @keydown="sendShortcut" />
          <div class="modelRow">
            <select class="model" :value="config.model || ''" :title="selected?.label" aria-label="语言模型" :disabled="busy || loading || !models.length"
              @change="choose(($event.target as HTMLSelectElement).value)">
              <option value="" disabled>{{ loading ? '读取模型…' : models.length ? '选择语言模型' : '暂无语言模型' }}</option>
              <option v-for="model in models" :key="modelKey(model)" :value="modelKey(model)">
                {{ model.providerLabel }} · {{ model.label }}{{ model.isDefault ? '（默认）' : '' }}
              </option>
            </select>
            <select v-if="reasoningLevels.length" class="effort" :value="thinkingLevel" :disabled="busy"
              aria-label="推理档位" title="推理档位" @change="chooseThinking(($event.target as HTMLSelectElement).value)">
              <option value="">默认</option>
              <option v-for="level in reasoningLevels" :key="level" :value="level">{{ thinkingLevelLabels[level] || level }}</option>
            </select>
            <button v-if="busy" type="button" class="send stop" aria-label="停止" title="停止生成" @click="stop"><icon-player-stop :size="16" /></button>
            <button v-else type="button" class="send" :class="{ writeChoice: chosen.length }" :aria-label="chosen.length ? '按所选方向写' : mode === '对话' ? '发送' : '生成预览'"
              :title="shortcutHint" aria-keyshortcuts="Enter Control+Enter Meta+Enter" :disabled="!canSubmit" @click="generate()">
              <template v-if="chosen.length">按所选方向写</template>
              <icon-arrow-up v-else :size="18" />
            </button>
          </div>
        </div>
        <small v-if="!busy && !loading && !models.length">请在设置中添加语言模型或配置本机 Codex。</small>
        <small v-else-if="!busy && !canWrite && mode !== '对话'">{{ mode === '续写' ? '先填写内容、大纲或写作要求。' : '请先填写内容或选中一段文字。' }}</small>
        <small v-else>{{ previewHint }}{{ contextHint }} · 可能计费</small>
      </div>
    </template>
    <div v-else class="comparison">
      <div class="previewHeader">
        <strong>{{ hasSelection ? "局部修改" : mode === "对话" ? "编剧稿" : mode }}预览</strong>
        <button v-if="hasSelection && !stale" type="button" @click="emit('locate', { start, end })">定位原文</button>
        <button type="button" @click="copy(preview)"><icon-copy :size="15" />复制</button>
      </div>
      <div v-if="session.variants?.length" class="variants" role="group" aria-label="切换改写方案">
        <button v-for="(_, i) in session.variants" :key="i" type="button" :aria-pressed="session.variant === i" @click="selectVariant(i)">
          方案 {{ i + 1 }}
        </button>
      </div>
      <details v-if="source" class="original" open>
        <summary>原稿 · {{ sourceLabel }}</summary>
        <p v-if="hasSelection"><span>{{ session.text.slice(Math.max(0, start - 45), start) }}</span><mark>{{ source }}</mark><span>{{ session.text.slice(end, end + 45) }}</span></p>
        <p v-else>{{ source }}</p>
      </details>
      <label class="revision">
        <span>修改稿 · 可编辑</span>
        <textarea v-model="preview" aria-label="编辑生成预览" />
      </label>
      <div v-if="message" role="alert" class="feedback">{{ message }}</div>
      <p v-if="stale" class="feedback">原稿已变化，请复制需要的内容。放弃预览后将读取最新稿。</p>
      <div v-else-if="mode === '对话' && source" class="variants" role="group" aria-label="写入方式">
        <button type="button" :aria-pressed="!session.append" @click="session.append = false">替换{{ hasSelection ? '选段' : '全文' }}</button>
        <button type="button" :aria-pressed="!!session.append" @click="session.append = true">{{ hasSelection ? '插入选段后' : '追加到末尾' }}</button>
      </div>
      <footer>
        <button type="button" :disabled="busy" @click="discard">放弃预览</button>
        <button type="button" class="primary" :disabled="busy || locked || stale || !preview.trim()" @click="apply">{{ applyLabel }}</button>
      </footer>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, toRefs, watch } from "vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { shotStamp } from "@lum/node-shot-script/shotDirection";
import {
  IconArrowUp, IconChevronDown, IconChevronRight, IconCopy, IconFileText, IconLayoutSidebarRightCollapse, IconMessages,
  IconMovie, IconPencil, IconPlayerStop, IconSparkles, IconWand,
} from "@tabler/icons-vue";
import type { NodeAiModel, useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { thinkingLevelLabels, useTextModel } from "@lum/node-shared/useTextModel";
import { actions, conversionMode, directionRequest, discussionOnly, localChat, manuscriptOffset, preserveSpacing, readReply, recentTurns, visibleReply, writingSystem, type ChatTurn, type WritingRecovery, type WritingSession, type WritingStage } from "./writingAi";

export type { WritingSession, WritingMode, WritingStage } from "./writingAi";

const props = defineProps<{
  directory: string; session: WritingSession; request: ReturnType<typeof useNodeAi>["generate"];
  stale: boolean; locked: boolean; context?: string; target?: string; stage?: WritingStage; autoWrite?: boolean; sourceScript?: string;
  onDraft?: (change: { key: string; start: number; end: number; text: string; done: boolean; autoWrite: boolean }) => void;
  onChat?: (turn: ChatTurn & { key: string }) => void;
  onRecovery?: (key: string, id: string, data?: WritingRecovery) => void;
}>();
const emit = defineEmits<{
  apply: [change: { start: number; end: number; text: string }];
  locate: [range: { start: number; end: number }]; clearRange: []; close: [];
}>();

// 每个创作目标保留独立会话。切换目标后，后台响应仍归发起者。
const session = props.session;
const { mode, instruction, message, preview, received, config } = toRefs(session);
const feed = ref<HTMLElement>();
const input = ref<HTMLTextAreaElement>();
const withContext = defineModel<boolean>("withContext", { default: true });
const stage = computed(() => props.stage ?? "script");
const sourceScript = computed(() => stage.value === "shooting" ? props.sourceScript ?? "" : "");
const scriptLength = computed(() => sourceScript.value.replace(/\s/g, "").length);
const scriptReady = computed(() => scriptLength.value > 0);
const actionNames = computed(() => Object.keys(actions).filter(name =>
  (name !== conversionMode || mode.value === conversionMode) && (stage.value !== "shooting" || name !== "改成剧本")));
const targetLabel = computed(() => props.target || session.title || "本章");
const hasSelection = computed(() => mode.value !== conversionMode && session.end > session.start);
const start = computed(() => hasSelection.value ? session.start : 0);
const end = computed(() => hasSelection.value ? session.end : session.text.length);
const source = computed(() => session.text.slice(start.value, end.value));
const locating = computed(() => localChat(session) && !hasSelection.value);
const sourceLabel = computed(() => hasSelection.value ? "选段 · " + source.value.length.toLocaleString() + " 字" : locating.value ? "局部修改" : "全文");
const busy = computed(() => !!session.task);
const confirmingRecovery = ref(false);
const { models, loading, selected, choose, reasoningLevels, thinkingLevel, chooseThinking } = useTextModel(config, busy);
const modelKey = (model: NodeAiModel) => JSON.stringify([model.providerId, model.modelId]);
const turns = computed(() => (session.history ?? []).map(row => ({ question: row.question, ...readReply(row.answer) })));
const chosen = ref<string[]>([]);
watch([mode, () => turns.value.at(-1)], () => { chosen.value = []; });
watch(preview, value => {
  if (value === null && mode.value === conversionMode) mode.value = "对话";
});
const canWrite = computed(() => mode.value === conversionMode ? scriptReady.value
  : mode.value === "对话" ? !!instruction.value.trim() || !!chosen.value.length
  : !!source.value.trim() || (mode.value === "续写" && !!(instruction.value.trim() || session.outline.trim())));
const readyToSend = computed(() => preview.value === null && !busy.value && !confirmingRecovery.value &&
  !!selected.value && !loading.value && !props.locked && !props.stale);
const canSubmit = computed(() => canWrite.value && readyToSend.value);
const canConvert = computed(() => readyToSend.value && scriptReady.value && !chosen.value.length && !hasSelection.value);
const conversionHint = computed(() => !scriptReady.value ? "请先在「正文剧本」写好本集正文。"
  : hasSelection.value ? "在下方输入要求，只改选段。取消选段后可转换整集。"
  : !selected.value ? "请在下方选择语言模型，再生成拍摄剧本。"
  : chosen.value.length ? "请先发送或清空已选方向。"
  : "转换整集正文，可在下方补充要求。先预览，采用后只更新拍摄剧本。");
const sourceStamp = computed(() => shotStamp([session.title, session.text, session.outline,
  ...(stage.value === "shooting" ? [sourceScript.value] : [])]));
const partialText = computed(() => visibleReply(session.recovery?.partial ?? ""));
const recoveryMatches = computed(() => {
  const row = session.recovery;
  return !!row && (row.mode !== conversionMode || scriptReady.value) && row.source === sourceStamp.value && row.end <= session.text.length;
});
const canRecover = computed(() => readyToSend.value && recoveryMatches.value);
const append = computed(() => mode.value === "续写" || mode.value === "对话" && !!session.append);
const applyLabel = computed(() => mode.value === conversionMode ? "采用拍摄剧本" : !source.value ? "写入稿件"
  : append.value ? (hasSelection.value ? "插入选段后" : "追加到末尾") : (hasSelection.value ? "替换选段" : "替换全文"));
const previewHint = computed(() => mode.value !== "对话" ? "生成预览，采用后写入"
  : hasSelection.value ? "只改选段，采用后写入" : locating.value ? "AI 定位一处，核对后替换"
  : props.onDraft && props.autoWrite ? "讨论保留在此，改稿会写入全文" : "先预览再写入");
const contextHint = computed(() => mode.value === "对话" && turns.value.length ? " · 附带近 " + Math.min(turns.value.length, 6) + " 轮" : "");
const shortcutHint = computed(() => (chosen.value.length ? "回车按所选方向写" : mode.value === "对话" ? "回车发送" : "回车生成预览") + " · Shift + 回车换行");
const placeholder = computed(() => actions[mode.value].hint || (hasSelection.value ? "想怎么改选中的文字？"
  : locating.value ? "说说想改哪里，例如只改开场，直接从雨夜开始…"
  : stage.value === "outline" ? "说说故事的想法，或让我直接改写大纲…"
  : stage.value === "setting" ? "一起推敲这项设定，或让我写入修改…"
  : stage.value === "shooting" ? "例如，开场用长镜头，人物转身时切近景…" : "聊聊这场戏，或说说想改哪一段…"));
const starter = computed(() => {
  if (stage.value === "outline") return {
    title: session.text.trim() ? "一起推敲故事走向" : "从一个念头开始",
    note: "说说主角最想得到什么，或你脑海里最清楚的那一幕。",
    tips: ["先问我几个问题，帮我理清故事", "给我三个不同的开场方向", "按我们确认的方向写一版整剧大纲"],
  };
  if (stage.value === "setting") return {
    title: "让设定服务于剧情",
    note: "对照全剧大纲与已有设定，补足当前条目。",
    tips: ["这项设定能推动哪些情节？", "核对现有设定与全剧大纲是否矛盾", "依据大纲和已有设定补全当前条目"],
  };
  if (stage.value === "shooting") return {
    title: "这场戏怎么拍？",
    note: "可以先讨论镜头设计，也可以把本集正文转成逐镜拍摄稿，再选中一镜细改。",
    tips: ["对照本集正文，哪些动作适合用特写？", "给我三种开场运镜方向", "检查相邻镜头的视线、动作和光线是否连贯"],
  };
  return {
    title: "从哪场戏开始？",
    note: "结合大纲和已有设定打磨剧情与对白，也可以选中一段细改。",
    tips: ["对照大纲，梳理本集的冲突和转折", "设计三种集尾悬念", "根据大纲和人物设定写出本集开场"],
  };
});

function useTip(value: string) {
  mode.value = "对话";
  if (value === "按我们确认的方向写一版整剧大纲" && !hasSelection.value) session.wholeDraft = true;
  instruction.value = [instruction.value.trim(), value].filter(Boolean).join("\n");
  input.value?.focus();
}
function sendShortcut(event: KeyboardEvent) {
  if (event.key !== "Enter" || event.defaultPrevented || event.shiftKey || event.altKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void generate();
}
async function copy(value: string) {
  try { await navigator.clipboard.writeText(value); ElMessage.success("已复制"); }
  catch { ElMessage.warning("无法访问剪贴板，请手动选择并复制。"); }
}
const following = ref(true);
function trackScroll() {
  const list = feed.value;
  if (list) following.value = list.scrollHeight - list.scrollTop - list.clientHeight < 72;
}
function scrollToEnd() {
  following.value = true;
  void nextTick(() => { if (feed.value) feed.value.scrollTop = feed.value.scrollHeight; });
}
onMounted(scrollToEnd);
watch([busy, () => turns.value.length, () => preview.value === null], scrollToEnd);
watch(() => session.live, () => {
  if (following.value) scrollToEnd();
});

async function confirmReplace(label: string) {
  if (confirmingRecovery.value) return false;
  confirmingRecovery.value = true;
  try {
    return await ElMessageBox.confirm("这会清除当前目标上次中断的内容，已保存的原稿保持不变。", label,
      { confirmButtonText: label, cancelButtonText: "保留中断内容" }).then(() => true, () => false);
  } finally {
    confirmingRecovery.value = false;
  }
}
async function discardRecovery() {
  const row = session.recovery;
  if (!row || !await confirmReplace("放弃中断内容") || session.recovery !== row || busy.value) return;
  session.recovery = undefined;
  props.onRecovery?.(session.key, row.id);
  message.value = "";
}
async function resume() {
  const row = session.recovery;
  if (!row || !canRecover.value) return;
  if (instruction.value.trim() && instruction.value.trim() !== row.question) {
    confirmingRecovery.value = true;
    const restore = await ElMessageBox.confirm("继续时将用上次的要求替换当前输入框中的文字。", "恢复上次要求",
      { confirmButtonText: "替换并继续", cancelButtonText: "保留输入" }).then(() => true, () => false);
    confirmingRecovery.value = false;
    if (!restore || session.recovery !== row || !canRecover.value) return;
  }
  mode.value = row.mode;
  instruction.value = row.question;
  session.start = row.start;
  session.end = row.end;
  session.wholeDraft = row.mode === "对话" && !row.locateOriginal && row.start === row.end;
  void generate(row);
}
function stop() {
  session.task?.abort();
  session.task = undefined;
  session.live = "";
  if (mode.value === conversionMode) mode.value = "对话";
  message.value = "已停止，未自动写入。已发出的请求仍可能计费。";
}

async function generate(recovery?: WritingRecovery, convert = false) {
  const model = selected.value;
  const allowed = () => convert ? canConvert.value : canSubmit.value;
  if (!allowed() || !model) return;
  if (session.recovery && !recovery) {
    const row = session.recovery;
    if (!await confirmReplace("重新生成") || row !== session.recovery || !allowed() || model !== selected.value) return;
  }
  if (convert) mode.value = conversionMode;
  const { onChat, onDraft, onRecovery } = props;
  const job = session.task = new AbortController();
  const action = mode.value;
  const converting = action === conversionMode;
  const chat = action === "对话";
  const original = source.value;
  const scope = hasSelection.value ? "选段" : locating.value ? "局部修改" : "全文";
  const locateOriginal = scope === "局部修改";
  const question = !recovery && chat && chosen.value.length ? directionRequest(chosen.value, instruction.value, locateOriginal) : instruction.value.trim();
  const discussing = chat && (discussionOnly(question) || stage.value === "shooting" && !scriptReady.value);
  // 即使模型把其他阶段的内容误标为成稿，也留在预览中供作者确认。
  const asksForOutline = stage.value !== "outline" && /(?:修改|整理|写|生成|打磨|调整|优化|导入|这是|给你)[^。！？\n]{0,14}(?:总纲|大纲)/.test(question);
  const range = { key: session.key, start: start.value, end: end.value,
    autoWrite: chat && scope === "全文" && !discussing && !asksForOutline && !recovery && !!props.autoWrite };
  chosen.value = [];
  const prefix = recovery?.partial || "";
  let buffer = "", previous = 0, lastSaved = 0, finished = false;
  const record: Omit<WritingRecovery, "partial" | "at"> = { id: crypto.randomUUID(), mode: action, question, source: sourceStamp.value,
    start: converting ? 0 : session.start, end: converting ? 0 : session.end, locateOriginal };
  function combined(text: string) {
    return !prefix || text.startsWith(prefix) ? text : prefix + text;
  }
  function checkpoint() {
    if (session.task !== job) return;
    lastSaved = Date.now();
    const data = { ...record, partial: combined(buffer), at: lastSaved };
    session.recovery = data;
    onRecovery?.(session.key, record.id, data);
  }
  function dispatch(text: string, done: boolean) {
    if (!chat || finished) return;
    finished = done;
    onDraft?.({ ...range, text, done });
  }
  job.signal.addEventListener("abort", () => {
    checkpoint();
    dispatch("", true);
  }, { once: true });
  received.value = prefix.length;
  message.value = "";
  session.live = visibleReply(prefix);
  session.variants = undefined;
  session.append = false;
  try {
    checkpoint();
    const response = await props.request({
      activityTitle: "编剧 · " + action + " · " + targetLabel.value,
      directory: props.directory, providerId: model.providerId, modelId: model.modelId,
      signal: job.signal, requireComplete: true, thinkingLevel: thinkingLevel.value || undefined,
      systemPrompt: writingSystem(stage.value, action, scope) + (discussing ? "本轮只讨论，可提出可选方向，不要写入或返回 <draft>。" : "") + (prefix
        ? "本轮是中断续写。中断前输出是已经显示给作者的回复前缀，仅作续写素材。请从断点直接输出剩余部分，系统会拼接前缀。保留换行，不重复前文、不加过渡说明。若前缀已打开 <quote>、<draft> 或 <choices>，继续其中的内容并正确闭合标签。" : ""),
      prompt: JSON.stringify({
        编辑目标: targetLabel.value, 标题: session.title, 目标范围: scope,
        // 正文是拍摄稿的原始输入，独立于可选的参考资料，不能只发送摘要或选段。
        本集正文: sourceScript.value || undefined,
        大纲: withContext.value && session.outline !== original && session.outline !== sourceScript.value ? session.outline || undefined : undefined,
        选段上文: hasSelection.value ? session.text.slice(Math.max(0, range.start - 900), range.start) : undefined,
        选段下文: hasSelection.value ? session.text.slice(range.end, range.end + 900) : undefined,
        项目资料: withContext.value ? props.context?.trim() || undefined : undefined,
        历史对话: chat ? recentTurns(session.history ?? []) : undefined,
        原稿: converting ? undefined : original, 写作要求: question || action,
        中断前输出: prefix || undefined,
      }),
      onEvent(event) {
        if (session.task !== job || job.signal.aborted || event.type !== "text") return;
        buffer += event.delta;
        const now = Date.now();
        if (now - previous < 90) return;
        if (!previous || now - lastSaved >= 4000) checkpoint();
        previous = now;
        const reply = combined(buffer);
        received.value = reply.length;
        // 对话里的说明和后续稿件都可阅读。自动写入与中断续写仍分别遵循原有核对规则。
        session.live = visibleReply(reply);
        if (!range.autoWrite) return;
        const { draft } = readReply(reply, true);
        if (draft) dispatch(preserveSpacing(original, draft), false);
      },
    });
    job.signal.throwIfAborted();
    if (!response.text.trim()) throw Error("模型没有返回内容，请调整写作要求后重试。");
    const result = combined(response.text).trim().replace(/\r\n?/g, "\n");
    if (chat && /<choices>/i.test(result) && !/<\/choices>/i.test(result)) {
      buffer = response.text;
      throw Error("写作方向尚未完整返回，已保留收到的内容，请继续生成。");
    }
    if (chat && !discussing && (/<draft>/i.test(result) || locateOriginal && /<quote>/i.test(result)) && !/<\/draft>/i.test(result)) {
      buffer = response.text;
      throw Error("编剧稿未完整返回，已保留收到的内容，请继续生成。");
    }
    if (chat) {
      const turn = { question, answer: discussing ? result.replace(/<\/?(?:draft|quote)>/gi, "").trim() : result };
      const { draft, quote, discussion } = readReply(turn.answer);
      if (draft && !quote && scope === "选段" && original.trim() && !/<\/?(?:choices|quote|draft)\b/i.test(original)) {
        turn.answer = discussion + "\n<quote>" + original.trim() + "</quote><draft>" + draft + "</draft>";
      }
      session.history = [...(session.history ?? []), turn].slice(-30);
      instruction.value = "";
      onChat?.({ key: session.key, ...turn });
      if (locateOriginal && !discussing) {
        if (quote && draft) previewLocal(quote, draft);
        else if (/<\/?(?:quote|draft)\b/i.test(result)) message.value = "未收到可定位的局部改稿。原稿未变，请选中文字后重试。";
      } else if (!discussing && draft && !quote) {
        preview.value = preserveSpacing(original, draft);
        dispatch(preview.value, true);
      }
    } else if (converting) {
      preview.value = result;
      instruction.value = "";
      if (!/^CLIP[ \t]+\d+[ \t]*\r?\n起止时间码[：:]/im.test(result)) message.value = "未识别到标准镜号和起止时间码，请先核对拍摄稿格式。";
    } else if (action === "三种方案") {
      const drafts = [...result.matchAll(/<draft>([\s\S]*?)<\/draft>/gi)].map(match => match[1].trim()).filter(Boolean);
      if (drafts.length === 3) {
        session.variants = drafts.map(text => preserveSpacing(original, text));
        session.variant = 0;
        preview.value = session.variants[0];
      } else {
        preview.value = result;
        message.value = "未识别到三个完整方案。已保留原始回复，请编辑后再采用。";
      }
    } else {
      preview.value = action === "续写" ? result : preserveSpacing(original, result);
    }
    session.recovery = undefined;
    onRecovery?.(session.key, record.id);
  } catch (error) {
    if (session.task === job && !job.signal.aborted) {
      checkpoint();
      const reason = error instanceof Error ? error.message : "生成失败，请检查语言模型设置。";
      message.value = /^(?:the operation timed out|timeout error|signal timed out)\.?$/i.test(reason)
        ? (session.recovery?.partial ? "生成超时，已保留中断内容，可继续生成。" : "等待回复超时，尚未收到内容，可重新发送。") : reason;
    }
  } finally {
    if (session.task === job) {
      dispatch("", true);
      session.live = "";
      session.task = undefined;
      if (converting && preview.value === null) mode.value = "对话";
    }
  }
}

function previewLocal(quote: string, draft: string) {
  // 只接受稿内唯一命中，不能因缺少锚点而退回替换全文。
  const text = session.text.replace(/\r\n?/g, "\n");
  const offset = text.indexOf(quote);
  if (offset < 0 || text.indexOf(quote, offset + 1) !== -1 || quote === text.trim()) {
    message.value = "原文没有唯一匹配的局部位置，未改稿。请选中目标文字后再预览。";
    return;
  }
  session.start = manuscriptOffset(session.text, offset);
  session.end = manuscriptOffset(session.text, offset + quote.length);
  session.wholeDraft = false;
  session.append = false;
  message.value = "";
  preview.value = draft;
}
function review(value: string, quote?: string) {
  if (busy.value || props.locked || props.stale) return;
  mode.value = "对话";
  if (!hasSelection.value && quote) return previewLocal(quote, value);
  if (quote && source.value.trim().replace(/\r\n?/g, "\n") !== quote.replace(/\r\n?/g, "\n")) {
    message.value = "当前选段与这次改稿的原文不同。请选中对应原文，或取消选段后重新定位。";
    return;
  }
  if (locating.value) {
    message.value = "请先在稿件中选中要替换的文字，再点「转为预览」。";
    return;
  }
  session.append = !!source.value && !hasSelection.value;
  message.value = "";
  preview.value = preserveSpacing(source.value, value.trim());
}
function selectVariant(index: number) {
  if (!session.variants || preview.value === null || session.variant === undefined) return;
  session.variants[session.variant] = preview.value;
  session.variant = index;
  preview.value = session.variants[index];
}
function discard() {
  if (busy.value) return;
  message.value = "";
  session.variants = undefined;
  session.append = false;
  session.wholeDraft = false;
  preview.value = null;
}
function apply() {
  if (props.locked || props.stale || busy.value || !preview.value?.trim()) return;
  let text = preview.value;
  if (append.value) {
    if (end.value && session.text[end.value - 1] !== "\n" && !text.startsWith("\n")) text = "\n" + text;
    if (end.value < session.text.length && session.text[end.value] !== "\n" && !text.endsWith("\n")) text += "\n";
    emit("apply", { start: end.value, end: end.value, text });
  } else emit("apply", { start: start.value, end: end.value, text });
}
</script>

<style scoped lang="scss">
.writingAssistant {
  --ink: var(--wText, var(--studio-ink));
  --sub: var(--wSub, var(--studio-muted));
  --accent: var(--wAccent, var(--studio-accent));
  --line: var(--wLine, var(--studio-line));
  --fill: var(--wFill, var(--studio-soft));
  --tint: color-mix(in srgb, var(--accent) 10%, transparent);
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  container-type: inline-size;
  color: var(--ink);
  font-size: 13px;
  line-height: 1.55;
  scrollbar-width: thin;
  &, * { box-sizing: border-box; }
  h3, p { margin: 0; }
  svg { flex: none; }
  button, textarea, select {
    font: inherit;
    color: inherit;
    border: 0;
    padding: 0;
    background: transparent;
  }
  textarea { resize: none; min-width: 0; display: block; line-height: 1.75; width: 100%; }
  button, select, summary { cursor: pointer; }
  button {
    display: inline-flex;
    justify-content: center;
    align-items: center;
    gap: 5px;
    border-radius: 7px;
    &:not(:disabled):hover { color: var(--accent); background: var(--fill); }
  }
  select { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  option { background: var(--el-bg-color); color: var(--el-text-color-primary); }
  :disabled { opacity: 0.5; cursor: not-allowed; }
  :focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .assistantHeader, .targetBar, .turnActions, .previewHeader, .actions, .modelRow, .variants, footer {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .assistantHeader {
    min-height: 52px;
    flex: none;
    padding: 10px 15px 10px 18px;
    border-bottom: 1px solid var(--line);
    > svg { color: var(--accent); }
    strong { font-size: 15px; font-weight: 600; }
    span { color: var(--sub); font-size: 11px; }
    .iconOnly { color: var(--sub); width: 28px; height: 28px; margin-left: auto; }
  }
  .targetBar {
    flex: none;
    margin: 14px 16px 0;
    padding: 8px 11px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--fill);
    color: var(--sub);
    font-size: 12px;
    strong { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink); }
    span { flex: none; margin-left: auto; color: var(--accent); }
    .scopePicker { margin-left: auto; flex: none; color: var(--accent); font-weight: 600; }
    button { flex: none; font-size: 12px; color: var(--accent); }
  }
  .conversion {
    flex: none;
    margin: 10px 16px 0;
    padding: 10px 11px;
    background: var(--tint);
    border-radius: 9px;
    font-size: 12px;
    > div { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    span, small { color: var(--sub); }
    small { display: block; margin-top: 5px; font-size: 11px; }
    button { margin-left: auto; padding: 5px 8px; color: var(--accent); border: 1px solid var(--line); }
  }
  .feed, .comparison {
    min-height: 120px;
    flex: 1 1 auto;
    padding: 18px 16px;
    overflow: auto;
    scrollbar-width: thin;
    overscroll-behavior: contain;
    overflow-wrap: anywhere;
  }
  .starter {
    padding: 10px 2px;
    h3 { font-size: 17px; font-weight: 600; }
    p { line-height: 1.8; margin: 6px 0 18px; color: var(--sub); }
    button {
      width: 100%;
      gap: 10px;
      padding: 11px 5px;
      text-align: left;
      justify-content: flex-start;
      &:not(:last-child) { border-bottom: 1px solid var(--line); border-radius: 0; }
      svg:first-child { color: var(--accent); }
      svg:last-child { color: var(--sub); margin-left: auto; }
    }
  }
  .turn {
    display: flex;
    flex-direction: column;
    gap: 12px;
    font-size: 14px;
    line-height: 1.8;
    + .turn { margin-top: 19px; }
    .question, p { white-space: pre-wrap; }
    .question {
      max-width: 91%;
      margin-left: auto;
      padding: 8px 12px;
      background: var(--tint);
      border-radius: 13px 13px 3px 13px;
    }
    .progress {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      color: var(--sub);
      i { width: 7px; height: 7px; background: var(--accent); border-radius: 50%; }
      button { margin-left: auto; font-size: 12px; color: var(--accent); }
    }
    .turnActions {
      gap: 6px;
      button { padding: 4px 6px; font-size: 12px; color: var(--sub); }
    }
  }
  .directions {
    border: 0;
    margin: 2px 0;
    padding: 0;
    min-width: 0;
    display: grid;
    gap: 7px;
    font-size: 13px;
    line-height: 1.6;
    legend { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
    .directionHeader {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      span { color: var(--sub); font-size: 12px; }
    }
    label {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      padding: 10px 12px;
      border: 1px solid var(--line);
      border-radius: 10px;
      background: var(--fill);
      cursor: pointer;
      &:hover { border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
      &.chosen { background: var(--tint); border-color: var(--accent); }
    }
    input { flex: none; width: 15px; height: 15px; margin: 3px 0 0; accent-color: var(--accent); cursor: inherit; }
  }
  .recovery {
    padding: 12px;
    border-radius: 12px;
    background: var(--tint);
    font-size: 13px;
    .recoveryQuestion, details p { max-height: 150px; overflow: auto; }
    small { color: var(--sub); }
    .turnActions { flex-wrap: wrap; }
    .turnActions .resume { background: var(--accent); color: var(--el-bg-color); border-radius: 7px; padding: 4px 10px; }
  }
  .pastDraft, .original {
    font-size: 13px;
    background: var(--fill);
    border-radius: 9px;
    summary { padding: 9px 11px; color: var(--sub); }
    p { white-space: pre-wrap; overflow: auto; scrollbar-width: thin; padding: 0 12px 12px; }
  }
  .feedback { color: var(--el-color-warning); overflow-wrap: anywhere; line-height: 1.65; font-size: 12px; }
  .compose {
    flex: none;
    display: grid;
    gap: 10px;
    padding: 14px 16px;
    border-top: 1px solid var(--line);
    grid-template-columns: minmax(0, 1fr);
    .feedback { max-height: 80px; overflow-y: auto; }
    .actions { justify-content: space-between; flex-wrap: wrap; font-size: 12px; }
    .chooseMode, .settingToggle {
      display: inline-flex;
      gap: 5px;
      align-items: center;
      cursor: pointer;
    }
    .chooseMode {
      position: relative;
      background: var(--tint);
      border-radius: 7px;
      padding: 5px 8px;
      color: var(--accent);
      &:focus-within { outline: 1px solid var(--accent); }
      select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; }
    }
    .settingToggle { color: var(--sub); input { margin: 0; accent-color: var(--accent); } }
    .choiceSummary {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 6px;
      font-size: 12px;
      color: var(--accent);
      margin-bottom: 7px;
      button { color: var(--sub); }
    }
    small { color: var(--sub); font-size: 11px; }
    .inputBox {
      border: 1px solid var(--line);
      border-radius: 13px;
      background: var(--fill);
      padding: 11px;
      &:focus-within { border-color: color-mix(in srgb, var(--accent) 55%, transparent); }
      textarea { font-size: 14px; outline: none; }
      textarea::placeholder { color: var(--sub); }
    }
    .modelRow {
      font-size: 12px;
      margin-top: 10px;
      .model { flex: 1; max-width: 100%; }
      .effort { max-width: 27%; color: var(--sub); }
      .send {
        flex: none;
        width: 32px;
        height: 32px;
        margin-left: auto;
        border-radius: 9px;
        &.writeChoice { width: auto; padding-inline: 9px; white-space: nowrap; }
        &.stop { background: var(--fill); color: var(--ink); border: 1px solid var(--line); }
      }
    }
  }
  .comparison {
    display: flex;
    flex-direction: column;
    gap: 12px;
    > * { flex: none; }
    .previewHeader { justify-content: space-between; button { font-size: 12px; color: var(--sub); } }
    .variants {
      padding: 3px;
      gap: 2px;
      border-radius: 9px;
      background: var(--fill);
      button {
        flex: 1;
        color: var(--sub);
        font-size: 12px;
        padding: 5px 3px;
        &[aria-pressed=true] { color: var(--accent); background: var(--tint); }
      }
    }
    .original p {
      max-height: 20dvh; line-height: 1.8; overflow-wrap: anywhere;
      span { color: var(--sub); }
      mark { color: var(--accent); background: var(--tint); }
    }
    .revision {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 7px;
      min-height: 165px;
      span { color: var(--sub); }
      textarea {
        flex: 1;
        font-size: 14px;
        background: var(--fill);
        border: 1px solid var(--line);
        border-radius: 9px;
        padding: 10px 11px;
      }
    }
    footer { justify-content: flex-end; button { padding: 7px 12px; } }
  }
  .modelRow .send, .comparison .primary {
    color: #0f2a25;
    background: var(--accent);
    &:not(:disabled):hover { color: #0f2a25; background: color-mix(in srgb, var(--accent) 85%, white); }
  }

  @container (max-width: 290px) {
    .targetBar { margin-inline: 10px; }
    .compose, .feed, .comparison { padding-inline: 10px; }
    .modelRow { flex-wrap: wrap; }
  }
}
</style>
