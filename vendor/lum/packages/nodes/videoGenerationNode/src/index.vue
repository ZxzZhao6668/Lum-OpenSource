<template>
  <nodeSkeleton
    v-bind="nodeProps"
    mediaFrame
    :mediaFrameSrc="previewUrl"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :downloadUrl="previewUrl"
    :downloadName="videoDownloadName(nodeProps.label, outputFile)"
    @fullscreen="player?.enterFullscreen()"
    :bottomWidth="660"
    :style="{ width: previewUrl && videoWidth ? `${videoWidth + 2}px` : undefined }">
    <template #topActions>
      <videoEnhancementEntry :node="node" :file="outputFile" :disabled="generating || deleting || uploading || actions?.processing" />
      <el-button :icon="IconMusic" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @click.stop="actions?.open('extractAudio')">提取音轨</el-button>
      <el-button :icon="IconLayersSubtract" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @click.stop="actions?.open('separate')">分离音视频</el-button>
      <el-button :icon="IconScissors" text :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @click.stop="actions?.open('trim')">截取片段</el-button>
      <el-button :icon="IconMovie" text :loading="retake?.loading" :disabled="!outputFile || generating || deleting || uploading || actions?.processing" @click.stop="retake?.open()">片段重拍</el-button>
      <el-button :icon="IconPlayerTrackNext" text :loading="continuation?.processing && !continuation?.composing" :disabled="!outputFile || generating || deleting || uploading || actions?.processing || continuation?.processing" @click.stop="continuation?.open()">续写下一镜</el-button>
      <el-button v-if="data.continuation" :icon="IconArrowsJoin" text :loading="continuation?.composing" :disabled="!canCompose || generating || deleting || uploading || actions?.processing || continuation?.processing" title="把原片和各段续写按顺序拼成一条视频" @click.stop="continuation?.compose()">拼接成片</el-button>
      <el-button :icon="IconMovie" text :loading="actions?.creatingAnalysis" :disabled="!outputFile || generating || deleting || uploading || actions?.processing || actions?.creatingAnalysis" @click.stop="actions?.createFrameAnalysis()">逐帧拉片</el-button>
      <mediaHistory mediaType="video" :current="outputFile" :disabled="replaceDisabled" @select="selectVideo" />
      <el-button :icon="IconTransfer" :loading="uploading" :disabled="replaceDisabled" text title="替换视频" aria-label="替换视频" @click.stop="fileInput?.click()">替换视频</el-button>
    </template>
    <input ref="fileInput" type="file" accept="video/*" hidden aria-label="选择视频" :disabled="replaceDisabled" @change="replaceOutput" />
    <template #topRightActions>
      <el-dropdown trigger="click" placement="bottom-end" :disabled="!player?.ready || player?.capturing || generating || deleting || uploading" @command="player?.captureFrame($event)">
        <el-button :icon="IconPhotoScan" :loading="player?.capturing" :disabled="!player?.ready || player?.capturing || generating || deleting || uploading" text title="截取视频帧" aria-label="截取视频帧" />
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="current" :icon="IconPhotoScan">截取当前帧</el-dropdown-item>
            <el-dropdown-item command="first" :icon="IconPlayerSkipBack">截取首帧</el-dropdown-item>
            <el-dropdown-item command="last" :icon="IconPlayerSkipForward">截取尾帧</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </template>
    <generationNotice v-slot="{ waitText }" :notice="submissionNotice" :generating="generating" :uploading="uploading" mediaLabel="视频">
      <div v-loading="generating || uploading" class="videoContent nopan" :aria-busy="generating || uploading"
        :data-lum-activity="uploading ? 'uploading' : generating ? 'generating' : undefined" :aria-label="waitText || '视频预览'"
        element-loading-custom-class="generationWait nodrag nopan" :element-loading-text="waitText">
        <videoPlayer
          v-if="previewUrl"
          ref="player"
          :src="previewUrl"
          label="生成视频"
          @loadedmetadata="resizeVideo" />
      </div>
    </generationNotice>
    <template #bottom>
      <el-card v-if="retakeSummary" class="promptCard nodrag nopan nowheel" shadow="never" :bodyStyle="{ padding: '14px 16px 12px' }">
        <div class="videoPromptHeading"><b>片段重拍 · 请求快照</b></div>
        <div class="referenceHint">
          <div>方式：{{ retakeSummary.method }} · 模式：{{ retakeSummary.mode }}</div>
          <div>原片选区：{{ retakeSummary.range }} · 请求时长：{{ retakeSummary.duration }}</div>
          <div>分辨率：{{ retakeSummary.resolution }} · 模型：{{ retakeSummary.model }}</div>
        </div>
        <div v-if="generating || pendingRecovery" class="promptFooter">
          <div class="generationActions">
            <el-button v-if="pendingRecovery" :loading="cancelling" :disabled="deleting || uploading" @click="generationState.cancel().catch(error => showNodeError(error, '停止生成失败'))">放弃任务</el-button>
            <el-button v-if="pendingRecovery" :disabled="cancelling || deleting || uploading" @click="startGeneration(retakeSummary.taskId).catch(error => showNodeError(error, '视频任务复查失败'))">复查任务</el-button>
            <el-button v-else :loading="cancelling" :disabled="deleting || uploading" @click="generationState.cancel().catch(error => showNodeError(error, '停止生成失败'))">停止生成</el-button>
          </div>
        </div>
      </el-card>
      <mediaPanel v-else kind="视频" :hasOutput="!!outputFile" :forceOpen="generating || !!pendingRecovery || previousShotPanel?.busy" v-slot="{ expanded }">
      <template v-if="expanded">
      <shotDesignBar v-model="data.shotDesign" :disabled="generating || deleting" />
      <el-card class="promptCard nodrag nopan nowheel" shadow="never" :bodyStyle="{ padding: '14px 16px 12px' }">
        <referenceItem
          v-if="refList.length"
          v-model="refList"
          :previewItem="previousReferencePreview"
          @preview="setReferencePreview"
          @remove="removeVideoReference" />
        <div v-if="trumanNeeds" class="referenceHint">
          白模参考 · 本镜需要 {{ referenceSummary(trumanNeeds) }}。可编辑描述，白模视频单独一行，每人的色号、角色名和 @ 角色图放在同一行。
          <div v-if="trumanFormatNotice" role="status">{{ trumanFormatNotice }}</div>
        </div>
        <div v-else-if="candidateAssets.length" class="referenceHint">
          候选资产 {{ candidateAssets.length }} 张 · 本镜采用 {{ assetReferences.length }} 张。通过 @ 选择本镜资产；已固定的画风参考图随本次画风使用。
          <span v-if="assetReferences.length">本镜采用：{{ assetReferences.map(item => referenceFlow.findNode(item.source)?.data.label || '资产').join('、') }}</span>
        </div>
        <div v-else-if="frameMode" class="referenceHint">
          {{ continuationFirstFrame ? "续写：原片尾帧作为本段首帧提交；再连接一张图片时，它作为本段尾帧" : selectedMode === "startFrameOptional" ? "仅一张图片时作为尾帧；两张图片按顺序作为首帧、尾帧" : "图片引用按顺序作为首帧、尾帧" }}
        </div>
        <referenceUseEditor v-model="referenceUses" :sources="imageSources" :disabled="previousDisabled || choosingStyle"
          @direct="film.direct(directionTarget, '当前视频节点', $event.image)" />
        <castChoice v-model="data.castStages" :match="castMatch" :disabled="previousDisabled || choosingStyle" />
        <details v-if="continuityRows.length" class="shotAudit" :open="continuityIssues > 0">
          <summary>前后镜核对 · {{ continuityIssues ? continuityIssues + ' 处变化待核对' : '查看衔接记录' }}</summary>
          <section v-for="row in continuityRows" :key="row.id" class="auditRow">
            <strong>{{ row.label }}</strong>
            <div v-for="issue in row.changes" :key="issue" class="auditWarning">{{ issue }}</div>
            <div v-if="row.checks.length">{{ row.checks.join('、') }}</div>
            <div v-if="!row.changes.length && !row.checks.length">缺少可比较记录，请在连戏场记补充入镜和出镜状态。</div>
          </section>
          <small>仅核对已填的场记、角色造型和画幅。请在连戏场记确认剧情变化。</small>
        </details>
        <div class="directionTools">
          <el-button :icon="IconPlayerTrackNext" text :disabled="previousDisabled" @click.stop="previousShotPanel?.open()" title="承接上一镜，可选尾帧或末段视频">承接上一镜</el-button>
          <el-button v-if="data.continuation?.previousShot && canCompose" text :disabled="previousDisabled" @click.stop="previousShotPanel?.previewSeam()">预览接缝</el-button>
          <el-button text :disabled="previousDisabled || choosingStyle" @click.stop="film.direct(directionTarget, '当前视频节点', imageSources[0]?.image)">视觉导演</el-button>
          <performancePanel v-model="data.performance" :artId="film.art(directionTarget)" :original="performanceOriginal" :input="generationInput" :duration="data.duration"
            :model="selectedModel" :disabled="previousDisabled || choosingStyle" :previous="previousPerformance" :previousImage="previousImage">
            <template #previous>
              <img v-if="previousImage && boundFramePreview" class="previousFrame" :src="boundFramePreview" alt="前镜衔接帧" />
            </template>
          </performancePanel>
        </div>
        <div v-if="data.continuation" class="referenceHint continuationHint">
          <div>续写自「{{ data.continuation.sourceLabel || '上一段视频' }}」 · {{ data.continuation.previousShot?.adaptiveTail ? '自动跟随 · ' : '' }}{{ continuationSummary }}</div>
          <video v-if="boundClipPreview" class="boundClip" controls muted playsinline preload="metadata" :src="boundClipPreview" aria-label="本镜采用的参考末段" />
          <img v-if="boundFramePreview" class="boundFrame" :src="boundFramePreview" alt="本镜采用的衔接帧" />
          <div v-if="continuationWarning" class="continuationWarning" role="status">{{ continuationWarning }}</div>
          <label><input type="checkbox" :checked="data.continuation.autoCompose" :disabled="generating || deleting" @change="data.continuation.autoCompose = ($event.target as HTMLInputElement).checked" />生成完成后自动拼接成片</label>
        </div>
        <div class="videoPromptHeading"><b>视频提示词</b><el-button text :disabled="generating || deleting || uploading" @click="addAssetPromptReference().catch(error => showNodeError(error, '引用资产失败'))">@ 引用资产</el-button></div>
        <details v-if="blockingText" class="shotBlocking">
          <summary>本镜走位 · 视频运动</summary>
          <p>{{ blockingText }}</p>
        </details>
        <div v-if="blockingText" class="referenceHint" role="status">{{ blockingFrameStatus }}</div>
        <p v-if="writingSetupStyle(data.writingProduction).label">{{ writingSetupStyle(data.writingProduction).label }}</p>
        <el-button v-if="canReadProjectSetup()" text :disabled="generating || choosingStyle" @click="adoptProjectStyle">采用最新项目设定</el-button>
        <promptInput v-model="data.promptModel" v-model:text="data.prompt" :references="referenceMentions" :materials="materialMentions" :selectMaterial="selectMaterialReference" :selectAsset="selectAssetReference" placeholder="描述本镜头的动作、运镜和衔接要求，输入 @ 选择人物、场景或道具资产" expandable />
        <p v-if="referenceSelection.error || modelIssue || deliveryIssue" class="referenceHint" :class="{ castIssue: trumanNeeds }" role="status">{{ referenceSelection.error || modelIssue || deliveryIssue }}</p>
        <div v-if="selectedModel && !pendingRecovery" class="shotBudget">
          <span v-if="adoptedMedia">本镜 {{ adoptedMedia }}<template v-if="!modelIssue && modeLabel(selectedMode)"> · 当前模式 {{ modeLabel(selectedMode) }}</template></span>
          <span v-if="modelIssue && modelLimits(selectedModel)" class="auditWarning">可用模式 {{ modelLimits(selectedModel) }}</span>
          <span v-if="limitChange" class="auditWarning" role="status">{{ limitChange }} <button type="button" @click.stop="limitChange = ''">知道了</button></span>
          <div v-if="generationInput && !deliveryIssue && !referenceSelection.error" class="priceRow">
            <span>本镜预估{{ data.duration ? ' · ' + data.duration + ' 秒' : '' }}{{ data.resolution ? ' · ' + data.resolution : '' }}</span>
            <mediaPrice v-if="selectedModel.supportsPrice" :input="{ ...generationInput, mediaType: 'video' }" :supported="true" />
            <span v-else>供应商未提供预估价</span>
          </div>
        </div>
        <label class="defaultModelFollow"><input type="checkbox" :checked="data.followDefaultModel !== false" :disabled="generating || deleting" @change="data.followDefaultModel = ($event.target as HTMLInputElement).checked" />使用全局默认模型</label>
        <div class="promptFooter">
          <el-select
            :modelValue="selectedModel ? data.model : ''"
            class="modelSelect"
            filterable
            :loading="modelsLoading"
            :disabled="generating || deleting"
            placeholder="选择模型"
            aria-label="生成模型"
            noDataText="请先在设置中添加视频模型"
            placement="top-start"
            @update:modelValue="data.followDefaultModel = false; data.model = $event"
            @visible-change="(visible) => visible && loadModels().catch((error) => showNodeError(error, '模型读取失败'))">
            <template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template>
            <template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template>
            <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
              <el-option
                v-for="item in provider.models"
                :key="item.modelId"
                :class="{ castModel: trumanNeeds }"
                :disabled="trumanOptions.get(item)?.supported === false"
                :label="item.label"
                :value="JSON.stringify([item.providerId, item.modelId])">
                <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" />
                <small v-if="trumanNeeds">{{ trumanOptions.get(item)?.label }}</small>
              </el-option>
            </el-option-group>
          </el-select>
          <generationSettings
            v-model:duration="data.duration"
            v-model:resolution="data.resolution"
            v-model:ratio="data.ratio"
            :mode="data.mode"
            @update:mode="chooseMode"
            v-model:generateAudio="data.generateAudio"
            v-model:other="data.other"
            :ratios="ratioOptions"
            :model="selectedModel"
            :disabled="generating || deleting || !selectedModel" />
          <div class="generationActions">
            <el-button v-if="pendingRecovery" class="sendButton" :icon="IconPlayerStop" :loading="cancelling" :disabled="deleting || uploading" title="放弃任务" aria-label="放弃任务" @click="generationState.cancel().catch(error => showNodeError(error, '停止生成失败'))" />
            <el-button
              class="sendButton"
              :icon="generating ? IconPlayerStop : IconArrowUp"
              :disabled="cancelling || deleting || uploading || previousShotPanel?.busy || (!generating && !pendingRecovery && (!generationPrompt || !selectedModel || !!previousModeError || !!trumanIssue))"
              :title="generating ? '停止生成' : pendingRecovery ? '复查任务' : '生成视频'"
              :aria-label="generating ? '停止生成' : pendingRecovery ? '复查任务' : '生成视频'"
              @click="generating ? generationState.cancel().catch(error => showNodeError(error, '停止生成失败')) : startGeneration().catch((error) => showNodeError(error, '视频生成失败'))" />
          </div>
        </div>
      </el-card>
      </template>
      </mediaPanel>
    </template>
  </nodeSkeleton>
  <videoActions ref="actions" :file="outputFile" :src="previewUrl" :disabled="generating || deleting || uploading" />
  <videoRetakeEntry ref="retake" :node="node" :file="outputFile" :disabled="generating || deleting || uploading || actions?.processing" />
  <videoContinuation ref="continuation" :file="outputFile" :disabled="generating || deleting || uploading" />
  <previousShot ref="previousShotPanel" :link="data.continuation" :model="selectedModel" :output="outputFile" :disabled="previousDisabled" @apply="applyPreviousShot" />
</template>

<script setup lang="ts">
import { useNodeCaller } from "@lum/node-shared/canvasBatch";
const checkScript = useNodeCaller();
let verifyingSource = false;
import { filmPromptLimit, useFilmMemory } from "@lum/node-shared/useFilmMemory";
import castChoice from "@lum/node-shared/castChoice.vue";
import { missingCast } from "@lum/node-shared/filmMemory";
import { continuityAudit, modeLabel, modelLimits } from "./shotAudit";
import { referenceUsePrompt } from "@lum/node-shared/referenceUse";
import referenceUseEditor from "@lum/node-shared/referenceUseEditor";
import { appendPerformance, performanceProblem, previousIdentity, type PerformanceDirection } from "@lum/node-shared/performance";
import performancePanel from "@lum/node-shared/performancePanel";
import { toRaw, computed, nextTick, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElButton, ElCard, ElSelect, ElOption, ElOptionGroup, ElLoading, ElDropdown, ElDropdownMenu, ElDropdownItem } from "element-plus";
import { IconCameraAi, IconSparkles, IconArrowUp, IconPlayerStop, IconTransfer, IconMusic, IconLayersSubtract, IconScissors, IconMovie, IconPhotoScan, IconPlayerSkipBack, IconPlayerSkipForward, IconPlayerTrackNext, IconArrowsJoin } from "@tabler/icons-vue";
import { nodeSkeleton, nodeTools, useNode, z, type NodeMediaModel, type NodeMediaValue, type NodeVideoRequest, type NodeHandle, type NodeInputValue } from "@lum/nodes-scaffold/runtime";
import { groupNodeModels } from "@lum/node-shared/groupNodeModels";
import modelLabel from "@lum/node-shared/modelLabel";
import mediaPanel from "@lum/node-shared/mediaPanel";
import generationNotice from "@lum/node-shared/generationNotice";
import { showNodeError } from "@lum/node-shared/showNodeError";
import { useDefaultModel } from "@lum/node-shared/useDefaultModel";
import { registerGenerationPreview, useNodeGeneration } from "@lum/node-shared/useNodeGeneration";
import { useModelForm } from "@lum/node-shared/useModelForm";
import { useNodeReferences } from "@lum/node-shared/useNodeReferences";
import { canReadProjectSetup, previewProjectStyle, type NodeProjectAppearance } from "@lum/node-shared/projectSetupBridge";
import { removeWritingSetupStyle, writingSetupStyle, type WritingSetupSnapshot } from "@lum/node-shared/writingSetup";
import { referencePromptModel } from "@lum/node-shared/promptText";
import type { TrumanCast } from "@lum/node-shared/trumanCast";
import promptInput from "@lum/node-shared/promptInput";
import videoPlayer from "@lum/node-video/videoPlayer";
import { getMediaMimeType, videoDownloadName } from "@lum/node-shared/mediaTypes";
import { videoRetakeSubmissionSchema, type VideoRetakeState, type VideoRetakeSubmission } from "@lum/node-video/videoRetakeState";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import videoActions from "@lum/node-video/videoActions";
import videoRetakeEntry from "@lum/node-video/videoRetakeEntry";
import videoContinuation from "@lum/node-video/videoContinuation";
import { adaptTail, nearestVideoRatio, type VideoContinuationLink } from "@lum/node-video/videoContinuationPlan";
import videoEnhancementEntry from "@lum/node-shared/videoEnhancementEntry";
import referenceItem from "@lum/node-shared/referenceItem";
import mediaHistory from "@lum/node-shared/mediaHistory";
import mediaPrice from "@lum/node-shared/mediaPrice";
import generationSettings from "./components/generationSettings.vue";
import previousShot from "./components/previousShot.vue";
import { readPreviousPerformance, readVideoPrompt, isVideoAssetReference, selectVideoReferences } from "./videoPromptContext";
import { fitsReferences, referenceCounts, referenceLimits, referenceSummary, trumanModelInfo, validateTrumanPrompt, verifyTrumanFiles } from "./trumanReferences";
import shotDesignBar from "./shotDesign/shotDesignBar.vue";
import { shotDesignPrompt, type ShotDesign } from "./shotDesign/catalog";
import { availableBlockingFrames, frameLayout, isFrameMode, readBlockingFrame, type BlockingFrames } from "./blockingFrames";

defineOptions({
  inheritAttrs: false,
  icon: IconCameraAi,
  handles: [
    { id: "in", type: "target", dataType: ["IMAGE", "VIDEO", "AUDIO", "STRING"], label: "图片、视频、音频、文本输入" },
    { id: "video", type: "source", dataType: "VIDEO", label: "视频输出" },
  ] satisfies NodeHandle[],
});
const vLoading = ElLoading.directive;
const { id, node, nodeProps, nodeEvent, outputs, files, ai, updateNodeInternals } = useNode({
  label: "视频",
});
const film = useFilmMemory();
const directionTarget = `node:${id}`;
type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;
const data = computed(() => node.data as {
  mediaImported?: boolean;
  importedRatio?: string;
  trumanCast?: TrumanCast;
  performance?: PerformanceDirection;
  castStages?: Record<string, string>;
  shotBlocking?: { video?: unknown; startFrame?: unknown; endFrame?: unknown; storyboardNodeId?: string };
  shotSource?: { ownerId: string; shotId: string };
  shotBatchStamp?: string;
  prompt: string; promptModel: PromptModel; model: string; followDefaultModel?: boolean; duration?: number;
  resolution: string; ratio: string; mode: string; generateAudio: boolean; other: Record<string, unknown>;
  identityReferences: string[]; promptReferenceSelection?: boolean; shotDesign: ShotDesign; continuation?: VideoContinuationLink;
  writingProduction?: Partial<NodeProjectAppearance> & {clipId?: string; setupSnapshots?: WritingSetupSnapshot[]; styleOverride?: string; referenceEdges?: {source: string}[]; referenceNodeId?: string};
});
data.value.prompt ??= "";
data.value.promptModel ??= [];
data.value.model ??= "";
data.value.resolution ??= "";
data.value.mode ??= "";
data.value.generateAudio ??= true;
data.value.ratio ??= "9:16";
data.value.other ??= {};
data.value.identityReferences ??= [];
data.value.shotDesign ??= {};
const { refList, referenceMentions, materialMentions, selectMaterialReference: connectMaterial, selectAssetReference: connectAsset,
  setReferencePreview, removeReference, referenceUses, imageReferenceSource } = useNodeReferences();
const referenceFlow = useVueFlow();
const candidateAssets = computed(() => refList.value.filter(item => isVideoAssetReference(item, referenceFlow.getNodes.value, data.value.identityReferences)));
type GenerationReference = NodeInputValue & {projectStyle?: true; previousShot?: true};

function validatePromptReferences(prompt: string, references: readonly NodeInputValue[]) {
  for (const match of prompt.matchAll(/\{\{ref (\d+)\}\}/g)) {
    const reference = references[Number(match[1]) - 1];
    if (!reference) throw Error("提示词中的参考编号已失效，请重新 @ 选择对应资产");
    if (reference.dataType === "STRING" && !reference.value?.trim()) {
      throw Error(`参考 ${match[1]} 的文本为空，请补充内容或移除提示词中的引用`);
    }
  }
}

// 预览回写到 @ 素材列表时会重新解析提示词，衔接媒体只跟随已绑定的原片和选区。
const previousReference = computed<GenerationReference | undefined>(() => {
  const link = data.value.continuation, shot = link?.previousShot;
  if (!link || !shot) return;
  return {
    source: link.sourceNodeId, sourceHandle: link.sourceHandleId, previousShot: true,
    ...(link.method === "video"
      ? {dataType: "VIDEO" as const, value: {url: shot.referencePath, mimeType: "video/mp4"}}
      : {dataType: "IMAGE" as const, value: {url: shot.referencePath, mimeType: "image/png"}}),
  };
});

function readGenerationReferences() {
  const cast = data.value.trumanCast;
  if (cast) validateTrumanPrompt(cast, data.value.promptModel, refList.value);
  const prompt = readVideoPrompt(node, referenceMentions.value);
  const selected = selectVideoReferences(prompt, refList.value, referenceFlow.getNodes.value, data.value.identityReferences, data.value.promptReferenceSelection);
  // 编辑器引用已重排，连接正文的编号仍指向现有请求中的真实引用。
  validatePromptReferences(selected.prompt, selected.references);
  for (const reference of selected.references) {
    if (reference.dataType === "STRING" && reference.value) validatePromptReferences(reference.value, selected.references);
  }
  const references: GenerationReference[] = [...selected.references];
  let generationText = selected.prompt;
  const link = data.value.continuation, shot = link?.previousShot;
  const reference = previousReference.value;
  if (link && shot && reference) {
    // 已连入的原视频在原引用编号处替换；在画布上直接挑选的素材追加，不移动其他 @ 引用。
    const inherited = shot.inheritedReference;
    const matches = references.flatMap((item, index) => (
      (item.dataType === "VIDEO" && item.source === link.sourceNodeId && item.sourceHandle === link.sourceHandleId)
      || (inherited && item.source === inherited.source && item.sourceHandle === inherited.handle)
    ) ? [index] : []);
    const [first, ...duplicates] = matches;
    if (first === undefined) references.push(reference);
    else {
      references[first] = reference;
      // 旧续写线及新选原片同时连入时，两处 @ 都指向同一份衔接素材。
      if (duplicates.length) {
        const remap = (value: string) => value.replace(/\{\{ref (\d+)\}\}/g, (_, number: string) => {
          const index = Number(number) - 1;
          const position = duplicates.includes(index) ? first : index - duplicates.filter(duplicate => duplicate < index).length;
          return `{{ref ${position + 1}}}`;
        });
        generationText = remap(generationText);
        for (const index of duplicates.reverse()) references.splice(index, 1);
        references.forEach((item, index) => { if (item.dataType === "STRING" && item.value) references[index] = {...item, value: remap(item.value)}; });
      }
    }
    if (link.method === "video" && link.tailFramePath) references.push({
      source: link.sourceNodeId, sourceHandle: "previousShotTailImage", previousShot: true, dataType: "IMAGE", value: {url: link.tailFramePath, mimeType: "image/png"},
    });
  }
  const image = data.value.writingProduction?.projectStyleImage;
  if (image) references.push({source: id, sourceHandle: "projectStyleImage", dataType: "IMAGE", value: {url: image.path, mimeType: image.mimeType}, projectStyle: true});
  if (cast) {
    for (const input of refList.value) {
      if (input.dataType !== "IMAGE" && input.dataType !== "VIDEO") continue;
      const label = referenceFlow.findNode(input.source)?.data.label || "参考素材";
      if (!input.value) throw Error(`「${label}」缺少参考内容，请补充素材或移除连线。`);
      if (!references.includes(input)) throw Error(`「${label}」未被本镜采用，请在提示词中 @ 该素材或检查多余的连线和上一镜设置。`);
    }
  }
  return {prompt: generationText, references};
}

const referenceSelection = computed(() => {
  try { return {selected: readGenerationReferences(), error: ""}; }
  catch (error) { return {selected: undefined, error: error instanceof Error ? error.message : "镜头引用读取失败"}; }
});
const selectedReferences = computed(() => referenceSelection.value.selected && referencesForMode(referenceSelection.value.selected, selectedMode.value));
// 仅替换卡片预览，拖动排序及移除操作仍对应画布连线。
function previousReferencePreview(item: NodeInputValue): NodeInputValue {
  const link = data.value.continuation;
  if (!link?.previousShot) return item;
  const inherited = link.previousShot.inheritedReference;
  if ((item.source === link.sourceNodeId && item.sourceHandle === link.sourceHandleId)
    || (item.source === inherited?.source && item.sourceHandle === inherited.handle)) {
    return previousReference.value ?? item;
  }
  return item;
}
function castText(prompt: string, references: GenerationReference[]) {
  return [prompt, ...references.filter(ref => !ref.projectStyle && !ref.previousShot).map(ref =>
    ref.dataType === "STRING" ? ref.value : referenceFlow.findNode(ref.source)?.data.label)].filter(Boolean).join("\n");
}
const castMatch = computed(() => castText(selectedReferences.value?.prompt ?? data.value.prompt, selectedReferences.value?.references ?? []));
const performanceOriginal = computed(() => {
  const text = (selectedReferences.value?.references ?? []).flatMap((item, index) =>
    item.dataType === "STRING" && item.value?.trim() ? [`参考 ${index + 1}：\n${item.value.trim()}`] : []);
  return [data.value.prompt, ...text].filter(Boolean).join("\n\n");
});
const previousPerformance = computed(() => {
  try { return readPreviousPerformance(node, referenceFlow.getNodes.value); }
  catch { return undefined; }
});
const continuityRows = computed(() => continuityAudit(node, referenceFlow.getNodes.value, previousPerformance.value?.sourceId, film.read(), castMatch.value));
const continuityIssues = computed(() => continuityRows.value.reduce((n,item) => n + item.changes.length,0));
const assetReferences = computed(() => (selectedReferences.value?.references ?? []).filter(item => !item.projectStyle && !item.previousShot && isVideoAssetReference(item, referenceFlow.getNodes.value, data.value.identityReferences)));
const requiresImageReferenceMode = computed(() => assetReferences.value.length > 0 || selectedReferences.value?.references.some(item => item.projectStyle) === true);
async function selectAssetReference() {
  const reference = await connectAsset();
  if (reference?.dataType === "IMAGE" && !data.value.identityReferences.includes(reference.id)) data.value.identityReferences.push(reference.id);
  return reference;
}
async function selectMaterialReference(referenceId: string) {
  const material = materialMentions.value.find(item => item.id === referenceId);
  const reference = await connectMaterial(referenceId);
  if (reference?.dataType === "IMAGE" && material && !referenceFlow.findNode(material.source)?.data.writingSource?.sourceKey?.startsWith("shot:") && !data.value.identityReferences.includes(reference.id)) data.value.identityReferences.push(reference.id);
  return reference;
}
async function addAssetPromptReference() {
  const reference = await selectAssetReference();
  if (!reference || disposed || generating.value || deleting.value || uploading.value) return;
  const prompt = readVideoPrompt(node, referenceMentions.value);
  const nextPrompt = `${prompt}\n保持资产外观：${reference.value}（${reference.label || reference.name}）`;
  data.value.promptModel = referencePromptModel(nextPrompt, referenceMentions.value);
  data.value.prompt = nextPrompt;
  data.value.promptReferenceSelection = true;
}
watch(refList, values => {
  const production = data.value.writingProduction;
  if (!production || data.value.prompt.trim() !== "按连接的分镜制作说明和参考图完成本胶卷。") return;
  const brief = values.find(value => value.dataType === "STRING" && referenceFlow.findNode(value.source)?.data.writingSource?.sourceKey === `clip:${production.clipId}`);
  if (brief?.dataType !== "STRING" || !brief.value?.trim()) return;
  const prompt = brief.value;
  data.value.promptModel = referencePromptModel(prompt, referenceMentions.value); data.value.prompt = prompt;
});
const models = shallowRef<NodeMediaModel[]>([]);
const modelsLoading = ref(false);
const uploading = ref(false);
const fileInput = ref<HTMLInputElement>();
let disposed = false;
const deleting = ref(false);
const player = ref<InstanceType<typeof videoPlayer>>();
const actions = ref<InstanceType<typeof videoActions>>();
const retake = ref<InstanceType<typeof videoRetakeEntry>>();
const continuation = ref<InstanceType<typeof videoContinuation>>();
const previousShotPanel = ref<InstanceType<typeof previousShot>>();
const videoWidth = ref(0);
let generationController: AbortController | undefined;
const retakeData = computed(() => node.data as typeof node.data & { videoRetakeEditor?: string; videoRetakeAttempt?: VideoRetakeSubmission; videoRetakeResult?: { taskId: string; path: string; mimeType: string }; mediaTask?: import("@lum/node-shared/useNodeGeneration").NodeGenerationTask });
const retakeModes: Record<string, string> = { singleImage: "选区首帧", startEndRequired: "选区首尾帧（必填）", endFrameOptional: "选区首尾帧", startFrameOptional: "选区首尾帧" };
const retakeSummary = computed(() => {
  const submission = retakeData.value.videoRetakeAttempt;
  if (!submission) return;
  const request = submission.request;
  const native = request.operation === "edit";
  const requestRange = request.sourceRange as { start?: unknown; end?: unknown } | undefined;
  let range = submission.sourceRange;
  if (!range && typeof requestRange?.start === "number" && typeof requestRange.end === "number") {
    range = { start: requestRange.start, end: requestRange.end };
  }
  if (!range) {
    const history = referenceFlow.findNode(submission.sourceNodeId)?.data.videoRetake as VideoRetakeState | undefined;
    range = history?.attempts?.find(item => item.id === submission.taskId && item.childNodeId === id
      && JSON.stringify(item.submission) === JSON.stringify(submission))?.range;
  }
  return {
    taskId: submission.taskId,
    method: native ? "原生视频编辑" : "参考帧再生成",
    mode: typeof request.mode === "string" ? retakeModes[request.mode] ?? request.mode : native ? "原生编辑" : "未记录",
    range: range ? `${range.start}–${range.end} 秒` : "未记录",
    duration: typeof request.duration === "number" ? `${request.duration} 秒` : "未记录",
    resolution: typeof request.resolution === "string" ? request.resolution : "供应商默认",
    model: [request.providerId, request.modelId].filter(value => typeof value === "string").join(" / "),
  };
});
const retakePersistence = useNodePersistence();
const blockingText = computed(() => {
  const text = data.value.shotBlocking?.video;
  if (retakeData.value.videoRetakeAttempt || typeof text !== "string") return "";
  return text.slice(0, 8000).replaceAll("{", "｛").replaceAll("}", "｝").trim();
});
const requestedFrames = computed<BlockingFrames>(() => blockingText.value ? {
  start: readBlockingFrame(data.value.shotBlocking?.startFrame),
  end: readBlockingFrame(data.value.shotBlocking?.endFrame),
} : {});
const blockingFrames = shallowRef<BlockingFrames>({});
const checkingFrames = ref(false);
const frameRevision = ref(0);
let preparingFrames = false;
let frameInspection: Promise<void> | undefined;
watch([requestedFrames, () => retakePersistence?.()?.directory, frameRevision], ([requested], _, onCleanup) => {
  let current = true;
  onCleanup(() => { current = false; });
  checkingFrames.value = !!(requested.start || requested.end);
  blockingFrames.value = {};
  frameInspection = undefined;
  if (checkingFrames.value) {
    frameInspection = Promise.resolve().then(() => availableBlockingFrames(requested, files.getWorkspaceFiles()))
      .then(available => { if (current) blockingFrames.value = available; })
      .catch(() => { /* 工作区不可读时保留文字约束。 */ })
      .finally(() => { if (current) checkingFrames.value = false; });
  }
}, { immediate: true, flush: "sync" });
const choosingStyle = ref(false);
async function adoptProjectStyle() {
  if (choosingStyle.value || generating.value) return;
  choosingStyle.value = true;
  try {
    const context = retakePersistence?.();
    const appearance = await previewProjectStyle(writingSetupStyle(data.value.writingProduction));
    if (!appearance.projectStyle) return;
    if (!context || retakePersistence?.()?.canvasPath !== context.canvasPath || referenceFlow.findNode(id) !== node || generating.value) throw Error("画布或节点已变化，请重试");
    const nextId = crypto.randomUUID();
    const {prompt, promptModel, model, duration, resolution, ratio, mode, generateAudio, other, identityReferences, promptReferenceSelection, shotDesign} = data.value;
    const cleaned = removeWritingSetupStyle(prompt, writingSetupStyle(data.value.writingProduction).text);
    const current = data.value.writingProduction;
    referenceFlow.addNodes({id: nextId, type: node.type, position: {x:node.position.x+440, y:node.position.y}, data: {
      label: `${node.data.label || '视频生成'} · 新画风`,prompt:cleaned,promptModel:cleaned===prompt ? structuredClone(toRaw(promptModel)) : referencePromptModel(cleaned,referenceMentions.value),model,duration,resolution,ratio,mode,generateAudio,
      other:structuredClone(toRaw(other)),identityReferences:[...identityReferences],promptReferenceSelection,shotDesign:structuredClone(toRaw(shotDesign)),
      ...(data.value.trumanCast ? { trumanCast: structuredClone(toRaw(data.value.trumanCast)), referenceOrder: { in: referenceMentions.value.map(item => item.id) } } : {}),
      ...(Object.keys(referenceUses.value).length ? { referenceUses: structuredClone(referenceUses.value) } : {}),
      ...(data.value.performance ? { performance: structuredClone(toRaw(data.value.performance)) } : {}),
      ...(data.value.castStages ? { castStages: { ...data.value.castStages } } : {}),
      writingProduction:{setupSnapshots:current?.setupSnapshots ? structuredClone(toRaw(current.setupSnapshots)) : undefined,...appearance},
    }});
    referenceFlow.addEdges(referenceFlow.getEdges.value.filter(edge => edge.target===id && !referenceFlow.findNode(edge.source)?.data.writingSource?.sourceKey?.startsWith("styleRef:"))
      .map(edge => ({id:crypto.randomUUID(), source:edge.source, sourceHandle:edge.sourceHandle, target:nextId, targetHandle:edge.targetHandle})));
    await context.save();
  } catch (error) {showNodeError(error,"采用项目画风失败");} finally {choosingStyle.value=false;}
}
const generationState = useNodeGeneration(outputs, () => generationController?.abort(), { ai,
  assertTask(task) {
    const saved = task.recoveryData as { videoRetake?: VideoRetakeSubmission } | undefined;
    if (!saved?.videoRetake) return;
    if (task.taskId !== saved.videoRetake.taskId || JSON.stringify(retakeData.value.videoRetakeAttempt) !== JSON.stringify(saved.videoRetake)
      || retakeData.value.videoRetakeEditor !== retakeEditorIdentity()) throw Error("重拍子节点已被改作其他用途，原任务仍保留，请恢复原配置后查询");
  },
  stageOutput(task) {
    const saved = task.recoveryData as {previousShotPath?: string; dropFirstFrame?: boolean} | undefined;
    const link = data.value.continuation;
    if (saved?.previousShotPath && link?.previousShot?.referencePath === saved.previousShotPath && task.state === "succeeded" && outputs.value.video?.dataType === "VIDEO") {
      const shot = link.previousShot, previous = shot.resultPath, drop = link.dropFirstFrame;
      shot.resultPath = outputs.value.video.value.url;
      link.dropFirstFrame = saved.dropFirstFrame === true;
      return () => { shot.resultPath = previous; link.dropFirstFrame = drop; };
    }
    if (retakeData.value.videoRetakeAttempt?.taskId !== task.taskId || task.state !== "succeeded") return;
    const output = outputs.value.video;
    if (output?.dataType !== "VIDEO") return;
    const previous = retakeData.value.videoRetakeResult;
    retakeData.value.videoRetakeResult = { taskId: task.taskId, path: output.value.url, mimeType: output.value.mimeType };
    return () => { retakeData.value.videoRetakeResult = previous; };
  },
});
const { generating, pendingRecovery, cancelling, submissionNotice } = generationState;
useDefaultModel(data, models, generating);
let generation: Promise<void> | undefined;
let modelsRequest: Promise<void> | undefined;
watch(generating, value => { if (!value && !disposed && !deleting.value && !models.value.length) void loadModels().catch(error => showNodeError(error, "模型读取失败")); });
// ACT: 供应商未声明视频比例范围，沿用界面的通用比例，具体支持范围由供应商校验。
const ratioOptions = ["16:9", "9:16", "1:1", "4:3", "3:4"];
const selectedModel = computed(() => models.value.find((item) => JSON.stringify([item.providerId, item.modelId]) === data.value.model));
// 正在生成和待复查的任务继续使用提交时的素材。切换模型时只换本镜采用的尾部素材。
watch([selectedModel, () => data.value.continuation, generating, pendingRecovery], ([choice, link, running, pending]) => {
  if (!choice || !link?.previousShot?.adaptiveTail || running || pending) return;
  const active = adaptTail(link, choice);
  if (active !== link) data.value.continuation = active;
}, { immediate: true, flush: "sync" });
const limitChange = ref("");
watch(() => modelLimits(selectedModel.value), (after, before) => {
  limitChange.value = before && after ? "模型参考限制已变化 · 原为 " + before + "，现为 " + after : "";
});
useModelForm(data, selectedModel);
const selectedMode = computed(() => selectedModel.value?.mode?.find((item) => JSON.stringify(item) === data.value.mode) as NodeVideoRequest["mode"]);
const frameMode = computed(() => isFrameMode(selectedMode.value));
const matchingModes = computed(() => getMatchingModes(selectedModel.value));
const trumanNeeds = computed(() => {
  const cast = data.value.trumanCast;
  if (!cast) return;
  const selected = referenceSelection.value.selected;
  return selected ? referenceCounts(selected.references) : { image: cast.actors?.length ?? 0, video: 1, audio: 0 };
});
const trumanOptions = computed(() => {
  const needs = trumanNeeds.value;
  return new Map(needs ? models.value.map(choice => [choice, trumanModelInfo(choice, needs)]) : []);
});
const trumanFormatNotice = computed(() => {
  const { trumanCast: cast, duration, ratio } = data.value;
  if (!cast?.duration || !cast.ratio || !duration || !ratio) return "";
  const seconds = Number(cast.duration.toFixed(2));
  return seconds === duration && cast.ratio === ratio ? ""
    : `白模原片 ${seconds} 秒 · ${cast.ratio}，当前生成 ${duration} 秒 · ${ratio}。请核对动作节奏和构图。`;
});

function trumanModelError(choice: NodeMediaModel) {
  const needs = trumanNeeds.value, option = trumanOptions.value.get(choice);
  if (needs && option && !option.supported) {
    return `本镜需同时参考 ${referenceSummary(needs)}，当前模型${option.label}，请更换模型。`;
  }
}

function isShotStoryboard(item: GenerationReference) {
  const shot = data.value.shotSource, source = referenceFlow.findNode(item.source);
  const storyboardId = data.value.shotBlocking?.storyboardNodeId;
  return (!storyboardId || storyboardId === item.source) && item.dataType === "IMAGE" && !item.previousShot && !item.projectStyle && !!shot?.ownerId && !!shot?.shotId
    && source?.type === "remote-imageGenerationNode" && source.data.shotSource?.ownerId === shot.ownerId && source.data.shotSource?.shotId === shot.shotId;
}

function referencesForMode(selected: ReturnType<typeof readGenerationReferences>, mode: unknown) {
  if (!blockingText.value) return selected;
  // 脚本自动连入的本镜分镜是默认起镜。保留显式点名的图；只在默认图被替代时重排其他引用。
  const { prompt, references } = selected;
  const named = new Set([prompt, ...references.flatMap(item => item.dataType === "STRING" && item.value ? [item.value] : [])]
    .flatMap(text => [...text.matchAll(/\{\{ref\s+(\d+)\}\}/g)].map(match => Number(match[1]) - 1)));
  const frames = blockingFrames.value;
  const hasOtherImage = references.some(item => item.dataType === "IMAGE" && !isShotStoryboard(item));
  const indexes = references.flatMap((item, index) => {
    if (named.has(index) || !isShotStoryboard(item) || item.dataType !== "IMAGE") return [index];
    const path = item.value?.url;
    if (!path || !readBlockingFrame(item.value) || mode === "text") return [];
    if ((!frames.start && path === requestedFrames.value.start?.path) || (!frames.end && path === requestedFrames.value.end?.path)) return [];
    if (isFrameMode(mode) && ((frames.start || frames.end) && hasOtherImage || frames.start && path !== frames.start.path
      || frames.end?.path === path && frames.start?.path !== path)) return [];
    return [index];
  });
  if (indexes.length === references.length) return selected;
  const remap = (text: string) => text.replace(/\{\{ref\s+(\d+)\}\}/g, (_, number: string) => "{{ref " + (indexes.indexOf(Number(number) - 1) + 1) + "}}");
  return { prompt: remap(prompt), references: indexes.map(index => {
    const item = references[index]!;
    return item.dataType === "STRING" && item.value ? {...item, value: remap(item.value)} : item;
  }) };
}

function getMatchingModes(choice?: NodeMediaModel) {
  const selected = referenceSelection.value.selected;
  if (!selected) return [];
  return (choice?.mode ?? []).filter((mode) => {
    const { references } = referencesForMode(selected, mode);
    const counts = referenceCounts(references);
    const { image, video, audio } = counts;
    const link = data.value.continuation;
    // 仅支持图片参考的模型可以接收尾帧，但不会把图片当作精确首帧。
    if (link?.previousShot && link.method === "frame" && Array.isArray(mode) && !mode.some(item => /^imageReference:[1-9]/.test(item))) return false;
    if (Array.isArray(mode)) return image + video + audio > 0 && fitsReferences(counts, referenceLimits(mode));
    // 资产外观和画风图必须使用参考模式，不能作为首尾帧。
    if (requiresImageReferenceMode.value) return false;
    if (mode === "text") return image + video + audio === 0;
    if (video || audio) return false;
    if (mode === "singleImage") return image === 1;
    if (isFrameMode(mode) && (blockingFrames.value.start || blockingFrames.value.end)) {
      return collectMedia(references, mode).frames.fits;
    }
    if (mode === "startEndRequired") return image === 2;
    return ["endFrameOptional", "startFrameOptional"].includes(mode) && image >= 1 && image <= 2;
  });
}

function getDurations(choice: NodeMediaModel) {
  return [...new Set((choice.durationResolutionMap ?? []).flatMap((item) => item.duration))].sort((a, b) => a - b);
}

function getResolutions(choice: NodeMediaModel, duration?: number) {
  // ACT: 当前视频分辨率使用 p 单位；出现其他单位时再统一换算。
  return [...new Set((choice.durationResolutionMap ?? []).filter((item) => item.duration.includes(duration!)).flatMap((item) => item.resolution))]
    .sort((left, right) => (Number.parseFloat(left) || Infinity) - (Number.parseFloat(right) || Infinity));
}
// ACT: 引用改变时只替换不适用的模式；普通媒体优先作为参考，避免自动变成首尾帧。
let automaticMode: string | undefined;
function chooseMode(mode: string) {
  automaticMode = undefined;
  data.value.mode = mode;
}
watch([selectedModel, matchingModes, selectedReferences, () => data.value.mode, checkingFrames], ([choice, matches, selected]) => {
  // 引用校验出错时无法推断可用模式。保留用户选择，修正引用后再重新判断。
  if (!choice || !selected || checkingFrames.value) return;
  const { start, end } = blockingFrames.value;
  let stagedMode: string | undefined, usedFrames = 0;
  if (start || end) for (const mode of ["endFrameOptional", "startEndRequired", "startFrameOptional"]) {
    if (!matches.includes(mode)) continue;
    const plan = collectMedia(referencesForMode(referenceSelection.value.selected!, mode).references, mode).frames;
    const score = Number(!!start && start.path === plan.firstFrame?.path) + Number(!!end && end.path === plan.lastFrame?.path);
    if (score > usedFrames) { stagedMode = mode; usedFrames = score; }
  }
  if (matches.some(item => JSON.stringify(item) === data.value.mode)
    && (!stagedMode || automaticMode !== data.value.mode || data.value.mode === JSON.stringify(stagedMode))) return;
  const modes = choice.mode ?? [];
  // 续写的尾帧要当首帧用：优先选首尾帧模式（供应商按 first_frame 提交），其次单图，最后才是参考模式；
  // 单图在部分供应商那里只是参考图。尾帧连线还没送达时也先按首帧模式预选，
  // 否则会先落到参考模式，连线到达后因为参考模式同样适用而不再改回来。
  const continuing = data.value.continuation?.method === "frame";
  const firstFrameMode = (items: typeof modes) => continuing
    ? items.find((item) => item === "endFrameOptional") ?? items.find((item) => item === "startFrameOptional") ?? items.find((item) => item === "singleImage") : undefined;
  const mode = stagedMode ?? firstFrameMode(matches) ?? matches.find(Array.isArray) ?? matches.find((item) => item === "singleImage")
    ?? matches.find((item) => item === "endFrameOptional") ?? matches[0]
    ?? modes.find((item) => JSON.stringify(item) === data.value.mode) ?? firstFrameMode(modes) ?? modes.find(Array.isArray) ?? modes[0];
  automaticMode = mode === undefined ? "" : JSON.stringify(mode);
  data.value.mode = automaticMode;
}, { flush: "sync" });
// ACT: 参数在节点内归一化，未选中、未挂载底部设置时也可由 Agent 直接生成。
watch([selectedModel, () => data.value.duration], ([choice]) => {
  if (!choice) return;
  const durations = getDurations(choice);
  if (!durations.includes(data.value.duration!)) {
    const seconds = data.value.trumanCast?.duration;
    data.value.duration = seconds ? durations.find(value => value >= seconds) ?? durations.at(-1) : durations[0];
  }
  const resolutions = getResolutions(choice, data.value.duration);
  if (!resolutions.includes(data.value.resolution)) data.value.resolution = resolutions[0] ?? "";
  if (!ratioOptions.includes(data.value.ratio)) data.value.ratio = data.value.trumanCast ? "16:9" : "9:16";
  if (choice.audio !== "optional") data.value.generateAudio = choice.audio === true;
}, { flush: "sync" });
const modelGroups = computed(() => groupNodeModels(models.value));
function removeVideoReference(item: NodeInputValue) {
  if (previousReferencePreview(item) !== item) {
    if (previousDisabled.value || previousShotPanel.value?.busy) return;
    applyPreviousShot(undefined);
  }
  removeReference(item);
}

function applyPreviousShot(link?: VideoContinuationLink, ratio?: string) {
  const old = data.value.continuation;
  if (link?.previousShot && old) {
    // 切换上一镜时沿用原来的连线位置，避免把先前绑定的整段视频重新作为普通素材上传。
    const source = old.previousShot || old.method === "video" ? old.sourceNodeId : old.tailFrameNodeId;
    const handle = !old.previousShot && old.method === "frame" ? "image" : old.sourceHandleId;
    const inherited = old.previousShot?.inheritedReference;
    if (inherited) link.previousShot.inheritedReference = inherited;
    else if (source && (source !== link.sourceNodeId || handle !== link.sourceHandleId)
      && refList.value.some(item => item.source === source && item.sourceHandle === handle)) {
      link.previousShot.inheritedReference = {source, handle};
    }
  }
  data.value.continuation = link;
  if (ratio) data.value.ratio = ratio;
  if (link?.method !== "frame") return;
  const choices = matchingModes.value;
  const mode = ["endFrameOptional", "startFrameOptional", "startEndRequired", "singleImage"].find(item => choices.some(choice => choice === item));
  if (mode) data.value.mode = JSON.stringify(mode);
}
/** 续写的尾帧在本次请求里是否真的作为首帧提交。 */
const continuationFirstFrame = computed(() => {
  const link = data.value.continuation;
  if (link?.method !== "frame") return false;
  if (link.previousShot) return frameMode.value;
  const images = selectedReferences.value?.references.filter(item => item.dataType === "IMAGE") ?? [];
  // 首尾帧模式下尾帧排第一张就按首帧提交（见 getGenerationInput），包括「首帧可选」只有一张图的情况。
  return images[0]?.source === link.tailFrameNodeId && (selectedMode.value === "singleImage" || frameMode.value);
});
const continuationSummary = computed(() => {
  const link = data.value.continuation;
  if (!link) return "";
  if (link.method === "video") {
    const shot = link.previousShot;
    const format = (value: number) => Number(value.toFixed(3));
    return shot ? `参考末尾 ${format(shot.end - shot.start)} 秒（原片 ${format(shot.start)} – ${format(shot.end)} 秒）${link.tailFramePath ? "，含尾帧参考图" : ""}` : "参考原视频";
  }
  if (typeof link.tailTime !== "number") return "尾帧接首帧";
  return `${Array.isArray(selectedMode.value) ? "尾帧参考" : "尾帧接首帧"}（原片 ${link.tailTime.toFixed(2)} 秒处，${link.backFrames ? `已从最后一帧往前退 ${link.backFrames} 帧` : "最后一帧"}）`;
});
const continuationWarning = computed(() => {
  const link = data.value.continuation, references = selectedReferences.value?.references;
  if (!link || !selectedModel.value || !references) return "";
  if (link.previousShot) {
    if (link.method === "frame" && !frameMode.value) return "当前模型将尾帧作为图片参考，无法保证从同一帧起镜。";
    if (link.method === "frame" && link.previousShot.adaptiveTail) return "当前仅使用尾帧，已停用视频片段。";
    return "";
  }
  if (link.method === "video") {
    return references.some(item => item.dataType === "VIDEO" && item.source === link.sourceNodeId) ? "" : "原片没有被本次生成采用（连线已断开，或提示词改成了只用 @ 点名的引用），模型看不到上一段视频。";
  }
  if (!references.some(item => item.dataType === "IMAGE" && item.source === link.tailFrameNodeId)) return "尾帧图片没有被本次生成采用（连线已断开，或提示词改成了只用 @ 点名的引用），这一段不会从原片结尾接着走。";
  return continuationFirstFrame.value ? "" : "当前模式下尾帧只作为参考图，不保证从同一帧开始。要画面接得上，请在生成设置里把模式改为「尾帧可选」「首帧可选」或「单图参考」，并让尾帧排在第一张。";
});
function getGenerationPrompt(prompt: string, references: GenerationReference[], sources: ReturnType<typeof videoImageSources>) {
  const manual = new Set(sources.filter(source => referenceUses.value[source.id]?.roles.length).map(source => source.position));
  const lines = [
    prompt.trim(),
    ...references.flatMap((item, index) => {
      if (item.projectStyle || item.previousShot || manual.has(index)) return [];
      if (data.value.trumanCast?.actors.some(actor => actor.imageNodeId === item.source && item.sourceHandle === "image")) return [];
      const source = referenceFlow.findNode(item.source)?.data.writingSource;
      if (item.dataType === "STRING" && item.value?.trim()) return [`参考 ${index + 1}：\n${item.value.trim()}`];
      if (item.dataType === "IMAGE" && source?.sourceKey?.startsWith("styleRef:")) return [`{{ref ${index + 1}}} 仅为光线、色彩、构图与材质的画风参考；不得带入参考图中的人物、物件或场景。`];
      if (isVideoAssetReference(item, referenceFlow.getNodes.value, data.value.identityReferences)) return [`{{ref ${index + 1}}} 为所选资产外观参考，仅约束当前提示词要求出镜的主体及可见部分；不添加参考图中的其他人物、背景或道具，不扩大景别，不作为首尾帧。`];
      if (item.dataType === "IMAGE" && source?.sourceKey?.startsWith("shot:")) return [`{{ref ${index + 1}}} 为分镜构图参考；以当前提示词的主体、景别和动作要求为准，不添加当前镜头以外的人物或动作。`];
      return [];
    }),
  ].filter(Boolean);
  const link = data.value.continuation;
  if (link) {
    // 续写说明随请求附加，续写内容留空时也能直接生成。
    const keep = "保持人物、场景、光线、画风和镜头运动方向一致，不切换场景，不重新起幅";
    const videoIndex = references.findIndex(item => item.dataType === "VIDEO" && item.source === link.sourceNodeId && (!link.previousShot || item.sourceHandle === link.sourceHandleId));
    const imageIndex = references.findIndex(item => item.dataType === "IMAGE" && (link.previousShot ? item.value?.url === link.tailFramePath : item.source === link.tailFrameNodeId));
    if (link.method === "video" && videoIndex >= 0) lines.push(`{{ref ${videoIndex + 1}}} 是需要续写的上一段视频：新视频紧接它的最后一帧开始，不重复已有内容，${keep}。`);
    if (link.method === "video" && link.previousShot && imageIndex >= 0) lines.push(`{{ref ${imageIndex + 1}}} 是该段动作结束时的画面，起镜时延续其中的人物位置、姿态和构图。`);
    else if (link.method === "frame" && imageIndex >= 0) lines.push(continuationFirstFrame.value
      ? `本段是上一段视频的续写，首帧就是上一段的最后一帧：从这一画面自然接着往下演，${keep}。`
      : `{{ref ${imageIndex + 1}}} 是上一段视频的最后一帧：新视频从这一画面开始并自然接着往下演，${keep}。`);
  }
  const instructions = referenceUsePrompt(sources, referenceUses.value);
  if (!lines.length && !instructions) return "";
  if (blockingText.value) lines.push(`本镜走位要求\n${blockingText.value}`);
  // 镜头设定紧跟在用户提示词之后，参考图说明排在后面。
  const design = shotDesignPrompt(data.value.shotDesign);
  if (design) lines.splice(prompt.trim() ? 1 : 0, 0, design);
  const styleIndex = references.findIndex(item => item.projectStyle);
  if (styleIndex >= 0 && !manual.has(styleIndex)) lines.push(`{{ref ${styleIndex + 1}}} 仅为光线、色彩、构图与材质的画风参考；不得带入参考图中的人物、物件或场景。`);
  if (instructions) lines.push(instructions);
  return lines.join("\n\n");
}
const modelIssue = computed(() => selectedModel.value && !checkingFrames.value ? generationModeError(selectedModel.value) : undefined);
const imageSources = computed(() => {
  const references = selectedReferences.value?.references;
  if (!references || checkingFrames.value || modelIssue.value) return [];
  return videoImageSources(references, collectMedia(references, selectedMode.value));
});
const generationPrompt = computed(() => selectedReferences.value
  ? getGenerationPrompt(selectedReferences.value.prompt, selectedReferences.value.references, imageSources.value) : "");
const generationInput = computed(() => {
  const selected = selectedReferences.value, choice = selectedModel.value;
  if (!checkingFrames.value && selected && choice && generationPrompt.value && !generationModeError(choice)) return getGenerationInput(selected, choice);
});
const adoptedMedia = computed(() => {
  if (!selectedReferences.value || checkingFrames.value) return "";
  const input = generationInput.value;
  const counts = input ? {
    image: (input.images?.length ?? 0) + Number(!!input.firstFrame) + Number(!!input.lastFrame),
    video: input.videos?.length ?? 0, audio: input.audios?.length ?? 0,
  } : referenceCounts(selectedReferences.value.references);
  return [counts.image && counts.image + " 张图", counts.video && counts.video + " 段视频", counts.audio && counts.audio + " 段音频"].filter(Boolean).join("、");
});

function generationModeError(choice: NodeMediaModel) {
  const mode = selectedMode.value;
  const matching = mode !== undefined && matchingModes.value.includes(mode);
  if (data.value.trumanCast) {
    const issue = trumanModelError(choice);
    if (issue) return issue;
    if (!matching || !Array.isArray(mode)) return "本镜需要视频参考，请选择能同时接收本镜素材的混合参考模式。";
  }
  const link = data.value.continuation;
  if (link?.previousShot && !matching) return link.method === "video"
    ? "当前模型无法同时接收所选末段视频和其他引用，请切换视频参考模型、减少其他引用或改用尾帧。"
    : "当前模型无法用这些素材接首帧，请核对首尾帧数量、其他引用或改用视频参考。";
  if (requiresImageReferenceMode.value && (!matching || !Array.isArray(mode))) {
    return "当前模型或模式不支持已选图片参考，请选择支持图片参考的模型。资产与画风图不会自动作为首尾帧提交。";
  }
  if (choice.mode?.length && !matching) return "当前模型没有适合这些参考素材的生成模式，请更换模型或调整引用";
}

function collectMedia(references: GenerationReference[], mode: unknown) {
  const images: NonNullable<NodeVideoRequest["images"]> = [];
  const link = data.value.continuation;
  const boundFrame = !Array.isArray(mode) && link?.method === "frame" && link.previousShot ? link.previousShot.referencePath : undefined;
  if (boundFrame) images.push({path: boundFrame, mimeType: "image/png"});
  const videos: NonNullable<NodeVideoRequest["videos"]> = [];
  const audios: NonNullable<NodeVideoRequest["audios"]> = [];
  const referenceOrder: NonNullable<NodeVideoRequest["referenceOrder"]> = references.map(item => {
    if (item.dataType === "IMAGE" && item.value) {
      const index = boundFrame && item.source === link?.sourceNodeId && item.sourceHandle === link?.sourceHandleId
        ? 0 : images.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "image", index };
    }
    if (item.dataType === "VIDEO" && item.value) {
      const index = videos.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "video", index };
    }
    if (item.dataType === "AUDIO" && item.value) {
      const index = audios.push({ path: item.value.url, mimeType: item.value.mimeType }) - 1;
      return { type: "audio", index };
    }
    return { type: "text" };
  });
  // 续写：原片尾帧排在第一张时始终按首帧提交。「首帧可选」模式平时把唯一的一张图当尾帧，续写时那样会接反。
  const firstImage = references.find(item => item.dataType === "IMAGE" && item.value);
  const tailFirst = !!boundFrame || !!firstImage && link?.method === "frame" && firstImage.source === link.tailFrameNodeId;
  const defaultStart = !!(blockingFrames.value.start || blockingFrames.value.end) && !!firstImage && isShotStoryboard(firstImage);
  const frames = frameLayout(mode, images, tailFirst, defaultStart, blockingFrames.value);
  return { images, videos, audios, referenceOrder, frames };
}
function videoImageSources(references: GenerationReference[], media: ReturnType<typeof collectMedia>) {
  // 视频引用编号包含音频、文本和视频。首尾帧还可能由走位补齐，按实际提交的槽位展示。
  const { images, referenceOrder, frames } = media;
  const positions = new Map<number, number>();
  referenceOrder.forEach((item, index) => { if (item.type === "image") positions.set(item.index, index); });
  function source(image: typeof images[number], index: number, slot?: string) {
    const position = positions.get(index);
    const item = position === undefined ? undefined : references[position];
    const name = item?.previousShot ? "上一镜衔接帧" : item?.projectStyle ? "项目画风图" : !item ? `走位${slot}` : undefined;
    const entry = imageReferenceSource(image, name ? undefined : item, name);
    return {
      ...entry,
      position,
      number: position !== undefined && !slot ? position + 1 : undefined,
      label: slot && item ? `${slot} · ${entry.label}` : entry.label,
      token: slot ?? (position !== undefined ? `{{ref ${position + 1}}}` : undefined),
    };
  }
  if (!frameMode.value) return images.map((image, index) => source(image, index));
  return [
    ...(frames.firstFrame ? [source(frames.firstFrame, frames.onlyLast ? -1 : 0, "首帧")] : []),
    ...(frames.lastFrame ? [source(frames.lastFrame, frames.onlyLast ? 0 : 1, "尾帧")] : []),
  ];
}
function getGenerationInput({prompt, references}: ReturnType<typeof readGenerationReferences>, choice: NodeMediaModel): Omit<NodeVideoRequest, "directory"> {
  const media = collectMedia(references, selectedMode.value);
  const { images, videos, audios, referenceOrder, frames } = media;
  const directed = film.append(getGenerationPrompt(prompt, references, videoImageSources(references, media)), "media",
    castText(prompt, references), choice.modelId, directionTarget, false, data.value.castStages);
  return {
    providerId: choice.providerId,
    modelId: choice.modelId,
    prompt: appendPerformance(directed, data.value.performance),
    mode: selectedMode.value,
    duration: data.value.duration,
    resolution: data.value.resolution || undefined,
    ratio: data.value.ratio,
    generateAudio: choice.audio === "optional" ? data.value.generateAudio : choice.audio,
    other: Object.keys(data.value.other).length ? { ...data.value.other } : undefined,
    outputDirectory: `assets/${id}`,
    images: frameMode.value ? undefined : images,
    firstFrame: frameMode.value ? frames.firstFrame : undefined,
    lastFrame: frameMode.value ? frames.lastFrame : undefined,
    videos,
    audios,
    referenceOrder: referenceOrder.map(reference => frameMode.value && reference.type === "image"
      ? { type: reference.index === 0 && !frames.onlyLast ? "firstFrame" : "lastFrame" } : reference),
  };
}
function deliveryError(input: Omit<NodeVideoRequest, "directory">, choice: NodeMediaModel) {
  const book = film.read();
  if (book.enabled && book.media && missingCast(book, data.value.castStages)) return "角色造型已变更，请检查角色绑定。";
  const plan = data.value.performance;
  const issue = performanceProblem(input, plan, choice);
  if (issue) return issue;
  if (plan?.continuity && plan.source !== previousIdentity(previousPerformance.value)) return "上一镜或采用的片段已变化，请在连戏场记中重新核对。";
  const limit = filmPromptLimit(choice.modelId);
  if (input.prompt.length > limit && (data.value.trumanCast || plan?.acting || plan?.continuity || plan?.locked.trim()
    || (book.enabled && book.media && Object.keys(data.value.castStages ?? {}).length)
    || imageSources.value.some(source => referenceUses.value[source.id]))) {
    return `含导演要求的提示词共 ${input.prompt.length} 字，当前模型限制 ${limit} 字，请精简后提交。`;
  }
}
const deliveryIssue = computed(() => generationInput.value && selectedModel.value && deliveryError(generationInput.value, selectedModel.value));
const trumanIssue = computed(() => data.value.trumanCast && (referenceSelection.value.error || modelIssue.value || deliveryIssue.value));
const blockingFrameStatus = computed(() => {
  if (checkingFrames.value) return "正在核对走位分镜帧…";
  const { start, end } = blockingFrames.value;
  const modeError = selectedModel.value && generationModeError(selectedModel.value);
  if (modeError) return modeError;
  if (!start && !end) return data.value.shotBlocking?.startFrame || data.value.shotBlocking?.endFrame
    ? "指定的走位分镜帧不可用，本镜采用走位文字。" : "未指定走位分镜帧，本镜采用走位文字。";
  if (!selectedModel.value) return "选择视频模型后可查看走位分镜帧的采用情况。";
  if (!frameMode.value) return matchingModes.value.some(isFrameMode)
    ? "当前模式采用走位文字，可在生成设置中选择首尾帧模式以使用分镜帧。" : "当前模型或引用组合不支持走位首尾帧，本镜采用走位文字。";
  const { firstFrame, lastFrame } = collectMedia(selectedReferences.value?.references ?? [], selectedMode.value).frames;
  const status = (label: string, requested: unknown, available: typeof start, used?: string) => !requested ? ""
    : !available ? `${label}文件不可用，采用走位文字` : available.path === used ? `已采用走位${label}` : `走位${label}未采用，沿用本镜引用及走位文字`;
  return [status("首帧", data.value.shotBlocking?.startFrame, start, firstFrame?.path),
    status("尾帧", data.value.shotBlocking?.endFrame, end, lastFrame?.path)].filter(Boolean).join("；");
});
const outputFile = computed(() => outputs.value.video?.dataType === "VIDEO" ? outputs.value.video.value : undefined);
const canCompose = computed(() => !!outputFile.value && (!data.value.continuation?.previousShot || data.value.continuation.previousShot.resultPath === outputFile.value.url));
const previousDisabled = computed(() => !!(retakeSummary.value || generating.value || pendingRecovery.value || deleting.value || uploading.value || actions.value?.processing || continuation.value?.processing));
const previousModeError = computed(() => data.value.continuation?.previousShot && modelIssue.value);
const previousImage = computed(() => {
  const link = data.value.continuation;
  if (!link?.previousShot || !link.tailFramePath || !previousPerformance.value) return;
  const frame = readBlockingFrame({ url: link.tailFramePath, mimeType: "image/png" });
  const directory = retakePersistence?.()?.directory;
  if (directory && frame && imageSources.value.some(source => source.image.path === frame.path)) {
    return { directory, label: previousPerformance.value.label, ...frame };
  }
});
const boundClipPreview = files.useFileUrl(computed(() => {
  const link = data.value.continuation;
  return node.selected && link?.previousShot && link.method === "video" ? { url: link.previousShot.referencePath, mimeType: "video/mp4" } : undefined;
}), error => showNodeError(error, "末段预览失败"));
const boundFramePreview = files.useFileUrl(computed(() => {
  const link = data.value.continuation;
  return node.selected && link?.previousShot && link.tailFramePath ? {url: link.tailFramePath, mimeType: "image/png"} : undefined;
}), error => showNodeError(error, "衔接帧预览失败"));
const previewUrl = files.useFileUrl(
  outputFile,
  (error) => showNodeError(error, "视频读取失败")
);
// 续写片段生成出新视频后自动与原片拼接；手动替换视频或从历史里选择不触发。
let continuationBaseline: string | undefined;
watch(generating, (running, before) => {
  if (running) {
    continuationBaseline = outputFile.value?.url ?? "";
    return;
  }
  const url = outputFile.value?.url;
  if (!before || disposed || deleting.value || !canCompose.value || !data.value.continuation?.autoCompose || !url || url === continuationBaseline) return;
  void nextTick().then(() => {
    if (!disposed && outputFile.value?.url === url) continuation.value?.compose({ auto: true });
  });
});

onMounted(() => {
  window.addEventListener("lum:plugin-installed", refreshProviderModels);
  window.addEventListener("lum:provider-config-changed", refreshProviderModels);
  void loadModels().catch(error => { if (!disposed) showNodeError(error, "模型读取失败"); });
});
onScopeDispose(() => {
  disposed = true;
  window.removeEventListener("lum:plugin-installed", refreshProviderModels);
  window.removeEventListener("lum:provider-config-changed", refreshProviderModels);
  generationController?.abort();
});

async function refreshProviderModels(event: Event) {
  if (event.type === "lum:plugin-installed" && (event as CustomEvent<{ type?: string }>).detail?.type !== "provider") return;
  try {
    await generation;
    if (!disposed && !deleting.value) await loadModels();
  } catch (error) {
    if (!disposed) showNodeError(error, "模型读取失败");
  }
}

const replaceDisabled = computed(() => previousDisabled.value || !!previousShotPanel.value?.busy || cancelling.value || !!retake.value?.loading);
function selectVideo(file: NodeMediaValue) {
  if (replaceDisabled.value || disposed) return;
  Object.assign(node.data, { mediaImported: true });
  outputs.value.video = { dataType: "VIDEO", value: file };
}

nodeTools.register({
  name: "setVideo",
  description: "用工作区内已有视频替换本节点输出，保留提示词与连线，不启动生成",
  parameters: z.strictObject({
    path: z.string().min(1).max(4096),
    mimeType: z.string().regex(/^video\/[a-zA-Z0-9.+-]+$/),
  }),
  async execute({ path, mimeType }, { signal }) {
    signal?.throwIfAborted();
    if (replaceDisabled.value || disposed) throw Error("当前视频不允许替换，请先完成正在处理的任务");
    uploading.value = true;
    try {
      const content = await files.getWorkspaceFiles().read(path);
      signal?.throwIfAborted();
      if (disposed || referenceFlow.findNode(id) !== node) throw Error("视频节点已变化，请重试");
      if (!content.byteLength || content.byteLength > 100 * 1024 * 1024) throw Error("视频不能为空且不能超过 100 MB");
      Object.assign(node.data, { mediaImported: true });
      outputs.value.video = { dataType: "VIDEO", value: { url: path, mimeType } };
      return outputs.value.video;
    } finally { uploading.value = false; }
  },
});

async function replaceOutput(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || replaceDisabled.value || disposed) return;
  const mimeType = getMediaMimeType(file);
  if (!mimeType.startsWith("video/")) return void showNodeError("请选择视频文件", "视频替换失败");
  if (!file.size || file.size > 100 * 1024 * 1024) return void showNodeError("视频不能为空且不能超过 100 MB", "视频替换失败");
  uploading.value = true;
  try {
    const workspace = files.getWorkspaceFiles();
    const url = await files.uploadFile(file);
    if (disposed) {
      await workspace.remove(url);
      return;
    }
    // ACT: 保留历史输出文件，避免破坏撤销记录和复制节点的引用。
    Object.assign(node.data, { mediaImported: true });
    outputs.value.video = { dataType: "VIDEO", value: { url, mimeType } };
  } catch (error) {
    showNodeError(error, "视频替换失败");
  } finally {
    uploading.value = false;
  }
}

function loadModels() {
  if (modelsRequest) return modelsRequest;
  modelsLoading.value = true;
  modelsRequest = ai.getMediaModels().then((items) => {
    if (disposed || generating.value || deleting.value) return;
    models.value = items.filter((item) => item.type === "video");
    // ACT: 只给空配置选默认模型，保留暂时不可用的旧选择及其参数。
    if (!data.value.model) {
      const first = modelGroups.value[0]?.models[0];
      data.value.model = first ? JSON.stringify([first.providerId, first.modelId]) : "";
    }
  }).finally(() => {
    modelsLoading.value = false;
    modelsRequest = undefined;
  });
  return modelsRequest;
}

function retakeEditorIdentity() {
  return JSON.stringify([data.value.prompt, data.value.model, data.value.duration, data.value.resolution, data.value.ratio, data.value.mode, data.value.generateAudio, data.value.other]);
}
function assertGenerationReady() {
  if (disposed || referenceFlow.findNode(id) !== node) throw new Error("视频节点已关闭或变化");
  if (cancelling.value) throw new Error("任务正在取消，请稍后重试");
  if (generating.value) throw new Error("视频正在生成，请等待完成");
  if (uploading.value) throw new Error("视频正在替换，请等待完成");
  if (deleting.value) throw new Error("节点正在删除");
  if (previousShotPanel.value?.busy) throw new Error("正在准备上一镜衔接素材，请等待完成");
}
async function startRetake(expected: VideoRetakeSubmission, signal?: AbortSignal) {
  assertGenerationReady();
  await loadModels();
  signal?.throwIfAborted();
  const frozen = videoRetakeSubmissionSchema.parse(JSON.parse(JSON.stringify(expected)));
  const input = frozen.request as unknown as NodeVideoRequest;
  const savedPrompt = data.value.prompt, savedModel = data.value.model, editorIdentity = retakeEditorIdentity();
  const guard = () => {
    const current = retakePersistence?.();
    const source = referenceFlow.findNode(frozen.sourceNodeId);
    const attempt = (source?.data as { videoRetake?: { attempts?: { id: string; childNodeId: string; submission: VideoRetakeSubmission }[] } })?.videoRetake?.attempts?.find(item => item.id === frozen.taskId);
    if (disposed || deleting.value || referenceFlow.findNode(id) !== node || current?.directory !== frozen.directory || current.canvasPath !== frozen.canvasPath
      || !attempt || attempt.childNodeId !== id || JSON.stringify(attempt.submission) !== JSON.stringify(frozen) || retakeEditorIdentity() !== editorIdentity
      || JSON.stringify(retakeData.value.videoRetakeAttempt) !== JSON.stringify(frozen) || data.value.prompt !== savedPrompt || data.value.model !== savedModel
      || source?.data.outputs?.[frozen.sourceHandleId]?.value?.url !== frozen.sourcePath
      || retakeData.value.mediaTask && retakeData.value.mediaTask.taskId !== frozen.taskId) throw Error("重拍源、候选归属或节点设置已变化");
  };
  guard();
  if (input.directory !== frozen.directory || input.prompt !== savedPrompt || JSON.stringify([input.providerId, input.modelId]) !== savedModel) throw Error("重拍请求与节点不一致");
  const workspace = files.getWorkspaceFiles();
  const identity = await workspace.inspectBinary(frozen.sourcePath, signal);
  signal?.throwIfAborted();
  guard();
  if (identity.sha256 !== frozen.sourceHash) throw Error("源视频版本已变化");
  assertGenerationReady();
  if (retakeData.value.mediaTask) throw Error("候选子节点已有关联任务，请查询同一任务");
  retakeData.value.videoRetakeEditor = editorIdentity;
  const controller = new AbortController();
  generationController = controller;
  generation = generationState.run(async () => {
    const beforeSubmit = () => {
      // 画布保存结束后、发送请求前再检查发起信号；发送后由子节点独立处理。
      signal?.throwIfAborted();
      guard();
    };
    beforeSubmit();
    const [result] = await generationState.generate("video", { ...input, prepareJpegReferences: true }, controller.signal, { videoRetake: frozen }, { taskId: frozen.taskId, beforeSubmit });
    guard(); controller.signal.throwIfAborted();
    if (!result) throw Error("供应商未返回视频");
    outputs.value.video = { dataType: "VIDEO", value: { url: result.path, mimeType: result.mimeType } };
  }).catch(error => showNodeError(error, "片段重拍失败")).finally(() => {
    if (generationController === controller) generationController = undefined;
  });
  return { status: "generating", taskId: frozen.taskId };
}

async function startGeneration(expectedTaskId?: string, retake?: VideoRetakeSubmission, signal?: AbortSignal) {
  if (expectedTaskId && retakeData.value.videoRetakeEditor && retakeData.value.videoRetakeEditor !== retakeEditorIdentity()) throw Error("候选节点设置已被修改，不能从重拍面板控制");
  if (expectedTaskId && retakeData.value.mediaTask?.taskId !== expectedTaskId) throw Error("候选任务已变化或尚未提交，不能创建另一任务");
  if (retake && (retakeData.value.mediaTask || generating.value || pendingRecovery.value)) throw Error("候选子节点已有关联任务，请查询同一任务");
  if (retake) return startRetake(retake, signal);
  if (expectedTaskId && !pendingRecovery.value) return { status: generating.value ? "generating" : "settled", taskId: expectedTaskId };
  assertGenerationReady();
  if (pendingRecovery.value) {
    generation = generationState.resume().catch(error => showNodeError(error, "视频任务复查失败"));
    return { status: "generating" };
  }
  if (data.value.shotBatchStamp && data.value.shotSource?.ownerId && referenceFlow.findNode(data.value.shotSource.ownerId)?.type === "remote-shotScriptNode") {
    if (verifyingSource) throw Error("正在核对脚本，请稍候");
    verifyingSource = true;
    try {
      await checkScript(data.value.shotSource.ownerId, "node:validateBatchSource", { nodeId: id }, 4000);
      if (referenceFlow.findNode(id) !== node) throw Error("当前画布已变化，请重新核对脚本");
    } finally { verifyingSource = false; }
  }
  if (trumanIssue.value) throw Error(trumanIssue.value);
  if (canReadProjectSetup() && !data.value.writingProduction?.setupSnapshots && !Object.hasOwn(data.value.writingProduction ?? {},'projectStyle')) {
    if (!generationPrompt.value || !selectedModel.value) throw Error('请先填写提示词并选择视频模型');
    if (choosingStyle.value) throw Error('请先完成画风确认');
    choosingStyle.value=true;
    try {
      const context = retakePersistence?.();
      const appearance = await previewProjectStyle();
      signal?.throwIfAborted();
      const current = retakePersistence?.();
      if (disposed || !context || current?.directory !== context.directory || current.canvasPath !== context.canvasPath
        || referenceFlow.findNode(id) !== node) throw Error('画布或节点已变化');
      data.value.writingProduction={...data.value.writingProduction,...appearance};await context.save();
    } finally {choosingStyle.value=false;}
  }
  if (requestedFrames.value.start || requestedFrames.value.end) {
    if (preparingFrames) throw Error("正在核对走位分镜帧，请稍候");
    const context = retakePersistence?.();
    preparingFrames = true;
    try {
      if (!checkingFrames.value) frameRevision.value++;
      const inspection = frameInspection;
      await inspection;
      if (inspection !== frameInspection || disposed || deleting.value || referenceFlow.findNode(id) !== node
        || context?.directory !== retakePersistence?.()?.directory || context?.canvasPath !== retakePersistence?.()?.canvasPath) throw Error("画布或走位分镜帧已变化，请重试");
    } finally { preparingFrames = false; }
  }
  signal?.throwIfAborted();
  assertGenerationReady();
  if (pendingRecovery.value) throw new Error("当前节点有待确认的生成任务，请先复查");
  const choice = selectedModel.value;
  // ACT: 提交时按稳定 ID 解析，避免依赖编辑器挂载及异步重排同步。
  const selected = referencesForMode(readGenerationReferences(), selectedMode.value);
  const {references} = selected;
  if (!choice) throw new Error("请先选择视频模型");
  const modeError = generationModeError(choice);
  if (modeError) throw Error(modeError);
  const input = getGenerationInput(selected, choice);
  if (!input.prompt) throw new Error("请输入生成提示词");
  if (references.some(item => item.value === undefined)) throw new Error("本镜采用的引用暂无内容，请先补充引用内容");
  validatePromptReferences(input.prompt, references);
  const issue = deliveryError(input, choice);
  if (issue) throw Error(issue);
  const bound = data.value.continuation?.previousShot;
  const recovery = bound ? {previousShotPath: bound.referencePath, dropFirstFrame: input.firstFrame?.path === bound.referencePath} : undefined;
  const workspace = files.getWorkspaceFiles();
  const cast = data.value.trumanCast;
  const controller = new AbortController();
  generationController = controller;
  // ACT: 工具立即返回；任务身份先保存，卸载只停止等待，重新打开后复查。
  generation = generationState.run(() => workspace
    .list()
    .then(async ({ directory }) => {
      if (cast) {
        await verifyTrumanFiles(cast, workspace, controller.signal);
        if (trumanIssue.value) throw Error(trumanIssue.value);
        if (cast !== data.value.trumanCast || JSON.stringify(input) !== JSON.stringify(generationInput.value)) {
          throw Error("白模素材、提示词或模型设置已变化，请核对后重试。");
        }
      }
      controller.signal.throwIfAborted();
      return generationState.generate("video", { ...input, directory, prepareJpegReferences: true }, controller.signal, recovery);
    })
    .then(([result]) => {
      controller.signal.throwIfAborted();
      if (!result) throw new Error("供应商未返回视频");
      outputs.value.video = { dataType: "VIDEO", value: { url: result.path, mimeType: result.mimeType } };
    }))
    .catch((error) => showNodeError(error, "视频生成失败"))
    .finally(() => {
      if (generationController === controller) generationController = undefined;
    });
  return { status: "generating" };
}

nodeEvent.on("save", (reason) => {
  if (reason === "reload" && (generating.value || uploading.value || deleting.value)) throw new Error("视频处理中，请完成后再刷新节点");
});
nodeEvent.on("delete", async () => {
  if (uploading.value) throw new Error("视频正在替换，请稍后删除节点");
  deleting.value = true;
  try {
    await generationState.cancel(false);
    await generation;
    await files.removeNodeFiles();
  } finally {
    deleting.value = false;
  }
});

async function resizeVideo(event: Event) {
  const video = event.currentTarget as HTMLVideoElement;
  if (!video.videoWidth || !video.videoHeight) return;
  if (data.value.mediaImported) data.value.importedRatio = nearestVideoRatio(video.videoWidth, video.videoHeight);
  videoWidth.value = Math.max(180, (240 * video.videoWidth) / video.videoHeight);
  await nextTick();
  updateNodeInternals();
}

registerGenerationPreview(ai, () => generationInput.value && { ...generationInput.value, mediaType: "video" }, () => selectedModel.value?.supportsPrice === true);

function getConfig() {
  return {
    config: {
      providerId: selectedModel.value?.providerId ?? "",
      modelId: selectedModel.value?.modelId ?? "",
      duration: data.value.duration,
      resolution: data.value.resolution,
      ratio: data.value.ratio,
      mode: selectedMode.value,
      generateAudio: data.value.generateAudio,
      other: data.value.other,
      shotDesign: data.value.shotDesign,
    },
    models: models.value,
    ratios: ratioOptions,
    matchingModes: matchingModes.value,
  };
}

nodeTools.register({
  name: "getConfig",
  description: "读取此视频生成节点的当前配置（含用户在界面选的镜头设定 shotDesign，生成时自动附加到提示词）、可选视频模型能力、通用比例及适合当前引用的模式，不含密钥；时长与分辨率须符合 durationResolutionMap",
  parameters: z.strictObject({}),
  async execute(_args, { signal }) {
    signal?.throwIfAborted();
    await loadModels();
    signal?.throwIfAborted();
    return getConfig();
  },
});

nodeTools.register({
  name: "setConfig",
  description: "修改此视频生成节点的模型、时长、分辨率、比例、模式或声音；先用 getConfig 查询能力，providerId 与 modelId 必须同时提供；mode 使用返回的原始字符串或数组，须匹配当前引用；不修改提示词、不启动生成",
  parameters: z.strictObject({
    providerId: z.string().min(1).optional(),
    modelId: z.string().min(1).optional(),
    duration: z.number().positive().optional(),
    resolution: z.string().min(1).optional(),
    ratio: z.enum(ratioOptions).optional(),
    mode: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]).optional(),
    generateAudio: z.boolean().optional(),
  }).refine((args) => (args.providerId === undefined) === (args.modelId === undefined), "providerId 与 modelId 必须同时提供"),
  async execute(args, { signal }) {
    signal?.throwIfAborted();
    if (generating.value || deleting.value) throw new Error("节点正在生成或删除，请稍后修改配置");
    await loadModels();
    signal?.throwIfAborted();
    if (generating.value || deleting.value) throw new Error("节点正在生成或删除，请稍后修改配置");
    const choice = args.modelId === undefined ? selectedModel.value
      : models.value.find((item) => item.providerId === args.providerId && item.modelId === args.modelId);
    if (!choice) throw new Error("请选择 getConfig 返回的有效视频模型");
    if (data.value.trumanCast) {
      const issue = trumanModelError(choice);
      if (issue) throw Error(issue);
    }
    const durations = getDurations(choice);
    if (args.duration !== undefined && !durations.includes(args.duration)) throw new Error(`当前模型不支持时长 ${args.duration}，可选：${durations.join("、")}`);
    const duration = args.duration ?? (durations.includes(data.value.duration!) ? data.value.duration : durations[0]);
    const resolutions = getResolutions(choice, duration);
    if (args.resolution !== undefined && !resolutions.includes(args.resolution)) throw new Error(`当前时长不支持分辨率 ${args.resolution}，可选：${resolutions.join("、")}`);
    const resolution = args.resolution ?? (resolutions.includes(data.value.resolution) ? data.value.resolution : resolutions[0] ?? "");
    if (args.mode !== undefined && !getMatchingModes(choice).some((item) => JSON.stringify(item) === JSON.stringify(args.mode))) throw new Error("所选模式不受当前模型支持或不适用于当前引用，请根据模型能力及已连接素材选择");
    if (args.generateAudio !== undefined && choice.audio !== "optional" && args.generateAudio !== (choice.audio === true)) throw new Error("当前模型不支持切换声音，请查看 getConfig 返回的 audio 能力");
    data.value.model = JSON.stringify([choice.providerId, choice.modelId]);
    data.value.duration = duration;
    data.value.resolution = resolution;
    if (args.ratio !== undefined) data.value.ratio = args.ratio;
    if (args.mode !== undefined) chooseMode(JSON.stringify(args.mode));
    if (args.generateAudio !== undefined) data.value.generateAudio = args.generateAudio;
    return getConfig();
  },
});

nodeTools.register({
  name: "setPrompt",
  description: "修改此节点的视频生成提示词，仅接收 prompt，支持 {{ref 1}} 等参考标记；时长 duration、分辨率等配置须先用 node:getConfig 查询能力，再单独调用 node:setConfig；不启动生成",
  parameters: z.strictObject({ prompt: z.string(), expectedText: z.string().optional() }),
  execute({ prompt: value, expectedText }) {
    if (expectedText !== undefined && expectedText !== data.value.prompt) throw new Error("提示词已变化，请重新预览修改");
    if (deleting.value) throw new Error("节点正在删除，请稍后修改");
    data.value.prompt = value;
    data.value.promptModel = referencePromptModel(value, referenceMentions.value);
    return { prompt: value };
  },
});

nodeTools.register({
  name: "generateVideo",
  description: "启动此节点的后台视频生成，使用当前提示词、模型、模式、时长、分辨率、比例和参考素材；立即返回已开始，用 getGenerationStatus 查询完成结果，cancelGeneration 停止生成",
  parameters: z.strictObject({ expectedTaskId: z.uuid().optional(), retake: videoRetakeSubmissionSchema.optional() }).refine(args => !args.expectedTaskId || !args.retake, "查询和提交不能同时进行"),
  execute({ expectedTaskId, retake }, { signal }) {
    signal?.throwIfAborted();
    return startGeneration(expectedTaskId, retake, signal);
  },
});
</script>

<style scoped lang="scss">
.castModel {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  small { flex: none; }
}
.defaultModelFollow{display:flex;align-items:center;gap:6px;margin:10px 0;font-size:12px;color:var(--el-text-color-secondary)}
.videoContent {
  .nodeSkeleton.resized & {
    height: 100%;
    min-height: 0;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    --nodeMediaHeight: 100%;


  }

  position: relative;
  display: grid;
  place-items: center;
  min-height: 144px;
  overflow: hidden;
  border-radius: var(--el-border-radius-base);


  :deep(.el-loading-mask) {
    pointer-events: none;
  }

}

.promptCard {
  max-height: min(560px, 54vh);
  overflow: auto;
  .directionTools {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px 8px;
    .el-button { margin-left: 0; }
  }
  .shotAudit, .shotBudget { font-size: 12px; line-height: 1.55; overflow-wrap: anywhere; }
  .shotAudit {
    summary { cursor: pointer; padding: 4px 0; font-weight: 600; }
    .auditRow { padding: 6px 9px; margin-bottom: 4px; background: var(--el-fill-color-light); border-radius: 6px; }
    small { color: var(--el-text-color-secondary); }
  }
  .shotBudget { display: grid; gap: 3px; color: var(--el-text-color-secondary); margin-block: 5px; }
  .shotBudget:empty { display: none; }
  .auditWarning { color: var(--el-color-warning); }
  .auditWarning button { color: inherit; background: none; border: 0; cursor: pointer; text-decoration: underline; }
  .priceRow { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
  .shotBlocking {
    margin: 8px 0;
    font-size: 12px;
    summary { cursor: pointer; }
    p { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 140px; overflow: auto; }
  }
  .videoPromptHeading { display: flex; align-items: center; justify-content: space-between; margin-top: 8px; font-size: 13px; }
  .referenceHint {
    margin: 8px 0;
    color: var(--el-text-color-secondary);
    font-size: 12px;
    &.castIssue { color: var(--el-color-danger); overflow-wrap: anywhere; }
  }
  .continuationHint {
    display: grid;
    gap: 4px;
    .boundFrame { max-height: 80px; max-width: 160px; border-radius: 4px; }
    .boundClip { width: 180px; max-height: 110px; object-fit: contain; border-radius: 6px; background: #111; }
    .continuationWarning { color: var(--el-color-warning); }
    label { display: flex; align-items: center; gap: 6px; }
  }

  .promptFooter {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 12px;

    .modelSelect {
      width: 280px;
      min-width: 0;

      &:deep(.el-select__wrapper) {
        gap: 6px;
        padding: 0;
        box-shadow: none;
        background: transparent;
      }
    }

    .generationActions {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;

      .sendButton {
        width: 32px;
        height: 32px;
        margin-left: 0;
        padding: 0;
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
.previousFrame { max-height: 180px; max-width: 100%; object-fit: contain; }
</style>
