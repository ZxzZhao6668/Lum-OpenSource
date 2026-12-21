<template>
  <div
    class="agentConversation"
    @dragenter.capture="input?.dragEnterAttachments($event)"
    @dragover.capture="input?.dragOverAttachments($event)"
    @dragleave.capture="input?.dragLeaveAttachments($event)"
    @drop.capture="input?.dropAttachments($event)">
    <messageList
      :messages="messages"
      :directory="directory"
      :active="active"
      :disabled="disabled"
      :locked="locked"
      :busy="busy"
      :remoteRunning="remoteRunning"
      :compacting="compacting"
      :editingId="editingId"
      :deletingId="deletingId"
      :branchingId="branchingId"
      :voiceActive="voiceActive"
      :codexChat="!!codexCanvasId"
      :directorAvailable="!!createCanvasContext && (!codexCanvasId || !!selectedDirector)"
      :directorLabel="directorLabel"
      :directorChoosing="directorChoosing"
      @fillPrompt="input?.fillPrompt($event)"
      @startScript="openScriptSetup?.()"
      @importStory="input?.importStory()"
      @batchStoryboard="input?.chooseTask('batch')"
      @openDirector="input?.openDirector()"
      @directorPrompt="input?.chooseTask($event)"
      @copy="copyMessage"
      @edit="input?.editMessage($event)"
      @branch="!locked && !remoteRunning && emit('branch', $event)"
      @delete="deleteMessage"
      @cancelEdit="input?.cancelEdit()">
      <template #directorSelector>
        <directorCarousel v-model="selectedDirector" v-model:expanded="directorChoosing" :profiles="input?.directorProfiles ?? []" :disabled="!active || locked || remoteRunning" />
      </template>
    </messageList>
    <codexTaskList v-if="codexCanvasId" :tasks="tasks" />
    <projectProgressCard v-if="projectProgress" :key="projectProgress.runId" :progress="projectProgress" :active="progressActive" />
    <div v-if="compacting" class="compactionStatus" role="status">
      <el-icon class="is-loading" aria-hidden="true"><icon-loader-2 :size="14" /></el-icon>
      <span>正在压缩上下文…</span>
    </div>
    <section v-if="queuedMessages.length" class="messageQueue" aria-label="排队消息">
      <div v-for="message in queuedMessages" :key="message.id" class="queueMessage">
        <icon-list-details class="queueIcon" :size="14" aria-hidden="true" />
        <p class="queueContent" :title="message.content">{{ message.content }}</p>
        <div class="queueActions">
          <el-button class="queueSteer" text size="small" :disabled="queueLocked" :loading="queueAction?.id === message.id && queueAction.type === 'steer'" title="发送引导，按这条消息继续当前任务，已完成的操作不会撤销" @click="updateQueuedMessage(message, 'steer')">
            <icon-corner-down-right v-if="!(queueAction?.id === message.id && queueAction.type === 'steer')" :size="14" aria-hidden="true" />
            <span>引导</span>
          </el-button>
          <el-button class="queueIconButton" text circle :disabled="queueLocked" :loading="queueAction?.id === message.id && queueAction.type === 'delete'" aria-label="删除排队消息" title="删除" @click="updateQueuedMessage(message, 'delete')"><icon-trash v-if="!(queueAction?.id === message.id && queueAction.type === 'delete')" :size="14" /></el-button>
          <el-button class="queueIconButton" text circle :disabled="queueLocked" :loading="queueAction?.id === message.id && queueAction.type === 'edit'" aria-label="编辑排队消息" title="编辑，暂时移出队列" @click="updateQueuedMessage(message, 'edit')"><icon-pencil v-if="!(queueAction?.id === message.id && queueAction.type === 'edit')" :size="14" /></el-button>
        </div>
      </div>
    </section>
    <canvasRevisionReview v-if="reviewRows.length" :rows="reviewRows" :codexChat="!!codexCanvasId" :disabled="busy || remoteRunning || !active || disabled || !activeCanvas" @applied="onApplied" @running="applyingRevision = $event" @close="reviewRows = []" />
    <div v-if="visualProgress" class="revisionScope" role="status">{{ visualProgress }}</div>
    <div v-else-if="frozenScopeLabel" class="revisionScope" role="status">本轮范围 · {{ frozenScopeLabel }}</div>
    <messageInput
      ref="input"
      :initialDraft="savedDraft?.input"
      :selectedModel="selectedModel"
      :canvasCodex="canvasCodex"
      :codexChat="!!codexCanvasId"
      :allowModelChange="historyFailed && !!codexCanvasId"
      @update:selectedModel="selectModel"
      v-model:reasoningEffort="reasoningEffort"
      v-model:editingId="editingId"
      v-model:voiceActive="voiceActive"
      v-model:restoringAttachment="restoringAttachment"
      v-model:director="selectedDirector"
      :active="active"
      :disabled="disabled || applyingRevision || compacting || (busy && (!sessionFile || !remoteRunning))"
      :busy="busy"
      :submitting="submitting"
      :remoteRunning="remoteRunning"
      :stopping="stopping || projectStops > 0"
      :deletingId="deletingId"
      :directory="directory"
      :contextUsage="contextUsage"
      :stats="stats"
      :contextWindow="contextWindow"
      @submit="submitMessage"
      @stop="stopMessage">
      <template v-if="canvasSelection && !visualProgress && !frozenScopeLabel" #scope>
        <label class="scopePicker" :title="scopeTitle">
          <icon-vector :size="15" aria-hidden="true" />
          <span>{{ scopeLabel }}</span>
          <icon-chevron-down :size="13" aria-hidden="true" />
          <select v-model="scopeKind" aria-label="Agent 作用范围" :disabled="busy || remoteRunning || applyingRevision">
            <option value="project">{{ codexCanvasId ? "当前画布" : "整个项目 · 完整工具" }}</option>
            <option value="canvas">当前画布 · {{ canvasLabel }}（修改预览）</option>
            <option v-if="canvasSelection.selected.length" value="selection">已选节点 · {{ selectionLabel }}</option>
            <option v-if="canvasSelection.scene" value="scene">当前场次 · {{ nodeTitle(canvasSelection.scene) }}</option>
          </select>
        </label>
        <el-popover v-if="codexCanvasId" trigger="click" placement="top" :width="290">
          <template #reference>
            <button class="directionButton" type="button" :aria-label="includeImages ? '画面与记忆' : '仅文字'" :title="includeImages ? '画面与记忆' : '仅文字，未附带画面'" :disabled="busy || remoteRunning || applyingRevision">
              <icon-photo v-if="includeImages" :size="16" aria-hidden="true" />
              <icon-photo-off v-else :size="16" aria-hidden="true" />
              <span>{{ includeImages ? '画面与记忆' : '仅文字' }}</span>
            </button>
          </template>
          <div class="directionOptions">
            <label><input type="checkbox" v-model="includeImages" /> 附带相关画面</label>
            <p>向 Codex 发送选中或 @ 的节点画面、相关镜头和参考图，最多 10 张。视频只抽帧，不含声音。</p>
            <strong>本画布已确认的修改</strong>
            <p v-if="!decisions.length">在修改预览中应用改动后，这里会保留最近 12 条摘要。再次引用对应节点时自动带入。</p>
            <article v-for="item in decisions" :key="item.key">
              <button type="button" :aria-label="'忘记' + item.label" @click="forget(item.key)">忘记</button>
              <b>{{ item.label }}</b><p>{{ item.text }}</p>
            </article>
          </div>
        </el-popover>
      </template>
    </messageInput>
  </div>
</template>

<script setup lang="ts">
import { locale, translate } from "@lum/i18n/vue";
import { computed, inject, onBeforeUnmount, reactive, ref, watch } from "vue";
import axios from "axios";
import { IconChevronDown, IconCornerDownRight, IconListDetails, IconLoader2, IconPencil, IconPhoto, IconPhotoOff, IconTrash, IconVector } from "@tabler/icons-vue";
import { ElMessage } from "element-plus";
import { getReadableFileExtension, getReadableFileMimeType } from "@lum/server/documentFormats";
import { startCodexActivity } from "@lum/nodes-scaffold/nodeAi";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { syncLumAgentSkills } from "@/lib/lumAgentSkills";
import { onAgentStopped, stopAgent } from "@/lib/agentControl";
import { writeClipboardText } from "@/lib/clipboard";
import { showNotification } from "@/lib/notification";
import { codexTextModels, modelChoices, settings } from "@/stores/settings";
import { codexDraftKey, isCanvasCodex, readConversation } from "./canvasCodex";
import { useWorkspaceStore } from "@/stores/workspace";
import type { AgentAttachment, AgentConversation, AgentMessage } from "./types";
import type { AgentEvent, AgentMention, AgentQueue, AgentQueuedMessage } from "@lum/server/agent/types";
import { projectProgressSnapshot, projectProgressToolName } from "@lum/server/agent/projectProgress";
import { createConversationStream, createReplyStream, readAgentEvents } from "./replyStream";
import { mentionPlainText } from "./mentionText";
import { canvasRevisionScope, type CanvasContext, type CanvasRevisionScope } from "@lum/tool-canvas/runtime";
import { createRevision, nodeTitle, revisionSelection, type RevisionCanvas, type RevisionFeedback, type RevisionRow } from "./canvasRevision";
import canvasRevisionReview from "./conversation/canvasRevisionReview.vue";
import { useCodexTasks } from "./codexTasks";
import { prepareDirection, useDirectionHistory } from "./codexDirection";
import { imageStylePrompt, mixedStylePrompt, videoStylePrompt } from "./videoStyle";
import { isCodexAttachmentType } from "./codexVision";
import codexTaskList from "./conversation/codexTaskList.vue";
import messageList from "./conversation/messageList.vue";
import messageInput from "./conversation/messageInput.vue";
import directorCarousel from "./conversation/directorCarousel.vue";
import projectProgressCard from "./conversation/projectProgressCard.vue";

const props = defineProps<{ active: boolean; currentConversation: boolean; initialSession: AgentConversation | null; initialModel?: string; preferredModel?: string; canvasCodex?: boolean; codexCanvasId?: string; sessionFile?: string; disabled: boolean; historyFailed?: boolean; branchingId?: string }>();
const emit = defineEmits<{ selectModel: [value: string]; session: [file: string]; sent: [prompt: string]; event: [event: AgentEvent]; branch: [message: AgentMessage] }>();
const workspaceStore = useWorkspaceStore();
const directory = workspaceStore.project?.directory;
type CodexDraft = {
  canvasId: string;
  director?: string;
  includeImages: boolean;
  input: ReturnType<InstanceType<typeof messageInput>["captureDraft"]>;
};
const drafts = inject<Map<string, CodexDraft> | undefined>("codexDrafts", undefined);
// 只用服务端确认过的会话身份。相同路径重新建的画布不能拿到旧草稿。
const draftKey = props.codexCanvasId && directory && props.sessionFile ? codexDraftKey(directory, props.sessionFile) : undefined;
const savedDraft = draftKey ? drafts?.get(draftKey) : undefined;
if (savedDraft && draftKey && props.codexCanvasId) {
  drafts?.delete(draftKey);
  if (savedDraft.canvasId !== props.codexCanvasId) {
    for (const mention of [...savedDraft.input.mentions, ...savedDraft.input.nodes]) {
      if (mention.source.kind !== "canvas" || mention.source.canvasId !== savedDraft.canvasId) continue;
      mention.source = { ...mention.source, canvasId: props.codexCanvasId, canvasName: props.codexCanvasId.replace(/\.json$/i, "").slice(0, 255) };
    }
  }
}
const createCanvasContext = inject<((boundCanvasId?: string) => CanvasContext | undefined) | undefined>("canvas", undefined);
const activeCanvas = computed(() => {
  const canvas = createCanvasContext?.(props.codexCanvasId) as RevisionCanvas | undefined;
  return canvas?.id && typeof canvas.revisionGraph === "function" ? canvas : undefined;
});
const canvasSelection = computed(() => activeCanvas.value ? revisionSelection(activeCanvas.value) : undefined);
const canvasLabel = computed(() => activeCanvas.value?.id.split("/").pop()?.replace(/\.json$/i, ""));
const selectionLabel = computed(() => {
  const items = canvasSelection.value?.selected ?? [];
  return items.length === 1 ? nodeTitle(items[0]!) : items.length + " 个";
});
const scopeKind = ref<CanvasRevisionScope["kind"] | "project">("project");
const scopeLabel = computed(() => {
  if (scopeKind.value === "selection") return `已选 ${canvasSelection.value?.selected.length ?? 0} 个节点`;
  if (scopeKind.value === "scene") return "当前场次";
  if (scopeKind.value === "canvas") return "画布修改预览";
  return props.codexCanvasId ? "当前画布" : "整个项目 · 完整工具";
});
const scopeTitle = computed(() => {
  const scene = canvasSelection.value?.scene;
  if (scopeKind.value === "scene" && scene) return "当前场次 · " + nodeTitle(scene);
  if (scopeKind.value === "selection") return "已选节点 · " + selectionLabel.value;
  return "作用范围 · " + scopeLabel.value;
});
const reviewRows = ref<RevisionRow[]>([]);
const applyingRevision = ref(false);
const frozenScopeLabel = ref("");
const visualProgress = ref("");
const includeImages = ref(savedDraft?.includeImages ?? true);
const taskKey = () => directory && props.codexCanvasId && props.sessionFile && directory === workspaceStore.project?.directory
  ? JSON.stringify([directory, props.codexCanvasId, props.sessionFile]) : undefined;
const { tasks, track, summary } = useCodexTasks({ key: taskKey, canvas: () => activeCanvas.value, active: () => props.active });
const { decisions, remember, forget, summarize } = useDirectionHistory(() => props.codexCanvasId && props.sessionFile);
let revisionKey: string | undefined;
function onApplied(row: RevisionRow, receipt: unknown) {
  if (!revisionKey || revisionKey !== taskKey() || props.codexCanvasId !== activeCanvas.value?.id) return;
  if (row.generation) {
    const task = receipt as { result: unknown; previousTaskId: string | null };
    track(row.nodeId, task.result, task.previousTaskId);
  } else remember(row);
}
watch(() => JSON.stringify([activeCanvas.value?.id, canvasSelection.value?.selected.map(node => node.id), canvasSelection.value?.scene?.id]), () => {
  scopeKind.value = canvasSelection.value?.defaultKind ?? "project";
}, { immediate: true, flush: "sync" });
const openScriptSetup = inject<() => void>("openAgentScriptSetup");
const messages = ref<AgentMessage[]>((props.initialSession?.messages ?? []).map(message => ({ ...message })));
const stream = createConversationStream(messages);
const remoteRunning = ref(props.initialSession?.running ?? false);
const stats = ref(props.initialSession?.stats);
const contextUsage = ref(props.initialSession?.contextUsage);
const busy = ref(false);
const submitting = ref(false);
const queue = ref<AgentQueue>(props.initialSession?.queue ?? { runId: "", revision: 0, steering: [], followUp: [] });
const queueAction = ref<{ id: string; type: "steer" | "delete" | "edit" }>();
const queuedMessages = computed(() => queue.value.followUp);
const stopping = ref(false);
const projectStops = ref(0);
const compacting = ref(false);
const deletingId = ref<string>();
const restoringAttachment = ref(false);
const input = ref<InstanceType<typeof messageInput>>();
const selectedDirector = ref<string | undefined>(savedDraft?.director);
function currentDraft(): CodexDraft | undefined {
  if (!draftKey || !props.codexCanvasId || !input.value) return;
  const draft = input.value.captureDraft();
  if (selectedDirector.value || !includeImages.value || draft.content || draft.nodes.length || draft.attachments.length || draft.packageText || draft.quickTask) {
    return { canvasId: props.codexCanvasId, director: selectedDirector.value, includeImages: includeImages.value, input: draft };
  }
}
onBeforeUnmount(() => {
  const draft = currentDraft();
  if (draft && draftKey) drafts?.set(draftKey, draft);
});
const directorChoosing = ref(false);
watch(selectedDirector, id => { if (!id) directorChoosing.value = false; });
const directorLabel = computed(() => selectedDirector.value === "auto"
  ? "自动匹配"
  : input.value?.directorProfiles.find(profile => profile.id === selectedDirector.value)?.name);
const voiceActive = ref(false);
const projectProgress = computed(() => {
  for (let messageIndex = messages.value.length - 1; messageIndex >= 0; messageIndex--) {
    const parts = messages.value[messageIndex]?.parts;
    if (!parts) continue;
    for (let partIndex = parts.length - 1; partIndex >= 0; partIndex--) {
      const part = parts[partIndex];
      if (part?.type !== "tool" || part.tool.name !== projectProgressToolName || part.tool.status !== "success" || !part.tool.result) continue;
      try {
        const parsed = projectProgressSnapshot.safeParse(JSON.parse(part.tool.result));
        if (parsed.success) return parsed.data;
      } catch { /* Earlier successful records remain available if an entry is invalid. */ }
    }
  }
});
const progressActive = computed(() => remoteRunning.value && projectProgress.value?.runId === runId);
const locked = computed(() => props.disabled || busy.value || submitting.value || stopping.value || projectStops.value > 0 || deletingId.value !== undefined || restoringAttachment.value || voiceActive.value);
const editingId = ref<string>();
const queueLocked = computed(() => !props.active || props.disabled || submitting.value || stopping.value || projectStops.value > 0
  || compacting.value || deletingId.value !== undefined || restoringAttachment.value || voiceActive.value || editingId.value !== undefined);
let controller: AbortController | undefined;
let queueController: AbortController | undefined;
let runId = props.initialSession?.runId;
// 新一轮结束后仍保留标识，避免旧 HTTP 流重新取得回复归并权。
let lastSessionRunId = runId;
const pendingRunIds = new Set<string>();
let connected = false;
let receivingForwardedStream = false;
const pendingMessage = props.initialSession?.parentFile ? undefined : workspaceStore.pendingAgentMessage;
const selectedModel = ref(props.codexCanvasId ? props.preferredModel || JSON.stringify(["lum-codex", "codex"]) : pendingMessage?.model ?? (props.initialSession?.providerId && props.initialSession.modelId
  ? JSON.stringify([props.initialSession.providerId, props.initialSession.modelId]) : props.initialModel ?? ""));
// 重开页面后原回复流属于另一个视图，只跟踪当前会话的结束状态。
watch(() => props.codexCanvasId && props.active && remoteRunning.value && !busy.value && props.sessionFile, (sessionFile, _, onCleanup) => {
  if (!sessionFile || !directory || !props.codexCanvasId) return;
  const canvasId = props.codexCanvasId;
  const polling = new AbortController();
  const activity = startCodexActivity("agent", "画布助手");
  activity.update("checking");
  let timer: ReturnType<typeof setTimeout>;
  const refresh = async () => {
    try {
      const session = await readConversation({ directory, canvasId, sessionFile }, polling.signal);
      if (polling.signal.aborted || busy.value) return;
      messages.value = session.messages.map(message => ({ ...message }));
      runId = session.runId;
      remoteRunning.value = session.running ?? false;
      if (!remoteRunning.value) return;
      activity.update("checking");
    } catch {
      if (polling.signal.aborted) return;
      activity.update("delayed");
    }
    timer = setTimeout(refresh, 1800);
  };
  timer = setTimeout(refresh, 900);
  onCleanup(() => { clearTimeout(timer); polling.abort(); activity.finish(); });
}, { immediate: true });
const selectedModelChoice = computed(() => (props.codexCanvasId ? codexTextModels : modelChoices).value.find(item => item.value === selectedModel.value));
const projectEffort = ref(pendingMessage?.reasoningEffort ?? props.initialSession?.thinkingLevel ?? "");
const effortKey = computed(() => "lum.canvasAgent.effort." + JSON.stringify([directory, props.codexCanvasId, selectedModel.value]));
const storedEffort = ref<string | null>(null);
watch([effortKey, () => props.active], ([key, active]) => {
  if (!props.codexCanvasId || !active) return;
  try { storedEffort.value = localStorage.getItem(key); } catch { storedEffort.value = null; }
}, { immediate: true, flush: "sync" });
const reasoningEffort = computed({
  get() {
    if (!props.codexCanvasId) return projectEffort.value;
    const defaults = settings.value.modelDefaults as { language?: { thinkingLevel?: string } } | undefined;
    return storedEffort.value ?? (selectedModelChoice.value?.isDefault && defaults?.language?.thinkingLevel || "");
  },
  set(value: string) {
    if (!props.codexCanvasId) { projectEffort.value = value; return; }
    storedEffort.value = value;
    try { localStorage.setItem(effortKey.value, value); } catch { /* 本次会话仍可使用 */ }
  },
});
watch(() => props.preferredModel, value => {
  if (props.codexCanvasId && value && isCanvasCodex(value)) selectedModel.value = value;
  if (!props.codexCanvasId && value && modelChoices.value.some(item => item.value === value)) selectedModel.value = value;
}, { immediate: true });
function selectModel(value: string) {
  if (props.codexCanvasId || isCanvasCodex(value)) {
    if (props.canvasCodex && value !== selectedModel.value) emit("selectModel", value);
    return;
  }
  selectedModel.value = value;
  if (props.canvasCodex && props.active && value) emit("selectModel", value);
}
const contextWindow = computed(() => contextUsage.value?.contextWindow ?? selectedModelChoice.value?.contextWindow ?? 262144);
function showSteeringMessage(message: AgentQueuedMessage) {
  if (messages.value.some(item => item.role === "user" && (item.queueId === message.id || item.id === message.id))) return;
  const user = messages.value.findLast(item => item.role === "user");
  messages.value.push({
    id: message.id, queueId: message.id, role: "user", content: message.content,
    delivery: { mode: "steer", taskMessageId: user?.delivery?.taskMessageId ?? user?.entryId ?? user?.id ?? message.id },
  });
}

for (const message of queue.value.steering) showSteeringMessage(message);

function applyQueue(next: AgentQueue) {
  if (!runId || next.runId !== runId || (next.runId === queue.value.runId && next.revision <= queue.value.revision)) return;
  queue.value = { runId: next.runId, revision: next.revision, steering: next.steering, followUp: next.followUp, useSkills: next.useSkills };
  for (const message of next.steering) showSteeringMessage(message);
}

function clearQueue() {
  queue.value = { ...queue.value, steering: [], followUp: [] };
}

function applyEvent(event: AgentEvent) {
  switch (event.type) {
    case "subAgent":
    case "subAgentEvent": emit("event", event); break;
    case "report":
      if (event.parentFile !== props.sessionFile) { emit("event", event); break; }
      if (!messages.value.some(message => message.id === event.id)) messages.value.push({
        id: event.id, role: "assistant", content: event.content,
        parts: [{ id: event.id, type: "text", content: event.content }], report: { file: event.file, name: event.name },
      });
      break;
    case "agentMessage":
      if (event.toFile !== props.sessionFile) { emit("event", event); break; }
      if (!messages.value.some(message => message.id === event.id)) messages.value.push({
        id: event.id, role: "assistant", content: event.content,
        parts: [{ id: event.id, type: "text", content: event.content }],
        agentMessage: { fromFile: event.fromFile, fromName: event.fromName, toFile: event.toFile, toName: event.toName, startsTurn: event.startsTurn },
      });
      if (event.startsTurn) stream.receive(event);
      break;
    case "compaction": compacting.value = event.active; break;
    case "queue": applyQueue(event); break;
    case "session":
      if (runId !== event.runId) {
        stream.finish();
        for (const message of messages.value) {
          if (message.role === "assistant" && message.streaming) createReplyStream(message).finish();
        }
        compacting.value = false;
        clearQueue();
      }
      runId = event.runId;
      lastSessionRunId = event.runId;
      emit("session", event.file);
      break;
    case "stats": stats.value = event.stats; contextUsage.value = event.contextUsage; break;
    default: stream.receive(event);
  }
}

function receiveEvent(event: AgentEvent) {
  if (event.type === "done" || event.type === "error") {
    receivingForwardedStream = false;
    remoteRunning.value = false;
    runId = undefined;
    compacting.value = false;
    clearQueue();
  } else if (["session", "userMessage", "text", "thinking", "tool", "queue", "compaction", "stats"].includes(event.type)) {
    receivingForwardedStream = true;
    if (["session", "userMessage", "text", "thinking", "tool"].includes(event.type)) remoteRunning.value = true;
  }
  applyEvent(event);
  if (event.type === "done" || event.type === "error") {
    // 历史快照尚未接入实时归并器时，也要结束其中保留的生成状态。
    for (const message of messages.value) {
      if (message.role === "assistant" && message.streaming) createReplyStream(message).finish();
    }
  }
}

defineExpose({ receiveEvent, beginProjectStop, getRunId: () => runId, getSelectedModel: () => selectedModel.value, setSelectedModel: (value: string) => { if (!modelChoices.value.some(item => item.value === value)) throw new Error("请选择已配置的模型"); if (locked.value || remoteRunning.value) throw new Error("总 Agent 正在运行，完成后可以切换模型"); selectModel(value); },
  hasDraft: () => !!currentDraft(),
  addNodeMention: (mention: AgentMention) => input.value?.addNodeMention(mention) ?? Promise.resolve(false),
});

function submitMessage(mode?: "steer" | "followUp") {
  if (props.codexCanvasId && (busy.value || remoteRunning.value)) return;
  if ((busy.value || remoteRunning.value) && (frozenScopeLabel.value || activeCanvas.value && scopeKind.value !== "project")) return ElMessage.warning("请等当前回复结束后再发送新的画布范围请求");
  if (busy.value || remoteRunning.value) return sendQueuedMessage(mode ?? "followUp");
  return sendMessage(editingId.value ? messages.value.find(item => item.id === editingId.value) : undefined);
}

function startAgentActivity(providerId: string, signal: AbortSignal) {
  if (providerId !== "lum-codex" || signal.aborted) return;
  const activity = startCodexActivity("agent", "画布助手");
  signal.addEventListener("abort", activity.finish, { once: true });
  return {
    update: activity.update,
    finish() {
      signal.removeEventListener("abort", activity.finish);
      activity.finish();
    },
  };
}

async function sendQueuedMessage(streamingBehavior: "steer" | "followUp") {
  const instance = input.value;
  const draft = instance?.getDraft();
  const prompt = draft?.prompt.trim();
  const model = selectedModelChoice.value;
  const expectedRunId = runId;
  const useSkills = queue.value.useSkills ?? draft?.useSkills ?? false;
  const sessionFile = props.sessionFile;
  if (!props.active || props.disabled || submitting.value || stopping.value || projectStops.value > 0 || compacting.value
    || deletingId.value || restoringAttachment.value || voiceActive.value || editingId.value || !instance || !draft || !prompt) return;
  if (draft.attachments.length || draft.mentionedIds.length) return ElMessage.warning("生成中的排队和引导仅支持文字，附件和提及请在本轮结束后发送");
  if (!directory || !sessionFile || !expectedRunId) return ElMessage.warning("对话正在准备，请稍后发送");
  if (!model) return ElMessage.warning("请先选择模型");
  const requestController = new AbortController();
  const requestRunId = crypto.randomUUID();
  queueController = requestController;
  submitting.value = true;
  pendingRunIds.add(requestRunId);
  let accepted = false;
  const activity = startAgentActivity(model.providerId, requestController.signal);
  try {
    if (useSkills && /^\/skill:/.test(prompt)) await syncLumAgentSkills(directory, requestController.signal);
    activity?.update("connecting");
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Accept-Language": locale.value, "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ prompt, useSkills, directorBrief: instance.getDirectorBrief(prompt), directory, sessionFile, runId: requestRunId, expectedRunId,
        providerId: model.providerId, modelId: model.modelId, thinkingLevel: reasoningEffort.value || undefined, streamingBehavior }),
      signal: requestController.signal,
    });
    // 队列快照由原回复流发送；这个短请求只确认接收，不能结束或覆盖正在生成的回复。
    if (response.ok) activity?.update("waiting");
    for await (const event of readAgentEvents(response, requestController.signal)) {
      if (event.type !== "accepted" || event.runId !== expectedRunId) continue;
      accepted = true;
      if (event.message?.mode === "steer") showSteeringMessage(event.message);
      const currentDraft = instance.getDraft();
      if (input.value === instance && currentDraft.prompt === draft.prompt && !currentDraft.attachments.length && !currentDraft.mentionedIds.length) {
        await instance.clearDraft();
      }
    }
    if (!accepted) throw new Error("服务端未确认接收，请重试");
  } catch (error) {
    if (!accepted && !requestController.signal.aborted) {
      let message = error instanceof Error ? error.message : "发送失败，请重试";
      let refreshed = false;
      if ((error as { terminal?: boolean })?.terminal && !controller && !busy.value && runId === expectedRunId) {
        try {
          activity?.update("checking");
          const { data } = await axios.get<{ code: number; data: AgentConversation; message?: string }>("/api/agent/get", {
            params: { directory, sessionFile }, headers: { "x-lum-workspace": "1" }, signal: requestController.signal, timeout: 10000,
          });
          if (data.code !== 200) throw new Error(data.message || "读取对话失败");
          const session = data.data;
          if (!requestController.signal.aborted && !controller && !busy.value && runId === expectedRunId && props.sessionFile === sessionFile
            && input.value === instance && (!session.running || session.runId !== expectedRunId)) {
            stream.finish();
            messages.value = session.messages.map(message => ({ ...message }));
            stats.value = session.stats;
            contextUsage.value = session.contextUsage;
            remoteRunning.value = session.running ?? false;
            runId = session.runId;
            receivingForwardedStream = false;
            compacting.value = false;
            queue.value = session.queue ?? { runId: session.runId ?? "", revision: 0, steering: [], followUp: [] };
            for (const message of queue.value.steering) showSteeringMessage(message);
            message = "会话状态已更新，草稿已保留，请重新发送";
            refreshed = true;
          }
        } catch {
          message += "；读取最新会话状态失败，请重新打开对话";
        }
      }
      if (!requestController.signal.aborted) {
        if (refreshed) ElMessage.warning(message);
        else ElMessage.error(message);
      }
    }
  } finally {
    activity?.finish();
    pendingRunIds.delete(requestRunId);
    queueController = undefined;
    submitting.value = false;
  }
}

async function copyMessage(content: string) {
  try {
    await writeClipboardText(content);
    ElMessage.success("已复制");
  } catch {
    ElMessage.error("复制失败，请重试");
  }
}

async function updateQueuedMessage(message: AgentQueuedMessage, action: "steer" | "delete" | "edit") {
  const instance = input.value;
  const draft = instance?.getDraft();
  const queueRunId = queue.value.runId;
  if (queueLocked.value || !instance || !draft || !directory || !props.sessionFile || !queueRunId || queueRunId !== runId) return;
  if (action === "edit" && (draft.prompt.trim() || draft.attachments.length || draft.mentionedIds.length)) {
    return ElMessage.warning("请先发送或清空输入框，再编辑排队消息");
  }
  submitting.value = true;
  queueAction.value = { id: message.id, type: action };
  try {
    // 队列操作不随停止生成中断，避免服务端已完成操作却丢失确认结果。
    const { data } = await axios<{ code: number; message?: string; data: {
      message?: AgentQueuedMessage; queue: AgentQueue;
    } }>({
      url: action === "steer" ? "/api/agent/queue/steer" : "/api/agent/queue",
      method: action === "steer" ? "POST" : "DELETE",
      data: { directory, sessionFile: props.sessionFile, runId: queueRunId, messageId: message.id },
      headers: { "x-lum-workspace": "1" },
      timeout: 10000,
    });
    if (data.code !== 200) throw new Error(data.message || "操作排队消息失败");
    applyQueue(data.data.queue);
    if (action === "steer") showSteeringMessage(data.data.message ?? message);
    if (action === "edit") await instance.fillQueuedMessage(data.data.message?.content ?? message.content);
  } catch (error) {
    if (axios.isAxiosError(error) && !error.response) {
      if (action === "edit") {
        await instance.fillQueuedMessage(message.content);
        ElMessage.warning("取回结果未确认，文字已保留到输入框；原消息可能仍会执行，请核对对话后再发送");
      } else ElMessage.warning("操作结果未确认，请核对队列状态后重试");
    } else {
      const detail = axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message : undefined;
      ElMessage.error(detail || (error instanceof Error ? error.message : "操作排队消息失败"));
    }
  } finally {
    queueAction.value = undefined;
    submitting.value = false;
  }
}

async function deleteMessage(item: AgentMessage) {
  if (locked.value || remoteRunning.value || item.streaming || item.report || item.agentMessage) return;
  deletingId.value = item.id;
  try {
    if (item.entryId || item.replyTo) {
      if (!directory || !props.sessionFile) throw new Error("请重新打开对话后再删除");
      const { data } = await axios.delete<{ code: number; data: AgentConversation; message?: string }>("/api/agent/message", {
        data: {
          directory, sessionFile: props.sessionFile,
          ...(item.replyTo ? { replyTo: item.replyTo } : { entryIds: [item.entryId!] }),
        },
        headers: { "x-lum-workspace": "1" },
      });
      if (data.code !== 200) throw new Error(data.message || "删除消息失败");
      stats.value = data.data.stats;
      contextUsage.value = data.data.contextUsage;
    }
    messages.value = messages.value.filter(message => message.id !== item.id &&
      !(item.replyTo && message.role === "assistant" && !message.report && !message.agentMessage && message.replyTo === item.replyTo));
  } catch (error) {
    const message = axios.isAxiosError<{ message?: string }>(error) ? error.response?.data?.message : undefined;
    ElMessage.error(message || (error instanceof Error ? error.message : "删除消息失败"));
  } finally {
    deletingId.value = undefined;
  }
}

function abortRequest() {
  if (controller) remoteRunning.value = true;
  controller?.abort();
  queueController?.abort();
}

function beginProjectStop() {
  const runIds = [...pendingRunIds, ...(runId ? [runId] : [])];
  const wasRunning = !!controller || remoteRunning.value;
  projectStops.value++;
  abortRequest();
  let finished = false;
  return {
    runIds,
    finish(success: boolean) {
      if (finished) return;
      finished = true;
      if (success) {
        for (const id of runIds) pendingRunIds.delete(id);
        // 项目停止已断开转发来源；本地主流仍由自己的 finally 收尾。
        if (!controller) receiveEvent({ type: "done" });
      }
      else if (wasRunning) remoteRunning.value = true;
      projectStops.value--;
    },
  };
}

async function stopMessage() {
  if (!directory || stopping.value || projectStops.value > 0 || (!controller && !remoteRunning.value)) return;
  const runIds = [...pendingRunIds, ...(runId ? [runId] : [])];
  stopping.value = true;
  queueController?.abort();
  // 已建立的流继续接收子任务结束事件；准备阶段先取消，避免停止后才发出请求。
  if (!connected) abortRequest();
  try {
    await stopAgent(directory, runIds);
    for (const id of runIds) pendingRunIds.delete(id);
    // 停止确认可能先于原流的最终文本和队列落盘事件，不能提前拆掉归并器。
    if ((!runId || runIds.includes(runId)) && !controller && !receivingForwardedStream) receiveEvent({ type: "done" });
  } catch (error) {
    remoteRunning.value = !!runId || pendingRunIds.size > 0;
    ElMessage.error(error instanceof Error ? error.message : "停止生成失败，请重试");
  } finally {
    stopping.value = false;
  }
}

async function uploadAttachments(attachments: AgentAttachment[], directory: string, signal: AbortSignal) {
  if (!attachments.some(item => item.file)) return;
  const files = useWorkspaceFiles(directory);
  for (const path of ["assets", "assets/chat"]) {
    await files.mkdir(path).catch(error => {
      if (error?.response?.data?.data?.code !== "EEXIST") throw error;
    });
    signal.throwIfAborted();
  }
  for (const attachment of attachments) {
    if (!attachment.file) continue;
    attachment.mimeType = getReadableFileMimeType(attachment.name, attachment.mimeType) ?? attachment.mimeType;
    const readableExtension = getReadableFileExtension(attachment.name, attachment.mimeType);
    const extension = readableExtension ? `.${readableExtension}` : attachment.name.match(/\.[a-zA-Z0-9]{1,10}$/)?.[0].toLowerCase() ?? "";
    const path = `assets/chat/${crypto.randomUUID()}${extension}`;
    await files.write(path, attachment.file, true, signal);
    attachment.path = path;
    attachment.file = undefined;
    signal.throwIfAborted();
  }
}

async function sendCanvasResult(event: Extract<AgentEvent, { type: "canvasCall" }>, canvasContext: CanvasContext | undefined, signal: AbortSignal) {
  let body: string;
  try {
    signal.throwIfAborted();
    if (props.codexCanvasId && (canvasContext?.id !== props.codexCanvasId || activeCanvas.value?.id !== props.codexCanvasId || directory !== workspaceStore.project?.directory)) throw Object.assign(new Error("画布已不可用，请重新发送消息"), { code: "CANVAS_UNAVAILABLE" });
    if (!canvasContext) throw Object.assign(new Error("当前页面没有激活的画布"), { code: "CANVAS_UNAVAILABLE" });
    const key = taskKey();
    const nodeId = key && event.name === "nodeTools" && /^node:generate(Image|Video|Audio)$/.test(String(event.args.name))
      ? String(event.args.nodeId) : undefined;
    const previous = nodeId ? activeCanvas.value?.revisionGraph().nodes.find(item => item.id === nodeId)?.data.mediaTask?.taskId ?? null : null;
    const result = await canvasContext.call(event, signal);
    if (nodeId && key === taskKey() && canvasContext.id === activeCanvas.value?.id && !signal.aborted) track(nodeId, result, previous);
    body = JSON.stringify({ directory, callId: event.callId, result: result ?? null });
  } catch (error) {
    body = JSON.stringify({ directory, callId: event.callId, error: (error instanceof Error && error.message ? error.message : translate("画布操作失败")).slice(0, 8000), unavailable: (error as { code?: string })?.code === "CANVAS_UNAVAILABLE" });
  }
  const cancelled = signal.aborted;
  if (cancelled) body = JSON.stringify({ directory, callId: event.callId, error: translate("画布操作已取消"), cancelled: true });
  try {
    const response = await fetch("/api/agent/canvasResult", {
      method: "POST",
      headers: { "Accept-Language": locale.value, "Content-Type": "application/json", "x-lum-workspace": "1" },
      body,
      keepalive: cancelled,
      signal: cancelled ? AbortSignal.timeout(5000) : signal,
    });
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.message || "画布操作结果回传失败");
    }
  } catch (error) {
    // 局部停止也可能发生在回传途中，不能因此断开父任务的流。
    if (!signal.aborted) throw error;
  }
}

async function sendMessage(source?: AgentMessage, nodeRequest?: { prompt: string; canvasId: string; signal: AbortSignal; attachments?: AgentAttachment[] }, feedback?: RevisionFeedback, acknowledgeFeedback?: () => void) {
  const instance = input.value;
  const sessionFile = props.sessionFile;
  const draft = instance?.getDraft();
  const editing = source && editingId.value === source.id;
  let prompt = (feedback?.prompt ?? nodeRequest?.prompt ?? (source && !editing ? source.content : (draft?.prompt ?? ""))).trim();
  const explicitSkill = /^\/skill:/.test(prompt);
  let useSkills = props.codexCanvasId ? !feedback && !nodeRequest && (explicitSkill || !!draft?.useSkills)
    : !!nodeRequest || explicitSkill || !!draft?.useSkills;
  const attachments = reactive((feedback ? [] : nodeRequest ? nodeRequest.attachments ?? [] : source && !editing ? source.attachments ?? [] : draft?.attachments ?? []).map(item => ({ ...item })));
  const localMedia = !!props.codexCanvasId && attachments.length > 0;
  if (!prompt && attachments.length) {
    const video = attachments.some(item => item.mimeType.startsWith("video/"));
    const image = attachments.some(item => item.mimeType.startsWith("image/"));
    if (video) prompt = image ? mixedStylePrompt : videoStylePrompt;
    else if (image && localMedia) prompt = imageStylePrompt;
  }
  const mentionedIds = nodeRequest || feedback ? [] : source && !editing ? (source.mentions ?? []).filter(mention => prompt.includes(`{{mention:${mention.id}}}`)).map(mention => mention.id)
    : draft?.mentionedIds ?? [];
  const references = source && !editing ? source.mentions ?? [] : draft?.mentions ?? [];
  const mentions = references.filter(mention => mentionedIds.includes(mention.id)).map(mention => ({ ...mention }));
  if (mentionedIds.some(id => !mentions.some(mention => mention.id === id))) return ElMessage.warning("存在无法读取的提及，请删除后重新选择");
  if (!source && editingId.value !== undefined) return;
  const resendIndex = source ? messages.value.findIndex(item => item.id === source.id) : -1;
  if (source && (source.role !== "user" || resendIndex < 0)) return;
  const resendFrom = source ? source.entryId ?? messages.value.slice(resendIndex + 1).find(item => item.role === "user" && item.entryId)?.entryId : undefined;
  if (locked.value || !instance || (!prompt && !attachments.length)) return;
  const model = selectedModelChoice.value;
  if (!directory) return ElMessage.warning("请先打开项目");
  if (!model) return ElMessage.warning("请先选择模型");
  if (props.codexCanvasId) {
    if (!sessionFile) return ElMessage.warning("对话正在准备，请稍后发送");
    if (!nodeRequest && !feedback && scopeKind.value !== "project" && /^\/skill:scriptWriting\s/.test(prompt) && prompt.includes("目标剧本节点：")) {
      return ElMessage.warning("修改预览无法写入剧本节点。请将作用范围切到「当前画布」后再发送，原创设定已保留。");
    }
    if (activeCanvas.value?.id !== props.codexCanvasId || directory !== workspaceStore.project?.directory) return ElMessage.warning("画布已不可用，请重新发送消息");
    if (localMedia && (nodeRequest || attachments.length > 10 || attachments.some(item =>
      !item.file?.size || item.file.size > 100 * 1024 * 1024 || !isCodexAttachmentType(item.mimeType)))) {
      return ElMessage.warning("Codex 每轮支持最多 10 个本地图片或视频附件，每个不超过 100 MB。请检查或重新拖入附件。");
    }
    if (localMedia && !includeImages.value) return ElMessage.warning("请在「仅文字」中开启「附带相关画面」再分析图片或视频。");
    if (mentions.some(item => item.source.kind !== "canvas" || item.source.canvasId !== props.codexCanvasId)) {
      return ElMessage.warning("Codex 支持文字、本地图片或视频和当前画布的节点引用");
    }
  }
  const directorBrief = !source && !nodeRequest && !feedback && prompt ? instance.getDirectorBrief(prompt) : undefined;

  let canvasContext = createCanvasContext?.(nodeRequest?.canvasId);
  if (nodeRequest && canvasContext?.id !== nodeRequest.canvasId) throw new Error("原画布已切换，请重新提交片场请求");
  const canvasId = canvasContext?.id;
  const contextCanvas = props.codexCanvasId && !nodeRequest ? activeCanvas.value : undefined;
  const key = taskKey();
  const selected = canvasSelection.value;
  const referenced = mentions.flatMap(item => item.source.kind === "canvas" ? [item.source.nodeId] : []);
  const selection = scopeKind.value === "scene" ? selected?.sceneNodes : selected?.selected;
  const selectedIds = selection?.map(node => node.id) ?? [];
  const rawIds = [...new Set(feedback?.nodeIds ?? [...referenced, ...(localMedia ? [] : selectedIds)])];
  const review = !!contextCanvas && !localMedia && !feedback && !source && (draft?.review || (!!rawIds.length && /审片|检查穿帮|检查连戏/.test(prompt)));
  if (review && !includeImages.value) return ElMessage.warning("请在「仅文字」中开启附带相关画面，再进行审片。");
  if (review && !rawIds.length) return ElMessage.warning("请选中或 @ 要审看的图片、视频或分镜脚本节点。");
  const idsForContext = !contextCanvas || (!review && !referenced.length && /^(你好|在吗|谢谢|hello|hi)[！!？?。.\s]*$/i.test(prompt)) ? [] : rawIds.slice(0, 24);
  if (contextCanvas && rawIds.length > 24) ElMessage.info("本轮镜头资料仅取前 24 个节点，可缩小选区精确指定。");
  let revisionScope: CanvasRevisionScope | undefined;
  if (!nodeRequest && (review || feedback || scopeKind.value !== "project") && activeCanvas.value && canvasSelection.value) {
    if (reviewRows.value.length) return ElMessage.warning("请先执行或关闭当前修改预览");
    const kind = feedback || review ? "selection" : scopeKind.value as CanvasRevisionScope["kind"];
    const selection = canvasSelection.value;
    const ids = review ? idsForContext.filter(id => !selectedIds.length || selectedIds.includes(id))
      : feedback?.nodeIds ?? (kind === "scene" ? selection.sceneNodes : kind === "selection" ? selection.selected : selection.nodes).map(node => node.id);
    try {
      revisionScope = canvasRevisionScope.parse({ kind, nodeIds: ids, groupId: kind === "scene" || (review && scopeKind.value === "scene") ? selection.scene?.id : undefined, textRange: feedback?.textRange });
      canvasContext = createRevision(activeCanvas.value, revisionScope, rows => { revisionKey = key; reviewRows.value = rows; }, () => createCanvasContext?.(canvasId)?.id, review);
      frozenScopeLabel.value = feedback?.textRange ? "所选文字" : kind === "selection" ? "已选节点 · " + ids.length + " 个" : kind === "scene" && selection.scene ? "当前场次 · " + nodeTitle(selection.scene) : "当前画布 · " + canvasLabel.value;
    } catch (error) { const message = error instanceof Error ? error.message : "画布范围已变化"; if (feedback) feedback.error = message; return ElMessage.warning(message); }
  }
  const requestController = new AbortController();
  const abortNodeRequest = () => requestController.abort(nodeRequest?.signal.reason);
  nodeRequest?.signal.addEventListener("abort", abortNodeRequest, { once: true });
  if (nodeRequest?.signal.aborted) abortNodeRequest();
  if (feedback && !revisionScope) throw new Error("意见所属的画布已切换，请重新选择目标");
  const requestRunId = feedback?.requestId ?? crypto.randomUUID();
  const wasRemoteRunning = remoteRunning.value;
  const initialSessionRunId = lastSessionRunId;
  const isSuperseded = () => lastSessionRunId !== initialSessionRunId && lastSessionRunId !== requestRunId;
  controller = requestController;
  if (!remoteRunning.value) runId = requestRunId;
  connected = false;
  busy.value = true;
  queue.value.useSkills = useSkills;
  compacting.value = false;
  const reply = reactive<AgentMessage>({ id: crypto.randomUUID(), role: "assistant", content: "", parts: [], streaming: true });
  const userMessage = reactive<AgentMessage>({ id: crypto.randomUUID(), role: "user", content: prompt, attachments, mentions, revisionRequestId: revisionScope ? requestRunId : undefined });
  let ownsStream = !remoteRunning.value;
  let forwarded = false;
  if (!source) {
    messages.value.push(userMessage);
    if (ownsStream) messages.value.push(reply);
  }
  let accepted = false;
  if (ownsStream) stream.begin(reply);
  const handledCanvasCalls = new Set<string>();
  const pendingQuestions = new Map<string, string>();
  const notifiedQuestions = new Set<string>();
  // ACT: 保留到本流结束，停止后才读到的缓冲调用也不能再执行。
  const stoppedRunIds = new Set<string>();
  let canvasCall: { controller: AbortController; runIds: string[] } | undefined;
  const activity = startAgentActivity(model.providerId, requestController.signal);
  const unlistenStop = onAgentStopped(runIds => {
    for (const id of runIds) stoppedRunIds.add(id);
    if (stoppedRunIds.has(requestRunId)) activity?.finish();
    if (canvasCall?.runIds.some(id => stoppedRunIds.has(id))) canvasCall.controller.abort();
  });
  try {
    if (useSkills) {
      try {
        await syncLumAgentSkills(directory, requestController.signal);
      } catch (error) {
        if (nodeRequest || explicitSkill || requestController.signal.aborted) throw error;
        useSkills = false;
        queue.value.useSkills = false;
        ElMessage.warning("技能同步失败，本轮已跳过自动匹配");
      }
    }
    const direction = contextCanvas ? await prepareDirection({
      directory, canvas: contextCanvas, ids: idsForContext, prompt, review, attachments, includeImages: includeImages.value,
      signal: requestController.signal, progress: text => { visualProgress.value = text; },
      current: () => !!key && key === taskKey() && canvasId === activeCanvas.value?.id && !isSuperseded(),
      tasks: summary(), decisions: summarize(idsForContext),
    }) : undefined;
    visualProgress.value = "";
    if (!localMedia && !source && !nodeRequest && !feedback) await instance.clearDraft();
    requestController.signal.throwIfAborted();
    if (!localMedia) await uploadAttachments(attachments, directory, requestController.signal);
    direction?.verify();
    if (!isSuperseded()) remoteRunning.value = true;
    pendingRunIds.add(requestRunId);
    activity?.update("connecting");
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Accept-Language": locale.value, "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ prompt, useSkills, directorBrief, mentions, attachments: localMedia ? [] : attachments.map(({ name, path, mimeType }) => ({ name, path, mimeType })), directory, runId: requestRunId, providerId: model.providerId, modelId: model.modelId,
        ...(props.codexCanvasId ? { codexEffort: reasoningEffort.value || undefined, codexContext: direction?.context } : { thinkingLevel: reasoningEffort.value || undefined }),
        sessionFile, resendFrom, canvas: canvasContext ? { id: canvasId, tools: canvasContext.tools, revisionScope } : undefined }),
      signal: requestController.signal,
    });
    connected = response.ok;
    if (connected) activity?.update("waiting");
    for await (const event of readAgentEvents(response, requestController.signal)) {
      if (isSuperseded()) activity?.finish();
      if (feedback && event.type === "userMessage" && event.revisionRequestId === requestRunId) acknowledgeFeedback?.();
      if (isSuperseded() && !["subAgent", "subAgentEvent", "report", "agentMessage"].includes(event.type)) {
        if (event.type === "userMessage") {
          const existing = messages.value.find(message => message.role === "user"
            && (message.entryId === event.id || (event.queueId && message.queueId === event.queueId)));
          const message: AgentMessage = existing ?? (!accepted && !event.queueId ? userMessage : { id: event.id, role: "user", content: event.content ?? "" });
          Object.assign(message, { entryId: event.id, queueId: event.queueId ?? message.queueId, content: event.content ?? message.content, attachments: event.attachments, mentions: event.mentions, delivery: event.delivery });
          if (!existing && message !== userMessage) messages.value.push(message);
          if (message === userMessage) {
            if (!accepted) { reply.replyTo = event.id; reply.delivery = event.delivery; }
            accepted = true;
          }
        }
        continue;
      }
      // 子任务复用发起委派时的画布与取消通道，界面切换不改变工具执行目标。
      let toolEvent: AgentEvent = event;
      let scope = "";
      const canvasRunIds: string[] = [requestRunId];
      while (toolEvent.type === "subAgentEvent") {
        canvasRunIds.push(toolEvent.runId);
        scope += `${toolEvent.file}/`;
        toolEvent = toolEvent.event;
      }
      if (toolEvent.type === "thinking") activity?.update(toolEvent.done ? "waiting" : "reasoning");
      if (toolEvent.type === "text") activity?.update("writing");
      if (toolEvent.type === "tool") activity?.update(toolEvent.tool.status === "running" ? "tool" : "waiting");
      if (toolEvent.type === "question") {
        pendingQuestions.set(`${scope}${toolEvent.toolCallId}`, toolEvent.callId);
        if (!notifiedQuestions.has(toolEvent.callId) && !stopping.value && !projectStops.value
          && !requestController.signal.aborted && !canvasRunIds.some(id => stoppedRunIds.has(id))) {
          notifiedQuestions.add(toolEvent.callId);
          void showNotification({ title: "Lum", body: translate("工具正在等待你的确认") })
            .catch(error => console.warn("系统通知发送失败", error));
        }
      }
      if (toolEvent.type === "tool" && toolEvent.tool.status !== "running") pendingQuestions.delete(`${scope}${toolEvent.tool.id}`);
      if (toolEvent.type === "canvasCall") {
        if (handledCanvasCalls.has(toolEvent.callId)) throw new Error("收到重复的画布调用");
        handledCanvasCalls.add(toolEvent.callId);
        canvasCall = { controller: new AbortController(), runIds: canvasRunIds };
        if (canvasRunIds.some(id => stoppedRunIds.has(id))) canvasCall.controller.abort();
        try {
          activity?.update("tool");
          await sendCanvasResult(toolEvent, canvasContext, AbortSignal.any([requestController.signal, canvasCall.controller.signal]));
          activity?.update("waiting");
        } finally { canvasCall = undefined; }
        continue;
      }
      if (nodeRequest && event.type === "error") throw new Error(event.message);
      switch (event.type) {
        case "accepted":
          runId = event.runId;
          remoteRunning.value = true;
          forwarded = true;
          if (event.message) {
            const existing = messages.value.find(message => message.role === "user" && message.queueId === event.message.id);
            if (existing && existing !== userMessage) messages.value = messages.value.filter(message => message !== userMessage);
            else {
              userMessage.queueId = event.message.id;
              if (event.message.mode === "steer" && !userMessage.entryId) {
                const previousUser = messages.value.findLast(message => message.role === "user" && message !== userMessage);
                userMessage.delivery = { mode: "steer", taskMessageId: previousUser?.delivery?.taskMessageId ?? previousUser?.entryId ?? previousUser?.id ?? event.message.id };
              }
            }
          }
          if (ownsStream) {
            stream.finish();
            messages.value = messages.value.filter(message => message !== reply);
          }
          break;
        case "userMessage":
          runId = requestRunId;
          remoteRunning.value = true;
          if (!accepted) {
            if (!ownsStream) {
              messages.value.push(reply);
              stream.begin(reply);
            }
            userMessage.entryId = event.id;
            // 本地图片和视频不存入历史记录，请求未被接收时保留原草稿。
            if (localMedia && input.value === instance && !source && !isSuperseded()) {
              const current = instance.getDraft();
              if (current.prompt === draft?.prompt && current.attachments.length === attachments.length &&
                attachments.every((item, i) => item.file === current.attachments[i]?.file)) await instance.clearDraft();
            }
            if (props.codexCanvasId && messages.value.find(item => item.role === "user" && item.entryId) === userMessage) emit("sent", prompt);
            userMessage.queueId = event.queueId;
            userMessage.delivery = event.delivery;
            reply.replyTo = event.id;
            reply.delivery = event.delivery;
            if (source) {
              messages.value.splice(resendIndex, messages.value.length - resendIndex, userMessage, reply);
              stats.value = undefined;
              contextUsage.value = undefined;
              await instance.restoreEditingDraft();
            }
            accepted = true;
            ownsStream = true;
          }
          applyEvent(event);
          break;
        case "stats":
          if (source && !accepted) break;
          applyEvent(event);
          break;
        default: applyEvent(event);
      }
    }
    if (ownsStream && !forwarded && !isSuperseded()) {
      remoteRunning.value = false;
      clearQueue();
    }
    pendingRunIds.delete(requestRunId);
    if (runId === requestRunId) runId = undefined;
    if (source && !accepted) throw new Error("服务端未确认重发，请重新打开对话后重试");
    if (!props.codexCanvasId) emit("sent", mentionPlainText(prompt, mentions) || attachments[0]?.name || "新对话");
    if (accepted && ownsStream && !forwarded && !isSuperseded() && !props.initialSession?.parentFile && !stopping.value && !projectStops.value
      && !requestController.signal.aborted && !stoppedRunIds.has(requestRunId)) {
      void showNotification({ title: "Lum", body: translate("Agent 已完成回复") })
        .catch(error => console.warn("系统通知发送失败", error));
    }
  } catch (error) {
    if (!pendingRunIds.has(requestRunId) && !connected && !accepted && !wasRemoteRunning && runId === requestRunId) {
      remoteRunning.value = false;
      runId = undefined;
    }
    if ((error as { terminal?: boolean })?.terminal) {
      pendingRunIds.delete(requestRunId);
      if (!isSuperseded() && (!wasRemoteRunning || runId === requestRunId)) {
        remoteRunning.value = false;
        runId = undefined;
        clearQueue();
      }
    }
    if (nodeRequest) { stream.finish(); throw error; }
    const responseMessage = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
    const message = requestController.signal.aborted || stoppedRunIds.has(requestRunId) ? translate("已停止生成") : responseMessage || (error instanceof Error ? error.message : translate("发送失败，请重试"));
    if (feedback && !accepted) {
      feedback.error = message;
      messages.value = messages.value.filter(item => item !== userMessage && item !== reply);
      if (!isSuperseded()) { remoteRunning.value = false; if (runId === requestRunId) runId = undefined; pendingRunIds.delete(requestRunId); }
    } else if ((source && !accepted) || !ownsStream) { userMessage.error = message; ElMessage.error(message); }
    else if (isSuperseded()) {
      reply.error = message;
      reply.streaming = false;
      if (!messages.value.includes(reply)) { userMessage.error = message; ElMessage.error(message); }
    }
    else stream.receive({ type: "error", message });
  } finally {
    activity?.finish();
    nodeRequest?.signal.removeEventListener("abort", abortNodeRequest);
    unlistenStop();
    // ACT: Bun 的流断开事件可能不触发；主动结束仍在等待的提问，不依赖断开通知。
    for (const callId of pendingQuestions.values()) {
      void fetch("/api/agent/answer", {
        method: "POST", headers: { "Accept-Language": locale.value, "Content-Type": "application/json", "x-lum-workspace": "1" },
        body: JSON.stringify({ directory, callId, cancelled: true }), keepalive: true,
      }).catch(() => {});
    }
    if (ownsStream && !forwarded && !isSuperseded()) stream.finish();
    if (!isSuperseded() && stoppedRunIds.has(requestRunId) && (!runId || runId === requestRunId)) {
      remoteRunning.value = false;
      runId = undefined;
      clearQueue();
    }
    if (!isSuperseded()) compacting.value = false;
    busy.value = false;
    controller = undefined;
    connected = false;
    frozenScopeLabel.value = "";
    visualProgress.value = "";
  }
  // 节点必须拿到本次请求的最终回复，不能把“模型解释未执行”一律变成未知错误。
  if (nodeRequest) return { reply: reply.content.trim(), error: reply.error };
}

watch(() => !props.initialSession?.parentFile && props.active && !locked.value && !!input.value && !!createCanvasContext?.()
  && !editingId.value && (!(busy.value || remoteRunning.value) || !workspaceStore.pendingAgentMessage?.attachments?.length) ? workspaceStore.pendingAgentMessage : null, async message => {
  const instance = input.value;
  if (!message || !instance || message.directory !== directory) return;
  const filled = message.source === "canvas" && message.submit === false
    ? instance.fillPromptPackage(message.prompt)
    : await instance.fillPrompt(message.prompt, message.attachments ?? []);
  if (!filled || input.value !== instance || !props.active || workspaceStore.pendingAgentMessage !== message) return;
  workspaceStore.pendingAgentMessage = null;
  if (message.submit !== false) void submitMessage();
}, { flush: "post" });

// 节点请求复用当前总 Agent 会话、模型与画布工具；草稿结果仍由节点管理。
const nodeRequests = new Map<string, { controller: AbortController; started: boolean }>();
function handleNodeRequest(event: Event) {
  const detail = (event as CustomEvent).detail;
  if ((detail?.scope !== "lum.previs" && detail?.scope !== "toonflow.previs") || detail.accepted || detail.directory !== directory || !props.active || props.initialSession?.parentFile) return;
  if (props.codexCanvasId && detail.attachments?.length) {
    detail.error = "当前 Codex 片场编排不支持参考图附件。请在片场 AI 模型栏选择支持看图的模型后重试。";
    return;
  }
  if (!selectedModelChoice.value) { detail.error = "请在片场的 AI 模型栏选择已配置的模型"; return; }
  const canvasId = createCanvasContext?.()?.id;
  if (!canvasId) { detail.error = "当前画布尚未就绪，请等待加载完成再重试"; return; }
  const model = selectedModel.value;
  const sessionFile = props.sessionFile;
  if (editingId.value !== undefined) { detail.error = "总 Agent 正在编辑已有消息，请完成或取消该消息编辑后再重试"; return; }
  detail.accepted = true;
  const controller = new AbortController();
  const pending = { controller, started: false };
  nodeRequests.set(detail.requestId, pending);
  const attachments: AgentAttachment[] = Array.isArray(detail.attachments) ? detail.attachments.filter((item: AgentAttachment) => typeof item?.path === "string" && item.path.startsWith("assets/") && typeof item.name === "string" && ["image/png", "image/jpeg", "image/webp"].includes(item.mimeType)).map((item: AgentAttachment) => ({ path: item.path, name: item.name, mimeType: item.mimeType })) : [];
  const run = async () => {
    if (locked.value || remoteRunning.value || !input.value) {
      window.dispatchEvent(new CustomEvent("lum:agentNodeProgress",{detail:{scope:detail.scope,requestId:detail.requestId,message:"正在等待总 Agent 当前任务完成，可取消等待"}}));
      await new Promise<void>((resolve,reject) => {
        let stop = () => {};
        const abort = () => { stop(); reject(new Error("已取消等待总 Agent")); };
        stop = watch([locked,remoteRunning,input],() => { if (!locked.value && !remoteRunning.value && input.value) { stop(); controller.signal.removeEventListener("abort",abort); resolve(); } });
        controller.signal.addEventListener("abort",abort,{once:true});
        if (controller.signal.aborted) abort();
      });
    }
    controller.signal.throwIfAborted();
    // 排队时可以切换面板，但不能把已接收的请求交给另一个项目、会话或模型。
    if (!props.currentConversation || props.initialSession?.parentFile || directory !== workspaceStore.project?.directory ||
      (sessionFile && sessionFile !== props.sessionFile) || model !== selectedModel.value) {
      throw new Error("总 Agent 对话或模型已切换，请重新提交片场请求");
    }
    pending.started = true;
    window.dispatchEvent(new CustomEvent("lum:agentNodeProgress",{detail:{scope:detail.scope,requestId:detail.requestId,message:"总 Agent 正在处理片场请求…"}}));
    return sendMessage(undefined, { prompt: detail.prompt, canvasId, signal: controller.signal, attachments });
  };
  void run().then(result => {
    const outcome = result && "reply" in result ? result : undefined;
    const error = controller.signal.aborted ? "已取消生成" : outcome ? outcome.error : "片场请求未提交，请检查总 Agent 会话和模型后重试。";
    window.dispatchEvent(new CustomEvent("lum:agentNodeResult", { detail: { scope: detail.scope, requestId: detail.requestId, reply: outcome?.reply.slice(0, 4000), error } }));
  }, error => {
    window.dispatchEvent(new CustomEvent("lum:agentNodeResult", { detail: { scope: detail.scope, requestId: detail.requestId, error: error instanceof Error ? error.message : "总 Agent 请求失败" } }));
  }).finally(() => nodeRequests.delete(detail.requestId));
}
function handleNodeCancel(event: Event) {
  const detail = (event as CustomEvent).detail;
  if ((detail?.scope !== "lum.previs" && detail?.scope !== "toonflow.previs") || detail.directory !== directory) return;
  if (!nodeRequests.has(detail.requestId)) return;
  const pending = nodeRequests.get(detail.requestId)!;
  pending.controller.abort();
  if (pending.started) void stopMessage();
}
window.addEventListener("lum:agentNodeRequest", handleNodeRequest);
function handleRevisionFeedback(event: Event) {
  const detail = (event as CustomEvent<RevisionFeedback>).detail;
  if (!props.active || props.initialSession?.parentFile || detail?.completion || detail?.directory !== directory || activeCanvas.value?.id !== detail.canvasId) return;
  if (!selectedModelChoice.value) { detail.error = "请先在总 Agent 选择已配置的文本模型"; return; }
  if (!input.value || editingId.value || locked.value || compacting.value || remoteRunning.value || reviewRows.value.length || applyingRevision.value) { detail.error = "总 Agent 正在处理其他任务或修改预览，请处理后再提交意见"; return; }
  const nodes = activeCanvas.value.revisionGraph().nodes;
  if (!detail.prompt?.trim() || !detail.nodeIds?.length || detail.nodeIds.some(id => !nodes.some(node => node.id === id))
    || detail.textRange && !detail.nodeIds.includes(detail.textRange.nodeId)) { detail.error = "意见目标或内容已变化，请重新选择"; return; }
  detail.completion = new Promise<void>((resolve, reject) => {
    void sendMessage(undefined, undefined, detail, resolve).then(
      () => reject(new Error(detail.error || "未收到这条修改意见的服务端回执。原文和范围已保留，可在此重试。")), reject,
    );
  });
}
window.addEventListener("lum:canvasRevisionFeedback", handleRevisionFeedback);
window.addEventListener("lum:agentNodeCancel", handleNodeCancel);
onBeforeUnmount(() => {
  window.removeEventListener("lum:agentNodeRequest", handleNodeRequest);
  window.removeEventListener("lum:canvasRevisionFeedback", handleRevisionFeedback);
  window.removeEventListener("lum:agentNodeCancel", handleNodeCancel);
  for (const pending of nodeRequests.values()) pending.controller.abort();
});

onBeforeUnmount(abortRequest);
</script>

<style lang="scss">
.directionOptions {
  font-size:12px; line-height:1.6; max-height:min(400px,55vh); overflow:auto; overflow-wrap:anywhere;
  label { display:flex; align-items:center; gap:5px; cursor:pointer; font-size:13px; }
  p { margin:5px 0 10px; color:var(--el-text-color-secondary); }
  article { margin-top:6px; padding-top:6px; border-top:1px solid var(--el-border-color); }
  button { float:right; background:none; border:0; color:var(--lum-link); cursor:pointer; }
}
.agentConversation {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;

  .revisionScope {
    flex-shrink: 0;
    margin: 4px 12px 8px;
    font-size: 12px;
    color: var(--el-text-color-secondary);
    overflow-wrap: anywhere;
  }

  .scopePicker, .directionButton {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-height: 30px;
    padding: 0 6px;
    font: inherit;
    color: inherit;
    white-space: nowrap;
    background: none;
    border: 0;
    border-radius: var(--lum-control-radius);
    cursor: pointer;
    svg { flex: none; }
    &:hover { background: var(--el-fill-color); color: var(--lum-text); }
    &:focus-visible, &:has(:focus-visible) { outline: 2px solid var(--lum-link); }
    &:disabled, &:has(:disabled) { cursor: not-allowed; opacity: .65; }
  }
  .scopePicker {
    position: relative;
    min-width: 0;
    span { overflow: hidden; text-overflow: ellipsis; }
    select { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: inherit; font: inherit; }
  }
  .directionButton { flex: none; margin-left: auto; }
  @container composer (max-width: 354px) {
    .scopePicker, .directionButton { padding: 0 3px; gap: 3px; }
    .scopePicker svg:first-child { display: none; }
  }
  @container composer (max-width: 340px) {
    .directionButton svg { display: none; }
  }
  @container composer (max-width: 305px) {
    .directionButton { justify-content: center; min-width: 30px; span { display: none; } svg { display: block; } }
  }
  @container composer (max-width: 254px) {
    .creationTools .toolsTrigger svg:first-child { display: none; }
    .scopePicker svg { display: none; }
  }

  .compactionStatus {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
    margin: 0 12px 8px;
    color: var(--el-text-color-secondary);
    font-size: 12px;
  }

  .messageQueue {
    flex-shrink: 0;
    max-height: 160px;
    margin: 0 24px -1px;
    border: 1px solid var(--el-border-color-light);
    border-bottom: 0;
    border-radius: 14px 14px 0 0;
    background: var(--el-fill-color-extra-light);
    overflow-y: auto;

    .queueMessage {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 5px 10px;
      color: var(--el-text-color-regular);
      font-size: 12px;

      & + .queueMessage { border-top: 1px solid var(--el-border-color-extra-light); }

      .queueIcon {
        flex-shrink: 0;
        color: var(--el-text-color-secondary);
      }

      .queueContent {
        flex: 1;
        min-width: 0;
        margin: 0;
        overflow: hidden;
        line-height: 24px;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .queueActions {
        display: flex;
        flex-shrink: 0;
        align-items: center;
        gap: 2px;

        .el-button {
          height: 24px;
          margin: 0;
          color: var(--el-text-color-secondary);
        }

        .queueSteer {
          padding: 0 5px;

          > span { gap: 3px; }
        }

        .queueIconButton {
          width: 24px;
          padding: 0;
        }
      }
    }
  }
}
</style>
