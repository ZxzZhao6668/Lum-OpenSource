<template>
  <component :is="inline ? 'div' : ElDialog" v-bind="inline ? {} : { modelValue: visible, title: '视频超分', width: 'min(980px, calc(100vw - 24px))', top: 'min(5vh, 40px)', appendToBody: true, closeOnClickModal: false, beforeClose: close }">
    <div class="enhancementPanel nodrag nopan nowheel" :class="{ inlineSetup: inline }" @pointerdown.stop @keydown.stop>
      <header v-if="inline && !batchId" class="hdHeader">
        <strong>视频高清</strong>
        <el-dropdown trigger="click" :teleported="true" @command="handlePanelCommand">
          <button type="button" class="hdMore" title="更多设置" aria-label="更多高清设置">···</button>
          <template #dropdown><el-dropdown-menu>
            <el-dropdown-item command="mode" :disabled="editingLocked">{{ mode === 'single' ? '批量超分' : '返回单个视频' }}</el-dropdown-item>
            <el-dropdown-item command="source" :disabled="probing || editingLocked">重新读取源视频</el-dropdown-item>
            <el-dropdown-item command="models" :disabled="loadingModels || editingLocked">刷新模型</el-dropdown-item>
          </el-dropdown-menu></template>
        </el-dropdown>
      </header>
      <div v-if="!inline" class="panelHeader">
        <p>超分结果保存在独立节点，可继续连接其他视频操作。</p>
        <el-button text :disabled="loadingModels || editingLocked" @click="loadModels">刷新模型</el-button>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
      <p v-if="notice" class="quiet" role="status">{{ notice }}</p>
      <p v-for="message in catalogWarnings" :key="message" class="quiet" role="status">{{ message }}</p>
      <div v-if="!inline" class="modeRow" role="group" aria-label="超分模式">
        <el-button :type="mode === 'single' ? 'primary' : 'default'" :aria-pressed="mode === 'single'" :disabled="editingLocked" @click="changeMode('single')">当前视频</el-button>
        <el-button :type="mode === 'batch' ? 'primary' : 'default'" :aria-pressed="mode === 'batch'" :disabled="editingLocked" @click="changeMode('batch')">批量超分</el-button>
        <label v-if="!inline && batches.length">
          已保存的任务
          <select v-model="batchId" :disabled="editingLocked" @change="restoreBatch">
            <option value="">新建超分任务</option>
            <option v-for="batch in batches" :key="batch.id" :value="batch.id">{{ batch.label }}</option>
          </select>
        </label>
      </div>

      <section v-if="!batchId" class="setupPane" aria-label="超分设置">
        <div v-if="loadingModels" class="quiet" role="status">正在读取视频超分模型…</div>
        <p v-else-if="!models.length" class="quiet">没有可用的视频超分模型。请先在媒体模型设置中安装并配置视频超分供应商。</p>
        <fieldset v-else class="settings" :disabled="editingLocked">
          <legend v-if="!inline">输出设置</legend>
          <label><span>模型选择</span>
            <select v-model="selectedModel" class="modelSelect" aria-label="超分模型" :title="selectedModelLabel" @change="setModelOptions()">
              <button type="button" class="modelSelectValue">{{ selectedModelLabel }}</button>
              <option v-if="selectedModel && !model" :value="selectedModel" disabled>{{ selectedModelLabel }}</option>
              <option v-for="item in models" :key="modelKey(item)" :value="modelKey(item)">
                {{ modelLabel(item) }}
              </option>
            </select>
          </label>
          <div v-if="cap?.outputPresets?.length" class="dimensionControl"><span>分辨率</span>
            <div v-if="inline && availablePresets.length > 0 && availablePresets.length <= 3" class="hdSegments" role="group" aria-label="超分分辨率">
              <button v-for="preset in availablePresets" :key="preset.id" type="button" :aria-pressed="preset.id === selectedPreset" @click="selectedPreset = preset.id; applyPreset()">{{ preset.label }}</button>
            </div>
            <select v-else v-model="selectedPreset" :disabled="!availablePresets.length" aria-label="超分分辨率" @change="applyPreset">
              <option v-if="!availablePresets.length" value="">没有可用的更高档位</option>
              <option v-for="preset in availablePresets" :key="preset.id" :value="preset.id">{{ preset.label }}</option>
            </select>
          </div>
          <label v-else-if="model?.enhancementCapabilities?.outputSize === 'provider'"><span>分辨率</span>
            <select disabled aria-label="超分分辨率"><option>由供应商决定</option></select>
          </label>
          <div v-if="inline && mode === 'single' && !cap?.outputPresets?.length && cap?.outputSize !== 'provider' && singleRow?.choices.length" class="hdDimensions">
            <span>分辨率</span>
            <div v-if="singleRow.choices.length <= 3" class="hdSegments" role="group" aria-label="超分分辨率">
              <button v-for="size in singleRow.choices" :key="sizeKey(size)" type="button" :aria-pressed="singleRow.size === sizeKey(size)" :title="sizeKey(size)" @click="chooseDimensions(size)">{{ size.label || sizeKey(size) }}</button>
            </div>
            <select v-else v-model="singleRow.size" aria-label="超分分辨率" @change="saveSettings"><option v-for="size in singleRow.choices" :key="sizeKey(size)" :value="sizeKey(size)">{{ sizeKey(size) }}</option></select>
          </div>
          <label v-if="cap?.bitRateRange">输出码率
            <span v-if="inline" class="hdRange"><input v-model.number="bitRate" aria-label="输出码率" type="range" step="1" :min="cap.bitRateRange.min" :max="cap.bitRateRange.max" @change="saveSettings" /><output>{{ bitRate }}</output></span>
            <input v-else v-model.number="bitRate" aria-label="输出码率" type="number" step="1" :min="cap.bitRateRange.min" :max="cap.bitRateRange.max" @change="saveSettings" />
          </label>
          <label v-if="showTimingControls && cap">补帧模式
            <select v-model="interpolation" aria-label="补帧模式" :disabled="cap.interpolation.length < 2" @change="changeInterpolation">
              <option v-for="method in cap.interpolation" :key="method" :value="method">{{ method === 'none' ? '不补帧' : '高质量补帧' }}</option>
            </select>
          </label>
          <label v-if="interpolation !== 'none'">帧率
            <select v-model.number="fps" aria-label="输出帧率" @change="saveSettings">
              <option v-for="rate in frameRates" :key="rate" :value="rate">{{ frameRateLabel(rate) }}</option>
            </select>
          </label>
          <label v-if="showTimingControls && cap">慢放倍数
            <select v-model.number="slowMotion" aria-label="慢放倍数" :disabled="interpolation === 'none' || cap.slowMotion.length < 2" @change="saveSettings">
              <option v-for="speed in cap.slowMotion" :key="speed" :value="speed">{{ speed }}x</option>
            </select>
          </label>
          <label v-if="cap?.audio.includes('mute')">音轨
            <select v-model="audio" aria-label="音轨" @change="saveSettings">
              <option v-for="track in cap.audio" :key="track" :value="track">{{ track === 'mute' ? '静音' : '保留原声' }}</option>
            </select>
          </label>
          <label v-if="mode === 'batch'">同时运行数
            <input v-model.number="concurrency" type="number" min="1" max="8" step="1" />
          </label>
        </fieldset>
        <p v-if="model?.enhancementConfigured === false" class="error">此模型缺少 API Key，请在媒体模型设置中配置后刷新。</p>
        <template v-if="!inline"><p v-if="unitPricing" class="quiet">{{ activePreset?.pointsPerSecond ?? unitPricing.pointsPerSecond }} 点/秒 · 最低按 {{ unitPricing.minimumSeconds }} 秒计费 · 供应商查询 {{ unitPricing.pointsPerQuery }} 点/次</p>
        <p v-else-if="routePricing" class="quiet">{{ routePriceText }} · 最低 {{ routePricing.minimumAmount }} 元/条</p>
        <p v-else-if="model?.enhancementCapabilities?.outputSize === 'provider'" class="quiet">输出尺寸由平台决定，完成后显示实际宽高。</p>
        <p v-else-if="model" class="quiet">保留原始画面比例。供应商以所选实际宽 × 高处理视频。</p></template>
        <div v-if="!inline && !directPricing" class="sampleRow">
          <el-button disabled>短样</el-button>
          <span class="quiet">当前视频超分接口不支持独立短样和报价，仅可准备所选完整视频。</span>
        </div>
        <div class="rowList">
          <article v-for="row in sourceRows" :key="row.node.id" class="taskRow">
            <div v-if="!inline || mode === 'batch'" class="rowHeading">
              <label v-if="mode === 'batch'" class="checkLine">
                <input v-model="row.selected" type="checkbox" :disabled="editingLocked || !!target.data.videoEnhancementDraft && row.node === node" @change="loadSources(false)" />
                <strong>{{ row.label }}</strong>
              </label>
              <strong v-else>{{ row.label }}</strong>
              <el-button size="small" text :disabled="!row.metadata || loadingPreview" @click="openPreview(row.metadata!, '原片')">预览原片</el-button>
            </div>
            <p v-if="row.metadata" v-show="!inline || mode === 'batch'" class="quiet">
              {{ sizeKey(row.metadata.metadata) }} · {{ row.metadata.metadata.fps?.toFixed(3) }} fps · {{ row.metadata.metadata.duration?.toFixed(2) }} 秒
              · {{ row.metadata.metadata.frameCount }} 帧 · {{ fileSize(row.metadata.metadata.size) }} · {{ row.metadata.metadata.hasAudio ? '有音轨' : '无音轨' }}
            </p>
            <p v-else-if="row.error" class="error">{{ row.error }}</p>
            <p v-else class="quiet" role="status">{{ row.selected ? '正在探测原始视频…' : '勾选后读取尺寸、帧率和时长。' }}</p>
            <label v-if="(!inline || mode === 'batch') && !cap?.outputPresets?.length && rowSizes(row).length && cap?.outputSize !== 'provider'" class="dimensionControl">
              <span>分辨率</span>
              <select v-model="row.size" @change="saveSettings" aria-label="超分分辨率" :disabled="editingLocked">
                  <option v-for="size in row.choices" :key="sizeKey(size)" :value="sizeKey(size)">{{ sizeKey(size) }}</option>
              </select>
            </label>
            <div v-if="cap?.requiresPublicSourceUrl && row.selected" class="publicSource">
              <label>原片公网链接
                <input :value="row.publicUrl" aria-label="原片公网链接" type="url" :disabled="editingLocked" :placeholder="row.metadata?.hasPublicSource ? '已关联原片，可在此更换直链' : shouldUploadToTos(row) ? '可选，可粘贴原片直链' : '粘贴与原片相同的视频直链'" @input="setPublicSource(row, ($event.target as HTMLInputElement).value)" />
              </label>
              <p v-if="shouldUploadToTos(row)" class="quiet" role="status">开始超分时，原片将自动上传到已配置的火山引擎 TOS 存储桶。</p>
              <el-button v-else-if="openMediaModelSettings && model?.providerId === 'starcubeTopaz' && row.metadata && !row.metadata.hasPublicSource && !row.publicUrl" link type="primary" :disabled="editingLocked" @click="openMediaModelSettings()">配置火山引擎 TOS</el-button>
            </div>
            <p v-if="rowIssue(row)" class="error">{{ rowIssue(row) }}</p>
          </article>
        </div>
        <footer v-if="inline" class="hdFooter">
          <span v-if="unitPricing" class="hdPrice">
            <small>最低按 {{ unitPricing.minimumSeconds }} 秒计 · 查询 {{ unitPricing.pointsPerQuery }} 点/次</small>
            <b>{{ activePreset?.pointsPerSecond ?? unitPricing.pointsPerSecond }} 点/秒</b>
          </span>
          <span v-else-if="routePricing" class="hdPrice" title="按供应商公开单价显示，最终金额以账户账单为准"><small>最低 {{ routePricing.minimumAmount }} 元/条</small><b>{{ routePriceText }}</b></span>
          <button type="button" class="hdSubmit" :disabled="!canPrepare" :aria-label="submitLabel" :title="submitLabel" @click="prepare">
            <IconArrowUp :size="18" aria-hidden="true" />
          </button>
        </footer>
        <div v-else class="buttonRow">
          <el-button text :disabled="probing || editingLocked" @click="loadSources(true)">重新读取源视频</el-button>
          <el-button type="primary" :disabled="!canPrepare" :loading="preparing" @click="prepare">{{ submitLabel }}</el-button>
        </div>
      </section>

      <section v-else-if="!directBatch" aria-label="已保存的超分报价">
        <p class="quiet">
          仅确认后才提交所选完整视频，可能消耗供应商额度。收起面板后继续派发，停止派发只暂停后续提交。
        </p>
        <p v-if="!jobRows.length" class="quiet" role="status">这组报价节点已不在当前画布，请返回并重新选择。</p>
        <div class="rowList" :aria-busy="preparing">
          <article v-for="job in jobRows" :key="job.id" class="taskRow">
            <div class="rowHeading">
              <label class="checkLine">
                <input v-model="selectedQuotes" type="checkbox" :value="job.id" :disabled="editingLocked || !!plan?.selected || !canSubmit(job)" />
                <strong>{{ job.attempt.label }}</strong>
              </label>
              <span role="status">{{ enhancementStatus(job.node) }}</span>
            </div>
            <p class="quiet">{{ job.attempt.modelLabel }} · {{ resultSize(job.snapshot) || (job.snapshot?.preparation?.outputSize === 'provider' ? '平台决定尺寸' : sizeKey(job.attempt.request.enhancement.options)) }}
              · {{ job.attempt.request.enhancement.options.audio === 'preserve' ? '保留原声' : '静音' }}
              · {{ job.attempt.request.enhancement.options.interpolation === 'none' ? '原帧率、原速' : `${job.attempt.request.enhancement.options.fps ?? job.attempt.source.metadata.fps} fps · ${job.attempt.request.enhancement.options.slowMotion}× 慢放` }}
            </p>
            <p v-if="job.snapshot?.preparation?.cost" class="quote">
              {{ quoteText(job.snapshot.preparation) }}
              <span v-if="job.snapshot.preparation.validUntil"> · 提交期限 {{ new Date(job.snapshot.preparation.validUntil).toLocaleTimeString() }}</span>
            </p>
            <p v-if="job.snapshot?.externalTaskId" class="quiet">供应商任务号 {{ job.snapshot.externalTaskId }}</p>
            <progress v-if="job.snapshot?.state === 'running' && job.view.progress?.percent !== undefined" :value="job.view.progress.percent" max="100" :aria-label="`${job.attempt.label} 供应商进度`" />
            <p v-if="jobIssue(job)" class="error" role="status">{{ jobIssue(job) }}</p>
            <div class="buttonRow">
              <el-button text size="small" :disabled="loadingPreview" @click="openPreview(job.attempt.source, '原片')">预览原片</el-button>
              <el-button v-if="enhancementReady(job.node)" text size="small" :disabled="loadingPreview" @click="openResult(job)">预览结果</el-button>
              <el-button v-if="enhancementReady(job.node)" text size="small" @click="selectResult(job)">定位结果节点</el-button>
              <el-button v-if="!enhancementReady(job.node)" text size="small" :disabled="job.view.busy" @click="jobAction(job, 'read')">查询原任务</el-button>
              <el-button v-if="job.snapshot?.state === 'interrupted' && job.snapshot.resumable" text size="small" :disabled="editingLocked || job.view.busy" @click="jobAction(job, 'resume')">恢复原任务</el-button>
              <el-button v-if="canAbandon(job)" text size="small" :disabled="editingLocked || job.view.busy" @click="jobAction(job, 'abandon')">放弃任务</el-button>
            </div>
          </article>
        </div>
        <p v-if="!plan" class="error" role="status">此批次的计划与确认记录已缺失，无法提交。请撤销移除计划节点的操作以恢复；无法恢复时，请明确放弃剩余待处理任务后新建报价。已有任务仍可查询或恢复。</p>
        <div class="buttonRow">
          <el-button v-if="dispatching" @click="stopDispatch">停止派发</el-button>
          <el-button v-else-if="plan?.selected" type="primary" :disabled="preparing || !confirmable.length" @click="confirmQueue">继续待处理</el-button>
          <el-button v-else type="primary" :disabled="preparing || !confirmable.length" @click="confirmQueue">
            {{ confirmable.length > 1 ? `确认提交所选 ${confirmable.length} 条` : '确认提交所选视频' }}
          </el-button>
          <el-button text :disabled="editingLocked" @click="changeMode(mode)">新建报价</el-button>
          <span v-if="plan" class="quiet" role="status">并发上限 {{ plan.concurrency }} · {{ usedSlots }} 项运行或待核对</span>
        </div>
      </section>

      <div v-else-if="preparing" class="buttonRow">
        <span role="status">正在派发超分任务，切换画布后继续。</span>
        <el-button size="small" @click="stopDispatch">停止派发</el-button>
      </div>
      <section v-if="previewFile" class="previewPane" aria-label="所选视频预览">
        <div class="rowHeading">
          <strong>{{ previewLabel }}{{ previewSize ? ` · ${fileSize(previewSize)}` : '' }}</strong>
          <div class="buttonRow">
            <el-button size="small" text @click="revealPreview">打开所在文件夹查看</el-button>
            <el-button size="small" text @click="previewFile = undefined">关闭预览</el-button>
          </div>
        </div>
        <p v-if="loadingPreview" class="quiet" role="status">正在读取所选视频…</p>
        <p v-if="previewError || decodeError" class="error" role="alert">{{ previewError || decodeError }}</p>
        <video v-if="previewUrl" :key="previewUrl" :src="previewUrl" controls preload="metadata" playsinline :aria-label="previewLabel" @error="decodeError = '当前浏览器不能播放该视频，可在本地播放器查看。'" />
      </section>
    </div>
  </component>
</template>

<script setup lang="ts">
import { computed, inject, onScopeDispose, ref, shallowReactive, shallowRef, watch } from "vue";
import { ElButton, ElDialog, ElDropdown, ElDropdownItem, ElDropdownMenu, ElMessageBox } from "element-plus";
import { IconArrowUp } from "@tabler/icons-vue";
import type { GraphNode } from "@vue-flow/core";
import type { NodeMediaValue } from "@lum/nodes-scaffold/runtime";
import type { EnhancementTaskSnapshot, EnhancementVideoSource, NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { enhancementRouteRate, enhancementShortEdgeFits, hasDirectEnhancementPricing } from "@lum/nodes-scaffold/nodeAi";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import { enhancementBounds, enhancementError, enhancementOccupiesSlot, enhancementOptionsIssue, enhancementReady, enhancementResolutionTiers, enhancementSizes, enhancementStatus, enhancementView, fileSize, modelKey, nextEnhancementPosition, enhancementNodeFootprint,
  sameSource, sizeKey, videoEnhancementNodeType, videoSource, type VideoEnhancementAttempt, type VideoEnhancementData, type VideoEnhancementOptions } from "../videoEnhancement";
import { useVideoEnhancement } from "../useVideoEnhancement";
import { useEnhancementPreview, type EnhancementPreviewFile } from "../useEnhancementPreview";

const props = defineProps<{ node: GraphNode; file?: NodeMediaValue; target: GraphNode; inline?: boolean; visible: boolean }>();
const emit = defineEmits<{ close: []; dispatching: [active: boolean] }>();
const tasks = useVideoEnhancement();
const { ai, flow, getPersistence } = tasks;
const getCanvasActive = inject("nodeCanvasActive", () => true);
const openMediaModelSettings = inject<(() => void) | undefined>("openMediaModelSettings", undefined);
const batchHistory = inject<(action: () => Promise<void>) => Promise<void>>("batchCanvasHistory", action => action());
const { getWorkspaceFiles } = useNodeFiles();
const opened = getPersistence?.();
const fixedFiles = opened && getWorkspaceFiles();
const local = new AbortController();
const tosConfigured = ref<boolean>();
window.addEventListener("lum:tos-config-changed", event => {
  const configured = (event as CustomEvent<{ configured?: boolean }>).detail?.configured;
  if (typeof configured === "boolean") tosConfigured.value = configured;
}, { signal: local.signal });
let probeController: AbortController | undefined;
let dispatchController: AbortController | undefined;
let confirmEpoch = 0;
let confirmationOpen = false;
const sourceFile = props.file;
const sourceNode = props.node, targetNode = props.target;
const mode = ref<"single" | "batch">("single"), batchId = ref("");
const error = ref(""), notice = ref("");
const initialSettings = (props.target.data as VideoEnhancementData).videoEnhancementSettings;
const models = shallowRef<NodeMediaModel[]>([]), selectedModel = ref(initialSettings?.model ?? ""), loadingModels = ref(false);
const catalogWarnings = ref<string[]>([]);
const selectedPreset = ref(initialSettings?.preset ?? ""), bitRate = ref<number | undefined>(initialSettings?.bitRate);
const audio = ref<VideoEnhancementOptions["audio"]>(initialSettings?.audio ?? "preserve"), interpolation = ref<VideoEnhancementOptions["interpolation"]>(initialSettings?.interpolation ?? "none");
const fps = ref<number | undefined>(initialSettings?.fps), slowMotion = ref(initialSettings?.slowMotion ?? 1), concurrency = ref(4);
const preparing = ref(false), runningQueue = ref(false), probing = ref(false), confirming = ref(false);
const dispatching = computed(() => preparing.value || runningQueue.value);
watch(dispatching, active => emit("dispatching", active), { flush: "sync" });
const selectedQuotes = ref<string[]>([]), now = ref(Date.now());
const clock = setInterval(() => { now.value = Date.now(); }, 1000);
const editingLocked = computed(() => preparing.value || runningQueue.value || confirming.value);
const model = computed(() => models.value.find(item => modelKey(item) === selectedModel.value));
function modelLabel(item: NodeMediaModel) {
  return `${item.providerLabel} · ${item.label}${item.enhancementConfigured === false ? " · 未配置 API Key" : ""}`;
}
const selectedModelLabel = computed(() => model.value ? modelLabel(model.value) : (props.target.data.videoEnhancementSettings?.modelLabel ?? "上次选择的模型") + " · 暂不可用");
type SourceRow = { node: GraphNode; source: { path: string; mimeType: string }; label: string; selected: boolean; size: string; choices: { width: number; height: number; label?: string }[]; metadata?: EnhancementVideoSource; publicUrl: string; sourceTaskId?: string; error?: string };
const sourceRows = shallowRef<SourceRow[]>([]);
const singleRow = computed(() => sourceRows.value[0]);
function chooseDimensions(size: { width: number; height: number }) {
  if (!singleRow.value) return;
  singleRow.value.size = sizeKey(size);
  saveSettings();
}
const previewFile = ref<EnhancementPreviewFile>();
const previewLabel = ref(""), decodeError = ref("");
const { url: previewUrl, error: previewError, size: previewSize, loading: loadingPreview, clear: clearPreview, open: preview, reveal: revealPreview } = useEnhancementPreview(previewFile, () => {
  checkPanel();
  if (!fixedFiles) throw Error("工作区不可用");
  return fixedFiles;
});

function checkPanel(background = false) {
  local.signal.throwIfAborted();
  const current = getPersistence?.();
  if (!opened || current?.directory !== opened.directory || current.canvasPath !== opened.canvasPath
    || (!background && !getCanvasActive()) || props.node !== sourceNode || flow.findNode(sourceNode.id) !== sourceNode ||
    props.target !== targetNode || flow.findNode(targetNode.id) !== targetNode || props.file !== sourceFile) throw Error("原片、画布或工作区已切换");
  return current;
}

function stopDispatch() {
  dispatchController?.abort();
  confirmEpoch++;
  notice.value = "已停止派发；已提交的视频继续处理，未派发的报价仍可查看。";
}

function cleanup() {
  local.abort(); probeController?.abort(); dispatchController?.abort(); clearInterval(clock); clearPreview();
  if (dispatching.value) emit("dispatching", false);
  if (confirmationOpen) ElMessageBox.close();
}
function close() { clearPreview(); emit("close"); }
onScopeDispose(cleanup);
watch(getCanvasActive, active => {
  if (!active) {
    probeController?.abort();
    close();
    return;
  }
  if (!props.inline || batchId.value || editingLocked.value) return;
  if (!models.value.length) void loadModels();
  if (!sourceRows.value.length) void loadSources();
  else if (sourceRows.value.some(row => row.selected && !row.metadata)) void loadSources(false);
}, { flush: "sync" });

async function loadModels() {
  loadingModels.value = true;
  error.value = "";
  try {
    checkPanel();
    const catalog = await ai.getVideoUpscaleCatalog(local.signal);
    checkPanel();
    catalogWarnings.value = catalog.warnings;
    models.value = catalog.models.filter(item => item.type === "video" && item.operation === "upscale" && (item.supportsEnhancementPreparation || item.enhancementCapabilities?.unitPricing || item.enhancementCapabilities?.routePricing) && item.enhancementCapabilities);
    if (!model.value) {
      if (selectedModel.value) {
        catalogWarnings.value = [...catalogWarnings.value, "上次选择的模型暂不可用，请刷新目录或手动选择其他模型。"];
        return;
      }
      const picked = models.value.find(item => item.isDefault) ?? models.value.find(item => item.enhancementConfigured && item.enhancementCapabilities?.outputPresets?.length) ?? models.value.find(item => item.enhancementConfigured) ?? models.value.find(item => item.enhancementCapabilities?.outputPresets?.length) ?? models.value[0];
      selectedModel.value = picked ? modelKey(picked) : "";
      setModelOptions();
    } else setModelOptions(true);
  } catch (cause) { if (!local.signal.aborted) error.value = enhancementError(cause); }
  finally { loadingModels.value = false; }
}

const cap = computed(() => model.value?.enhancementCapabilities);
const unitPricing = computed(() => cap.value?.unitPricing);
const routePricing = computed(() => cap.value?.routePricing);
const directPricing = computed(() => hasDirectEnhancementPricing(cap.value));
const submitLabel = computed(() => directPricing.value ? "开始超分" : "准备报价（免费）");
const selectedRows = computed(() => sourceRows.value.filter(row => row.selected));
const availablePresets = computed(() => {
  const pricing = routePricing.value;
  const presets = cap.value?.outputPresets ?? [];
  const capabilities = cap.value;
  if (!capabilities) return [];
  return presets.filter(preset => selectedRows.value.every(row => !row.metadata ||
    ((!pricing || enhancementRouteRate(pricing, row.metadata.metadata, preset.id) !== undefined) &&
      (preset.shortEdge === undefined || enhancementShortEdgeFits(capabilities, row.metadata.metadata, preset.shortEdge)))));
});
const routePriceText = computed(() => {
  const pricing = routePricing.value;
  if (!pricing) return "";
  const rates = selectedRows.value.flatMap(row => row.metadata ? enhancementRouteRate(pricing, row.metadata.metadata, selectedPreset.value) ?? [] : []);
  if (!rates.length) return "按片源和目标档位计费";
  const min = Math.min(...rates), max = Math.max(...rates);
  return `${min === max ? min : min + "–" + max} 元/秒`;
});
const showTimingControls = computed(() => !!cap.value && (cap.value.interpolation.includes("apollo") || cap.value.slowMotion.some(speed => speed > 1) || cap.value.outputSize === "provider" || !!routePricing.value));
const frameRates = computed(() => {
  if (!cap.value) return [];
  const { minFps, maxFps } = cap.value;
  const rates = [24, 30, 60, 90, 120].filter(rate => rate >= minFps && rate <= maxFps);
  return rates.length ? rates : [...new Set([minFps, maxFps])];
});
function frameRateLabel(rate: number) {
  const labels: Record<number, string> = { 24: "标准", 30: "标准", 60: "流畅", 90: "超流畅", 120: "极致流畅" };
  return labels[rate] ? `${labels[rate]}（${rate} fps）` : `${rate} fps`;
}
function changeInterpolation() {
  if (interpolation.value === "none") { slowMotion.value = 1; fps.value = undefined; }
  else if (!frameRates.value.includes(fps.value ?? 0)) fps.value = frameRates.value.includes(30) ? 30 : frameRates.value[0];
  saveSettings();
}
const activePreset = computed(() => cap.value?.outputPresets?.find(preset => preset.id === selectedPreset.value));
const legacyFlash = computed(() => model.value?.providerId === "a7w" && model.value.modelId === "flashvsr");
function saveSettings() {
  if (!props.target.data.videoEnhancementDraft || !model.value) return;
  const row = singleRow.value;
  const size = row?.size || undefined;
  const resolutionLabel = activePreset.value?.label ?? (cap.value?.outputSize === "provider" ? undefined : row?.choices.find(item => sizeKey(item) === size)?.label ?? size);
  props.target.data.videoEnhancementSettings = { model: selectedModel.value, modelLabel: modelLabel(model.value), preset: selectedPreset.value, bitRate: bitRate.value, resolutionLabel, size, audio: audio.value, interpolation: interpolation.value, fps: fps.value, slowMotion: slowMotion.value };
}
function applyPreset() {
  sourceRows.value.forEach(setSizes);
  saveSettings();
}
watch(availablePresets, presets => {
  if (!cap.value?.outputPresets?.length || presets.some(item => item.id === selectedPreset.value)) return;
  selectedPreset.value = presets[0]?.id ?? "";
  applyPreset();
});

function setSizes(row: SourceRow) {
  const cap = model.value?.enhancementCapabilities;
  const source = row.metadata?.metadata;
  const scale = activePreset.value?.scale ?? (legacyFlash.value ? 2 : undefined);
  if (!row.metadata || !cap || !source) { row.choices = []; return; }
  if (scale) row.choices = enhancementSizes(row.metadata, cap, scale);
  else if (cap.outputPresets?.length || cap.outputSize === "provider") row.choices = [{ width: source.width, height: source.height }];
  else {
    row.choices = enhancementResolutionTiers(row.metadata, cap);
    const legacy = initialSettings?.model === selectedModel.value && initialSettings?.size;
    if (!row.choices.length) row.choices = enhancementSizes(row.metadata, cap);
    else if (legacy && row.size === legacy && !row.choices.some(size => sizeKey(size) === legacy)) {
      const previous = enhancementSizes(row.metadata, cap).find(size => sizeKey(size) === legacy);
      if (previous) row.choices.push(previous);
    }
  }
  if (!row.choices.some(size => sizeKey(size) === row.size)) row.size = row.choices[0] ? sizeKey(row.choices[0]) : "";
}
function setModelOptions(restore = false) {
  const capabilities = cap.value;
  if (!capabilities) return;
  if (!restore || !capabilities.audio.includes(audio.value)) audio.value = capabilities.audio.includes("preserve") ? "preserve" : capabilities.audio[0]!;
  if (!restore || !capabilities.interpolation.includes(interpolation.value)) interpolation.value = capabilities.interpolation.includes("none") ? "none" : capabilities.interpolation[0]!;
  if (!restore || !capabilities.slowMotion.includes(slowMotion.value)) slowMotion.value = capabilities.slowMotion[0] ?? 1;
  if (!restore) fps.value = undefined;
  if (!restore || !availablePresets.value.some(preset => preset.id === selectedPreset.value)) selectedPreset.value = availablePresets.value[0]?.id ?? "";
  const range = cap.value?.bitRateRange;
  if (!restore || !range || !Number.isInteger(bitRate.value) || bitRate.value! < range.min || bitRate.value! > range.max) bitRate.value = range?.default;
  applyPreset();
  changeInterpolation();
}
function rowSizes(row: SourceRow) { return row.choices; }
function optionsFor(row: SourceRow): VideoEnhancementOptions | undefined {
  const size = rowSizes(row).find(item => sizeKey(item) === row.size);
  if (!size) return;
  return { width: size.width, height: size.height, ...(activePreset.value ? { outputPreset: activePreset.value.id } : {}), ...(cap.value?.bitRateRange ? { bitRate: bitRate.value } : {}),
    ...(interpolation.value !== "none" && typeof fps.value === "number" ? { fps: fps.value } : {}),
    audio: audio.value, interpolation: interpolation.value, slowMotion: interpolation.value === "none" ? 1 : slowMotion.value };
}
function setPublicSource(row: SourceRow, value: string) {
  row.publicUrl = value.trim();
  enhancementView(row.node).publicSourceDraft = row.publicUrl ? { path: row.source.path, url: row.publicUrl } : undefined;
}
function shouldUploadToTos(row: SourceRow) {
  return model.value?.providerId === "starcubeTopaz" && cap.value?.requiresPublicSourceUrl && row.selected && !!row.metadata
    && !row.publicUrl && !row.metadata.hasPublicSource && (tosConfigured.value ?? row.metadata.canUploadToTos) === true;
}
function rowIssue(row: SourceRow) {
  const cap = model.value?.enhancementCapabilities;
  if (!row.metadata || !cap) return "";
  if (routePricing.value && !availablePresets.value.length) return "当前片源没有此模型支持的更高分辨率";
  if (cap.requiresPublicSourceUrl && row.selected) {
    if (!row.publicUrl && !row.metadata.hasPublicSource && !shouldUploadToTos(row)) {
      return model.value?.providerId === "starcubeTopaz" && openMediaModelSettings ? "请填写原片直链，或在「设置 → 媒体模型」中配置火山引擎 TOS。" : "请填写与画布原片相同的公网视频直链。";
    }
    if (row.publicUrl) {
      let address: URL;
      try { address = new URL(row.publicUrl); } catch { return "请输入完整的 http 或 https 视频直链。"; }
      if (!["http:", "https:"].includes(address.protocol) || !address.hostname || address.username || address.password || address.hash) return "请输入可公开访问的视频直链。";
    }
  }
  if (cap.bitRateRange && (!Number.isInteger(bitRate.value) || bitRate.value! < cap.bitRateRange.min || bitRate.value! > cap.bitRateRange.max)) return `输出码率须为 ${cap.bitRateRange.min}–${cap.bitRateRange.max} 的整数`;
  if ((legacyFlash.value || model.value?.modelId === "flashvsr") && row.metadata.metadata.mimeType !== "video/mp4") return "FlashVSR 需要 MP4 视频，请先转换格式。";
  const options = optionsFor(row);
  return options ? enhancementOptionsIssue(row.metadata, options, cap) : "没有符合模型限制和原始比例的放大尺寸";
}

async function loadSources(refresh?: boolean) {
  probeController?.abort();
  const controller = probeController = new AbortController();
  probing.value = true;
  try {
    const current = checkPanel();
    if (refresh !== false) {
      const previous = sourceRows.value;
      const nodes = mode.value === "single" ? [props.node] : [props.node, ...flow.getNodes.value.filter(node => node !== props.node)];
      sourceRows.value = nodes.flatMap(node => {
        const source = videoSource(node);
        if (!source || (node.data as VideoEnhancementData).videoEnhancementAttempt && !enhancementReady(node)) return [];
        const before = previous.find(row => row.node === node);
        const draft = enhancementView(node).publicSourceDraft;
        return [shallowReactive<SourceRow>({ node, source, label: String(node.data.label || (node === props.node ? "当前视频" : "视频")),
          selected: before?.selected ?? node === props.node, size: before?.size ?? (node === props.node ? initialSettings?.size ?? "" : ""), choices: [],
          sourceTaskId: node.data.videoEnhancementResult?.taskId ?? node.data.mediaTask?.taskId,
          publicUrl: draft?.path === source.path ? draft.url : "" })];
      });
    }
    if (!sourceRows.value.length) notice.value = "当前画布没有符合条件的视频输出。";
    const queue = sourceRows.value.filter(row => row.selected && !row.metadata);
    for (const row of queue) row.error = undefined;
    const probe = async () => {
      while (!controller.signal.aborted && queue.length) {
        const row = queue.shift()!;
        try {
          const origin = row.sourceTaskId ? { taskId: row.sourceTaskId, nodeId: row.node.id, canvasPath: current.canvasPath } : undefined;
          const metadata = await ai.inspectEnhancement(current.directory, row.source.path, controller.signal, origin);
          controller.signal.throwIfAborted(); checkPanel();
          if (flow.findNode(row.node.id) !== row.node || !sameSource(row.node, row.source.path, row.source.mimeType)) throw Error("源视频节点已变化，请重新读取");
          if (metadata.path !== row.source.path) throw Error("探测文件与画布输出路径不一致");
          row.metadata = metadata;
          setSizes(row);
        } catch (cause) { if (!controller.signal.aborted && !local.signal.aborted) row.error = enhancementError(cause); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(2, queue.length) }, probe));
  } catch (cause) { if (!local.signal.aborted) error.value = enhancementError(cause); }
  finally { if (probeController === controller) { probing.value = false; saveSettings(); } }
}

const checkedSources = computed(() => sourceRows.value.filter(row => mode.value === "single" || row.selected));
const canPrepare = computed(() => !editingLocked.value && !probing.value && model.value?.enhancementConfigured === true
  && checkedSources.value.length > 0 && checkedSources.value.every(row => row.metadata && optionsFor(row) && !rowIssue(row))
  && Number.isInteger(concurrency.value) && concurrency.value >= 1 && concurrency.value <= 8);

function ownBatchNodes() {
  return flow.getNodes.value.filter(node => {
    const data: VideoEnhancementData = node.data, attempt = data.videoEnhancementAttempt;
    return data.videoEnhancementBatch?.parentId === props.node.id && attempt?.owner.nodeId === node.id
      && attempt.owner.canvasPath === opened?.canvasPath && attempt.request.directory === opened?.directory;
  });
}
const batches = computed(() => {
  const items = new Map<string, { id: string; label: string }>();
  for (const node of ownBatchNodes()) {
    const batch = (node.data as VideoEnhancementData).videoEnhancementBatch!;
    if (!items.has(batch.id)) items.set(batch.id, { id: batch.id, label: `${(node.data as VideoEnhancementData).videoEnhancementAttempt!.label} · ${items.size + 1} 组` });
  }
  return [...items.values()].reverse();
});
const batchNodes = computed(() => ownBatchNodes().filter(node => (node.data as VideoEnhancementData).videoEnhancementBatch?.id === batchId.value)
  .sort((a, b) => a.data.videoEnhancementBatch.order - b.data.videoEnhancementBatch.order));
const anchor = computed(() => batchNodes.value.find(node => (node.data as VideoEnhancementData).videoEnhancementPlan));
const directBatch = computed(() => batchNodes.value.some(node => node.data.videoEnhancementAttempt?.direct));
const plan = computed(() => (anchor.value?.data as VideoEnhancementData | undefined)?.videoEnhancementPlan);
const jobRows = computed(() => batchNodes.value.map(node => {
  const data: VideoEnhancementData = node.data, attempt = data.videoEnhancementAttempt!;
  return { node, id: attempt.owner.taskId, data, attempt, snapshot: data.videoEnhancementSnapshot, view: enhancementView(node) };
}));
type Job = typeof jobRows.value[number];
const confirmable = computed(() => plan.value ? jobRows.value.filter(job => (plan.value!.selected ?? selectedQuotes.value).includes(job.id) && canSubmit(job)) : []);
watch(jobRows, (jobs, previous) => {
  if (plan.value?.selected) return;
  const previouslyPrepared = new Set(previous?.filter(job => job.snapshot?.state === "prepared").map(job => job.id));
  const newQuotes = jobs.filter(job => job.snapshot?.state === "prepared" && !previouslyPrepared.has(job.id)).map(job => job.id);
  if (newQuotes.length) selectedQuotes.value = [...new Set([...selectedQuotes.value, ...newQuotes])];
});

function assertSource(attempt: VideoEnhancementAttempt, sourceNode?: GraphNode) {
  const { sourceNodeId, source } = attempt.request.enhancement;
  const node = flow.findNode(sourceNodeId);
  if (sourceNode && node !== sourceNode || !sameSource(node, attempt.source.path, source.mimeType)) throw Error("源视频已变化，原报价不能提交");
}

function restoreBatch() {
  probeController?.abort();
  previewFile.value = undefined;
  selectedQuotes.value = plan.value?.selected ?? jobRows.value.filter(job => job.snapshot?.state === "prepared").map(job => job.id);
  if (!batchId.value) void loadSources();
}
function handlePanelCommand(command: string) {
  if (command === "mode") changeMode(mode.value === "single" ? "batch" : "single");
  if (command === "source") void loadSources(true);
  if (command === "models") void loadModels();
}
function changeMode(value: typeof mode.value) { error.value = notice.value = ""; mode.value = value; batchId.value = ""; sourceRows.value = []; if (!models.value.length) void loadModels(); restoreBatch(); }

async function prepare() {
  if (!canPrepare.value || !model.value) return;
  const controller = dispatchController = new AbortController();
  const signal = controller.signal;
  preparing.value = true;
  error.value = notice.value = "";
  try {
    const context = checkPanel(), chosenModel = model.value, id = crypto.randomUUID();
    if (!flow.nodeTypes?.value?.[videoEnhancementNodeType]) throw Error("请先启用视频节点插件");
    const frozen = checkedSources.value.map((row, order) => {
      const nodeId = props.target.data.videoEnhancementDraft && !props.target.data.videoEnhancementAttempt && row.node === props.node ? props.target.id : crypto.randomUUID();
      const source = JSON.parse(JSON.stringify(row.metadata)) as EnhancementVideoSource;
      const attempt: VideoEnhancementAttempt = { owner: { taskId: crypto.randomUUID(), nodeId, canvasPath: context.canvasPath }, source, direct: directPricing.value, ...(unitPricing.value ? { unitPricing: { ...unitPricing.value, pointsPerSecond: activePreset.value?.pointsPerSecond ?? unitPricing.value.pointsPerSecond } } : {}),
        label: row.label, modelLabel: `${chosenModel.providerLabel} · ${chosenModel.label}`, request: { directory: context.directory, outputDirectory: `assets/${nodeId}`,
          operation: "upscale", providerId: chosenModel.providerId, modelId: chosenModel.modelId, prompt: "视频超分",
          enhancement: { source: row.source, sourceNodeId: row.node.id, sourceHandleId: "video", sourceSha256: source.metadata.sha256,
            ...(cap.value?.requiresPublicSourceUrl ? (row.publicUrl ? { publicSourceUrl: row.publicUrl } : shouldUploadToTos(row) ? { uploadToTos: true } : { sourceTaskId: row.sourceTaskId }) : {}), options: optionsFor(row)! } } };
      assertSource(attempt, row.node);
      return { row, order, nodeId, attempt };
    });
    const batchPlan = { taskIds: frozen.map(item => item.attempt.owner.taskId), concurrency: mode.value === "single" ? 1 : concurrency.value };
    await batchHistory(async () => {
      signal.throwIfAborted();
      checkPanel(true);
      const positions = flow.getNodes.value.map(enhancementBounds);
      for (const { row, order, nodeId, attempt } of frozen) {
        const data = { label: `${row.label} · 视频超分`, videoEnhancementAttempt: attempt,
          videoEnhancementBatch: { id, parentId: props.node.id, order }, ...(order === 0 ? { videoEnhancementPlan: batchPlan } : {}) };
        if (nodeId === props.target.id) {
          if (!props.target.data.videoEnhancementDraft || props.target.data.videoEnhancementAttempt) throw Error("超分节点已关联其他任务");
          Object.assign(props.target.data, data);
          delete props.target.data.videoEnhancementDraft;
          continue;
        }
        const position = nextEnhancementPosition(row.node, positions);
        positions.push({ ...position, ...enhancementNodeFootprint });
        flow.addNodes({ id: nodeId, type: videoEnhancementNodeType, position, data });
        flow.addEdges({ id: crypto.randomUUID(), source: row.node.id, sourceHandle: "video", target: nodeId, targetHandle: "derivedFrom" });
      }
    });
    checkPanel(true);
    batchId.value = id;
    selectedQuotes.value = [];
    await context.save(local.signal);
    checkPanel(true);
    const queue = [...frozen];
    const prepareNext = async () => {
      while (!signal.aborted && queue.length) {
        const { row, nodeId, attempt } = queue.shift()!;
        const node = flow.findNode(nodeId);
        if (!node) continue;
        try {
          while (!signal.aborted && (enhancementView(node).busy || attempt.direct && frozen.length > 1 && usedSlots.value >= batchPlan.concurrency)) {
            checkPanel(true);
            if (flow.findNode(nodeId) !== node) break;
            await new Promise<void>(resolve => setTimeout(resolve, 250));
          }
          if (signal.aborted) return;
          await tasks.act(node, attempt.direct ? "start" : "prepare", signal, () => {
            checkPanel(true);
            if (node.data.videoEnhancementAttempt?.owner.taskId !== attempt.owner.taskId || node.data.videoEnhancementBatch?.id !== id) throw Error("超分任务已被替换");
            assertSource(attempt, row.node);
          });
        }
        catch (cause) { if (!signal.aborted) error.value = enhancementError(cause); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(batchPlan.concurrency, queue.length) }, prepareNext));
  } catch (cause) { if (!signal.aborted && !local.signal.aborted) error.value = enhancementError(cause); }
  finally { preparing.value = false; }
}

function submitIssue(job: Job, timestamp: number) {
  const snapshot = job.data.videoEnhancementSnapshot, quote = snapshot?.preparation;
  if (job.data.videoEnhancementIntent) return "原任务操作结果待核对";
  if (job.view.missing) return "未找到原任务记录";
  if (job.view.error) return job.view.error;
  if (!job.view.queried) return "原任务状态待核对";
  if (snapshot?.state !== "prepared" || !quote?.cost || (!quote.seconds && quote.outputSize !== "provider") || !quote.validUntil) return "原报价已不可提交";
  if (quote.validUntil <= timestamp) return "原报价已过期";
  try { tasks.capture(job.node); assertSource(job.attempt); } catch (cause) { return enhancementError(cause); }
  return "";
}
function canSubmit(job: Job) {
  return !job.view.busy && !submitIssue(job, now.value);
}
function canAbandon(job: Job) {
  return !["failed", "succeeded", "cancelled"].includes(job.snapshot?.state ?? "");
}
function jobIssue(job: Job) {
  const reason = job.view.error || job.snapshot?.result?.message || job.data.videoEnhancementIssue;
  if (reason) return reason;
  if (job.snapshot?.state === "prepared") {
    if ((job.snapshot.preparation?.validUntil ?? 0) <= now.value) return "报价已过期，请放弃后重新准备。";
    try { assertSource(job.attempt); } catch (cause) { return enhancementError(cause); }
    if (job.data.videoEnhancementIntent) return "请核对这条原任务，或明确放弃；不会自动再次提交。";
  }
  if (job.view.missing && !job.data.videoEnhancementPreparing) return "该视频尚未发出准备请求，可放弃此条后新建报价。";
  if (job.view.missing) return "尚未找到同一任务记录。可再查询原任务，或明确放弃。";
  return "";
}
function quoteText(quote: NonNullable<EnhancementTaskSnapshot["preparation"]>) {
  const range = (item: { min: number; max: number }) => item.min === item.max ? String(item.min) : `${item.min}–${item.max}`;
  if (!quote.cost) return "";
  return `${quote.outputSize === "provider" ? "平台参考价" : "预计"} ${range(quote.cost)} ${quote.cost.unit}${quote.seconds ? ` · ${range(quote.seconds)} 秒` : ""}`;
}
function resultSize(snapshot?: EnhancementTaskSnapshot) {
  const output = snapshot?.state === "succeeded" ? snapshot.result?.data?.[0] : undefined;
  return output?.width && output.height ? sizeKey({ width: output.width, height: output.height }) : "";
}
const usedSlots = computed(() => flow.getNodes.value.filter(node => enhancementOccupiesSlot(node, opened)).length);

function confirmedQuote(job: Job) {
  return JSON.stringify([job.attempt, job.data.videoEnhancementSnapshot?.preparation]);
}

async function confirmQueue() {
  if (!plan.value || !anchor.value) {
    error.value = "批次计划已缺失，请撤销移除计划节点的操作，或明确放弃剩余待处理任务后新建报价。";
    return;
  }
  if (!confirmable.value.length || editingLocked.value) return;
  const context = checkPanel(), frozen = plan.value, parent = anchor.value;
  const chosen = confirmable.value.map(job => ({ job, quote: confirmedQuote(job) }));
  const existing = frozen.selected;
  const id = batchId.value;
  const title = existing ? "继续派发已确认的超分任务？" : "确认按这些报价提交？";
  const message = chosen.map(({ job }) => {
    const quote = job.snapshot!.preparation!;
    const size = quote.outputSize === "provider" ? "平台决定尺寸" : sizeKey(job.attempt.request.enhancement.options);
    return `${job.attempt.label} · ${size} · ${quoteText(quote)}`;
  }).join("\n");
  const epoch = ++confirmEpoch;
  let controller: AbortController | undefined;
  confirming.value = true;
  error.value = notice.value = "";
  try {
    await confirm(message, title, "确认提交");
    function checkBatch() {
      checkPanel(runningQueue.value);
      if (epoch !== confirmEpoch || id !== batchId.value || parent !== anchor.value) throw Error("已确认批次发生变化");
    }
    function currentJob({ job: original }: typeof chosen[number]) {
      return jobRows.value.find(job => job.id === original.id && job.node === original.node);
    }
    function revalidate(confirmed: typeof chosen[number], job: Job) {
      return submitIssue(job, Date.now()) || (confirmedQuote(job) === confirmed.quote ? "" : "原报价或准备请求已变化");
    }
    checkBatch();
    if (frozen !== plan.value) throw Error("所选批次已变化，请重新确认");
    controller = dispatchController = new AbortController();
    const signal = controller.signal;
    runningQueue.value = true;
    confirming.value = false;
    let confirmedPlan = frozen;
    if (!existing) {
      const data: VideoEnhancementData = parent.data;
      const selected = chosen.map(({ job }) => job.id);
      data.videoEnhancementPlan = { ...frozen, selected };
      confirmedPlan = data.videoEnhancementPlan;
      try { await context.save(local.signal); }
      catch (cause) {
        const active = getPersistence?.();
        if (flow.findNode(parent.id) === parent && active?.directory === context.directory && active.canvasPath === context.canvasPath && data.videoEnhancementPlan?.selected?.join() === selected.join()) {
          data.videoEnhancementPlan = frozen;
        }
        throw cause;
      }
    }
    checkBatch();
    const queue = [...chosen];
    const skipped: string[] = [];
    while (queue.length) {
      checkBatch(); signal.throwIfAborted();
      if (plan.value !== confirmedPlan) throw Error("已确认批次发生变化");
      const confirmed = queue[0]!;
      const job = currentJob(confirmed);
      if (job?.view.busy) {
        await new Promise<void>(resolve => setTimeout(resolve, 100));
        continue;
      }
      const issue = job ? revalidate(confirmed, job) : "结果节点已移除或替换";
      if (!job || issue) {
        skipped.push(`${confirmed.job.attempt.label}（${issue}）`);
        notice.value = `本轮暂未派发 ${skipped.join("；")}`;
        queue.shift();
        continue;
      }
      if (usedSlots.value >= frozen.concurrency) {
        await new Promise<void>(resolve => setTimeout(resolve, 650));
        continue;
      }
      queue.shift();
      const taskId = job.id;
      const sourceNode = flow.findNode(job.attempt.request.enhancement.sourceNodeId);
      // act claims the slot synchronously before its first await; the observed task, not this promise, releases it.
      void tasks.act(job.node, "submit", signal, () => {
        checkBatch(); signal.throwIfAborted();
        if (plan.value !== confirmedPlan || !confirmedPlan.selected?.includes(taskId) || !currentJob(confirmed)) throw Error("已确认批次发生变化");
        if (confirmedQuote(job) !== confirmed.quote) throw Error("原报价或准备请求已变化");
        assertSource(job.attempt, sourceNode);
      }).catch(cause => { if (!signal.aborted && !local.signal.aborted) error.value = enhancementError(cause); });
    }
    // Do not block panel cleanup on a response from an already invoked submit.
    while (!signal.aborted && chosen.some(({ job }) => job.view.busy && job.data.videoEnhancementIntent === "submit")) {
      await new Promise<void>(resolve => setTimeout(resolve, 200));
    }
    if (!signal.aborted && !skipped.length) notice.value = "本轮派发结束，可在结果节点查看各条任务状态。";
  } catch (cause) {
    if (!local.signal.aborted && !controller?.signal.aborted && cause !== "cancel" && cause !== "close") error.value = enhancementError(cause);
  } finally { confirming.value = runningQueue.value = false; }
}

async function confirm(message: string, title: string, confirmButtonText: string) {
  if (confirmationOpen) throw Error("请先处理现有确认框");
  confirmationOpen = true;
  try { await ElMessageBox.confirm(message, title, { confirmButtonText, cancelButtonText: "返回", customStyle: { whiteSpace: "pre-line" } }); }
  finally { confirmationOpen = false; }
}

async function jobAction(job: Job, action: "read" | "resume" | "abandon") {
  try {
    checkPanel();
    if (action === "abandon") {
      await confirm("放弃后停止本地追踪并释放该任务占用的本地并发名额。供应商的处理可能继续，也不会自动退还额度。", "放弃原超分任务？", "放弃任务");
      checkPanel();
    }
    await tasks.act(job.node, action, local.signal, checkPanel);
  } catch (cause) { if (!local.signal.aborted && cause !== "cancel" && cause !== "close") error.value = enhancementError(cause); }
}
function openPreview(source: EnhancementVideoSource, label: string) {
  decodeError.value = "";
  previewLabel.value = label;
  previewFile.value = { path: source.path, mimeType: source.metadata.mimeType, sha256: source.metadata.sha256 };
  void preview();
}
function openResult(job: Job) {
  checkPanel();
  const result = job.data.videoEnhancementResult;
  if (!result || !enhancementReady(job.node)) return;
  decodeError.value = "";
  previewLabel.value = "已保存结果";
  previewFile.value = { path: result.path, mimeType: result.mimeType };
  void preview();
}
function selectResult(job: Job) {
  checkPanel();
  if (flow.findNode(job.node.id) !== job.node || !enhancementReady(job.node)) return;
  flow.removeSelectedElements(); flow.addSelectedNodes([job.node]);
  void flow.fitView({ nodes: [job.node.id], padding: 0.25, maxZoom: 1, duration: 180 });
  close();
}

if (props.target.data.videoEnhancementBatch) { batchId.value = props.target.data.videoEnhancementBatch.id; restoreBatch(); }
else { void loadSources(); void loadModels(); }
</script>

<style scoped lang="scss">
.enhancementPanel { display: grid; gap: 14px; max-height: 72vh; overflow: auto; padding: 2px; color: var(--el-text-color-primary); }
.enhancementPanel p { margin: 0; line-height: 1.5; overflow-wrap: anywhere; }

.panelHeader, .modeRow, .buttonRow, .rowHeading, .sampleRow { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.panelHeader, .rowHeading { justify-content: space-between; }
.modeRow .el-button, .buttonRow .el-button, .rowHeading .el-button { margin-left: 0; }
.quiet { color: var(--el-text-color-secondary); }
.error { color: var(--el-color-danger); }
.setupPane, section, .rowList { display: grid; min-width: 0; gap: 10px; }
.settings { min-width: 0; margin: 0; border: 1px solid var(--el-border-color); border-radius: var(--el-border-radius-base); display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr)); gap: 10px; }
.settings label, .dimensionControl { display: grid; gap: 5px; min-width: 0; }
.dimensionControl { max-width: 240px; }
.modeRow label { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.enhancementPanel select, .enhancementPanel input:not([type="checkbox"]) {
  min-width: 0; max-width: 100%; border: 1px solid var(--el-border-color); background: var(--el-fill-color-blank);
  color: var(--el-text-color-primary); border-radius: var(--el-border-radius-base); padding: 6px 8px;
}
.enhancementPanel select:focus-visible, .enhancementPanel input:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
.modelSelect, .modelSelectValue { white-space: nowrap; text-overflow: ellipsis; }
@supports (appearance: base-select) {
  .modelSelectValue { display: block; flex: 1; min-width: 0; overflow: hidden; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: start; }
  .modelSelect::picker-icon { flex-shrink: 0; }
}
.taskRow, .previewPane { min-width: 0; display: grid; gap: 6px; padding: 10px; border: 1px solid var(--el-border-color); border-radius: var(--el-border-radius-base); }
.checkLine { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.rowHeading strong { overflow-wrap: anywhere; }
.quote { color: var(--el-color-primary); }
.previewPane video { display: block; width: 100%; max-height: 32vh; background: #000; }
progress { width: min(100%, 200px); accent-color: var(--el-color-primary); }
/* Inline controls belong to the selected media node and are outside its preview bounds. */
.enhancementPanel.inlineSetup {
  box-sizing: border-box; width: 100%; padding: 12px 14px 10px; gap: 10px;
  max-height: none; overflow: visible; text-align: left; font-size: 12px;
  border: 1px solid var(--el-border-color-light); border-radius: 12px;
  background: var(--el-bg-color-overlay); box-shadow: 0 5px 18px rgb(0 0 0 / 16%);
}
.hdHeader, .hdFooter, .hdPrice, .hdRange { display: flex; align-items: center; gap: 8px; }
.hdHeader { justify-content: space-between; min-height: 22px; }
.hdHeader strong { font-size: 13px; font-weight: 600; }
.hdMore, .hdSubmit { cursor: pointer; font: inherit; border: 0; }
.hdMore { width: 26px; height: 22px; border-radius: 6px; background: transparent; color: var(--el-text-color-secondary); font-weight: bold; }
.hdMore:hover { background: var(--el-fill-color); }
.inlineSetup .setupPane { gap: 8px; }
.inlineSetup .settings { padding: 0; border: 0; display: grid; grid-template-columns: 1fr; gap: 7px; }
.inlineSetup .hdDimensions, .inlineSetup .settings label, .inlineSetup .dimensionControl { display: grid; grid-template-columns: minmax(74px, 28%) minmax(0, 1fr); align-items: center; gap: 12px; max-width: none; }
.inlineSetup select, .inlineSetup input[type="number"] { box-sizing: border-box; width: 100%; height: 32px; font: inherit; background: transparent; border-radius: 8px; }
.inlineSetup select option { color: var(--el-text-color-primary); background: var(--el-bg-color-overlay); }
.inlineSetup input[type="range"] { flex: 1; min-width: 0; padding: 0; margin: 0; height: 20px; border: 0; background: transparent; accent-color: var(--el-text-color-primary); }
.hdSegments { display: flex; gap: 4px; min-width: 0; }
.hdSegments button { min-width: 0; flex: 1; padding: 0 2px; min-height: 32px; font: inherit; font-size: 11px; border-radius: 7px; border: 1px solid var(--el-border-color); background: transparent; color: inherit; cursor: pointer; }
.hdSegments button[aria-pressed="true"] { background: var(--el-fill-color-dark); }
.hdRange output { min-width: 2ch; text-align: right; color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
.inlineSetup .rowList { gap: 4px; }
.inlineSetup .taskRow { padding: 0; border: 0; gap: 4px; }
.inlineSetup .setupPane:has(.settings) .rowList:not(:has(.error, .dimensionControl, .publicSource, .rowHeading, [role="status"])) { display: none; }
.publicSource, .publicSource label { display: grid; gap: 4px; min-width: 0; }
.publicSource .el-button { justify-self: start; }
.hdFooter { justify-content: flex-end; }
.hdPrice { flex: 1; justify-content: space-between; font-variant-numeric: tabular-nums; }
.hdPrice small { font-size: 11px; color: var(--el-text-color-secondary); }
.hdPrice b { font-size: 12px; font-weight: 500; }
.hdSubmit { display: grid; place-items: center; flex: 0 0 32px; height: 32px; border-radius: 11px; background: var(--el-text-color-primary); color: var(--el-bg-color); }
.hdSubmit:disabled { opacity: .45; cursor: default; }
.inlineSetup button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 2px; }
</style>
