<template>
  <section v-show="visible" class="agent">
    <agentMenu
      :key="conversationKey"
      :name="name"
      :history="history"
      :codexChat="!!codexCanvasId"
      :sessionFile="sessionFile"
      :parentFile="selectedConversation?.parentFile"
      :subAgents="selectedConversation?.subAgents"
      :loading="loading || historyLoading"
      @open-sub-agent="selectConversation"
      @back="backToParent"
      @new-chat="newConversation"
      @history="loadHistory(!initialized)"
      @select="selectConversation"
      @rename="renameConversation"
      @remove="removeConversation"
      @close="visible = false">
      <template #actions><slot name="menuActions" /></template>
    </agentMenu>
    <conversation
      v-for="item in conversations"
      v-show="item.key === conversationKey"
      :key="item.key"
      :ref="instance => setConversationRef(item, instance)"
      :currentConversation="item.key === conversationKey && (!suspended || !!codexCanvasId)"
      :active="visible && item.key === conversationKey"
      :initialSession="item.session"
      :initialModel="item.initialModel"
      :codexCanvasId="codexCanvasId"
      :canvasCodex="!!canvasId && !item.parentFile"
      :preferredModel="item.key === conversationKey && !item.parentFile ? preferredModel : undefined"
      @selectModel="emit('selectModel', $event)"
      :sessionFile="item.file"
      :disabled="loading || !initialized"
      :historyFailed="!loading && !initialized"
      :branchingId="branchingId"
      @session="setSessionFile(item, $event)"
      @branch="newConversation({ file: item.file, message: $event })"
      @event="receiveAgentEvent"
      @sent="updateConversationName(item, $event)" />
  </section>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, watch, type ComponentPublicInstance } from "vue";
import axios from "axios";
import { translate } from "@lum/i18n/vue";
import { ElMessage } from "element-plus";
import { codexTextModels, modelChoices } from "@/stores/settings";
import { useWorkspaceStore } from "@/stores/workspace";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { stopAgent } from "@/lib/agentControl";
import { waitForControlValue } from "@/lib/mcpControl";
import type { AgentConversation, AgentHistory, AgentMessage } from "./types";
import type { AgentEvent, AgentMention, AgentSubAgent } from "@lum/server/agent/types";
import agentMenu from "./menu.vue";
import conversation from "./conversation.vue";
import { agentSessionScope, codexDraftKey, readConversation } from "./canvasCodex";

const props = defineProps<{ suspended?: boolean; canvasId?: string; codexCanvasId?: string; preferredModel?: string }>();
const emit = defineEmits<{ selectModel: [value: string] }>();
const visible = defineModel<boolean>({ default: false });
type OpenConversation = { key: number; name: string; file?: string; parentFile?: string; runId?: string; retiredRunIds: Set<string>; subAgents: AgentSubAgent[]; session: AgentConversation | null; initialModel?: string };
// ACT: 会话实例保留到工作区关闭，让切换后的回复继续接收流式内容。
const conversations = ref<OpenConversation[]>([]);
const conversationKey = ref(0);
const selectedConversation = computed(() => conversations.value.find(item => item.key === conversationKey.value));
// ACT: 新对话是现有自动命名逻辑使用的保留值；仅翻译显示，不改变存储或比较值。
const name = computed(() => {
  const value = selectedConversation.value?.name;
  return value && value !== "新对话" ? value : translate("新对话");
});
const sessionFile = computed(() => selectedConversation.value?.file);
const workspaceStore = useWorkspaceStore();
let projectDirectory = workspaceStore.project?.directory;
const codexSessionKey = computed(() => props.codexCanvasId && workspaceStore.project?.directory
  ? "lum.canvasAgent.session." + JSON.stringify([workspaceStore.project.directory, props.codexCanvasId]) : undefined);
watch(sessionFile, file => {
  if (!file || !codexSessionKey.value) return;
  try { localStorage.setItem(codexSessionKey.value, file); } catch { /* 存储不可用时仍可在本页切换对话。 */ }
}, { flush: "sync" });
const history = ref<AgentHistory[]>([]);
const loading = ref(false);
const branchingId = ref<string>();
const historyLoading = ref(false);
const initialized = ref(false);
let requestId = 0;
let nextConversationKey = 0;
const conversationRefs = new Map<number, InstanceType<typeof conversation>>();
const drafts = inject<Map<string, unknown> | undefined>("codexDrafts", undefined);
const pendingEvents = new Map<number, AgentEvent[]>();

function showConversation(session: AgentConversation | null, activate = true) {
  const existing = session && conversations.value.find(item => item.file === session.file);
  if (existing) {
    if (activate) conversationKey.value = existing.key;
    return existing;
  }
  const key = ++nextConversationKey;
  const item = { key, name: session?.name || "新对话", file: session?.file, parentFile: session?.parentFile, runId: session?.runId, retiredRunIds: new Set<string>(), subAgents: session?.subAgents ?? [], session };
  conversations.value.push(item);
  if (activate) conversationKey.value = key;
  return conversations.value[conversations.value.length - 1]!;
}

function setConversationRef(item: OpenConversation, instance: Element | ComponentPublicInstance | null) {
  if (!instance) { conversationRefs.delete(item.key); return; }
  const view = instance as InstanceType<typeof conversation>;
  conversationRefs.set(item.key, view);
  for (const event of pendingEvents.get(item.key) ?? []) view.receiveEvent(event);
  pendingEvents.delete(item.key);
}

function deliverEvent(item: OpenConversation, event: AgentEvent) {
  const view = conversationRefs.get(item.key);
  if (view) view.receiveEvent(event);
  else {
    const events = pendingEvents.get(item.key) ?? [];
    events.push(event);
    pendingEvents.set(item.key, events);
  }
}

function receiveAgentEvent(event: AgentEvent) {
  if (event.type === "subAgent") {
    const child = conversations.value.find(item => item.file === event.agent.file);
    if (event.agent.runId && child?.retiredRunIds.has(event.agent.runId)) return;
    const currentRunId = child && (conversationRefs.get(child.key)?.getRunId() ?? child.runId);
    if (currentRunId && event.agent.runId && currentRunId !== event.agent.runId) return;
    const parent = conversations.value.find(item => item.file === event.agent.parentFile);
    if (!parent) return;
    const current = parent.subAgents.find(agent => agent.file === event.agent.file);
    if (current) Object.assign(current, event.agent);
    else parent.subAgents.push(event.agent);
    if (event.agent.status === "running" && !current && !child) {
      showConversation({ ...event.agent, parentFile: parent.file, messages: [], running: true }, false);
    }
    return;
  }
  if (event.type === "subAgentEvent") {
    const child = conversations.value.find(item => item.file === event.file);
    if (!child) {
      receiveAgentEvent(event.event);
      return;
    }
    const currentRunId = conversationRefs.get(child.key)?.getRunId();
    if (currentRunId) setConversationRun(child, currentRunId);
    if (child.retiredRunIds.has(event.runId)) return;
    if (event.event.type === "session") {
      if (event.event.file !== event.file || event.event.runId !== event.runId) return;
      setConversationRun(child, event.runId);
    } else if (child.runId && child.runId !== event.runId) return;
    if (event.event.type === "error") {
      const agent = conversations.value.find(item => item.file === child.parentFile)?.subAgents.find(agent => agent.file === event.file);
      if (agent?.status === "running") Object.assign(agent, { status: "cancelled", result: event.event.message });
    }
    if (event.event.type === "done" || event.event.type === "error") {
      child.retiredRunIds.add(event.runId);
      child.runId = undefined;
    }
    deliverEvent(child, event.event);
    return;
  }
  if (event.type === "report") {
    const parent = conversations.value.find(item => item.file === event.parentFile);
    if (parent) deliverEvent(parent, event);
  }
  if (event.type === "agentMessage") {
    const recipient = conversations.value.find(item => item.file === event.toFile);
    if (recipient) deliverEvent(recipient, event);
  }
}

function backToParent() {
  const file = selectedConversation.value?.parentFile;
  if (file) void selectConversation(file);
}

function updateConversationName(item: OpenConversation, prompt: string) {
  if (!props.codexCanvasId && item.name !== "新对话") return;
  item.name = prompt.slice(0, props.codexCanvasId ? 60 : 80);
  const entry = history.value.find(entry => entry.file === item.file);
  if (entry) entry.name = item.name;
}

function setSessionFile(item: OpenConversation, file: string) {
  item.file = file;
  const runId = conversationRefs.get(item.key)?.getRunId();
  if (runId) setConversationRun(item, runId);
  if (item.parentFile) return;
  if (!history.value.some(entry => entry.file === file)) {
    history.value.unshift({ file, name: item.name, modified: new Date().toISOString(), messageCount: 0 });
  }
}

function setConversationRun(item: OpenConversation, runId: string) {
  // 已结束的 runId 保留到会话关闭，拒绝另一条转发流的迟到事件。
  if (item.retiredRunIds.has(runId)) return;
  if (item.runId && item.runId !== runId) item.retiredRunIds.add(item.runId);
  item.runId = runId;
}

async function newConversation(source?: { file?: string; message: AgentMessage }) {
  if (loading.value || historyLoading.value || (source && props.codexCanvasId)) return;
  const directory = workspaceStore.project?.directory;
  if (!directory) return ElMessage.warning("请先打开项目");
  if (source && (!source.file || !(source.message.entryId || source.message.replyTo))) return ElMessage.warning("消息尚未保存，请稍后创建分支");
  const initialModel = conversationRefs.get(conversationKey.value)?.getSelectedModel();
  const currentRequest = ++requestId;
  const errorMessage = source ? "创建对话分支失败" : "新建对话失败";
  branchingId.value = source?.message.id;
  loading.value = true;
  try {
    const { data } = await axios.post<{ code: number; data: AgentConversation; message?: string }>(source ? "/api/agent/branch" : "/api/agent/create", {
      ...agentSessionScope(directory, props.codexCanvasId),
      ...(source ? { sessionFile: source.file, ...(source.message.entryId ? { entryId: source.message.entryId } : { replyTo: source.message.replyTo }) } : {}),
    }, { headers: { "x-lum-workspace": "1" } });
    if (data.code !== 200) throw new Error(data.message || errorMessage);
    if (currentRequest !== requestId) return;
    const session = data.data;
    if (props.codexCanvasId && (session.providerId !== "lum-codex" || !session.file)) throw new Error(errorMessage);
    history.value.unshift({ file: session.file, name: session.name, modified: new Date().toISOString(), messageCount: session.messages.length });
    showConversation(session).initialModel = initialModel;
    initialized.value = true;
  } catch (error) {
    if (currentRequest === requestId) ElMessage.error(axios.isAxiosError(error)
      ? error.response?.data?.message || errorMessage
      : error instanceof Error ? error.message : errorMessage);
  } finally {
    if (currentRequest === requestId) {
      loading.value = false;
      branchingId.value = undefined;
    }
  }
}

// 首次默认会话只在发送后才出现在服务端列表。由当前画布的已保存会话还原其默认文件名。
function includeDefaultDraft(directory: string) {
  const file = history.value[0]?.file.replace(/-[a-f0-9]{32}\.jsonl$/, ".jsonl");
  if (!file || history.value.some(item => item.file === file)) return;
  const open = conversations.value.find(item => item.file === file);
  if (open ? conversationRefs.get(open.key)?.hasDraft() : drafts?.has(codexDraftKey(directory, file))) {
    history.value.push({ file, name: "未发送草稿", modified: new Date().toISOString(), messageCount: 0 });
  }
}

async function loadHistory(openLatest = false) {
  const directory = workspaceStore.project?.directory;
  const canvasId = props.codexCanvasId;
  if (!directory || loading.value || historyLoading.value) return;
  const currentRequest = ++requestId;
  historyLoading.value = true;
  loading.value = openLatest;
  try {
    const { data } = await axios.get<{ code: number; data: AgentHistory[]; message?: string }>("/api/agent/list", {
      params: agentSessionScope(directory, canvasId), headers: { "x-lum-workspace": "1" },
    });
    if (data.code !== 200) throw new Error(data.message || "读取历史对话失败");
    if (currentRequest !== requestId) return;
    history.value = data.data;
    if (canvasId) includeDefaultDraft(directory);
    for (const item of conversations.value) {
      if (!item.file) continue;
      if (canvasId) {
        const entry = history.value.find(entry => entry.file === item.file);
        if (entry) item.name = entry.name;
      } else {
        // 普通会话的首条回复结束前可能尚未落盘，仍允许从历史菜单切回。
        setSessionFile(item, item.file);
      }
    }
    if (openLatest) {
      let file = history.value[0]?.file;
      if (codexSessionKey.value) {
        try {
          const saved = localStorage.getItem(codexSessionKey.value);
          if (saved && history.value.some(entry => entry.file === saved)) file = saved;
        } catch { /* 存储不可用时使用最近对话。 */ }
      }
      // 没有记录时，Codex 仍从服务端取得当前画布可直接发送的默认空会话。
      const session = canvasId || (file && !workspaceStore.pendingAgentMessage)
        ? await readConversation({ directory, canvasId, sessionFile: file }) : null;
      if (currentRequest !== requestId) return;
      if (canvasId) conversations.value = [];
      showConversation(session);
      initialized.value = true;
    }
  } catch (error) {
    if (currentRequest === requestId) ElMessage.error(error instanceof Error ? error.message : "读取历史对话失败");
  } finally {
    if (currentRequest === requestId) {
      historyLoading.value = false;
      loading.value = false;
    }
  }
}

async function selectConversation(file: string) {
  const directory = workspaceStore.project?.directory;
  if (!directory || loading.value || historyLoading.value || file === sessionFile.value) return;
  const existing = conversations.value.find(item => item.file === file);
  if (existing) {
    conversationKey.value = existing.key;
    return;
  }
  const currentRequest = ++requestId;
  loading.value = true;
  try {
    const session = await readConversation({ directory, canvasId: props.codexCanvasId, sessionFile: file });
    if (currentRequest !== requestId) return;
    showConversation(session);
    initialized.value = true;
  } catch (error) {
    if (currentRequest === requestId) ElMessage.error(error instanceof Error ? error.message : "读取对话失败");
  } finally {
    if (currentRequest === requestId) loading.value = false;
  }
}

async function renameConversation(file: string, value: string) {
  if (props.codexCanvasId) return;
  const directory = workspaceStore.project?.directory;
  const item = history.value.find(item => item.file === file);
  const nextName = value.trim();
  if (!directory || loading.value || historyLoading.value || (!item && file !== sessionFile.value)) return;
  if (!nextName || nextName.length > 80) return ElMessage.warning("请输入 1–80 个字符的对话名称");
  if (nextName === (file === sessionFile.value ? name.value : item?.name)) return;
  const currentRequest = ++requestId;
  loading.value = true;
  try {
    const { data } = await axios.patch<{ code: number; data: { name: string }; message?: string }>("/api/agent/rename", {
      directory, sessionFile: file, name: nextName,
    }, { headers: { "x-lum-workspace": "1" } });
    if (data.code !== 200) throw new Error(data.message || "重命名对话失败");
    if (currentRequest !== requestId) return;
    if (item) item.name = data.data.name;
    const opened = conversations.value.find(item => item.file === file);
    if (opened) opened.name = data.data.name;
  } catch (error) {
    if (currentRequest === requestId) ElMessage.error(axios.isAxiosError(error)
      ? error.response?.data?.message || "重命名对话失败"
      : error instanceof Error ? error.message : "重命名对话失败");
  } finally {
    if (currentRequest === requestId) loading.value = false;
  }
}

async function removeConversation(file: string) {
  if (props.codexCanvasId) return;
  const directory = workspaceStore.project?.directory;
  if (!directory || loading.value || historyLoading.value || history.value.length <= 1 || !history.value.some(item => item.file === file)) return;
  if (!/^[\w-]+\.jsonl$/.test(file)) return ElMessage.error("对话文件名无效");
  const currentRequest = ++requestId;
  loading.value = true;
  try {
    await useWorkspaceFiles(directory).remove(`.agent/sessions/${file}`);
    if (currentRequest !== requestId) return;
    history.value = history.value.filter(item => item.file !== file);
    if (file === sessionFile.value) {
      showConversation(null);
      initialized.value = true;
    }
    conversations.value = conversations.value.filter(item => item.file !== file);
  } catch (error) {
    if (currentRequest === requestId) ElMessage.error(axios.isAxiosError(error)
      ? error.response?.data?.message || "移除历史对话失败"
      : error instanceof Error ? error.message : "移除历史对话失败");
  } finally {
    if (currentRequest === requestId) loading.value = false;
  }
}

function stopProject(directory = projectDirectory) {
  if (!directory) return;
  const stops = [...conversationRefs.values()].map(view => view.beginProjectStop());
  void stopAgent(directory, stops.flatMap(stop => stop.runIds)).then(() => {
    for (const stop of stops) stop.finish(true);
  }).catch(error => {
    for (const stop of stops) stop.finish(false);
    ElMessage.error(error instanceof Error ? error.message : "停止生成失败，请重试");
  });
}

function pageHide() {
  stopProject();
}

watch(() => workspaceStore.project?.directory, directory => {
  if (projectDirectory && projectDirectory !== directory) stopProject(projectDirectory);
  projectDirectory = directory;
  requestId++;
  history.value = [];
  conversations.value = [];
  conversationRefs.clear();
  pendingEvents.clear();
  initialized.value = false;
  loading.value = false;
  branchingId.value = undefined;
  historyLoading.value = false;
  showConversation(null);
  if (visible.value && directory) void loadHistory(true);
}, { immediate: true, flush: "sync" });
watch(visible, active => {
  if (active && !initialized.value) void loadHistory(true);
});
let prepareNodeTask: Promise<void> | undefined;
async function addNodeMention(mention: AgentMention) {
  const directory = projectDirectory;
  if (!directory) return false;
  visible.value = true;
  await nextTick();
  if (loading.value) await waitForControlValue(() => !loading.value ? true : undefined, AbortSignal.timeout(15000));
  await nextTick();
  if (directory !== projectDirectory || !visible.value || !initialized.value) return false;
  return await conversationRefs.get(conversationKey.value)?.addNodeMention(mention) ?? false;
}
async function openFeedbackAgent() {
  const directory = projectDirectory;
  if (!directory) throw new Error("请先打开项目");
  visible.value = true;
  await nextTick();
  await waitForControlValue(() => !loading.value && !historyLoading.value ? true : undefined, AbortSignal.timeout(15000));
  if (!initialized.value) await loadHistory(true);
  const checkProject = () => {
    if (directory !== projectDirectory || !visible.value || !initialized.value) throw new Error("当前项目或对话已切换，请重新提交意见");
  };
  checkProject();
  const ancestors = new Set<string>();
  while (selectedConversation.value?.parentFile) {
    const parent = selectedConversation.value.parentFile;
    if (ancestors.has(parent)) throw new Error("对话的父会话关系无效");
    ancestors.add(parent);
    await selectConversation(parent);
    checkProject();
    if (selectedConversation.value?.file !== parent) throw new Error("未能打开对应的主会话，请重新提交意见");
  }
  const item = selectedConversation.value;
  if (!item) throw new Error("总 Agent 对话尚未就绪");
  if (!item.file) {
    const { data } = await axios.post<{ code: number; data: AgentConversation; message?: string }>("/api/agent/create", { directory }, { headers: { "x-lum-workspace": "1" } });
    checkProject();
    if (data.code !== 200 || !data.data?.file || item.key !== conversationKey.value) throw new Error(data.message || "未能准备意见所属的主会话");
    setSessionFile(item, data.data.file);
  }
  await nextTick();
  checkProject();
  if (item.key !== conversationKey.value || !conversationRefs.get(item.key)) throw new Error("总 Agent 对话尚未就绪");
}
defineExpose({ getSelectedModel: () => conversationRefs.get(conversationKey.value)?.getSelectedModel(), addNodeMention, openFeedbackAgent });
function prepareNodeAgent(event: Event) {
  const detail = (event as CustomEvent).detail;
  if (props.suspended || (detail?.scope !== "lum.previs" && detail?.scope !== "toonflow.previs") || detail.directory !== projectDirectory || detail.prepare) return;
  prepareNodeTask ??= (async () => {
    if (workspaceStore.pendingAgentMessage) throw new Error("总 Agent 已有待发送任务，请等待处理后再生成预演修改");
    if (loading.value || historyLoading.value) await new Promise<void>((resolve,reject) => {
      const timer = window.setTimeout(() => { stop(); reject(new Error("总 Agent 对话加载超时，请重试")); },15000);
      const stop = watch([loading,historyLoading],() => { if (!loading.value && !historyLoading.value) { stop(); window.clearTimeout(timer); resolve(); } });
    });
    if (detail.directory !== projectDirectory) throw new Error("项目已切换，请重新打开片场");
    visible.value = true;
    if (!initialized.value) await loadHistory(true);
    let current = selectedConversation.value;
    const visited = new Set<number>();
    while (current?.parentFile && !visited.has(current.key)) {
      visited.add(current.key);
      current = conversations.value.find(item => item.file === current!.parentFile);
    }
    if (!current || current.parentFile) current = conversations.value.find(item => !item.parentFile);
    if (!current) { if (!initialized.value) throw new Error("无法加载当前项目的总 Agent 对话，请重试"); current = showConversation(null); }
    conversationKey.value = current.key;
    await nextTick();
  })().finally(() => { prepareNodeTask = undefined; });
  detail.prepare = prepareNodeTask.then(() => {
    if (detail.directory !== projectDirectory) throw new Error("项目已切换，请重新打开片场");
    const view = conversationRefs.get(conversationKey.value);
    if (!view) throw new Error("总 Agent 对话还未准备好，请重试");
    const current = view.getSelectedModel();
    if (typeof detail.model === "string" && detail.model !== current) view.setSelectedModel(detail.model);
    detail.models = modelChoices.value.map(item => ({value:item.value,label:item.label + " · " + item.providerId}));
    // 从 Codex 切到项目模型会重新挂载会话，旧视图尚未收到新选择。
    const selected = detail.model ?? current;
    const codex = props.codexCanvasId && codexTextModels.value.find(item => item.value === selected);
    if (codex) detail.models.unshift({ value: codex.value, label: codex.label + " · 仅文字编排" });
    detail.selectedModel = detail.models.some((item: { value: string }) => item.value === selected) ? selected : "";
  });
}
window.addEventListener("lum:agentNodePrepare", prepareNodeAgent);
window.addEventListener("pagehide", pageHide);
onBeforeUnmount(() => {
  requestId++;
  stopProject();
  window.removeEventListener("pagehide", pageHide);
  window.removeEventListener("lum:agentNodePrepare", prepareNodeAgent);
});

</script>

<style scoped lang="scss">
.agent {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  padding-bottom: 8px;
  overflow: hidden;
  font-size: 13px;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
}
</style>
