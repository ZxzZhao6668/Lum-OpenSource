<template>
  <aside class="assetInspector" aria-label="资产编辑栏">
    <header><h3>{{ defaultLook ? '默认妆造' : '编辑'+entryLabels[entry.kind] }}</h3><button aria-label="收起编辑栏" @click="emit('close')">›</button></header>
    <template v-if="entry.kind==='scene' || entry.kind==='camera'">
      <label class="scenePresetRow">画面内容
        <select aria-label="画面内容" :value="entry.sceneMode ?? 'empty'" :disabled="!!busy || cameraJobQueued || !!pending"
          @change="entry.sceneMode=($event.target as HTMLSelectElement).value==='cast'?'cast':'empty'">
          <option value="empty">纯场景（无人）</option>
          <option value="cast">带角色</option>
        </select>
      </label>
      <div v-if="sceneRecord?.image" class="sceneBlocking">
        <button type="button" :disabled="!!busy || !!directedRecord" @click="directedRecord=sceneRecord">
          <mentionThumbnail :directory="directory" :thumbnail="{url:sceneRecord.image.path,mimeType:sceneRecord.image.mimeType}" />
          <span><b>场景调度台</b><small>{{ sceneRecord.directing ? '编辑已保存的调度' : '在已采用图上安排角色和动作' }}</small></span>
        </button>
        <button v-if="!stageShots && sceneRecord.directing && sceneRecord.ids.length" type="button" :disabled="!!busy"
          @click="emit('reference',entry,true)">将图片和调度引用到本镜</button>
      </div>
      <small v-if="isEmptyScene(entry)">纯场景只生成环境和机位，已保存的角色调度不会参与生图。</small>
      <small v-else-if="plan">按已采用图的第 0 秒调度生成，自动附上原图和入镜角色参考图。{{ entry.kind==='camera' ? '图 1 使用调度原图，保留原机位。' : '' }}</small>
      <small v-else>按提示词和参考图安排角色入镜。只影响本次编辑的{{ entry.kind==='scene'?'总览':'机位' }}。</small>
    </template>
    <template v-if="entry.kind === 'camera' && !plan">
      <label>AI 片场取景</label>
      <button class="sceneSource" :disabled="!overview?.image || !!busy || cameraJobQueued" @click="openCapture">
        <mentionThumbnail v-if="overview?.image" :directory="directory" :thumbnail="{url:captureValid && entry.capture ? entry.capture.marked.path : overview.image.path,mimeType:captureValid ? 'image/png' : overview.image.mimeType}" />
        <span>{{ overview?.image ? '打开 AI 片场取景' : '先在片场总览中采用一张图片' }}</span>
      </button>
      <small v-if="entry.capture">{{ captureValid ? '图 1 · ' + cameraViewSummary(entry.capture) : '片场总览已换版，请重新确认取景。' }}</small>
      <small v-if="captureValid && sceneRecord?.capture && !sameCameraView(sceneRecord.capture, entry.capture)" role="status">取景和已采用图不同。请生成新图，在记录中采用后再用于镜头。</small>
      <boardCameraDirectionEditor v-if="entry.capture && captureValid" :modelValue="entry.capture.direction" :lens="entry.capture.lens" :emptyScene="isEmptyScene(entry)"
        :ratio="imageRatio || '16:9'" :canAttach="canAttach" :disabled="!!busy || cameraJobQueued" @update:modelValue="setDirection" />
      <small v-if="entry.capture?.direction?.guide && !canAttach" role="status">当前模型或图片数量不支持增加构图参考图。保留机位定位图，用文字提交画面要求。</small>
      <small v-if="overview?.sceneScale">总览预设 · {{ giantScaleLabel }}</small>
    </template>
    <label>{{ entryLabels[entry.kind] }}名称
      <span v-if="defaultLook" class="lookName">
        <span :title="parent?.name">{{ parent?.name }} ·</span>
        <input v-model="entry.name" maxlength="120" @change="renameMedia" />
      </span>
      <input v-else v-model="entry.name" maxlength="120" @change="renameMedia" />
    </label>
    <fieldset v-if="entry.kind==='character'" class="sheetLayout" :disabled="!!busy">
      <legend>角色形态</legend>
      <div class="sheetChoices">
        <label v-for="choice in characterForms" :key="choice.value">
          <input type="radio" :name="'characterForm-'+entry.id" :value="choice.value"
            :checked="activeForm.value===choice.value" @change="selectCharacterForm(choice.value)" />
          <span class="sheetChoice">{{ choice.label }}</span>
        </label>
      </div>
      <small>{{ activeForm.hint }}</small>
    </fieldset>
    <details v-if="entry.voice">
      <summary>角色音色 · 仅用于配音</summary>
      <div class="row"><select v-model="entry.voice.sex" aria-label="性别"><option>男</option><option>女</option></select>
        <select v-model="entry.voice.age" aria-label="年龄段"><option v-for="age in ['儿童','少年','青年','中年','老年']" :key="age">{{ age }}</option></select>
        <input v-model="entry.voice.tone" aria-label="音色" placeholder="音色" maxlength="100" />
        <button @click="voiceInput?.click()">上传音频</button></div>
      <input ref="voiceInput" hidden type="file" accept="audio/*" @change="attach($event,'audio')" />
      <audio v-if="audioUrl" :src="audioUrl" controls preload="metadata" />
    </details>
    <div v-if="entry.kind==='look' && parent" class="row">
      <small>沿用{{ parent.name }}的形态（{{ activeForm.label }}），生成白底三视图。</small>
      <button type="button" :disabled="!!busy" @click="emit('editCharacter',parent)">编辑角色原型</button>
    </div>
    <fieldset v-else-if="entry.kind==='character'" class="sheetLayout" :disabled="!!busy">
      <legend>角色资产图版式</legend>
      <div class="sheetChoices">
        <label v-for="choice in sheetOrientations" :key="choice.value">
          <input type="radio" :name="'sheetOrientation-'+entry.id" :value="choice.value"
            :checked="(entry.sheetOrientation ?? 'landscape')===choice.value" @change="selectSheetOrientation(choice.value)" />
          <span class="sheetChoice"><i class="sheetIcon" :class="choice.value" aria-hidden="true"></i>{{ choice.label }}</span>
        </label>
      </div>
      <small>{{ entry.sheetOrientation==='portrait' ? '灰底四格 · 上排正面、侧面近景，下排正面、背面全貌' : '白底四栏 · 特征近景和正、侧、背全貌' }}</small>
    </fieldset>
    <small v-else-if="entry.kind==='scene'">先生成整张鸟瞰总览，再在总览图上选择机位。</small>
    <template v-if="entry.kind==='scene'">
      <label class="scenePresetRow">总览预设
        <select :value="entry.sceneScale ? 'giantScale' : ''" :disabled="!!busy" @change="selectScenePreset">
          <option value="">标准片场</option>
          <option value="giantScale">{{ giantScaleLabel }}</option>
        </select>
      </label>
      <label v-if="entry.sceneScale" class="sceneAnchors">尺度参照（选填）
        <textarea v-model="entry.sceneScale.anchors" rows="2" :maxlength="sceneScaleAnchorLimit" :disabled="!!busy"
          placeholder="城门石阶、主塔脚下的山脊" />
        <small>随新生成或导入的总览保存，机位沿用已采用总览的参照。</small>
      </label>
    </template>
    <label ref="promptLabel">{{ entry.kind==='character'?'角色提示词':entry.kind==='look'?'妆造提示词':'提示词' }}
      <el-mention v-if="characterAsset" v-model="entry.prompt" type="textarea" :aria-label="entry.kind==='look'?'妆造提示词':'角色提示词'"
        :autosize="{minRows:5,maxRows:12}" :options="characterMentionOptions" :prefix="['@','＠']" :placeholder="promptPlaceholder" />
      <el-mention v-else-if="entry.kind==='camera'" v-model="entry.prompt" type="textarea" aria-label="机位提示词"
        :autosize="{minRows:5,maxRows:10}" :options="cameraMentionOptions" :prefix="['@','＠']" :placeholder="promptPlaceholder" />
      <textarea v-else v-model="entry.prompt" rows="5" :placeholder="promptPlaceholder" />
    </label>
    <div v-if="entry.kind==='look' && parent?.prompt.trim() && !entry.prompt.trim()" class="row">
      <button type="button" :disabled="!!busy" @click="copyCharacterDescription">复制角色描述到妆造</button>
      <small>只复制文字，原角色保持不变。</small>
    </div>
    <details v-if="characterAsset" class="appearanceRules">
      <summary>编辑造型要求{{ entry.appearancePrompt !== undefined ? ' · 已自定义' : '' }}</summary>
      <label>附加提示词
        <textarea v-model="appearanceText" rows="3" :maxlength="appearancePromptLimit" :disabled="!!busy" placeholder="留空可省略附加提示词" />
      </label>
      <div class="row">
        <button type="button" :disabled="!!busy || entry.appearancePrompt===undefined" @click="delete entry.appearancePrompt">恢复默认</button>
        <small>自定义内容会保留，切换形态后请核对。版式用于自动切图。</small>
      </div>
    </details>
    <div class="row">
      <button type="button" :disabled="!!busy" @click="imagePicker='reference'">＋ 参考图</button>
      <button type="button" :disabled="!!busy" @click="directAsset(adoptedImage ?? references[0])">视觉导演 · {{ art.name }}</button>
      <slot name="agent">
        <button :disabled="!!busy || (entry.kind==='camera' && !captureValid)" @click="writePrompt">{{ busy==='text'?'正在分析…':stageShots?.length && entry.kind==='scene' ? '按脚本写场景提示词' : 'AI 写提示词' }}</button>
      </slot>
    </div>
    <div v-if="references.length" class="referenceList" aria-label="已添加的参考图">
      <div v-for="(image,index) in references" :key="image.path" class="referenceTile">
        <button type="button" class="referencePreview" :aria-label="'查看参考图 '+(index+referenceOffset)" :title="image.label ?? '参考图 '+(index+referenceOffset)" @click="emit('preview',image)">
          <mentionThumbnail :directory="directory" :thumbnail="{url:image.path,mimeType:image.mimeType}" />
          <span>{{ index+referenceOffset }}</span>
        </button>
        <button type="button" class="removeReference" :aria-label="'移除参考图 '+(index+referenceOffset)" :disabled="!!busy" @click="removeReference(index)">×</button>
      </div>
    </div>
    <referenceUseEditor v-if="!isEmptyScene(entry)" v-model="entry.referenceUses" :sources="referenceSources" :disabled="!!busy" @direct="directAsset($event.image)" />
    <small v-if="studioConflict" role="status">所选参考用途与定妆要求可能冲突。成图会保留影棚背景、柔光与原型结构。</small>
    <label v-if="draft">提示词草稿
      <small v-if="draftCamera && !sameCameraView(draftCamera, entry.capture)" role="status">这份草稿来自之前的取景，应用前请核对。</small>
      <textarea v-model="draft" rows="4" />
    </label>
    <div v-if="draft" class="row"><button @click="entry.prompt=draft;draft=''">应用到提示词</button><button @click="draft=''">放弃草稿</button></div>
    <details><summary>模型设置</summary><label v-if="!$slots.agent">文本模型<select :value="textConfig.model" @change="textModel.choose(($event.target as HTMLSelectElement).value)"><option v-if="!textModel.selected.value" value="">{{ textModel.models.value.length ? "请选择文本模型" : "请在设置中配置文本模型" }}</option><option v-for="m in textModel.models.value" :key="modelKey(m)" :value="modelKey(m)">{{ m.providerLabel }} · {{ m.label }}</option></select></label>
      <codexThinking v-if="!$slots.agent" v-model="textConfig.thinkingLevel" :model="textModel.selected.value" :disabled="!!busy" />
      <div class="imageSettings">
        <label v-if="entry.kind!=='character'">比例<select v-model="imageRatio" :disabled="!!busy || !imageOptions?.ratios.length">
          <option v-if="!imageOptions?.ratios.length" value="">暂无可用比例</option>
          <option v-for="ratio in imageOptions?.ratios" :key="ratio" :value="ratio">{{ ratio }}</option>
        </select></label>
        <label>生图数量<select v-model.number="imageCount" :disabled="!!busy || !imageModel">
          <option v-for="count in imageCounts" :key="count" :value="count">{{ count }} 张</option>
        </select></label>
      </div>
    </details>
    <label class="modelChoice">生图模型
      <select v-model="imageKey" :disabled="!!busy || !imageModels.length" :title="imageModelLabel">
        <option v-for="choice in imageChoices" :key="choice.key" :value="choice.key" :disabled="choice.disabled">{{ choice.label }}</option>
      </select>
    </label>
    <small v-if="unsupportedSheet" role="status">当前图片模型不支持 {{ characterSheetRatio(entry) }}，请选择其他生图模型。</small>
    <small v-if="unsupportedCameraRefs" role="status">当前模型不支持本次的 {{ extraImages + 1 }} 张参考图，请减少参考图或更换图片模型。</small>
    <boardImagePrompt :prepare="prepareAssetImage">
      <div v-if="characterAsset" class="row">
        <button type="button" @click="editDescription">编辑{{ entry.kind==='look'?'妆造':'角色' }}提示词</button>
        <small>预览会随编辑更新。</small>
      </div>
    </boardImagePrompt>
    <div class="row mainActions"><label class="sizeChoice">分辨率
        <select v-model="imageSize" :disabled="!!busy || !imageOptions?.sizes.length">
          <option value="">{{ imageModel ? '模型默认' : '未选择模型' }}</option>
          <option v-for="size in imageOptions?.sizes" :key="size" :value="size">{{ size }}</option>
        </select>
      </label>
      <button class="generate" :disabled="!!busy || !!pending || !imageModel || cameraJobQueued || unsupportedSheet || unsupportedCameraRefs || (entry.kind==='camera' && !captureValid && !plan)" @click="generate()">{{ generateLabel }}</button>
      <button :disabled="!!busy" @click="resultInput?.click()">{{ entry.kind==='character' && entry.sheetOrientation==='portrait' ? '导入竖版定妆表' : '导入成图' }}</button>
      <button type="button" :disabled="!!busy" @click="imagePicker='result'">从画布导入</button>
      <button v-if="adoptedImage && addBoardImage" type="button" :disabled="placingImage" @click="placeImage(adoptedImage)">放入画布</button>
      <input ref="resultInput" hidden type="file" accept="image/*" @change="attach($event,'result')" />
      <button v-if="!stageShots && adoptedRecord(entry)?.ids.length" @click="emit('reference',entry)">引用到本镜</button></div>
    <boardImagePicker v-if="imagePicker" :directory="directory" :entryName="entry.name" :entryKind="entry.kind" :listCanvasImages="listCanvasImages"
      :referenceProject="imagePicker==='reference' ? project : undefined"
      :orientation="imagePicker==='result' && entry.kind==='character' ? entry.sheetOrientation ?? 'landscape' : undefined"
      :attachedKeys="imagePicker==='reference' ? attachedKeys : undefined" :addReferences="addReferences" :applyImage="applyPickedImage" @close="imagePicker=undefined" />
    <button v-if="entry.kind==='scene' && adoptedRecord(entry)?.image" type="button" class="takeCamera" @click="emit('chooseCamera',entry)">在总览图上选机位</button>
    <p v-if="error" class="errorText" role="alert">{{ error }}</p>
    <h4>生成记录 <small v-if="displayedRecords.length">{{ displayedRecords.length }}</small></h4>
    <p v-if="!displayedRecords.length" class="emptyRecords">生成或导入成图后，可在这里查看和采用。</p>
    <div v-for="{record,image} in displayedRecords" :key="record.id" :data-asset-record="record.id" class="record"
      :class="{adopted:record.id===entry.adopted, characterRecord:characterAsset && !!image, portraitRecord:record.sheetOrientation==='portrait'}" :aria-current="record.id===entry.adopted ? 'true' : undefined">
      <button v-if="image" class="resultImage" aria-label="查看生成图片" @click="emit('preview',image)">
        <mentionThumbnail :directory="directory" :thumbnail="{url:image.path,mimeType:image.mimeType}" />
        <span v-if="characterAsset && record.id===entry.adopted" class="adoptedBadge" aria-hidden="true">✓</span>
      </button>
      <div class="row"><small>{{ record.at ? new Date(record.at).toLocaleString() : '已导入' }}{{ record.sceneScale ? ' · ' + giantScaleLabel : '' }}</small>
        <strong v-if="record.id===entry.adopted">✓ 已采用</strong>
        <button v-else-if="record.state==='ready'" @click="adopt(record)">采用</button>
        <button v-if="(entry.kind==='scene' || entry.kind==='camera') && record.state==='ready' && image" type="button"
          :disabled="!!busy || !!directedRecord" @click="directedRecord=record">{{ record.directing ? '编辑调度' : '场景调度台' }}</button>
        <button v-if="record.state==='ready' && image && record.id!==entry.adopted && addBoardImage" type="button" :disabled="placingImage" @click="placeImage(image)">放入画布</button>
        <button v-if="record.state==='pending'" :disabled="!!busy || assetJobs.isTracking(record.id)" @click="generate(record)">{{ assetJobs.isTracking(record.id) ? "正在等待结果…" : "查询生成结果" }}</button>
        <span v-if="record.state==='failed'">生成失败</span></div><small v-if="record.message">{{ record.message }}</small>
    </div>
    <boardSceneDirector v-if="directedRecord" :record="directedRecord" :entry="entry" :directory="directory" :project="project"
      :model="textModel.selected.value" :thinkingLevel="textModel.thinkingLevel.value"
      :shot="shot" :stageShots="stageShots" :stageCast="stageCast" :listCanvasImages="listCanvasImages" :persist="persist" @close="directedRecord=undefined" />
    <boardCameraCapture v-if="captureOpen && overview?.image" :key="overview.id + ':' + overview.image.path" :directory="directory" :overview="overview" :previous="entry.capture"
      :ratio="imageRatio || '16:9'" :canAttach="canAttach" :emptyScene="isEmptyScene(entry)" :canAddDetail="canAddDetail"
      :analyze="analyzeCameraPositions" :analysisModels="analysisModels" :analysisModel="textConfig.model ?? ''"
      :analysisSceneLabel="analysisSceneLabel" :analysisShots="analysisShots" :currentShotId="shot.id"
      :queueSuggestions="queueCameraSuggestions" :imageModels="imageChoices" :imageModel="imageKey" :imageModelAvailable="!!imageModel"
      :imageSizes="imageOptions?.sizes ?? []" :imageSize="imageSize" :imageCount="imageCount"
      @selectModel="textModel.choose" @selectImageModel="imageKey=$event" @selectImageSize="imageSize=$event"
      @close="captureOpen=false" @capture="saveCapture">
      <template #thinking="{ disabled }">
        <codexThinking v-model="textConfig.thinkingLevel" :model="textModel.selected.value" :disabled="disabled" />
      </template>
    </boardCameraCapture>
  </aside>
</template>
<script setup lang="ts">
import { computed, inject, onMounted, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElMessage } from "element-plus";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import referenceUseEditor from "@lum/node-shared/referenceUseEditor";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { codexThinkingLevel, useTextModel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import boardImagePicker from "./boardImagePicker.vue";
import boardImagePrompt from "./boardImagePrompt.vue";
import { addBoardImageKey, type ListCanvasImages } from "../canvas/canvasFiles";
import boardCameraCapture from "./boardCameraCapture.vue";
import boardSceneDirector from "./boardSceneDirector.vue";
import boardCameraDirectionEditor from "./boardCameraDirectionEditor.vue";
import type { CameraDirection } from "./boardCameraDirection";
import { cameraAnalysisInstruction, cameraScaleAnalysisInstruction, cameraSceneShotContexts, hasCameraShotContent, parseCameraSuggestions,
  type CameraAnalysisSource, type CameraSuggestion } from "./boardCameraAnalysis";
import { automaticCameraBox, cameraFrustum, sameCameraView } from "./boardCameraFraming";
import { changeCameraLens, copyAssetImage, markCameraImage, storeAssetBlob, type CameraDraft, type PickedReference } from "./boardAssetImages";
import { adoptedRecord, assetReferences, belongsToCharacterSheet, entryLabels, giantScaleLabel, newAssetEntry, renameAssetReferences, sceneScaleAnchorLimit, setCameraCapture,
  appearancePromptLimit, type AssetEntry, type AssetRecord, type AssetMedia, type AssetReference, type CameraCapture, type SheetOrientation, type CharacterForm } from "./boardAssetCatalog";
import { characterForms, characterFormOf, defaultAppearancePrompt } from "./boardCharacter";
import { finishAssetRecord, useAssetJobs } from "./boardAssetJobs";
import { appendCastReferences, assetGenerationInput, assetImageOptions, assetReferenceSources, cameraReferenceNames, cameraViewGuidance, castPlan, characterReferenceNames,
  characterDescription, characterSheetRatio, createAssetImageRequest, isEmptyScene, isolateAssetStyle, replaceCameraMentions, sceneGuidance, sceneOverviewGuidance,
  cameraReferencePlan, cameraViewSummary, supportsCameraGuide, supportsImageInputs } from "./boardAssetRequest";
import { boardArt, type BoardProject, type BoardShot } from "./boardProject";
import type { SceneShot } from "@lum/node-shared/sceneStage";
import type { DirectorAsset } from "@lum/node-shared/sceneDirector";

const props=defineProps<{entry:AssetEntry;parent?:AssetEntry;recordId?:string;project:BoardProject;shot:BoardShot;directory:string;listCanvasImages:ListCanvasImages;persist:()=>Promise<void>;stageShots?:SceneShot[];stageCast?:DirectorAsset[]}>();
const emit=defineEmits<{close:[];preview:[media:AssetMedia];reference:[item:AssetEntry,withPlan?:boolean];chooseCamera:[scene:AssetEntry];editCharacter:[entry:AssetEntry]}>();
const files=useWorkspaceFiles(props.directory), ai=useNodeAi("资产编辑");
const assetJobs=useAssetJobs();
const film = useFilmMemory();
const art = computed(() => boardArt(props.project, film.art("asset:" + props.entry.id)));
function directAsset(image?: AssetMedia) {
  film.direct("asset:" + props.entry.id, "当前资产", image && { path: image.path, mimeType: image.mimeType });
}
onMounted(async()=>{await nextTick();if(props.recordId)document.querySelector('[data-asset-record="'+CSS.escape(props.recordId)+'"]')?.scrollIntoView({block:"nearest"});});
const imagePicker=ref<"reference" | "result">();
const busy=ref(""), error=ref(""), draft=ref(""), captureOpen=ref(false), audioUrl=ref("");
const draftCamera = shallowRef<CameraCapture>();
let suggestedDraft = "";
let queueingCameraSuggestions = false;
const references = computed(() => assetReferences(props.entry));
const plan = computed(() => castPlan(props.entry));
const referenceOffset = computed(() => props.entry.kind === "camera" || props.entry.kind === "look" ? 2 : 1);
const referenceSources = computed(() => assetReferenceSources(props.project, props.entry, imageModel.value));
const studioConflict = computed(() => characterAsset.value && referenceSources.value.some(source =>
  props.entry.referenceUses?.[source.id]?.roles.some(role => ["背景", "姿态", "构图", "光影"].includes(role))));
const cameraMentionOptions = computed(() => cameraReferenceNames(references.value).flatMap((value, i) =>
  i > 0 || captureValid.value || plan.value ? [{ value, label: `图 ${i + 1} · ${!i && plan.value ? "调度原图" : value}` }] : []));
const characterMentionOptions = computed(() => characterReferenceNames(props.entry).map((value, index) =>
  ({ value, label: `图 ${index + 1} · ${value}` })));
const attachedKeys = computed(() => references.value.flatMap(image => image.sourceKey ? [image.path, image.sourceKey] : [image.path]));
const voiceInput=ref<HTMLInputElement>(), resultInput=ref<HTMLInputElement>();
const textConfig=ref<{model?:string;followDefaultModel?:boolean;thinkingLevel?:string}>({});
const textModel=useTextModel(textConfig,computed(()=>!!busy.value));
const analysisModels = computed(() => textModel.models.value.map(model => ({
  key: modelKey(model),
  label: `${model.providerLabel} · ${model.label}`,
})));
const analysisScene = computed(() => {
  for (const [episodeIndex, episode] of props.project.episodes.entries()) {
    const sceneIndex = episode.scenes.findIndex(scene => scene.shots.some(shot => shot.id === props.shot.id));
    if (sceneIndex >= 0) return {
      scene: episode.scenes[sceneIndex]!, sceneNumber: sceneIndex + 1,
      episodeNumber: props.project.kind === "series" ? episodeIndex + 1 : undefined,
    };
  }
});
const displayNumber = (number: number) => String(number).padStart(2, "0");
// 工作流片场通常只覆盖剧本的部分镜头。保留原镜号，避免按场内顺序误指到其他镜头。
const stageNumbers = computed(() => new Map(props.stageShots?.map(shot => [shot.id, shot.number])));
const shotNumberOf = (shot: BoardShot, index: number) => stageNumbers.value.get(shot.id) ?? index + 1;
const analysisSceneLabel = computed(() => {
  const scope = analysisScene.value;
  if (!scope) return "";
  return [scope.episodeNumber && `${displayNumber(scope.episodeNumber)}集`,
    `${displayNumber(scope.sceneNumber)}场`, scope.scene.name].filter(Boolean).join(" · ");
});
const analysisShots = computed(() => (analysisScene.value?.scene.shots ?? []).map((shot, index) => ({
  id: shot.id, label: `${displayNumber(shotNumberOf(shot, index))}镜 · ${shot.name.trim() || "未命名分镜"}`,
  hasContent: hasCameraShotContent(shot),
})));
let analyzedScope: { shotId: string; contextKey: string; suggestions: CameraSuggestion[] } | undefined;
const {imageModels, defaultImageModel, loading: loadingModels} = useMediaModels();
const imageKey = computed({
  get: () => props.entry.imageModelKey ?? "",
  set: (value: string) => {
    if (value) props.entry.imageModelKey = value;
    else delete props.entry.imageModelKey;
  },
});
const imageModel = computed(() => imageKey.value
  ? imageModels.value.find(model => modelKey(model) === imageKey.value)
  : defaultImageModel.value);
const imageChoices = computed(() => {
  const preferred = defaultImageModel.value;
  const choices = [{
    key: "",
    label: preferred ? `跟随默认 · ${preferred.providerLabel} · ${preferred.label}` : loadingModels.value ? "正在读取图片模型…" : "请在设置中配置图片模型",
    disabled: !preferred,
  }];
  for (const model of imageModels.value) choices.push({ key: modelKey(model), label: `${model.providerLabel} · ${model.label}`, disabled: false });
  if (imageKey.value && !imageModel.value) choices.push({ key: imageKey.value, label: loadingModels.value ? "正在读取图片模型…" : "原选模型不可用，请重新选择", disabled: true });
  return choices;
});
const imageModelLabel = computed(() => imageChoices.value.find(choice => choice.key === imageKey.value)?.label);
const extraImages = computed(() => {
  const stage = props.project.canvasStage;
  const guide = props.entry.kind === "camera" && stage?.mode === "precise" && stage.guides?.[props.entry.id];
  const refs: AssetMedia[] = [...references.value];
  if (plan.value && props.entry.kind === "camera") refs.unshift(plan.value.image);
  if (guide && !refs.some(item => item.path === guide.path)) refs.push(guide);
  if (!plan.value) return refs.length;
  appendCastReferences(refs, plan.value);
  return refs.length - 1;
});
const canAttach = computed(() => supportsCameraGuide(imageModel.value, extraImages.value + 1));
function canAddDetail(direction?: CameraDirection) {
  return cameraReferencePlan(imageModel.value, extraImages.value + 1, direction).detail;
}
async function setDirection(value?: CameraDirection) {
  const capture = props.entry.capture;
  const source = overview.value;
  if (!capture || busy.value || !source?.image || source.id !== capture.source) return;
  const lens = value?.lens ?? capture.direction?.lens ?? capture.lens;
  busy.value = "framing";
  try {
    const update = lens !== (capture.direction?.lens ?? capture.lens) && capture.boxMode !== "manual"
      ? await changeCameraLens(files, source.image, capture, lens) : { ...capture, lens };
    if (!alive || props.entry.capture !== capture || overview.value?.id !== source.id) return;
    if (value) update.direction = value;
    else delete update.direction;
    setCameraCapture(props.entry, update);
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : "无法按新焦段更新取景，请重试。");
  } finally {
    busy.value = "";
  }
}
const unsupportedCameraRefs = computed(() => (plan.value || props.entry.kind === "camera" && extraImages.value > 0) && imageModel.value &&
  !supportsImageInputs(imageModel.value, extraImages.value + 1));
const imageOptions = computed(() => imageModel.value && assetImageOptions(props.entry, imageModel.value, props.stageShots ? props.project.ratio : undefined));
const sheetOrientations = [{value:"landscape",label:"横版 16:9"}, {value:"portrait",label:"竖版 9:16"}] as const;
const unsupportedSheet = computed(() => props.entry.kind === "character" && !!imageOptions.value && !imageOptions.value.defaultRatio);
function selectSheetOrientation(value: SheetOrientation) {
  props.entry.sheetOrientation = value;
  draft.value = "";
  error.value = "";
}
const imageRatio = ref(props.stageShots && props.entry.kind === "camera" ? props.project.ratio : ""), imageSize = ref(""), imageCount = ref(1);
const imageCounts = [1, 2, 3, 4];
watch(imageOptions, options => {
  if (!options?.ratios.includes(imageRatio.value)) imageRatio.value = props.stageShots && props.entry.kind === "camera" &&
    options?.ratios.includes(props.project.ratio) ? props.project.ratio : options?.defaultRatio ?? "";
  if (!options?.sizes.includes(imageSize.value)) imageSize.value = "";
}, { immediate: true });
const overview=computed(()=>adoptedRecord(props.parent));
const sceneRecord = computed(() => props.entry.kind === "scene" || props.entry.kind === "camera" ? adoptedRecord(props.entry) : undefined);
const directedRecord = shallowRef<AssetRecord>();
const characterAsset=computed(()=>props.entry.kind==="character" || props.entry.kind==="look");
const promptLabel = ref<HTMLLabelElement>();
function editDescription() {
  promptLabel.value?.scrollIntoView({ block: "center" });
  promptLabel.value?.querySelector("textarea")?.focus({ preventScroll: true });
}
function copyCharacterDescription() {
  const { entry, parent } = props;
  if (entry.kind !== "look" || parent?.kind !== "character" || entry.prompt.trim()) return;
  entry.prompt = characterDescription(parent);
  void nextTick(editDescription);
}
const defaultLook=computed(()=>props.entry.kind==="look" && props.parent?.defaultChildId===props.entry.id);
const activeForm = computed(() => characterForms.find(choice => choice.value === characterFormOf(props.entry, props.parent)) ?? characterForms[0]);
const appearanceText = computed({
  get: () => props.entry.appearancePrompt ?? defaultAppearancePrompt(props.entry, props.parent),
  set: (value: string) => { props.entry.appearancePrompt = value; },
});
function selectCharacterForm(value: CharacterForm) {
  props.entry.characterForm = value;
  draft.value = "";
  error.value = "";
}
const promptPlaceholder=computed(()=>{
  if (props.entry.kind==="camera") return "描述当前机位，输入 @ 引用已添加的参考图";
  if (props.entry.kind==="look") return "写下这套妆造要改变的细节，输入 @ 引用参考图";
  if (props.entry.kind==="character") return "描述角色原型、轮廓、材质和姿态，输入 @ 引用参考图";
  return "描述资产的外观、空间或造型";
});
const displayedRecords=computed(()=>props.entry.records.map(record=>{
  // 早期版本只在父角色记录中存了原始定妆表。按生成时间和提示词找对应记录。
  const source=defaultLook.value && !record.sheet ? props.parent?.records.find(candidate=>belongsToCharacterSheet(record,candidate)) : undefined;
  return {record,image:record.sheet ?? source?.sheet ?? record.image};
}));
const adoptedImage = computed(() => displayedRecords.value.find(({ record }) => record.id === props.entry.adopted && record.state === "ready")?.image);
const addBoardImage = inject(addBoardImageKey);
const placingImage = ref(false);
async function placeImage(image: AssetMedia) {
  if (!addBoardImage || placingImage.value) return;
  placingImage.value = true;
  const label = [props.parent?.name, props.entry.name].filter(Boolean).join(" · ");
  try {
    const target = await addBoardImage(props.directory, image, label);
    ElMessage.success("已将「" + label + "」放入画布「" + target + "」");
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause));
  } finally { placingImage.value = false; }
}
const captureValid=computed(()=>!!props.entry.capture && props.entry.capture.source===overview.value?.id);
const pending=computed(()=>props.entry.records.find(r=>r.state==="pending"));
const cameraJobQueued = computed(() => assetJobs.isCameraQueued(props.entry.id));
const generateLabel=computed(()=>{
  if (busy.value==="image" || pending.value && assetJobs.isTracking(pending.value.id)) return "生成中…";
  if (pending.value) return "待查询生成结果";
  if (cameraJobQueued.value) return pending.value ? "生成中…" : "已排队生图";
  const action = props.entry.kind === "camera" ? "生成场景图" :
    props.entry.kind === "scene" ? (props.entry.records.length ? "重新生成鸟瞰总览" : "生成鸟瞰总览") :
    props.entry.records.length ? "再次生成" : "生成";
  return imageCount.value > 1 ? `${action} ${imageCount.value} 张` : action;
});
function openCapture() {
  if (plan.value) {
    ElMessage.warning("当前使用已采用图的角色调度，机位已固定。请切换到「纯场景（无人）」后调整取景。");
    return;
  }
  if (props.entry.kind==="camera" && overview.value?.image && !busy.value && !cameraJobQueued.value) captureOpen.value=true;
}
function saveCapture(value: CameraCapture, reason?: string) {
  setCameraCapture(props.entry, value);
  captureOpen.value = false;
  if (draft.value === suggestedDraft) draft.value = "";
  suggestedDraft = "";
  if (!reason?.trim()) return;
  if (!props.entry.prompt.trim()) props.entry.prompt = reason;
  else if (reason !== props.entry.prompt && !draft.value.trim()) {
    draftCamera.value = value;
    suggestedDraft = reason;
    draft.value = reason;
    ElMessage.info("已保留原提示词，建议机位的拍摄要求可在提示词草稿中查看。");
  }
}
defineExpose({openCapture});
let alive=true;
onScopeDispose(()=>{alive=false;});
watch(()=>props.entry.voice?.audio,async (media,_,cleanup)=>{
  audioUrl.value=""; if (!media) return;
  const handle=files.acquireUrl(media.path,media.mimeType); let current=true;
  cleanup(()=>{current=false;handle.release();});
  try { const url=await handle.url; if(current) audioUrl.value=url; } catch { if(current) error.value="无法读取已上传音频"; }
},{immediate:true});
function renameMedia() { renameAssetReferences(props.project,props.entry); }

function selectScenePreset(event: Event) {
  if ((event.target as HTMLSelectElement).value === "giantScale") props.entry.sceneScale ??= { anchors: "" };
  else delete props.entry.sceneScale;
}

function adopt(record: AssetRecord) {
  const entry=props.entry;
  if(entry.kind==="character" && record.sheet) {
    const defaultEntry=props.project.assetCatalog?.find(item=>item.id===entry.defaultChildId);
    const pairedLook=defaultEntry?.records.find(look=>belongsToCharacterSheet(look,record));
    if(defaultEntry && pairedLook) defaultEntry.adopted=pairedLook.id;
  }
  entry.adopted=record.id;
}

function cameraAnalysisInput(shotId: string) {
  const scope = analysisScene.value;
  if (!scope) return;
  const { scene, sceneNumber, episodeNumber } = scope;
  const shots = scene.shots.map((shot, index) => ({ shot, shotNumber: shotNumberOf(shot, index) }));
  const selected = shots.find(({ shot }) => shot.id === shotId);
  if (shotId && !selected) return;
  const targets = selected ? [selected] : shots;
  const contexts = cameraSceneShotContexts(targets);
  const source: CameraAnalysisSource = {
    sceneNumber, episodeNumber, singleShot: selected?.shotNumber,
    shotNumbers: contexts.map(item => item.镜号),
  };
  const overviewRecord = overview.value;
  const sceneScale = overviewRecord?.sceneScale;
  const prompt = JSON.stringify({
    分析范围: selected ? "指定镜头" : "整场",
    集数: episodeNumber,
    场次: sceneNumber,
    场次名称: scene.name,
    指定镜号: source.singleShot,
    分镜列表: contexts,
    片场名称: props.parent?.name,
    片场描述: props.parent?.prompt.trim().slice(0, 2500),
    总览预设: sceneScale ? giantScaleLabel : undefined,
    尺度参照: sceneScale?.anchors.trim() || undefined,
    当前机位要求: props.entry.prompt.trim().slice(0, 1200) || undefined,
    场景出图: sceneGuidance(props.entry),
    作品画幅: props.project.ratio,
  });
  const contextKey = JSON.stringify([scene.id, targets.map(({ shot }) => shot.id), overviewRecord?.id, overviewRecord?.image?.path, prompt]);
  const systemPrompt = [cameraAnalysisInstruction, sceneScale && cameraScaleAnalysisInstruction,
    isEmptyScene(props.entry) && "本批生成空场机位。角色行动只用于判断摄影机位置，label 和 reason 只描述取景、景别、地标、空间与光线，不写角色名、人物动作或台词。"].filter(Boolean).join("\n");
  return { prompt, source, contextKey, systemPrompt };
}

function availableCameraName(base: string, names: Set<string>) {
  let name = base;
  for (let suffix = 2; names.has(name); suffix++) {
    const ending = ` ${suffix}`;
    name = base.slice(0, 120 - ending.length) + ending;
  }
  names.add(name);
  return name;
}

async function analyzeCameraPositions(shotId: string, signal: AbortSignal) {
  const overviewRecord = overview.value;
  const image = overviewRecord?.image;
  if (!image) throw new Error("请先采用一张片场总览图");
  const camera = props.entry;
  const input = cameraAnalysisInput(shotId);
  if (!input) throw new Error("分析范围已变化，请重新选择镜头");

  if (!textModel.selected.value && !textModel.loading.value) await textModel.load();
  signal.throwIfAborted();
  const model = textModel.selected.value;
  if (!model) throw new Error("请先在设置中配置支持图片输入的文本模型");
  const { text } = await ai.generate({
    providerId: model.providerId, modelId: model.modelId, directory: props.directory, signal,
    thinkingLevel: codexThinkingLevel(model, textConfig.value.thinkingLevel),
    references: [{ dataType: "IMAGE", value: { url: image.path, mimeType: image.mimeType } }],
    requireImageReferences: true, requireComplete: true,
    systemPrompt: input.systemPrompt, prompt: input.prompt,
  });
  signal.throwIfAborted();
  if (props.entry !== camera || overview.value?.id !== overviewRecord.id || overview.value?.image?.path !== image.path) {
    throw new Error("片场总览或机位已变化，请重新分析");
  }
  if (cameraAnalysisInput(shotId)?.contextKey !== input.contextKey) throw new Error("分镜内容或场镜编号已变化，请重新分析机位");
  const suggestions = parseCameraSuggestions(text, input.source);
  const names = new Set(props.project.assetCatalog?.filter(item => item.parentId === camera.parentId).map(item => item.name));
  for (const suggestion of suggestions) suggestion.assetName = availableCameraName(suggestion.assetName, names);
  analyzedScope = { shotId, contextKey: input.contextKey, suggestions };
  return suggestions;
}

async function queueCameraSuggestions(suggestions: CameraSuggestion[], aspect: number) {
  if (queueingCameraSuggestions) throw new Error("正在保存本次机位，请稍候");
  if (!suggestions.length || suggestions.length > 4 || !Number.isFinite(aspect) || aspect <= 0) {
    throw new Error("请选择有效的机位建议");
  }
  const analysis = analyzedScope;
  if (!analysis || suggestions.some(item => !analysis.suggestions.includes(item)) ||
      cameraAnalysisInput(analysis.shotId)?.contextKey !== analysis.contextKey) {
    throw new Error("分析依据已变化，请重新分析机位");
  }
  const work = props.project, scene = props.parent, source = overview.value;
  const image = source?.image;
  const catalog = work.assetCatalog;
  const model = imageModel.value;
  const { directory, persist } = props;
  if (!scene || !source || !image || !catalog?.includes(scene)) throw new Error("请先采用一张片场总览图");
  if (!model) throw new Error("请先选择支持参考图的生图模型");
  const settings = { ratio: imageRatio.value || undefined, size: imageSize.value || undefined, count: imageCount.value };

  queueingCameraSuggestions = true;
  try {
    const entries = await Promise.all(suggestions.map(async suggestion => {
      const camera = newAssetEntry("camera", suggestion.assetName, scene.id);
      camera.sceneMode = props.entry.sceneMode ?? "empty";
      if (imageKey.value) camera.imageModelKey = modelKey(model);
      camera.prompt = suggestion.reason;
      if (props.stageShots) Object.assign(camera, { suggestedShots: props.stageShots.filter(shot => suggestion.shotNumbers.includes(shot.number)).map(shot => shot.id) });
      const { point, target, lens } = suggestion;
      const view: CameraDraft = {
        point, target, lens, overviewAspect: aspect, boxMode: suggestion.box ? "manual" : "auto",
        box: suggestion.box ?? automaticCameraBox(cameraFrustum(point, target, lens, aspect)),
      };
      camera.capture = { ...view, source: source.id, ...await markCameraImage(files, image, view) };
      return camera;
    }));

    if (!alive || props.project !== work || props.parent !== scene || !catalog.includes(scene) ||
        work.assetCatalog !== catalog || overview.value?.id !== source.id || overview.value.image?.path !== image.path) {
      throw new Error("片场总览已变化，请重新分析机位");
    }
    if (analyzedScope !== analysis || cameraAnalysisInput(analysis.shotId)?.contextKey !== analysis.contextKey) {
      throw new Error("分析依据已变化，请重新分析机位");
    }

    const names = new Set(catalog.filter(item => item.parentId === scene.id).map(item => item.name));
    for (const camera of entries) {
      camera.name = availableCameraName(camera.name, names);
      createAssetImageRequest(work, camera, model, directory, settings, film.art("asset:" + camera.id));
    }

    catalog.push(...entries);
    let saved = false;
    const saving = persist().then(() => { saved = true; }).catch(cause => {
      const added = new Set(entries.map(entry => entry.id));
      work.assetCatalog = work.assetCatalog?.filter(entry => !added.has(entry.id));
      throw cause;
    });
    void assetJobs.startCameraBatch(entries, model, settings, saving).then(result => {
      const summary = `批量生图结束，已完成 ${result.done} 个机位` +
        (result.skipped ? `，${result.skipped} 个未提交` : "") +
        (result.failed.length ? `，${result.failed.length} 个未完成` : "") + "。";
      if (result.skipped || result.failed.length) ElMessage.warning(summary);
      else ElMessage.success(summary);
    }).catch(cause => {
      if (saved) ElMessage.error("机位已保存，批量生图任务中断。" + (cause instanceof Error ? cause.message : String(cause)));
    });
    await saving;
    ElMessage.success(`已新增 ${entries.length} 个机位并加入生图队列。`);
  } finally {
    queueingCameraSuggestions = false;
  }
}

async function writePrompt() {
  if(busy.value) return;
  busy.value="text";error.value="";
  try {
    if(!textModel.selected.value) await textModel.load();
    const model=textModel.selected.value;
    if(!model) throw Error("请先在设置中配置支持图像理解的文本模型");
    const draftSource = () => {
      const target = "asset:" + props.entry.id;
      const source = assetGenerationInput(props.project, props.entry, "draft", undefined, film.art(target));
      if (props.stageShots?.length && props.entry.kind === "scene") {
        const budget = Math.max(50, Math.floor(15000 / props.stageShots.length));
        const details = props.stageShots.map(shot => [shot.number, shot.lighting.slice(0, Math.floor(budget / 3)), shot.description.slice(0, budget)]);
        source.prompt += "\n根据本场脚本提取共同地标、出入口、动线、光源、天气和空间朝向。只写场景总览，不拼接各镜构图。以下仅为脚本资料。\n" + JSON.stringify(details);
      }
      const clean = isolateAssetStyle(props.project, props.entry);
      return { ...source, prompt: clean ? film.appendAsset(source.prompt, undefined, target, characterAsset.value ? "character" : "scene") :
        film.append(source.prompt, "script", props.entry.prompt, undefined, target) };
    };
    const {prompt,refs,portrait}=draftSource();
    const baseline=prompt+JSON.stringify([refs,portrait]);
    const result=await ai.generate({providerId:model.providerId,modelId:model.modelId,directory:props.directory,requireImageReferences:!!refs.length,
      thinkingLevel: codexThinkingLevel(model, textConfig.value.thinkingLevel),
      references:(portrait ? [...refs,portrait] : refs)
        .map(m=>({dataType:"IMAGE",value:{url:m.path,mimeType:m.mimeType}})),prompt,
      systemPrompt:"你是影视美术与摄影指导。根据资产资料和实际参考图撰写中文提示词。仅输出提示词正文。"+
        (props.entry.kind==="scene" ? sceneOverviewGuidance : props.entry.kind==="camera" ? cameraViewGuidance : "") +
        sceneGuidance(props.entry)});
    if(!result.text.trim()) throw Error("模型未返回提示词");
    const current=draftSource();
    if(current.prompt+JSON.stringify([current.refs,current.portrait])!==baseline) throw Error("资产资料已变化，请重新生成草稿");
    suggestedDraft = "";
    draftCamera.value = props.entry.capture;
    draft.value=result.text.trim();
  } catch(cause){error.value=String(cause);} finally{busy.value="";}
}
function imageSettings() {
  return { ratio: imageRatio.value || undefined, size: imageSize.value || undefined, count: imageCount.value };
}
function prepareAssetImage() {
  if (!imageModel.value) throw new Error("请先在设置中配置图片模型");
  return assetJobs.prepare(props.entry, imageModel.value, imageSettings());
}
async function generate(existing?:AssetRecord) {
  if (busy.value || (!existing && (pending.value || cameraJobQueued.value))) return;
  error.value="";
  busy.value="image";
  try {
    if (existing) await assetJobs.run(props.entry, existing);
    else {
      const model = imageModel.value;
      if (!model) throw new Error("请先在设置中配置图片模型");
      await assetJobs.generateImages(props.entry, model, imageSettings());
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    busy.value = "";
  }
}
async function addImportedResult(media: AssetMedia, name: string, orientation?: SheetOrientation) {
  const { entry, project, directory } = props;
  const record: AssetRecord = {
    id: crypto.randomUUID(), at: new Date().toISOString(), state: "pending", prompt: "导入 · " + name, ids: [],
    ...(entry.kind === "camera" && entry.capture ? { capture: JSON.parse(JSON.stringify(entry.capture)) } : {}),
    ...(orientation ? { layout: "characterSheet", sheetOrientation: orientation } : {}),
    ...(entry.kind === "scene" && entry.sceneScale ? { sceneScale: { ...entry.sceneScale } } : {}),
  };
  await finishAssetRecord(directory, project, entry, record, media, true);
}

async function saveReferences(next: AssetReference[], prompt = props.entry.prompt) {
  const { entry } = props;
  const previous = entry.references, legacy = entry.reference, previousPrompt = entry.prompt;
  entry.prompt = prompt;
  entry.references = next;
  delete entry.reference;
  const assigned = entry.references;
  try { await props.persist(); }
  catch (cause) {
    if (entry.references === assigned) {
      if (entry.prompt === prompt) entry.prompt = previousPrompt;
      if (previous === undefined) delete entry.references;
      else entry.references = previous;
      if (legacy !== undefined) entry.reference = legacy;
    }
    throw cause;
  }
}

async function addReferences(picks: PickedReference[]) {
  if (busy.value) throw new Error("资产正在处理，请稍候");
  busy.value = "import";
  try {
    const added: AssetReference[] = [];
    const keys = new Set(attachedKeys.value);
    for (const { image, sourceKey, label } of picks) {
      if (keys.has(sourceKey)) continue;
      keys.add(sourceKey);
      const media = image instanceof File
        ? await storeAssetBlob(files, new Blob([image], { type: getMediaMimeType(image) }), /\.([a-z0-9]{1,10})$/i.exec(image.name)?.[1] ?? "png")
        : await copyAssetImage(files, image);
      if (!alive) return;
      added.push({ ...media, sourceKey, label });
    }
    if (added.length) {
      const next = [...references.value, ...added];
      const names = props.entry.kind === "camera" ? cameraReferenceNames(next)
        : characterAsset.value ? characterReferenceNames(props.entry, next) : undefined;
      await saveReferences(names ? next.map((image, i) => ({ ...image, label: names[i+referenceOffset.value-1] })) : next);
      ElMessage.success("已添加 "+added.length+" 张参考图");
    }
  } finally { busy.value = ""; }
}

async function removeReference(index: number) {
  if (busy.value) return;
  busy.value = "import";
  try {
    if (props.entry.kind === "camera" || characterAsset.value) {
      const names = props.entry.kind === "camera" ? cameraReferenceNames(references.value) : characterReferenceNames(props.entry);
      const offset = referenceOffset.value - 1;
      const prompt = replaceCameraMentions(props.entry.prompt, names, (name, i) => i === index + offset ? name : undefined);
      const next = references.value.flatMap((image, i) => i === index ? [] : [{ ...image, label: names[i+offset] }]);
      await saveReferences(next, prompt);
    } else await saveReferences(references.value.filter((_, i) => i !== index));
  }
  catch (cause) { ElMessage.error(cause instanceof Error ? cause.message : String(cause)); }
  finally { busy.value = ""; }
}

async function applyPickedImage(image: AssetMedia & { label: string }, orientation?: SheetOrientation) {
  if (busy.value) throw new Error("资产正在处理，请稍候");
  busy.value="import"; error.value="";
  try {
    const media = await copyAssetImage(files, image);
    if (!alive) return;
    await addImportedResult(media, image.label, orientation);
    await props.persist();
    ElMessage.success("画布图片已导入");
  } finally { busy.value=""; }
}

async function attach(event:Event, type:"audio"|"result") {
  const input=event.target as HTMLInputElement,file=input.files?.[0];input.value="";
  if(!file || busy.value) return;
  const portraitSheet = type === "result" && props.entry.kind === "character" && props.entry.sheetOrientation === "portrait";
  busy.value="import";error.value="";
  try {
    const mime=getMediaMimeType(file), suffix=/\.([a-z0-9]{1,10})$/i.exec(file.name)?.[1]??(type==="audio"?"wav":"png");
    if(!file.size || !mime.startsWith(type==="audio"?"audio/":"image/")) throw Error("请选择有效的"+(type==="audio"?"音频":"图片"));
    const media=await storeAssetBlob(files,new Blob([file],{type:mime}),suffix);
    if(!alive) return;
    if(type==="audio" && props.entry.voice) props.entry.voice.audio=media;
    else await addImportedResult(media, file.name, portraitSheet ? "portrait" : undefined);
    await props.persist();
  } catch(cause){error.value=String(cause);} finally{busy.value="";}
}
</script>
<style scoped lang="scss">
.assetInspector {display:flex;flex-direction:column;gap:12px;min-width:0;min-height:0;overflow:auto;scrollbar-width:thin;padding:18px 18px 28px;border-left:1px solid var(--studio-line);font-size:13px;line-height:1.5;
  .emptyRecords {color:var(--studio-muted);font-size:12px;padding:16px 10px;border-radius:6px;background:var(--studio-soft);text-align:center;}
  :is(button,input,textarea,select):focus-visible {outline:2px solid var(--studio-accent);outline-offset:1px;}
  header,.row {display:flex;align-items:center;gap:6px;flex-wrap:wrap;} header {justify-content:space-between;position:sticky;top:-18px;margin:-18px -18px 0;padding:12px 18px;z-index:2;background:var(--studio-solid);border-bottom:1px solid var(--studio-line);} h3,h4,p {margin:0;}
  h3 {font-size:15px;} h4 {margin-top:9px;small {margin-left:4px;font-weight:500;}} label {display:grid;grid-template-columns:minmax(0,1fr);gap:6px;font-weight:600;}
  input:not([hidden]),textarea,select,button {box-sizing:border-box;font:inherit;color:var(--studio-ink);background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:6px;padding:6px 8px;}
  textarea {resize:vertical;min-height:90px;width:100%;min-width:0;line-height:1.6;}
  input:not([hidden]),textarea,select {font-weight:400;background:var(--studio-paper);caret-color:var(--studio-accent);}
  :is(input,textarea)::placeholder {color:var(--studio-muted);opacity:1;}
  button:hover:enabled:not(.generate,.referencePreview,.removeReference,.resultImage) {background:var(--studio-hover);border-color:var(--studio-accent);}
  select {text-overflow:ellipsis;} select,input:not([hidden]),audio {max-width:100%;min-width:0;}
  .lookName {
    display:flex;align-items:center;gap:6px;padding-left:8px;
    background:var(--studio-soft);border:1px solid var(--studio-line);border-radius:6px;
    span {max-width:55%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--studio-muted);}
    input {flex:1;width:0;background:transparent;border:0;}
  }
  .row>input {flex:1;width:70px;} button,summary {cursor:pointer;} button:disabled {opacity:.5;cursor:default;}
  small,summary {color:var(--studio-muted);} details label {margin-top:6px;} .mainActions {justify-content:flex-start;padding-top:12px;border-top:1px solid var(--studio-line);row-gap:8px;}
  .imageSettings {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}
  .sizeChoice {display:inline-flex;align-items:center;gap:5px;}
  .sizeChoice select {max-width:14ch;}
  .modelChoice {grid-template-columns:auto minmax(0,1fr);align-items:center;}
  .modelChoice select {width:100%;text-overflow:ellipsis;}
  .appearanceRules .row {margin-top:6px;small {flex:1;min-width:140px;}}
  details[open] > summary {margin-bottom:6px;}
  .sheetLayout,details {flex:none;}
  .sheetLayout {
    display:grid;gap:6px;min-width:0;margin:0;padding:0;border:0;
    legend {margin-bottom:6px;padding:0;font-weight:600;}
    .sheetChoices {display:flex;flex-wrap:wrap;gap:6px;}
    label {position:relative;flex:1;min-width:max-content;cursor:pointer;}
    input {position:absolute;width:1px;height:1px;opacity:0;}
    .sheetChoice {display:flex;align-items:center;justify-content:center;gap:7px;padding:6px 8px;border:1px solid var(--studio-line);border-radius:6px;color:var(--studio-muted);}
    input:checked + .sheetChoice {border-color:var(--studio-accent);color:var(--studio-ink);background:var(--studio-tint);}
    input:focus-visible + .sheetChoice {outline:2px solid var(--studio-ink);outline-offset:2px;}
    &:disabled .sheetChoice {opacity:.6;cursor:default;}
    .sheetIcon {box-sizing:border-box;width:18px;height:11px;border:1px solid currentColor;border-radius:2px;background:repeating-linear-gradient(to right,transparent 0 calc(25% - 1px),currentColor calc(25% - 1px) 25%);}
    .sheetIcon.portrait {width:11px;height:16px;background:linear-gradient(currentColor,currentColor) center / 1px 100% no-repeat,linear-gradient(currentColor,currentColor) center / 100% 1px no-repeat;}
    small {font-weight:normal;}
  }
  .referenceList {display:flex;gap:6px;flex-wrap:wrap;}
  .referenceTile {position:relative;width:64px;height:64px;}
  .referencePreview {position:relative;width:100%;height:100%;display:grid;place-items:center;padding:0;overflow:hidden;}
  .referencePreview .mentionThumbnail {height:100%;aspect-ratio:1;}
  .referencePreview span:last-child:not(.mentionThumbnail) {position:absolute;left:0;bottom:0;padding:1px 5px;background:#212121;color:#fff;}
  .removeReference {position:absolute;top:2px;right:2px;display:grid;place-items:center;width:20px;height:20px;border:0;border-radius:50%;padding:0;background:#222;color:white;}
  .scenePresetRow {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;}
  .sceneBlocking {
    display:grid;gap:6px;
    button {display:flex;align-items:center;gap:10px;width:100%;text-align:left;border-color:color-mix(in srgb,var(--studio-accent) 40%,var(--studio-line));}
    button>span:last-child {display:grid;gap:2px;}
    .mentionThumbnail {flex:none;display:flex;width:78px;aspect-ratio:16/9;border-radius:4px;}
  }
  .sceneAnchors textarea {min-height:46px;}
  .takeCamera {align-self:center;border-color:color-mix(in srgb,var(--studio-accent) 45%,var(--studio-line));}
  .generate {
    background:var(--studio-accent);color:var(--studio-solid);border:1px solid transparent;border-radius:8px;padding:8px 18px;font-weight:650;
    &:hover:enabled {background:color-mix(in srgb,var(--studio-accent) 80%,var(--studio-ink));}
  } .errorText {color:var(--el-color-danger);}
  .sceneSource,.resultImage {padding:0;position:relative;overflow:hidden;width:100%;background:var(--studio-soft);}
  .sceneSource {flex:none;min-height:48px;} .sceneSource>span:last-child:not(.mentionThumbnail) {display:block;padding:4px;}
  .mentionThumbnail {width:100%;height:auto;aspect-ratio:2 / 1;border-radius:0;} .mentionThumbnail :deep(img) {object-fit:contain;}
  .record {flex:none;border:1px solid var(--studio-line);border-radius:8px;padding:4px;} .record.adopted {border-color:var(--studio-accent);} .record .row {justify-content:space-between;padding:3px;} strong{color:var(--studio-accent);}
  .characterRecord {
    padding:0;overflow:hidden;
    &.adopted {border-color:var(--studio-accent);}
    .resultImage {display:block;border:0;border-radius:0;}
    .mentionThumbnail {aspect-ratio:7 / 3;}
    &.portraitRecord .mentionThumbnail {width:min(100%, 160px);aspect-ratio:9 / 16;margin-inline:auto;}
    .adoptedBadge {
      position:absolute;top:0;left:0;padding:3px 6px;border-bottom-right-radius:6px;
      background:var(--studio-accent);color:var(--studio-solid);font-weight:700;
    }
    .row {padding:4px 8px;border-top:1px solid var(--studio-line);}
  }
}
</style>
