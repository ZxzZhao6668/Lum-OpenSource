<template>
  <main class="workspacePage" :class="{ hasHostProjectTools: showProjectTools, studioWorkspace: activePanel !== 'canvas' }" :inert="workspaceStore.projectLoadingVisible || switchingProject" :aria-busy="switchingProject" :style="agentInsets">
    <filmDirector v-if="workspaceStore.project" ref="visualDirector" :key="'direction:'+workspaceStore.project.directory"
      :directory="workspaceStore.project.directory" :readNodes="readDocumentNodes" :assets="boardPanelRef?.selectableMedia ?? []" />
    <filmHandbook v-if="workspaceStore.project" ref="handbook" :key="'book:'+workspaceStore.project.directory"
      :directory="workspaceStore.project.directory" :readNodes="readDocumentNodes" :currentWork="boardPanelRef?.handbookWork ?? undefined"
      :assets="boardPanelRef?.selectableMedia ?? []" />
    <canvasPanel
      :key="workspaceStore.project?.directory"
      v-model:selectedTool="selectedTool"
      ref="canvasPanelRef"
      class="canvasPanel"
      :class="{ backgroundPanel: activePanel !== 'canvas' }"
      :inert="activePanel !== 'canvas'"
      :aria-hidden="activePanel !== 'canvas'"
      :active="activePanel === 'canvas'"
      :mentionNodeInAgent="mentionNodeInAgent"
      :settingsVisible="settingsVisible || switchingProject">
      <template #projectMenu>
        <workspaceMenu v-if="activePanel === 'canvas'" :switchWorkspace="switchWorkspace" @openSettings="settingsVisible = true" />
      </template>
    </canvasPanel>
    <writingPanel v-if="writingOpened && workspaceStore.project" :key="'writing:'+workspaceStore.project.directory"
      ref="writingPanelRef" :active="activePanel === 'writing'" :directory="workspaceStore.project.directory" :sendChapter="sendChapter"
      :syncProduction="syncProduction" :readWritingBoard="readWritingBoard" />
    <storyboardPanel v-if="boardOpened && workspaceStore.project" v-show="activePanel === 'storyboard'"
      :key="workspaceStore.project.directory" ref="boardPanelRef"
      :scriptRequest="boardScriptRequest" @finishScriptRequest="boardScriptRequest = undefined"
      :directory="workspaceStore.project.directory" :projectName="workspaceStore.project.name" :readNodes="readDocumentNodes"
      :readNode="readDocumentNode" :flushNodes="flushDocumentNodes" :adoptVersion="adoptBoardVersion" :getAgentTextModel="getAgentTextModel" />
    <keep-alive :key="workspaceStore.project?.directory" :max="1">
      <documentPanel
        v-if="activePanel === 'document'"
        :key="workspaceStore.project?.directory"
        :ref="setDocumentPanel"
        :readNode="readDocumentNode"
        :readNodes="readDocumentNodes"
        :focusNode="focusDocumentNode"
        :mountNode="mountDocumentNode"
        :resolveNodeFile="resolveDocumentNodeFile"
        :observeNode="observeDocumentNode"
        :flushNodes="flushDocumentNodes"
        :fileAction="performFileAction"
        :saveNode="saveDocumentNode" />
    </keep-alive>
    <workspaceMenu v-if="activePanel !== 'canvas'" :switchWorkspace="switchWorkspace"
      :fallbackProjectName="activePanel === 'storyboard' ? boardPanelRef?.workTitle : undefined" @openSettings="settingsVisible = true" />
    <canvasProjectTools v-if="showProjectTools" :origin="projectToolsOrigin" />
    <div class="workspaceTools">
      <el-segmented :modelValue="activePanel" class="panelSwitcher" :options="panelOptions" size="small" aria-label="切换面板" @change="switchPanel">
        <template #default="{ item }">
          <span class="panelOption">
            <component :is="item.icon" :size="15" aria-hidden="true" />
            {{ item.label }}
          </span>
        </template>
      </el-segmented>
      <div v-if="showProviderBalances" class="balanceMenuPanel" role="group" tabindex="0" aria-label="供应商余额">
        <el-card v-for="item in providerBalances" :key="item.id" class="balanceCard" shadow="never" :bodyStyle="{ padding: '2px 4px' }">
          <el-button class="balanceTrigger" text :loading="item.loading" :title="item.error || `点击刷新 ${item.label} 余额`" :aria-label="`刷新 ${item.label} 余额`" @click="refreshProviderBalance(item.id)">
            <span class="providerLabel">{{ item.label }}</span>
            <span>{{ item.balance ? `${balanceFormat.format(Math.min(item.balance.balance, item.balance.keyBalance ?? Infinity))} ${item.balance.unit}` : '—' }}</span>
          </el-button>
        </el-card>
      </div>
      <div class="bottomTools" :class="{ studioTools: activePanel !== 'canvas' }">
        <el-card v-if="activePanel === 'canvas'" class="toolMenu" shadow="never" :bodyStyle="{ padding: '2px 4px' }">
          <div class="toolMenuContent" role="toolbar" aria-label="画布工具">
            <el-tooltip content="添加节点" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton addNodeButton" :disabled="!canvasPanelRef?.canvasReady || settingsVisible" aria-label="添加节点" aria-haspopup="menu" @click="canvasPanelRef?.addNodeAtPointer()">
                <icon-plus :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip content="导入 LibTV 工作流" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton" text :disabled="!canvasPanelRef?.canvasReady || settingsVisible" aria-label="导入 LibTV 工作流" @click="canvasPanelRef?.addLibtvImport()">
                <icon-file-import :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip content="导演手册 · 项目记忆" placement="top" :showArrow="false">
              <el-button class="toolButton" text :disabled="!handbook || settingsVisible" aria-label="导演手册" @click="handbook?.open()">
                <icon-notebook :size="18" />
              </el-button>
            </el-tooltip>
            <el-tooltip content="剧本设定器" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton" text :disabled="!canvasPanelRef?.canvasReady || settingsVisible" aria-label="剧本设定器" @click="canvasPanelRef?.openScriptSetup()">
                <icon-script :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip :content="selectedTool === 'move' ? '移动工具，点击切换为抓手' : '抓手工具，点击切换为移动'" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button
                class="toolButton"
                text
                :type="selectedTool === 'hand' ? 'primary' : 'default'"
                :aria-pressed="selectedTool === 'hand'"
                aria-label="切换抓手/移动工具"
                @click="selectedTool = selectedTool === 'move' ? 'hand' : 'move'">
                <component :is="selectedTool === 'move' ? IconPointer : IconHandStop" :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip content="提修改意见" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton" text :type="canvasPanelRef?.feedbackActive ? 'primary' : 'default'" :aria-pressed="!!canvasPanelRef?.feedbackActive"
                :disabled="!canvasPanelRef?.canvasReady || settingsVisible" aria-label="提修改意见" @click="canvasPanelRef?.toggleFeedback()">
                <icon-message-plus :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip content="搜索节点" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton" text :disabled="!canvasPanelRef?.canvasReady || settingsVisible" aria-label="搜索节点" @click="canvasPanelRef?.openNodeSearch()">
                <icon-search :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
            <el-tooltip :showArrow="false" content="帮助" placement="top" :hideAfter="0" :enterable="false" :triggerKeys="[]" :disabled="helpVisible">
              <span class="toolTrigger">
                <el-popover v-model:visible="helpVisible" trigger="click" placement="top-end" :width="196">
                  <template #reference>
                    <el-button class="toolButton" text aria-label="帮助">
                      <icon-help :size="18" />
                    </el-button>
                  </template>
                  <div class="helpMenu">
                    <el-button
                      class="helpAction"
                      tag="a"
                      text
                      :icon="IconBook"
                      :href="userGuideUrl"
                      target="_blank"
                      rel="noopener noreferrer"
                      @click="helpVisible = false">
                      使用教程
                    </el-button>
                    <el-button v-for="(contact, type) in contacts" :key="type" class="helpAction" text
                      :icon="contact.icon" :tag="wechatContactUrl ? 'button' : 'a'"
                      :href="wechatContactUrl ? undefined : contactPage(type)" :target="wechatContactUrl ? undefined : '_blank'"
                      rel="noopener noreferrer" @click="showContact(type)">{{ contact.title }}</el-button>
                  </div>
                </el-popover>
              </span>
            </el-tooltip>
            <el-tooltip content="画布分享" placement="top" :showArrow="false" :hideAfter="0" :enterable="false" :triggerKeys="[]">
              <el-button class="toolButton" text aria-label="画布分享" aria-haspopup="dialog" @click="galleryVisible = true">
                <icon-share :size="18" aria-hidden="true" />
              </el-button>
            </el-tooltip>
          </div>
        </el-card>
        <el-tooltip v-if="!agentVisible" content="Lum Agent" placement="top" :showArrow="false" :hideAfter="0">
          <el-button
            ref="agentLauncher"
            class="agentButton"
            :class="{ standalone: activePanel !== 'canvas', dragging: agentDragging }"
            :style="{ translate: activePanel !== 'canvas' ? 'none' : `${agentOffset.x}px ${agentOffset.y}px` }"
            :aria-expanded="agentVisible"
            aria-label="Lum Agent"
            aria-controls="agentPanel"
            @pointerdown.stop="startAgentDrag"
            @pointermove.stop="moveAgentDrag"
            @pointerup.stop="finishAgentDrag"
            @pointercancel.stop="cancelAgentDrag"
            @lostpointercapture="cancelAgentDrag"
            @dragstart.prevent
            @click.stop="openAgent"></el-button>
        </el-tooltip>
      </div>
    </div>
    <floatingAgent ref="mainAgent" v-model="agentVisible" :canvasId="canvasPanelRef?.canvasId" :studio="activePanel !== 'canvas'" :balanceVisible="showProviderBalances" :hasHostProjectTools="showProjectTools"
      :inert="workspaceStore.projectLoadingVisible || switchingProject" @resize="agentSize = $event" />
    <settings ref="settingsDialog" v-model="settingsVisible" />
    <canvasGallery v-if="galleryVisible && canvasPanelRef" :key="workspaceStore.project?.directory" v-model="galleryVisible"
      :canvasReady="canvasPanelRef.canvasReady" :canvasId="canvasPanelRef.canvasId" :canImport="!!workspaceStore.project?.directory"
      :prepareWork="canvasPanelRef.captureGallery" :importWork="canvasPanelRef.importGallery" />
    <el-dialog v-model="contactVisible" :title="contactInfo.title" width="min(360px, calc(100vw - 32px))" alignCenter appendToBody>
      <div class="contactContent">
        <img v-if="wechatContactUrl" class="contactQr" :src="wechatContactUrl" :alt="`${contactInfo.title}微信二维码`" width="224" height="224" />
        <p v-if="wechatContactUrl" class="contactTip">{{ contactInfo.tip }}</p>
        <a :href="contactPage(contactType)" target="_blank" rel="noopener noreferrer">查看{{ contactInfo.title }}说明</a>
      </div>
    </el-dialog>
  </main>
</template>

<script setup lang="ts">
import { translate } from "@lum/i18n/vue";
import { codexActivities } from "@lum/nodes-scaffold/nodeAi";
import { computed, defineAsyncComponent, inject, nextTick, onMounted, onScopeDispose, provide, ref, shallowRef, watch, type ComponentPublicInstance } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import axios from "axios";
import http from "@/lib/http";
import { isLocalWorkspacePage } from "@/lib/platform";
import { embeddedHostOrigin, embeddedProjectId, prepareEmbeddedWorkspace } from "@/lib/embeddedProject";
import { parseWritingScene, writingSceneGroupId, type WritingScene } from "./panels/canvas/writingScene";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { IconPencil, IconScript, IconVector, IconFileText, IconMovie, IconPointer, IconHandStop, IconPlus, IconSearch, IconHelp, IconShare, IconBook, IconBug, IconBrandWechat, IconBriefcase } from "@tabler/icons-vue";
import { ElMessage, ElMessageBox } from "element-plus";
import { wechatContactUrl } from "@/assets/contactQr";
import settings from "@/components/settings/index.vue";
import { useWorkspaceStore } from "@/stores/workspace";
import { registerWorkspaceControl, waitForControlValue } from "@/lib/mcpControl";
import { locale } from "@lum/i18n/vue";
import { providerBalances, refreshProviderBalance, useProviderBalances } from "@/lib/providerBilling";
import canvasPanel from "./panels/canvas/canvasHost.vue";
import type { DocumentNodeOptions } from "./panels/canvas/canvasFiles";
import { addBoardImageKey, addBoardRetakeKey } from "./panels/canvas/canvasFiles";
import type { ReadAssetSources } from "@lum/node-shot-script/assetTransfer";
import { readBoardProjects } from "./panels/storyboard/boardProject";
import { boardAssetSource, checkAssetPictures, type BoardAssetBridge } from "./panels/storyboard/boardAssetTransfer";
import workspaceMenu from "./components/workspaceMenu.vue";
import floatingAgent from "./components/floatingAgent.vue";
import canvasProjectTools from "./components/canvasProjectTools.vue";

const canvasGallery = defineAsyncComponent(() => import("./panels/canvas/canvasGallery.vue"));
const galleryVisible = ref(false);
const documentPanel = defineAsyncComponent(() => import("./panels/document/index.vue"));

import type { Chapter } from "./panels/writing/useWritingProject";
import { writingAssets, writingScriptContext, type WritingProduction } from "./panels/writing/writingProduction";
const writingPanel = defineAsyncComponent(() => import("./panels/writing/writingPanel.vue"));
const writingPanelRef = ref<InstanceType<typeof writingPanel>>();
const storyboardPanel = defineAsyncComponent(() => import("./panels/storyboard/storyboardPanel.vue"));
const boardPanelRef = ref<InstanceType<typeof storyboardPanel>>();
const route = useRoute();
const router = useRouter();
const projectToolsOrigin = embeddedHostOrigin();
const getHostCanvasActive = inject("hostCanvasActive", () => true);
const startInBoard = route.query.panel === "storyboard" && !!useWorkspaceStore().project?.directory;
const boardOpened = ref(startInBoard);

const startInWriting = route.query.panel === "writing" && !!useWorkspaceStore().project?.directory;
const writingOpened = ref(startInWriting);
const activePanel = ref<"canvas" | "document" | "storyboard" | "writing">(startInBoard ? "storyboard" : startInWriting ? "writing" : "canvas");
const selectedTool = ref<"move" | "hand">("move");
const sideButtonEvents = ["mousedown", "mouseup", "auxclick"] as const;
// 鼠标侧键会直接触发原生历史导航，需在 DOM 事件阶段拦截，避免生成中的工作区被误关闭。
function preventSideButtonNavigation(event: MouseEvent) {
  if (event.button === 3 || event.button === 4) event.preventDefault();
}
onMounted(() => {
  for (const eventName of sideButtonEvents) window.addEventListener(eventName, preventSideButtonNavigation, true);
});
onScopeDispose(() => {
  for (const eventName of sideButtonEvents) window.removeEventListener(eventName, preventSideButtonNavigation, true);
});
import { IconNotebook } from "@tabler/icons-vue";
import { emptyFilmMemory } from "@lum/node-shared/filmMemory";
import { filmMemoryKey, type FilmMemoryAccess } from "@lum/node-shared/useFilmMemory";
import filmHandbook from "./components/filmHandbook.vue";
import filmDirector from "./components/filmDirector.vue";
const visualDirector = ref<InstanceType<typeof filmDirector>>();
const workspaceStore = useWorkspaceStore();
const handbook = ref<InstanceType<typeof filmHandbook>>();
provide<FilmMemoryAccess>(filmMemoryKey, {
  read: () => handbook.value?.read() ?? emptyFilmMemory(),
  open: () => handbook.value?.open(),
  direct: (target, label, image) => visualDirector.value?.open(target, label, image),
  visual: (target, limit, skipArt, assetOnly) => visualDirector.value?.prompt(target, limit, skipArt, assetOnly) ?? "",
  art: target => visualDirector.value?.art(target),
});
const switchingProject = ref(false);
const boardScriptRequest = shallowRef<{canvasPath: string; nodeId: string}>();
provide("requestBoardScriptImport", async (directory: string, canvasPath: string, nodeId: string) => {
  const canvas = canvasPanelRef.value;
  const fromCanvas = activePanel.value === "canvas";
  if (switchingProject.value || directory !== workspaceStore.project?.directory || !canvas || activePanel.value === "storyboard" || (fromCanvas && canvas.canvasId !== canvasPath)) {
    throw new Error("画布或工作区已切换，请在来源脚本节点重新打开。");
  }
  if (!await switchPanel("storyboard")) throw new Error("故事板暂时无法打开。");
  if (switchingProject.value || workspaceStore.project?.directory !== directory || canvas !== canvasPanelRef.value || (fromCanvas && canvas.canvasId !== canvasPath)) {
    throw new Error("工作区已切换，请回到来源脚本节点。");
  }
  boardScriptRequest.value = { canvasPath, nodeId };
});
const showProjectTools = computed(() => !!projectToolsOrigin && activePanel.value === "canvas"
  && getHostCanvasActive() && !settingsVisible.value && !switchingProject.value);
watch(() => workspaceStore.project?.directory, () => { writingOpened.value = false; boardOpened.value = false; boardScriptRequest.value = undefined; }, { flush: "sync" });
useProviderBalances();
const showProviderBalances = computed(() => activePanel.value === "canvas" && providerBalances.value.length > 0);
const balanceFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 6 }));
const panelOptions = [
  { label: "工作流", value: "canvas", icon: IconVector },
  { label: "故事板", value: "storyboard", icon: IconMovie },
  { label: "写作", value: "writing", icon: IconPencil },
  { label: "文档", value: "document", icon: IconFileText },
];
// 窄窗默认把空间留给画布，手动打开或收起后尊重本次选择。
const wideWorkspace = ref(window.innerWidth >= 800);
const canvasAgentChoice = ref<boolean>();
const canvasAgentVisible = computed({
  get: () => canvasAgentChoice.value ?? wideWorkspace.value,
  set: (value: boolean) => { canvasAgentChoice.value = value; },
});
const storyboardAgentVisible = ref(false);
const writingAgentVisible = ref(false);
const documentAgentVisible = ref(false);
const panelAgent = () => activePanel.value === "storyboard" ? storyboardAgentVisible
  : activePanel.value === "writing" ? writingAgentVisible
  : activePanel.value === "document" ? documentAgentVisible : canvasAgentVisible;
const agentVisible = computed({
  get: () => panelAgent().value,
  set: value => { panelAgent().value = value; },
});
const agentSize = ref({ width: 0, docked: false, gutter: 0 });
const agentInsets = computed(() => {
  const { width, docked, gutter } = agentSize.value;
  return {
    "--studioProgressTop": codexActivities.size > 0 ? "102px" : "60px",
    "--agentWidth": `${agentVisible.value && (activePanel.value !== "canvas" || docked) ? width : 0}px`,
    "--canvasFloatGutter": `${agentVisible.value && activePanel.value === "canvas" ? gutter : 0}px`,
  };
});
const agentLauncher = shallowRef<ComponentPublicInstance>();
const mainAgent = ref<InstanceType<typeof floatingAgent>>();
function getAgentTextModel() { return mainAgent.value?.getSelectedModel(); }
const agentOffset = ref({ x: 0, y: 0 });
const agentDragging = ref(false);
const agentPositionKey = "lum:agentLauncherOffset";
let suppressAgentClick = false;
let agentDrag: { pointerId: number; element: HTMLElement; x: number; y: number; left: number; top: number; width: number; height: number; offset: { x: number; y: number } } | undefined;
try {
  const saved = JSON.parse(localStorage.getItem(agentPositionKey) ?? localStorage.getItem("toonflow:agentLauncherOffset") ?? "null");
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) agentOffset.value = { x: saved.x, y: saved.y };
} catch { /* ACT: 浏览器禁用存储时，拖动位置仍在当前页面生效。 */ }

function keepAgentVisible(value: number, size: number, available: number) {
  const gap = Math.min(8, Math.max(0, available - size) / 2);
  return Math.max(gap, Math.min(value, available - size - gap));
}
function saveAgentOffset() {
  try { localStorage.setItem(agentPositionKey, JSON.stringify(agentOffset.value)); } catch { /* 位置记忆不可用不影响拖动与打开对话。 */ }
}
function clampAgentOffset() {
  if (activePanel.value !== "canvas") return;
  const element = agentLauncher.value?.$el as HTMLElement | undefined;
  const rect = element?.getBoundingClientRect();
  if (!rect?.width || !rect.height || !window.innerWidth || !window.innerHeight) return;
  agentOffset.value = {
    x: agentOffset.value.x + keepAgentVisible(rect.left, rect.width, window.innerWidth) - rect.left,
    y: agentOffset.value.y + keepAgentVisible(rect.top, rect.height, window.innerHeight) - rect.top,
  };
}
function startAgentDrag(event: PointerEvent) {
  if (activePanel.value !== "canvas") return;
  if (event.button !== 0 || !event.isPrimary || agentDrag) return;
  const element = event.currentTarget as HTMLElement;
  const rect = element.getBoundingClientRect();
  suppressAgentClick = false;
  agentDrag = { pointerId: event.pointerId, element, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, width: element.offsetWidth, height: element.offsetHeight, offset: { ...agentOffset.value } };
  element.setPointerCapture(event.pointerId);
}
function moveAgentDrag(event: PointerEvent) {
  const drag = agentDrag;
  if (!drag || drag.pointerId !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  if (!agentDragging.value && Math.hypot(dx, dy) < 5) return;
  event.preventDefault();
  agentDragging.value = true;
  suppressAgentClick = true;
  agentOffset.value = {
    x: drag.offset.x + keepAgentVisible(drag.left + dx, drag.width, window.innerWidth) - drag.left,
    y: drag.offset.y + keepAgentVisible(drag.top + dy, drag.height, window.innerHeight) - drag.top,
  };
}
function finishAgentDrag(event?: PointerEvent, cancel = false) {
  const drag = agentDrag;
  if (!drag || event && event.pointerId !== drag.pointerId) return;
  if (!cancel && event) moveAgentDrag(event);
  agentDrag = undefined;
  if (cancel) { agentOffset.value = drag.offset; suppressAgentClick = true; }
  else if (agentDragging.value) saveAgentOffset();
  agentDragging.value = false;
  if (drag.element.hasPointerCapture(drag.pointerId)) drag.element.releasePointerCapture(drag.pointerId);
}
function cancelAgentDrag(event?: PointerEvent) { finishAgentDrag(event, true); }
function openAgent(event: MouseEvent) {
  if (suppressAgentClick && event.detail !== 0) { suppressAgentClick = false; return; }
  suppressAgentClick = false;
  if (activePanel.value === "storyboard" && boardPanelRef.value?.openAgent()) return;
  agentVisible.value = true;
}
async function mentionNodeInAgent(canvasId: string, nodeId: string) {
  const directory = workspaceStore.project?.directory;
  const canvas = canvasPanelRef.value;
  const mention = await canvas?.mentionSource.selectCanvas(canvasId, nodeId);
  if (!mention || !directory || switchingProject.value || canvas !== canvasPanelRef.value || canvas?.canvasId !== canvasId
    || workspaceStore.project?.directory !== directory || activePanel.value !== "canvas") {
    throw new Error("画布已切换，请重新选择节点");
  }
  agentVisible.value = true;
  await nextTick();
  if (!await mainAgent.value?.addNodeMention(mention)) throw new Error("暂时无法添加节点提及，请稍后重试");
}
function blurAgentLauncher() { cancelAgentDrag(); }
function resizeAgentLauncher() {
  wideWorkspace.value = window.innerWidth >= 800;
  cancelAgentDrag();
  void nextTick(clampAgentOffset);
}
watch([agentVisible, activePanel], async ([,panel]) => {
  if (panel !== "storyboard") boardPanelRef.value?.closeAgent();
  cancelAgentDrag();
  await nextTick();
  clampAgentOffset();
});
onMounted(() => {
  clampAgentOffset();
  window.addEventListener("resize", resizeAgentLauncher);
  window.addEventListener("blur", blurAgentLauncher);
});
onScopeDispose(() => {
  cancelAgentDrag();
  window.removeEventListener("resize", resizeAgentLauncher);
  window.removeEventListener("blur", blurAgentLauncher);
});
const settingsVisible = ref(false);
const settingsDialog = ref<InstanceType<typeof settings>>();
if (isLocalWorkspacePage) provide("openMediaModelSettings", () => settingsDialog.value?.openPanel("mediaModel"));
const repositoryDocs = `${import.meta.env.repositoryUrl}/blob/main/docs`;
const userGuideUrl = `${repositoryDocs}/user-guide.md`;
const helpVisible = ref(false);
const contactVisible = ref(false);
const contacts = {
  bug: { icon: IconBug, title: "汇报 BUG", tip: "微信扫码添加联系人，备注「Lum 反馈」，并附上软件版本和复现步骤。" },
  community: { icon: IconBrandWechat, title: "加入交流群", tip: "微信扫码添加联系人，备注「Lum 入群」。" },
  business: { icon: IconBriefcase, title: "商务合作", tip: "微信扫码添加联系人，备注「Lum 合作」，简要说明合作意向。" },
};
type ContactType = keyof typeof contacts;
const contactType = ref<ContactType>("community");
const contactInfo = computed(() => contacts[contactType.value]);

function contactPage(type: ContactType) {
  return `${repositoryDocs}/contact.md#${type}`;
}

function showContact(type: ContactType) {
  contactType.value = type;
  helpVisible.value = false;
  contactVisible.value = Boolean(wechatContactUrl);
}
const canvasPanelRef = ref<InstanceType<typeof canvasPanel>>();
let importingWriting = false;
async function receiveAdoptionProof(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent || !["http://127.0.0.1:5178", "http://localhost:5178", "http://127.0.0.1:6178"].includes(event.origin)) return;
  const message = event.data;
  if (message?.type !== 'lum:adoptionProofRequest' || typeof message.id !== 'string' || !/^[\w-]{1,100}$/.test(message.id)) return;
  const panel = canvasPanelRef.value;
  try {
    if (!panel?.canvasReady) throw new Error('请先打开并保存来源画布');
    const projectId = embeddedProjectId(), context = panel.adoptionContext();
    const project = await http<{ directory: string }>({ method: 'POST', url: '/api/integration/project', data: { projectId } });
    if (project?.directory !== context.directory || context.directory !== workspaceStore.project?.directory
      || context.canvasPath !== panel.canvasId) throw new Error('当前工作区不属于关联项目');
    const proof = message.method === 'context' ? context : ['sceneImage','sceneImageCheck'].includes(message.method)
      ? await panel.verifySceneImage(message.adoption, message.method === 'sceneImage')
      : await panel.verifyAdoption(message.adoption, message.method !== 'check');
    const result = { ...proof, projectId };
    if (panel !== canvasPanelRef.value) throw new Error('来源画布已切换');
    window.parent.postMessage({ type: 'lum:adoptionProofResponse', id: message.id, result }, event.origin);
  } catch (error) {
    window.parent.postMessage({ type: 'lum:adoptionProofResponse', id: message.id, error: error instanceof Error ? error.message : String(error) }, event.origin);
  }
}
onMounted(() => window.addEventListener('message', receiveAdoptionProof));
onScopeDispose(() => window.removeEventListener('message', receiveAdoptionProof));
watch(() => [workspaceStore.project?.directory, canvasPanelRef.value?.canvasId], () => {
  if (window.parent !== window) window.parent.postMessage({ type: 'lum:adoptionContextChanged' }, '*');
}, { flush: 'sync' });
const productionTargets = new Map<string, { directory: string; canvasId: string; clipId?: string; batchId?: string; scene?: WritingScene; expires: number }>();
const storyImports = new Map<string, { directory: string; canvasPath: string; session: string; expires: number }>();
let storySession = crypto.randomUUID();
watch(() => [workspaceStore.project?.directory, canvasPanelRef.value, canvasPanelRef.value?.canvasId, activePanel.value], () => {
  storySession = crypto.randomUUID();
  storyImports.clear();
}, { flush: "sync" });
async function receiveProduction(event: MessageEvent) {
  if (window.parent === window || event.source !== window.parent || !["http://127.0.0.1:5178", "http://localhost:5178", "http://127.0.0.1:6178"].includes(event.origin)) return;
  const message = event.data;
  if (message?.type !== "laper:productionRequest" || typeof message.id !== "string" || !/^[\w-]{1,100}$/.test(message.id)) return;
  const reply = (value: Record<string, unknown>) => window.parent.postMessage({ type: "lum:productionResponse", id: message.id, ...value }, event.origin);
  if (message.method === "storyContext") {
    try {
      const panel = canvasPanelRef.value, session = storySession, projectId = embeddedProjectId();
      const context = panel?.adoptionContext();
      if (!panel?.canvasReady || !context?.directory || !context.canvasPath || message.projectId !== projectId
        || context.directory !== message.context?.directory || context.canvasPath !== message.context?.canvasPath) throw new Error("剧情素材来源画布已切换");
      const project = await http<{ directory: string }>({ method: "POST", url: "/api/integration/project", data: { projectId } });
      if (project?.directory !== context.directory || context.directory !== workspaceStore.project?.directory
        || panel !== canvasPanelRef.value || session !== storySession) throw new Error("来源画布不属于当前 Lum 项目");
      const target = message.bindImport === true ? crypto.randomUUID() : undefined;
      if (target) {
        for (const [key, binding] of storyImports) if (binding.expires < Date.now()) storyImports.delete(key);
        if (storyImports.size >= 10) storyImports.delete(storyImports.keys().next().value!);
        storyImports.set(target, { ...context, session, expires: Date.now() + 60000 });
      }
      reply({ result: { ...context, projectId, session, target } });
    } catch (error) { reply({ error: error instanceof Error ? error.message : String(error) }); }
    return;
  }
  if (message.method === "projectCheck") {
    try {
      await prepareEmbeddedWorkspace(message.projectId);
      reply({ result: { projectId: message.projectId } });
    } catch (error) { reply({ error: `无法打开目标项目。${workspaceErrorMessage(error, "请检查目标项目后重试。")}` }); }
    return;
  }
  if (importingWriting) { reply({ error: "已有素材正在送入，请等待保存回执" }); return; }
  importingWriting = true;
  try {
    if (message.method === "panel") {
      if (message.panel === "leave") {
        if (switchingProject.value || canvasPanelRef.value?.saveBusy) throw new Error("画布文件操作尚未完成，请稍后再试。");
        switchingProject.value = true;
        try {
          await panelTransition;
          await canvasPanelRef.value?.closeEditors();
          await flushSave();
          if (canvasPanelRef.value?.saveBusy) throw new Error("画布文件操作尚未完成，请稍后再试。");
        } finally {
          switchingProject.value = false;
        }
      } else {
        if (message.panel !== "canvas") throw new Error("请使用工作流中的白模预演节点");
        if (!await switchPanel("canvas")) throw new Error("请保存当前修改后再切换到画布");
      }
      reply({ result: { panel: activePanel.value } }); return;
    }
    if (message.method === "target") {
      if (message.virtualStage === true) throw new Error("请使用工作流中的白模预演节点");
      if (!await switchPanel("canvas")) throw new Error("请先保存文档并打开画布");
    }
    const panel = canvasPanelRef.value;
    if (panel && message.method === "target" && message.scene) {
      await waitForControlValue(() => panel.canvasReady ? true : undefined, AbortSignal.timeout(30000));
    }
    if (!panel?.canvasReady) throw new Error("请先打开一个制片画布，等待节点加载完成");
    if (message.method === "storyImport") {
      const target = typeof message.target === "string" ? storyImports.get(message.target) : undefined;
      if (!target || target.expires < Date.now() || target.session !== storySession || target.directory !== workspaceStore.project?.directory
        || target.canvasPath !== panel.canvasId) throw new Error("剧情素材来源画布已切换或导入目标已过期");
      storyImports.delete(message.target);
      const result = await panel.importStorySources(message.images, target);
      if (target.session !== storySession || panel !== canvasPanelRef.value) throw new Error("导入期间画布已切换，请在来源画布核对已导入图片");
      reply({ result });
      return;
    }
    for (const [token, target] of productionTargets) if (target.expires < Date.now()) productionTargets.delete(token);
    if (message.method === "target") {
      const directory = workspaceStore.project?.directory; if (!directory) throw new Error("项目尚未打开");
      const scene = message.scene === undefined ? undefined : parseWritingScene(message.scene, embeddedProjectId());
      const sceneGroupId = scene ? await writingSceneGroupId(scene) : undefined;
      if (scene && sceneGroupId) {
        const owner = await http<{directory: string}>({method: "POST", url: "/api/integration/project", data: { projectId: scene.projectId }});
        if (owner.directory !== directory || directory !== workspaceStore.project?.directory || message.clip !== undefined) throw new Error("当前画布不属于来源写作项目");
        await panel.openSceneCanvas(sceneGroupId, message.canvasId);
      }
      if (message.clip !== undefined) await panel.openProductionCanvas(message.clip);
      if (directory !== workspaceStore.project?.directory) throw new Error("项目已切换，请重新打开胶卷");
      if (productionTargets.size >= 20) productionTargets.delete(productionTargets.keys().next().value!);
      const token = crypto.randomUUID(); productionTargets.set(token, { directory, canvasId: panel.canvasId, clipId: message.clip?.id, batchId: message.clip?.batchId, scene, expires: Date.now() + 10 * 60 * 1000 });
      reply({ result: { target: token, canvasId: panel.canvasId, clipId: message.clip?.id, batchId: message.clip?.batchId, sceneGroupId } }); return;
    }
    const target = typeof message.target === "string" ? productionTargets.get(message.target) : undefined;
    if (message.method !== "import" || !target || target.directory !== workspaceStore.project?.directory || target.canvasId !== panel.canvasId) throw new Error("准备素材期间画布已切换或目标已过期，未写入；请在目标画布重新送入");
    if ((message.production?.clipId ?? undefined) !== target.clipId) throw new Error("胶卷与目标画布不一致，未写入");
    if ((message.production?.batchId ?? undefined) !== target.batchId) throw new Error("分镜批次与目标画布不一致，未写入");
    productionTargets.delete(message.target);
    reply({ result: await panel.importWritingMaterials(message.nodes, message.production, target.scene) });
  } catch (error) {
    const detail = workspaceErrorMessage(error, "请稍后重试。");
    reply({ error: message.method === "panel" && message.panel === "leave" ? `无法保存当前项目。${detail}` : detail });
  }
  finally { importingWriting = false; }
}
onMounted(() => {
  window.addEventListener("message", receiveProduction);
  if (projectToolsOrigin) window.parent.postMessage({ type: "lum:workspaceReady", ready: true }, projectToolsOrigin);
});
onScopeDispose(() => {
  window.removeEventListener("message", receiveProduction);
  if (projectToolsOrigin) window.parent.postMessage({ type: "lum:workspaceReady", ready: false }, projectToolsOrigin);
});
watch(() => canvasPanelRef.value?.canvasId, canvasId => {
  if (window.parent !== window && canvasId) window.parent.postMessage({ type: "lum:productionCanvas", canvasId }, "*");
});
watch(() => canvasPanelRef.value?.canvasListReady, ready => {
  workspaceStore.projectLoading = !ready;
}, { immediate: true });
onScopeDispose(() => { workspaceStore.projectLoading = false; });
const documentPanelCache = shallowRef<{ directory: string; instance: InstanceType<typeof documentPanel> }>();
const documentPanelRef = computed(() => documentPanelCache.value?.directory === workspaceStore.project?.directory ? documentPanelCache.value?.instance : undefined);
watch(() => workspaceStore.project?.directory, () => {
  documentPanelCache.value?.instance.cancelSave();
  documentPanelCache.value = undefined;
}, { flush: "sync" });
function setDocumentPanel(value: Element | ComponentPublicInstance | null) {
  const directory = workspaceStore.project?.directory;
  // KeepAlive 失活会清空模板 ref，保留同一工作区实例以协调后台文档保存和文件操作。
  if (value && directory) documentPanelCache.value = { directory, instance: value as InstanceType<typeof documentPanel> };
}
provide("openFeedbackAgent", async () => {
  agentVisible.value = true;
  await nextTick();
  if (!mainAgent.value) throw new Error("总 Agent 面板尚未就绪");
  await mainAgent.value.openFeedbackAgent();
});
provide("canvas", (boundCanvasId?: string) => canvasPanelRef.value?.getCanvasContext(boundCanvasId));
provide("openAgentScriptSetup", async () => {
  if (settingsVisible.value || !await switchPanel("canvas")) return;
  canvasPanelRef.value?.openScriptSetup();
});
provide("mentionCanvas", () => canvasPanelRef.value?.mentionSource);
provide("activateCanvasPanel", () => switchPanel("canvas"));
provide("performWorkspaceFileAction", (directory: string, action: "copy" | "rename" | "move" | "delete", path: string, target?: string, entryType: "canvas" | "directory" = "canvas") =>
  documentPanelRef.value ? documentPanelRef.value.performFileAction(directory, action, path, target, entryType) : performFileAction(directory, action, path, target));

const controlLifetime = new AbortController();
onScopeDispose(() => {
  controlLifetime.abort(new Error("工作区已关闭"));
  // 离开守卫已完成保存，先释放文档观察者，避免画布卸载被当成节点删除。
  documentPanelRef.value?.cancelSave();
});
registerWorkspaceControl({
  getState: () => ({
    directory: workspaceStore.project?.directory ?? null,
    canvasId: canvasPanelRef.value?.canvasId || null,
    panel: activePanel.value,
    tools: canvasPanelRef.value?.canvasReady ? canvasPanelRef.value.getCanvasContext()?.tools ?? [] : [],
    document: documentPanelRef.value?.getDocument(false),
  }),
  flushSave,
  async call(request, signal) {
    if (switchingProject.value) throw new Error("项目正在切换，请稍后重试");
    const directory = workspaceStore.project?.directory;
    if (!directory) throw new Error("请先打开工作区");
    const callSignal = AbortSignal.any([signal, controlLifetime.signal]);
    const checkDirectory = () => {
      callSignal.throwIfAborted();
      if (switchingProject.value || directory !== workspaceStore.project?.directory) throw new Error("工作区已切换，本次调用已停止");
    };
    checkDirectory();
    if (request.name === "switchPanel") {
      if (request.args.panel !== "canvas" && request.args.panel !== "document" && request.args.panel !== "storyboard" && request.args.panel !== "writing") throw new Error("未知面板");
      if (!(await switchPanel(request.args.panel))) throw new Error("面板切换失败，请检查文档是否保存成功");
      if (request.args.panel === "document") await waitForControlValue(() => documentPanelRef.value?.ready ? documentPanelRef.value : undefined, callSignal);
      checkDirectory();
      return { panel: activePanel.value };
    }
    if (["getDocument", "openDocument", "writeDocument"].includes(request.name)) {
      if (!(await switchPanel("document"))) throw new Error("文档面板无法打开");
      const panel = await waitForControlValue(() => documentPanelRef.value?.ready ? documentPanelRef.value : undefined, callSignal);
      checkDirectory();
      if (request.name === "openDocument") await panel.openDocument(request.args, callSignal);
      if (request.name === "writeDocument") await panel.writeDocument(request.args, callSignal);
      checkDirectory();
      return panel.getDocument();
    }
    if (!await switchPanel("canvas")) throw new Error("画布面板无法打开");
    const context = await waitForControlValue(
      () => (canvasPanelRef.value?.canvasReady || (!canvasPanelRef.value?.canvasId && canvasPanelRef.value?.canvasListReady) ? canvasPanelRef.value.getCanvasContext() : undefined),
      callSignal
    );
    checkDirectory();
    return context.call({ name: request.name, args: request.args }, callSignal);
  },
});

async function flushSave() {
  await workspaceStore.flushProjectName();
  if (syncingProduction) {
    const error = Error("正在同步编剧资料，请等待保存完成后再离开项目。");
    error.name = "WorkspaceTaskRunning";
    throw error;
  }
  await writingPanelRef.value?.flushSave("leave");
  await boardPanelRef.value?.flushSave("leave");
  await documentPanelRef.value?.flushSave();
  // 仅在退出或切换项目时检查不可中断的操作，普通任务快照仍可随时保存。
  await canvasPanelRef.value?.flushSave(undefined, "leave");
}

function workspaceErrorMessage(error: unknown, fallback: string) {
  if (axios.isAxiosError<{ message?: string }>(error)) {
    if (error.code === "ERR_NETWORK") return "工作区服务连接中断，请检查连接后重试。";
    if (error.code === "ECONNABORTED" || error.code === "ETIMEDOUT") return "工作区服务请求超时，请稍后重试。";
    return error.response?.data?.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

async function switchWorkspace(path: string, create: boolean) {
  if (switchingProject.value) return;
  switchingProject.value = true;
  try {
    await panelTransition;
    const directory = await workspaceStore.validateProjectDirectory(path, controlLifetime.signal);
    if (directory === workspaceStore.project?.directory) return;
    const files = useWorkspaceFiles(directory);
    const { empty } = await files.list("", controlLifetime.signal);
    if (create && !empty) throw new Error("请选择空文件夹来新建项目，或使用“打开已有项目”。");
    if (canvasPanelRef.value?.saveBusy || importingWriting) throw new Error("画布操作尚未完成，请稍后再切换项目。");
    try {
      await canvasPanelRef.value?.closeEditors();
      await flushSave();
    } catch (error) {
      if (error instanceof Error && error.name === "WorkspaceTaskRunning") throw error;
      throw new Error(`无法保存当前项目。${workspaceErrorMessage(error, "请稍后重试。")}`);
    }
    if (create) await files.createInitialCanvas();
    controlLifetime.signal.throwIfAborted();
    activePanel.value = "canvas";
    workspaceStore.activateProject(directory, path);
    await nextTick();
  } catch (error) {
    if (!controlLifetime.signal.aborted) ElMessage.error(workspaceErrorMessage(error, "无法切换项目，请重试"));
  } finally { switchingProject.value = false; }
}

onBeforeRouteLeave(async () => {
  if (switchingProject.value) return false;
  if (canvasPanelRef.value?.saveBusy) {
    ElMessage.warning("画布操作尚未完成，请稍后退出");
    return false;
  }
  try {
    await flushSave();
    return true;
  } catch (error) {
    if (error instanceof Error && error.name === "WorkspaceTaskRunning") {
      ElMessage.warning(error.message);
      return false;
    }
    const message = axios.isAxiosError<{ message?: string }>(error)
      ? error.response?.data?.message || error.message
      : error instanceof Error
      ? error.message
      : translate("项目保存失败");
    const leave = await ElMessageBox.confirm(`无法保存项目：${message}。文件或目录可能已被移动或删除。仍然退出将丢弃尚未保存的修改。`, "项目未保存", {
      type: "warning",
      confirmButtonText: "仍然退出",
      cancelButtonText: "留在项目",
      closeOnClickModal: false,
    }).then(
      () => true,
      () => false
    );
    if (leave) {
      documentPanelRef.value?.cancelSave();
      canvasPanelRef.value?.cancelSave();
    }
    return leave;
  }
});

let panelTransition = Promise.resolve(true);
function switchPanel(value: string | number | boolean) {
  if (switchingProject.value) return Promise.resolve(false);
  const directory = workspaceStore.project?.directory;
  panelTransition = panelTransition.then(() => performSwitchPanel(value, directory));
  return panelTransition;
}
async function performSwitchPanel(value: string | number | boolean, directory: string | undefined) {
  const stillCurrent = () => !switchingProject.value && !controlLifetime.signal.aborted && workspaceStore.project?.directory === directory;
  if (!stillCurrent()) return false;
  if (value !== "canvas" && value !== "document" && value !== "storyboard" && value !== "writing") return false;
  if (value === "writing" && !workspaceStore.project?.directory) {
    ElMessage.warning("请先打开项目，再进入写作。");
    return false;
  }
  if (value === "storyboard" && !workspaceStore.project?.directory) {
    ElMessage.warning("请先打开项目，再进入故事板。");
    return false;
  }
  if (value === activePanel.value) return true;
  try {
    if (activePanel.value === "writing") await writingPanelRef.value?.flushSave();
    if (activePanel.value === "document") await documentPanelRef.value?.flushSave();
    if (activePanel.value === "storyboard") await boardPanelRef.value?.flushSave();
    if (!stillCurrent()) return false;
    if (value === "writing") writingOpened.value = true;
    if (value === "storyboard") boardOpened.value = true;
    else boardScriptRequest.value = undefined;
    activePanel.value = value;
    if (route.query.linkedProject === "1") {
      const query = { ...route.query };
      if (value === "storyboard" || value === "writing") query.panel = value;
      else delete query.panel;
      await router.replace({query});
    }
    await nextTick();
    return stillCurrent() && activePanel.value === value;
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "文本保存失败");
    return false;
  }
}

async function readWritingBoard(directory: string, sourceId: string) {
  const canvas = canvasPanelRef.value, canvasPath = canvas?.canvasId;
  if (!canvas?.canvasReady || !canvasPath) throw Error("请等待画布加载完成后重新打开送入制作。");
  boardOpened.value = true;
  const board = await waitForControlValue(() => boardPanelRef.value?.boardLoaded ? boardPanelRef.value : undefined,
    AbortSignal.any([controlLifetime.signal, AbortSignal.timeout(30000)]));
  if (activePanel.value !== "writing" || switchingProject.value || directory !== workspaceStore.project?.directory ||
    canvas !== canvasPanelRef.value || canvasPath !== canvas.canvasId || board !== boardPanelRef.value) {
    throw Error("画布或工作区已切换，请重新选择作品。");
  }
  return board.writingBoardOptions({ canvasPath, nodeId: canvas.writingScriptId(sourceId) ?? "" });
}

let syncingProduction = false;
async function syncProduction(directory: string, selected: WritingProduction): Promise<string> {
  if (syncingProduction) throw Error("编剧资料正在同步，请稍后重试。");
  const check = () => {
    if (controlLifetime.signal.aborted || switchingProject.value || directory !== workspaceStore.project?.directory) {
      throw Error("工作区已切换，请返回原项目核对资料。");
    }
  };
  check();
  const data = { ...selected, notes: selected.notes.map(note => ({ ...note })) };
  const results: string[] = [], failures: string[] = [];
  syncingProduction = true;
  try {
    if (data.assets) {
      try {
        const assets = writingAssets(data.notes);
        if (!assets.length) throw Error("未选择角色、场景或道具。");
        boardOpened.value = true;
        const board = await waitForControlValue(() => boardPanelRef.value?.boardLoaded ? boardPanelRef.value : undefined,
          AbortSignal.any([controlLifetime.signal, AbortSignal.timeout(30000)]));
        check();
        const target = board.handbookWork;
        if (data.board && data.board.workId !== (target?.id ?? "")) throw Error("故事板已切换，请重新选择目标作品。");
        const confirmed = !!data.board || !target || !board.multipleWorks || await ElMessageBox.confirm(
          `将向「${target.title}」的资产中心添加写作设定，已有同名资产会保留。`,
          "确认故事板作品", { confirmButtonText: "加入此作品", cancelButtonText: "跳过资产中心", closeOnClickModal: false },
        ).then(() => true, () => false);
        check();
        if (board !== boardPanelRef.value || target !== board.handbookWork) throw Error("故事板作品已切换，请重新同步。");
        results.push(confirmed ? await board.importWritingAssets(assets) : "已跳过资产中心");
      } catch (cause) {
        failures.push("资产中心未完成 · " + (cause instanceof Error && cause.name === "TimeoutError"
          ? "故事板加载超时，请先打开故事板再重试。" : workspaceErrorMessage(cause, "请检查故事板作品。")));
      }
    }
    if (data.handbook) {
      try {
        check();
        if (!handbook.value) throw Error("请等待导演手册加载。");
        results.push(await handbook.value.importWritingSettings(data));
      } catch (cause) {
        failures.push("导演手册未完成 · " + workspaceErrorMessage(cause, "请检查手册。"));
      }
    }
    if (!results.length) throw Error(failures.join(" ") || "请选择同步目标。");
    return [...results, ...failures].join("；");
  } finally {
    syncingProduction = false;
  }
}

async function sendChapter(directory: string, chapter: Chapter, production?: WritingProduction) {
  const canvas = canvasPanelRef.value, path = canvas?.canvasId;
  if (activePanel.value !== "writing" || switchingProject.value || directory !== workspaceStore.project?.directory) throw Error("工作区已切换，请重新送入章节。");
  if (!canvas?.canvasReady || !path) throw Error("请先打开目标画布，等待节点加载完成。");
  if (chapter.text.length > 100000) throw Error("每次最多送入 10 万个字符，请分章后重试。");
  const target = production?.board;
  const board = boardPanelRef.value;
  if (target && (!board?.boardLoaded || target.canvasPath !== path || (board.handbookWork?.id ?? "") !== target.workId)) {
    throw Error("画布或故事板作品已切换，请重新选择。");
  }
  const context = production && writingScriptContext(production);
  if (!await switchPanel("canvas")) throw Error("未能打开画布，请先确认章节已保存。");
  if (switchingProject.value || directory !== workspaceStore.project?.directory || canvas !== canvasPanelRef.value || canvas.canvasId !== path) {
    throw Error("画布已切换，请在目标画布重新送入。");
  }
  const report = await canvas.sendWritingChapter({ ...chapter, context });
  if (report.conflicts.length) ElMessage.warning("画布文本节点已有手动修改，已保留该节点内容，本章未同步。");
  else if (report.script) {
    const { nodeId, summary } = report.script;
    const stats = `脚本共 ${summary.total} 镜，新增 ${summary.added} 镜，更新 ${summary.updated} 镜`
      + (summary.retained ? `，另有 ${summary.retained} 镜保留在原位` : "");
    if (summary.conflicts) {
      ElMessage.warning(stats + `。有 ${summary.conflicts} 处沿用脚本修改，请核对后从脚本节点送入故事板。`);
      return;
    }
    if (!target || !board) { ElMessage.success(stats + "。"); return; }
    const valid = () => !switchingProject.value && directory === workspaceStore.project?.directory &&
      canvas === canvasPanelRef.value && canvas.canvasId === path && board === boardPanelRef.value &&
      (board.handbookWork?.id ?? "") === target.workId && canvas.writingScriptId(chapter.id) === nodeId;
    const onCanvas = () => activePanel.value === "canvas";
    if (!valid() || !onCanvas()) throw Error(stats + "。当前面板已切换，故事板未同步。");
    if (!await switchPanel("storyboard") || !valid()) throw Error(stats + "。故事板未就绪，请从脚本节点重新送入。");
    if (!target.workId) {
      boardScriptRequest.value = { canvasPath: path, nodeId };
      ElMessage.success(stats + "。创建作品后即可核对分镜。");
      return;
    }
    const transfer = new AbortController();
    const stop = watch(() => activePanel.value !== "storyboard" || !valid(), changed => {
      if (changed) transfer.abort();
    }, { immediate: true, flush: "sync" });
    try {
      const preview = await board.importWritingShots(target, nodeId, chapter,
        AbortSignal.any([controlLifetime.signal, transfer.signal, AbortSignal.timeout(30000)]));
      if (preview) ElMessage.info(preview);
      else ElMessage.success(stats + "，故事板已同步。");
    } catch (cause) {
      throw Error(stats + "。故事板同步未完成，" + workspaceErrorMessage(cause, "请核对目标集后重试。"));
    } finally { stop(); }
  }
  else if (report.warnings.length) ElMessage.warning(report.warnings.join(" "));
  else {
    const name = chapter.id.startsWith("shooting-") ? "拍摄剧本" : "正文";
    ElMessage.success(report.created ? "已连接" + name + "与脚本，选中脚本节点即可开始分镜。"
      : report.updated ? "已同步" + name + "，原有分镜保留。" : "本章已连接脚本，" + name + "没有变化。");
  }
}

// 节点把要求交给 Agent：剧本节点、脚本节点、剧本设定器都走这里。
function receiveAgentDraft(event: Event) {
  const detail = (event as CustomEvent<{ prompt?: unknown; submit?: unknown }>).detail;
  const directory = workspaceStore.project?.directory;
  if (!directory || typeof detail?.prompt !== "string" || !detail.prompt.trim()) return;
  agentVisible.value = true;
  workspaceStore.pendingAgentMessage = { directory, source: "canvas", prompt: detail.prompt, submit: detail.submit !== false };
}
onMounted(() => window.addEventListener("lum:agentDraft", receiveAgentDraft));
onScopeDispose(() => window.removeEventListener("lum:agentDraft", receiveAgentDraft));
function receiveWorkspacePanel(event: MessageEvent) {
  if (event.source !== window.parent || window.parent === window || !["http://127.0.0.1:5178", "http://localhost:5178", "http://127.0.0.1:6178"].includes(event.origin)) return;
  if (event.data?.type !== "laper:workspacePanel" || event.data.panel !== "canvas") return;
  void switchPanel("canvas");
}
onMounted(() => window.addEventListener("message",receiveWorkspacePanel));
onScopeDispose(() => window.removeEventListener("message",receiveWorkspacePanel));

provide<ReadAssetSources>("readBoardAssetSources", async (directory, signal, sourceId) => {
  const check = () => {
    signal.throwIfAborted();
    if (switchingProject.value || workspaceStore.project?.directory !== directory) throw Error("项目已切换，请重新选择故事板。");
  };
  check();
  const works = await readBoardProjects(directory, signal);
  check();
  // 正在编辑的作品可能还没完成防抖保存，优先使用同一项目内的实时采用状态。
  const current = boardPanelRef.value?.handbookWork;
  const list = current ? [current, ...works.filter(work => work.id !== current.id)] : works;
  const sources = list.filter(work => sourceId === undefined || work.id === sourceId).map(boardAssetSource);
  if (sources.length === 1) {
    const source = sources[0]!;
    source.images = await checkAssetPictures(directory, source.images, signal);
    check();
  }
  return sources;
});
provide<BoardAssetBridge>("boardAssetBridge", {
  target: () => switchingProject.value ? undefined : canvasPanelRef.value?.boardAssetTarget(),
  send(directory, canvasPath, source, scriptId) {
    const canvas = canvasPanelRef.value;
    if (!canvas || switchingProject.value || workspaceStore.project?.directory !== directory ||
      boardPanelRef.value?.handbookWork?.id !== source.id) throw Error("故事板作品或项目已切换，请重新放入。");
    return canvas.sendBoardAssets(directory, canvasPath, source, scriptId);
  },
});

provide(addBoardImageKey, async (directory, image, label) => {
  const canvas = canvasPanelRef.value;
  if (!canvas || switchingProject.value || workspaceStore.project?.directory !== directory) throw new Error("请先打开资产所属项目的画布");
  return canvas.addBoardImage(directory, image, label);
});

const openBoardRetake = shallowRef<{ directory: string; canvasPath: string; nodeId: string }>();
provide("openBoardRetake", openBoardRetake);
provide(addBoardRetakeKey, async (directory, draft, mimeType, label) => {
  const canvas = canvasPanelRef.value;
  if (!canvas || switchingProject.value || workspaceStore.project?.directory !== directory) throw new Error("请先打开视频所属项目的画布");
  const { canvasId, nodeId } = await canvas.addBoardRetake(directory, draft, mimeType, label);
  try {
    await focusDocumentNode(directory, canvasId, nodeId);
    if (canvas !== canvasPanelRef.value || workspaceStore.project?.directory !== directory) throw new Error("工作区已切换");
    openBoardRetake.value = { directory, canvasPath: canvasId, nodeId };
  } catch {
    ElMessage.warning("草稿已放入画布，请在新视频节点中打开「片段重拍」");
  }
});

async function adoptBoardVersion(
  shot: import("./panels/storyboard/boardProject").BoardShot,
  version: import("./panels/storyboard/boardVideoModel").BoardVideoVersion,
  commit: (link: { canvasPath: string; nodeId: string }) => Promise<void>,
) {
  const directory = workspaceStore.project?.directory;
  const canvas = canvasPanelRef.value;
  if (!directory || !canvas) throw new Error("请先打开项目中的画布");
  await canvas.adoptBoardVideo(directory, shot.canvasLink, shot.id, shot.name, version, commit);
}

function readDocumentNode(directory: string, canvasPath: string, nodeId: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.readDocumentNode(directory, canvasPath, nodeId);
}

function readDocumentNodes(directory: string, options?: DocumentNodeOptions) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.readDocumentNodes(directory, options);
}

async function focusDocumentNode(directory: string, canvasPath: string, nodeId: string) {
  if (!directory || workspaceStore.project?.directory !== directory) throw new Error("工作目录已切换，请重新选择节点");
  if (!await switchPanel("canvas")) throw new Error("画布面板无法打开");
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  await canvasPanelRef.value.focusDocumentNode(directory, canvasPath, nodeId);
}

function mountDocumentNode(directory: string, canvasPath: string, nodeId: string, target: HTMLElement) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.mountDocumentNode(directory, canvasPath, nodeId, target);
}

function resolveDocumentNodeFile(directory: string, path: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.resolveDocumentNodeFile(directory, path);
}

function observeDocumentNode(directory: string, canvasPath: string, nodeId: string, onState: (state: { dirty: boolean; error: string; deleted: boolean }) => void) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.observeDocumentNode(directory, canvasPath, nodeId, onState);
}

async function flushDocumentNodes() {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  await canvasPanelRef.value.flushSave();
}

function performFileAction(directory: string, action: "copy" | "rename" | "move" | "delete", path: string, target?: string, nodeId?: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.performFileAction(directory, action, path, target, nodeId);
}

function saveDocumentNode(directory: string, canvasPath: string, nodeId: string, handleId: string, text: string, expectedText?: string) {
  if (!canvasPanelRef.value) throw new Error("画布尚未就绪");
  return canvasPanelRef.value.saveDocumentNode(directory, canvasPath, nodeId, handleId, text, expectedText);
}
</script>

<style lang="scss" src="./workspaceGlass.scss"></style>
<style scoped lang="scss">
.workspacePage {
  position: relative;
  width: 100%;
  height: 100dvh;
  background-color: var(--el-bg-color);

  &.hasHostProjectTools { --balance-panel-top: 54px; }

  :deep(.workspaceMenu > .el-card),
  :deep(.canvasMenu),
  :deep(.balanceCard),
  :deep(.canvasControlsCard),
  .panelSwitcher,
  .toolMenu {
    background: color-mix(in srgb, var(--el-bg-color-overlay) 70%, transparent);
    backdrop-filter: blur(6px);
    border-color: var(--el-border-color-light);
    box-shadow: var(--el-box-shadow-light);
  }

  .canvasPanel {
    position: absolute;
    inset: 0;
    width: calc(100% - var(--agentWidth, 0px));
    container: canvasWorkspace / inline-size;

    @media (1040px < width < 1200px) {
      :deep(.canvasControlsPanel.vue-flow__panel) { bottom: 46px; }
      :deep(.canvasMiniMap.vue-flow__minimap) { bottom: 92px; }
      :deep(.canvasViewportHint) { bottom: 104px; }
    }

    &.backgroundPanel {
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
    }
  }

  > .workspaceMenu {
    position: absolute;
    top: 15px;
    left: 15px;
    z-index: 5;
  }

  @media (880px < width < 1040px) {
    &.studioWorkspace { --workspace-panel-top: var(--studioProgressTop); }
  }

  @media (max-width: 880px) {
    --workspace-panel-top: 102px;
    > .workspaceMenu { top: 57px; }
  }

  @media (420px < width <= 560px) {
    &:has(.balanceMenuPanel) :deep(.canvasMenuPanel) { max-width: calc(50% - 24px); }
  }

  .workspaceTools {
    position: absolute;
    inset: 0;
    z-index: 6;
    pointer-events: none;

    .panelSwitcher {
      --el-border-radius-base: var(--ui-radius-large);
      --el-segmented-color: var(--el-text-color-secondary);
      --el-segmented-item-selected-color: var(--el-color-white);
      --el-segmented-item-selected-bg-color: var(--el-color-primary);
      --el-segmented-item-hover-bg-color: color-mix(in srgb, var(--el-color-primary) 10%, transparent);
      position: absolute;
      top: 15px;
      left: 50%;
      z-index: 5;
      min-height: 35px;
      padding: 3px;
      border: 1px solid var(--lum-glass-line);
      border-radius: var(--lum-radius);
      font-size: 13px;
      :deep(.el-segmented__item) { border-radius: max(4px, calc(var(--lum-radius) - 4px)); padding-inline: 11px; }
      :deep(.el-segmented__item-selected) { border-radius: max(4px, calc(var(--lum-radius) - 4px)); }
      :deep(.el-segmented__item.is-selected) .panelOption { font-weight: 620; }
      :deep(.el-segmented__item.is-selected) .panelOption svg { color: var(--lum-link); }
      transform: translateX(-50%);
      pointer-events: auto;

      @media (max-width: 1050px) {
        :deep(.el-segmented__item) { padding-inline: 6px; }
      }
      @media (max-width: 520px) {
        font-size: 12px;
        .panelOption svg { display: none; }
      }
      .panelOption {
        white-space: nowrap;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        padding: 0 2px;
        line-height: 26px;
        font-weight: 500;
      }
    }

    .balanceMenuPanel {
      position: absolute;
      top: var(--balance-panel-top, 12px);
      right: 12px;
      display: flex;
      gap: 6px;
      max-width: min(520px, calc(50% - 184px));
      overflow-x: auto;
      scrollbar-width: thin;
      pointer-events: auto;

      .balanceCard { flex-shrink: 0; font-variant-numeric: tabular-nums; }
      .providerLabel { color: var(--el-text-color-secondary); font-size: 12px; }
      .balanceTrigger {
        height: 28px;
        padding: 0 3px;
        font-size: 13px;
        :deep(> span) { display: flex; align-items: center; gap: 4px; }
      }

      @media (max-width: 560px) {
        top: 51px;
        max-width: calc(50% - 12px);
      }

      @media (max-width: 420px) {
        top: auto;
        bottom: 69px;
        max-width: calc(100% - 24px);
      }
    }

    .bottomTools {
      position: absolute;
      bottom: 15px;
      left: calc((100% - var(--agentWidth, 0px)) / 2);
      @media (max-width: 1199px) {
        left: calc((100% - var(--agentWidth, 0px) - var(--canvasFloatGutter, 0px)) / 2);
      }
      z-index: 5;
      display: flex;
      align-items: center;
      gap: 8px;
      transform: translateX(-50%);
      pointer-events: auto;
      &.studioTools {
        inset: 12px 15px auto auto;
        transform: none;
        .agentButton { cursor: pointer; }
        @media (max-width: 560px) { top: 56px; }
      }
      @media (max-width: 390px) {
        &:not(.studioTools) {
          max-width: calc(100% - 24px);
          .agentButton { position: relative; left: auto; }
          .toolMenu { min-width: 0; flex-shrink: 1; }
          .toolMenuContent { overflow-x: auto; scrollbar-width: thin; }
          .toolButton { flex-shrink: 0; }
        }
      }

      .toolMenu {
        flex-shrink: 0;
        transition: none;

        .toolMenuContent {
          display: flex;
          align-items: center;
          gap: 2px;

          .toolButton {
            width: 28px;
            height: 28px;
            margin: 0;
            padding: 0;

            &.addNodeButton {
              margin-right: 6px;
              color: var(--el-bg-color);
              background: var(--el-text-color-primary);
              border-color: transparent;

              &:hover { opacity: 0.85; }
              &.is-disabled { opacity: 0.45; }
            }
          }

          .toolTrigger { display: inline-flex; }

          .el-divider { margin: 0; }
        }
      }

      .agentButton {
        cursor: grab;
        touch-action: none;
        user-select: none;
        position: absolute;
        left: calc(100% + 8px);
        width: 34px;
        height: 34px;
        flex-shrink: 0;
        margin: 0;
        padding: 0;
        border: 1px solid color-mix(in srgb, #6edfdc 30%, var(--el-border-color-light));
        border-radius: 50%;
        background: linear-gradient(145deg, color-mix(in srgb, #96f9f0 15%, var(--el-bg-color-overlay)), var(--el-bg-color-overlay) 65%,
          color-mix(in srgb, #8588ff 18%, var(--el-bg-color-overlay)));
        box-shadow: inset 0 1px 0 #ffffff52;
        color: #f4fffe;
        overflow: hidden;
        isolation: isolate;
        transition: transform 180ms ease, box-shadow 180ms ease, border-color 180ms ease;

        &.standalone {
          position: relative;
          left: auto;
        }

        &::before,
        &::after {
          content: "";
          position: absolute;
          inset: 4px;
          border-radius: 50%;
          pointer-events: none;
        }

        &::before {
          z-index: -2;
          background: radial-gradient(ellipse at 22% 15%, #adfff0, transparent 50%), radial-gradient(ellipse at 85% 85%, #b29aff, transparent 55%),
            radial-gradient(ellipse at 85% 20%, #25dccc, transparent 50%), linear-gradient(150deg, #10aec1, #3765c6 60%, #765bd3);
          animation: agentFlow 5.4s linear infinite;
          filter: saturate(1.05);
          transition: filter 180ms ease;
        }

        &::after {
          z-index: -1;
          background: radial-gradient(ellipse 12% 18% at 50% 50%, #ffffffa6, #d3fff773 35%, transparent 80%),
            radial-gradient(ellipse at 32% 18%, #ffffff99, transparent 42%), radial-gradient(ellipse at 65% 95%, #17246070, transparent 65%);
          background-size: 160% 160%, 100% 100%, 100% 100%;
          background-position: 75% 85%, 0 0, 0 0;
          background-repeat: no-repeat;
          box-shadow: inset 0 0 0 1px #ffffff52, inset 0 2px 3px #ffffff80, inset 0 -3px 6px #16305b73;
          animation: agentShine 3.2s linear infinite;
        }

        &:hover::before {
          filter: saturate(1.2);
        }

        &:hover {
          transform: translateY(-1px);
          border-color: #87f2eb99;
          box-shadow: inset 0 1px 0 #ffffff70;
        }

        &:active {
          transform: scale(0.95);
        }

        &.dragging {
          cursor: grabbing;
          transform: none;
          transition: none;
        }

        &:focus-visible {
          outline: 2px solid var(--el-color-primary);
          outline-offset: 3px;
        }

        .agentLogo {
          width: 24px;
          height: 24px;
          flex-shrink: 0;
          background: currentColor;
          mask-size: contain;
          mask-position: center;
          mask-repeat: no-repeat;
        }

        @media (prefers-reduced-motion: reduce) {
          transition: none;

          &::before,
          &::after {
            animation: none;
          }
        }
      }
    }
  }
}

@keyframes agentFlow {
  from {
    transform: rotate(0deg) scale(1);
  }
  25% {
    transform: rotate(90deg) scale(1.06, 1.02);
  }
  50% {
    transform: rotate(180deg) scale(1.02, 1.06);
  }
  75% {
    transform: rotate(270deg) scale(1.05, 1.03);
  }
  to {
    transform: rotate(360deg) scale(1);
  }
}

@keyframes agentShine {
  0%,
  100% {
    background-size: 160% 160%, 100% 100%, 100% 100%;
    background-position: 75% 85%, 0 0, 0 0;
  }
  12.5% {
    background-position: 40% 98%, 0 0, 0 0;
  }
  25% {
    background-size: 180% 140%, 100% 100%, 100% 100%;
    background-position: 10% 75%, 0 0, 0 0;
  }
  37.5% {
    background-position: 2% 40%, 0 0, 0 0;
  }
  50% {
    background-size: 160% 160%, 100% 100%, 100% 100%;
    background-position: 25% 10%, 0 0, 0 0;
  }
  62.5% {
    background-position: 60% 2%, 0 0, 0 0;
  }
  75% {
    background-size: 140% 180%, 100% 100%, 100% 100%;
    background-position: 95% 25%, 0 0, 0 0;
  }
  87.5% {
    background-position: 98% 60%, 0 0, 0 0;
  }
}
.helpMenu {
  display: flex;
  flex-direction: column;
  gap: 4px;

  .helpAction {
    justify-content: flex-start;
    margin-left: 0;
  }
}

.contactContent {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;

  .contactQr {
    display: block;
    max-width: 100%;
    height: auto;
  }

  .contactTip {
    margin: 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    line-height: 1.7;
  }
}
</style>
