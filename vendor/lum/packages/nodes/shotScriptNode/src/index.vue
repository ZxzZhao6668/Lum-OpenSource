<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :bottomWidth="560"
    :style="{ width: '300px' }">
    <template #top>
      <el-card class="shotToolbar" shadow="never" :bodyStyle="{ padding: '6px' }">
        <el-button v-if="requestBoardImport" text :disabled="!canApplyToBoard" :loading="applyingToBoard" @click.stop="applyToBoard">应用到故事板</el-button>
        <el-button text :icon="IconRefresh" :disabled="!canGenerate || generating || importing" @click="resetToChoose">{{ shots.mode === "original" ? "重新导入原稿" : "重新生成" }}</el-button>
        <el-button text :icon="IconLayoutGrid" :disabled="!stepsDone || !!batching" :loading="batching === 'image'" @click="batchImages">批量生成分镜</el-button>
        <el-button text :disabled="!canGenerate || !shots.shots.length || !!batching" @click="gridOpen = true">宫格分镜</el-button>
        <el-button text :icon="IconPlayerPlay" :disabled="!stepsDone || !!batching" :loading="batching === 'video'" @click="batchVideos">批量生成视频</el-button>
        <el-dropdown trigger="click" :disabled="!hasBatch" @command="runGroup">
          <el-button text :icon="IconPlayerTrackNext" :disabled="!hasBatch">整组执行<icon-chevron-down :size="14" /></el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="assets" :disabled="!shots.batch.assetGroupId">生成资产组</el-dropdown-item>
              <el-dropdown-item command="images" :disabled="!Object.keys(shots.batch.imageNodes).length">生成分镜图组</el-dropdown-item>
              <el-dropdown-item command="videos" :disabled="!Object.keys(shots.batch.videoNodes).length">生成视频组</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-divider direction="vertical" />
        <el-button :tag="downloadUrl ? 'a' : 'button'" :href="downloadUrl || undefined" :download="`${nodeProps.label || '分镜脚本'}.md`" text :icon="IconDownload" title="下载镜头表" aria-label="下载" :disabled="!downloadUrl" @click.stop />
      </el-card>
    </template>
    <div class="shotCard">
      <el-alert v-if="file.state.error" :title="file.state.error" type="error" :closable="false" showIcon />
      <analysisProgress v-if="analysis.stage" v-bind="analysis" @cancel="cancelAnalysis" />
      <template v-else-if="generating">
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <div class="skeletonRows"><s v-for="n in 9" :key="n" /></div>
        <div class="progress">生成中 {{ progress }}%… <el-button text size="small" @click="cancelGeneration">取消</el-button></div>
      </template>
      <template v-else-if="!shots.shots.length">
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <p class="tryLabel">尝试：</p>
        <button type="button" class="modeOption nodrag" :disabled="!canSubmit || (!sourceScript && !hasDocuments)" @pointerdown.stop @click.stop="startMode('script')"><icon-file-text :size="16" />{{ hasDocuments && !sourceScript ? "文档生成分镜脚本" : "剧本生成分镜脚本" }}</button>
        <button type="button" class="modeOption nodrag" :disabled="!sourceScript" @pointerdown.stop @click.stop="startMode('character')"><icon-user :size="16" />角色生成分镜脚本</button>
        <button type="button" class="modeOption nodrag" @pointerdown.stop @click.stop="startMode('manual')"><icon-pencil :size="16" />自己编写分镜脚本</button>
        <p v-if="!sourceScript && !hasDocuments" class="hint">连接文本或剧本节点，也可以在下方添加文档。</p>
      </template>
      <template v-else>
        <div class="cardIcon"><icon-list-details :size="36" stroke="1.25" /></div>
        <ol class="steps">
          <li v-for="step in stepItems" :key="step.index" :class="{ done: step.done }"><span>{{ step.done ? "✓" : step.index }}</span>{{ step.label }}</li>
        </ol>
        <p class="cardMeta">{{ shots.episodeTitle || "自编脚本" }} · {{ shots.shots.length }} 镜 · {{ totalDuration(shots.shots) }} 秒</p>
        <el-button class="openButton nodrag" @dblclick.stop @click.stop="openWorkbench()">打开脚本节点 →</el-button>
      </template>
    </div>
    <template #bottom>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '10px 12px' }">
        <div class="documentRow nodrag nopan" @pointerdown.stop>
          <input ref="documentInput" type="file" accept=".txt,.md,.doc,.docx" hidden @change="attachDocument" />
          <el-button size="small" text :disabled="generating || attaching || importing" :loading="attaching" @click="documentInput?.click()">{{ data.sourceDocument ? "更换文档" : "添加文档" }}</el-button>
          <el-button size="small" :disabled="!file.ready.value || !hasDocuments || attaching || generating || importing" :loading="importing && !analysis.stage" title="从 TXT、Markdown、Word 或连接的文本中逐镜导入" @click="importOriginal()">按原稿导入</el-button>
          <el-button size="small" :disabled="!file.ready.value || !hasDocuments || attaching || generating || importing" :loading="!!analysis.stage" @click="importOriginal(true)">AI 分析并导入</el-button>
          <span v-for="item in linkedTexts" :key="item.source" class="documentName" :title="item.name">{{ item.name }}{{ item.text.trim() ? "" : "（暂无正文）" }}</span>
          <span v-if="data.sourceDocument" class="documentName" :title="data.sourceDocument.name">{{ data.sourceDocument.name }}</span>
          <el-button v-if="data.sourceDocument" text size="small" :icon="IconX" aria-label="移除文档" :disabled="generating || attaching || importing" @click="delete data.sourceDocument" />
        </div>
        <el-input v-model="request" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" resize="none" placeholder="描述剧情片段、故事，为你生成分镜脚本（可留空，直接按所选集生成）" aria-label="分镜要求" />
        <div class="promptFooter">
          <el-select :modelValue="textModel.selected.value ? data.model : ''" size="small" class="modelSelect" filterable placeholder="文本模型" :loading="textModel.loading.value" @update:modelValue="textModel.choose($event)">
            <el-option-group v-for="provider in textModel.groups.value" :key="provider.id" :label="provider.label">
              <el-option v-for="item in provider.models" :key="item.modelId" :label="item.label" :value="JSON.stringify([item.providerId, item.modelId])" />
            </el-option-group>
          </el-select>
          <el-select v-if="textModel.reasoningLevels.value.length" :modelValue="textModel.thinkingLevel.value || 'auto'" size="small" class="thinkingSelect" aria-label="推理挡位" @update:modelValue="textModel.chooseThinking($event === 'auto' ? '' : $event)">
            <el-option value="auto" label="推理：默认" />
            <el-option v-for="level in textModel.reasoningLevels.value" :key="level" :label="`推理：${thinkingLevelLabels[level] ?? level}`" :value="level" />
          </el-select>
          <el-select v-if="sourceScript?.episodes.length" v-model="episodeIndex" size="small" class="episodeSelect" aria-label="选择集">
            <el-option v-for="(episode, index) in sourceScript.episodes" :key="episode.id" :label="episode.title" :value="index" />
          </el-select>
          <el-select v-if="pendingMode === 'character'" v-model="characters" size="small" multiple collapseTags placeholder="选择角色" class="episodeSelect">
            <el-option v-for="item in sourceCharacters" :key="item" :label="item" :value="item" />
          </el-select>
          <span class="spacer" />
          <el-button class="sendButton" :icon="IconArrowUp" :loading="generating" :disabled="!canSubmit" title="生成分镜脚本" aria-label="生成分镜脚本" @click="generateShots(sourceScript && pendingMode === 'character' ? 'character' : 'script')" />
        </div>
      </el-card>
    </template>
  </nodeSkeleton>

  <el-dialog v-model="workbench" fullscreen appendToBody class="shotWorkbench" :showClose="false" @closed="file.touch(true).catch(() => {})">
    <template #header>
      <div class="workbenchHeader">
        <strong class="title">{{ nodeProps.label }}</strong>
        <ol class="stepTabs">
          <li v-for="step in stepItems" :key="step.index" :class="{ active: shots.step === step.index, done: step.done }" @click="setStep(step.index)">
            <span class="dot">{{ step.done && shots.step !== step.index ? "✓" : step.index }}</span>
            <span><b>{{ step.label }}</b><small>{{ step.detail }}</small></span>
          </li>
        </ol>
        <el-button v-if="shots.originalScript && !analysis.stage" text :disabled="importing || generating || synthesizing || !!batching" @click="importOriginal(true, true)">AI 分析原稿参数</el-button>
        <el-button v-if="shots.originalScript" text @click="originalOpen = true">对照原稿</el-button>
        <span class="batchHint">{{ doneCount }}/3 · {{ stepsDone ? (step2Done ? '可批量生成' : '部分资产无图，提交前核对') : '请核对镜头和提示词' }}</span>
        <el-button text :icon="IconX" aria-label="关闭" @click="workbench = false" />
      </div>
    </template>
    <analysisProgress v-if="analysis.stage" v-bind="analysis" compact @cancel="cancelAnalysis" />
    <div class="workbenchBody">
      <shotTable v-if="shots.step === 1" :document="shots" @change="changed" @direct="directorId = $event" @viewPrompt="viewPrompt" />
      <assetBoard v-else-if="shots.step === 2" :document="shots" :busy="assetBusy" :canvasImages="canvasImages" :assetPrompt="assetPrompt"
        :imageSettings="imageSettings" :imageModels="media.imageModels.value" :defaultImageModel="media.defaultImageModel.value"
        @change="changed" @generateAll="openGenerateAll" @generate="generateAsset" @upload="uploadAsset" @jump="jumpToAsset" @library="assetToLibrary" @remove="removeAsset" />
      <promptBoard v-else :document="shots" :busy="promptBusy" :running="synthesizing" :stale="shotIsStale" :focusShot="focusShot" :textModel="textModel" @confirm="confirmPrompt" @change="changed" @synthesize="synthesize" />
    </div>
    <footer class="workbenchFooter">
      <el-select :modelValue="projectRatio" aria-label="分镜画幅" style="width:96px" :disabled="directorBusy" @update:modelValue="shots.ratio = $event; changed()">
        <el-option v-for="ratio in shotRatios" :key="ratio" :value="ratio" :label="ratio" />
      </el-select>
      <el-button v-if="shots.step === 1" :disabled="!shots.shots.length || directorBusy" @click="directorId = shots.shots[0]!.id">逐镜导演</el-button>
      <el-dropdown v-if="shots.step === 1" trigger="click" :disabled="directorBusy || !shots.shots.length" @command="studioAction">
        <el-button :loading="previsBusy || !!designProgress">{{ designProgress || '导演工具' }} ▾</el-button>
        <template #dropdown><el-dropdown-menu>
          <el-dropdown-item command="design">AI 设计未编排镜头</el-dropdown-item>
          <el-dropdown-item command="previs">整组白模预演</el-dropdown-item>
          <el-dropdown-item command="read" :disabled="!previs.linked.value">从白模取回机位与走位</el-dropdown-item>
        </el-dropdown-menu></template>
      </el-dropdown>
      <el-button v-if="designProgress" @click="designController?.abort()">停止</el-button>
      <el-checkbox v-if="shots.step !== 2" v-model="withPictures" :disabled="directorBusy" title="仅在点击 AI 设计或智能合成时，向所选语言模型发送本镜最多 3 张已绑定的资产图">AI 读资产图</el-checkbox>
      <el-button v-if="requestBoardImport" :disabled="!canApplyToBoard" :loading="applyingToBoard" @click="applyToBoard">应用到故事板</el-button>
      <el-button v-if="shots.step === 1" :disabled="!file.ready.value || !shots.shots.length || generating" @click="openBlocking">人物站位与走位</el-button>
      <el-button v-if="shots.step === 1 && shots.blocking" :disabled="!!batching || savingBlocking" @click="createEndBoards">创建尾帧分镜</el-button>
      <el-button :disabled="!canGenerate || !shots.shots.length || !!batching" @click="gridOpen = true">宫格分镜</el-button>
      <el-button v-if="shots.step > 1" @click="setStep((shots.step - 1) as 1 | 2)">← 上一步</el-button>
      <span class="spacer" />
      <el-button v-if="shots.step < 3" type="primary" @click="setStep((shots.step + 1) as 2 | 3)">下一步：{{ shots.step === 1 ? "准备资产" : "合成提示词" }} →</el-button>
      <template v-else>
        <el-button :disabled="!stepsDone || !!batching" @click="workbench = false; batchImages()">批量生成分镜</el-button>
        <el-button type="primary" :disabled="!stepsDone || !!batching" @click="workbench = false; batchVideos()">批量生成视频</el-button>
      </template>
    </footer>
  </el-dialog>

  <shotDirector v-if="activeDirection && workbench" :key="directorId" :shot="activeDirection" :index="directionIndex"
    :count="shots.shots.length" :model="textModel.selected.value?.label || ''" :disabled="directorBusy" :withPictures="withPictures"
    :canReview="!!shots.batch.videoNodes[directorId]" :generate="designOne"
    @save="saveDirection" @close="directorId = ''" @move="directorId = shots.shots[directionIndex + $event]?.id || ''"
    @previs="createPrevis([directorId])" @review="reviewShot = activeDirection" />
  <shotReview v-if="reviewShot" :shot="reviewShot" :document="shots" :ownerId="id" @close="reviewShot = undefined" />
  <el-dialog v-model="originalOpen" title="导入时的原稿" appendToBody width="min(860px, 94vw)">
    <pre class="originalScriptText">{{ shots.originalScript }}</pre>
  </el-dialog>
  <blockingEditor v-if="blockingDraft" :document="shots" :initial="blockingDraft" :saving="savingBlocking" :suggest="suggestBlocking"
    :frameChoices="blockingFrames" @close="!savingBlocking && (blockingDraft = undefined)" @apply="saveBlocking" />

  <storyboardGridDialog v-if="gridOpen" v-model:visible="gridOpen" :shots="shots.shots" :grid="gridSettings"
    :busy="!!batching" :allowGenerate="file.ready.value && !savingBlocking" :available="gridAvailable" :readFrame="readGridImage" :suggest="suggestGrid"
    @save="saveGrid" @generate="batchGridImages" />

  <el-dialog v-model="generateAll.visible" title="一键生成所有资产" width="min(960px, calc(100vw - 32px))" appendToBody>
    <div class="generateList">
      <label v-for="item in generateAll.items" :key="item.asset.id" class="generateItem">
        <el-checkbox v-model="item.checked" />
        <div>
          <strong>{{ item.asset.name }} <el-tag size="small">{{ assetKindLabels[item.asset.kind] }}</el-tag></strong>
          <el-input v-model="item.prompt" type="textarea" :autosize="{ minRows: 2, maxRows: 5 }" size="small" />
        </div>
      </label>
    </div>
    <template #footer>
      <span class="generateFooter">
        <el-checkbox :modelValue="generateAll.items.every(item => item.checked)" @change="(value: unknown) => generateAll.items.forEach(item => item.checked = !!value)">已选 {{ generateAll.items.filter(item => item.checked).length }}/{{ generateAll.items.length }}</el-checkbox>
        <span class="spacer" />
        <imageSettingsBar :settings="imageSettings" :models="media.imageModels.value" :fallback="media.defaultImageModel.value" />
        <el-button @click="generateAll.visible = false">取消</el-button>
        <el-button type="primary" :loading="generateAll.busy" :disabled="!generateAll.items.some(item => item.checked)" @click="confirmGenerateAll">生成 ({{ generateAll.items.filter(item => item.checked).length }})</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const film = useFilmMemory();
import { computed, h, inject, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElAlert, ElButton, ElCard, ElCheckbox, ElDialog, ElDivider, ElDropdown, ElDropdownItem, ElDropdownMenu, ElInput, ElMessage, ElMessageBox, ElOption, ElOptionGroup, ElSelect, ElTag } from "element-plus";
import { IconArrowUp, IconChevronDown, IconDownload, IconFileText, IconLayoutGrid, IconListDetails, IconPencil, IconPlayerPlay, IconPlayerTrackNext, IconRefresh, IconUser, IconX } from "@tabler/icons-vue";
import { nodeSkeleton, nodeTools, useNode, useNodeInputs, z, type NodeHandle } from "@lum/nodes-scaffold/runtime";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import type { NodeAiRequest } from "@lum/nodes-scaffold/nodeAi";
import { useNodeJsonFile } from "@lum/node-shared/useNodeJsonFile";
import { thinkingLevelLabels, useTextModel } from "@lum/node-shared/useTextModel";
import { maxImageReferences, useMediaModels } from "@lum/node-shared/useMediaModels";
import { addGroupedNodes, useNodeCaller } from "@lum/node-shared/canvasBatch";
import { episodeSeconds, normalizeScriptDocument, parseEntities, scriptEntities, type ScriptDocument } from "@lum/node-shared/scriptDocument";
import { batchPrompt, batchRatio, batchSeconds, frameAssets, shotAssets, pictureLimit, type BatchReference } from "./shotBatch";
import shotTable from "./shotTable.vue";
import shotDirector from "./shotDirector.vue";
import shotReview from "./shotReview.vue";
import { usePrevisLink } from "./previsLink";
import type { DirectionKey } from "./shotDirection";
import { directionError, directionKeys, directionPrompt, nearbyShots, normalizeDirection, promptSource, shotRatios, shotStamp, startDirection, type ShotDirection } from "./shotDirection";
import { createShot, parseJsonReply } from "./shotData";
import analysisProgress from "./analysisProgress.vue";
import { analysisRequest, applyOriginalAnalysis, originalAnalysisSystem, originalClip, technicalColumns } from "./originalAnalysis";
import { importOriginalScript } from "./importOriginalScript";
import { wordScriptText } from "./wordScriptText";
import blockingEditor from "./blockingEditor.vue";
import storyboardGridDialog from "./storyboardGridDialog.vue";
import { frameTime, gridBatchLimit, gridFrameBlocking, gridFrames, gridVideoTimeline, gridViewLabel, normalizeGrid, type GridFrame, type GridInterval, type GridSettings } from "./storyboardGrid";
import { gridSuggestionPrompt, gridSuggestionSystem, parseGridSuggestion } from "./storyboardGridSuggestion";
import { draftBlocking, normalizeBlocking, shotConstraint } from "./shotBlocking";
import { applyBlockingSuggestion, blockingContext, blockingSystem } from "./blockingSuggestion";
import type { BlockingPlan } from "./blockingTypes";
import assetBoard from "./assetBoard.vue";
import promptBoard from "./promptBoard.vue";
import imageSettingsBar from "./imageSettingsBar.vue";
import { createImageSettings, imageNodeSettings, type ImageSettings } from "./imageSettings";
import { assetKindLabels, concatImagePrompt, concatVideoPrompt, createShotDocument, mentionedAssets, normalizeShotDocument, originalShotMaxDuration, shotsMarkdown, totalDuration, type AssetKind, type Shot, type ShotAsset, type ShotDocument } from "./shotData";
import { applyPromptReply, applyShotReply, buildPromptRequest, buildShotPrompt, entityAssets, mergeAssets, manualShots, promptSystemPrompt, shotSystemPrompt } from "./generation";

defineOptions({
  inheritAttrs: false,
  icon: IconListDetails,
  handles: [
    { id: "in", type: "target", dataType: "STRING", label: "剧本或文本输入" },
    { id: "text", type: "source", dataType: "STRING", label: "镜头表输出" },
  ] satisfies NodeHandle[],
});

const { id, node, nodeProps, outputs, files, ai } = useNode({ label: "脚本", outputs: { text: { dataType: "STRING", value: "" } } });
const data = computed(() => node.data as typeof node.data & { model?: string; followDefaultModel?: boolean; thinkingLevel?: string; imageSettings?: ImageSettings; sourceDocument?: { name: string; url: string; mimeType: string } });
data.value.imageSettings ??= createImageSettings();
const imageSettings = computed(() => data.value.imageSettings!);
const file = useNodeJsonFile<ShotDocument>("shots.json", { create: createShotDocument, normalize: normalizeShotDocument });
const shots = computed(() => file.value.value);
const projectRatio = computed(() => shots.value.ratio ?? "16:9");
const directorId = ref("");
function shotIsStale(shot: Shot) {
  return !!shot.promptSource && shot.promptSource !== promptSource(shot, shots.value);
}
function confirmPrompt(shot: Shot) {
  if (shot.direction && directionError(shot.direction, shot.duration)) {
    ElMessage.warning("时长已变化，请先在逐镜导演中调整时段并重新采用。");
    return;
  }
  shot.promptSource = promptSource(shot, shots.value);
  changed();
}
function shotBatchStamp(shot: Shot) {
  const doc = shots.value;
  const grid = doc.grid?.shots[shot.id];
  const assets = shotAssets(shot, doc.assets, grid ? gridFrames(shot, doc.grid!) : []);
  return shotStamp([promptSource(shot, doc), shot.imagePrompt, shot.videoPrompt, grid ? [doc.grid?.interval, grid] : null,
    assets.map(asset => [asset.id, asset.name, asset.kind, asset.image?.path ?? ""])]);
}
function checkShotBatch(shot: Shot, nodeId: string) {
  const source = flow.findNode(nodeId)?.data;
  return source?.shotSource?.ownerId === id && source.shotSource.shotId === shot.id && !shotIsStale(shot)
    && source.shotBatchStamp === shotBatchStamp(shot);
}
// 已有原稿和旧项目初次载入以当前脚本为基线，后续改稿保留原提示词等待复核。
watch(() => file.ready.value && shots.value.shots.map(shot => shot.id).join("|"), () => {
  if (!file.ready.value) return;
  for (const shot of shots.value.shots) if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) {
    shot.promptSource = promptSource(shot, shots.value);
  }
});
const busy = ref(false);
const textModel = useTextModel(data, busy);
const media = useMediaModels();
const flow = useVueFlow();
const inputs = useNodeInputs(flow);
const callNode = useNodeCaller();
const request = ref("");
const episodeIndex = ref(0);
const characters = ref<string[]>([]);
const pendingMode = ref<"script" | "character">("script");
const generating = ref(false);
const progress = ref(0);
const workbench = ref(false);
const gridOpen = ref(false);
const focusShot = ref<string>();
const assetBusy = reactive(new Set<string>());
const promptBusy = reactive(new Set<string>());
const synthesizing = ref(false);
const batching = ref<"" | "image" | "video" | "grid">("");
let controller: AbortController | undefined;

if (!Object.hasOwn(outputs.value, "toJSON")) Object.defineProperty(outputs.value, "toJSON", { value: () => ({}) });
watch(() => file.ready.value && shots.value.shots.length ? shotsMarkdown(shots.value) : "", value => { outputs.value.text = { dataType: "STRING", value }; }, { immediate: true });

// —— 来源剧本节点 ——
const sourceNodeId = computed(() => inputs.getTargetSources(id, "in").find(item => item.node.type === "remote-scriptNode")?.node.id);
const linkedTexts = computed(() => inputs.getTargetSources(id, "in").filter(item => item.node.type === "remote-textNode").map(({ node: source, handle }) => {
  const output = inputs.getSourceValue(source.id, handle.id);
  return { source: source.id, name: String(source.data?.label || "画布文本"), text: output?.dataType === "STRING" ? output.value : "" };
}));
const documentInput = ref<HTMLInputElement>();
const attaching = ref(false);
const importing = ref(false);
const originalOpen = ref(false);
const hasDocuments = computed(() => !!data.value.sourceDocument || linkedTexts.value.length > 0);
const canSubmit = computed(() => file.ready.value && !generating.value && !attaching.value && !importing.value && linkedTexts.value.every(item => item.text.trim()) && !!(sourceScript.value || hasDocuments.value || request.value.trim()));
async function attachDocument(event: Event) {
  const input = event.target as HTMLInputElement;
  const attachment = input.files?.[0];
  input.value = "";
  if (!attachment || generating.value || attaching.value || importing.value) return;
  attaching.value = true;
  try {
    if (!/\.(txt|md|docx?)$/i.test(attachment.name)) throw Error("请选择 TXT、Markdown 或 Word 文档");
    if (!attachment.size || attachment.size > 100 * 1024 ** 2) throw Error("请选择非空且不超过 100 MB 的文档");
    if (/\.(txt|md)$/i.test(attachment.name) && !(await attachment.text()).trim()) throw Error("文档中没有可用的正文");
    const url = await files.uploadFile(attachment);
    if (flow.findNode(id) !== node) return;
    data.value.sourceDocument = { name: attachment.name, url, mimeType: attachment.type || "application/octet-stream" };
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "文档导入失败"); }
  finally { attaching.value = false; }
}
const sourceScript = ref<ScriptDocument>();
const analysis = reactive({ stage: "", batch: "", total: 0, saved: 0, elapsed: 0, canCancel: false });
let analysisTimer: ReturnType<typeof setInterval> | undefined;
function cancelAnalysis() {
  if (!analysis.canCancel) return;
  analysis.canCancel = false;
  analysis.stage = "正在取消";
  analysisController?.abort();
}
let analysisController: AbortController | undefined;
onScopeDispose(() => { clearInterval(analysisTimer); analysisController?.abort(); });

async function importOriginal(withAnalysis = false, useSaved = false) {
  if (importing.value || attaching.value || generating.value || synthesizing.value || batching.value || !file.ready.value) return;
  const previous = shots.value;
  const revision = JSON.stringify(previous);
  const task = withAnalysis ? new AbortController() : undefined;
  analysisController = task;
  importing.value = true;
  if (task) {
    Object.assign(analysis, { stage: "正在读取原稿", batch: "", total: 0, saved: 0, elapsed: 0, canCancel: true });
    const started = performance.now();
    analysisTimer = setInterval(() => { analysis.elapsed = Math.floor((performance.now() - started) / 1000); }, 1000);
  }
  try {
    const attached = data.value.sourceDocument;
    const texts = linkedTexts.value;
    const workspace = files.getWorkspaceFiles();
    let source = previous.originalScript;
    if (!useSaved) {
      if (texts.length + Number(!!attached) > 1) throw Error("按原稿导入一次使用一份文稿，请只保留一个附件或一个文本连线。");
      if (attached && /\.docx?$/i.test(attached.name)) {
        if (!workspace.readWordText) throw Error("请更新画布服务后重新打开脚本节点，以读取 Word 正文。");
        source = wordScriptText(await workspace.readWordText(attached.url, task?.signal));
      } else if (attached && /\.(txt|md)$/i.test(attached.name)) source = (await workspace.readTextSnapshot(attached.url)).text;
      else if (attached) throw Error("请选择 TXT、Markdown 或 Word 文档。");
      else source = texts[0]?.text ?? source;
    }
    task?.signal.throwIfAborted();
    if (!source?.trim()) throw Error("请添加有正文的分镜原稿，或连接有正文的文本节点。");
    const defaultDurations: number[] = [];
    const original = importOriginalScript(source, attached?.name ?? texts[0]?.name ?? previous.episodeTitle, {
      onDefaultDuration: shotNumber => defaultDurations.push(shotNumber),
    });
    const clips = original.shots.map((shot, i) => originalClip(shot, original.style, i + 1));
    if (task) analysis.total = clips.length;
    const baseColumns = clips.map(technicalColumns);
    if (useSaved && (previous.shots.length !== clips.length || clips.some((clip, i) => {
      const row = previous.shots[i]!;
      return !row.description.startsWith(clip.header) && !row.videoPrompt.split("\n").includes(clip.header);
    }))) throw Error("镜头表与原稿镜号已不对应。请保留当前节点，在新脚本节点分析原稿。");
    if (!useSaved && previous.shots.length) {
      const accepted = await ElMessageBox.confirm(`将用原稿中的${clips.length}镜替换现有镜头表、提示词及走位。现有资产和画布上的节点会保留。`, "按原稿导入", { type: "warning", confirmButtonText: "替换镜头表", cancelButtonText: "取消" }).then(() => true, () => false);
      if (!accepted) return;
    }
    let unverified = 0;
    if (withAnalysis) {
      analysis.stage = "正在准备文本模型";
      if (!textModel.models.value.length) await textModel.load();
      const model = textModel.selected.value;
      if (!model) throw Error("请先在脚本节点下方选择文本模型，再分析原稿。");
      const signal = task!.signal;
      signal.throwIfAborted();
      const directory = `assets/${id}`;
      const entries = new Set((await workspace.list(directory)).entries.map(entry => entry.name));
      const thinking = textModel.thinkingLevel.value || undefined;
      for (let i = 0; i < clips.length; i += 2) {
        signal.throwIfAborted();
        const batch = clips.slice(i, i + 2);
        analysis.batch = batch.length === 1 ? `第 ${i + 1} 镜` : `第 ${i + 1}–${i + batch.length} 镜`;
        analysis.stage = "正在检查已保存进度";
        const prompt = analysisRequest(batch);
        const name = `originalAnalysis${i + 1}.json`;
        const path = `${directory}/${name}`;
        const identity = JSON.stringify([previous.originalAnalysisRun, model.providerId, model.modelId, thinking, originalAnalysisSystem, prompt]);
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity));
        const key = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
        const saved = entries.has(name) ? await workspace.readJson<{ key?: string; text?: string } | null>(path) : null;
        if (saved?.key === key && typeof saved.text === "string") {
          analysis.stage = "正在恢复已保存的分析";
          unverified += applyOriginalAnalysis(batch, saved.text);
        } else {
          // 镜内参数是结构化摘录，异常长的响应不应无限占用渲染进程。
          analysis.stage = "正在等待模型回复";
          const reply = await ai.generate({ providerId: model.providerId, modelId: model.modelId, thinkingLevel: thinking,
            onEvent(event) {
              if (signal.aborted) return;
              if (event.type === "reasoning" && event.delta) analysis.stage = "模型正在推理";
              if (event.type === "text" && event.delta) analysis.stage = "正在接收分析结果";
            },
            systemPrompt: originalAnalysisSystem, prompt, signal: AbortSignal.any([signal, AbortSignal.timeout(600000)]),
            requireComplete: true, maxResponseBytes: 2 * 1024 * 1024 });
          signal.throwIfAborted();
          analysis.stage = "正在校验并保存本批结果";
          unverified += applyOriginalAnalysis(batch, reply.text);
          await workspace.writeJson(path, { key, text: reply.text });
        }
        analysis.saved += batch.length;
      }
    }
    task?.signal.throwIfAborted();
    if (task) { analysis.stage = "正在保存镜头表"; analysis.batch = ""; }
    await file.flush();
    task?.signal.throwIfAborted();
    if (flow.findNode(id) !== node || previous !== shots.value || revision !== JSON.stringify(shots.value)) throw Error("分析期间镜头表已变化，请重试。");
    const base = useSaved ? previous : original;
    const next: ShotDocument = { ...base, shots: base.shots.map(row => ({ ...row })), assets: previous.assets.map(asset => ({ ...asset })), batch: { ...base.batch } };
    mergeAssets(next, original.assets);
    if (next.assets.length > 200) throw Error("合并原稿后资产超过 200 个，请分卷导入。");
    if (withAnalysis) next.originalAnalysisRun = crypto.randomUUID();
    if (!useSaved) {
      next.sourceNodeId = texts[0]?.source ?? null;
      next.batch.assetGroupId = previous.batch.assetGroupId;
    }
    for (const [i, clip] of clips.entries()) {
      const row = next.shots[i]!, parsed = original.shots[i]!;
      const columns = technicalColumns(clip);
      for (const key of Object.keys(columns) as (keyof typeof columns)[]) {
        if (!useSaved || !row[key] || row[key] === parsed[key] || row[key] === baseColumns[i]![key]) row[key] = columns[key];
      }
      if (withAnalysis) {
        row.originalAssets = [...new Set([...(row.originalAssets ?? []), ...(parsed.originalAssets ?? clip.assets.map(a => a.name))])];
        if (!parsed.originalAssets) mergeAssets(next, clip.assets);
        if (row.originalAssets.length > 150 || next.assets.length > 200) throw Error("原稿提取的资产超过镜头表容量，请分卷导入。");
      }
    }
    if (task) analysis.canCancel = false;
    file.value.value = next;
    try { await file.touch(true); }
    catch (error) { file.value.value = previous; throw error; }
    openWorkbench(1);
    if (unverified) ElMessage.warning(`有 ${unverified} 条 AI 摘录无法在对应原文核实，已略过。`);
    if (!useSaved && defaultDurations.length) {
      const affected = defaultDurations.length <= 8 ? `第 ${defaultDurations.join("、")} 镜` : `${defaultDurations.length} 个镜头`;
      ElMessage.warning(`${affected}缺少时长，已按每镜 5 秒导入，可在镜头表修改。`);
    }
    ElMessage.success(`已${withAnalysis ? "分析" : "导入"} ${clips.length} 镜，共 ${totalDuration(next.shots)} 秒`);
  } catch (error) {
    const reason = (error as { response?: { data?: { message?: string } } })?.response?.data?.message || (error instanceof Error ? error.message : "原稿导入失败");
    const saved = task && analysis.saved ? `已保存 ${analysis.saved} 镜分析进度，使用相同模型和原稿可继续。` : "";
    if (analysisController?.signal.aborted) { if (saved) ElMessage.info(saved); }
    else ElMessage.error([reason, saved].filter(Boolean).join(" "));
  } finally {
    clearInterval(analysisTimer);
    analysis.stage = "";
    importing.value = false;
    analysisController = undefined;
  }
}
let sourceRevision = 0;
let loadedSourceId: string | undefined;
async function loadSource() {
  const revision = ++sourceRevision;
  const sourceId = sourceNodeId.value;
  if (sourceId !== loadedSourceId) {
    loadedSourceId = undefined;
    sourceScript.value = undefined;
    episodeIndex.value = 0;
  }
  if (!sourceId || !file.ready.value) return;
  try {
    const path = (flow.findNode(sourceId)?.data as { filePath?: string } | undefined)?.filePath ?? `assets/${sourceId}/script.json`;
    const script = normalizeScriptDocument(await files.getWorkspaceFiles().readJson(path));
    if (sourceNodeId.value !== sourceId || revision !== sourceRevision) return false;
    // 仅首次载入用脚本中保存的集。刷新时保留用户当前选集，并随上游重排移动。
    const active = loadedSourceId === sourceId
      ? sourceScript.value?.episodes[episodeIndex.value]?.id
      : shots.value.sourceNodeId === sourceId ? shots.value.episodeId : undefined;
    loadedSourceId = sourceId;
    sourceScript.value = script;
    if (active) episodeIndex.value = script.episodes.findIndex(item => item.id === active);
  } catch {
    if (revision === sourceRevision) sourceScript.value = undefined;
    return false;
  }
}
watch([sourceNodeId, () => file.ready.value], () => { void loadSource(); }, { immediate: true });
// 剧本节点的输出变化（Agent 写完新的一集）时重新读取。
watch(() => sourceNodeId.value && inputs.getSourceValue(sourceNodeId.value, "text")?.value, () => { void loadSource(); });
const sourceCharacters = computed(() => sourceScript.value ? parseEntities(sourceScript.value.sections.characters, "character").map(item => item.name) : []);

// —— 状态 ——
const canGenerate = computed(() => file.ready.value);
const step1Done = computed(() => shots.value.shots.length > 0 && shots.value.shots.every(shot => shot.description.trim()));
const step2Done = computed(() => step1Done.value && shots.value.assets.every(asset => !!asset.image));
const step3Done = computed(() => step1Done.value && shots.value.shots.every(shot => shot.imagePrompt.trim() && shot.videoPrompt.trim() && !shotIsStale(shot)));
const stepsDone = computed(() => step1Done.value && step3Done.value);
const doneCount = computed(() => [step1Done.value, step2Done.value, step3Done.value].filter(Boolean).length);
const stepItems = computed(() => [
  { index: 1 as const, label: "确认镜头", done: step1Done.value, detail: `${shots.value.shots.length} 个镜头${step1Done.value ? "已就绪" : ""}` },
  { index: 2 as const, label: "准备资产", done: step2Done.value, detail: !shots.value.assets.length && shots.value.mode === "original" ? "无已提取资产" : `${shots.value.assets.filter(item => item.image).length}/${shots.value.assets.length} 已生成` },
  { index: 3 as const, label: "合成提示词", done: step3Done.value, detail: `${shots.value.shots.filter(shot => shot.imagePrompt && shot.videoPrompt && !shotIsStale(shot)).length}/${shots.value.shots.length} 已合成` },
]);
const hasBatch = computed(() => !!(shots.value.batch.assetGroupId || Object.keys(shots.value.batch.imageNodes).length || Object.keys(shots.value.batch.videoNodes).length));
const downloadUrl = ref("");
watch([() => outputs.value.text?.value ?? "", () => node.selected], ([text, visible], _old, onCleanup) => {
  downloadUrl.value = "";
  if (!visible || !text) return;
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  downloadUrl.value = url;
  onCleanup(() => URL.revokeObjectURL(url));
}, { immediate: true });

function changed() {
  for (const shot of shots.value.shots) if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) shot.promptSource = promptSource(shot,shots.value);
  void file.touch().catch(error => ElMessage.error(error instanceof Error ? error.message : "脚本保存失败")); }
function openWorkbench(step?: 1 | 2 | 3) { if (step) shots.value.step = step; workbench.value = true; }
function setStep(step: 1 | 2 | 3) { shots.value.step = step; if (step === 2) syncAssetsFromShots(); changed(); }
function viewPrompt(shotId: string) { focusShot.value = shotId; setStep(3); }

const withPictures = ref(false);
const directionIndex = computed(() => shots.value.shots.findIndex(shot => shot.id === directorId.value));
const activeDirection = computed(() => shots.value.shots[directionIndex.value]);
const reviewShot = shallowRef<Shot>();
const designProgress = ref("");
const previsBusy = ref(false);
const directorBusy = computed(() => generating.value || importing.value || synthesizing.value || !!batching.value || !!designProgress.value || previsBusy.value);
const previs = usePrevisLink(id, shots, () => file.touch(true));
let designController: AbortController | undefined;
const compileController = new AbortController();
onScopeDispose(() => { designController?.abort(); compileController.abort(); });
watch(workbench, value => { if (!value) directorId.value = ""; });

function directionVersion(shot: Shot) {
  return shotStamp([shot.id, promptSource(shot,shots.value), shot.directionDraft, shot.directionLocks ?? [], nearbyShots(shot,shots.value)]);
}
function storeDesign(shot: Shot, plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean) {
  if (plan) {
    const message = directionError(plan,shot.duration);
    if (message) throw Error(message);
  }
  if (adopt) {
    shot.direction = normalizeDirection(plan);
    delete shot.directionDraft;
  } else shot.directionDraft = normalizeDirection(plan);
  shot.directionLocks = [...locks];
}
function saveDirection(plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean) {
  if (directorBusy.value || !activeDirection.value) return;
  storeDesign(activeDirection.value,plan,locks,adopt);
  changed();
  directorId.value = "";
}
function inputAssets(shot: Shot) {
  return mentionedAssets(shot.description, shots.value.assets, shot.originalAssets);
}
function productionNotes(shot: Shot) {
  const video = media.defaultVideoModel.value;
  const image = media.defaultImageModel.value;
  return [
    image && "当前分镜模型 " + image.label,
    video && "当前视频模型 " + video.label + "，支持的邻近时长 " + batchSeconds(shot.duration,video) + " 秒。请保留脚本的实际秒数，模型设置留待提交前核对。",
    "本镜可用素材 " + inputAssets(shot).map(a=>"@"+a.name).join("、"),
  ].filter(Boolean).join("\n");
}
function requestVersion(shot: Shot) {
  return shotStamp([directionVersion(shot),shot.imagePrompt,shot.videoPrompt,productionNotes(shot),withPictures.value,
    inputAssets(shot).map(a=>[a.id,a.description,a.image?.path]),film.read()]);
}
async function readShot(shot: Shot, request: string, systemPrompt: string, signal: AbortSignal) {
  const source = shots.value, revision = requestVersion(shot);
  const refs = withPictures.value ? inputAssets(shot).filter(a=>a.image).slice(0,3) : [];
  const directory = refs.length ? (await files.getWorkspaceFiles().list()).directory : undefined;
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw Error("请先在脚本节点选择语言模型");
  function check() {
    signal.throwIfAborted();
    if (flow.findNode(id) !== node || shots.value !== source || !source.shots.includes(shot) || revision !== requestVersion(shot)) throw Error("镜头或参考已变化，未覆盖本镜");
  }
  check();
  const context = [request,productionNotes(shot), ...refs.map((asset,i)=> "附件图 " + (i+1) + " 对应 @" + asset.name)].join("\n");
  const result = await ai.generate({
    providerId:model.providerId, modelId:model.modelId, signal, requireComplete:true,
    prompt:film.append(context,"script",shot.description), systemPrompt, thinkingLevel:textModel.thinkingLevel.value || undefined,
    ...(refs.length ? { directory, requireImageReferences: true, references: refs.map(a=>({dataType:"IMAGE" as const,value:{url:a.image!.path,mimeType:a.image!.mimeType}})) } : {}),
  });
  check();
  return result.text;
}
async function designOne(shot: Shot, notes: string, draft: ShotDirection, locks: DirectionKey[], signal: AbortSignal) {
  const prompt = directionPrompt(shot,shots.value,notes,draft,locks);
  const result = await readShot(shot,prompt,"你是专业分镜导演。遵照项目和导演设定，只返回单镜 JSON 设计。",signal);
  const raw = parseJsonReply(result);
  const plan = normalizeDirection(raw);
  if (!plan || !Array.isArray((raw as ShotDirection).beats) || (raw as ShotDirection).beats.length !== plan.beats.length
    || directionKeys.some(k=> !locks.includes(k) && !plan[k].trim())) throw Error("设计不完整，请重试或手动编辑");
  for (const key of locks) plan[key] = draft[key];
  const error = directionError(plan,shot.duration);
  if (error) throw Error(error);
  return plan;
}
function reportError(error: unknown) { ElMessage.error(error instanceof Error ? error.message : String(error)); }
async function studioAction(command: string) {
  if (directorBusy.value) return;
  if (command === "previs") return createPrevis();
  if (command === "read") return readPrevis();
  const doc=shots.value;
  const targets=doc.shots.filter(s=>s.description.trim() && !s.direction && !s.directionDraft);
  if (!targets.length) return ElMessage.info("没有待设计的镜头，已有草稿或已采用的镜头会跳过。");
  const key=textModel.selected.value;
  if (!key) return ElMessage.warning("请先选择语言模型");
  const pictures = withPictures.value;
  if (!await ElMessageBox.confirm("将用 "+key.label+" 依次分析 "+targets.length+" 镜，按模型计费。"+(pictures?"每镜最多附 3 张资产图。":"仅发送文字。")+"结果存为草稿，每镜仍需核对采用。","批量设计", {confirmButtonText:"开始设计",cancelButtonText:"取消"}).then(()=>true,()=>false)) return;
  if (directorBusy.value) return;
  designController = new AbortController();
  const signal = designController.signal;
  let done=0;
  try {
    for (const shot of targets) {
      signal.throwIfAborted();
      if (doc !== shots.value || !doc.shots.includes(shot) || shot.directionDraft || shot.direction || pictures !== withPictures.value || key !== textModel.selected.value) throw Error("镜头或模型选择已变化，已停止批量设计");
      designProgress.value = "设计中 " + (done+1) + "/" + targets.length;
      const plan = await designOne(shot,"",startDirection(shot),shot.directionLocks ?? [],signal);
      signal.throwIfAborted();
      storeDesign(shot,plan,shot.directionLocks ?? [],false);
      await file.touch(true);
      done++;
    }
    ElMessage.success("已保存 "+done+" 镜导演草稿");
  } catch(e) {
    if (!signal.aborted) reportError(e);
    else ElMessage.info("已停止，保留已完成的 "+done+" 镜草稿");
  } finally { designProgress.value=""; }
}
async function createPrevis(ids?: string[]) {
  if (directorBusy.value) return;
  previsBusy.value = true;
  try {
    if (previs.linked.value && !await ElMessageBox.confirm("将关联新预演，已有白模节点仍留在画布。预演只读取已采用的设计。","新建白模预演").then(()=>true,()=>false)) return;
    const result = await previs.create(ids);
    directorId.value="";
    workbench.value=false;
    focusNodes([result.nodeId]);
    ElMessage.success("已创建白模预演，共 "+result.count+" 镜。调整后可在导演工具取回机位与走位。");
  } catch(e) { reportError(e); } finally { previsBusy.value=false; }
}
async function readPrevis() {
  if (directorBusy.value) return;
  previsBusy.value = true;
  try {
    const doc = shots.value, revision = shotStamp([doc.shots,doc.previsNodeId]);
    const rows = await previs.read();
    const summary = rows.map(row=>{
      const i=doc.shots.findIndex(s=>s.id===row.shotId);
      return "第 "+(i+1)+" 镜 · "+[row.shotSize,row.lens,row.camera,row.blocking].filter(Boolean).join(" / ");
    });
    if (!await ElMessageBox.confirm(h("div",{style:"max-height:46vh;overflow:auto;white-space:pre-wrap"},[
      h("b","写入导演草稿的摄影、机位与动作项，保留锁定项，采用后生效。"),
      ...summary.map(text=>h("p",text))]),"核对白模机位与走位",{confirmButtonText:"写入草稿",cancelButtonText:"取消"}).then(()=>true,()=>false)) return;
    const latest = await previs.read();
    if (doc !== shots.value || revision !== shotStamp([doc.shots,doc.previsNodeId]) || shotStamp(rows)!==shotStamp(latest)) throw Error("脚本或预演已变化，请重新核对");
    const updates=rows.map(row=>{
      const shot=doc.shots.find(s=>s.id===row.shotId)!;
      const plan=startDirection(shot), locks=shot.directionLocks ?? [];
      if (!locks.includes("lens")) plan.lens=[row.shotSize,row.lens].filter(Boolean).join(" · ") || plan.lens;
      if (row.camera && !locks.includes("movement")) plan.movement=row.camera;
      if (row.blocking && !locks.includes("action")) {
        const original = plan.action.split("\n").filter(line => !line.startsWith("【白模走位】")).join("\n").trim();
        plan.action = [original,"【白模走位】"+row.blocking].filter(Boolean).join("\n");
      }
      const issue = directionError(plan,shot.duration);
      if (issue) throw Error(issue);
      if (directionKeys.some(k=>plan[k].length>1600)) throw Error("预演信息过长，请分镜取回");
      return {shot,plan,locks};
    });
    for (const item of updates) storeDesign(item.shot,item.plan,item.locks,false);
    await file.touch(true);
    directorId.value=updates[0]?.shot.id ?? "";
  } catch(e) { reportError(e); } finally { previsBusy.value=false; }
}

const blockingDraft = shallowRef<BlockingPlan>();
const savingBlocking = ref(false);
const persistence = useNodePersistence();
const requestBoardImport = inject<((directory: string, canvasPath: string, nodeId: string) => Promise<void>) | undefined>("requestBoardScriptImport", undefined);
const applyingToBoard = ref(false);
const canApplyToBoard = computed(() => file.ready.value && !!shots.value.shots.length && !applyingToBoard.value && !generating.value && !importing.value && !synthesizing.value && !batching.value);
async function applyToBoard() {
  const context = persistence?.();
  if (!requestBoardImport || !canApplyToBoard.value) return;
  const pending = shots.value.shots.find(shot=> (shot.imagePrompt || shot.videoPrompt) && shotIsStale(shot));
  if (pending) {
    openWorkbench(3);
    focusShot.value=pending.id;
    ElMessage.warning("镜头已改稿，请重新合成提示词或核对后沿用，再应用到故事板。");
    return;
  }
  if (!context) { ElMessage.warning("请先打开当前脚本所在的画布。"); return; }
  applyingToBoard.value = true;
  try {
    await file.touch(true);
    await context.save();
    if (flow.findNode(id) !== node) throw new Error("脚本节点已变更，请重新选择。");
    await requestBoardImport(context.directory, context.canvasPath, id);
    workbench.value = false;
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "无法打开故事板。");
  } finally { applyingToBoard.value = false; }
}
let originalBlocking = "";
function blockingRevision() {
  return JSON.stringify([shots.value.episodeId, shots.value.shots.map(({id, description, camera, dialogues, duration, shotSize}) =>
    [id, description, camera, dialogues, duration, shotSize]), shots.value.blocking]);
}
function openBlocking() {
  if (blockingDraft.value || !file.ready.value) return;
  try {
    originalBlocking = blockingRevision();
    blockingDraft.value = draftBlocking(shots.value, shots.value.blocking);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "无法读取镜头走位"); }
}
const blockingFrames = computed(() => {
  if (!blockingDraft.value) return [];
  const seen = new Set<string>();
  return flow.getNodes.value.flatMap(source => {
    const image = nodeImage(source.id);
    if (!image || seen.has(image.path)) return [];
    seen.add(image.path);
    return [{label: String(source.data.label || "画布图片"), url: image.path, mimeType: image.mimeType}];
  });
});
async function suggestBlocking(plan: BlockingPlan, shotId: string, signal: AbortSignal, useImage = true) {
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw new Error("请先在脚本节点选择文本模型，或直接手动编辑走位");
  const doc = shots.value, stage = plan.shots[shotId];
  const mapped = doc.batch.imageNodes[shotId];
  const source = mapped ? flow.findNode(mapped) : undefined;
  const linked = source?.data.shotSource?.ownerId === id && source.data.shotSource.shotId === shotId ? nodeImage(mapped!) : undefined;
  const frame = useImage ? stage?.startFrame ?? (linked && {url: linked.path, mimeType: linked.mimeType}) : undefined;
  const directory = frame ? (await files.getWorkspaceFiles().list()).directory : undefined;
  signal.throwIfAborted();
  const result = await ai.generate({providerId: model.providerId, modelId: model.modelId, thinkingLevel: textModel.thinkingLevel.value || undefined,
    systemPrompt: blockingSystem, prompt: blockingContext(doc, plan, shotId), signal, requireComplete: true,
    ...(frame ? {directory, references: [{dataType: "IMAGE" as const, value: frame}], requireImageReferences: true} : {}),
  });
  signal.throwIfAborted();
  if (!blockingDraft.value || shots.value !== doc || originalBlocking !== blockingRevision()) throw Error("镜头表已变化，请关闭后重新打开走位编辑器");
  return applyBlockingSuggestion(plan, doc, shotId, result.text);
}
function boundBlocking(shotId: string) {
  const plan = shots.value.blocking, stage = plan?.shots[shotId];
  if (!plan || !stage) return;
  const constraint = shotConstraint(plan, shots.value.shots, shotId);
  if (!constraint) return;
  const first = shots.value.batch.imageNodes[shotId], last = shots.value.batch.endFrameNodes?.[shotId];
  const shot = shots.value.shots.find(item => item.id === shotId);
  const validFirst = first && shot && checkShotBatch(shot, first) && bindingMatches(first);
  const lastSource = last ? flow.findNode(last)?.data.shotEndSource : undefined;
  const firstImage = validFirst ? nodeImage(first) : undefined;
  const lastImage = last && shot && lastSource?.ownerId === id && lastSource.shotId === shotId && lastSource.layout === constraint.endImage
    && checkShotBatch(shot, last) && bindingMatches(last) ? nodeImage(last) : undefined;
  const startFrame = stage.startFrame ?? (firstImage && {url:firstImage.path, mimeType:firstImage.mimeType});
  const endFrame = stage.endFrame ?? (lastImage && {url:lastImage.path, mimeType:lastImage.mimeType});
  return { image: constraint.image, video: constraint.video,
    ...(validFirst ? {storyboardNodeId:first} : {}),
    ...(startFrame ? {startFrame} : {}), ...(endFrame ? {endFrame} : {}) };
}
function syncBlocking() {
  const doc = shots.value;
  if (!doc.blocking) return;
  const active = new Set(doc.shots.map(shot => shot.id));
  const cache = new Map<string, ReturnType<typeof boundBlocking>>();
  for (const child of flow.getNodes.value) {
    const source = child.data.shotSource;
    if (source?.ownerId !== id || !active.has(source.shotId) || !["remote-imageGenerationNode", "remote-videoGenerationNode"].includes(child.type ?? "")
      || child.data.shotGridSource || child.data.shotEndSource || child.data.videoRetakeAttempt || child.data.imageRetakeAttempt) continue;
    if (!cache.has(source.shotId)) cache.set(source.shotId, boundBlocking(source.shotId));
    const binding = cache.get(source.shotId);
    if (JSON.stringify(child.data.shotBlocking) !== JSON.stringify(binding)) child.data.shotBlocking = binding;
  }
}
watch([() => file.ready.value, () => flow.getNodes.value.length, () => shots.value.blocking &&
  JSON.stringify(Object.keys(shots.value.blocking.shots).map(shotId => boundBlocking(shotId)))],
([ready]) => { if (ready && !savingBlocking.value) syncBlocking(); }, {flush: "post"});
async function saveBlocking(draft: BlockingPlan) {
  if (savingBlocking.value || !blockingDraft.value) return;
  savingBlocking.value = true;
  const doc = shots.value;
  try {
    const plan = normalizeBlocking(draft);
    if (!plan || doc.shots.some(shot => !plan.shots[shot.id])) throw Error("走位草稿中缺少镜头或场景，请核对后再同步");
    if (originalBlocking !== blockingRevision()) throw Error("镜头表或走位已变化，请关闭后重新打开编辑器");
    const old = doc.blocking;
    doc.blocking = plan;
    try { await file.touch(true); }
    catch (error) { doc.blocking = old; throw error; }
    if (flow.findNode(id) !== node || doc !== shots.value) throw Error("画布已切换，请在原画布查看已保存走位");
    originalBlocking = blockingRevision();
    syncBlocking();
    await persistence?.()?.save();
    blockingDraft.value = undefined;
    ElMessage.success("走位已保存，已关联的分镜图和视频节点会在下次生成时采用");
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "走位保存失败"); }
  finally { savingBlocking.value = false; }
}

// —— 生成镜头表 ——
function startMode(mode: "script" | "character" | "manual") {
  if (mode === "manual") {
    shots.value.mode = "manual";
    shots.value.shots = manualShots();
    if (sourceScript.value) seedAssetsFromScript();
    changed();
    openWorkbench(1);
    return;
  }
  pendingMode.value = mode;
  if (mode === "character" && !characters.value.length) characters.value = sourceCharacters.value.slice(0, 1);
  node.selected = true;
  if (!request.value || (mode === "script" && hasDocuments.value)) void generateShots(mode);
}
function seedAssetsFromScript() {
  if (!sourceScript.value) return;
  const style = sourceScript.value.setup?.style.prompt || sourceScript.value.setup?.style.label || "";
  if (!shots.value.style) shots.value.style = style;
  shots.value.sourceNodeId = sourceNodeId.value ?? null;
}
async function generateShots(mode: "script" | "character", fromAgent = false, requestedEpisode?: number) {
  if (generating.value || attaching.value || importing.value || !file.ready.value) {
    if (fromAgent) throw Error("脚本节点尚未就绪，请稍后再试");
    return;
  }
  if (shots.value.shots.length) {
    const confirmed = await ElMessageBox.confirm("重新生成会替换当前镜头表（资产与已绑定的图片保留）。", "重新生成分镜脚本", { type: "warning", confirmButtonText: "替换", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed) {
      if (fromAgent) throw Error("用户已取消替换，保留原镜头表");
      return;
    }
  }
  generating.value = true;
  busy.value = true;
  progress.value = 0;
  controller = new AbortController();
  try {
    if (await loadSource() === false) throw Error("上游剧本已变化或无法读取，请核对选集后重试");
    const script = sourceScript.value;
    if (sourceNodeId.value && !script) throw Error("无法读取已连接的剧本，请检查上游节点");
    if (requestedEpisode !== undefined) {
      if (!script?.episodes[requestedEpisode - 1]) throw Error("指定的集数不存在，请核对上游剧本");
      episodeIndex.value = requestedEpisode - 1;
    }
    if (script && episodeIndex.value < 0) throw Error("原选集已不存在，请重新选择一集");
    const texts = linkedTexts.value;
    const attached = data.value.sourceDocument;
    const empty = texts.find(item => !item.text.trim());
    if (empty) throw Error(`请等待「${empty.name}」加载正文，或为它填写内容`);
    if (!script && !texts.length && !attached && !request.value.trim()) throw Error("请先连接文本、添加文档或填写剧情");
    const references: NonNullable<NodeAiRequest["references"]> = texts.map(item => ({ dataType: "STRING", value: `《${item.name}》\n${item.text}` }));
    if (attached) references.push({ dataType: "FILE", value: { url: attached.url, mimeType: attached.mimeType } });
    const directory = attached ? (await files.getWorkspaceFiles().list()).directory : undefined;
    const sourceTitle = [...texts.map(item => item.name), ...(attached ? [attached.name] : [])].join("、");
    const scriptId = sourceNodeId.value;
    const episode = script?.episodes[episodeIndex.value];
    const target = script ? episodeSeconds(script, episode) : 180;
    const characterTitle = characters.value.join("、");
    let prompt: string;
    let known: ReturnType<typeof entityAssets> = [];
    if (script) {
      prompt = buildShotPrompt(script, { mode, episodeIndex: episodeIndex.value, characters: characters.value, request: request.value.trim(), seconds: target });
      known = entityAssets(scriptEntities(script));
    } else if (references.length) {
      prompt = "根据所附文档正文，按原文的叙事顺序生成分镜脚本，保留人物、场景、关键动作和对白。";
      if (request.value.trim()) prompt += `\n【补充要求】${request.value.trim()}`;
    } else prompt = `把下面的剧情拆成镜头表：\n${request.value.trim()}`;
    if (script && references.length) prompt += "\n结合所附文档正文补充当前所选剧本。";
    const expected = Math.max(1500, target / 6 * 260);
    const document = shots.value;
    const original = JSON.stringify(document.shots);
    const match = [prompt, ...texts.map(item=>item.text)];
    const memory = film.read();
    if (memory.enabled && memory.entries.length && attached) {
      const workspace = files.getWorkspaceFiles();
      if (/\.(txt|md)$/i.test(attached.name)) match.push((await workspace.readTextSnapshot(attached.url)).text);
      else if (/\.docx?$/i.test(attached.name) && workspace.readWordText) match.push(wordScriptText(await workspace.readWordText(attached.url,controller.signal)));
      controller.signal.throwIfAborted();
    }
    const reply = await textModel.generate(film.append(prompt, "script", match.join("\n")), shotSystemPrompt, text => { progress.value = Math.min(95, Math.round(text.length / expected * 100)); }, controller.signal, { directory, references });
    controller.signal.throwIfAborted();
    if (flow.findNode(id) !== node || document !== shots.value) throw Error("画布已切换，请在原节点重试");
    if (original !== JSON.stringify(document.shots) || scriptId !== sourceNodeId.value
      || episode?.id !== sourceScript.value?.episodes[episodeIndex.value]?.id || episode?.content !== sourceScript.value?.episodes[episodeIndex.value]?.content) {
      throw Error("镜头表或选集已变化，未覆盖当前镜头，请重新生成。");
    }
    const previousStyle = document.style;
    applyShotReply(document, reply, known);
    document.sourceNodeId = scriptId ?? texts[0]?.source ?? null;
    const style = script?.setup?.style.prompt || script?.setup?.style.label;
    if (style && !previousStyle) document.style = style;
    delete document.blocking;
    delete document.grid;
    delete document.previsNodeId;
    document.batch = { ...createShotDocument().batch, assetGroupId: document.batch.assetGroupId };
    document.mode = mode;
    delete document.originalScript;
    delete document.originalAnalysisRun;
    document.step = 1;
    document.episodeId = mode === "script" ? episode?.id ?? null : null;
    document.episodeTitle = mode === "script" ? episode?.title ?? sourceTitle : `角色展示 · ${characterTitle}`;
    if (episode && mode === "script") node.data.label = `脚本 · ${episode.title.split(/[：:]/)[0]}`;
    progress.value = 100;
    await file.touch(true);
    request.value = "";
    ElMessage.success(`已生成 ${document.shots.length} 个镜头`);
  } catch (error) {
    if (fromAgent) throw error;
    if (!(error instanceof Error && error.name === "AbortError")) ElMessage.error(error instanceof Error ? error.message : "分镜脚本生成失败");
  } finally {
    generating.value = false;
    busy.value = false;
    controller = undefined;
  }
}
function cancelGeneration() { controller?.abort(); }
async function resetToChoose() {
  if (!shots.value.shots.length) return;
  if (shots.value.mode === "original") { await importOriginal(); return; }
  pendingMode.value = shots.value.mode === "character" ? "character" : "script";
  node.selected = true;
  await generateShots(pendingMode.value);
}

// —— 资产 ——
function syncAssetsFromShots() {
  const script = sourceScript.value;
  if (!script) return;
  const known = entityAssets(scriptEntities(script));
  for (const shot of shots.value.shots) for (const item of known) {
    if (shot.description.includes(`@${item.name}`) && !shots.value.assets.some(asset => asset.name === item.name)) {
      shots.value.assets.push({ id: crypto.randomUUID(), ...item, image: null, nodeId: null });
    }
  }
  if (!sourceNodeId.value || shots.value.sourceNodeId !== sourceNodeId.value) return;
  for (const asset of shots.value.assets) {
    if (asset.nodeId || asset.image) continue;
    const matches = flow.getNodes.value.filter(n => {
      const origin = n.data.scriptSource;
      return n.type === "remote-imageGenerationNode" && origin?.nodeId === sourceNodeId.value
        && origin.kind === asset.kind && origin.name === asset.name && !!nodeImage(n.id);
    });
    if (matches.length !== 1) continue;
    asset.nodeId = matches[0]!.id;
    asset.image = nodeImage(asset.nodeId)!;
  }
}
type ImageValue = { path: string; mimeType: string };
function nodeImage(nodeId: string): ImageValue | undefined {
  const output = (flow.findNode(nodeId)?.data as { outputs?: Record<string, { dataType?: string; value?: { url?: string; mimeType?: string } }> } | undefined)?.outputs;
  const image = output && Object.values(output).find(item => item?.dataType === "IMAGE" && item.value?.url);
  return image?.value?.url ? { path: image.value.url, mimeType: image.value.mimeType || "image/png" } : undefined;
}
// 画布节点出图或换图后，同步到资产槽（双向同步的另一半：在这里换图会改 nodeId 指向）。
watch(() => shots.value.assets.map(asset => asset.nodeId ? `${asset.id}:${nodeImage(asset.nodeId)?.path ?? ""}` : "").join("|"), () => {
  let dirty = false;
  for (const asset of shots.value.assets) {
    if (!asset.nodeId) continue;
    const image = nodeImage(asset.nodeId);
    if (image && image.path !== asset.image?.path) { asset.image = image; dirty = true; assetBusy.delete(asset.id); }
  }
  if (dirty && file.ready.value) changed();
});
const canvasImages = computed(() => flow.getNodes.value.flatMap(item => {
  if (item.id === id) return [];
  const image = nodeImage(item.id);
  return image ? [{ nodeId: item.id, label: String(item.data?.label ?? "图片"), image }] : [];
}));
function assetPrompt(asset: ShotAsset) {
  const style = shots.value.style ? `${shots.value.style}。` : "";
  if (asset.kind === "character") return `${style}角色设定图：${asset.name}。${asset.description}。角色三视图（正面、侧面、背面）加面部特写，全身站姿，纯白背景，无文字。`;
  if (asset.kind === "scene") return `${style}场景概念图：${asset.name}。${asset.description}。不出现人物，广角全景，交代空间结构与光线，无文字。`;
  return `${style}道具设定图：${asset.name}。${asset.description}。单个道具多角度展示，纯白背景，材质细节清晰，无文字。`;
}
function imageNodeData(prompt: string, ratio: string, extra: Record<string, unknown> = {}) {
  return { prompt, promptModel: prompt.split("\n").map(text => [{ type: "Write", text }]), ratio, ...extra };
}
// 资产图按「准备资产」里选的生图模型、比例和分辨率建节点；比例选自动时道具 1:1，其余 16:9。
function assetNodeData(asset: ShotAsset, prompt: string) {
  return imageNodeData(prompt, "", { ...imageNodeSettings(imageSettings.value, media.imageModels.value, media.defaultImageModel.value, asset.kind === "prop" ? "1:1" : "16:9"), shotAsset: { ownerId: id, assetId: asset.id } });
}
async function generateAsset(asset: ShotAsset, prompt: string) {
  try {
    const self = flow.findNode(id);
    if (!self) throw new Error("脚本节点已不在画布上");
    const { ids } = addGroupedNodes(flow, self, `资产 · ${asset.name}`, [{ type: "remote-imageGenerationNode", label: `${assetKindLabels[asset.kind]} · ${asset.name}`, width: 360, height: 300, data: assetNodeData(asset, prompt) }], { columns: 1 });
    asset.nodeId = ids[0]!;
    assetBusy.add(asset.id);
    changed();
    await callNode(ids[0]!, "node:generateImage");
  } catch (error) {
    assetBusy.delete(asset.id);
    ElMessage.error(error instanceof Error ? error.message : "资产生成失败");
  }
}
async function uploadAsset(asset: ShotAsset, upload: File) {
  try {
    const path = await files.uploadFile(upload);
    asset.image = { path, mimeType: upload.type || "image/png" };
    asset.nodeId = null;
    changed();
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "上传失败"); }
}
function focusNodes(nodeIds: string[]) {
  const targets = nodeIds.flatMap(nodeId => flow.findNode(nodeId) ? [nodeId] : []);
  if (!targets.length) { ElMessage.warning("对应节点已不在画布上"); return; }
  workbench.value = false;
  flow.removeSelectedNodes(flow.getSelectedNodes.value);
  flow.addSelectedNodes(targets.map(nodeId => flow.findNode(nodeId)!));
  void flow.fitView({ nodes: targets, duration: 300, maxZoom: 1 });
}
function jumpToAsset(asset: ShotAsset) { if (asset.nodeId) focusNodes([asset.nodeId]); }
function assetToLibrary(asset: ShotAsset) {
  if (asset.nodeId && flow.findNode(asset.nodeId)) { jumpToAsset(asset); ElMessage.info("已跳到对应图片节点，在节点上方工具条点「添加到素材库」即可保存到共用资产库"); return; }
  ElMessage.info("请先用「批量生成分镜」或「AI 生成」把这张图放到画布上，再从图片节点保存到共用资产库");
}
function removeAsset(asset: ShotAsset, stripMentions: boolean) {
  shots.value.assets = shots.value.assets.filter(item => item.id !== asset.id);
  if (stripMentions) for (const shot of shots.value.shots) shot.description = shot.description.split(`@${asset.name}`).join(asset.name);
  changed();
}
const generateAll = reactive({ visible: false, busy: false, items: [] as { asset: ShotAsset; prompt: string; checked: boolean }[] });
function openGenerateAll() {
  generateAll.items = shots.value.assets.filter(asset => !asset.image).map(asset => ({ asset, prompt: assetPrompt(asset), checked: true }));
  generateAll.visible = true;
}
async function confirmGenerateAll() {
  const items = generateAll.items.filter(item => item.checked);
  if (!items.length || generateAll.busy) return;
  generateAll.busy = true;
  try {
    const self = flow.findNode(id);
    if (!self) throw new Error("脚本节点已不在画布上");
    const { groupId, ids } = addGroupedNodes(flow, self, `资产组 · ${shots.value.episodeTitle || nodeProps.value.label}`, items.map(item => ({
      type: "remote-imageGenerationNode", label: `${assetKindLabels[item.asset.kind]} · ${item.asset.name}`, width: 360, height: 300,
      data: assetNodeData(item.asset, item.prompt),
    })), { columns: 5 });
    items.forEach((item, index) => { item.asset.nodeId = ids[index]!; assetBusy.add(item.asset.id); });
    shots.value.batch.assetGroupId = groupId;
    changed();
    generateAll.visible = false;
    const failed = await startAll(ids, "node:generateImage");
    if (failed) ElMessage.warning(`${failed} 个资产未能开始生成，请检查图片模型设置后在节点上重试`);
    else ElMessage.success(`已开始生成 ${ids.length} 个资产`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成失败"); }
  finally { generateAll.busy = false; }
}
async function startAll(nodeIds: string[], name: `node:${string}`) {
  let failed = 0;
  for (const nodeId of nodeIds) await callNode(nodeId, name).catch(() => { failed++; });
  return failed;
}

nodeTools.register({
  name: "validateBatchSource",
  description: "只读检查分镜或视频的源镜头、素材和提示词版本，不执行生成",
  parameters: z.strictObject({ nodeId: z.string().min(1) }),
  async execute({ nodeId }) {
    const child = flow.findNode(nodeId);
    const shot = shots.value.shots.find(item => item.id === child?.data.shotSource?.shotId);
    if (!file.ready.value || !shot || !checkShotBatch(shot, nodeId)) throw Error("脚本或出场资产已变更，请核对提示词后从脚本重新创建本镜。");
    if (!bindingMatches(nodeId)) throw Error("本镜参考素材已替换、缺失或连接有变化，请核对原始连线。");
    return { valid: true };
  },
});
// —— 合成提示词 ——
async function synthesize(shotIds: string[], mode: "smart" | "concat") {
  const targets = shots.value.shots.filter(shot => shotIds.includes(shot.id));
  if (!targets.length || directorBusy.value) return;
  const invalid = targets.find(shot=>shot.direction && directionError(shot.direction,shot.duration));
  if (invalid) return ElMessage.warning("第 "+(shots.value.shots.indexOf(invalid)+1)+" 镜时长已变，请调整导演时间轴并重新采用。");
  const source = shots.value, versions = targets.map(shot=>requestVersion(shot));
  if (targets.some(shot=>shot.imagePrompt.trim() || shot.videoPrompt.trim()) && !await ElMessageBox.confirm(shots.value.mode === "original" ? "重新合成将替换所选镜头的提示词，可在对照原稿中查看初稿。" : "重新合成将替换所选镜头的现有提示词，包含手动修改的内容。", "重新合成提示词", { confirmButtonText: "重新合成", cancelButtonText: "保留原稿" }).then(() => true, () => false)) return;
  if (source !== shots.value || directorBusy.value || targets.some((shot,i)=>!source.shots.includes(shot) || versions[i]!==requestVersion(shot))) return ElMessage.warning("镜头或参考已变化，请重新选择。");
  if (mode === "concat") {
    for (const shot of targets) { shot.imagePrompt = concatImagePrompt(shot, shots.value); shot.videoPrompt = concatVideoPrompt(shot, shots.value); shot.promptMode = "concat"; shot.promptSource = promptSource(shot,shots.value); }
    changed();
    ElMessage.success(`已拼接 ${targets.length} 镜提示词`);
    return;
  }
  synthesizing.value = true;
  busy.value = true;
  let failed = 0;
  try {
    let message = "";
    const queue = [...targets];
    const selection = textModel.selected.value;
    // 同时最多两镜，避免一次打满模型并发。
    await Promise.all([0, 1].map(async () => {
      for (let shot = queue.shift(); shot; shot = queue.shift()) {
        promptBusy.add(shot.id);
        try {
          if (selection !== textModel.selected.value || requestVersion(shot)!==versions[targets.indexOf(shot)]) throw Error("待处理的镜头或模型已变更，请重新核对");
          const request = buildPromptRequest(shot, shots.value, shots.value.shots.indexOf(shot));
          const reply = await readShot(shot,request,promptSystemPrompt,compileController.signal);
          applyPromptReply(shot, reply);
          shot.promptMode = "smart";
          shot.promptSource = promptSource(shot,shots.value);
          changed();
        } catch (error) { failed++; if (error instanceof Error) message ||= error.message; }
        finally { promptBusy.delete(shot.id); }
      }
    }));
    if (failed) ElMessage.warning(`${failed} 镜合成失败，${message || "可重试或改用自动拼接"}`);
    else ElMessage.success(`已合成 ${targets.length} 镜提示词`);
  } finally { synthesizing.value = false; busy.value = false; }
}

// —— 批量生成分镜 / 视频 ——
async function ensureAssetNodes(assets: ShotAsset[]) {
  // 上传的图片还没有画布节点：放进一个图片节点，便于连线引用。
  const loose = [...new Set(assets)].filter(asset => asset.image && !asset.nodeId);
  if (!loose.length) return;
  const self = flow.findNode(id)!;
  const { groupId, ids } = addGroupedNodes(flow, self, `资产组 · ${shots.value.episodeTitle || nodeProps.value.label}`, loose.map(asset => ({
    type: "remote-imageNode", label: `${assetKindLabels[asset.kind]} · ${asset.name}`, width: 300, height: 260,
    data: { outputs: { image: { dataType: "IMAGE", value: { url: asset.image!.path, mimeType: asset.image!.mimeType } } }, shotAsset: { ownerId: id, assetId: asset.id } },
  })), { columns: 5 });
  loose.forEach((asset, index) => { asset.nodeId = ids[index]!; });
  shots.value.batch.assetGroupId ??= groupId;
}
function sourceHandle(nodeId: string) {
  const handles = (flow.findNode(nodeId)?.data as { handles?: { id: string; type: string; dataType: unknown }[] } | undefined)?.handles;
  return handles?.find(item => item.type === "source" && (item.dataType === "IMAGE" || (Array.isArray(item.dataType) && item.dataType.includes("IMAGE"))))?.id ?? "image";
}

function availableAssets(list: ShotAsset[], limit: number, label: string, notes: string[], shot: Shot, frames: GridFrame[] = [], singleFrame = false) {
  const includeShot = !singleFrame || !frames[0]?.action.trim();
  const known = shots.value.assets.map(asset => asset.name);
  const missingNames = new Set((includeShot ? shot.originalAssets ?? [] : []).filter(name => !known.includes(name)));
  const text = [...(includeShot ? [shot.description, shot.imagePrompt, shot.videoPrompt] : []), ...frames.map(frame => frame.action)].join("\n");
  for (const match of text.matchAll(/@([^\s@，。！？、；：,.!?;:（）()「」\[\]]{1,80})/g)) {
    if (!known.some(name => match[1].startsWith(name))) missingNames.add(match[1]);
  }
  if (missingNames.size) notes.push(`${label}未找到对应资产：${[...missingNames].join("、")}`);
  const used: ShotAsset[] = [], paths = new Set<string>();
  const missing: string[] = [], excess: string[] = [], duplicate: string[] = [];
  for (const asset of list) {
    const path = asset.image?.path;
    if (!path || asset.nodeId && nodeImage(asset.nodeId)?.path !== path) missing.push(asset.name);
    else if (paths.has(path)) duplicate.push(asset.name);
    else if (used.length >= limit) excess.push(asset.name);
    else { paths.add(path); used.push(asset); }
  }
  if (missing.length) notes.push(`${label}缺图或未就绪：${missing.join("、")}`);
  if (duplicate.length) notes.push(`${label}图片重复，未另绑：${duplicate.join("、")}`);
  if (excess.length) notes.push(`${label}剩余 ${limit} 个资产图名额，未带入：${excess.join("、")}`);
  return used;
}

function sourceReference(source: string, label: string, text: string): BatchReference {
  return { source, handle: sourceHandle(source), path: nodeImage(source)?.path, label, text };
}

function assetReference(asset: ShotAsset): BatchReference {
  const role = { character: "只参考形象", scene: "只参考空间结构与光线", prop: "只参考外形与材质" };
  const ref = sourceReference(asset.nodeId!, asset.name, `${assetKindLabels[asset.kind]}「${asset.name}」，${role[asset.kind]}`);
  if (!ref.path || ref.path !== asset.image?.path) throw Error(`「${asset.name}」的图片已变化，请重新核对。`);
  return { ...ref, asset: true };
}

function plannedRatio(kind: "video" | "image", notes: string[]) {
  const model = kind === "video" ? media.defaultVideoModel.value : media.defaultImageModel.value;
  const ratio = batchRatio(projectRatio.value, model);
  if (ratio !== projectRatio.value) notes.push(`「${model?.label}」不支持 ${projectRatio.value}，将使用${ratio || "模型默认画幅"}。`);
  return ratio;
}

function batchRevision() {
  return JSON.stringify([projectRatio.value, shots.value, media.defaultImageModel.value, media.defaultVideoModel.value]);
}

async function approveBatch(title: string, notes: string[]) {
  if (!notes.length) return true;
  const revision = batchRevision();
  const proceed = await ElMessageBox.confirm(h("div", [
    h("p", "请核对下列差异。继续后将按列出的素材和参数创建节点。"),
    h("div", { style: { maxHeight: "42vh", overflow: "auto", overflowWrap: "anywhere" } }, notes.map(note => h("p", note))),
  ]), title, { type: "warning", confirmButtonText: "按以上方案继续", cancelButtonText: "返回调整" }).then(() => true, () => false);
  if (proceed && revision !== batchRevision()) throw Error("脚本、资产或模型已变化，请重新核对。");
  return proceed;
}

function validateShot(shot: Shot) {
  if (shotIsStale(shot)) throw Error(`第 ${shots.value.shots.indexOf(shot) + 1} 镜资料已变更，请先核对提示词。`);
}

const gridSettings = computed(() => normalizeGrid(shots.value.grid, shots.value.shots));

async function suggestGrid(shotId: string, interval: GridInterval, signal: AbortSignal) {
  const doc = shots.value;
  const shot = doc.shots.find(item => item.id === shotId);
  if (!shot?.videoPrompt.trim()) throw new Error("请先填写本镜的视频运动提示词");
  const prompt = gridSuggestionPrompt(shot, interval);
  if (!textModel.models.value.length) await textModel.load();
  const model = textModel.selected.value;
  if (!model) throw new Error("请先在脚本节点选择文本模型");
  signal.throwIfAborted();
  const result = await ai.generate({ providerId: model.providerId, modelId: model.modelId,
    thinkingLevel: textModel.thinkingLevel.value || undefined, systemPrompt: gridSuggestionSystem, prompt: film.append(prompt, "script"), signal, requireComplete: true,
  });
  signal.throwIfAborted();
  if (shots.value !== doc || !doc.shots.includes(shot) || gridSuggestionPrompt(shot, interval) !== prompt) {
    throw new Error("当前镜头或视频运动提示词已修改，请重新分析");
  }
  return parseGridSuggestion(result.text, shot);
}

function gridAssets(shot: Shot, frame: GridFrame) {
  return frameAssets(shot, shots.value.assets, frame);
}

function gridImageInput(shot: Shot, assets: ShotAsset[]) {
  return JSON.stringify([shotBatchStamp(shot), pictureLimit(media.defaultImageModel.value), assets.map(asset => [asset.id, asset.nodeId, asset.nodeId ? nodeImage(asset.nodeId)?.path : asset.image?.path])]);
}

function gridNode(shot: Shot, frame: GridFrame) {
  const doc = shots.value;
  const mapped = doc.batch.gridImageNodes?.[frame.key];
  const source = mapped ? flow.findNode(mapped) : undefined;
  const marker = source?.data.shotGridSource;
  if (source?.type === "remote-imageGenerationNode" && marker?.ownerId === id && marker.shotId === shot.id
    && marker.frame === JSON.stringify(frame) && marker.input === gridImageInput(shot, gridAssets(shot, frame))
    && marker.layout === gridFrameBlocking(doc.blocking, doc.shots, shot, frame)) return source;
}

const gridResults = computed(() => Object.fromEntries((gridOpen.value && shots.value.grid ? shots.value.shots : []).flatMap(shot => {
  return gridFrames(shot, gridSettings.value).flatMap(frame => {
    const source = gridNode(shot, frame);
    return source ? [[frame.key, nodeImage(source.id)] as const] : [];
  });
})));
const gridAvailable = computed(() => Object.fromEntries(Object.entries(gridResults.value).map(([key, image]) => [key, image ? "ready" : "created"] as const)));

async function readGridImage(key: string) {
  const image = gridResults.value[key];
  if (!image) return;
  const content = await files.getWorkspaceFiles().read(image.path);
  return new Blob([content], { type: image.mimeType });
}

async function saveGrid(grid: GridSettings) {
  if (batching.value || !file.ready.value) return;
  const doc = shots.value;
  const previous = doc.grid;
  batching.value = "grid";
  try {
    doc.grid = normalizeGrid(grid, doc.shots);
    await file.touch(true);
    ElMessage.success("已保存宫格分镜设置");
  } catch (error) { doc.grid = previous; ElMessage.error(error instanceof Error ? error.message : "宫格分镜设置保存失败"); }
  finally { batching.value = ""; }
}

async function batchGridImages({ grid, keys, run, replace }: { grid: GridSettings; keys: string[]; run: boolean; replace?: boolean }) {
  if (!file.ready.value || batching.value || savingBlocking.value) return;
  const doc = shots.value, self = flow.findNode(id);
  if (!self) return;
  const settings = normalizeGrid(grid, doc.shots), selected = new Set(keys);
  const targets = doc.shots.flatMap((shot, index) => shot.videoPrompt.trim() ? gridFrames(shot, settings)
    .filter(frame => selected.has(frame.key)).map(frame => ({ shot, index, frame })) : []);
  if (targets.length !== selected.size) {
    ElMessage.warning("镜头或视频运动提示词已变化，请核对画格后重试");
    return;
  }
  if (!targets.length) return;
  if (targets.length > gridBatchLimit) {
    ElMessage.warning(`单次最多处理 ${gridBatchLimit} 张分镜，请按镜头或逐页处理`);
    return;
  }
  batching.value = "grid";
  const previous = doc.grid, previousNodes = doc.batch.gridImageNodes;
  let created: string[] = [], staged = false, saved = false;
  try {
    if (!media.models.value.length) await media.load();
    const notes: string[] = [], ratio = plannedRatio("image", notes);
    const limit = pictureLimit(media.defaultImageModel.value);
    const chosen = targets.map(({ shot, index, frame }) => {
      validateShot(shot);
      return availableAssets(gridAssets(shot, frame), limit, `第 ${index + 1} 镜 ${frameTime(frame.from, frame.to)}`, notes, shot, [frame], true);
    });
    if (!await approveBatch("宫格分镜引用核对", notes)) return;
    await ensureAssetNodes(chosen.flat());
    if (shots.value !== doc || !flow.findNode(id)) throw new Error("脚本已变化，请重新打开宫格分镜");
    staged = true;
    doc.grid = settings;
    const startIds: string[] = [];
    const plans = targets.flatMap(({ shot, index, frame }, targetIndex) => {
      const existing = replace ? undefined : gridNode(shot, frame);
      if (existing && bindingMatches(existing.id)) {
        if (canStart(existing.id)) startIds.push(existing.id);
        return [];
      }
      const used = chosen[targetIndex]!;
      const layout = gridFrameBlocking(doc.blocking, doc.shots, shot, frame);
      const lens = [frame.shotSize, frame.camera && `机位 ${frame.camera}`, frame.focalLength && `焦距 ${frame.focalLength}`, frame.aperture && `光圈 ${frame.aperture}`].filter(Boolean).join("，");
      const prompt = [
        `根据视频运动提示词绘制本镜 ${frameTime(frame.from, frame.to)} 的分镜图。取第 ${frame.from} 秒的瞬间，只生成一张无边框、无文字、无字幕的静帧。`,
        frame.action ? `本格画面：${frame.action}。按这里指定的主体、站位和动作绘制。` : "",
        frame.action ? "沿用已有的人物外观、空间、画风和光线。" : `视频运动提示词（限本格所在时段）：\n${shot.videoPrompt}`,
        !frame.action && shot.description ? `角色和场景辅助设定：${shot.description}` : "",
        doc.style && `统一画风：${doc.style}`,
        `本格镜头为${gridViewLabel(frame.view)}${lens ? `，${lens}` : ""}。${frame.movement ? `构图取自运镜「${frame.movement}」的当前时刻。` : ""}`,
      ].filter(Boolean).join("\n\n");
      return [{ frame, used, item: {
        type: "remote-imageGenerationNode", label: `分镜 ${String(index + 1).padStart(2, "0")} · ${frameTime(frame.from, frame.to)}`, width: 360, height: 300,
        data: {
          ...batchPrompt(prompt, used.map(assetReference), doc.assets), ratio,
          shotSource: { ownerId: id, shotId: shot.id, number:index+1 }, shotBatchStamp: shotBatchStamp(shot),
          shotGridSource: { ownerId: id, shotId: shot.id, frame: JSON.stringify(frame), input: gridImageInput(shot, gridAssets(shot, frame)), layout },
          ...(layout ? { shotBlocking: { image: layout, video: "" } } : {}),
        },
      } }];
    });
    const mapped = { ...doc.batch.gridImageNodes };
    if (plans.length) {
      const { groupId, ids } = addGroupedNodes(flow, self, `宫格分镜 · ${doc.episodeTitle || nodeProps.value.label} · ${plans.length} 张`, plans.map(plan => plan.item), { columns: 6, offsetY: 420 });
      created = [...ids, groupId];
      const edges = plans.flatMap(({ frame, used }, index) => {
        const target = ids[index]!;
        mapped[frame.key] = target;
        startIds.push(target);
        return used.map(asset => ({ id: crypto.randomUUID(), source: asset.nodeId!, sourceHandle: sourceHandle(asset.nodeId!), target, targetHandle: "in" }));
      });
      if (edges.length) flow.addEdges(edges);
    }
    doc.batch.gridImageNodes = mapped;
    await file.touch(true);
    saved = true;
    if (flow.findNode(id) !== self || shots.value !== doc) throw new Error("画布已切换，请返回原画布查看宫格分镜");
    if (run && startIds.length) {
      const failed = await startVerified(startIds, "images");
      if (failed) ElMessage.warning(`${failed} 张宫格分镜启动失败，可在画布上检查并重试`);
      else ElMessage.success(`已开始生成 ${startIds.length} 张宫格分镜`);
    } else if (plans.length) ElMessage.success(`已创建 ${plans.length} 个宫格分镜图节点`);
    else ElMessage.info("所选画格已有图片节点");
  } catch (error) {
    if (staged && !saved) {
      doc.grid = previous;
      doc.batch.gridImageNodes = previousNodes;
      if (created.length) flow.removeNodes(created, true, false);
    }
    ElMessage.error(error instanceof Error ? error.message : "宫格分镜创建失败");
  }
  finally { batching.value = ""; }
}

async function confirmImageBatch() {
  const existing = Object.values(shots.value.batch.imageNodes).filter(nodeId => flow.findNode(nodeId));
  if (existing.length) {
    const confirmed = await ElMessageBox.confirm(`已经有 ${existing.length} 个分镜图节点。再次批量会新建一组，旧节点保留。`, "批量生成分镜", { confirmButtonText: "新建一组", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed) return;
  }
  return ElMessageBox.confirm(`将为 ${shots.value.shots.length} 个镜头各建一个图片生成节点，自动引用资产图。现在就开始生成吗？（会调用图片模型 ${shots.value.shots.length} 次）`, "批量生成分镜", {
    distinguishCancelAndClose: true, confirmButtonText: "创建并生成", cancelButtonText: "只创建节点",
  }).then(() => true, action => action === "cancel" ? false : undefined);
}
async function batchImages() {
  if (!stepsDone.value || batching.value) return;
  batching.value = "image";
  const doc = shots.value;
  try {
    if (!media.models.value.length) await media.load();
    const revision = batchRevision();
    const generate = await confirmImageBatch();
    if (generate === undefined) return;
    if (doc !== shots.value || revision !== batchRevision()) throw Error("镜头或资产已变化，请重新创建。");
    const notes: string[] = [], ratio = plannedRatio("image", notes);
    const chosen = doc.shots.map((shot, index) => {
      validateShot(shot);
      return availableAssets(shotAssets(shot, doc.assets), pictureLimit(media.defaultImageModel.value), `第 ${index + 1} 镜`, notes, shot);
    });
    if (!await approveBatch("分镜图引用核对", notes)) return;
    await ensureAssetNodes(chosen.flat());
    const self = flow.findNode(id)!;
    const { groupId, ids } = addGroupedNodes(flow, self, `分镜图组 · ${shots.value.episodeTitle || nodeProps.value.label} · ${shots.value.shots.length} 张`, shots.value.shots.map((shot, index) => {
      return { type: "remote-imageGenerationNode", label: `分镜 ${String(index + 1).padStart(2, "0")}`, width: 360, height: 300, data: {
        ...batchPrompt(shot.imagePrompt, chosen[index]!.map(assetReference), doc.assets), ratio, shotBatchStamp: shotBatchStamp(shot),
        shotSource: { ownerId: id, shotId: shot.id, number:index+1 }, shotBlocking: boundBlocking(shot.id),
      } };
    }), { columns: 6, offsetY: 420 });
    const edges = chosen.flatMap((assets, index) => assets.flatMap(asset => asset.nodeId && flow.findNode(asset.nodeId)
      ? [{ id: crypto.randomUUID(), source: asset.nodeId, sourceHandle: sourceHandle(asset.nodeId), target: ids[index]!, targetHandle: "in" }] : []));
    if (edges.length) flow.addEdges(edges);
    shots.value.batch.imageGroupId = groupId;
    shots.value.batch.imageNodes = Object.fromEntries(shots.value.shots.map((shot, index) => [shot.id, ids[index]!]));
    await file.touch(true);
    if (generate) {
      const failed = await startVerified(ids, "images");
      if (failed) ElMessage.warning(`${failed} 张分镜未能开始生成，请检查图片模型设置后在节点上重试`);
      else ElMessage.success(`已开始生成 ${ids.length} 张分镜`);
    } else ElMessage.success(`已创建 ${ids.length} 个分镜图节点，可用「整组执行」统一生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成分镜失败"); }
  finally { batching.value = ""; }
}
async function createEndBoards() {
  const doc = shots.value, plan = doc.blocking, self = flow.findNode(id);
  if (!plan || !self || batching.value) return;
  const plans = doc.shots.flatMap((shot, index) => {
    const stage = plan.shots[shot.id], layout = shotConstraint(plan, doc.shots, shot.id)?.endImage;
    if (!layout || !stage || stage.endFrame) return [];
    const existingId = doc.batch.endFrameNodes?.[shot.id], existing = existingId ? flow.findNode(existingId) : undefined;
    if (existing?.data.shotEndSource?.ownerId === id && existing.data.shotEndSource.shotId === shot.id && existing.data.shotEndSource.layout === layout
      && checkShotBatch(shot, existing.id) && bindingMatches(existing.id)) return [];
    return [{shot, index, layout}];
  });
  if (!plans.length) { ElMessage.info("当前各镜已有对应的尾帧分镜，或已指定尾帧图片"); return; }
  batching.value = "image";
  try {
    const ok = await ElMessageBox.confirm(`将创建 ${plans.length} 个尾帧分镜图节点。可在画布逐张生成，出图后自动提供给对应视频节点。`, "创建尾帧分镜",
      {confirmButtonText:"创建节点", cancelButtonText:"取消"}).then(() => true, () => false);
    if (!ok || shots.value !== doc || doc.blocking !== plan || flow.findNode(id) !== self) return;
    if (!media.models.value.length) await media.load();
    const notes: string[] = [], ratio = plannedRatio("image", notes);
    const limit = pictureLimit(media.defaultImageModel.value);
    const choices = plans.map(({shot,index,layout}) => {
      validateShot(shot);
      const firstId = doc.batch.imageNodes[shot.id], first = firstId && flow.findNode(firstId);
      const start = limit && first && checkShotBatch(shot, first.id) && bindingMatches(first.id) && nodeImage(first.id) ? first.id : undefined;
      const used = availableAssets(shotAssets(shot, doc.assets), limit - Number(!!start), `第 ${index + 1} 镜尾帧`, notes, shot);
      return { shot, index, layout, used, start };
    });
    if (!await approveBatch("尾帧分镜引用核对", notes)) return;
    await ensureAssetNodes(choices.flatMap(item => item.used));
    const items = choices.map(({shot,index,layout,used,start}) => {
      const references = used.map(assetReference);
      if (start) references.unshift(sourceReference(start, "本镜起幅", "沿用本镜起幅的构图和空间关系"));
      const prompt = [shot.imagePrompt || concatImagePrompt(shot, doc), "只画这一镜动作结束时的一幅分镜。沿用参考素材的角色身份、服装、环境和光线。"].join("\n\n");
      const data = {
        ...batchPrompt(prompt, references, doc.assets), ratio, shotBatchStamp: shotBatchStamp(shot), shotSource: { ownerId: id, shotId: shot.id, number:index+1 },
        shotBlocking: {image:layout, video:""}, shotEndSource: {ownerId:id, shotId:shot.id, layout},
      };
      return {spec:{type:"remote-imageGenerationNode", label:`尾帧分镜 ${String(index + 1).padStart(2, "0")}`, width:360, height:300, data}, references};
    });
    const {ids} = addGroupedNodes(flow, self, `尾帧分镜 · ${doc.episodeTitle || nodeProps.value.label}`, items.map(item => item.spec), {columns:6, offsetY:1260});
    const edges = items.flatMap(({references}, index) => references.map(({ source, handle }) => ({id:crypto.randomUUID(), source, sourceHandle: handle, target:ids[index]!, targetHandle:"in"})));
    if (edges.length) flow.addEdges(edges);
    doc.batch.endFrameNodes = {...doc.batch.endFrameNodes, ...Object.fromEntries(plans.map(({shot}, i) => [shot.id, ids[i]!]))};
    await file.touch(true);
    await persistence?.()?.save();
    ElMessage.success(`已创建 ${ids.length} 个尾帧分镜节点，可回画布生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "尾帧分镜创建失败"); }
  finally { batching.value = ""; }
}
async function batchVideos() {
  if (!stepsDone.value || batching.value) return;
  batching.value = "video";
  const doc = shots.value;
  try {
    if (!media.models.value.length) await media.load();
    const videoModel = media.defaultVideoModel.value;
    const limit = videoModel ? maxImageReferences(videoModel) : Infinity;
    const notes: string[] = [], ratio = plannedRatio("video", notes);
    if (!videoModel) notes.push("未读取到默认视频模型，保留全部参考。请在节点内选择模型后核对。");
    const supportsFrame = !videoModel || limit > 0 || videoModel.mode?.some(mode =>
      mode === "singleImage" || mode === "endFrameOptional" || mode === "startFrameOptional" || mode === "startEndRequired");
    const choices = doc.shots.map((shot, index) => {
      validateShot(shot);
      const label = `第 ${index + 1} 镜`;
      const duration = batchSeconds(shot.duration, videoModel);
      if (duration !== shot.duration) notes.push(`${label}时长 ${shot.duration} 秒 → ${duration} 秒，原提示词中的时间点保留。`);
      const frames = doc.grid ? gridFrames(shot, gridSettings.value) : [];
      const binding = boundBlocking(shot.id);
      const first = frames[0] && !binding?.startFrame && !binding?.endFrame ? gridNode(shot, frames[0]) : undefined;
      const gridStart = first && nodeImage(first.id) ? first.id : undefined;
      const imageNode = doc.batch.imageNodes[shot.id];
      const references: BatchReference[] = [];
      const start = gridStart ?? imageNode;
      if (start && supportsFrame && (gridStart || checkShotBatch(shot, start)) && bindingMatches(start)) {
        references.push(sourceReference(start, "本镜分镜图", "参考本镜构图与起始画面"));
        if (!nodeImage(start)) notes.push(`${label}分镜图尚未出图，已预留连线，需出图后才能生成。`);
      } else if (start) notes.push(`${label}分镜图${supportsFrame ? "已变化或已失效" : "不受模型支持"}，未带入。`);
      else if (!binding?.startFrame) notes.push(`${label}无起幅分镜图。`);
      const used = availableAssets(shotAssets(shot, doc.assets, frames), Math.max(0, limit - references.length), label, notes, shot, frames);
      if (used.length && binding?.endFrame) notes.push(`${label}使用资产参考模式，走位尾帧将仅使用文字约束。`);
      const additional: BatchReference[] = [];
      const omitted: string[] = [];
      // 在角色、场景和道具之后分配余量，转场画格优先。
      const order = frames.slice(1).sort((a, b) => Number(a.transition === "continue") - Number(b.transition === "continue"));
      for (const frame of order) {
        if (!doc.batch.gridImageNodes?.[frame.key]) continue;
        const still = gridNode(shot, frame);
        if (!still || !nodeImage(still.id) || !bindingMatches(still.id) || binding?.endFrame || references.length + used.length + additional.length >= limit) {
          omitted.push(`${frame.from} 秒`);
          continue;
        }
        additional.push(sourceReference(still.id, `${frame.from} 秒分镜`, `参考本镜第 ${frame.from} 秒的${gridViewLabel(frame.view)}构图与动作`));
      }
      if (omitted.length) notes.push(`${label}未带入的宫格图（上限、尾帧或图片状态）：${omitted.join("、")}`);
      return { id: crypto.randomUUID(), shot, duration, references, used, additional, frames, gridStart };
    });
    const revision = batchRevision();
    if (!await approveBatch("视频引用与模型核对", notes)) return;
    const generate = await ElMessageBox.confirm(`将为 ${doc.shots.length} 个镜头创建视频节点，画幅 ${ratio}。现在生成将调用视频模型 ${doc.shots.length} 次，可能产生费用。`, "批量生成视频", {
      distinguishCancelAndClose: true, confirmButtonText: "创建并生成", cancelButtonText: "只创建节点",
    }).then(() => true, action => action === "cancel" ? false : undefined);
    if (generate === undefined) return;
    const self = flow.findNode(id);
    if (!self || doc !== shots.value || revision !== batchRevision()) throw Error("脚本、资产或模型已变化，请重新创建。");
    if (generate && !videoModel) throw Error("未读取到视频模型，请选择只创建节点，或先配置默认视频模型。");
    await ensureAssetNodes(choices.flatMap(item => item.used));
    const plans = choices.map(({ shot, frames, references, used, additional, ...choice }) => {
      const prompt = [shot.videoPrompt, gridVideoTimeline(frames)].filter(Boolean).join("\n\n");
      return { ...choice, shot, prompt, references: [...references, ...used.map(assetReference), ...additional] };
    });
    const { groupId, ids } = addGroupedNodes(flow, self, `视频组 · ${doc.episodeTitle || nodeProps.value.label} · ${plans.length} 段`, plans.map(({ shot, references, prompt, duration }, index) => ({
      id: plans[index]!.id, type: "remote-videoGenerationNode", label: `镜头 ${String(index + 1).padStart(2, "0")} · ${duration}s`, width: 360, height: 300,
      data: {
        ...batchPrompt(prompt, references, doc.assets), duration, ratio, shotBatchStamp: shotBatchStamp(shot),
        shotSource: { ownerId: id, nodeId: plans[index]!.id, shotId: shot.id, number:index+1, previousShotId: plans[index - 1]?.shot.id, previousNodeId: plans[index - 1]?.id },
        shotBlocking: boundBlocking(shot.id),
      },
    })), { columns: 6, offsetY: 840 });
    const edges = plans.flatMap(({ references }, index) => references.map(item => ({ id: crypto.randomUUID(), source: item.source, sourceHandle: item.handle, target: ids[index]!, targetHandle: "in" })));
    if (edges.length) flow.addEdges(edges);
    shots.value.batch.videoGroupId = groupId;
    shots.value.batch.videoNodes = Object.fromEntries(shots.value.shots.map((shot, index) => [shot.id, ids[index]!]));
    await file.touch(true);
    const assetCount = choices.reduce((sum, item) => sum + item.used.length, 0);
    const gridCount = choices.reduce((sum, item) => sum + item.additional.length + Number(!!item.gridStart && !!item.references.length), 0);
    const summary = `，共引用 ${assetCount} 张资产图${gridCount ? `和 ${gridCount} 张宫格分镜图` : ""}`;
    if (generate) {
      const failed = await startVerified(ids, "videos");
      if (failed) ElMessage.warning(`${failed} 段视频未能开始生成（分镜图或资产图未完成，或视频模型不支持图片参考），可稍后用「整组执行」重试`);
      else ElMessage.success(`已开始生成 ${ids.length} 段视频${summary}`);
    } else ElMessage.success(`已创建 ${ids.length} 个视频节点${summary}，可用「整组执行」统一生成`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "批量生成视频失败"); }
  finally { batching.value = ""; }
}
type BatchKind = "assets" | "images" | "videos";
function canStart(nodeId: string) {
  const child = flow.findNode(nodeId);
  if (!child || child.data.videoRetakeAttempt || child.data.imageRetakeAttempt || child.data.imageWorkbenchAttempt) return false;
  const task = child.data.mediaTask;
  if (task && task.state !== "failed" && task.state !== "cancelled") return false;
  return !nodeImage(nodeId) && !child.data.outputs?.video?.value?.url;
}

function bindingMatches(nodeId: string) {
  const child = flow.findNode(nodeId);
  const expected = child?.data.shotBatchReferences as BatchReference[] | undefined;
  if (!child || !Array.isArray(expected)) return false;
  const incoming = flow.getEdges.value.filter(edge => edge.target === nodeId && edge.targetHandle === "in");
  return incoming.length === expected.length && expected.every(({ source, handle, path }) => {
    const output = flow.findNode(source)?.data.outputs?.[handle];
    const edges = incoming.filter(edge => edge.source === source && edge.sourceHandle === handle);
    return edges.length === 1 && output?.dataType === "IMAGE" && !!output.value?.url && (!path || path === output.value.url);
  });
}

function eligible(nodeId: string, kind: BatchKind) {
  const child = flow.findNode(nodeId), doc = shots.value;
  if (!child || child.type !== (kind === "videos" ? "remote-videoGenerationNode" : "remote-imageGenerationNode") || !canStart(nodeId)) return false;
  if (kind === "assets") {
    const asset = doc.assets.find(item => item.nodeId === nodeId);
    return !!asset && !asset.image && child.data.shotAsset?.ownerId === id && child.data.shotAsset.assetId === asset.id;
  }
  const owner = child.data.shotSource;
  const shot = doc.shots.find(item => item.id === owner?.shotId);
  if (!shot || owner?.ownerId !== id || shotIsStale(shot) || !bindingMatches(nodeId)) return false;
  if (child.data.shotGridSource) {
    return kind === "images" && gridFrames(shot, gridSettings.value).some(frame =>
      doc.batch.gridImageNodes?.[frame.key] === nodeId && gridNode(shot, frame)?.id === nodeId);
  }
  const mapped = kind === "videos" ? doc.batch.videoNodes : doc.batch.imageNodes;
  return mapped[shot.id] === nodeId && checkShotBatch(shot, nodeId);
}

async function startVerified(nodeIds: string[], kind: BatchKind) {
  const doc = shots.value;
  let skipped = 0;
  for (const nodeId of new Set(nodeIds)) {
    if (flow.findNode(id) !== node || shots.value !== doc) throw Error("脚本或画布已切换，已停止启动剩余节点。");
    if (!eligible(nodeId, kind)) { skipped++; continue; }
    try { await callNode(nodeId, kind === "videos" ? "node:generateVideo" : "node:generateImage"); }
    catch { skipped++; }
  }
  return skipped;
}

async function runGroup(kind: BatchKind) {
  if (batching.value || generating.value || importing.value || synthesizing.value || !file.ready.value) return;
  const doc = shots.value;
  const ids = kind === "assets" ? doc.assets.map(asset => asset.nodeId)
    : doc.shots.map(shot => (kind === "images" ? doc.batch.imageNodes : doc.batch.videoNodes)[shot.id]);
  const candidates = [...new Set(ids.filter((key): key is string => !!key))];
  const nodeIds = candidates.filter(key => eligible(key, kind));
  const skipped = candidates.length - nodeIds.length;
  if (!nodeIds.length) {
    ElMessage.info("没有可执行的节点。已完成、任务待确认或资料与连线已变化的节点不会重复启动。");
    return;
  }
  batching.value = kind === "videos" ? "video" : "image";
  try {
    const confirmed = await ElMessageBox.confirm(`将依次启动 ${nodeIds.length} 个未完成节点，可能产生费用。${skipped ? `已跳过 ${skipped} 个已完成、任务待确认或绑定已变化的节点。` : ""}`, "整组执行",
      { confirmButtonText: "开始", cancelButtonText: "取消" }).then(() => true, () => false);
    if (!confirmed || shots.value !== doc) return;
    const failed = await startVerified(nodeIds, kind);
    if (failed) ElMessage.warning(`${failed} 个节点状态已变化或未能启动，请检查引用和模型设置。`);
    else ElMessage.success(`已启动 ${nodeIds.length} 个节点`);
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "整组执行失败"); }
  finally { batching.value = ""; }
}

// —— 给 Agent 的节点函数 ——
nodeTools.register({
  name: "getShots",
  description: "读取此脚本节点的镜头表、资产与提示词状态",
  parameters: z.strictObject({}),
  execute() {
    if (!file.ready.value) throw new Error("脚本尚未加载");
    return { episodeTitle: shots.value.episodeTitle, style: shots.value.style, steps: stepItems.value.map(({ label, done, detail }) => ({ label, done, detail })), shots: shots.value.shots.map((shot, index) => ({ index: index + 1, ...shot })), assets: shots.value.assets.map(({ kind, name, description, image }) => ({ kind, name, description, hasImage: !!image })) };
  },
});
nodeTools.register({
  name: "updateShot",
  description: "修改某一镜（index 从 1 开始）的字段；description 中用 @资产名 引用角色、场景、道具",
  parameters: z.strictObject({
    index: z.number().int().positive(),
    expectedShotId: z.string().min(1).optional(),
    expectedFields: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
    dialogues: z.array(z.strictObject({ kind:z.enum(["line","narration"]), speaker:z.string().max(200).optional(), text:z.string().min(1).max(2000) })).max(100).optional(),
    duration: z.number().positive().max(originalShotMaxDuration).optional(), description: z.string().optional(), shotSize: z.string().optional(), lighting: z.string().optional(),
    sound: z.string().optional(), camera: z.string().optional(), lens: z.string().optional(), imagePrompt: z.string().optional(), videoPrompt: z.string().optional(),
  }),
  async execute({ index, expectedShotId, expectedFields, ...fields }) {
    const shot = shots.value.shots[index - 1];
    if (!shot) throw new Error(`第 ${index} 镜不存在`);
    if (fields.duration !== undefined && shots.value.mode !== "original" && fields.duration > 60) throw new Error("每镜时长最多 60 秒");
    if (expectedShotId && shot.id !== expectedShotId) throw new Error("镜头顺序已变化，请重新预览");
    if (expectedFields && Object.entries(expectedFields).some(([key, value]) => !Object.hasOwn(fields, key) || Reflect.get(shot, key) !== value)) throw new Error("镜头字段已变化，请重新预览");
    if (fields.duration && shots.value.mode !== "original" && fields.duration > 60) throw Error("普通分镜最长 60 秒，请先拆分镜头");
    Object.assign(shot, Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)));
    if (!shot.promptSource && (shot.imagePrompt || shot.videoPrompt)) shot.promptSource=promptSource(shot,shots.value);
    await file.touch(true);
    return { index, updated: Object.keys(fields), stale:shotIsStale(shot) };
  },
});
nodeTools.register({
  name: "generateShots",
  description: "按已连接的剧本、文本节点或已添加文档生成镜头表（成功后替换现有镜头）。episodeIndex 从 1 开始，request 为补充要求",
  parameters: z.strictObject({ episodeIndex: z.number().int().positive().optional(), request: z.string().optional() }),
  async execute({ episodeIndex: index, request: extra }) {
    if (extra) request.value = extra;
    await generateShots("script", true, index);
    return { shots: shots.value.shots.length, episodeTitle: shots.value.episodeTitle };
  },
});

nodeTools.register({
  name:"importFrameShots",
  description:"将逐帧拉片的镜头表写入该拉片节点新建的空脚本。保留源时间码，不调用生成模型。",
  parameters:z.strictObject({
    ownerId:z.string().min(1), manifest:z.string().min(1),
    shots:z.array(z.strictObject({
      index:z.number().int().nonnegative(), from:z.number().nonnegative(), to:z.number().positive(),
      description:z.string().max(3900), shotSize:z.string().max(500), cameraAngle:z.string().max(1000), movement:z.string().max(2000),
    })).min(1).max(300),
  }),
  async execute({ownerId,manifest,shots:rows}) {
    const until = Date.now() + 5000;
    while (file.loading.value && Date.now() < until && flow.findNode(id) === node) {
      await new Promise(resolve => setTimeout(resolve, 60));
    }
    if (!file.ready.value || flow.findNode(id) !== node) throw Error(file.state.error || "脚本尚未就绪，请稍后重试");
    const link = (node.data as {frameAnalysisSource?:{ownerId:string;manifest:string}}).frameAnalysisSource;
    if (importing.value || generating.value || shots.value.shots.length || link?.ownerId!==ownerId || link.manifest!==manifest ||
      flow.findNode(ownerId)?.type!=="remote-frameAnalysisNode") throw Error("拉片来源已变化或脚本已有镜头，请新建脚本后重试");
    const doc = shots.value;
    const list = rows.map((row,index)=>{
      if (row.to<=row.from || row.to-row.from>originalShotMaxDuration || (index>0 && row.from<rows[index-1]!.from)) throw Error("第 "+(index+1)+" 镜时间范围不正确");
      return createShot({
        description:"["+row.from+"–"+row.to+" 秒] "+row.description,
        duration: Math.max(0.1,Math.round((row.to-row.from)*10)/10),
        shotSize:row.shotSize || "中景",camera:[row.cameraAngle,row.movement].filter(Boolean).join(" · "),
      });
    });
    doc.mode=list.some(shot=>shot.duration>60) ? "original" : "manual";
    doc.sourceNodeId=ownerId;
    doc.episodeTitle="逐帧拉片 · "+list.length+" 镜";
    doc.shots=list;
    doc.step=1;
    await file.touch(true);
    return {count:list.length};
  },
});

function agentShot(shotId: string, revision?: string) {
  if (!file.ready.value) throw Error("脚本尚未加载");
  const shot=shots.value.shots.find(item=>item.id===shotId);
  if (!shot) throw Error("未找到本镜，请先读取镜头表");
  if (revision && (directorBusy.value || directorId.value === shotId || directionVersion(shot)!==revision)) throw Error("本镜正编辑或已变化，请重新读取后再写入");
  return shot;
}
nodeTools.register({
  name:"getShotStudio", description:"按镜头 ID 读取导演设计、草稿、锁定项、前后镜与修订号。先用 getShots 获取 ID。",
  parameters:z.strictObject({shotId:z.string().min(1)}),
  execute({shotId}) {
    const shot=agentShot(shotId);
    return { shotId, revision:directionVersion(shot), draft:startDirection(shot), adopted:shot.direction, locks:shot.directionLocks ?? [],
      duration:shot.duration, neighbors:nearbyShots(shot,shots.value), stale:shotIsStale(shot), ratio:projectRatio.value,
      assets:inputAssets(shot).map(a=>({name:a.name, kind:a.kind, hasImage:!!a.image})) };
  },
});
const designField=z.string().max(1600);
nodeTools.register({
  name:"saveShotDirection", description:"保存单镜导演草稿，保留锁定字段。时间轴从 0 连续覆盖全镜。不会采用或生成媒体。",
  parameters:z.strictObject({shotId:z.string().min(1), revision:z.string().min(1),
    draft:z.strictObject({purpose:designField,performance:designField,action:designField,lens:designField,movement:designField,environment:designField,sound:designField,continuity:designField,
      beats:z.array(z.strictObject({from:z.number().nonnegative(),to:z.number().positive(),acting:designField,camera:designField,sound:designField})).min(1).max(120)})}),
  async execute({shotId,revision,draft}) {
    const shot=agentShot(shotId,revision);
    const prior=startDirection(shot),locks=shot.directionLocks ?? [];
    for (const key of locks) draft[key]=prior[key];
    storeDesign(shot,draft,locks,false);
    await file.touch(true);
    return {shotId,revision:directionVersion(shot),saved:true};
  },
});
nodeTools.register({
  name:"adoptShotDirection",description:"经用户确认采用本镜已存的导演草稿，保留原台词与提示词，不触发生成。",
  parameters:z.strictObject({shotId:z.string().min(1), revision:z.string().min(1)}),
  async execute({shotId,revision}) {
    const shot=agentShot(shotId,revision);
    if (!shot.directionDraft) throw Error("当前镜头没有导演草稿");
    if (!await ElMessageBox.confirm("将采用第 "+(shots.value.shots.indexOf(shot)+1)+" 镜的导演设计。原提示词保留，后续请核对。","采用逐镜设计").then(()=>true,()=>false)) throw Error("已取消采用");
    agentShot(shotId,revision);
    storeDesign(shot,shot.directionDraft,shot.directionLocks ?? [],true);
    await file.touch(true);
    return {shotId, adopted:true, stale:shotIsStale(shot)};
  },
});
</script>

<style lang="scss" scoped>
.originalScriptText { max-height: 65vh; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.6; }
.shotCard {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  min-height: 220px;

  .cardIcon { display: grid; place-items: center; margin: 12px 0 4px; color: var(--el-text-color-secondary); }
  .tryLabel { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; }

  .modeOption {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: var(--el-text-color-primary);
    font: inherit;
    font-weight: 600;
    text-align: left;
    cursor: pointer;

    &:hover:not(:disabled) { background: var(--el-fill-color-light); }
    &:disabled { color: var(--el-text-color-placeholder); cursor: not-allowed; }
  }

  .hint { margin: 4px 0 0; color: var(--el-text-color-placeholder); font-size: 11px; }

  .skeletonRows { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; s { height: 12px; border-radius: 3px; background: var(--el-fill-color); } }
  .progress { align-self: center; padding: 2px 10px; border: 1px solid var(--el-border-color); border-radius: 6px; font-size: 12px; }

  .steps {
    display: flex;
    justify-content: space-between;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      flex: 1;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      color: var(--el-text-color-secondary);
      font-size: 11px;

      span { display: grid; place-items: center; width: 20px; height: 20px; border: 1px solid var(--el-border-color); border-radius: 50%; font-size: 11px; }
      &.done { color: var(--el-text-color-primary); span { border-color: var(--el-color-primary); background: var(--el-color-primary); color: var(--el-color-white); } }
    }
  }

  .cardMeta { margin: 0; color: var(--el-text-color-secondary); font-size: 11px; text-align: center; }
  .openButton { width: 100%; margin: 0; font-weight: 600; }
}

.shotToolbar :deep(.el-card__body) { display: flex; align-items: center; gap: 2px; }
.shotToolbar .el-button { margin: 0; }

.promptCard {
  .documentRow { display: flex; align-items: center; gap: 6px; margin-bottom: 6px; flex-wrap: wrap; }
  .documentName { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
  .promptFooter {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 8px;

    .modelSelect { width: 170px; }
    .thinkingSelect { width: 104px; }
    .episodeSelect { width: 130px; }
    .spacer { flex: 1; }
    .sendButton { width: 32px; height: 32px; margin: 0; padding: 0; --el-button-bg-color: var(--el-text-color-primary); --el-button-border-color: transparent; --el-button-text-color: var(--el-bg-color); }
  }
}

.workbenchHeader {
  display: flex;
  align-items: center;
  gap: 16px;

  .title { min-width: 120px; }

  .stepTabs {
    display: flex;
    flex: 1;
    justify-content: center;
    gap: 32px;
    margin: 0;
    padding: 0;
    list-style: none;

    li {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 4px 12px;
      border-radius: 8px;
      cursor: pointer;

      .dot { display: grid; place-items: center; width: 24px; height: 24px; border: 1px solid var(--el-border-color); border-radius: 50%; font-size: 12px; }
      b { display: block; font-size: 13px; }
      small { color: var(--el-text-color-secondary); font-size: 11px; }
      &.done .dot { border-color: var(--el-color-primary); color: var(--el-color-primary); }
      &.active { background: var(--el-fill-color-light); .dot { background: var(--el-color-primary); border-color: var(--el-color-primary); color: var(--el-color-white); } }
    }
  }

  .batchHint { color: var(--el-text-color-secondary); font-size: 12px; }
}

.generateList {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 60vh;
  overflow: auto;

  .generateItem { display: flex; align-items: flex-start; gap: 10px; > div { flex: 1; display: flex; flex-direction: column; gap: 4px; } }
}
.generateFooter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; .spacer { flex: 1; } }
</style>

<style lang="scss">
.shotWorkbench {
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color) !important;
  backdrop-filter: none !important;

  .el-dialog__body { display: flex; flex: 1; flex-direction: column; min-height: 0; padding-top: 0; }
  .workbenchBody { flex: 1; min-height: 0; overflow: auto; }
  .workbenchFooter { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding-top: 12px; border-top: 1px solid var(--el-border-color-lighter); .spacer { flex: 1; } .el-button { margin-left:0; } }
}
</style>
