<template>
  <nodeSkeleton
    v-bind="nodeProps"
    mediaFrame
    :mediaFrameSrc="previewUrl"
    :mediaFrameSize="enhancementMediaSize"
    :class="{ enhancementNode: isEnhancement }"
    :label="displayLabel"
    :topVisible="node.selected && (!isEnhancement || enhancementReady)"
    topWidth="max-content"
    :downloadUrl="exporting ? '' : previewUrl"
    :downloadName="videoDownloadName(displayLabel, outputFile)"
    :fullscreenVisible="!isEnhancement || enhancementReady"
    :style="{ width: isEnhancement ? '350px' : previewUrl && videoWidth ? `${videoWidth + 2}px` : undefined }"
    @fullscreen="player?.enterFullscreen()">
    <template #topActions>
      <mediaUpgrade v-if="!isEnhancement" kind="视频" :disabled="!!(exporting || uploading || actions?.processing || continuation?.processing || retake?.loading)" />
      <videoEnhancementEntry v-if="!isEnhancement || enhancementReady" :node="node" :file="outputFile" :disabled="uploading || exporting || actions?.processing" />
      <el-button :icon="IconMusic" text :disabled="!outputFile || uploading || exporting || actions?.processing" @click.stop="actions?.open('extractAudio')">提取音轨</el-button>
      <el-button :icon="IconLayersSubtract" text :disabled="!outputFile || uploading || exporting || actions?.processing" @click.stop="actions?.open('separate')">分离音视频</el-button>
      <el-button :icon="IconScissors" text :disabled="!outputFile || uploading || exporting || actions?.processing" @click.stop="actions?.open('trim')">截取片段</el-button>
      <el-button :icon="IconMovie" text :loading="retake?.loading" :disabled="!outputFile || uploading || exporting || actions?.processing" @click.stop="retake?.open()">片段重拍</el-button>
      <el-button :icon="IconPlayerTrackNext" text :loading="continuation?.processing" :disabled="!outputFile || uploading || exporting || actions?.processing" @click.stop="continuation?.open()">续写下一镜</el-button>
      <el-button :icon="IconMovie" text :loading="actions?.creatingAnalysis" :disabled="!outputFile || uploading || exporting || actions?.processing || actions?.creatingAnalysis" @click.stop="actions?.createFrameAnalysis()">逐帧拉片</el-button>
      <el-button
        v-if="!isEnhancement"
        :icon="IconTransfer"
        :loading="uploading"
        :disabled="exporting"
        text
        title="替换视频"
        aria-label="替换视频"
        @click.stop="fileInput?.click()">替换视频</el-button>
    </template>
    <template #topRightActions>
      <el-dropdown v-if="!isEnhancement" trigger="click" placement="bottom-end" :disabled="!player?.ready || player?.capturing || uploading || exporting" @command="player?.captureFrame($event)">
        <el-button :icon="IconPhotoScan" :loading="player?.capturing" :disabled="!player?.ready || player?.capturing || uploading || exporting" text title="截取视频帧" aria-label="截取视频帧" />
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="current" :icon="IconPhotoScan">截取当前帧</el-dropdown-item>
            <el-dropdown-item command="first" :icon="IconPlayerSkipBack">截取首帧</el-dropdown-item>
            <el-dropdown-item command="last" :icon="IconPlayerSkipForward">截取尾帧</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
    <template #canvasOverlay>
      <div v-if="isEnhancement" v-show="node.selected" class="floatingSlot enhancementBelow nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop @contextmenu.stop>
        <div v-if="editorSource && (editorStartedHere || showEditor) && (enhancementData.videoEnhancementDraft || enhancementOwned)" v-show="showEditor">
          <videoEnhancementEntry :node="editorSource" :file="editorSourceFile" :target="node" inline @dispatching="enhancementDispatching = $event" />
        </div>
        <p v-if="!enhancementAttempt && !editorSource" class="enhancementHint" role="status">连接一个有视频输出的源节点，或等待源视频生成。</p>
        <div v-if="enhancementReady" class="enhancementResultActions">
          <videoEnhancementEntry :node="node" :file="outputFile" editable />
          <el-button size="small" text @click="revealEnhancementResult">打开所在文件夹</el-button>
          <span v-if="previewUrl && previewError" class="enhancementError" role="status">{{ previewError }}</span>
        </div>
        <details v-if="enhancementAttempt" class="enhancementDetails">
          <summary>任务详情</summary>
          <div>
            <p>{{ enhancementAttempt.modelLabel }} · {{ enhancementSize }}</p>
            <p v-if="enhancementAttempt.unitPricing">{{ enhancementAttempt.unitPricing.pointsPerSecond }} 点/秒 · 最低 {{ enhancementAttempt.unitPricing.minimumSeconds }} 秒 · 供应商查询 {{ enhancementAttempt.unitPricing.pointsPerQuery }} 点/次</p>
            <p v-if="enhancementSnapshot?.externalTaskId">供应商任务号 {{ enhancementSnapshot.externalTaskId }}</p>
            <template v-if="enhancementOwned && !enhancementReady">
              <el-button v-if="enhancementAttempt.direct && enhancementView.missing && !enhancementSnapshot && !enhancementData.videoEnhancementIntent" size="small" :disabled="!getCanvasActive() || enhancementView.busy" @click="runEnhancementAction('start')">开始超分</el-button>
              <el-button size="small" :disabled="!getCanvasActive() || enhancementView.busy || enhancementView.saving" @click="runEnhancementAction('read')">查看本地状态</el-button>
              <el-button v-if="enhancementSnapshot?.state === 'interrupted' && enhancementSnapshot.resumable" size="small" :disabled="!getCanvasActive() || enhancementView.busy" @click="runEnhancementAction('resume')">恢复原任务</el-button>
            </template>
          </div>
        </details>
      </div>
    </template>
    <div class="videoContent nopan" :class="{ enhancementPreview: isEnhancement }">
      <div v-if="exporting" class="exportLoading" role="status" aria-label="视频导出中">
        <el-progress type="circle" :percentage="exportProgress" :width="64" :strokeWidth="3" />
        <span>正在导出视频</span>
      </div>
      <videoPlayer
        v-else-if="previewUrl"
        ref="player"
        :src="previewUrl"
        :label="isEnhancement ? '已保存的超分视频' : '节点视频'"
        @loadedmetadata="resizeVideo" />
      <div v-else-if="isEnhancement" class="enhancementPlaceholder">
        <template v-if="enhancementAttempt">
          <div class="enhancementState" role="status" aria-live="polite">
            <span v-if="enhancementProcessing" class="enhancementSignal" aria-hidden="true"></span>
            <strong>{{ enhancementReady ? (previewLoading ? '正在打开超分视频' : '超分视频已保存') : enhancementOwned ? enhancementStatus(node) : '此节点不拥有原超分任务' }}</strong>
            <template v-if="enhancementPercent !== undefined">
              <span class="enhancementPercent">{{ enhancementPercent }}%</span>
              <progress :value="enhancementPercent" max="100" aria-label="超分进度" />
            </template>
            <span v-if="enhancementMessage" class="enhancementError">{{ enhancementMessage }}</span>
            <button v-if="enhancementReady && !previewLoading" class="previewAction nodrag nopan" type="button" @click.stop="openEnhancementPreview">打开预览</button>
          </div>
          <button v-if="canAbandon" class="cancelEnhancement nodrag nopan" type="button" :disabled="!getCanvasActive() || enhancementView.busy"
            title="停止本地追踪，供应商可能继续处理和计费" @click.stop="runEnhancementAction('abandon')">取消任务</button>
        </template>
        <span v-else class="emptyVideoHint">配置参数生成高清视频</span>
      </div>
      <input v-if="!isEnhancement" ref="fileInput" class="fileInput" type="file" accept="video/*" aria-label="选择视频" :disabled="uploading || exporting" @change="uploadVideo" />
    </div>
  </nodeSkeleton>
  <videoActions ref="actions" :file="outputFile" :src="previewUrl" :disabled="uploading || exporting" />
  <videoRetakeEntry ref="retake" :node="node" :file="outputFile" :disabled="uploading || exporting || actions?.processing" />
  <videoContinuation ref="continuation" :file="outputFile" :disabled="uploading || exporting || isEnhancement && !enhancementReady" />
</template>

<script setup lang="ts">
import { computed, inject, nextTick, ref, toRaw, watch } from "vue";
import { useVueFlow, type Edge } from "@vue-flow/core";
import { IconVideo, IconTransfer, IconMusic, IconLayersSubtract, IconScissors, IconMovie, IconPhotoScan, IconPlayerSkipBack, IconPlayerSkipForward, IconPlayerTrackNext } from "@tabler/icons-vue";
import { ElButton, ElMessage, ElMessageBox, ElProgress, ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { nodeSkeleton, nodeTools, useNode, z, type NodeHandle } from "@lum/nodes-scaffold/runtime";
import mediaUpgrade from "@lum/node-shared/mediaUpgrade";
import videoPlayer from "./components/videoPlayer.vue";
import videoActions from "./components/videoActions.vue";
import videoRetakeEntry from "./components/videoRetakeEntry.vue";
import videoContinuation from "./components/videoContinuation.vue";
import { getMediaMimeType, videoDownloadName } from "@lum/node-shared/mediaTypes";
import videoEnhancementEntry from "@lum/node-shared/videoEnhancementEntry";
import { useVideoEnhancementChild } from "@lum/node-shared/useVideoEnhancement";
import { useEnhancementPreview } from "@lum/node-shared/useEnhancementPreview";
import { enhancementStatus, sizeKey, type VideoEnhancementData } from "@lum/node-shared/videoEnhancement";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";

defineOptions({
  inheritAttrs: false,
  icon: IconVideo,
  handles: [
    { id: "video", type: "source", dataType: "VIDEO", label: "视频输出" },
    { id: "derivedFrom", type: "target", dataType: "VIDEO", label: "来源视频（重拍、超分、续写，仅记录关系）" },
  ] satisfies NodeHandle[],
});
const { node, nodeProps, outputs, nodeEvent, files, updateNodeInternals } = useNode({
  label: "视频",
});
// 重拍、超分、续写原来各占一个来源端口，现在合并成一个。旧画布里连在旧端口上的线改接到新端口，
// 否则端口不存在，线画不出来，节点改名时还会被当作无效连线清掉。
const relationFlow = useVueFlow();
const legacySourceHandles = ["retakeSource", "enhancementSource", "continuationSource"];
const edgeRuntimeFields = new Set(["selected", "sourceNode", "targetNode", "sourceX", "sourceY", "targetX", "targetY", "events", "initialized"]);
watch(() => relationFlow.getEdges.value.filter(edge => edge.target === node.id && legacySourceHandles.includes(edge.targetHandle ?? "")), legacy => {
  if (!legacy.length) return;
  const moved = legacy.map(edge => ({
    ...Object.fromEntries(Object.entries(toRaw(edge)).filter(([key, value]) => !edgeRuntimeFields.has(key) && typeof value !== "function")),
    targetHandle: "derivedFrom",
  }) as Edge);
  relationFlow.removeEdges(legacy.map(edge => edge.id));
  relationFlow.addEdges(moved);
}, { immediate: true });
const fileInput = ref<HTMLInputElement>();
const uploading = ref(false);
const player = ref<InstanceType<typeof videoPlayer>>();
const actions = ref<InstanceType<typeof videoActions>>();
const retake = ref<InstanceType<typeof videoRetakeEntry>>();
const continuation = ref<InstanceType<typeof videoContinuation>>();
const exportProgress = computed(() => (node.data as typeof node.data & { exportProgress?: number }).exportProgress);
const exporting = computed(() => typeof exportProgress.value === "number");
const videoWidth = ref(0);

const outputFile = computed(() => outputs.value.video?.dataType === "VIDEO" ? outputs.value.video.value : undefined);
const enhancementData = computed(() => node.data as VideoEnhancementData);
const isEnhancement = computed(() => !!(enhancementData.value.videoEnhancementDraft || enhancementData.value.videoEnhancementAttempt));
const editorSource = computed(() => {
  const batchParent = enhancementData.value.videoEnhancementBatch?.parentId;
  if (batchParent) return relationFlow.findNode(batchParent);
  const edges = relationFlow.getEdges.value.filter(edge => edge.target === node.id && edge.targetHandle === "derivedFrom" && edge.sourceHandle === "video");
  return edges.length === 1 ? relationFlow.findNode(edges[0]!.source) : undefined;
});
const editorSourceFile = computed(() => {
  const output = editorSource.value?.data.outputs?.video;
  return output?.dataType === "VIDEO" ? output.value : undefined;
});
const enhancementSnapshot = computed(() => enhancementData.value.videoEnhancementSnapshot);
const editorStartedHere = !!enhancementData.value.videoEnhancementDraft;
const enhancementDispatching = ref(false);
const showEditor = computed(() => enhancementDispatching.value || !!enhancementData.value.videoEnhancementDraft || !enhancementData.value.videoEnhancementAttempt?.direct && ["prepared", "preparationUnknown"].includes(enhancementSnapshot.value?.state ?? ""));
const enhancementSize = computed(() => {
  const snapshot = enhancementSnapshot.value;
  const result = snapshot?.state === "succeeded" ? snapshot.result?.data?.[0] : undefined;
  if (result?.width && result.height) return sizeKey({ width: result.width, height: result.height });
  const preset = enhancementAttempt.value?.request.enhancement.options.outputPreset;
  if (preset && preset !== "default") return preset;
  if (snapshot?.preparation?.outputSize === "provider" && !preset || enhancementAttempt.value?.request.providerId === "a7w" && enhancementAttempt.value.request.modelId === "topaz-video-upscale") return "平台决定尺寸";
  const options = enhancementAttempt.value?.request.enhancement.options;
  return options ? sizeKey(options) : "";
});
const { attempt: enhancementAttempt, ready: enhancementReady, owned: enhancementOwned, view: enhancementView, action: enhancementAction } = useVideoEnhancementChild(node, output => {
  outputs.value.video = output ? { dataType: "VIDEO", value: output } : undefined;
});
const enhancementMediaSize = computed(() => {
  const file = enhancementSnapshot.value?.result?.data?.[0];
  return enhancementReady.value && file?.width && file.height ? { width: file.width, height: file.height } : undefined;
});
const displayLabel = computed(() => {
  const label = nodeProps.value.label;
  if (!isEnhancement.value || (label !== "视频超分" && label !== "高清" && label !== `${enhancementAttempt.value?.label} · 视频超分`)) return label;
  const settings = enhancementData.value.videoEnhancementSettings;
  const preset = enhancementAttempt.value?.request.enhancement.options.outputPreset || settings?.preset;
  const resolution = settings?.resolutionLabel || (preset === "default" ? "2×" : preset?.toUpperCase()) || enhancementSize.value;
  return resolution ? `高清（${resolution}）` : "高清";
});
const enhancementProcessing = computed(() => enhancementOwned.value && (enhancementView.saving ||
  ["running", "preparing"].includes(enhancementSnapshot.value?.state ?? "") ||
  enhancementView.busy && !!enhancementData.value.videoEnhancementIntent));
const enhancementPercent = computed(() => {
  const percent = enhancementView.progress?.percent;
  return enhancementSnapshot.value?.state === "running" && typeof percent === "number" && Number.isFinite(percent) && percent >= 0 && percent <= 100 ? percent : undefined;
});
const canAbandon = computed(() => enhancementOwned.value && !enhancementReady.value &&
  !["failed", "succeeded", "cancelled"].includes(enhancementSnapshot.value?.state ?? ""));
const regularPreview = files.useFileUrl(
  () => enhancementAttempt.value ? undefined : outputFile.value,
  (error) => showError(error, "视频读取失败")
);
const getCanvasActive = inject("nodeCanvasActive", () => true);
const getPersistence = useNodePersistence();
const enhancementPreviewFile = computed(() => {
  const result = enhancementData.value.videoEnhancementResult;
  return enhancementReady.value && result ? { path: result.path, mimeType: result.mimeType } : undefined;
});
const { url: enhancementUrl, open: openEnhancementPreview, clear: closeEnhancementPreview, reveal: revealEnhancementResult,
  loading: previewLoading, error: previewError } = useEnhancementPreview(enhancementPreviewFile, files.getWorkspaceFiles);
const previewUrl = computed(() => enhancementAttempt.value ? enhancementUrl.value : regularPreview.value);
const enhancementMessage = computed(() => previewError.value || enhancementView.error || enhancementData.value.videoEnhancementIssue
  || (enhancementSnapshot.value?.state === "failed" ? enhancementSnapshot.value.result?.message : undefined));
watch([enhancementPreviewFile, () => nodeProps.value.previewReady, getCanvasActive,
  () => getPersistence?.()?.directory, () => getPersistence?.()?.canvasPath], ([file, visible, active, directory, canvasPath], _previous, cleanup) => {
  if (!file || !visible || !active || !directory || !canvasPath) return;
  void openEnhancementPreview();
  cleanup(closeEnhancementPreview);
}, { immediate: true, flush: "post" });

async function runEnhancementAction(action: "start" | "read" | "resume" | "abandon") {
  if (!getCanvasActive()) return;
  try {
    if (action === "abandon") {
      const context = getPersistence?.(), attempt = enhancementAttempt.value;
      await ElMessageBox.confirm("放弃后停止本地追踪并释放该任务占用的本地并发名额。供应商的处理可能继续，也不会自动退还额度。", "放弃原超分任务？", { confirmButtonText: "放弃任务", cancelButtonText: "返回" });
      const current = getPersistence?.();
      if (!getCanvasActive() || context?.directory !== current?.directory || context?.canvasPath !== current?.canvasPath || attempt !== enhancementAttempt.value) return;
    }
    await enhancementAction(action, () => {
      if (!getCanvasActive()) throw Error("画布已关闭，未发出任务操作");
    });
  } catch (error) { if (error !== "cancel" && error !== "close") showError(error, "超分任务操作失败"); }
}

nodeEvent.on("save", (reason) => {
  if (reason && enhancementDispatching.value) throw new Error(reason === "leave" ? "超分正在派发，请完成或停止派发后再离开项目" : "超分正在派发，请稍后刷新节点");
  if (reason && uploading.value) throw new Error(reason === "leave" ? "视频上传中，请完成后再离开项目" : "视频处理中，请完成后再刷新节点");
  if (reason === "reload" && exporting.value) throw new Error("视频正在导出，请完成后再刷新节点");
});
nodeEvent.on("delete", () => {
  if (enhancementDispatching.value) throw new Error("请先停止超分派发，再删除节点");
  if (uploading.value) throw new Error("视频上传中，请稍后删除节点");
  if (enhancementAttempt.value) return;
  uploading.value = true;
  return files.removeNodeFiles().finally(() => {
    uploading.value = false;
  });
});

nodeTools.register({
  name: "setVideo",
  description: "选择工作区内已有的视频文件作为此节点的输出，path 使用工作区相对路径",
  parameters: z.strictObject({
    path: z.string().min(1).max(4096),
    mimeType: z.string().regex(/^video\/[a-zA-Z0-9.+-]+$/),
  }),
  async execute({ path, mimeType }, { signal }) {
    signal?.throwIfAborted();
    if (isEnhancement.value) throw new Error("超分节点的输出来自关联的超分任务");
    if (uploading.value || exporting.value) throw new Error("视频处理中，请稍后重试");
    uploading.value = true;
    try {
      const content = await files.getWorkspaceFiles().read(path);
      signal?.throwIfAborted();
      if (!content.byteLength || content.byteLength > 100 * 1024 * 1024) throw new Error("视频不能为空且不能超过 100 MB");
      outputs.value.video = { dataType: "VIDEO", value: { url: path, mimeType } };
      return outputs.value.video;
    } finally {
      uploading.value = false;
    }
  },
});

async function resizeVideo(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (!video.videoWidth || !video.videoHeight) return;
  videoWidth.value = Math.max(180, (240 * video.videoWidth) / video.videoHeight);
  await nextTick();
  updateNodeInternals();
}

async function uploadVideo(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || uploading.value || exporting.value || isEnhancement.value) return;
  const mimeType = getMediaMimeType(file);
  if (!mimeType.startsWith("video/")) return void ElMessage.error("请选择视频文件");
  if (!file.size || file.size > 100 * 1024 * 1024) return void ElMessage.error("视频不能为空且不能超过 100 MB");
  uploading.value = true;
  try {
    const url = await files.uploadFile(file);
    // ACT: 复制节点可能仍引用旧视频，替换输出不删除共享文件。
    outputs.value.video = { dataType: "VIDEO", value: { url, mimeType } };
  } catch (error) {
    showError(error, "视频替换失败");
  } finally {
    uploading.value = false;
  }
}

function showError(error: unknown, fallback: string) {
  const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
  ElMessage.error(message || (error instanceof Error ? error.message : fallback));
}
</script>

<style scoped lang="scss">
.videoContent {
  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    --nodeMediaHeight: 100%;

    .exportLoading { max-height: 100%; box-sizing: border-box; overflow: auto; }
  }

  position: relative;
  display: grid;
  place-items: center;
  min-height: 144px;
  overflow: hidden;
  border-radius: var(--el-border-radius-base);

  .exportLoading {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 20px;
    color: var(--el-text-color-secondary);
  }

  .fileInput {
    display: none;
  }

}

.enhancementNode {
  .enhancementPreview {
    min-height: 0;
    width: 100%;
    aspect-ratio: 1;
    box-sizing: border-box;
    --nodeMediaHeight: 100%;
  }

  .enhancementPlaceholder {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 36px 20px;
    box-sizing: border-box;
    background: var(--el-fill-color-dark);
  }

  .emptyVideoHint { color: var(--el-text-color-secondary); font-size: 12px; }

  .enhancementState {
    display: grid;
    justify-items: center;
    gap: 10px;
    max-width: 100%;
    max-height: 100%;
    overflow: auto;
    text-align: center;
    font-size: 13px;
    line-height: 1.45;
    strong { font-weight: 500; }
    progress { width: 128px; height: 3px; accent-color: currentColor; }
  }

  .enhancementPercent { font-variant-numeric: tabular-nums; }
  .enhancementError { overflow-wrap: anywhere; color: var(--el-color-danger); }
  .enhancementSignal {
    width: 20px;
    height: 20px;
    border: 2px solid var(--el-border-color);
    border-top-color: var(--el-text-color-primary);
    border-radius: 50%;
    animation: enhancementSpin 0.85s linear infinite;
  }

  .cancelEnhancement, .previewAction {
    padding: 5px 14px;
    border: 1px solid var(--el-border-color);
    border-radius: 999px;
    background: var(--el-fill-color-dark);
    color: var(--el-text-color-primary);
    font: inherit;
    font-size: 12px;
    cursor: pointer;
    &:hover:not(:disabled) { background: var(--el-fill-color); }
    &:disabled { opacity: .55; cursor: default; }
  }

  .cancelEnhancement { position: absolute; bottom: 18px; left: 50%; transform: translateX(-50%); }

  .enhancementBelow {
    position: absolute;
    top: calc(100% + 14px);
    left: 50%;
    width: min(420px, calc(100vw - 32px));
    transform: translateX(-50%);
    z-index: 2;
    text-align: left;
    font-size: 12px;
  }

  .enhancementHint, .enhancementDetails, .enhancementResultActions {
    box-sizing: border-box;
    padding: 9px 12px;
    border: 1px solid var(--el-border-color);
    border-radius: var(--el-border-radius-base);
    background: var(--el-bg-color);
    color: var(--el-text-color-secondary);
  }
  .enhancementDetails {
    margin-top: 6px;
    overflow-wrap: anywhere;
    summary { cursor: pointer; }
    p { margin: 8px 0; }
  }
  .enhancementResultActions { display: flex; flex-wrap: wrap; gap: 6px; }
  &.documentNode .enhancementBelow { position: relative; top: auto; left: auto; width: 100%; order: 2; transform: none; }
}
@keyframes enhancementSpin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: reduce) { .enhancementNode .enhancementSignal { animation: none; } }
</style>
