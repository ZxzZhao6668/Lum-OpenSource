<template>
  <teleport :to="modeTarget">
    <div class="videoModes" role="group" aria-label="视频生成方式">
      <button v-for="tab in tabs" :key="tab.id" type="button" :aria-pressed="workflow === tab.id" :disabled="busy || !enabledTabs.includes(tab.id)"
        :title="model && !enabledTabs.includes(tab.id) ? '当前模型未提供此模式' : tab.label" @click="switchWorkflow(tab.id)">{{ tab.label }}</button>
    </div>
  </teleport>
  <teleport :to="historyTarget">
    <boardVideoHistory ref="historyPanel" v-show="stage === 'video'" :video="video" :directory="directory" :busy="busy" :adopting="adopting" :actionError="error"
      :shot="shot" :previousShot="previousShot" :assets="videoMedia.assets" :referenceIds="videoMedia.ids" :tracking="jobs.tracking"
      :persist="persist" @recover="recover" @adopt="adopt" />
    <section v-if="stage !== 'video'" class="frameHistory">
      <h3>图片生成记录</h3>
      <p>选择{{ stageName }}画面</p>
      <div class="frameGrid">
        <button v-for="choice in stageChoices" :key="choice.id" type="button" :aria-pressed="stageSelection === choice.id"
          :title="choice.label" @click="setFrame(choice.id)">
          <mentionThumbnail class="frameThumb" :directory="directory" :thumbnail="{ url: choice.path, mimeType: choice.mimeType }" />
          <strong>{{ choice.label }}</strong>
        </button>
      </div>
      <p v-if="!stageChoices.length">请选择或上传符合成片风格的关键帧。</p>
    </section>
  </teleport>
  <section class="boardVideo" aria-label="视频生成设置">
    <header><h3>视频生成设置</h3><button type="button" class="refresh" :disabled="loading || busy" @click="loadModels()">刷新模型</button></header>
    <div class="parameters">
      <label class="modelField">视频模型
        <select v-model="video.model" :disabled="busy">
          <option v-if="!models.length" value="">{{ loading ? '读取模型中…' : '请先在设置中配置视频模型' }}</option>
          <option v-for="item in models" :key="modelKey(item)" :value="modelKey(item)">{{ item.providerLabel }} · {{ item.label }}</option>
        </select>
      </label>
      <template v-if="stage === 'video' && model">
        <label v-if="durations.length">镜头时长<select v-model.number="shot.duration" :disabled="busy"><option v-if="!durations.includes(shot.duration)" :value="shot.duration">{{ shot.duration }} 秒（不支持）</option><option v-for="n in durations" :key="n" :value="n">{{ n }} 秒</option></select></label>
        <label v-if="resolutions.length">分辨率<select v-model="video.resolution" :disabled="busy"><option v-for="r in resolutions" :key="r">{{ r }}</option></select></label>
        <label v-if="model.audio === 'optional'" class="audioOption"><input type="checkbox" v-model="video.generateAudio" :disabled="busy" />生成音频</label>
      </template>
    </div>
    <div v-if="workflow !== 'multi'" class="stages" role="group" aria-label="生成步骤">
      <button v-for="(item, index) in stages" :key="item" type="button" :aria-pressed="stage === item" :disabled="busy" @click="stage = item">
        <span>{{ String(index + 1).padStart(2, '0') }}</span>{{ stageLabels[item] }}</button>
    </div>
    <div v-if="workflow !== 'multi'" class="frameSlots" role="group" aria-label="关键帧画面">
      <button v-for="{ edge, source } in frameSlots" :key="edge" type="button" class="frameSlot"
        :aria-label="stageLabels[edge] + '画面'" :aria-pressed="stage === edge" :disabled="busy" @click="stage = edge">
        <mentionThumbnail v-if="source" class="slotPreview" :directory="directory" :thumbnail="{ url: source.path, mimeType: source.mimeType }" />
        <span v-else class="slotPlaceholder">未指定画面</span>
        <strong>{{ stageLabels[edge] }}</strong>
        <span class="slotLabel">{{ source?.label || '选择或上传图片' }}</span>
      </button>
    </div>
    <template v-if="stage !== 'video'">
      <label>{{ stageName }}来源
        <select :value="stageSelection" :disabled="busy" @change="setFrame(($event.target as HTMLSelectElement).value)">
          <option value="">未选择画面</option>
          <option v-if="stageSelection === 'missing'" value="missing" disabled>已选画面不可用</option>
          <optgroup v-if="imageChoices.length" label="作品图片">
            <option v-for="asset in imageChoices" :key="asset.id" :value="asset.id">{{ asset.label }}</option>
          </optgroup>
        </select>
      </label>
      <p v-if="legacyStoryboardFrame" class="referenceCount" role="status">此前选用的是分镜图，请另选或上传符合成片风格的{{ stageName }}图。</p>
      <div class="actions">
        <button type="button" :disabled="busy" @click="frameUpload?.click()">上传{{ stageName }}图</button>
        <input ref="frameUpload" type="file" accept="image/*" hidden @change="uploadFrame" />
        <button v-if="stage === 'first' && previousShot" type="button" :disabled="busy || !previousTailAvailable"
          :title="previousTailAvailable ? '把上一镜已采用视频的最后一帧用作本镜首帧' : '请先采用上一镜的视频'" @click="bringPreviousTail">沿用上一镜尾帧</button>
        <button type="button" :disabled="busy" @click="stage = stage === 'first' && workflow === 'both' ? 'last' : 'video'">{{ stage === 'first' && workflow === 'both' ? '下一步 · 尾帧' : '进入视频步骤' }}</button>
      </div>
    </template>
    <template v-else>
      <div class="videoPromptField">
        <div class="promptHeading">
          <label for="boardVideoPrompt">视频提示词</label>
          <button v-if="video.promptOverride !== undefined" type="button" :disabled="busy" @click="delete video.promptOverride">恢复分镜提示词</button>
          <span v-else>随分镜更新</span>
        </div>
        <textarea id="boardVideoPrompt" v-model="generationPrompt" rows="5" :disabled="busy" placeholder="填写本镜的视频提示词" />
        <small v-if="video.promptOverride !== undefined && (directing || shot.segments.some(frame => frame.direction || frame.directing))" role="status">当前使用独立视频提示词，调度、导演设计和分格构图变更不会自动写入。恢复分镜提示词后可随分镜更新。</small>
      </div>
      <div class="actions">
        <button type="button" :disabled="busy" @click="film.direct('shot:' + shot.id, '当前分镜')">视觉导演</button>
        <performancePanel v-model="video.performance" :artId="artId" :original="generationPrompt" :duration="shot.duration" :segments="shot.segments" :previous="previousPerformance"
          :model="model" :disabled="busy" :baseInput="submission?.input" :extra="submission?.directionText"
          :previousImage="previousImage" :reason="problem || submission?.error">
          <template #previous>
            <boardContinuityClip v-if="adoptedPrevious?.path && adoptedPrevious.mimeType" :key="directory + adoptedPrevious.id" :directory="directory"
              :path="adoptedPrevious.path" :mimeType="adoptedPrevious.mimeType" />
          </template>
        </performancePanel>
      </div>
      <referenceUseEditor v-model="video.referenceUses" :sources="imageSources" :disabled="busy" :onDirect="directImage" />
      <details v-if="workflow === 'multi' && (cardChoices.length || video.cardRefs?.length)" class="cardReferences">
        <summary>参考分镜卡 <span>{{ ordinaryCards.length }} 张</span></summary>
        <p class="referenceCount">{{ supportsStoryboardReferences ? storyboardReferenceGuidance : '当前模型没有独立的图片参考模式。' }}</p>
        <div class="actions"><button type="button" :disabled="busy || !cardChoices.length || !supportsStoryboardReferences" @click="video.cardRefs = cardChoices.map(card => card.frame.id)">勾选全部</button>
          <button type="button" :disabled="busy" @click="video.cardRefs = []">清空</button></div>
        <div class="cardOptions">
          <label v-for="card in cardChoices" :key="card.frame.id"><input type="checkbox" :checked="ordinaryIds.includes(card.frame.id)" :disabled="busy || !supportsStoryboardReferences"
            @change="toggleCard(card.frame.id, ($event.target as HTMLInputElement).checked)" /><span>{{ card.label }}</span></label>
        </div>
      </details>
      <p v-if="model && workflow === 'multi'" class="referenceCount">{{ capacityLabel }}</p>
      <p v-if="workflow !== 'multi' && shot.refs.length" class="referenceCount">{{ shot.refs.length }} 个普通参考素材保存在多模态设置中，本次仅发送所选帧。</p>
      <label v-if="modes.length > 1">模型模式<select v-model="video.mode" :disabled="busy"><option v-for="item in modes" :key="JSON.stringify(item)" :value="JSON.stringify(item)">{{ modeLabel(item) }}</option></select></label>
      <modelForm v-if="model" v-model="video.other" :rules="model.rules" />
      <p v-if="problem" class="error" role="status">{{ problem }}</p>
      <teleport :to="submitTarget"><button type="button" class="generateShot" :disabled="!!problem || !model || busy" :title="problem || (!model ? '请先配置视频模型' : undefined)" @click="review">{{ busy ? '正在处理…' : '生成分镜视频' }}</button></teleport>
    </template>
    <p v-if="videoJob" role="status">本镜视频处理中，可切换镜头。<button type="button" @click="videoJob.abort()">停止等待</button> 已提交的任务仍会继续。</p>
    <p v-if="error || jobs.errors.get('video')" class="error" role="alert">{{ error || jobs.errors.get('video') }}</p>
  </section>
  <el-dialog :modelValue="!!draft" title="确认视频生成" width="min(760px, 92vw)" alignCenter appendToBody destroyOnClose @update:modelValue="!$event && closeReview()">
    <template v-if="reviewedDraft">
      <p class="reviewMeta">{{ reviewedDraft.modelLabel }} · {{ reviewedDraft.input.duration }} 秒 · {{ reviewedDraft.input.ratio }} {{ reviewedDraft.input.resolution }}</p>
      <p v-if="reviewedDraft.references.length" class="reviewCaption">{{ draft?.prepared.length ? storyboardReferenceGuidance : '本次将提交以下参考素材。' }}</p>
      <div v-if="reviewImageCount" class="reviewCompression">
        <el-button v-if="!compression" size="small" :loading="compressing" :disabled="checkingReferences" @click="compressReferences">无损压缩参考图</el-button>
        <el-button v-else-if="compression.changed" size="small" @click="clearCompression">使用原图</el-button>
        <span v-if="compressing" role="status">正在检查 {{ compressionProgress }}/{{ reviewImageCount }} 张参考图</span>
        <span v-else-if="compression" role="status">
          {{ compression.changed ? `已压缩 ${compression.changed} 张 · ${formatBytes(compression.before)} → ${formatBytes(compression.after)}` : `没有找到可进一步无损缩小的图片 · ${formatBytes(compression.before)}` }}
        </span>
        <span v-else>保持原尺寸和画质</span>
      </div>
      <p v-if="compressionError" class="error" role="alert">{{ compressionError }}</p>
      <p v-if="checkingReferences" class="reviewCaption" role="status">正在校验 {{ reviewImageCount }} 张参考图的尺寸和体积…</p>
      <p v-else-if="invalidReferenceCount" class="error" role="alert">{{ invalidReferenceCount }} 张参考图未通过校验，请查看下方提示。</p>
      <ol v-if="reviewedDraft.references.length" class="reviewItems">
        <li v-for="(item, index) in reviewedDraft.references" :key="index" :class="{invalidReference:!!reviewImageChecks[index]?.issues.length}">
          <img v-if="item.url" :src="item.url" :alt="item.label" />
          <mentionThumbnail v-else-if="!item.mimeType.startsWith('audio/')" class="assetPreview" :directory="directory" :thumbnail="{ url: item.path, mimeType: item.mimeType }" />
          <strong>{{ item.label }}</strong>
          <small v-if="reviewImageChecks[index]?.dimensions">{{ reviewImageChecks[index]?.dimensions }}</small>
          <small v-if="item.size !== undefined">{{ item.originalSize !== item.size ? `${formatBytes(item.originalSize!)} → ` : '' }}{{ formatBytes(item.size) }}</small>
          <small v-else-if="reviewImageChecks[index]?.fileSize">{{ reviewImageChecks[index]?.fileSize }}</small>
          <small v-for="issue in reviewImageChecks[index]?.issues" :key="issue" class="error">{{ issue }}</small>
        </li>
      </ol>
      <p v-else class="reviewCaption">本次仅提交文字。</p>
      <performancePreview v-if="reviewInput" :original="reviewedDraft.prompt" :input="reviewInput" :model="reviewedDraft.model"
        :direction="reviewedDraft.performance" :extra="reviewedDraft.directionText" :previous="previousPerformance" />
      <details class="reviewPrompt">
        <summary>查看和编辑最终提示词</summary>
        <label>本次提交提示词<textarea v-model="reviewText" rows="7" /></label>
        <small>这里的修改仅用于本次生成。</small>
        <el-button v-if="reviewText !== reviewedDraft.input.prompt" text @click="reviewText = reviewedDraft.input.prompt">复原本次提交文本</el-button>
        <p v-if="!reviewText.trim()" class="error" role="status">请填写本次提交提示词。</p>
      </details>
    </template>
    <template #footer><el-button @click="closeReview">返回编辑</el-button><el-button type="primary" :disabled="!canConfirmReview" @click="generate">确认生成</el-button></template>
  </el-dialog>
</template>

<script setup lang="ts">
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const film = useFilmMemory();
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useNodeAi, invalidateNodeModels, type NodeMediaModel, type NodeVideoRequest, type NodeMediaTaskStatus } from "@lum/nodes-scaffold/nodeAi";
import { useModelForm } from "@lum/node-shared/useModelForm";
import { appendPerformance, performanceProblem, performanceText, type PerformanceDirection } from "@lum/node-shared/performance";
import { referenceUsePrompt, type ReferenceSource } from "@lum/node-shared/referenceUse";
import performancePanel from "@lum/node-shared/performancePanel";
import performancePreview from "@lum/node-shared/performancePreview";
import referenceUseEditor from "@lum/node-shared/referenceUseEditor";
import modelForm from "@lum/node-shared/modelForm";
import { getMediaMimeType, mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles, { WorkspaceImageMetadataUnavailable } from "@/lib/workspaceFiles";
import { ensureFolder } from "@/lib/storyboardBridge";
import { boardVideoMedia, boardVideoReferences, availableBoardModes, createBoardVideoState, videoModelSettings, isSeedance25Model, seedanceReferenceImageIssues,
  type BoardReferenceImageInfo, type BoardVideoVersion, type BoardVideoWorkflow } from "./boardVideoModel";
import { isBoardAssetPath, type BoardShot, type BoardAsset } from "./boardProject";
import { boardImageRecords, composeBoardVideoPrompt } from "./boardTimelineModel";
import boardContinuityClip from "./boardContinuityClip.vue";
import { boardCardNumber, createBoardCardPng } from "./boardCard";
import boardVideoHistory from "./boardVideoHistory.vue";
import type { BoardShotJobs } from "./boardFrameJobs";
import { storeAssetBlob } from "./boardAssetImages";
import { compressVideoReference } from "./boardVideoReferenceCompression";
import type { prepareShotVideoReferences } from "./boardFrameReferences";

const props = defineProps<{
  jobs: BoardShotJobs; shot: BoardShot; referenceIds: string[]; directory: string; prompt: string; promptOverride?: string; ratio: string; persist: () => Promise<void>; assets: BoardAsset[]; addAsset: (asset: BoardAsset) => void;
  historyTarget: HTMLElement; modeTarget: HTMLElement; submitTarget: HTMLElement;
  adoptVersion: (shot: BoardShot, version: BoardVideoVersion) => Promise<void>;
  previousShot?: BoardShot;
  artId?: string;
  previousSceneShot?: BoardShot;
  directing?: ReturnType<typeof prepareShotVideoReferences>["directing"];
  usePreviousTail: (workflow: "first" | "both") => Promise<void>;
}>();
type Edge = "first" | "last";
type Stage = Edge | "video";
props.shot.video ??= { ...createBoardVideoState(), workflow: props.shot.frames.last ? "both" : props.shot.frames.first ? "first" : "multi" };
const video = computed(() => props.shot.video!);
const ai = useNodeAi("视频提示词");
const models = shallowRef<NodeMediaModel[]>([]);
const modelKey = (item: NodeMediaModel) => JSON.stringify([item.providerId, item.modelId]);
const model = computed(() => models.value.find(item => modelKey(item) === video.value.model));
const loading = ref(false), error = ref(""), localBusy = ref(false), adopting = ref(false);
const videoJob = computed(() => props.jobs.active.get("video"));
const busy = computed(() => localBusy.value || !!videoJob.value);
const lifetime = new AbortController();
onScopeDispose(() => { lifetime.abort(); closeReview(); });
useModelForm(video, model);
const tabs = [{ id: "multi", label: "多模态" }, { id: "first", label: "首帧" }, { id: "both", label: "首尾帧" }] as const;
const enabledTabs = computed<BoardVideoWorkflow[]>(() => {
  if (!model.value) return ["multi","first","both"];
  const available = model.value.mode ?? [];
  const result: BoardVideoWorkflow[] = [];
  if (!available.length || available.some(item => Array.isArray(item) || item === "text" || item === "singleImage")) result.push("multi");
  if (available.some(item => item === "endFrameOptional" || item === "startFrameOptional")) result.push("first");
  if (available.some(item => item === "startEndRequired" || item === "endFrameOptional" || item === "startFrameOptional")) result.push("both");
  return result;
});
const workflow = computed(() => {
  const legacy: BoardVideoWorkflow = props.shot.frames.last ? "both" : props.shot.frames.first ? "first" : "multi";
  const selected = video.value.workflow ?? legacy;
  return enabledTabs.value.includes(selected) ? selected : enabledTabs.value[0] ?? selected;
});
// 调度附图只在多模态提交时加入，不能作为独立的项目素材写入首尾帧。
const videoMedia = computed(() => {
  const roles = workflow.value === "multi" ? props.directing?.roles.filter(asset =>
    props.promptOverride === undefined || props.promptOverride.includes("@" + asset.name)) : undefined;
  if (!roles?.length) return { ids: props.referenceIds, assets: props.assets };
  return { ids: [...props.referenceIds, ...roles.map(asset => asset.id)], assets: [...props.assets, ...roles] };
});
const directedPrompt = computed(() => {
  const { directing, shot, prompt } = props;
  if (!directing) return prompt;
  const multi = workflow.value === "multi";
  const priority = shot.segments.filter(frame => frame.directing || frame.direction).map(frame => frame.from + "–" + frame.to + " 秒");
  return [prompt, multi && "调度原图 @" + directing.plate.name,
    multi && directing.roles.length && "角色造型 " + directing.roles.map(asset => "@" + asset.name).join("、"),
    directing.prompt, priority.length && "调度仅用于未指定构图的时间段。" + priority.join("、") + " 严格遵循已确认的逐格设计。"
  ].filter(Boolean).join("\n");
});
const generationPrompt = computed({
  get: () => props.promptOverride ?? directedPrompt.value,
  set(text: string) {
    if (text === directedPrompt.value) delete video.value.promptOverride;
    else video.value.promptOverride = text;
  },
});
const historyPanel = ref<InstanceType<typeof boardVideoHistory>>();
const chosenStage = ref<Stage>();
const stage = computed<Stage>({
  get() {
    if (workflow.value === "multi") return "video";
    if (chosenStage.value === "last" && workflow.value !== "both") return "first";
    return chosenStage.value ?? "first";
  },
  set(value) { chosenStage.value = value; },
});
async function openVersion(id: string) {
  stage.value = "video";
  await historyPanel.value?.openVersion(id);
}
defineExpose({ openVersion });
const stageLabels = { first: "首帧", last: "尾帧", video: "生成视频" };
const stages = computed<Stage[]>(() => workflow.value === "both" ? ["first", "last", "video"] : ["first", "video"]);
function switchWorkflow(next: BoardVideoWorkflow) {
  if (!enabledTabs.value.includes(next)) return;
  if (!video.value.workflow) video.value.cardRefs ??= [];
  video.value.workflow = next;
  chosenStage.value = undefined;
}
const modeNames: Record<string, string> = { text: "文本", singleImage: "单图参考", startEndRequired: "首尾帧", endFrameOptional: "尾帧可选", startFrameOptional: "首帧可选" };
const modeLabel = (mode: NonNullable<NodeVideoRequest["mode"]>) => Array.isArray(mode) ? mode.map(rule => rule.replace("imageReference:", "图片 ").replace("audioReference:", "音频 ").replace("videoReference:", "视频 ")).join(" / ") : modeNames[mode] ?? mode;
const cardChoices = computed(() => props.shot.segments.flatMap((frame, index) => isBoardAssetPath(frame.imagePath)
  ? [{ frame, index, label: boardCardNumber(index) + " · " + frame.from + "–" + frame.to + " 秒" }] : []));
const imageLimit = computed(() => {
  const available = model.value?.mode;
  if (!available?.length) return undefined;
  return Math.max(0, ...available.map(mode => mode === "singleImage" ? 1 : Array.isArray(mode)
    ? Number(mode.find(rule => rule.startsWith("imageReference:"))?.split(":")[1] ?? 0) : 0));
});
const storyboardReferenceGuidance = "分镜图仅参考构图、景别与运镜，成片画风以视频提示词和美术设定为准。";
const supportsStoryboardReferences = computed(() => model.value?.mode?.some(mode =>
  Array.isArray(mode) && mode.some(rule => rule.startsWith("imageReference:"))) ?? false);
const ordinaryIds = computed(() => {
  if (workflow.value !== "multi") return [];
  if (video.value.cardRefs) return video.value.cardRefs;
  return video.value.workflow && supportsStoryboardReferences.value ? cardChoices.value.map(card => card.frame.id) : [];
});
const ordinaryCards = computed(() => cardChoices.value.filter(card => ordinaryIds.value.includes(card.frame.id)));
function toggleCard(id: string, checked: boolean) {
  const ids = new Set(ordinaryIds.value);
  if (checked) ids.add(id);
  else ids.delete(id);
  video.value.cardRefs = [...ids];
}
const storyboardPreviewPaths = computed(() => new Set(props.shot.segments.flatMap(frame =>
  boardImageRecords(frame).flatMap(record => record.state === "ready" && record.path ? [record.path] : []))));
const frameAsset = (edge: Edge) => props.assets.find(asset => asset.id === props.shot.frames[edge]);
const activeEdge = computed<Edge>(() => stage.value === "last" ? "last" : "first");
const stageName = computed(() => stageLabels[activeEdge.value]);
const legacyStoryboardFrame = computed(() => !props.shot.frames[activeEdge.value]
  && (activeEdge.value === "first" ? video.value.cardFirst : video.value.cardLast));
type FrameSource = { id: string; path: string; mimeType: string; label: string };
const assetKey = (id: string) => "asset:" + id;
const imageChoices = computed(() => props.assets
  .filter(asset => asset.mimeType.startsWith("image/") && isBoardAssetPath(asset.path) && !storyboardPreviewPaths.value.has(asset.path))
  .map(asset => ({ id: assetKey(asset.id), assetId: asset.id, path: asset.path, mimeType: asset.mimeType, label: asset.name })));
function selectedSource(edge: Edge): FrameSource | undefined {
  return imageChoices.value.find(asset => asset.assetId === props.shot.frames[edge]);
}
const frameSlots = computed(() => (workflow.value === "both" ? ["first", "last"] as const : ["first"] as const)
  .map(edge => ({ edge, source: selectedSource(edge) })));
const stageSelection = computed(() => selectedSource(activeEdge.value)?.id ?? (props.shot.frames[activeEdge.value] ? "missing" : ""));
const stageChoices = computed(() => {
  const selected = selectedSource(activeEdge.value);
  return selected ? [selected] : [];
});
function setFrame(key: string, edge = activeEdge.value, uploadedAssetId?: string) {
  const assetId = uploadedAssetId ?? imageChoices.value.find(choice => choice.id === key)?.assetId;
  if (key && !assetId) return;
  props.shot.frames[edge] = assetId ?? "";
  if (edge === "first") {
    delete video.value.cardFirst;
    delete video.value.cardFirstPath;
  } else {
    delete video.value.cardLast;
    delete video.value.cardLastPath;
  }
}
const frameUpload = ref<HTMLInputElement>();
async function uploadFrame(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0];
  input.value = "";
  if (!file || busy.value) return;
  const edge = activeEdge.value;
  localBusy.value = true;
  error.value = "";
  try {
    const mime = getMediaMimeType(file);
    if (!file.size || !mime.startsWith("image/")) throw new Error("请选择有效的图片文件。");
    const extension = /[.]([a-z0-9]{1,10})$/i.exec(file.name)?.[1] ?? "png";
    const media = await storeAssetBlob(useWorkspaceFiles(props.directory), new Blob([file], { type: mime }), extension);
    lifetime.signal.throwIfAborted();
    const id = crypto.randomUUID();
    props.addAsset({ id, name: file.name.replace(/[.][^.]+$/, "") || stageLabels[edge], kind: "reference", ...media });
    setFrame(assetKey(id), edge, id);
    await props.persist();
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = message(cause);
  } finally { localBusy.value = false; }
}
const adoptedPrevious = computed(() => {
  const previous = (props.previousShot ?? props.previousSceneShot)?.video;
  return previous?.versions.find(version => version.id === previous.adoptedId && version.state === "ready" && isBoardAssetPath(version.path));
});
const previousTailAvailable = computed(() => !!props.previousShot && !!adoptedPrevious.value);
const previousImage = computed(() => {
  const version = adoptedPrevious.value;
  if (!version) return;
  const image = props.assets.find(item => item.mimeType.startsWith("image/") && isBoardAssetPath(item.path)
    && item.path.startsWith("assets/storyboard/continuity/" + version.id + "-")
    && (item.id === props.shot.frames.first || props.referenceIds.includes(item.id)));
  if (image) return { directory: props.directory, label: image.name, path: image.path, mimeType: image.mimeType };
});
const previousPerformance = computed(() => {
  const shot = props.previousShot ?? props.previousSceneShot;
  if (!shot) return;
  const cut = !props.previousShot;
  const label = (cut ? "上一场 · " : "") + shot.name;
  const version = adoptedPrevious.value;
  if (version) {
    const text = version.request?.prompt ?? version.prompt;
    return { id: version.id, label: label + " · 已采用版本的提交记录", text, cut,
      direction: version.performance && text.includes(performanceText(version.performance)) ? version.performance : undefined };
  }
  return { id: shot.id, label: label + " · 未采用成片，依据前镜草稿", cut,
    text: shot.video?.promptOverride ?? composeBoardVideoPrompt(shot), direction: shot.video?.performance };
});
async function bringPreviousTail() {
  const selectedWorkflow = workflow.value;
  if (busy.value || selectedWorkflow === "multi" || !previousTailAvailable.value) return;
  localBusy.value = true;
  error.value = "";
  try { await props.usePreviousTail(selectedWorkflow); }
  catch (cause) { if (!lifetime.signal.aborted) error.value = message(cause); }
  finally { localBusy.value = false; }
}
const media = computed(() => {
  try {
    if (ordinaryCards.value.length !== ordinaryIds.value.length) {
      throw Error("选中的分镜卡已失效，请重新选择。");
    }
    const shot = props.shot;
    const frames = { first: workflow.value !== "multi" ? shot.frames.first : "", last: workflow.value === "both" ? shot.frames.last : "" };
    if (props.assets.some(asset => (asset.id === frames.first || asset.id === frames.last) && storyboardPreviewPaths.value.has(asset.path))) {
      throw Error("分镜图仅用作构图参考，请另选或上传符合成片风格的关键帧。");
    }
    const data = boardVideoMedia({ ...shot, refs: workflow.value === "multi" ? videoMedia.value.ids : [], frames }, videoMedia.value.assets);
    const imageRef = (card: (typeof cardChoices.value)[number]) => ({ path: card.frame.imagePath!, mimeType: "image/png" });
    data.images.push(...ordinaryCards.value.map(imageRef));
    return { data };
  } catch (cause) { return { error: message(cause) }; }
});
const imageCount = computed(() => media.value.data?.images.length ?? 0);
const capacityLabel = computed(() => [
  "图片参考 " + imageCount.value + " 张", imageLimit.value !== undefined && "模型最多 " + imageLimit.value + " 张",
  media.value.data?.videos.length && "视频 " + media.value.data.videos.length + " 段",
  media.value.data?.audios.length && "音频 " + media.value.data.audios.length + " 段",
].filter(Boolean).join(" · "));
const modes = computed(() => {
  if (!model.value || !media.value.data) return [];
  const available = availableBoardModes(model.value, media.value.data);
  return ordinaryCards.value.length ? available.filter(Array.isArray) : available;
});
const durations = computed(() => [...new Set(model.value?.durationResolutionMap?.flatMap(config => config.duration))].sort((a,b) => a-b));
const resolutions = computed(() => [...new Set(model.value?.durationResolutionMap?.filter(config => config.duration.includes(props.shot.duration)).flatMap(config => config.resolution))]);
watch(modes, items => {
  if (!model.value || items.some(item => JSON.stringify(item) === video.value.mode)) return;
  const preferred = items.find(Array.isArray) ?? items[0];
  video.value.mode = preferred ? JSON.stringify(preferred) : "";
}, { immediate: true, flush: "sync" });
watch(resolutions, items => {
  if (model.value && !items.includes(video.value.resolution)) video.value.resolution = items[0] ?? "";
}, { immediate: true, flush: "sync" });
const problem = computed(() => {
  if (!videoJob.value && video.value.versions.some(version => version.state === "pending")) return "本镜已有待取回的视频，请在生成记录中复查原任务。";
  if (media.value.error) return media.value.error;
  const shot = props.shot;
  if (!generationPrompt.value.trim()) return "请填写视频提示词。";
  if (shot.segments.length && (shot.segments.some((frame, i) => frame.to <= frame.from || Math.abs(frame.from - (shot.segments[i - 1]?.to ?? 0)) > 0.000001)
    || Math.abs(shot.segments.at(-1)!.to - shot.duration) > 0.000001)) return "分镜时间轴需要连续覆盖整个镜头，请调整分格后再生成。";
  if (workflow.value === "first" && !media.value.data?.firstFrame) return "请先选择首帧画面。";
  if (workflow.value === "both" && (!media.value.data?.lastFrame || !media.value.data?.firstFrame && !model.value?.mode?.includes("startFrameOptional"))) return "请先选择模型所需的首尾帧画面。";
  if (ordinaryCards.value.length && !supportsStoryboardReferences.value) return "当前模型不能将分镜图作为独立参考，请切换支持图片参考的模型或清空分镜卡。";
  const maximum = Math.min(imageLimit.value ?? 64, 64);
  if (imageCount.value > maximum) return "参考图超出 " + (imageCount.value - maximum) + " 张，请调整勾选或切换模型。";
  if (model.value?.mode?.length && !modes.value.length) return "当前模型不支持这组参考素材，请调整素材或切换模型。";
  if (durations.value.length && !durations.value.includes(props.shot.duration)) return "请选择当前模型支持的镜头时长。";
  return "";
});
function message(cause: unknown) { return cause instanceof Error ? cause.message : String(cause); }
async function loadModels(refresh = true) {
  if (loading.value) return;
  loading.value = true;
  error.value = "";
  try {
    if (refresh) invalidateNodeModels("media");
    const available = await ai.getMediaModels();
    if (lifetime.signal.aborted) return;
    const state = video.value;
    const automatic = state.automaticModelSettings === videoModelSettings(state) ||
      (!state.model && !state.mode && !state.resolution && !Object.keys(state.other).length);
    models.value = available.filter(item => item.type === "video");
    if (!model.value) {
      const initial = models.value.find(item => item.isDefault) ?? models.value[0];
      if (initial) state.model = modelKey(initial);
    }
    // 模型表单、模式和分辨率均同步初始化，记录整组默认值供脚本导入区分手工配置。
    if (automatic && state.model) state.automaticModelSettings = videoModelSettings(state);
  } catch (cause) { if (!lifetime.signal.aborted) error.value = message(cause); }
  finally { loading.value = false; }
}
onMounted(() => {
  void loadModels(false);
  const pending = video.value.versions.find(v => v.state === "pending");
  if (pending && !props.jobs.errors.has("video")) void recover(pending);
});

type PreparedImage = { path: string; blob: Blob; url: string };
type ReviewReference = { label: string; path: string; mimeType: string; url?: string; size?: number; originalSize?: number; dimensions?: BoardReferenceImageInfo };
type MediaRole = NonNullable<NodeVideoRequest["referenceOrder"]>[number];
type CardChoice = (typeof cardChoices.value)[number];
type CardRole = { type: "image"; index: number };
type SubmissionSource = { label: string } & ({ asset: BoardAsset; role: MediaRole; names?: string[] } | { card: CardChoice; role: CardRole });
const submissionSources = computed(() => {
  const sources: SubmissionSource[] = [];
  if (!media.value.data) return sources;
  if (workflow.value === "multi") {
    const counts = { image: 0, audio: 0, video: 0 };
    const labels = { image: "参考图", audio: "音频", video: "视频" };
    for (const { asset, names } of boardVideoReferences({ ...props.shot, refs: videoMedia.value.ids }, videoMedia.value.assets)) {
      const type = asset.mimeType.split("/")[0] as keyof typeof counts;
      const index = counts[type]++;
      sources.push({ asset: { ...asset }, names, role: { type, index }, label: labels[type] + " " + (index + 1) + " · " + asset.name });
    }
    for (const card of ordinaryCards.value) {
      const index = counts.image++;
      sources.push({ card: { ...card, frame: { ...card.frame } }, role: { type: "image", index },
        label: "参考图 " + (index + 1) + " · " + card.label + " · 构图参考" });
    }
  } else {
    for (const edge of ["first", "last"] as const) {
      if (edge === "last" && workflow.value !== "both") continue;
      const asset = frameAsset(edge);
      const role: MediaRole = { type: edge === "first" ? "firstFrame" : "lastFrame" };
      if (asset) sources.push({ asset: { ...asset }, role, label: stageLabels[edge] + " · " + asset.name });
    }
  }
  return sources;
});
const imageSources = computed<ReferenceSource[]>(() => submissionSources.value.flatMap((source, index) => {
  if (!("asset" in source) || !source.asset.mimeType.startsWith("image/")) return [];
  const frame = source.role.type === "firstFrame" ? "首帧" : source.role.type === "lastFrame" ? "尾帧" : "";
  return [{ id: source.role.type + ":" + source.asset.id, label: [frame, source.asset.name].filter(Boolean).join(" · "), number: index + 1,
    image: { path: source.asset.path, mimeType: source.asset.mimeType }, token: frame || "{{ref " + (index + 1) + "}}" }];
}));
function directImage(source: ReferenceSource) {
  film.direct("shot:" + props.shot.id, "当前分镜", source.image);
}
type VideoDraft = {
  id: string; input: NodeVideoRequest; prompt: string; model: NodeMediaModel; modelLabel: string; checkReferences: boolean;
  performance?: PerformanceDirection; directionText: string; prepared: PreparedImage[]; references: ReviewReference[];
};
type ReviewCompression = { draft: VideoDraft; copies: PreparedImage[]; changed: number; before: number; after: number };
const draft = shallowRef<VideoDraft>();
const reviewText = ref("");
const compression = shallowRef<ReviewCompression>();
const reviewedDraft = computed(() => compression.value?.draft ?? draft.value);
const reviewInput = computed(() => reviewedDraft.value && { ...reviewedDraft.value.input, prompt: reviewText.value });
const directionProblem = computed(() => reviewInput.value && performanceProblem(reviewInput.value, reviewedDraft.value?.performance, reviewedDraft.value?.model,
  { previous: previousPerformance.value }));
const reviewImageCount = computed(() => draft.value?.references.filter(item => item.mimeType.startsWith("image/")).length ?? 0);
const inspectedReferences = shallowRef<Array<BoardReferenceImageInfo | undefined>>();
const checkingReferences = computed(() => !!draft.value?.checkReferences && reviewImageCount.value > 0 && !inspectedReferences.value);
const reviewImageChecks = computed(() => {
  const current = reviewedDraft.value;
  if (!current?.checkReferences || !inspectedReferences.value) return [];
  return current.references.map((reference, index) => {
    if (!reference.mimeType.startsWith("image/")) return;
    const source = reference.dimensions ?? inspectedReferences.value?.[index];
    const metadata = source && { ...source, sizeBytes: reference.size ?? source.sizeBytes };
    const width = metadata?.width, height = metadata?.height;
    const dimensions = width && height ? `${width} × ${height} px · 宽高比 ${(width / height).toFixed(3)}` : "";
    return { dimensions, fileSize: metadata ? formatBytes(metadata.sizeBytes) : "", issues: seedanceReferenceImageIssues(metadata) };
  });
});
const invalidReferenceCount = computed(() => reviewImageChecks.value.filter(item => item?.issues.length).length);
const compressionReadLimit = 128 * 1024 ** 2;
const compressing = ref(false), compressionProgress = ref(0), compressionError = ref("");
let compressionController: AbortController | undefined;
let inspectionController: AbortController | undefined;
const canConfirmReview = computed(() => !!reviewedDraft.value && !!reviewText.value.trim() && !busy.value && !compressing.value &&
  !checkingReferences.value && !invalidReferenceCount.value && !directionProblem.value);
function formatBytes(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 ** 2).toFixed(2)} MB`;
}
function clearCompression() {
  compression.value?.copies.forEach(image => URL.revokeObjectURL(image.url));
  compression.value = undefined;
  compressionError.value = "";
}
function closeReview() {
  inspectionController?.abort();
  inspectionController = undefined;
  inspectedReferences.value = undefined;
  compressionController?.abort();
  compressionController = undefined;
  compressing.value = false;
  clearCompression();
  draft.value?.prepared.forEach(image => URL.revokeObjectURL(image.url));
  draft.value = undefined;
  reviewText.value = "";
}

async function inspectReferenceBlob(blob: Blob): Promise<BoardReferenceImageInfo> {
  const sizeBytes = blob.size;
  // 整张分镜卡在确认前还没有落盘，直接读浏览器生成的 PNG 尺寸字段。
  if (blob.type === "image/png" && sizeBytes >= 24) {
    const header = new DataView(await blob.slice(0, 24).arrayBuffer());
    if (header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a && header.getUint32(12) === 0x49484452) {
      return { width: header.getUint32(16), height: header.getUint32(20), sizeBytes };
    }
  }
  const image = await createImageBitmap(blob);
  try { return { width: image.width, height: image.height, sizeBytes }; }
  finally { image.close(); }
}

async function inspectReviewReferences(current: VideoDraft) {
  const controller = new AbortController();
  inspectionController = controller;
  const { signal } = controller;
  const files = useWorkspaceFiles(current.input.directory);
  const prepared = new Map(current.prepared.map(item => [item.path, item.blob]));
  const pending = current.references.map((reference, index) => ({ reference, index }))
    .filter(({ reference }) => reference.mimeType.startsWith("image/"));
  const results: Array<BoardReferenceImageInfo | undefined> = [];
  const requests = new Map<string, Promise<BoardReferenceImageInfo>>();
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, pending.length) }, async () => {
    while (!signal.aborted && next < pending.length) {
      const { reference, index } = pending[next++]!;
      const key = JSON.stringify([reference.path, reference.mimeType]);
      let request = requests.get(key);
      if (!request) {
        const blob = prepared.get(reference.path);
        request = blob ? inspectReferenceBlob(blob) : files.readImageMetadata(reference.path, signal).catch(async cause => {
          if (!(cause instanceof WorkspaceImageMetadataUnavailable)) throw cause;
          const source = await files.readBlob(reference.path, reference.mimeType, compressionReadLimit, signal);
          return inspectReferenceBlob(source).catch(() => ({ sizeBytes: source.size }));
        });
        requests.set(key, request);
      }
      try { results[index] = await request; }
      catch { results[index] = undefined; }
    }
  }));
  if (!signal.aborted && draft.value === current) inspectedReferences.value = results;
  if (inspectionController === controller) inspectionController = undefined;
}

async function compressReferences() {
  const original = draft.value;
  if (!original || compressing.value || checkingReferences.value || compression.value || !reviewImageCount.value) return;
  const controller = new AbortController();
  compressionController = controller;
  const { signal } = controller;
  compressing.value = true;
  compressionProgress.value = 0;
  compressionError.value = "";
  const copies: PreparedImage[] = [];
  let committed = false, label = "";
  try {
    const input = { ...original.input, images: [...(original.input.images ?? [])] };
    const references = [...original.references];
    const workspace = useWorkspaceFiles(input.directory);
    const originalBlobs = new Map(original.prepared.map(image => [image.path, image.blob]));
    const processed = new Map<string, { before: number; after: number; copy?: PreparedImage; imageInfo?: BoardReferenceImageInfo }>();
    let before = 0, after = 0, changed = 0;
    for (const [index, reference] of references.entries()) {
      if (!reference.mimeType.startsWith("image/")) continue;
      signal.throwIfAborted();
      label = reference.label;
      const key = JSON.stringify([reference.path, reference.mimeType]);
      let result = processed.get(key);
      if (!result) {
        const source = originalBlobs.get(reference.path) ?? await workspace.readBlob(reference.path, reference.mimeType, compressionReadLimit, signal);
        signal.throwIfAborted();
        const blob = await compressVideoReference(source, signal);
        signal.throwIfAborted();
        result = { before: source.size, after: blob.size };
        if (original.checkReferences && blob.size < source.size) {
          result.imageInfo = await inspectReferenceBlob(blob).catch(() => ({ sizeBytes: blob.size }));
          signal.throwIfAborted();
        }
        if (blob.size < source.size) {
          const extension = blob.type === "image/jpg" ? "jpg" : Object.entries(mediaMimeTypes).find(([, mime]) => mime === blob.type)?.[0];
          if (!extension) throw new Error("无法识别压缩后图片的格式");
          const path = `assets/storyboard/videoRefs/${original.id}-${index + 1}.${extension}`;
          result.copy = { path, blob, url: URL.createObjectURL(blob) };
          copies.push(result.copy);
        }
        processed.set(key, result);
      }
      const { copy } = result;
      references[index] = { ...reference, originalSize: result.before, size: result.after, dimensions: result.imageInfo };
      before += result.before;
      after += result.after;
      compressionProgress.value++;
      if (!copy) continue;
      const media = { path: copy.path, mimeType: copy.blob.type };
      const role = input.referenceOrder?.[index];
      if (role?.type === "image") input.images[role.index] = media;
      else if (role?.type === "firstFrame") input.firstFrame = media;
      else if (role?.type === "lastFrame") input.lastFrame = media;
      else throw new Error("参考图的提交顺序已失效，请重新确认视频生成");
      Object.assign(references[index]!, media, { url: copy.url });
      changed++;
    }
    signal.throwIfAborted();
    const paths = new Set(references.map(item => item.path));
    const prepared = [...original.prepared.filter(image => paths.has(image.path)), ...copies];
    compression.value = { draft: { ...original, input, prepared, references }, copies, changed, before, after };
    committed = true;
  } catch (cause) {
    if (!signal.aborted) compressionError.value = `${label ? `「${label}」` : ""}压缩失败。${message(cause)}`;
  } finally {
    if (!committed) copies.forEach(image => URL.revokeObjectURL(image.url));
    if (compressionController === controller) {
      compressionController = undefined;
      compressing.value = false;
    }
  }
}

// 预览与确认使用同一份引用顺序、模型配置和提示词。分镜卡只在打开确认窗口时编码。
const submission = computed(() => {
  if (!model.value || problem.value || !media.value.data) return;
  try {
    const displayPrompt = generationPrompt.value;
    const uses = referenceUsePrompt(imageSources.value, video.value.referenceUses);
    const sources = submissionSources.value;
    const mapping: string[] = [];
    const mentions = new Map<string, { index: number; ambiguous?: boolean }>();
    const referenceOrder: NonNullable<NodeVideoRequest["referenceOrder"]> = [];
    for (const [index, source] of sources.entries()) {
      referenceOrder.push(source.role);
      if ("asset" in source) for (const name of source.names ?? [source.asset.name]) {
        if (!name) continue;
        const previous = mentions.get(name);
        if (!previous) mentions.set(name, { index: index + 1 });
        else if (previous.index !== index + 1) previous.ambiguous = true;
      }
    }
    let prompt = displayPrompt;
    if (mentions.size) {
      const names = [...new Set([...mentions.keys(), ...props.assets.map(asset => asset.name)])].filter(Boolean).sort((a,b) => b.length - a.length);
      const pattern = names.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
      prompt = prompt.replace(new RegExp("@(" + pattern + ")", "gu"), (tag, name: string) => {
        const mention = mentions.get(name);
        if (!mention) return tag;
        if (mention.ambiguous) throw Error("引用素材「" + name + "」有重名项，请重命名后生成");
        return "{{ref " + mention.index + "}}";
      });
    }
    const input: NodeVideoRequest = { directory: props.directory, providerId: model.value.providerId, modelId: model.value.modelId,
      prompt, ratio: props.ratio, duration: props.shot.duration, resolution: video.value.resolution || undefined,
      ...media.value.data, images: [...media.value.data.images], referenceOrder,
      generateAudio: model.value.audio === "optional" ? video.value.generateAudio : model.value.audio,
      other: JSON.parse(JSON.stringify(video.value.other)), mode: modes.value.find(item => JSON.stringify(item) === video.value.mode) ?? modes.value[0],
      outputDirectory: "assets/storyboard/videos" };
    for (const [index, source] of sources.entries()) if ("card" in source) {
      mapping.push("第 " + (source.role.index + 1) + " 张参考图（{{ref " + (index + 1) + "}}）是 " + source.card.label + " 的分镜构图参考。");
    }
    if (mapping.length) input.prompt = [
      prompt,
      storyboardReferenceGuidance + "保留机位、人物站位和空间关系。卡片的绘制方式不改变成片的色板、线条、光影和材质。",
      "分镜图不得用作起始帧、尾帧或直接出现在视频中。卡片的排版、标记和文字不得出现在成片中。动作、剧情和台词以视频提示词为准。",
      ...mapping,
    ].join("\n");
    const base = input.prompt;
    input.prompt = film.append([base, uses].filter(Boolean).join("\n\n"), "media",
      [displayPrompt, ...sources.map(item => item.label)].join("\n"), input.modelId, "shot:" + props.shot.id);
    return { input, displayPrompt, sources, model: model.value, directionText: input.prompt.slice(base.length).trim() };
  } catch (cause) { return { error: message(cause) }; }
});

async function review() {
  const sourcePlan = submission.value;
  if (busy.value || draft.value || !sourcePlan) return;
  if (!sourcePlan.input) { error.value = sourcePlan.error; return; }
  localBusy.value = true; error.value = "";
  const prepared: PreparedImage[] = [];
  try {
    const id = crypto.randomUUID();
    const { model: selected, displayPrompt, sources, directionText } = sourcePlan;
    const performance: PerformanceDirection | undefined = video.value.performance && JSON.parse(JSON.stringify(video.value.performance));
    const modelLabel = selected.label, checkReferences = isSeedance25Model(selected);
    const references: ReviewReference[] = [];
    const input = { ...sourcePlan.input, images: [...(sourcePlan.input.images ?? [])], prompt: appendPerformance(sourcePlan.input.prompt, performance) };
    for (const source of sources) {
      if ("asset" in source) {
        references.push({ label: source.label, path: source.asset.path, mimeType: source.asset.mimeType });
        continue;
      }
      const { card, role, label } = source;
      const png = await createBoardCardPng(input.directory, card.frame, card.index, lifetime.signal);
      lifetime.signal.throwIfAborted();
      const path = "assets/storyboard/cards/" + id + "-" + (prepared.length + 1) + ".png";
      const url = URL.createObjectURL(png);
      prepared.push({ path, blob: png, url });
      const ref = { path, mimeType: "image/png" };
      references.push({ ...ref, label, url });
      input.images[role.index] = ref;
    }
    const current = { id, input, prompt: displayPrompt, performance, directionText, model: selected, modelLabel, checkReferences, prepared, references };
    reviewText.value = input.prompt;
    draft.value = current;
    if (checkReferences && reviewImageCount.value) void inspectReviewReferences(current);
  } catch (cause) {
    prepared.forEach(card => URL.revokeObjectURL(card.url));
    if (!lifetime.signal.aborted) error.value = message(cause);
  } finally { localBusy.value = false; }
}
async function track(version: BoardVideoVersion, signal: AbortSignal, input?: NodeVideoRequest) {
  const { persist, directory, jobs, shot } = props;
  if (!shot.video?.versions.includes(version)) throw Error("本镜视频记录已变化，请重新核对");
  let terminalFailure = false;
  const options = { taskId: version.id, onStatus(status: NodeMediaTaskStatus) {
    terminalFailure = status.state === "failed" || status.state === "cancelled" || status.state === "interrupted" && !status.resumable;
  } };
  try {
    const results = await jobs.trackMedia(version.id, () => input
      ? jobs.ai.generateVideo(input, signal, options)
      : jobs.ai.resumeMedia(directory, version.id, signal, options));
    signal.throwIfAborted();
    jobs.verify();
    if (!shot.video?.versions.includes(version)) return;
    const result = results.find(r => r.mediaType === "video" && /^video\//.test(r.mimeType) && isBoardAssetPath(r.path));
    if (!result) throw Error("原任务未返回有效视频文件");
    Object.assign(version, { state: "ready", path: result.path, mimeType: result.mimeType, message: undefined });
  } catch (cause) {
    if (signal.aborted) throw cause;
    jobs.verify();
    if (!shot.video?.versions.includes(version)) return;
    version.state = terminalFailure || !!(cause as { mediaTaskRejected?: boolean })?.mediaTaskRejected ? "failed" : "interrupted";
    version.message = message(cause);
  }
  await persist();
}
async function generate() {
  const reviewed = reviewedDraft.value;
  if (!reviewed || !reviewInput.value || !canConfirmReview.value) return;
  const { id, modelLabel, prepared } = reviewed;
  const input = reviewInput.value;
  const displayPrompt = input.prompt === reviewed.input.prompt ? reviewed.prompt : input.prompt;
  closeReview();
  error.value = "";
  const state = video.value, { persist, jobs, shot } = props;
  await jobs.run("video", async signal => {
    const verify = () => {
      signal.throwIfAborted();
      jobs.verify();
      if (state !== shot.video) throw new Error("本镜视频设置已替换，未提交视频");
    };
    const workspace = useWorkspaceFiles(input.directory);
    if (prepared.length) {
      signal.throwIfAborted();
      await ensureFolder(workspace, "", "assets");
      signal.throwIfAborted();
      await ensureFolder(workspace, "assets", "storyboard");
      for (const folder of new Set(prepared.map(image => image.path.split("/")[2]!))) {
        signal.throwIfAborted();
        await ensureFolder(workspace, "assets/storyboard", folder);
      }
      for (const image of prepared) {
        signal.throwIfAborted();
        await workspace.write(image.path, image.blob, true, signal);
      }
    }
    verify();
    const { directory, outputDirectory, ...request } = input;
    state.versions.unshift({ id, state: "pending", modelLabel, createdAt: new Date().toISOString(),
      ...(reviewed.performance || reviewed.directionText || input.prompt !== reviewed.input.prompt
        ? { original: reviewed.prompt, performance: reviewed.performance, directionText: reviewed.directionText } : {}),
      prompt: displayPrompt, ratio: input.ratio ?? props.ratio, duration: input.duration, resolution: input.resolution, request });
    const version = state.versions[0]!;
    try {
      await persist();
      verify();
    } catch (cause) {
      const index = state.versions.indexOf(version);
      if (index >= 0) state.versions.splice(index, 1);
      // 此时还未发出生成请求，撤回已经保存的待恢复记录。
      if (signal.aborted) await persist();
      throw cause;
    }
    await track(version, signal, input);
  });
}
async function recover(version: BoardVideoVersion) {
  if (busy.value) return;
  error.value = "";
  await props.jobs.run("video", signal => track(version, signal));
}
async function adopt(version: BoardVideoVersion) {
  if (adopting.value) return;
  adopting.value = true; error.value = "";
  try {
    await props.adoptVersion(props.shot, version);
  } catch (cause) {
    error.value = message(cause);
  }
  finally { adopting.value = false; }
}
</script>

<style scoped lang="scss">
.videoModes, .stages {
  display: inline-flex; box-sizing: border-box; max-width: 100%; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid var(--studio-line); border-radius: 9px; background: var(--studio-soft);
  button { padding: 6px 12px; border: 0; color: var(--studio-muted); border-radius: 6px; background: transparent; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
  button:hover:enabled {background:var(--studio-hover);color:var(--studio-ink);}
  button[aria-pressed="true"], button[aria-pressed="true"]:hover {
    background:var(--studio-tint); color:var(--studio-accent); font-weight:650;
  }
  button:focus-visible {outline:2px solid var(--studio-accent);outline-offset:1px;}
  button:disabled { opacity: .45; cursor: default; }
}
.boardVideo {
  display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; gap: 12px; font-size: 13px; color:var(--studio-ink);
  header, .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  header { justify-content: space-between; }
  h3 { margin: 0; font-size: 14px; }
  label { display:grid;gap:5px;min-width:0;color:var(--studio-muted);font-size:12px; }
  select, button { min-width: 0; border: 1px solid var(--studio-line); border-radius: 8px; padding: 6px 9px; background: var(--studio-soft); color: var(--studio-ink); font: inherit; }
  select { width:100%;text-overflow:ellipsis;background:var(--studio-paper); }
  option { color:var(--studio-ink);background:var(--studio-solid); }
  button {font-size:12px;cursor:pointer;}
  button:enabled:hover {background:var(--studio-hover);}
  :is(select,button):hover:enabled { border-color: var(--studio-accent); }
  :is(select,button,textarea):focus-visible { outline: 2px solid var(--studio-accent); outline-offset: 1px; }
  button:disabled { opacity: .5; cursor: default; }
  .videoPromptField {
    display:grid;grid-template-columns:minmax(0,1fr);min-width:0;gap:5px;
    .promptHeading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .promptHeading span { color: var(--studio-muted); }
    .promptHeading button { padding: 2px 6px; }
  }
  .parameters { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; }
  .modelField { flex: 2 1 180px; }
  .parameters label:not(.modelField):not(.audioOption) { flex: 1 1 80px; }
  .audioOption { display: flex; align-items: center; padding: 6px 0; }
  .refresh {border:0;padding:4px 6px;background:transparent;color:var(--studio-accent);}
  .stages { justify-self: start; }
  .stages button { border: 0; background: transparent; }
  .stages button[aria-pressed="true"] {background:var(--studio-tint);color:var(--studio-accent);}
  .stages span { margin-right: 5px; font-variant-numeric: tabular-nums; color: var(--studio-muted); }
  .frameSlots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr)); gap: 8px; }
  .frameSlot {
    display: grid; gap: 4px; padding: 6px; text-align: left;
    &[aria-pressed="true"] {border-color:var(--studio-accent);background:var(--studio-tint);}
    strong { font-size: 12px; }
  }
  .slotPreview, .slotPlaceholder { width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 4px; background: var(--studio-soft); }
  .slotPreview :deep(img) { object-fit: contain; }
  .slotPlaceholder { display: grid; place-items: center; color: var(--studio-muted); }
  .slotLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--studio-muted); }
  .cardReferences { padding:10px 12px;border-radius:9px;border:1px solid var(--studio-line);background:var(--studio-soft); }
  .cardReferences summary, .reviewPrompt summary { cursor: pointer; }
  .cardReferences summary span { color: var(--studio-muted); margin-left: 4px; }
  .cardReferences .actions { margin: 8px 0; }
  .cardOptions { display: flex; flex-wrap: wrap; gap: 4px 12px; }
  .cardOptions label { display: flex; align-items: center; gap: 4px; }
  input[type="checkbox"] { accent-color: var(--studio-accent); }
  .referenceCount, .error { margin: 0; color: var(--studio-muted); font-size: 12px; }
  .error { color: var(--el-color-danger); overflow-wrap: anywhere; }
}
.generateShot {
  min-width:min(100%,180px);padding:9px 24px;border:0;border-radius:9px;background:var(--studio-accent);
  color:var(--studio-solid);font-family:inherit;font-size:14px;font-weight:600;line-height:1.4;cursor:pointer;
  &:hover:enabled {background:color-mix(in srgb,var(--studio-accent) 80%,var(--studio-ink));}
  &:focus-visible {outline:2px solid var(--studio-accent);outline-offset:2px;}
}
.generateShot:disabled { opacity:.56; cursor:default; }
.frameHistory {
  padding:16px 12px 64px;
  h3 { margin: 0; font-size: 15px; }
  p { color: var(--studio-muted); font-size: 12px; }
  .frameGrid { display: grid; grid-template-columns: repeat(auto-fill,minmax(min(96px,100%),1fr)); gap: 6px; }
  button { display: grid; gap: 4px; min-width: 0; padding: 3px; border: 1px solid var(--studio-line); border-radius: 7px; background: var(--studio-soft); color: inherit; text-align: left; cursor: pointer; }
  button:is([aria-pressed="true"],:hover) {border-color:var(--studio-accent);background:var(--studio-tint);}
  button:focus-visible {outline:2px solid var(--studio-accent);outline-offset:1px;}
  strong { font-size: 11px; overflow-wrap: anywhere; }
  .frameThumb { aspect-ratio: 16/10; width: 100%; height: auto; }
}
.reviewMeta { font-weight: 650; }
.reviewMeta, .reviewCaption { margin: 0 0 9px; }
.reviewCompression { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 9px; font-size: 12px; color: var(--studio-muted); }
.reviewItems {
  display: grid; grid-template-columns: repeat(auto-fit,minmax(min(164px,100%),1fr)); align-items: start; gap: 10px; max-height: 52vh; overflow: auto; padding: 0; margin: 12px 0; list-style: none;
  li { display: grid; justify-items: start; min-width: 0; gap: 6px; }
  img, .assetPreview { width: 100%; height: auto; max-height: 280px; object-fit: contain; background: var(--studio-soft); }
  .assetPreview { aspect-ratio: 16/10; }
  strong { font-size: 12px; overflow-wrap: anywhere; }
  small { color: var(--studio-muted); font-size: 11px; }
  small.error { color: var(--el-color-danger); }
  .invalidReference strong { color: var(--el-color-danger); }
}
.videoPromptField textarea, .reviewPrompt textarea {
  box-sizing: border-box; width: 100%; min-height: 5em; max-height: 45vh; resize: vertical;
  padding:10px 12px;color:var(--studio-ink);background:var(--studio-paper);border:1px solid var(--studio-line);
  border-radius:10px;font:inherit;line-height:1.7;caret-color:var(--studio-accent);
  &::placeholder {color:var(--studio-muted);opacity:1;}
  &:focus-visible { outline: 2px solid var(--studio-accent); outline-offset: 1px; }
}
.reviewPrompt {
  summary { cursor: pointer; }
  label { display: grid; gap: 5px; margin-top: 8px; }
  small { color: var(--studio-muted); }
  .error { color: var(--el-color-danger); margin: 4px 0; }
}
</style>
