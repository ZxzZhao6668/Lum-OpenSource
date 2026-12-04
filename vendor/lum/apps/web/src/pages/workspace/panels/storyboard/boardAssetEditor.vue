<template>
  <aside class="assetInspector" aria-label="资产编辑栏">
    <header><h3>{{ defaultLook ? '默认妆造' : '编辑'+entryLabels[entry.kind] }}</h3><button aria-label="收起编辑栏" @click="emit('close')">›</button></header>
    <template v-if="entry.kind === 'camera'">
      <label>AI 片场取景</label>
      <button class="sceneSource" :disabled="!overview?.image" @click="captureOpen=true">
        <mentionThumbnail v-if="overview?.image" :directory="directory" :thumbnail="{url:captureValid && entry.capture ? entry.capture.marked.path : overview.image.path,mimeType:captureValid ? 'image/png' : overview.image.mimeType}" />
        <span>{{ overview?.image ? '打开 AI 片场取景' : '先在片场总览中采用一张图片' }}</span>
      </button>
      <small v-if="entry.capture">{{ captureValid ? entry.capture.lens+' mm · 已保存取景' : '片场总览已换版，请重新确认取景。' }}</small>
      <small v-if="overview?.sceneScale">总览预设 · {{ giantScaleLabel }}</small>
    </template>
    <small v-if="entry.kind==='character'">角色类型　虚拟角色</small>
    <label>{{ entry.kind==='character'?'姓名':entryLabels[entry.kind]+'名称' }}
      <span v-if="defaultLook" class="lookName">
        <span :title="parent?.name">{{ parent?.name }} ·</span>
        <input v-model="entry.name" maxlength="120" @change="renameMedia" />
      </span>
      <input v-else v-model="entry.name" maxlength="120" @change="renameMedia" />
    </label>
    <template v-if="entry.voice">
      <label>角色音色</label><div class="row"><select v-model="entry.voice.sex" aria-label="性别"><option>男</option><option>女</option></select>
        <select v-model="entry.voice.age" aria-label="年龄段"><option v-for="age in ['儿童','少年','青年','中年','老年']" :key="age">{{ age }}</option></select>
        <input v-model="entry.voice.tone" aria-label="音色" placeholder="音色" maxlength="100" />
        <button @click="voiceInput?.click()">上传音频</button></div>
      <input ref="voiceInput" hidden type="file" accept="audio/*" @change="attach($event,'audio')" />
      <audio v-if="audioUrl" :src="audioUrl" controls preload="metadata" />
    </template>
    <small v-if="entry.kind==='look'">沿用{{ parent?.name }}的相貌、身高和音色，以纯白底和柔光生成正面、侧面、背面三视图。</small>
    <fieldset v-else-if="entry.kind==='character'" class="sheetLayout" :disabled="!!busy">
      <legend>角色资产图版式</legend>
      <div class="sheetChoices">
        <label v-for="choice in sheetOrientations" :key="choice.value">
          <input type="radio" :name="'sheetOrientation-'+entry.id" :value="choice.value"
            :checked="(entry.sheetOrientation ?? 'landscape')===choice.value" @change="selectSheetOrientation(choice.value)" />
          <span class="sheetChoice"><i class="sheetIcon" :class="choice.value" aria-hidden="true"></i>{{ choice.label }}</span>
        </label>
      </div>
      <small>{{ entry.sheetOrientation==='portrait' ? '灰底四格 · 上排正脸、侧脸近景，下排正面、背面全身' : '白底四栏 · 正脸近景和正、侧、背全身' }}</small>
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
          placeholder="城门前的守卫、主塔脚下的山脊" />
        <small>随新生成或导入的总览保存，机位沿用已采用总览的参照。</small>
      </label>
    </template>
    <label>{{ entry.kind==='look'?'妆造提示词':'提示词' }}<textarea v-model="entry.prompt" rows="5" :placeholder="promptPlaceholder" /></label>
    <div class="row">
      <template v-if="entry.kind!=='camera'"><button @click="refInput?.click()">＋ 参考图</button>
        <input ref="refInput" hidden type="file" accept="image/*" @change="attach($event,'reference')" />
        <button v-if="entry.reference" @click="emit('preview',entry.reference)">查看参考图</button>
        <button v-if="entry.reference" @click="delete entry.reference" aria-label="移除参考图">×</button></template>
      <slot name="agent">
        <button :disabled="!!busy || (entry.kind==='camera' && !captureValid)" @click="writePrompt">{{ busy==='text'?'正在分析…':'AI 写提示词' }}</button>
      </slot>
    </div>
    <label v-if="draft">提示词草稿<textarea v-model="draft" rows="4" /></label>
    <div v-if="draft" class="row"><button @click="entry.prompt=draft;draft=''">应用到提示词</button><button @click="draft=''">放弃草稿</button></div>
    <details><summary>模型设置</summary><label v-if="!$slots.agent">文本模型<select :value="textConfig.model" @change="textModel.choose(($event.target as HTMLSelectElement).value)"><option v-if="!textModel.models.value.length" value="">请在设置中配置文本模型</option><option v-for="m in textModel.models.value" :key="modelKey(m)" :value="modelKey(m)">{{ m.providerLabel }} · {{ m.label }}</option></select></label>
      <label>图片模型<select v-model="imageKey" :disabled="!!busy">
        <option v-if="!imageModels.length" value="">请在设置中配置图片模型</option>
        <option v-for="m in imageModels" :key="modelKey(m)" :value="modelKey(m)">{{ m.providerLabel }} · {{ m.label }}</option>
      </select></label>
      <div class="imageSettings" :class="{characterSettings:entry.kind==='character'}">
        <label v-if="entry.kind!=='character'">比例<select v-model="imageRatio" :disabled="!!busy || !imageOptions?.ratios.length">
          <option v-if="!imageOptions?.ratios.length" value="">暂无可用比例</option>
          <option v-for="ratio in imageOptions?.ratios" :key="ratio" :value="ratio">{{ ratio }}</option>
        </select></label>
        <label>分辨率<select v-model="imageSize" :disabled="!!busy || !imageOptions?.sizes.length">
          <option value="">模型默认</option>
          <option v-for="size in imageOptions?.sizes" :key="size" :value="size">{{ size }}</option>
        </select></label>
        <label>生图数量<select v-model.number="imageCount" :disabled="!!busy || !imageModel">
          <option v-for="count in imageCounts" :key="count" :value="count">{{ count }} 张</option>
        </select></label>
      </div>
    </details>
    <small v-if="unsupportedSheet" role="status">当前图片模型不支持 {{ characterSheetRatio(entry) }}，请在模型设置里更换。</small>
    <div class="row mainActions"><button class="generate" :disabled="!!busy || !!pending || cameraJobQueued || unsupportedSheet || (entry.kind==='camera' && !captureValid)" @click="generate()">{{ generateLabel }}</button>
      <button :disabled="!!busy" @click="resultInput?.click()">{{ entry.kind==='character' && entry.sheetOrientation==='portrait' ? '导入竖版定妆表' : '导入成图' }}</button>
      <input ref="resultInput" hidden type="file" accept="image/*" @change="attach($event,'result')" />
      <button v-if="adoptedRecord(entry)?.ids.length" @click="emit('reference',entry)">引用到本镜</button></div>
    <button v-if="entry.kind==='scene' && adoptedRecord(entry)?.image" type="button" class="takeCamera" @click="emit('chooseCamera',entry)">在总览图上选机位</button>
    <p v-if="error" class="errorText" role="alert">{{ error }}</p>
    <h4>生成记录</h4>
    <div v-for="{record,image} in displayedRecords" :key="record.id" :data-asset-record="record.id" class="record"
      :class="{adopted:record.id===entry.adopted, characterRecord:characterAsset && !!image, portraitRecord:record.sheetOrientation==='portrait'}" :aria-current="record.id===entry.adopted ? 'true' : undefined">
      <button v-if="image" class="resultImage" aria-label="查看生成图片" @click="emit('preview',image)">
        <mentionThumbnail :directory="directory" :thumbnail="{url:image.path,mimeType:image.mimeType}" />
        <span v-if="characterAsset && record.id===entry.adopted" class="adoptedBadge" aria-hidden="true">✓</span>
      </button>
      <div class="row"><small>{{ record.at ? new Date(record.at).toLocaleString() : '已导入' }}{{ record.sceneScale ? ' · ' + giantScaleLabel : '' }}</small>
        <strong v-if="record.id===entry.adopted">✓ 已采用</strong>
        <button v-else-if="record.state==='ready'" @click="adopt(record)">采用</button>
        <button v-if="record.state==='pending'" :disabled="!!busy" @click="generate(record)">查询生成结果</button>
        <span v-if="record.state==='failed'">生成失败</span></div><small v-if="record.message">{{ record.message }}</small>
    </div>
    <boardCameraCapture v-if="captureOpen && overview?.image" :key="overview.id + ':' + overview.image.path" :directory="directory" :overview="overview" :previous="entry.capture"
      :analyze="analyzeCameraPositions" :analysisModels="analysisModels" :analysisModel="textConfig.model ?? ''"
      :analysisSceneLabel="analysisSceneLabel" :analysisShots="analysisShots" :currentShotId="shot.id"
      :queueSuggestions="queueCameraSuggestions" :imageModels="cameraImageModels" :imageModel="imageKey"
      :imageSizes="imageOptions?.sizes ?? []" :imageSize="imageSize" :imageCount="imageCount"
      @selectModel="textModel.choose" @selectImageModel="imageKey=$event" @selectImageSize="imageSize=$event"
      @close="captureOpen=false" @capture="value=>{entry.capture=value;captureOpen=false;draft='';}" />
  </aside>
</template>
<script setup lang="ts">
import { computed, onMounted, nextTick, onScopeDispose, ref, watch } from "vue";
import { ElMessage } from "element-plus";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { useTextModel } from "@lum/node-shared/useTextModel";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import boardCameraCapture from "./boardCameraCapture.vue";
import { cameraAnalysisInstruction, cameraScaleAnalysisInstruction, cameraSceneShotContexts, hasCameraShotContent, parseCameraSuggestions,
  type CameraAnalysisSource, type CameraSuggestion } from "./boardCameraAnalysis";
import { automaticCameraBox, cameraFrustum } from "./boardCameraFraming";
import { markCameraImage, storeAssetBlob, type CameraDraft } from "./boardAssetImages";
import { adoptedRecord, belongsToCharacterSheet, entryLabels, giantScaleLabel, newAssetEntry, renameAssetReferences, sceneScaleAnchorLimit,
  type AssetEntry, type AssetRecord, type AssetMedia, type SheetOrientation } from "./boardAssetCatalog";
import { finishAssetRecord, useAssetJobs } from "./boardAssetJobs";
import { assetGenerationInput, assetImageOptions, cameraViewGuidance, characterSheetRatio, createAssetImageRequest, sceneOverviewGuidance } from "./boardAssetRequest";
import type { BoardProject, BoardShot } from "./boardProject";

const props=defineProps<{entry:AssetEntry;parent?:AssetEntry;recordId?:string;project:BoardProject;shot:BoardShot;directory:string;persist:()=>Promise<void>}>();
const emit=defineEmits<{close:[];preview:[media:AssetMedia];reference:[item:AssetEntry];chooseCamera:[scene:AssetEntry]}>();
const files=useWorkspaceFiles(props.directory), ai=useNodeAi();
const assetJobs=useAssetJobs();
onMounted(async()=>{await nextTick();if(props.recordId)document.querySelector('[data-asset-record="'+CSS.escape(props.recordId)+'"]')?.scrollIntoView({block:"nearest"});});
const busy=ref(""), error=ref(""), draft=ref(""), captureOpen=ref(false), audioUrl=ref("");
let queueingCameraSuggestions = false;
const refInput=ref<HTMLInputElement>(), voiceInput=ref<HTMLInputElement>(), resultInput=ref<HTMLInputElement>();
const textConfig=ref<{model?:string;followDefaultModel?:boolean}>({});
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
const analysisSceneLabel = computed(() => {
  const scope = analysisScene.value;
  if (!scope) return "";
  return [scope.episodeNumber && `${displayNumber(scope.episodeNumber)}集`,
    `${displayNumber(scope.sceneNumber)}场`, scope.scene.name].filter(Boolean).join(" · ");
});
const analysisShots = computed(() => (analysisScene.value?.scene.shots ?? []).map((shot, index) => ({
  id: shot.id, label: `${displayNumber(index + 1)}镜 · ${shot.name.trim() || "未命名分镜"}`,
  hasContent: hasCameraShotContent(shot),
})));
let analyzedScope: { shotId: string; contextKey: string; suggestions: CameraSuggestion[] } | undefined;
const {imageModels,defaultImageModel}=useMediaModels(), imageKey=ref("");
const imageModel=computed(()=>imageModels.value.find(m=>modelKey(m)===imageKey.value));
const cameraImageModels = computed(() => imageModels.value.map(model => ({
  key: modelKey(model),
  label: `${model.providerLabel} · ${model.label}`,
})));
const imageOptions = computed(() => imageModel.value && assetImageOptions(props.entry, imageModel.value));
const sheetOrientations = [{value:"landscape",label:"横版 16:9"}, {value:"portrait",label:"竖版 9:16"}] as const;
const unsupportedSheet = computed(() => props.entry.kind === "character" && !!imageOptions.value && !imageOptions.value.defaultRatio);
function selectSheetOrientation(value: SheetOrientation) {
  props.entry.sheetOrientation = value;
  draft.value = "";
  error.value = "";
}
const imageRatio = ref(""), imageSize = ref(""), imageCount = ref(1);
const imageCounts = [1, 2, 3, 4];
watch(imageModels,()=>{if (!imageModel.value) imageKey.value=defaultImageModel.value?modelKey(defaultImageModel.value):"";},{immediate:true});
watch(imageOptions, options => {
  if (!options?.ratios.includes(imageRatio.value)) imageRatio.value = options?.defaultRatio ?? "";
  if (!options?.sizes.includes(imageSize.value)) imageSize.value = "";
}, { immediate: true });
const overview=computed(()=>adoptedRecord(props.parent));
const characterAsset=computed(()=>props.entry.kind==="character" || props.entry.kind==="look");
const defaultLook=computed(()=>props.entry.kind==="look" && props.parent?.defaultChildId===props.entry.id);
const promptPlaceholder=computed(()=>{
  if (props.entry.kind==="camera") return "描述当前机位，也可根据取景生成草稿";
  if (defaultLook.value) return adoptedRecord(props.entry)?.prompt || props.parent?.prompt || "描述妆造的服装、发型和配饰";
  return "描述资产的外观、空间或造型";
});
const displayedRecords=computed(()=>props.entry.records.map(record=>{
  // 早期版本只在父角色记录中存了原始定妆表。按生成时间和提示词找对应记录。
  const source=defaultLook.value && !record.sheet ? props.parent?.records.find(candidate=>belongsToCharacterSheet(record,candidate)) : undefined;
  return {record,image:record.sheet ?? source?.sheet ?? record.image};
}));
const captureValid=computed(()=>!!props.entry.capture && props.entry.capture.source===overview.value?.id);
const pending=computed(()=>props.entry.records.find(r=>r.state==="pending"));
const cameraJobQueued = computed(() => assetJobs.isCameraQueued(props.entry.id));
const generateLabel=computed(()=>{
  if (busy.value==="image") return "生成中…";
  if (cameraJobQueued.value) return pending.value ? "生成中…" : "已排队生图";
  const action = props.entry.kind === "camera" ? "生成场景图" :
    props.entry.kind === "scene" ? (props.entry.records.length ? "重新生成鸟瞰总览" : "生成鸟瞰总览") :
    props.entry.records.length ? "再次生成" : "生成";
  return imageCount.value > 1 ? `${action} ${imageCount.value} 张` : action;
});
function openCapture() {
  if (props.entry.kind==="camera" && overview.value?.image) captureOpen.value=true;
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
  const shots = scene.shots.map((shot, index) => ({ shot, shotNumber: index + 1 }));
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
    作品画幅: props.project.ratio,
  });
  const contextKey = JSON.stringify([scene.id, targets.map(({ shot }) => shot.id), overviewRecord?.id, overviewRecord?.image?.path, prompt]);
  const systemPrompt = sceneScale ? [cameraAnalysisInstruction, cameraScaleAnalysisInstruction].join("\n") : cameraAnalysisInstruction;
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
      camera.prompt = suggestion.reason;
      const { point, target, lens } = suggestion;
      const view: CameraDraft = {
        point, target, lens,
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
      createAssetImageRequest(work, camera, model, directory, settings);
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
    const {prompt,refs,portrait}=assetGenerationInput(props.project,props.entry);
    const baseline=prompt+JSON.stringify([refs,portrait]);
    const result=await ai.generate({providerId:model.providerId,modelId:model.modelId,directory:props.directory,requireImageReferences:!!refs.length,
      references:(portrait ? [...refs,portrait] : refs)
        .map(m=>({dataType:"IMAGE",value:{url:m.path,mimeType:m.mimeType}})),prompt,
      systemPrompt:"你是影视美术与摄影指导。根据资产资料和实际参考图撰写中文提示词。仅输出提示词正文。"+
        (props.entry.kind==="scene" ? sceneOverviewGuidance : props.entry.kind==="camera" ? cameraViewGuidance : "")});
    if(!result.text.trim()) throw Error("模型未返回提示词");
    const current=assetGenerationInput(props.project,props.entry);
    if(current.prompt+JSON.stringify([current.refs,current.portrait])!==baseline) throw Error("资产资料已变化，请重新生成草稿");
    draft.value=result.text.trim();
  } catch(cause){error.value=String(cause);} finally{busy.value="";}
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
      await assetJobs.generateImages(props.entry, model, {
        ratio: imageRatio.value || undefined, size: imageSize.value || undefined, count: imageCount.value,
      });
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    busy.value = "";
  }
}
async function attach(event:Event, type:"audio"|"reference"|"result") {
  const input=event.target as HTMLInputElement,file=input.files?.[0];input.value="";
  if(!file || busy.value) return;
  const { sceneScale } = props.entry;
  const scaleSnapshot = type === "result" && props.entry.kind === "scene" && sceneScale ? { ...sceneScale } : undefined;
  const portraitSheet = type === "result" && props.entry.kind === "character" && props.entry.sheetOrientation === "portrait";
  busy.value="import";error.value="";
  try {
    const mime=getMediaMimeType(file), suffix=/\.([a-z0-9]{1,10})$/i.exec(file.name)?.[1]??(type==="audio"?"wav":"png");
    if(!file.size || !mime.startsWith(type==="audio"?"audio/":"image/")) throw Error("请选择有效的"+(type==="audio"?"音频":"图片"));
    const media=await storeAssetBlob(files,new Blob([file],{type:mime}),suffix);
    if(!alive) return;
    if(type==="audio" && props.entry.voice) props.entry.voice.audio=media;
    else if(type==="reference") props.entry.reference=media;
    else {
      const r:AssetRecord={id:crypto.randomUUID(),at:new Date().toISOString(),state:"pending",prompt:"导入 · "+file.name,ids:[],
        ...(portraitSheet ? {layout:"characterSheet" as const,sheetOrientation:"portrait" as const} : {}),
        ...(scaleSnapshot ? { sceneScale: scaleSnapshot } : {})};
      await finishAssetRecord(props.directory,props.project,props.entry,r,media,true);
    }
    await props.persist();
  } catch(cause){error.value=String(cause);} finally{busy.value="";}
}
</script>
<style scoped lang="scss">
.assetInspector {display:flex;flex-direction:column;gap:9px;overflow:auto;padding:18px 18px 28px;border-left:1px solid var(--lum-glass-line);font-size:12px;
  header,.row {display:flex;align-items:center;gap:6px;flex-wrap:wrap;} header {justify-content:space-between;} h3,h4,p {margin:0;}
  h3 {font-size:15px;} h4 {margin-top:9px;} label {display:grid;gap:6px;font-weight:600;}
  input:not([hidden]),textarea,select,button {box-sizing:border-box;font:inherit;color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:6px;padding:6px 8px;}
  textarea {resize:vertical;min-height:80px;} select,input:not([hidden]),audio {max-width:100%;min-width:0;}
  .lookName {
    display:flex;align-items:center;gap:6px;padding-left:8px;
    background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:6px;
    span {max-width:55%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--lum-muted);}
    input {flex:1;width:0;background:transparent;border:0;}
  }
  .row>input {flex:1;width:70px;} button,summary {cursor:pointer;} button:disabled {opacity:.5;cursor:default;}
  small,summary {color:var(--lum-muted);} details label {margin-top:6px;} .mainActions {justify-content:center;}
  .imageSettings {display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;}
  .imageSettings.characterSettings {grid-template-columns:repeat(2,minmax(0,1fr));}
  .sheetLayout {
    display:grid;gap:6px;min-width:0;margin:0;padding:0;border:0;
    legend {margin-bottom:6px;padding:0;font-weight:600;}
    .sheetChoices {display:flex;flex-wrap:wrap;gap:6px;}
    label {position:relative;flex:1;min-width:max-content;cursor:pointer;}
    input {position:absolute;width:1px;height:1px;opacity:0;}
    .sheetChoice {display:flex;align-items:center;justify-content:center;gap:7px;padding:6px 8px;border:1px solid var(--lum-glass-line);border-radius:6px;color:var(--lum-muted);}
    input:checked + .sheetChoice {border-color:#a1ce6c;color:var(--lum-text);background:color-mix(in srgb,#b7e96e 10%,var(--lum-glass-input));}
    input:focus-visible + .sheetChoice {outline:2px solid var(--lum-text);outline-offset:2px;}
    &:disabled .sheetChoice {opacity:.6;cursor:default;}
    .sheetIcon {box-sizing:border-box;width:18px;height:11px;border:1px solid currentColor;border-radius:2px;background:repeating-linear-gradient(to right,transparent 0 calc(25% - 1px),currentColor calc(25% - 1px) 25%);}
    .sheetIcon.portrait {width:11px;height:16px;background:linear-gradient(currentColor,currentColor) center / 1px 100% no-repeat,linear-gradient(currentColor,currentColor) center / 100% 1px no-repeat;}
    small {font-weight:normal;}
  }
  .scenePresetRow {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;}
  .sceneAnchors textarea {min-height:46px;}
  .takeCamera {align-self:center;border-color:color-mix(in srgb,#b7ed64 45%,var(--lum-glass-line));}
  .generate {background:#b7ed64;color:#18200e;border-radius:18px;padding:7px 18px;font-weight:650;} .errorText {color:var(--el-color-danger);}
  .sceneSource,.resultImage {padding:0;position:relative;overflow:hidden;width:100%;background:var(--lum-canvas);}
  .sceneSource {flex:none;min-height:48px;} .sceneSource>span:last-child:not(.mentionThumbnail) {display:block;padding:4px;}
  .mentionThumbnail {width:100%;height:auto;aspect-ratio:2 / 1;border-radius:0;} .mentionThumbnail :deep(img) {object-fit:contain;}
  .record {flex:none;border:1px solid var(--lum-glass-line);border-radius:8px;padding:4px;} .record.adopted {border-color:#9bce57;} .record .row {justify-content:space-between;padding:3px;} strong{color:var(--lum-link);}
  .characterRecord {
    padding:0;overflow:hidden;
    &.adopted {border-color:#a1da57;}
    .resultImage {display:block;border:0;border-radius:0;}
    .mentionThumbnail {aspect-ratio:7 / 3;}
    &.portraitRecord .mentionThumbnail {width:min(100%, 160px);aspect-ratio:9 / 16;margin-inline:auto;}
    .adoptedBadge {
      position:absolute;top:0;left:0;padding:3px 6px;border-bottom-right-radius:6px;
      background:#a1da57;color:#18200e;font-weight:700;
    }
    .row {padding:4px 8px;border-top:1px solid var(--lum-glass-line);}
  }
}
</style>
