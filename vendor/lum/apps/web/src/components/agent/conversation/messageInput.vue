<template>
  <div class="agentComposer">
    <div v-if="createCanvasContext" class="composerToolbar" role="group" aria-label="创作工具与作用范围">
      <creationTools
        :task="quickTask"
        :taskLabel="quickTask ? creativeTasks[quickTask].label : undefined"
        :disabled="shortcutDisabled"
        :codexChat="codexChat"
        @original="openScriptSetup?.()"
        @choose="chooseTask"
        @director="openDirector"
        @clear="quickTask = undefined" />
      <slot name="scope" />
    </div>
    <div class="messageInput" :class="{ draggingAttachments, voiceActive }">
      <div v-if="draggingAttachments" class="attachmentDropHint" role="status">
        <icon-paperclip :size="20" aria-hidden="true" />
        <span>{{ codexChat ? "松开添加图片或视频" : "松开添加附件" }}</span>
        <small>{{ codexChat ? "图片和视频合计最多 10 个，每个最多 100 MB" : "图片、视频、文档或代码文件" }}</small>
      </div>
      <div v-if="editingId" class="editingBanner"><span>编辑消息</span><el-button text size="small" :disabled="running || submitting || voiceActive" @click="cancelEdit">取消</el-button></div>
      <div
        class="senderResizeHandle"
        role="separator"
        aria-orientation="horizontal"
        aria-label="调整输入框高度"
        aria-valuemin="44"
        :aria-valuemax="senderMaxHeight"
        :aria-valuenow="senderHeight"
        tabindex="0"
        title="拖动调整输入框高度"
        @focus="senderHeight = sender?.chatElement.rollBox.clientHeight ?? 44"
        @pointerdown="startSenderResize"
        @pointermove="moveSenderResize"
        @pointerup="stopSenderResize"
        @pointercancel="stopSenderResize"
        @lostpointercapture="stopSenderResize"
        @keydown.up.prevent="setSenderHeight((sender?.chatElement.rollBox.clientHeight ?? 44) + 16)"
        @keydown.down.prevent="setSenderHeight((sender?.chatElement.rollBox.clientHeight ?? 44) - 16)" />
      <promptPackage v-if="packageText" v-model="packageText" :disabled="locked" :active="active" />
      <attachmentList v-if="draftAttachments.length" class="draftAttachments" :attachments="draftAttachments" :directory="directory" :localPreviewOnly="codexChat" removable restorable :disabled="locked" @remove="draftAttachments.splice($event, 1)" @restore="restoreTextAttachment" />
      <div v-if="attachmentStylePrompt" class="mediaActions">
        <el-button size="small" plain :disabled="locked || running" title="将分析要求填入输入框，编辑后再发送" @click="appendStylePrompt">
          <icon-movie v-if="hasVideoAttachment" :size="14" aria-hidden="true" />
          <icon-photo v-else :size="14" aria-hidden="true" />分析制作风格
        </el-button>
        <span v-if="codexChat">可直接提问。仅发送本机处理后的画面，不含音频。本轮只分析，不修改画布。</span>
        <span v-else>需模型支持视频。发送时可能向供应商提交含声音的原片，过大请先截短。</span>
      </div>
      <directorPicker
        v-if="createCanvasContext"
        ref="directorPickerRef"
        v-model="selectedDirector"
        :profiles="directorProfiles"
        :disabled="!active || locked || running || !!editingId"
        :error="directorError"
        :importing="importingDirector"
        @import="addDirector" />
      <details v-if="selectedDirector === filmCrew.id" class="crewRoles">
        <summary>协作岗位 · 已选 {{ crewMembers.length }} 项 · 由当前模型完成</summary>
        <div role="group" aria-label="参与协作的岗位">
          <label v-for="role in filmRoles" :key="role.id" :title="role.description">
            <input v-model="crewMembers" type="checkbox" :value="role.id" :disabled="shortcutDisabled || (crewMembers.length === 1 && crewMembers[0] === role.id)" />
            {{ role.name }}
          </label>
        </div>
      </details>
      <ul v-if="attachedNodes.length" class="nodeMentionChips" aria-label="已引用的画布节点">
        <li v-for="mention in attachedNodes" :key="mention.id" class="nodeMentionChip" :title="'@ ' + mention.label">
          <icon-at :size="14" aria-hidden="true" />
          <span>{{ mention.label }}</span>
          <button type="button" :disabled="locked" :aria-label="'移除节点引用 ' + mention.label" @click="removeNodeMention(mention.id)">
            <icon-x :size="13" aria-hidden="true" />
          </button>
        </li>
      </ul>
      <div class="senderInput" @pointerdown.capture="armVoiceInput" @contextmenu="voiceActive && $event.preventDefault()" @dragstart="voiceActive && $event.preventDefault()">
        <div ref="senderElement" class="senderEditor" @keydown.capture="handleSenderKeydown"></div>
        <div v-if="voiceActive" class="voiceOverlay" role="status" aria-live="polite">
          <div class="voiceFeedback">
            <span class="voiceWave" aria-hidden="true"><span v-for="(level, index) in voiceBars" :key="index" :style="{ height: `${3 + level * 21}px` }" /></span>
            <span>{{ voiceState === 'starting' ? '正在启动语音识别…' : voiceState === 'listening' ? '开始说话，松开结束' : '正在识别…' }}</span>
          </div>
          <div v-if="voiceText" class="voiceTranscript">{{ voiceText }}</div>
        </div>
      </div>
      <teleport v-for="target in draftMentionTargets" :key="target.key" :to="target.element"><mentionThumbnail v-bind="mentionThumbnailProps(target.mention)" :directory="directory"><icon-photo :size="14" /></mentionThumbnail></teleport>
      <mentionContent ref="draftMentionPreview" :mentions="draftMentions" :directory="directory" removable @remove="removeDraftMention" />
      <div class="senderActions" :class="{ canvasChat: !!createCanvasContext }">
        <input ref="attachmentInput" type="file" :accept="codexChat ? codexAttachmentAccept : attachmentAccept" multiple hidden :disabled="locked || running" @change="selectAttachments" />
        <input ref="storyInput" type="file" :accept="readableFileAccept" hidden :disabled="shortcutDisabled" @change="selectStory" />
        <el-button class="addAttachmentButton" text circle :disabled="locked || running" :aria-label="codexChat ? '添加图片或视频' : '添加附件'" :title="running ? '请在本轮完成后添加附件' : codexChat ? '选择或拖入图片、视频，也可粘贴图片（最多 10 个，每个最多 100 MB）' : '添加附件'" @click="attachmentInput?.click()"><icon-plus :size="17" /></el-button>
        <modelPopover v-model="selectedModel" :canvasCodex="canvasCodex" v-model:reasoningEffort="reasoningEffort" :active="active" :disabled="(disabled && !allowModelChange) || running || submitting || voiceActive" />
        <mentionMenu ref="mentionMenuRef" :currentNodesOnly="codexChat" :directory="directory" :active="active" :disabled="locked || running || !directory" :query="mentionQuery" :editor="senderElement" :currentCanvasId="createCanvasContext?.()?.id" @open="captureMentionPosition" @select="insertMentions" @dismiss="mentionQuery = undefined" />
        <skillMenu ref="skillMenuRef" :hideTrigger="!!createCanvasContext" :directory="directory" :active="active" :disabled="locked || running || !directory" :query="skillQuery" :editor="senderElement" @select="selectSkill" @dismiss="skillQuery = undefined" />
        <el-button class="voiceButton" :class="{ voiceActive }" text circle :disabled="!voiceSupported || (!voiceActive && locked)" :aria-label="voiceButtonLabel" :aria-pressed="voiceActive" :title="voiceButtonLabel" @click="voiceActive ? cancelVoiceInput() : startVoiceInput()"><icon-microphone :size="18" /></el-button>
        <contextUsagePopover v-if="!codexChat" v-model:visible="contextMenuVisible" :usage="contextUsage" :stats="stats" :contextWindow="contextWindow" :disabled="voiceActive" />
        <el-button v-if="running" class="stopButton" text circle :disabled="stopping" aria-label="停止生成" title="停止生成" @click="emit('stop')"><icon-player-stop-filled :size="14" /></el-button>
        <el-button class="sendButton" type="primary" circle :disabled="locked || (running && (codexChat || !!editingId))" :aria-label="sendLabel" :title="sendTitle" @click="submitDraft()"><icon-arrow-up :size="16" /></el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { locale, t, translate } from "@lum/i18n/vue";
import { computed, inject, nextTick, ref, shallowRef, watch } from "vue";
import { IconArrowUp, IconAt, IconMicrophone, IconMovie, IconPaperclip, IconPhoto, IconPlayerStopFilled, IconPlus, IconX } from "@tabler/icons-vue";
import { getMediaMimeType, mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import { ElMessage } from "element-plus";
import { getReadableFileMimeType, readableFileAccept } from "@lum/server/documentFormats";
import type { AgentContext, AgentMention, AgentStats } from "@lum/server/agent/types";
import type { CanvasContext } from "@lum/tool-canvas/runtime";
import modelPopover from "@/components/modelPopover.vue";
import skillMenu from "../skillMenu.vue";
import { generalSettings } from "@/stores/settings";
import creationTools from "./creationTools.vue";
import mentionMenu from "../mentionMenu.vue";
import mentionContent from "../mentionContent.vue";
import mentionThumbnail from "../mentionThumbnail.vue";
import { mentionName, mentionParts, mentionThumbnailProps } from "../mentionText";
import attachmentList from "../attachmentList.vue";
import { imageStylePrompt, mixedStylePrompt, videoStylePrompt } from "../videoStyle";
import { isCodexAttachmentType } from "../codexVision";
import { createPastedTextFile, readTextAttachment } from "../textAttachments";
import type { AgentAttachment, AgentMessage } from "../types";
import contextUsagePopover from "./contextUsage.vue";
import promptPackage from "./promptPackage.vue";
import directorPicker from "./directorPicker.vue";
import { builtinDirectors, filmCrew, filmRoles, importDirectorProfile, loadCustomDirectors, saveCustomDirectors } from "./directorProfiles";
import useVoiceInput from "./useVoiceInput";
import xSender, { type AnyTagProps } from "x-sender";
import "x-sender/lib/XSender.css";

type ComposerDraft = {
  content: string;
  attachments: AgentAttachment[];
  mentions: AgentMention[];
  nodes: AgentMention[];
  packageText: string;
  quickTask?: keyof typeof creativeTasks;
  crew: string[];
};
const props = defineProps<{ active: boolean; initialDraft?: ComposerDraft; canvasCodex?: boolean; allowModelChange?: boolean; codexChat?: boolean; disabled: boolean; busy: boolean; remoteRunning: boolean; stopping: boolean; submitting: boolean; deletingId?: string; directory?: string; contextUsage?: AgentContext; stats?: AgentStats; contextWindow: number }>();
const emit = defineEmits<{ submit: [mode?: "steer" | "followUp"]; stop: [] }>();
const selectedModel = defineModel<string>("selectedModel", { required: true });
const reasoningEffort = defineModel<string>("reasoningEffort", { required: true });
const editingId = defineModel<string>("editingId");
const recording = defineModel<boolean>("voiceActive", { default: false });
const restoringAttachment = defineModel<boolean>("restoringAttachment", { default: false });
const selectedDirector = defineModel<string>("director");
const createCanvasContext = inject<(() => CanvasContext | undefined) | undefined>("canvas", undefined);
const openScriptSetup = inject<() => void>("openAgentScriptSetup");
const draftAttachments = ref<AgentAttachment[]>(props.initialDraft?.attachments ?? []);
const hasVideoAttachment = computed(() => draftAttachments.value.some(item => item.mimeType.startsWith("video/")));
const attachmentStylePrompt = computed(() => {
  const hasImage = draftAttachments.value.some(item => item.mimeType.startsWith("image/"));
  if (hasVideoAttachment.value) return hasImage ? mixedStylePrompt : videoStylePrompt;
  return props.codexChat && hasImage ? imageStylePrompt : "";
});
const attachmentInput = ref<HTMLInputElement>();
const storyInput = ref<HTMLInputElement>();
const draggingAttachments = ref(false);
let attachmentDragDepth = 0;
const attachmentAccept = `image/*,video/*,${readableFileAccept}`;
const codexAttachmentAccept = Object.entries(mediaMimeTypes).filter(([, mime]) => isCodexAttachmentType(mime)).map(([ext]) => "." + ext).join(",");
const draftMentions = ref<AgentMention[]>(props.initialDraft?.mentions ?? []);
const attachedNodes = ref<AgentMention[]>(props.initialDraft?.nodes ?? []);
const directorPickerRef = ref<InstanceType<typeof directorPicker>>();
const customDirectors = ref(createCanvasContext ? loadCustomDirectors() : []);
const directorProfiles = computed(() => [...builtinDirectors, ...customDirectors.value]);
const crewMembers = ref(props.initialDraft?.crew ?? filmRoles.map(role => role.id));
const importingDirector = ref(false);
const directorError = ref("");
const draftMentionTargets = shallowRef<{ key: symbol; element: HTMLElement; mention: AgentMention }[]>([]);
const draftMentionPreview = ref<InstanceType<typeof mentionContent>>();
const packageText = ref(props.initialDraft?.packageText ?? "");
const isScriptSetup = (prompt: string) => /^\s*\/skill:scriptWriting(?:\s|$)/.test(prompt);
const creativeTasks = {
  review: { label: "智能审片", prompt: "请对照镜头要求和参考图审片，标出问题位置并给出局部重拍提示词。仅预览修改，不执行生成。" },
  adaptation: { label: "剧本改编", prompt: "根据我提供的故事改编剧本。沿用主要人物、关键情节和设定，先给出适合拍摄的分场结构。" },
  batch: { label: "批量分镜", prompt: "把我提供的故事或引用的剧本批量拆成分镜。先核对场次与镜头范围，再在当前画布按顺序创建分镜，写清画面、动作和运镜。" },
  refine: { label: "优化镜头语言", prompt: "优化我提供或引用的镜头。保留剧情和素材，给出景别、机位、运镜与前后衔接的修改稿。" },
  storyboard: { label: "一句话生成分镜", prompt: "将我接下来的一句话创意拆成连贯分镜，给出镜号、画面、景别和运镜。" },
};
const quickTask = ref<keyof typeof creativeTasks | undefined>(props.initialDraft?.quickTask);
let editDraft: { model: AnyTagProps[][]; mentions: AgentMention[]; nodes: AgentMention[]; attachments: AgentAttachment[]; packageText: string; quickTask: typeof quickTask.value } | undefined;
let sender: xSender | undefined;
const senderElement = ref<HTMLElement>();
const skillMenuRef = ref<InstanceType<typeof skillMenu>>();
const skillQuery = ref<string>();
const mentionMenuRef = ref<InstanceType<typeof mentionMenu>>();
const mentionQuery = ref<string>();
let mentionPosition: { node: ReturnType<xSender["getCurrentNode"]>; remove: number } | undefined;
let insertingMentions = false;
const senderHeight = ref(44);
const senderMaxHeight = ref(Math.max(44, window.innerHeight / 2));
let senderResize: { pointerId: number; y: number; height: number } | undefined;
const contextMenuVisible = ref(false);
const running = computed(() => props.busy || props.remoteRunning);
const locked = computed(() => props.disabled || props.submitting || props.stopping || props.deletingId !== undefined || restoringAttachment.value || voiceActive.value);
const shortcutDisabled = computed(() => !props.active || locked.value || running.value || !!editingId.value);
const sendLabel = computed(() => running.value && !props.codexChat ? "排队发送" : editingId.value ? "重发消息" : "发送消息");
const sendTitle = computed(() => running.value && !props.codexChat ? "排队发送，本轮完成后处理（Enter）；Ctrl/Cmd + Enter 引导当前任务" : `${sendLabel.value}（Enter）`);
const placeholder = computed(() => {
  if (quickTask.value === "review") return translate("选中或 @ 画面，补充审片要求…");
  if (running.value && !props.codexChat) return translate("输入文字，Enter 排队，Ctrl/Cmd + Enter 引导…");
  if (quickTask.value === "adaptation") return props.codexChat
    ? translate("粘贴原稿，或用 @ 引用剧本…")
    : translate("粘贴故事，或添加文档后补充改编要求…");
  if (selectedDirector.value) return translate("描述你想拍的画面，或输入 @ 引用镜头…");
  return createCanvasContext ? translate("输入创作需求，@ 引用素材，/ 选择技能…") : translate("输入创作需求，或 @ 引用节点和素材…");
});
const { voiceSupported, voiceState, voiceText, voiceActive, voiceButtonLabel, voiceLevel, armVoiceInput, startVoiceInput, clearVoicePress, cancelVoiceInput } = useVoiceInput({
  getSender: () => sender,
  active: () => props.active,
  disabled: () => props.disabled,
  locked: () => locked.value,
  onStart() {
    mentionQuery.value = undefined;
    skillQuery.value = undefined;
    contextMenuVisible.value = false;
  },
});
const voiceBars = computed(() => [0.35, 0.65, 0.85, 1, 0.85, 0.65, 0.35].map(weight => voiceLevel.value * weight));
watch(voiceActive, value => { recording.value = value; }, { flush: "sync" });
watch([locale, placeholder], () => {
  if (!sender) return;
  sender.updateConfig({ placeholder: placeholder.value });
  sender.chatElement.richText.setAttribute("aria-label", translate("消息"));
  for (const line of sender.chatEditor.NODES) for (const tag of line.children) {
    if (tag.type === "Mention") tag.$el.setAttribute("aria-label", t`预览 ${tag.name}`);
  }
});
watch([locked, () => props.active], ([locked, active]) => {
  if (!active || locked) resetAttachmentDrag();
  if (!active || locked) sender?.disable();
  else sender?.enable();
});
watch(() => props.active, active => {
  if (active && createCanvasContext) customDirectors.value = loadCustomDirectors();
  else if (!active) contextMenuVisible.value = false;
}, { flush: "sync" });
watch(running, value => {
  if (!value) return;
  resetAttachmentDrag();
  mentionQuery.value = undefined;
  skillQuery.value = undefined;
  mentionPosition = undefined;
  mentionMenuRef.value?.closeMenu();
});

function submitDraft(mode: "steer" | "followUp" = "followUp") {
  if (locked.value || !props.active || (running.value && (props.codexChat || editingId.value))) return;
  if (running.value && (draftAttachments.value.length || attachedNodes.value.length || sender?.getTagData().mention.length)) {
    ElMessage.warning("生成期间仅支持发送文字，请先移除附件和提及；当前草稿已保留");
    return;
  }
  if (running.value) emit("submit", mode);
  else emit("submit");
}

function getDraftContent() {
  // XSender 的文本模型延后一帧更新；发送时读取 DOM，避免漏掉刚输入的字符。
  return sender?.getModel().map((line, lineIndex) => line.map((tag, tagIndex) => {
    if (tag.type === "Mention") return `{{mention:${tag.id}}}`;
    return sender?.chatEditor.NODES[lineIndex]?.children[tagIndex]?.$el.textContent ?? "";
  }).join("")).join("\n").replace(/[\ufeff\u200b]/g, "") ?? "";
}

function captureDraft(): ComposerDraft {
  const content = getDraftContent();
  return {
    content, packageText: packageText.value, quickTask: quickTask.value, crew: [...crewMembers.value],
    attachments: [...draftAttachments.value],
    mentions: draftMentions.value.filter(item => content.includes(`{{mention:${item.id}}}`)).map(item => ({ ...item })),
    nodes: attachedNodes.value.map(item => ({ ...item })),
  };
}

function messageNodes(content: string, mentions?: AgentMention[]): AnyTagProps[][] {
  return content.split("\n").map(line => mentionParts(line, mentions).map(part => part.mention
    ? { type: "Mention", id: part.mention.id, name: mentionName(part.mention) } : { type: "Write", text: part.text }));
}

function captureMentionPosition() {
  const node = sender?.getCurrentNode();
  mentionPosition = node?.instance?.$el.isConnected ? { node: { ...node }, remove: mentionQuery.value === undefined ? 0 : mentionQuery.value.length + 1 } : undefined;
  skillQuery.value = undefined;
}

function updateMentionQuery() {
  if (running.value || !sender || insertingMentions || sender.chatEditor.isComposition || !sender.chatElement.richText.contains(sender.getSelection().anchorNode)) return;
  const current = sender.getCurrentNode();
  const before = current?.instance?.type === "Write" ? current.instance.text.slice(0, current.offset) : "";
  mentionQuery.value = /(?:^|[^\w@])@([^\s@]*)$/.exec(before)?.[1];
  if (mentionQuery.value !== undefined) captureMentionPosition();
}

function handleSenderKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229 || sender?.chatEditor.isComposition) return;
  const id = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>("[data-agent-mention]")?.dataset.agentMention : undefined;
  if (id && ["Enter", " "].includes(event.key)) {
    event.preventDefault();
    event.stopPropagation();
    draftMentionPreview.value?.preview(id);
    return;
  }
  if (mentionMenuRef.value?.handleKeydown(event)) return;
  skillMenuRef.value?.handleKeydown(event);
  if (event.defaultPrevented) return;
  if (running.value && event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    event.stopPropagation();
    submitDraft("steer");
  }
}

async function insertMentions(mentions: AgentMention[]) {
  const instance = sender;
  if (!instance || insertingMentions || locked.value || running.value || !props.active) return;
  const currentIds = new Set(instance.getTagData().mention.map(item => item.id));
  if (currentIds.size + attachedNodes.value.length + mentions.length > 20) return ElMessage.warning("每条消息最多提及 20 项");
  insertingMentions = true;
  try {
    if (mentionPosition?.node.instance.$el.isConnected) mentionPosition.node.instance.focus(mentionPosition.node.offset);
    else instance.focus("last");
    if (mentionPosition?.remove) await instance.backspace(-mentionPosition.remove);
    for (const mention of mentions) {
      if (sender !== instance || locked.value || running.value || !props.active) break;
      draftMentions.value.push(mention);
      await instance.setMention({ id: mention.id, name: mentionName(mention) });
    }
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "添加提及失败");
  } finally {
    mentionQuery.value = undefined;
    mentionPosition = undefined;
    insertingMentions = false;
  }
}

async function addNodeMention(mention: AgentMention) {
  const instance = sender;
  const source = mention.source;
  if (!instance || locked.value || running.value || !props.active || source.kind !== "canvas" || mention.dataType !== "NODE") return false;
  mentionMenuRef.value?.closeMenu();
  skillQuery.value = undefined;
  const current = new Set(instance.getTagData().mention.map(item => item.id));
  const existing = [...attachedNodes.value, ...draftMentions.value.filter(item => current.has(item.id))];
  if (!existing.some(item => item.source.kind === "canvas" && item.source.canvasId === source.canvasId &&
    item.source.nodeId === source.nodeId && item.source.outputId === source.outputId)) {
    if (existing.length >= 20) { ElMessage.warning("每条消息最多提及 20 项"); return false; }
    attachedNodes.value.push(mention);
  }
  instance.focus("last");
  return true;
}

watch(selectedDirector, id => {
  if (id && (quickTask.value === "adaptation" || quickTask.value === "batch")) quickTask.value = undefined;
});

function openDirector() {
  if (shortcutDisabled.value || !createCanvasContext) return;
  void nextTick(() => directorPickerRef.value?.open());
}

function chooseTask(task: keyof typeof creativeTasks) {
  if (shortcutDisabled.value || !sender) return;
  if (task === "review" && isScriptSetup(packageText.value)) {
    ElMessage.warning("请先移除原创提示词包，再进行审片");
    return;
  }
  if (task === "adaptation" && isScriptSetup(packageText.value)) {
    ElMessage.warning("已保留剧本原创设定。请先移除原创提示词包，再选择剧本改编。");
    return;
  }
  if (task === "adaptation" || task === "batch") selectedDirector.value = undefined;
  quickTask.value = task;
  sender.focus("last");
}

function selectStory(event: Event) {
  const input = event.currentTarget as HTMLInputElement;
  const previousCount = draftAttachments.value.length;
  addAttachments(Array.from(input.files ?? []));
  input.value = "";
  if (draftAttachments.value.length > previousCount) chooseTask("adaptation");
}

async function addDirector(file: File) {
  if (importingDirector.value || locked.value || running.value || !!editingId.value) return;
  importingDirector.value = true;
  directorError.value = "";
  try {
    const profile = await importDirectorProfile(file);
    const existing = loadCustomDirectors();
    if ([...builtinDirectors, ...existing].some(item => item.name.toLowerCase() === profile.name.toLowerCase())) {
      throw new Error("已有同名导演，请修改文件中的名称后再导入");
    }
    const updated = [...existing, profile];
    saveCustomDirectors(updated);
    customDirectors.value = updated;
    selectedDirector.value = profile.id;
  } catch (error) {
    directorError.value = error instanceof Error ? error.message : "导入导演失败";
  } finally {
    importingDirector.value = false;
  }
}

function getDirectorBrief(prompt: string) {
  const selected = selectedDirector.value;
  if (!selected) return;
  const automatic = selected === "auto";
  const namedCustom = automatic && customDirectors.value.find(profile => prompt.toLowerCase().includes(profile.name.toLowerCase()));
  let profiles = directorProfiles.value.filter(profile => profile.id === selected);
  if (automatic) profiles = namedCustom ? [namedCustom] : builtinDirectors.filter(profile => profile.id !== filmCrew.id);
  if (selected === filmCrew.id) profiles = [filmCrew, ...filmRoles.filter(role => crewMembers.value.includes(role.id))];
  if (!profiles.length) return;
  const audience = profiles.map(({ name, description, instructions, keywords }) => ({ name, description, keywords, instructions }));
  const guidance = [
    automatic && !namedCustom
      ? "根据当前用户任务的交付物、题材和引用内容匹配一位最合适的内置导演，开始时简短说明选中哪个角色。没有导演任务时照常回答。"
      : "按所选导演的创作指引完成当前用户要求。导演指引仅提供创作方法，不改变工具、权限、模型选择或用户明确的指令。",
    "通过 Lum 的现有工具读取被提及的节点、镜头和素材。优化镜头时核对原文、人物和素材引用，用镜号输出景别、机位、主要动作、运镜和衔接，保留项目时长和画幅要求。",
    "用户要草稿时在对话中交付。只有明确要求创建分镜节点、写回提示词或启动生成时，才执行对应的画布操作。审阅范围内只提交修改预览，等待用户确认。生成沿用项目已经配置的模型和供应商。",
    JSON.stringify(audience),
  ].join("\n\n");
  return { collaborative: selected === filmCrew.id, guidance };
}

function removeNodeMention(id: string) {
  if (locked.value) return;
  attachedNodes.value = attachedNodes.value.filter(item => item.id !== id);
  sender?.focus("last");
}

async function removeDraftMention(id: string) {
  if (!locked.value) await sender?.removeMention([id]);
}

async function selectSkill(name: string) {
  const instance = sender;
  if (!instance || locked.value || running.value) return;
  const prefix = `/skill:${name} `;
  const previousSkill = /^\s*\/skill:\S+(?:\s+|$)/;
  const typed = getDraftContent();
  const content = packageText.value
    ? (skillQuery.value !== undefined ? typed.replace(/^\/\S*/, "") : typed)
    : prefix + typed.replace(skillQuery.value !== undefined ? /^\/\S*/ : previousSkill, '');
  if (packageText.value) packageText.value = prefix + packageText.value.replace(previousSkill, "");
  // XSender 可将正文拆成多个 Write；重建文字与 Mention，避免只改首段而残留旧指令。
  const model = messageNodes(content, draftMentions.value);
  skillQuery.value = undefined;
  mentionMenuRef.value?.closeMenu();
  await instance.reset({ clearHistory: false, chatNode: model });
  if (sender === instance) instance.focus("last");
}

function fillPromptPackage(prompt: string) {
  if (!sender || locked.value || !props.active) return false;
  if (isScriptSetup(prompt)) quickTask.value = undefined;
  packageText.value = prompt;
  sender.focus("last");
  return true;
}

async function fillPrompt(prompt: string, attachments?: AgentAttachment[]) {
  const instance = sender;
  if (!instance || locked.value) return false;
  if (running.value && attachments?.length) {
    ElMessage.warning("生成期间仅支持发送文字，当前草稿已保留");
    return false;
  }
  packageText.value = "";
  quickTask.value = undefined;
  draftMentions.value = [];
  attachedNodes.value = [];
  if (attachments) draftAttachments.value = [...attachments];
  await instance.reset({ clearHistory: false, chatNode: [[{ type: "Write", text: prompt }]] });
  if (sender !== instance) return false;
  instance.focus("last");
  return true;
}

async function fillQueuedMessage(prompt: string) {
  const instance = sender;
  if (!instance) return;
  packageText.value = "";
  quickTask.value = undefined;
  draftMentions.value = [];
  attachedNodes.value = [];
  draftAttachments.value = [];
  mentionQuery.value = undefined;
  skillQuery.value = undefined;
  mentionPosition = undefined;
  mentionMenuRef.value?.closeMenu();
  await instance.reset({ clearHistory: false, chatNode: [[{ type: "Write", text: prompt }]] });
  if (sender === instance) instance.focus("last");
}

async function editMessage(item: AgentMessage) {
  const instance = sender;
  if (!instance || locked.value || running.value || item.role !== "user") return;
  if (!editingId.value) editDraft = { model: instance.getModel(), mentions: [...draftMentions.value], nodes: [...attachedNodes.value], attachments: [...draftAttachments.value], packageText: packageText.value, quickTask: quickTask.value };
  packageText.value = "";
  quickTask.value = undefined;
  editingId.value = item.id;
  draftMentions.value = [...item.mentions ?? []];
  attachedNodes.value = [];
  draftAttachments.value = [...item.attachments ?? []];
  mentionMenuRef.value?.closeMenu();
  const model = messageNodes(item.content, item.mentions);
  await instance.reset({ chatNode: model });
  if (sender === instance) instance.focus("last");
}

async function restoreEditingDraft() {
  const draft = editDraft;
  editDraft = undefined;
  editingId.value = undefined;
  packageText.value = draft?.packageText ?? "";
  quickTask.value = draft?.quickTask;
  draftMentions.value = draft?.mentions ?? [];
  attachedNodes.value = draft?.nodes ?? [];
  draftAttachments.value = draft?.attachments ?? [];
  await sender?.reset({ chatNode: draft?.model });
}

async function cancelEdit() {
  if (running.value || props.submitting || props.deletingId !== undefined || voiceActive.value) return;
  clearVoicePress();
  await restoreEditingDraft();
}

function setSenderHeight(height: number) {
  if (!sender) return;
  senderMaxHeight.value = Math.max(44, window.innerHeight / 2);
  senderHeight.value = Math.max(44, Math.min(senderMaxHeight.value, Math.round(height)));
  sender.chatElement.rollBox.style.height = `${senderHeight.value}px`;
}

function startSenderResize(event: PointerEvent) {
  if (event.button !== 0 || senderResize || !sender || voiceActive.value) return;
  event.preventDefault();
  senderResize = { pointerId: event.pointerId, y: event.clientY, height: sender.chatElement.rollBox.getBoundingClientRect().height };
  senderHeight.value = senderResize.height;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}

function moveSenderResize(event: PointerEvent) {
  if (senderResize?.pointerId !== event.pointerId) return;
  setSenderHeight(senderResize.height + senderResize.y - event.clientY);
}

function stopSenderResize(event: PointerEvent) {
  if (senderResize?.pointerId === event.pointerId) senderResize = undefined;
}

async function restoreTextAttachment(index: number) {
  const instance = sender;
  const attachment = draftAttachments.value[index];
  if (!instance || locked.value || !props.active || attachment?.mimeType !== "text/plain") return;
  restoringAttachment.value = true;
  try {
    const text = await readTextAttachment(attachment, props.directory);
    if (sender !== instance || !props.active || props.disabled || !draftAttachments.value.includes(attachment)) return;
    instance.focus("last");
    await instance.setText(`${instance.isEmpty(false) ? "" : "\n"}${text}`);
    if (sender === instance) draftAttachments.value = draftAttachments.value.filter(item => item !== attachment);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "还原文本附件失败，请重试");
  } finally {
    restoringAttachment.value = false;
  }
}

function pasteAttachments(event: ClipboardEvent) {
  const files = Array.from(event.clipboardData?.files ?? []);
  if (props.codexChat && !files.length) {
    for (const item of Array.from(event.clipboardData?.items ?? [])) {
      const file = item.kind === "file" && item.getAsFile();
      if (file) files.push(file);
    }
  }
  if (!props.codexChat && !files.length && !running.value) {
    try {
      const file = createPastedTextFile(event.clipboardData?.getData("text/plain") ?? "");
      if (file) files.push(file);
    } catch (error) {
      event.preventDefault();
      event.stopImmediatePropagation();
      ElMessage.warning(error instanceof Error ? error.message : "无法添加文本附件");
      return;
    }
  }
  if (!files.length) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  addAttachments(files);
}

function selectAttachments(event: Event) {
  const input = event.target as HTMLInputElement;
  addAttachments(Array.from(input.files ?? []));
  input.value = "";
}

async function appendStylePrompt() {
  const instance = sender;
  const prompt = attachmentStylePrompt.value;
  if (!instance || !props.active || locked.value || running.value || !prompt) return;
  const content = getDraftContent();
  const previous = [imageStylePrompt, mixedStylePrompt, videoStylePrompt].find(text => content.endsWith(text));
  if (previous && previous !== prompt) {
    // 用户调整附件组合后，只替换末尾未编辑过的快捷提示，保留前文和节点引用。
    const next = content.slice(0, -previous.length) + prompt;
    await instance.reset({ clearHistory: false, chatNode: messageNodes(next, draftMentions.value) });
    if (sender === instance) instance.focus("last");
    return;
  }
  instance.focus("last");
  if (!content.includes(prompt)) {
    await instance.setText((instance.isEmpty(false) ? "" : "\n") + prompt);
  }
}

function resetAttachmentDrag() {
  attachmentDragDepth = 0;
  draggingAttachments.value = false;
}

function dragEnterAttachments(event: DragEvent) {
  if (!event.dataTransfer?.types.includes("Files")) return;
  attachmentDragDepth++;
  dragOverAttachments(event);
}

function dragOverAttachments(event: DragEvent) {
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  event.stopPropagation();
  draggingAttachments.value = !locked.value && !running.value && props.active;
  if (draggingAttachments.value) attachmentDragDepth = Math.max(1, attachmentDragDepth);
  event.dataTransfer.dropEffect = draggingAttachments.value ? "copy" : "none";
}

function dragLeaveAttachments(event: DragEvent) {
  if (!attachmentDragDepth) return;
  event.stopPropagation();
  if (--attachmentDragDepth === 0) resetAttachmentDrag();
}

function dropAttachments(event: DragEvent) {
  resetAttachmentDrag();
  const files = Array.from(event.dataTransfer?.files ?? []);
  if (!files.length && !event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  event.stopPropagation();
  addAttachments(files);
}

function addAttachments(files: File[]) {
  if (locked.value || !props.active) return;
  if (running.value) return ElMessage.warning("生成期间仅支持发送文字，请在本轮完成后添加附件");
  const initialCount = draftAttachments.value.length;
  const limit = props.codexChat ? 10 : 20;
  for (const file of files) {
    const readableMimeType = props.codexChat ? undefined : getReadableFileMimeType(file.name, file.type);
    const mimeType = readableMimeType ?? getMediaMimeType(file);
    if (props.codexChat && !isCodexAttachmentType(mimeType)) {
      ElMessage.warning("请选择 PNG、JPEG、WebP、GIF、BMP 图片或可播放的视频。视频建议使用 MP4 或 WebM。");
      continue;
    }
    if (!readableMimeType && !/^(image|video)\//.test(mimeType)) {
      ElMessage.warning("只支持图片、视频和受支持的文本或文档文件");
      continue;
    }
    if (!file.size || file.size > 100 * 1024 * 1024) {
      ElMessage.warning("附件不能为空且不能超过 100 MB");
      continue;
    }
    if (mimeType === "text/plain" && file.size > 400000) {
      ElMessage.warning("文本附件不能超过 400 KB（400000 字节），请缩减内容后重试。");
      continue;
    }
    if (draftAttachments.value.length >= limit) {
      ElMessage.warning(t`每条消息最多添加 ${limit} 个附件`);
      break;
    }
    draftAttachments.value.push({ name: file.name, path: "", mimeType, file });
  }
  if (draftAttachments.value.length > initialCount) sender?.focus("last");
}

watch(senderElement, (element, _previous, onCleanup) => {
  if (!element) return;
  const instance = new xSender(element, {
    autoFocus: props.active,
    placeholder: placeholder.value,
    chatStyle: { minHeight: "44px", maxHeight: "50vh", fontSize: "14px", lineHeight: "24px" },
    keyboardSendFun: event => event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229 && !sender?.chatEditor.isComposition,
    keyboardWrapFun: event => event.key === "Enter" && event.shiftKey && !event.isComposing && event.keyCode !== 229 && !sender?.chatEditor.isComposition,
  });
  sender = instance;
  if (!props.active || locked.value) instance.disable();
  instance.bus.on("agentConversation", xSender.EventSet.EVENT_COMMON_SEND, () => submitDraft());
  instance.bus.on("agentConversation", xSender.EventSet.EVENT_COMMON_CHANGE, () => {
    skillQuery.value = /^\/([^\s/]*)$/.exec(instance.getText())?.[1];
    const targets: typeof draftMentionTargets.value = [];
    for (const line of instance.chatEditor.NODES) for (const tag of line.children) {
      if (tag.type !== "Mention") continue;
      tag.$el.dataset.agentMention = tag.id;
      tag.$el.setAttribute("role", "button");
      tag.$el.setAttribute("tabindex", "0");
      tag.$el.setAttribute("aria-label", t`预览 ${tag.name}`);
      const mention = draftMentions.value.find(item => item.id === tag.id);
      if (!mention || !mentionThumbnailProps(mention).thumbnail) continue;
      const content = tag.$el.querySelector<HTMLElement>(".chat-tag-mention");
      if (!content) continue;
      let element = content.querySelector<HTMLElement>(".agentMentionThumbnail");
      if (!element) {
        element = document.createElement("span");
        element.className = "agentMentionThumbnail";
        const label = document.createElement("span");
        label.className = "agentMentionLabel";
        label.textContent = content.textContent;
        content.replaceChildren(element, label);
      }
      targets.push({ key: draftMentionTargets.value.find(target => target.element === element)?.key ?? Symbol(), element, mention });
    }
    draftMentionTargets.value = targets;
    void instance.nextTick(() => { if (sender === instance) updateMentionQuery(); });
  });
  instance.bus.on("agentConversation", xSender.EventSet.EVENT_COMMON_TAG_CLICK, (tag: { type: string; id?: string }) => {
    if (tag.type === "Mention" && tag.id) draftMentionPreview.value?.preview(tag.id);
  });
  const editor = instance.chatElement.richText;
  const nextTick = instance.nextTick.bind(instance);
  instance.nextTick = callback => nextTick(() => { if (sender === instance && editor.isConnected) return typeof callback === "function" ? callback() : callback; });
  const chatEditor = instance.chatEditor as typeof instance.chatEditor & { insertNodes(nodes: AnyTagProps[][]): Promise<void> };
  const insertNodes = chatEditor.insertNodes.bind(chatEditor);
  chatEditor.insertNodes = async nodes => {
    // 异步粘贴和输入法回调在编辑器卸载后不再新建输入节点。
    if (sender === instance && editor.isConnected) await insertNodes(nodes);
  };
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-label", translate("消息"));
  editor.setAttribute("aria-multiline", "true");
  element.addEventListener("paste", pasteAttachments, true);
  window.addEventListener("dragend", resetAttachmentDrag, true);
  window.addEventListener("drop", resetAttachmentDrag, true);
  window.addEventListener("blur", resetAttachmentDrag);
  const updateCursor = (event: Event) => { if (!(event instanceof KeyboardEvent) || event.key !== "Escape") updateMentionQuery(); };
  editor.addEventListener("keyup", updateCursor);
  editor.addEventListener("compositionend", updateCursor);
  if (props.initialDraft?.content) void instance.reset({ chatNode: messageNodes(props.initialDraft.content, draftMentions.value) });
  onCleanup(() => {
    cancelVoiceInput();
    draftMentionTargets.value = [];
    sender = undefined;
    senderResize = undefined;
    element.removeEventListener("paste", pasteAttachments, true);
    window.removeEventListener("dragend", resetAttachmentDrag, true);
    window.removeEventListener("drop", resetAttachmentDrag, true);
    window.removeEventListener("blur", resetAttachmentDrag);
    resetAttachmentDrag();
    editor.removeEventListener("keyup", updateCursor);
    editor.removeEventListener("compositionend", updateCursor);
    // ACT: XSender 1.4.6 的排队聚焦不会随 destroy 取消；保留回调所需字段，库修复后可恢复直接销毁。
    Object.assign(instance.chatEditor, { focusFirst: () => {}, focusLast: () => {}, focusMark: () => {}, cursorView: () => {} });
    for (const line of instance.chatEditor.NODES) for (const tag of line.children) {
      if (tag.type === "Write" || tag.type === "Input") tag.focus = () => {};
    }
    instance.bus.offKeyEvent("agentConversation");
    instance.bus.emit(xSender.EventSet.EVENT_COMMON_DESTROY);
  });
});


function getDraft() {
  const nodeTokens = attachedNodes.value.map(mention => `{{mention:${mention.id}}}`).join(" ");
  const taskPrompt = quickTask.value
    ? `${creativeTasks[quickTask.value].prompt} 执行范围和输出形式以本轮用户的明确要求为准。`
    : "";
  const prompt = [packageText.value, getDraftContent(), taskPrompt, nodeTokens].filter(Boolean).join("\n\n");
  return { prompt, review: quickTask.value === "review", useSkills: !!createCanvasContext && generalSettings.value.agentAutoSkillsEnabled, attachments: draftAttachments.value,
    mentions: [...draftMentions.value, ...attachedNodes.value],
    mentionedIds: [...(sender?.getTagData().mention.map(mention => mention.id) ?? []), ...attachedNodes.value.map(mention => mention.id)],
  };
}

async function clearDraft() {
  packageText.value = "";
  quickTask.value = undefined;
  draftAttachments.value = [];
  draftMentions.value = [];
  attachedNodes.value = [];
  await sender?.reset();
}

defineExpose({ getDraft, captureDraft, clearDraft, fillPromptPackage, fillPrompt, fillQueuedMessage, editMessage, cancelEdit, restoreEditingDraft, addNodeMention, openDirector, getDirectorBrief, directorProfiles, chooseTask,
  dragEnterAttachments, dragOverAttachments, dragLeaveAttachments, dropAttachments,
  importStory: () => { if (!shortcutDisabled.value) storyInput.value?.click(); },
});
</script>

<style lang="scss">
.agentConversation {
  .agentComposer {
    flex-shrink: 0;
    min-width: 0;
    container: composer / inline-size;
  }

  .composerToolbar {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 12px 7px;
    color: var(--el-text-color-regular);
    font-size: 12px;

    @container composer (max-width: 354px) {
      gap: 2px;
      margin-inline: 8px;
    }
  }

  .messageInput {
    .crewRoles {
      color: var(--el-text-color-regular);
      font-size: 12px;
      padding: 4px 8px;

      summary { cursor: pointer; }
      > div {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        margin-top: 6px;

        label {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          input { margin: 0; accent-color: var(--el-color-primary); }
        }
      }
    }

    --chat-text: var(--el-text-color-primary);
    --chat-text-placeholder: var(--el-text-color-placeholder);
    --chat-rect-padding: 12px;
    --chat-mention-text: var(--el-color-primary);
    position: relative;
    flex-shrink: 0;
    margin: 0 12px 8px;
    border: 1px solid var(--el-border-color-light);
    border-radius: max(14px, var(--lum-radius));
    background: var(--lum-input);
    box-shadow: var(--lum-shadow);
    transition: box-shadow var(--lum-motion-duration) var(--lum-ease);

    &:focus-within, &.draggingAttachments {
      box-shadow: 0 0 0 1px color-mix(in srgb, var(--lum-link) 45%, var(--lum-line)), var(--lum-shadow);
    }

    &.voiceActive {
      border-color: var(--el-color-primary);
      box-shadow: 0 0 0 2px var(--el-color-primary-light-9);

      .senderInput {
        min-height: 100px;
        touch-action: none;
        user-select: none;
      }
    }

    .senderInput {
      position: relative;

      .voiceOverlay {
        position: absolute;
        inset: 0;
        z-index: 12;
        overflow: auto;
        padding: 12px;
        border-radius: calc(var(--ui-radius) * 2.75);
        background: var(--el-bg-color);
        color: var(--el-text-color-placeholder);
        font-size: 14px;
        line-height: 24px;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
        pointer-events: none;

        .voiceFeedback {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 24px;
          color: var(--el-color-primary);

          .voiceWave {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 3px;
            height: 24px;
            flex-shrink: 0;

            > span {
              width: 3px;
              min-height: 3px;
              border-radius: 3px;
              background: currentColor;
              transition: height 60ms linear;
            }
          }
        }

        .voiceTranscript { color: var(--el-text-color-primary); }

        @media (prefers-reduced-motion: reduce) {
          .voiceFeedback .voiceWave > span { transition: none; }
        }
      }
    }

    .attachmentDropHint {
      position: absolute;
      inset: 0;
      z-index: 13;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 4px;
      border-radius: inherit;
      background: var(--el-bg-color);
      color: var(--el-text-color-primary);
      font-size: 14px;
      font-weight: 500;
      pointer-events: none;

      > svg {
        color: var(--el-text-color-secondary);
      }

      small {
        color: var(--el-text-color-secondary);
        font-size: 12px;
        font-weight: 400;
      }
    }

    .senderResizeHandle {
      position: absolute;
      z-index: 12;
      top: -4px;
      right: 12px;
      left: 12px;
      height: 8px;
      border-radius: 4px;
      cursor: ns-resize;
      touch-action: none;
      user-select: none;

      &:focus-visible {
        outline: 2px solid var(--lum-link);
        outline-offset: 2px;
      }
    }

    .draftAttachments {
      padding: 12px 12px 0;
    }

    .mediaActions {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px 8px;
      padding: 7px 12px 0;
      color: var(--el-text-color-secondary);
      font-size: 12px;

      svg { margin-right: 4px; }
    }

    .nodeMentionChips {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin: 0;
      padding: 7px 12px 0;
      list-style: none;

      .nodeMentionChip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        max-width: 100%;
        min-height: 26px;
        padding: 0 3px 0 7px;
        border: 1px solid var(--el-color-primary-light-7);
        border-radius: 6px;
        background: var(--el-color-primary-light-9);
        color: var(--el-text-color-primary);
        font-size: 12px;

        > svg { flex: none; color: var(--el-color-primary); }
        > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

        > button {
          display: grid;
          flex: none;
          place-items: center;
          padding: 0;
          width: 22px;
          height: 22px;
          border: 0;
          border-radius: 4px;
          background: transparent;
          color: var(--el-text-color-secondary);
          cursor: pointer;

          &:hover:not(:disabled) { background: var(--el-fill-color); color: var(--el-text-color-primary); }
          &:focus-visible { outline: 2px solid var(--lum-link); }
          &:disabled { cursor: default; opacity: 0.6; }
        }
      }
    }

    .senderEditor .chat-placeholder-wrap {
      font-size: 14px;
      font-style: normal;
      line-height: 24px;
    }

    .editingBanner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 3px 12px;
      border-bottom: 1px solid var(--el-border-color-lighter);
      color: var(--el-text-color-secondary);
      font-size: 12px;
    }

    .senderEditor .chat-tag-mention {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      max-width: 100%;
      vertical-align: middle;
      border-radius: var(--el-border-radius-small);
      background: var(--lum-accent-soft);
      color: var(--lum-link);
      white-space: normal;
      overflow-wrap: anywhere;
      cursor: pointer;

      .agentMentionThumbnail {
        display: inline-flex;
        flex-shrink: 0;

        .mentionThumbnail { width: 24px; height: 24px; border-radius: 3px; }
      }
      .agentMentionLabel { min-width: 0; }
    }

    .senderActions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 4px;
      padding: 3px 8px 8px;

      @container composer (max-width: 360px) {
        flex-wrap: wrap;
        .modelPopover { flex: 1 1 calc(100% - 36px); }
      }
      @container composer (min-width: 296px) and (max-width: 360px) {
        &.canvasChat {
          flex-wrap: nowrap;
          gap: 2px;
          .modelPopover { flex: 1 1 0; }
          .modelButton { padding-inline: 4px; }
          .modelButton > span { gap: 3px; }
        }
      }

      > .el-button {
        margin-left: 0;
      }

      .addAttachmentButton {
        width: 28px;
        height: 28px;
        flex-shrink: 0;
        padding: 0;
        color: var(--el-text-color-regular);
      }

      .modelPopover {
        flex-grow: 1;
        min-width: 0;
        margin-right: auto;
      }

      .contextButton {
        width: 24px;
        height: 24px;
        flex-shrink: 0;
        margin: 0;
        padding: 0;

        &.is-text {
          background-color: transparent;
        }
      }

      .voiceButton {
        width: 28px;
        height: 28px;
        flex-shrink: 0;
        padding: 0;
        color: var(--el-text-color-secondary);

        &.voiceActive {
          background-color: var(--lum-accent);
          color: var(--lum-on-accent);
          box-shadow: 0 0 0 3px var(--lum-accent-soft);
        }
      }

      .stopButton {
        width: 28px;
        height: 28px;
        flex-shrink: 0;
        padding: 0;
        color: var(--el-text-color-regular);
      }

      .sendButton {
        width: 34px;
        height: 34px;
        flex-shrink: 0;
        margin: 0;
        border: none;
      }
    }
  }
}
</style>
