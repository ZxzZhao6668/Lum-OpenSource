<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :bottomWidth="660"
    :style="{ width: `${nodeWidth}px` }">
    <template #top>
      <el-card class="mediaToolbar" shadow="never" :bodyStyle="{ padding: '6px', display: 'flex', alignItems: 'center' }">
        <el-button :icon="IconTransfer" text :disabled="busy || connected" @click="fileInput?.click()">替换视频</el-button>
        <el-button :icon="IconMaximize" text :disabled="!player?.ready" @click="player?.enterFullscreen()">全屏</el-button>
        <el-button v-if="isShortDrama" :icon="IconFileText" text :loading="readingDrama" :disabled="busy || (!dramaDraft && !savedDramaMatches)" @click="openDramaReview">核对拆解</el-button>
        <el-button v-else :icon="IconFileText" text :disabled="!lastResultMatches" @click="reportVisible = true">查看结果</el-button>
      </el-card>
    </template>
    <div class="analysisContent">
      <div class="videoArea nodrag nopan nowheel" @pointerdown.stop @dblclick.stop>
        <videoPlayer v-if="previewUrl" ref="player" :src="previewUrl" label="拉片视频" @loadedmetadata="readMetadata" />
        <el-button v-else class="uploadButton" text :loading="uploading" :disabled="busy || connected" @click="fileInput?.click()">
          <icon-upload :size="40" stroke="1.5" aria-hidden="true" />
          <span>{{ connected ? '等待上游视频' : '选择视频' }}</span>
        </el-button>
        <input ref="fileInput" class="fileInput" type="file" accept="video/*,.mkv,.mov,.avi,.m4v,.ts" aria-label="选择视频" :disabled="busy || connected" @change="uploadVideo" />
      </div>
      <div v-if="metadata.width" class="sourceInfo">
        <span>{{ formatDuration(metadata.duration) }}</span>
        <span>{{ metadata.width }} × {{ metadata.height }}</span>
      </div>
      <p v-if="previewFailed" class="statusText">当前格式无法预览，仍可尝试本地处理</p>
      <div v-if="processing" class="progressArea" role="status" aria-live="polite">
        <el-progress :percentage="progress" :strokeWidth="4" :showText="false" />
        <p class="statusText">{{ cancelling ? '正在取消…' : progressLabel }} · {{ progress }}%</p>
      </div>
      <div v-else-if="isShortDrama && (dramaDraft || savedDramaMatches)" class="resultSummary">
        <span v-if="dramaDraft">{{ dramaDraft.scenes.reduce((count, scene) => count + scene.shots.length, 0) }} 个镜头</span>
        <span v-if="savedDramaMatches">已有保存记录</span>
      </div>
      <div v-else-if="!isShortDrama && lastResultMatches" class="resultSummary">
        <span>{{ lastResult!.scenes.length }} 个镜头<span v-if="lastResult!.audio"> · 原音轨</span></span>
      </div>
      <p v-if="errorMessage" class="errorMessage nodrag nopan nowheel" role="alert">{{ errorMessage }}</p>
      <p v-else-if="!isShortDrama && lastResultMatches && lastResult?.ai?.sceneError" class="warningMessage">{{ lastResult.ai.sceneError }}</p>
      <p v-else-if="!isShortDrama && lastResultMatches && lastResult?.ai?.overviewError" class="warningMessage">逐镜头分析已保存，整段归纳未完成：{{ lastResult.ai.overviewError }}</p>
      <p v-else-if="!isShortDrama && lastResultMatches && lastResult?.warning" class="warningMessage">{{ lastResult.warning }}</p>
    </div>
    <template #bottom>
      <el-card class="promptCard nodrag nopan nowheel" shadow="never" :bodyStyle="{ padding: '14px 16px 12px' }" @pointerdown.stop @dblclick.stop>
        <el-radio-group v-model="settings.mode" class="modeSelector" size="small" :disabled="busy" aria-label="拉片模式">
          <el-radio-button value="standard">常规拉片</el-radio-button>
          <el-radio-button value="shortDrama">短剧拆解</el-radio-button>
        </el-radio-group>
        <div class="promptHeader">
          <div v-if="isShortDrama" class="subtitleSelection">
            <el-button :icon="IconUpload" size="small" :disabled="busy" @click="subtitleInput?.click()">{{ subtitleSource ? '替换字幕' : '导入字幕' }}</el-button>
            <span v-if="subtitleSource" class="subtitleFileName" :title="subtitleSource.name">{{ subtitleSource.name }}</span>
            <span v-else>SRT / VTT</span>
            <input ref="subtitleInput" hidden type="file" accept=".srt,.vtt" aria-label="导入字幕" :disabled="busy" @change="uploadSubtitle" />
          </div>
          <div v-else class="dimensionOptions">
            <el-checkbox v-model="settings.frames" :disabled="busy" title="每个镜头提取一张关键帧"><icon-photo :size="15" />分镜</el-checkbox>
            <el-checkbox v-model="settings.clips" :disabled="busy" title="按镜头边界切割视频片段"><icon-movie :size="15" />动态</el-checkbox>
            <el-checkbox v-model="settings.audio" :disabled="busy" title="保留完整原声，包含人声、音乐和环境声"><icon-wave-sine :size="15" />原音轨</el-checkbox>
          </div>
          <el-popover placement="top-end" :width="300" trigger="click">
            <template #reference><el-button :icon="IconAdjustmentsHorizontal" text size="small">检测设置</el-button></template>
            <div class="settingsFields nodrag nopan nowheel" @pointerdown.stop @dblclick.stop>
              <label class="settingRow"><span>检测算法</span><el-select v-model="settings.method" :disabled="busy" aria-label="检测算法"><el-option value="adaptive" label="自适应变化" /><el-option value="content" label="固定变化阈值" /></el-select></label>
              <label class="settingRow"><span>切镜阈值</span><el-input-number v-model="settings.threshold" :min="0.1" :max="255" :step="settings.method === 'adaptive' ? 0.1 : 1" controlsPosition="right" :disabled="busy" aria-label="切镜阈值" /></label>
              <label class="settingRow"><span>最短镜头（秒）</span><el-input-number v-model="settings.minSceneSeconds" :min="0" :max="60" :step="0.1" controlsPosition="right" :disabled="busy" aria-label="最短镜头秒数" /></label>
              <p class="settingHint">阈值越低，检测越敏感。<template v-if="!isShortDrama">分镜提取关键帧，动态导出视频片段。</template></p>
            </div>
          </el-popover>
        </div>
        <p v-if="isShortDrama" class="localHint">按视频切镜对齐原字幕，核对关键帧、场次和对白后保存到工作区。</p>
        <template v-else-if="settings.aiEnabled">
          <promptInput v-model="focusModel" v-model:text="settings.focus" :references="[]" placeholder="填写分析重点，例如：镜头如何推动叙事、节奏如何变化…" />
          <div class="promptHint"><span>逐镜头观察，再归纳叙事、节奏与剪辑 · 模型需支持图片理解</span><span :class="{ overLimit: settings.focus.length > 2000 }">{{ settings.focus.length }}/2000</span></div>
        </template>
        <p v-else class="localHint">本地检测分镜、提取关键帧与原音轨，结果直接生成到画布。</p>
        <div class="promptFooter">
          <el-select v-if="!isShortDrama && settings.aiEnabled" :modelValue="selectedModel ? settings.aiModel : ''" class="modelSelect" :loading="modelsLoading" :disabled="busy" filterable placeholder="选择语言模型" aria-label="拉片语言模型" noDataText="请先在设置中添加模型" placement="top-start" @update:modelValue="settings.aiModel = $event" @visible-change="visible => visible && loadModels()">
            <template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template>
            <template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template>
            <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
              <el-option v-for="item in provider.models" :key="item.modelId" :value="JSON.stringify([item.providerId, item.modelId])" :label="item.label">
                <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" />
              </el-option>
            </el-option-group>
          </el-select>
          <span v-else class="localLabel"><icon-scissors :size="17" />本地分析</span>
          <codexThinking v-if="!isShortDrama && settings.aiEnabled" v-model="settings.thinkingLevel" :model="selectedModel" :disabled="busy" />
          <div class="promptActions">
            <el-switch v-if="!isShortDrama" v-model="settings.aiEnabled" :disabled="busy" activeText="AI 辅助" aria-label="AI 辅助拉片" />
            <el-button v-if="processing" :icon="IconPlayerStop" :disabled="cancelling" @click="cancel">{{ cancelling ? '正在取消' : '取消' }}</el-button>
            <el-button v-else-if="isShortDrama" class="sendButton" :icon="IconArrowUp" :disabled="busy || !source || !subtitleSource" @click="run">生成拆解草稿</el-button>
            <template v-else>
              <el-button v-if="settings.aiEnabled && lastResultMatches" :icon="IconSparkles" text :disabled="busy || !selectedModel || settings.focus.length > 2000" @click="runAi">{{ canResume ? lastResult?.ai?.sceneError ? '继续未完成镜头' : '重试归纳' : lastResult?.ai ? '重新分析' : '补充分析' }}</el-button>
              <el-button class="sendButton" :icon="IconArrowUp" :disabled="busy || !source || !hasDimensions || (settings.aiEnabled && (!selectedModel || settings.focus.length > 2000))" @click="run">{{ lastResultMatches ? '重新拉片' : '开始拉片' }}</el-button>
            </template>
          </div>
        </div>
        <p v-if="!isShortDrama && settings.aiEnabled && modelError" class="errorMessage" role="alert">{{ modelError }}</p>
      </el-card>
    </template>
  </nodeSkeleton>
  <analysisReport v-if="lastResultMatches && lastResult" v-model="reportVisible" :result="lastResult" :busy="busy" @transfer="transferShots" />
  <shortDramaReview v-if="dramaDraft" v-model="dramaVisible" :draft="dramaDraft" :saving="savingDrama" :error="dramaError" :downloadUrl="dramaDownloadUrl" @save="saveDrama" />
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { IconMovie, IconPhoto, IconUpload, IconWaveSine, IconScissors, IconAdjustmentsHorizontal, IconSparkles, IconTransfer, IconMaximize, IconFileText, IconArrowUp, IconPlayerStop } from "@tabler/icons-vue";
import { ElMessage, ElSelect, ElOption, ElOptionGroup, ElButton, ElCard, ElCheckbox, ElPopover, ElInputNumber, ElSwitch, ElProgress, ElRadioButton, ElRadioGroup } from "element-plus";
import {
  getTargetValues, isNodeOutput, nodeSkeleton, useNode, useNodeInputs, uploadNodeFile,
  type NodeHandle, type NodeMediaValue, type WorkspaceFiles, type NodeAiModel, type BrowserFfmpegFactory,
} from "@lum/nodes-scaffold/runtime";
import { addGroupedNodes, useNodeCaller } from "@lum/node-shared/canvasBatch";
import { useVueFlow } from "@vue-flow/core";
import { analysisPath, analyzeVideo, type AnalysisScene, type AnalysisResult } from "./videoAnalysis";
import { useResultNodes } from "./resultNodes";
import { analyzeSceneDescriptions } from "./aiAnalysis";
import analysisReport from "./analysisReport.vue";
import shortDramaReview from "./shortDramaReview.vue";
import {
  makeShortDramaDraft, parseSubtitles, shortDramaArtifactPath, shortDramaLimits, subtitleFormat, validateShortDramaDraft,
  type ShortDramaDraft, type SubtitleSource,
} from "./shortDrama";
import videoPlayer from "@lum/node-video/videoPlayer";
import promptInput from "@lum/node-shared/promptInput";
import { defaultTextModel, groupNodeModels } from "@lum/node-shared/groupNodeModels";
import { codexThinkingLevel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import modelLabel from "@lum/node-shared/modelLabel";

defineOptions({
  inheritAttrs: false,
  icon: IconMovie,
  handles: [
    { id: "in", type: "target", dataType: "VIDEO", label: "视频素材" },
  ] satisfies NodeHandle[],
});

type AnalysisSettings = {
  mode: "standard" | "shortDrama";
  method: "adaptive" | "content";
  threshold: number;
  minSceneSeconds: number;
  frames: boolean;
  clips: boolean;
  audio: boolean;
  aiEnabled: boolean;
  aiModel: string;
  thinkingLevel?: string;
  focus: string;
};
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
type SavedDrama = Pick<ShortDramaDraft, "sourcePath" | "subtitlePath">;
type AnalysisState = AnalysisSettings & {
  source?: NodeMediaValue;
  sourceName?: string;
  lastResult?: AnalysisResult;
  resultSource?: string;
  subtitleSource?: SubtitleSource;
  shortDramaArtifact?: SavedDrama;
  availableShortDramaArtifact?: SavedDrama;
};

const { id, node, nodeProps, outputs, ai, nodeEvent, files, ffmpeg: loadFfmpeg, updateNodeInternals } = useNode({ label: "逐帧拉片" });
// ACT: 拉片结果由独立素材节点承载，本节点仅保留视频输入；迁移旧版遗留输出。
outputs.value = {};
node.data.outputs = outputs.value;
const nodeData = node.data as typeof node.data & { frameAnalysis?: AnalysisState };
const saved = nodeData.frameAnalysis;
const settings = reactive<AnalysisSettings>({
  mode: saved?.mode === "shortDrama" ? "shortDrama" : "standard",
  method: saved?.method === "content" ? "content" : "adaptive",
  threshold: typeof saved?.threshold === "number" && saved.threshold > 0 && saved.threshold <= 255 ? saved.threshold : saved?.method === "content" ? 27 : 3,
  minSceneSeconds: typeof saved?.minSceneSeconds === "number" && saved.minSceneSeconds >= 0 && saved.minSceneSeconds <= 60 ? saved.minSceneSeconds : 0.6,
  frames: typeof saved?.frames === "boolean" ? saved.frames : true,
  clips: typeof saved?.clips === "boolean" ? saved.clips : true,
  audio: typeof saved?.audio === "boolean" ? saved.audio : true,
  aiEnabled: typeof saved?.aiEnabled === "boolean" ? saved.aiEnabled : false,
  aiModel: typeof saved?.aiModel === "string" ? saved.aiModel : "",
  thinkingLevel: typeof saved?.thinkingLevel === "string" ? saved.thinkingLevel : undefined,
  focus: typeof saved?.focus === "string" ? saved.focus : "",
});
const focusModel = ref<PromptModel>([[{ type: "Write", text: settings.focus }]]);
const uploadedSource = shallowRef<NodeMediaValue | undefined>(isNodeOutput({ dataType: "VIDEO", value: saved?.source }) ? saved?.source : undefined);
const uploadedSourceName = ref(typeof saved?.sourceName === "string" ? saved.sourceName : "");
const lastResult = shallowRef<AnalysisResult | undefined>(saved?.lastResult && Array.isArray(saved.lastResult.scenes) ? saved.lastResult : undefined);
const resultSource = ref(typeof saved?.resultSource === "string" ? saved.resultSource : "");
const inputs = useNodeInputs();
const incoming = computed(() => inputs.getTargetValues(id, "in"));
const connected = computed(() => incoming.value.length > 0);
const source = computed<NodeMediaValue | undefined>(() => {
  if (!connected.value) return uploadedSource.value;
  const value = incoming.value[0];
  return value?.dataType === "VIDEO" && value.value && typeof value.value === "object" && "url" in value.value ? value.value as NodeMediaValue : undefined;
});
const player = ref<InstanceType<typeof videoPlayer>>();
let preview: HTMLVideoElement | undefined;
const fileInput = ref<HTMLInputElement>();
const subtitleInput = ref<HTMLInputElement>();
const savedSubtitle = saved?.subtitleSource;
const savedSubtitleFormat = typeof savedSubtitle?.name === "string" ? subtitleFormat(savedSubtitle.name) : undefined;
const subtitleSource = shallowRef<SubtitleSource | undefined>(savedSubtitle && typeof savedSubtitle.path === "string"
  && savedSubtitleFormat && savedSubtitleFormat === savedSubtitle.format ? savedSubtitle : undefined);
const savedDrama = shallowRef<SavedDrama | undefined>(saved?.shortDramaArtifact
  && typeof saved.shortDramaArtifact.sourcePath === "string"
  && typeof saved.shortDramaArtifact.subtitlePath === "string" ? saved.shortDramaArtifact : undefined);
const dramaDraft = ref<ShortDramaDraft>();
const dramaVisible = ref(false);
const readingDrama = ref(false);
const savingDrama = ref(false);
const dramaError = ref("");
const dramaArtifactPath = shortDramaArtifactPath(id);
const isShortDrama = computed(() => settings.mode === "shortDrama");
const savedDramaMatches = computed(() => {
  if (!dramaArtifactPath || !savedDrama.value || !source.value || !subtitleSource.value) return false;
  try {
    return savedDrama.value.sourcePath === analysisPath(source.value.url) && savedDrama.value.subtitlePath === subtitleSource.value.path;
  } catch {
    return false;
  }
});
const dramaDownloadUrl = files.useFileUrl(
  () => dramaArtifactPath && dramaVisible.value && savedDramaMatches.value && !savingDrama.value
    ? { url: dramaArtifactPath, mimeType: "application/json" } : undefined,
  error => { dramaError.value = readError(error, "无法下载已保存的拆解"); },
);
const previewFailed = ref(false);
const metadata = reactive({ duration: 0, width: 0, height: 0 });
const processing = ref(false);
const uploading = ref(false);
const cancelling = ref(false);
const progress = ref(0);
const progressLabel = ref("");
const errorMessage = ref("");
const previewUrl = files.useFileUrl(source, error => { previewFailed.value = true; errorMessage.value = readError(error, "视频读取失败"); });
const transferring = ref(false);
const flow = useVueFlow();
const callNode = useNodeCaller();
const busy = computed(() => transferring.value || processing.value || uploading.value || readingDrama.value || savingDrama.value || !!player.value?.capturing);
const hasDimensions = computed(() => settings.frames || settings.clips || settings.audio);
const lastResultMatches = computed(() => !!lastResult.value && resultSource.value === source.value?.url);
const nodeWidth = computed(() => metadata.width && metadata.height ? Math.max(180, 240 * metadata.width / metadata.height) + 18 : 240);
const reportVisible = ref(false);
const models = ref<NodeAiModel[]>([]);
const modelsLoading = ref(false);
const modelError = ref("");
const selectedModel = computed(() => models.value.find(item => JSON.stringify([item.providerId, item.modelId]) === settings.aiModel));
const modelGroups = computed(() => groupNodeModels(models.value));
const canResume = computed(() => (lastResult.value?.ai?.overviewError || lastResult.value?.ai?.sceneError)
  && lastResult.value.ai.providerId === selectedModel.value?.providerId
  && lastResult.value.ai.modelId === selectedModel.value?.modelId
  && (lastResult.value.ai.focus ?? "") === settings.focus.trim());
const resultNodes = useResultNodes();
resultNodes.removeOutputEdges();
const getCanvas = inject<(() => { id: string } | undefined) | undefined>("canvas", undefined);
const getDirectory = inject<(() => string) | undefined>("workspaceDirectory", undefined);
const batchHistory = inject<(action: () => Promise<void>) => Promise<void>>("batchCanvasHistory", action => action());
let controller: AbortController | undefined;
let job: Promise<void> | undefined;
let uploadJob: Promise<void> | undefined;
let dramaSaveJob: Promise<void> | undefined;
let dramaScratch: { workspace: WorkspaceFiles; directory: string; saved: boolean } | undefined;
let contextRevision = 0;
let disposed = false;

function persist() {
  nodeData.frameAnalysis = {
    ...settings, source: uploadedSource.value, sourceName: uploadedSourceName.value, lastResult: lastResult.value, resultSource: resultSource.value,
    subtitleSource: subtitleSource.value, shortDramaArtifact: savedDrama.value,
    availableShortDramaArtifact: isShortDrama.value && savedDramaMatches.value ? savedDrama.value : undefined,
  };
}
watch([settings, uploadedSource, uploadedSourceName, lastResult, resultSource, subtitleSource, savedDrama, savedDramaMatches], persist, { deep: true, flush: "sync", immediate: true });
watch(() => settings.method, method => { settings.threshold = method === "adaptive" ? 3 : 27; });
watch([() => settings.aiEnabled, isShortDrama], ([enabled, shortDrama]) => {
  if (!enabled || shortDrama) return;
  if (!settings.frames && !settings.clips) settings.frames = true;
  void loadModels();
}, { immediate: true });
watch([() => source.value?.url, () => getCanvas?.()?.id, readDirectory], () => {
  contextRevision++;
  cancel();
  preview?.pause();
  preview = undefined;
  reportVisible.value = false;
  resetDramaReview();
  metadata.duration = metadata.width = metadata.height = 0;
  previewFailed.value = false;
  errorMessage.value = "";
}, { flush: "sync" });
watch(subtitleSource, resetDramaReview, { flush: "sync" });
watch(isShortDrama, () => { reportVisible.value = dramaVisible.value = false; errorMessage.value = ""; });
onScopeDispose(() => { disposed = true; cancel(); preview?.pause(); void releaseDramaScratch(); });

nodeEvent.on("canConnect", (connection, context) => {
  const edges = context.edges.filter(edge => edge.source !== connection.source || edge.sourceHandle !== connection.sourceHandle
    || edge.target !== connection.target || edge.targetHandle !== connection.targetHandle);
  return getTargetValues(id, "in", context.nodes, [...edges, connection]).length <= 1;
});
nodeEvent.on("save", async reason => {
  if (reason === "reload" && busy.value) throw new Error("拉片处理中，请完成或取消后再刷新节点");
  if (reason === "leave" && busy.value) throw new Error("拉片处理中，请完成或取消后再离开项目");
  // 其他节点保存任务进度时也会触发画布保存。只等已提交的拆解草稿写入，拉片结果在完成后同步。
  await dramaSaveJob;
});
// ACT: 结果文件由多个生成节点及撤销历史引用，删除本节点仅停止任务，保留已提交素材。
nodeEvent.on("delete", async () => {
  if (uploading.value) throw new Error("素材上传中，请稍后删除节点");
  if (player.value?.capturing) throw new Error("截图保存中，请稍后删除节点");
  if (transferring.value) throw new Error("正在转为脚本，请稍后删除节点");
  await cancelAndWait();
  await releaseDramaScratch();
});
nodeEvent.on("copy", () => ({ frameAnalysis: {
  ...settings, source: uploadedSource.value, sourceName: uploadedSourceName.value, lastResult: lastResult.value,
  resultSource: resultSource.value, subtitleSource: subtitleSource.value,
} }));

function readDirectory() {
  try { return getDirectory?.(); } catch { return undefined; }
}

function readError(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  return message || (error instanceof Error ? error.message : fallback);
}

async function loadModels() {
  if (modelsLoading.value || disposed) return;
  modelsLoading.value = true;
  modelError.value = "";
  try {
    const available = await ai.getModels();
    if (!disposed) {
      models.value = available;
      const first = defaultTextModel(modelGroups.value.flatMap(group => group.models));
      if (!settings.aiModel && first) settings.aiModel = JSON.stringify([first.providerId, first.modelId]);
    }
  } catch (error) {
    if (!disposed) modelError.value = readError(error, "模型列表加载失败");
  } finally {
    modelsLoading.value = false;
  }
}

function readMetadata(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  preview = video;
  metadata.duration = Number.isFinite(video.duration) ? video.duration : 0;
  metadata.width = video.videoWidth;
  metadata.height = video.videoHeight;
  previewFailed.value = false;
}

function formatDuration(value: number) {
  const seconds = Math.max(0, Math.floor(value));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function resetDramaReview() {
  dramaVisible.value = false;
  dramaDraft.value = undefined;
  dramaError.value = "";
  void releaseDramaScratch();
}

async function releaseDramaScratch() {
  const scratch = dramaScratch;
  dramaScratch = undefined;
  if (!scratch || scratch.saved) return;
  await dramaSaveJob;
  if (scratch.saved) return;
  try {
    await scratch.workspace.remove(scratch.directory, true);
  } catch (error) {
    if ((error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code !== "ENOENT") {
      ElMessage.warning(readError(error, "未保存的拆解素材清理失败"));
    }
  }
}

async function openDramaReview() {
  if (busy.value || disposed) return;
  dramaError.value = "";
  if (dramaDraft.value) {
    dramaVisible.value = true;
    return;
  }
  if (!dramaArtifactPath || !savedDramaMatches.value) return;
  const revision = contextRevision;
  const expected = savedDrama.value!;
  readingDrama.value = true;
  errorMessage.value = "";
  try {
    const workspace = files.getWorkspaceFiles();
    const draft = await workspace.readJson(dramaArtifactPath);
    if (disposed || revision !== contextRevision || !savedDramaMatches.value) return;
    validateShortDramaDraft(draft);
    if (draft.sourcePath !== expected.sourcePath || draft.subtitlePath !== expected.subtitlePath) {
      throw new Error("上一次保存使用了不同的视频或字幕，请重新生成拆解草稿");
    }
    dramaDraft.value = draft;
    dramaVisible.value = true;
  } catch (error) {
    if (!disposed && revision === contextRevision) errorMessage.value = readError(error, "无法打开已保存的短剧拆解");
  } finally {
    readingDrama.value = false;
  }
}

function saveDrama() {
  if (busy.value || disposed || !source.value || !subtitleSource.value || !dramaDraft.value) return;
  dramaSaveJob = writeDramaDraft(dramaDraft.value, source.value.url, subtitleSource.value.path);
}

async function writeDramaDraft(draft: ShortDramaDraft, videoPath: string, subtitlePath: string) {
  const revision = contextRevision;
  const canvasId = getCanvas?.()?.id;
  const directory = readDirectory();
  const scratch = dramaScratch;
  savingDrama.value = true;
  dramaError.value = "";
  try {
    validateShortDramaDraft(draft);
    if (draft.sourcePath !== analysisPath(videoPath) || draft.subtitlePath !== subtitlePath) throw new Error("素材已变化，请重新生成拆解草稿");
    if (!dramaArtifactPath) throw new Error("无效的拉片节点 ID");
    const workspace = files.getWorkspaceFiles();
    const content = `${JSON.stringify(draft)}\n`;
    // ACT: 分镜板最多读取 8 MB 的拆解文档，保存前按实际 UTF-8 大小检查。
    if (new TextEncoder().encode(content).byteLength > shortDramaLimits.artifactBytes) throw new Error("拆解超过分镜板的 8 MB 导入上限，请将视频与字幕分段");
    await workspace.write(dramaArtifactPath, content);
    if (scratch) scratch.saved = true;
    if (disposed || canvasId !== getCanvas?.()?.id || directory !== readDirectory()) return;
    savedDrama.value = { sourcePath: draft.sourcePath, subtitlePath: draft.subtitlePath };
    if (revision === contextRevision) ElMessage.success("短剧拆解已保存");
  } catch (error) {
    if (!disposed && revision === contextRevision) dramaError.value = readError(error, "短剧拆解保存失败");
  } finally {
    savingDrama.value = false;
  }
}

function uploadVideo(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value || connected.value) return;
  if (!file.size) return void ElMessage.error("视频文件不能为空");
  if (!file.type.startsWith("video/") && !/\.(mp4|m4v|mov|mkv|webm|avi|ts)$/i.test(file.name)) return void ElMessage.error("请选择视频文件");
  uploadJob = importVideo(file);
}

async function importVideo(file: File) {
  uploading.value = true;
  errorMessage.value = "";
  const directory = readDirectory();
  const canvasId = getCanvas?.()?.id;
  let workspace: WorkspaceFiles | undefined;
  let path: string | undefined;
  let committed = false;
  try {
    workspace = files.getWorkspaceFiles();
    path = await uploadNodeFile(workspace, id, file);
    if (disposed || directory !== readDirectory() || canvasId !== getCanvas?.()?.id || connected.value) return;
    const extension = file.name.split(".").at(-1)?.toLowerCase();
    const types: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", mkv: "video/x-matroska", webm: "video/webm", avi: "video/x-msvideo", ts: "video/mp2t" };
    uploadedSourceName.value = file.name;
    uploadedSource.value = { url: path, mimeType: file.type || types[extension ?? ""] || "video/mp4" };
    committed = true;
  } catch (error) {
    if (!disposed) errorMessage.value = readError(error, "视频导入失败");
  } finally {
    if (!committed && workspace && path) {
      try { await workspace.remove(path); } catch (error) { ElMessage.error(readError(error, "未完成的视频导入清理失败")); }
    }
    uploading.value = false;
    uploadJob = undefined;
  }
}

function uploadSubtitle(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || busy.value || !isShortDrama.value) return;
  const format = subtitleFormat(file.name);
  if (!format) return void ElMessage.error("请选择 SRT 或 VTT 字幕");
  uploadJob = importSubtitle(file, format);
}

async function importSubtitle(file: File, format: SubtitleSource["format"]) {
  uploading.value = true;
  errorMessage.value = "";
  const revision = contextRevision;
  let workspace: WorkspaceFiles | undefined;
  let path: string | undefined;
  let applied = false;
  try {
    workspace = files.getWorkspaceFiles();
    if (!file.size || file.size > shortDramaLimits.subtitleBytes) throw new Error("字幕文件须大于 0 字节，且不能超过 2 MB");
    parseSubtitles(await file.arrayBuffer(), format);
    if (disposed || revision !== contextRevision) return;
    path = await uploadNodeFile(workspace, id, file);
    if (disposed || revision !== contextRevision) return;
    subtitleSource.value = { path, name: file.name, format };
    applied = true;
  } catch (error) {
    if (!disposed && revision === contextRevision) errorMessage.value = readError(error, "字幕导入失败");
  } finally {
    if (!applied && workspace && path) {
      try { await workspace.remove(path); } catch (error) { ElMessage.error(readError(error, "未完成的字幕导入清理失败")); }
    }
    uploading.value = false;
  }
}

function cancel() {
  if (!controller) return;
  cancelling.value = true;
  controller.abort();
}

async function cancelAndWait() {
  cancel();
  await job;
  await uploadJob;
  await dramaSaveJob;
}

function run() {
  if (busy.value || disposed || !source.value || (isShortDrama.value ? !subtitleSource.value : !hasDimensions.value)) return;
  job = processVideo();
}

function runAi() {
  if (isShortDrama.value || busy.value || disposed || !source.value || !lastResultMatches.value || !selectedModel.value) return;
  job = processAi();
}

async function transferShots(scenes: AnalysisScene[]) {
  const result = lastResult.value;
  if (!result || !lastResultMatches.value || busy.value || !scenes.length ||
      !scenes.every(scene => result.scenes.includes(scene) && scene.annotation)) return;
  transferring.value = true;
  const origin = { ownerId: id, manifest: result.manifest };
  const shots = scenes.map(scene => ({ index: scene.index, from: scene.start, to: scene.end, ...scene.annotation! }));
  const label = `拉片脚本 · S${shots[0].index}–S${shots[shots.length - 1].index}`;
  try {
    await batchHistory(async () => {
      const batch = addGroupedNodes(flow, node, label, [{
        type: "remote-shotScriptNode", label, data: { frameAnalysisSource: origin },
      }]);
      try {
        await callNode(batch.ids[0], "node:importFrameShots", { ...origin, shots }, 15000);
      } catch (error) {
        if (!disposed && flow.findNode(batch.groupId)) flow.removeNodes([...batch.ids, batch.groupId], true, false);
        throw error;
      }
    });
    reportVisible.value = false;
    ElMessage.success(`已在右侧生成脚本，共 ${shots.length} 镜`);
  } catch (error) {
    ElMessage.error(readError(error, "转为脚本失败，拉片报告已保留"));
  } finally {
    transferring.value = false;
  }
}

async function enhanceResult(result: AnalysisResult, workspace: WorkspaceFiles, ffmpeg: BrowserFfmpegFactory, signal: AbortSignal, model: NodeAiModel, focus: string) {
  const { directory: workspaceDirectory } = await workspace.list();
  signal.throwIfAborted();
  const annotated = await analyzeSceneDescriptions({
    thinkingLevel: codexThinkingLevel(model, settings.thinkingLevel),
    ai, model, ffmpeg, workspace, workspaceDirectory, source: source.value!.url, result, focus, signal,
    onProgress: (value, label) => {
      if (signal.aborted) return;
      progress.value = Math.max(0, Math.min(99, Math.round(value)));
      progressLabel.value = label;
    },
  });
  let applied = false;
  try {
    signal.throwIfAborted();
    await batchHistory(async () => {
      signal.throwIfAborted();
      resultNodes.annotate(annotated, result.manifest);
      lastResult.value = annotated;
      persist();
      applied = true;
    });
  } finally {
    if (!applied) await workspace.remove(annotated.manifest);
  }
}

async function processAi() {
  const result = lastResult.value!;
  const model = selectedModel.value!;
  const focus = settings.focus;
  const current = controller = new AbortController();
  processing.value = true;
  cancelling.value = false;
  progress.value = 0;
  progressLabel.value = "准备 AI 辅助分析";
  errorMessage.value = "";
  try {
    const workspace = files.getWorkspaceFiles();
    const ffmpeg = await loadFfmpeg(current.signal);
    await enhanceResult(result, workspace, ffmpeg, current.signal, model, focus);
    progress.value = 100;
    if (lastResult.value?.ai?.sceneError) ElMessage.warning("分析中断，可从未完成的镜头继续");
    else if (lastResult.value?.ai?.overviewError) ElMessage.warning("逐镜头分析已保存，整段归纳未完成，可重试归纳");
    else ElMessage.success("AI 拉片报告已生成");
  } catch (error) {
    if (!current.signal.aborted) errorMessage.value = `本地结果已保留；${readError(error, "AI 分析失败")}`;
  } finally {
    processing.value = false;
    cancelling.value = false;
    controller = undefined;
    await nextTick();
    updateNodeInternals();
  }
}

async function processVideo() {
  const video = source.value!;
  const options = { ...settings };
  const subtitle = options.mode === "shortDrama" ? subtitleSource.value : undefined;
  const title = !connected.value && uploadedSourceName.value
    ? uploadedSourceName.value.replace(/\.[^.]+$/, "") || "短剧拆解" : "短剧拆解";
  const dimensions = subtitle ? { frames: true, clips: false, audio: false } : options;
  const model = selectedModel.value;
  if (!subtitle && options.aiEnabled && (!model || (!options.frames && !options.clips))) {
    errorMessage.value = !model ? "请选择支持图片理解的模型" : "AI 辅助拉片需要开启分镜或动态";
    return;
  }
  if (!subtitle && options.aiEnabled && options.focus.trim().length > 2000) {
    errorMessage.value = "分析重点最多填写 2000 字";
    return;
  }
  if (!Number.isFinite(options.threshold) || options.threshold <= 0 || options.threshold > 255
    || !Number.isFinite(options.minSceneSeconds) || options.minSceneSeconds < 0 || options.minSceneSeconds > 60) {
    errorMessage.value = "请填写有效的切镜阈值和最短镜头时长";
    return;
  }
  const current = controller = new AbortController();
  processing.value = true;
  cancelling.value = false;
  progress.value = 0;
  progressLabel.value = "准备本地分析";
  errorMessage.value = "";
  preview?.pause();
  const directory = `assets/${id}/analysis${crypto.randomUUID().replaceAll("-", "")}`;
  let workspace: WorkspaceFiles | undefined;
  let directoryCreated = false;
  let committed = false;
  let createdIds: string[] = [];
  const previousResult = lastResult.value;
  const previousSource = resultSource.value;
  try {
    if (subtitle && !dramaArtifactPath) throw new Error("无效的拉片节点 ID");
    if (!subtitle) resultNodes.verify(dimensions);
    workspace = files.getWorkspaceFiles();
    const cues = subtitle ? parseSubtitles(await workspace.read(analysisPath(subtitle.path)), subtitle.format) : undefined;
    current.signal.throwIfAborted();
    const ffmpeg = await loadFfmpeg(current.signal);
    current.signal.throwIfAborted();
    for (const parent of ["assets", `assets/${id}`]) {
      await workspace.mkdir(parent).catch(error => { if (error?.response?.data?.data?.code !== "EEXIST") throw error; });
    }
    current.signal.throwIfAborted();
    await workspace.mkdir(directory);
    directoryCreated = true;
    const result = await analyzeVideo({
      ffmpeg, workspace, source: video.url, directory, ...options, ...dimensions, signal: current.signal,
      shotLimits: subtitle ? shortDramaLimits : undefined,
      onProgress: (value, label) => {
        if (current.signal.aborted) return;
        progress.value = Math.max(0, Math.min(99, Math.round(value)));
        progressLabel.value = label;
      },
    });
    current.signal.throwIfAborted();
    if (subtitle && cues) {
      const visualNotes = previousSource === video.url ? previousResult : undefined;
      const draft = makeShortDramaDraft(result, video.url, title, subtitle, cues, visualNotes);
      validateShortDramaDraft(draft);
      await releaseDramaScratch();
      current.signal.throwIfAborted();
      dramaScratch = { workspace, directory, saved: false };
      metadata.duration = result.duration;
      metadata.width = result.width;
      metadata.height = result.height;
      dramaDraft.value = draft;
      dramaError.value = "";
      dramaVisible.value = true;
      committed = true;
      progress.value = 100;
      return;
    }
    await batchHistory(async () => {
      current.signal.throwIfAborted();
      try {
        createdIds = resultNodes.create(result);
        lastResult.value = result;
        resultSource.value = video.url;
        persist();
        committed = true;
      } catch (error) {
        resultNodes.remove(createdIds);
        lastResult.value = previousResult;
        resultSource.value = previousSource;
        persist();
        throw error;
      }
    });
    metadata.duration = result.duration;
    metadata.width = result.width;
    metadata.height = result.height;
    if (options.aiEnabled && model) {
      progress.value = 0;
      progressLabel.value = "本地分镜已保存，开始 AI 分析";
      await enhanceResult(result, workspace, ffmpeg, current.signal, model, options.focus);
    }
    progress.value = 100;
    if (lastResult.value?.ai?.sceneError) ElMessage.warning("本地拉片已保留，可继续未完成的镜头");
    else if (lastResult.value?.ai?.overviewError) ElMessage.warning("本地拉片及逐镜头分析已完成，整段归纳未完成");
    else ElMessage.success(`拉片完成，已识别 ${result.scenes.length} 个镜头`);
  } catch (error) {
    if (!current.signal.aborted) errorMessage.value = `${committed ? "本地结果已保留；" : ""}${readError(error, subtitle ? "短剧拆解失败" : "逐帧拉片失败")}`;
  } finally {
    if (!committed && workspace && directoryCreated) {
      try { await workspace.remove(directory, true); }
      catch (error) {
        if ((error as { response?: { data?: { data?: { code?: string } } } })?.response?.data?.data?.code !== "ENOENT") {
          const cleanupError = readError(error, "临时文件清理失败");
          errorMessage.value = `${errorMessage.value ? `${errorMessage.value}；` : ""}${cleanupError}`;
        }
      }
    }
    processing.value = false;
    cancelling.value = false;
    controller = undefined;
    await nextTick();
    updateNodeInternals();
  }
}
</script>

<style scoped lang="scss">
.analysisContent {
  .nodeSkeleton.resized & {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;

    .videoArea {
      display: grid;
      flex: 1;
      min-height: 80px;
      grid-template: minmax(0, 1fr) / minmax(0, 1fr);
      --nodeMediaHeight: 100%;

      .uploadButton { height: 100%; }
    }

    > :not(.videoArea) { flex-shrink: 0; }
  }

  .videoArea {
    min-height: 144px;
    border-radius: var(--el-border-radius-base);
    overflow: hidden;
    .uploadButton {
      width: 100%; height: 144px; padding: 0; color: var(--el-text-color-secondary);
      :deep(> span) { display: flex; flex-direction: column; gap: 10px; }
    }
    .fileInput { display: none; }
  }
  .sourceInfo, .resultSummary { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--el-text-color-secondary); font-size: 11px; }
  .sourceInfo { padding: 8px 2px 2px; }
  .resultSummary { flex-wrap: wrap; padding: 4px 0 0; }
  .progressArea { padding: 10px 2px 0; }
  .statusText { margin: 6px 0 2px; color: var(--el-text-color-secondary); font-size: 11px; line-height: 1.5; }
  .warningMessage { margin: 6px 0 2px; color: var(--el-color-warning); font-size: 12px; line-height: 1.6; }
}
.promptCard {
  .modeSelector { margin-bottom: 10px; }
  .promptHeader {
    display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 6px;
    .dimensionOptions {
      display: flex; align-items: center; gap: 20px;
      .el-checkbox { margin-right: 0; }
      :deep(.el-checkbox__label) { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; }
    }
    .subtitleSelection {
      display: flex; align-items: center; min-width: 0; gap: 10px; color: var(--el-text-color-secondary); font-size: 12px;
      .subtitleFileName { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    }
  }
  .promptHint { display: flex; align-items: center; justify-content: space-between; gap: 12px; color: var(--el-text-color-placeholder); font-size: 11px; line-height: 1.6; margin: 6px 0 10px; }
  .overLimit { color: var(--el-color-danger); }
  .localHint { margin: 12px 0 18px; color: var(--el-text-color-secondary); font-size: 12px; }
  .promptFooter {
    display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
    .modelSelect { width: 190px; min-width: 0; flex-shrink: 0;
      :deep(.el-select__wrapper) { gap: 6px; padding: 0; box-shadow: none; background: transparent; }
    }
    .localLabel { display: inline-flex; align-items: center; gap: 6px; color: var(--el-text-color-secondary); font-size: 12px; }
    .promptActions {
      display: flex; align-items: center; gap: 12px;
      .el-button { margin: 0; }
      .sendButton {
        height: 32px; padding: 0 12px;
        --el-button-bg-color: var(--el-text-color-primary);
        --el-button-border-color: transparent;
        --el-button-text-color: var(--el-bg-color);
        --el-button-hover-bg-color: var(--el-text-color-regular);
        --el-button-hover-border-color: transparent;
        --el-button-hover-text-color: var(--el-bg-color);
      }
    }
  }
}
.settingsFields {
  display: grid; gap: 12px; padding: 4px;
  .settingRow { display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 12px;
    .el-select, .el-input-number { width: 154px; }
  }
  .settingHint { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
}
.errorMessage { margin: 8px 0 2px; color: var(--el-color-danger); overflow-wrap: anywhere; font-size: 12px; line-height: 1.6; }
</style>
