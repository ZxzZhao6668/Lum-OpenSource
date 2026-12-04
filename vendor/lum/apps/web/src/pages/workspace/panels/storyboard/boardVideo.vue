<template>
  <teleport :to="modeTarget">
    <div class="videoModes" role="group" aria-label="视频生成方式">
      <button v-for="tab in tabs" :key="tab.id" type="button" :aria-pressed="workflow === tab.id" :disabled="busy || !enabledTabs.includes(tab.id)"
        :title="model && !enabledTabs.includes(tab.id) ? '当前模型未提供此模式' : tab.label" @click="switchWorkflow(tab.id)">{{ tab.label }}</button>
    </div>
  </teleport>
  <teleport :to="historyTarget">
    <boardVideoHistory ref="historyPanel" v-show="stage === 'video'" :video="video" :directory="directory" :busy="busy" :adopting="adopting" :actionError="error"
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
      <p v-if="!stageChoices.length">请选择或上传彩色关键帧。</p>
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
      <p v-if="legacyStoryboardFrame" class="referenceCount" role="status">此前选用的是分镜图，请另选或上传彩色{{ stageName }}图。</p>
      <div class="actions">
        <button type="button" :disabled="busy" @click="frameUpload?.click()">上传{{ stageName }}图</button>
        <input ref="frameUpload" type="file" accept="image/*" hidden @change="uploadFrame" />
        <button v-if="stage === 'first' && previousShot" type="button" :disabled="busy || !previousTailAvailable"
          :title="previousTailAvailable ? '把上一镜已采用视频的最后一帧用作本镜首帧' : '请先采用上一镜的视频'" @click="bringPreviousTail">沿用上一镜尾帧</button>
        <button type="button" :disabled="busy" @click="stage = stage === 'first' && workflow === 'both' ? 'last' : 'video'">{{ stage === 'first' && workflow === 'both' ? '下一步 · 尾帧' : '进入视频步骤' }}</button>
      </div>
    </template>
    <template v-else>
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
      <teleport :to="submitTarget"><button type="button" class="generateShot" :disabled="!!problem || !model || busy || !prompt.trim()" :title="problem || (!model ? '请先配置视频模型' : undefined)" @click="review">{{ busy ? '正在处理…' : '生成分镜视频' }}</button></teleport>
    </template>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </section>
  <el-dialog :modelValue="!!draft" title="确认视频生成" width="min(760px, 92vw)" alignCenter appendToBody destroyOnClose @update:modelValue="!$event && closeReview()">
    <template v-if="reviewedDraft">
      <p class="reviewMeta">{{ reviewedDraft.modelLabel }} · {{ reviewedDraft.input.duration }} 秒 · {{ reviewedDraft.input.ratio }} {{ reviewedDraft.input.resolution }}</p>
      <p v-if="reviewedDraft.references.length" class="reviewCaption">{{ draft?.prepared.length ? '分镜图仅参考构图与运镜，成片使用彩色画面。' : '本次将提交以下参考素材。' }}</p>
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
      <details class="reviewPrompt"><summary>查看生成提示词</summary><p>{{ reviewedDraft.input.prompt }}</p></details>
    </template>
    <template #footer><el-button @click="closeReview">返回编辑</el-button><el-button type="primary" :disabled="!canConfirmReview" @click="generate">确认生成</el-button></template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useNodeAi, invalidateNodeModels, type NodeMediaModel, type NodeVideoRequest, type NodeMediaTaskStatus } from "@lum/nodes-scaffold/nodeAi";
import { useModelForm } from "@lum/node-shared/useModelForm";
import modelForm from "@lum/node-shared/modelForm";
import { getMediaMimeType, mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles, { WorkspaceImageMetadataUnavailable } from "@/lib/workspaceFiles";
import { ensureFolder } from "@/lib/storyboardBridge";
import { boardVideoMedia, boardVideoReferences, availableBoardModes, createBoardVideoState, isSeedance25Model, seedanceReferenceImageIssues,
  type BoardReferenceImageInfo, type BoardVideoVersion, type BoardVideoWorkflow } from "./boardVideoModel";
import { isBoardAssetPath, type BoardShot, type BoardAsset } from "./boardProject";
import { boardImageRecords } from "./boardTimelineModel";
import { boardCardNumber, createBoardCardPng } from "./boardCard";
import boardVideoHistory from "./boardVideoHistory.vue";
import { storeAssetBlob } from "./boardAssetImages";
import { compressVideoReference } from "./boardVideoReferenceCompression";

const props = defineProps<{
  shot: BoardShot; directory: string; prompt: string; ratio: string; persist: () => Promise<void>; assets: BoardAsset[]; addAsset: (asset: BoardAsset) => void;
  historyTarget: HTMLElement; modeTarget: HTMLElement; submitTarget: HTMLElement;
  adoptVersion: (shot: BoardShot, version: BoardVideoVersion) => Promise<void>;
  previousShot?: BoardShot;
  usePreviousTail: (workflow: "first" | "both") => Promise<void>;
}>();
type Edge = "first" | "last";
type Stage = Edge | "video";
props.shot.video ??= { ...createBoardVideoState(), workflow: props.shot.frames.last ? "both" : props.shot.frames.first ? "first" : "multi" };
const video = computed(() => props.shot.video!);
const ai = useNodeAi();
const models = shallowRef<NodeMediaModel[]>([]);
const modelKey = (item: NodeMediaModel) => JSON.stringify([item.providerId, item.modelId]);
const model = computed(() => models.value.find(item => modelKey(item) === video.value.model));
const loading = ref(false), error = ref(""), busy = ref(false), adopting = ref(false);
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
const storyboardReferenceGuidance = "仅作为构图、景别、运镜参考，不继承素描、线稿、黑白手绘质感。";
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
  busy.value = true;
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
  } finally { busy.value = false; }
}
const previousTailAvailable = computed(() => {
  const previous = props.previousShot?.video;
  return previous?.versions.some(version => version.id === previous.adoptedId && version.state === "ready" && isBoardAssetPath(version.path));
});
async function bringPreviousTail() {
  const selectedWorkflow = workflow.value;
  if (busy.value || selectedWorkflow === "multi" || !previousTailAvailable.value) return;
  busy.value = true;
  error.value = "";
  try { await props.usePreviousTail(selectedWorkflow); }
  catch (cause) { if (!lifetime.signal.aborted) error.value = message(cause); }
  finally { busy.value = false; }
}
const media = computed(() => {
  try {
    if (ordinaryCards.value.length !== ordinaryIds.value.length) {
      throw Error("选中的分镜卡已失效，请重新选择。");
    }
    const shot = props.shot;
    const frames = { first: workflow.value !== "multi" ? shot.frames.first : "", last: workflow.value === "both" ? shot.frames.last : "" };
    if (props.assets.some(asset => (asset.id === frames.first || asset.id === frames.last) && storyboardPreviewPaths.value.has(asset.path))) {
      throw Error("分镜图仅用作构图参考，请另选或上传彩色关键帧。");
    }
    const data = boardVideoMedia({ ...shot, refs: workflow.value === "multi" ? shot.refs : [], frames }, props.assets);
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
  if (media.value.error) return media.value.error;
  const shot = props.shot;
  if (!props.prompt.trim()) return "请填写镜头脚本或分镜画面。";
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
    models.value = available.filter(item => item.type === "video");
    if (!model.value) {
      const initial = models.value.find(item => item.isDefault) ?? models.value[0];
      if (initial) video.value.model = modelKey(initial);
    }
  } catch (cause) { if (!lifetime.signal.aborted) error.value = message(cause); }
  finally { loading.value = false; }
}
onMounted(() => {
  void loadModels(false);
  const pending = video.value.versions.find(v => v.state === "pending");
  if (pending) void recover(pending);
});

type PreparedImage = { path: string; blob: Blob; url: string };
type ReviewReference = { label: string; path: string; mimeType: string; url?: string; size?: number; originalSize?: number; dimensions?: BoardReferenceImageInfo };
type MediaRole = NonNullable<NodeVideoRequest["referenceOrder"]>[number];
type CardChoice = (typeof cardChoices.value)[number];
type CardRole = { type: "image"; index: number };
type SubmissionSource = { label: string } & ({ asset: BoardAsset; role: MediaRole; names?: string[] } | { card: CardChoice; role: CardRole });
type VideoDraft = { id: string; input: NodeVideoRequest; prompt: string; modelLabel: string; checkReferences: boolean; prepared: PreparedImage[]; references: ReviewReference[] };
type ReviewCompression = { draft: VideoDraft; copies: PreparedImage[]; changed: number; before: number; after: number };
const draft = shallowRef<VideoDraft>();
const compression = shallowRef<ReviewCompression>();
const reviewedDraft = computed(() => compression.value?.draft ?? draft.value);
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
const canConfirmReview = computed(() => !!reviewedDraft.value && !busy.value && !compressing.value &&
  !checkingReferences.value && !invalidReferenceCount.value);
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

async function review() {
  if (busy.value || draft.value || !model.value || problem.value || !media.value.data || !props.prompt.trim()) return;
  busy.value = true; error.value = "";
  const prepared: PreparedImage[] = [];
  try {
    const id = crypto.randomUUID();
    const modelLabel = model.value.label, displayPrompt = props.prompt;
    const checkReferences = isSeedance25Model(model.value);
    const counts = { image: 0, audio: 0, video: 0 };
    const sources: SubmissionSource[] = [];
    const references: ReviewReference[] = [];
    const mapping: string[] = [];
    const mentions = new Map<string, { index: number; ambiguous?: boolean }>();
    const referenceOrder: NonNullable<NodeVideoRequest["referenceOrder"]> = [];
    if (workflow.value === "multi") {
      const labels = { image: "参考图", audio: "音频", video: "视频" };
      for (const { asset, names } of boardVideoReferences(props.shot, props.assets)) {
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
    for (const [index, source] of sources.entries()) {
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
      input.images![role.index] = ref;
      mapping.push("第 " + (role.index + 1) + " 张参考图（{{ref " + (index + 1) + "}}）是 " + card.label + " 的分镜构图参考。");
    }
    if (mapping.length) input.prompt = [
      "最终成片必须使用彩色画面，色彩、光线与材质按视频提示词、作品风格和其他彩色参考素材表现。",
      prompt,
      "分镜图只用于参考机位、取景范围、人物站位、画面布局、空间关系与运镜路径。" + storyboardReferenceGuidance,
      "分镜图不得用作起始帧、尾帧或直接出现在视频中。卡片的排版、标记和文字不得出现在成片中。动作、剧情和台词以视频提示词为准。",
      ...mapping,
    ].join("\n");
    const current = { id, input, prompt: displayPrompt, modelLabel, checkReferences, prepared, references };
    draft.value = current;
    if (checkReferences && reviewImageCount.value) void inspectReviewReferences(current);
  } catch (cause) {
    prepared.forEach(card => URL.revokeObjectURL(card.url));
    if (!lifetime.signal.aborted) error.value = message(cause);
  } finally { busy.value = false; }
}
async function track(version: BoardVideoVersion, input?: NodeVideoRequest) {
  const persist = props.persist, directory = props.directory;
  let terminalFailure = false;
  const options = { taskId: version.id, onStatus(status: NodeMediaTaskStatus) {
    terminalFailure = status.state === "failed" || status.state === "cancelled" || status.state === "interrupted" && !status.resumable;
  } };
  try {
    const results = input ? await ai.generateVideo(input, lifetime.signal, options) : await ai.resumeMedia(directory, version.id, lifetime.signal, options);
    const result = results.find(r => r.mediaType === "video" && /^video\//.test(r.mimeType) && isBoardAssetPath(r.path));
    if (!result) throw Error("原任务未返回有效视频文件");
    Object.assign(version, { state: "ready", path: result.path, mimeType: result.mimeType, message: undefined });
  } catch (cause) {
    if (lifetime.signal.aborted) return;
    version.state = terminalFailure || !!(cause as { mediaTaskRejected?: boolean })?.mediaTaskRejected ? "failed" : "interrupted";
    version.message = message(cause);
  }
  await persist();
}
async function generate() {
  const reviewed = reviewedDraft.value;
  if (!reviewed || !canConfirmReview.value) return;
  const { id, input, modelLabel, prompt: displayPrompt, prepared } = reviewed;
  closeReview();
  busy.value = true; error.value = "";
  const state = video.value, persist = props.persist;
  try {
    const signal = lifetime.signal;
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
    signal.throwIfAborted();
    const { directory, outputDirectory, ...request } = input;
    state.versions.unshift({ id, state: "pending", modelLabel, createdAt: new Date().toISOString(),
      prompt: displayPrompt, ratio: input.ratio ?? props.ratio, duration: input.duration, resolution: input.resolution, request });
    const version = state.versions[0]!;
    try {
      await persist();
      signal.throwIfAborted();
    } catch (cause) {
      const index = state.versions.indexOf(version);
      if (index >= 0) state.versions.splice(index, 1);
      // 此时还未发出生成请求，撤回已经保存的待恢复记录。
      if (signal.aborted) await persist();
      throw cause;
    }
    await track(version, input);
  } catch (cause) { if (!lifetime.signal.aborted) error.value = message(cause); }
  finally { busy.value = false; }
}
async function recover(version: BoardVideoVersion) {
  if (busy.value) return;
  busy.value = true; error.value = "";
  try { await track(version); }
  catch (cause) { error.value = message(cause); }
  finally { busy.value = false; }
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
  display: inline-flex; flex-wrap: wrap; gap: 3px; padding: 3px; border: 1px solid var(--lum-glass-line); border-radius: 9px; background: var(--lum-glass-panel);
  button { padding: 6px 12px; border: 0; color: var(--lum-text); border-radius: 6px; background: transparent; font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
  button[aria-pressed="true"] { background: var(--board-mark,var(--lum-accent)); color: #1c2515; box-shadow: 0 1px 4px rgb(0 0 0 / 10%); }
  button:disabled { opacity: .45; cursor: default; }
}
.boardVideo {
  display: grid; min-width: 0; gap: 10px; font-size: 12px;
  header, .actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  header { justify-content: space-between; }
  h3 { margin: 0; font-size: 14px; }
  label { display: grid; gap: 4px; min-width: 0; color: var(--lum-text); }
  select, button { min-width: 0; border: 1px solid var(--lum-line); border-radius: 6px; padding: 6px 8px; background: var(--lum-glass-input); color: var(--lum-text); font: inherit; }
  select { width: 100%; }
  button { cursor: pointer; }
  button:disabled { opacity: .5; cursor: default; }
  .parameters { display: flex; align-items: end; flex-wrap: wrap; gap: 8px; }
  .modelField { flex: 2 1 180px; }
  .parameters label:not(.modelField):not(.audioOption) { flex: 1 1 80px; }
  .audioOption { display: flex; align-items: center; padding: 6px 0; }
  .refresh { border: 0; padding: 2px 0; background: transparent; color: var(--lum-muted); }
  .stages { justify-self: start; }
  .stages button { border: 0; background: transparent; }
  .stages button[aria-pressed="true"] { background: var(--lum-glass-input); color: var(--lum-link); }
  .stages span { margin-right: 5px; font-variant-numeric: tabular-nums; color: var(--lum-muted); }
  .frameSlots { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(125px, 100%), 1fr)); gap: 8px; }
  .frameSlot {
    display: grid; gap: 4px; padding: 6px; text-align: left;
    &[aria-pressed="true"] { border-color: var(--lum-link); }
    strong { font-size: 12px; }
  }
  .slotPreview, .slotPlaceholder { width: 100%; height: auto; aspect-ratio: 16 / 9; border-radius: 4px; background: var(--lum-glass-panel); }
  .slotPreview :deep(img) { object-fit: contain; }
  .slotPlaceholder { display: grid; place-items: center; color: var(--lum-muted); }
  .slotLabel { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--lum-muted); }
  .cardReferences { padding: 8px 10px; border-radius: 7px; border: 1px solid var(--lum-glass-line); }
  .cardReferences summary, .reviewPrompt summary { cursor: pointer; }
  .cardReferences summary span { color: var(--lum-muted); margin-left: 4px; }
  .cardReferences .actions { margin: 8px 0; }
  .cardOptions { display: flex; flex-wrap: wrap; gap: 4px 12px; }
  .cardOptions label { display: flex; align-items: center; gap: 4px; }
  input[type="checkbox"] { accent-color: var(--lum-link); }
  .referenceCount, .error { margin: 0; color: var(--lum-muted); font-size: 12px; }
  .error { color: var(--el-color-danger); overflow-wrap: anywhere; }
}
.generateShot { min-width:165px; padding:8px 24px; border:0; border-radius:22px; background:var(--board-mark,var(--lum-accent)); color:#18220f; font-family:inherit;font-size:13px;font-weight:600;line-height:1.4; cursor:pointer; }
.generateShot:disabled { opacity:.56; cursor:default; }
.frameHistory {
  padding: 13px 12px;
  h3 { margin: 0; font-size: 14px; }
  p { color: var(--lum-muted); font-size: 12px; }
  .frameGrid { display: grid; grid-template-columns: repeat(auto-fill,minmax(min(96px,100%),1fr)); gap: 6px; }
  button { display: grid; gap: 4px; min-width: 0; padding: 3px; border: 1px solid var(--lum-line); border-radius: 7px; background: var(--lum-glass-panel); color: inherit; text-align: left; cursor: pointer; }
  button[aria-pressed="true"] { border-color: var(--lum-link); }
  strong { font-size: 11px; overflow-wrap: anywhere; }
  .frameThumb { aspect-ratio: 16/10; width: 100%; height: auto; }
}
.reviewMeta { font-weight: 650; }
.reviewMeta, .reviewCaption { margin: 0 0 9px; }
.reviewCompression { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 9px; font-size: 12px; color: var(--lum-muted); }
.reviewItems {
  display: grid; grid-template-columns: repeat(auto-fit,minmax(min(164px,100%),1fr)); align-items: start; gap: 10px; max-height: 52vh; overflow: auto; padding: 0; margin: 12px 0; list-style: none;
  li { display: grid; justify-items: start; min-width: 0; gap: 6px; }
  img, .assetPreview { width: 100%; height: auto; max-height: 280px; object-fit: contain; background: var(--lum-glass-panel); }
  .assetPreview { aspect-ratio: 16/10; }
  strong { font-size: 12px; overflow-wrap: anywhere; }
  small { color: var(--lum-muted); font-size: 11px; }
  small.error { color: var(--el-color-danger); }
  .invalidReference strong { color: var(--el-color-danger); }
}
.reviewPrompt {
  summary { cursor: pointer; }
  p { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 20vh; overflow: auto; }
}
</style>
