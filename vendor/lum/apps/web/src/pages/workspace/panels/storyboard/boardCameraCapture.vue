<template>
  <el-dialog :modelValue="true" title="AI 片场取景" width="min(1056px, 96vw)" appendToBody @close="emit('close')" :closeOnClickModal="false">
    <div class="cameraCapture">
      <div class="mapArea">
        <div v-if="url" ref="surface" class="imageSurface" :class="{cameraDrag:gesture?.action==='move'}"
          tabindex="0" role="group" aria-label="片场取景图" :aria-describedby="hintId"
          aria-description="按 Enter 开始或锁定朝向。方向键微调，锁定后按住 Shift 加方向键调整范围。"
          @pointerdown="start" @pointermove="move" @pointerup="finish" @pointercancel="cancel" @keydown="keyboard">
          <img ref="overviewImage" :src="url" alt="片场总览" draggable="false" @load="readAspect" />
          <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            <polygon v-if="frustum" :points="frustum.map(p=>p.map(n=>n*1000).join(',')).join(' ')" />
            <line v-if="target" :x1="point[0]*1000" :y1="point[1]*1000" :x2="target[0]*1000" :y2="target[1]*1000" />
            <rect v-if="visibleBox" :class="{ conflict:boxConflict }" :x="visibleBox[0]*1000" :y="visibleBox[1]*1000" :width="visibleBox[2]*1000" :height="visibleBox[3]*1000" />
          </svg>
          <button type="button" class="cameraAnchor positionAnchor" data-anchor="camera" :style="anchorStyle(point)"
            :aria-pressed="rotating" aria-label="相机位置" title="拖动移动，单击旋转" @click="toggleFromKeyboard">
            <icon-camera :size="16" aria-hidden="true" />
          </button>
          <button v-if="target" type="button" class="cameraAnchor aimAnchor" data-anchor="target" :style="anchorStyle(target)"
            aria-label="镜头朝向" title="拖动调整方向"><icon-crosshair :size="15" aria-hidden="true" /></button>
        </div>
      </div>
      <div :id="hintId" class="cameraHint">
        <p v-if="view" class="viewSummary">{{ view.boxMode === "auto" ? "自动范围" : "指定范围" }} · {{ cameraViewSummary(view) }}</p>
        <p :class="{ captureError:boxConflict }" aria-live="polite">{{ hint }}</p>
        <button v-if="boxConflict && !gesture && !rotating && boxCenter" type="button" :disabled="busy" @click="setAim(boxCenter)">对准框中心</button>
      </div>
      <details v-show="view && ready && !boxConflict" class="referencePreview" @toggle="previewOpen=($event.target as HTMLDetailsElement).open">
        <summary>预览取景参考 · {{ includeDetail ? '机位定位图和选区细节' : '机位定位图' }}</summary>
        <div class="regions">
          <canvas ref="markedPreview" aria-label="机位定位图"></canvas>
          <canvas v-if="includeDetail" ref="cropPreview" aria-label="选区原图细节"></canvas>
        </div>
      </details>
      <p v-if="error" class="captureError" role="alert">{{ error }}</p>
      <div class="analysisControls">
        <label>分析范围
          <select :value="analysisShotId" :disabled="captureLocked"
            @change="selectedAnalysisShotId=($event.target as HTMLSelectElement).value">
            <option value="">整场 · {{ analysisSceneLabel }}</option>
            <option v-for="shot in analysisShots" :key="shot.id" :value="shot.id">{{ shot.label }}</option>
          </select>
        </label>
        <label>分析模型
          <select :value="analysisModel" :disabled="captureLocked || !analysisModels.length"
            @change="emit('selectModel', ($event.target as HTMLSelectElement).value)">
            <option v-if="!analysisModels.length" value="">未配置文本模型</option>
            <option v-else-if="!analysisModel" value="">请选择文本模型</option>
            <option v-for="model in analysisModels" :key="model.key" :value="model.key">{{ model.label }}</option>
          </select>
        </label>
        <slot name="thinking" :disabled="captureLocked" />
        <button type="button" :disabled="!analysis && (!url || !analysisModel || captureLocked)"
          @click="analysis ? stopAnalysis() : analyzeOverview()">{{ analysis ? '停止分析' : 'AI 分析机位' }}</button>
        <span v-if="analysis" class="analysisStatus" role="status">{{ analysisHasContent ? '正在分析分镜与片场总览…' : '正在分析片场总览…' }}</span>
      </div>
      <p v-if="!analysisHasContent" class="analysisStatus">所选范围暂无分镜内容，按片场总览分析</p>
      <p v-if="analysisError" class="captureError" role="alert">{{ analysisError }}</p>
      <section v-if="suggestions.length" class="analysisSuggestions" aria-label="AI 机位建议">
        <ul>
          <li v-for="(suggestion, index) in suggestions" :key="index" :class="{ previewing:activeSuggestion === suggestion }">
            <label class="suggestionOption">
              <input v-model="selectedIndices" type="checkbox" :value="index"
                :aria-label="`选择机位 ${suggestion.assetName}`" :disabled="captureLocked || submittedIndices.includes(index)" />
              <strong>{{ suggestion.assetName }}</strong>
            </label>
            <button type="button" :aria-label="`预览机位 ${suggestion.assetName}`"
              :aria-pressed="activeSuggestion === suggestion" :disabled="busy || !!gesture || queueBusy"
              @click="previewSuggestion(suggestion)">预览</button>
            <small v-if="!suggestion.assetName.startsWith(suggestion.coverageLabel)">{{ suggestion.coverageLabel }}</small>
            <p>{{ suggestion.reason }}</p>
            <small>{{ suggestion.lens }} mm<span v-if="submittedIndices.includes(index)"> · 已入队</span></small>
          </li>
        </ul>
        <div class="analysisControls suggestionActions">
          <label>生图模型
            <select :value="imageModel" :disabled="captureLocked || imageModels.every(model => model.disabled)"
              @change="emit('selectImageModel', ($event.target as HTMLSelectElement).value)">
              <option v-for="model in imageModels" :key="model.key" :value="model.key" :disabled="model.disabled">{{ model.label }}</option>
            </select>
          </label>
          <label>分辨率
            <select :value="imageSize" :disabled="captureLocked || !imageSizes.length"
              @change="emit('selectImageSize', ($event.target as HTMLSelectElement).value)">
              <option value="">模型默认</option>
              <option v-for="size in imageSizes" :key="size" :value="size">{{ size }}</option>
            </select>
          </label>
          <span class="analysisStatus" aria-live="polite">已选 {{ selectedSuggestions.length }} 个机位 · 每机位 {{ imageCount }} 张 · 共 {{ selectedSuggestions.length * imageCount }} 张</span>
          <button type="button" class="confirm" :disabled="captureLocked || !imageReady || !imageModelAvailable || !selectedSuggestions.length"
            @click="submitSuggestions">{{ queueBusy ? '正在新增机位…' : '新增机位并生图' }}</button>
        </div>
        <p v-if="queueError" class="captureError" role="alert">{{ queueError }}</p>
        <p v-else-if="queueStatus" class="analysisStatus" role="status">{{ queueStatus }}</p>
      </section>
      <footer class="captureFooter">
        <div class="captureControls">
          <label>焦段 <select v-model.number="lens" :disabled="busy"><option v-for="mm in cameraLenses" :key="mm" :value="mm">{{ mm }} mm</option></select></label>
          <boardCameraDirectionEditor :modelValue="direction" :lens="lens" :ratio="ratio" :disabled="captureLocked" :canAttach="canAttach" :emptyScene="emptyScene"
            @update:modelValue="applyDirection" />
          <button v-if="manualBox" type="button" :disabled="busy || !!gesture" @click="manualBox=undefined">恢复自动范围</button>
        </div>
        <button type="button" class="confirm" :disabled="!canConfirm" @click="confirm">{{ busy ? '正在保存取景…' : '取景' }}</button>
      </footer>
      <small v-if="direction">画面要求随本次取景保存。批量新增机位各自使用 AI 建议。</small>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, useId, watch } from "vue";
import { IconCamera, IconCrosshair } from "@tabler/icons-vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { cameraRegion, markCameraImage, type CameraDraft } from "./boardAssetImages";
import { cameraViewSummary } from "./boardAssetRequest";
import boardCameraDirectionEditor from "./boardCameraDirectionEditor.vue";
import { cameraLenses, type CameraDirection } from "./boardCameraDirection";
import type { AssetRecord, CameraCapture } from "./boardAssetCatalog";
import type { CameraSuggestion } from "./boardCameraAnalysis";
import { automaticCameraBox, cameraBoxContains, cameraFrustum, cameraRectangle, clampFrameValue, moveCameraFraming, restoredManualCameraBox, usableCameraAim,
  type CameraBox, type CameraPoint } from "./boardCameraFraming";

const props=defineProps<{
  directory:string; overview:AssetRecord; previous?:CameraCapture;
  ratio:string; canAttach:boolean; emptyScene?:boolean; canAddDetail:(direction?:CameraDirection)=>boolean;
  analyze:(shotId:string,signal:AbortSignal)=>Promise<CameraSuggestion[]>;
  analysisModels:{key:string;label:string}[]; analysisModel:string;
  analysisSceneLabel:string; analysisShots:{id:string;label:string;hasContent:boolean}[]; currentShotId:string;
  queueSuggestions:(suggestions:CameraSuggestion[],aspect:number)=>Promise<void>;
  imageModels:{key:string;label:string;disabled:boolean}[]; imageModel:string; imageModelAvailable:boolean; imageSizes:string[]; imageSize:string; imageCount:number;
}>();
const emit=defineEmits<{close:[];capture:[value:CameraCapture, reason?:string];selectModel:[key:string];selectImageModel:[key:string];selectImageSize:[size:string]}>();
const hintId=useId();
const old=props.previous?.source===props.overview.id ? props.previous : undefined;
const baseLens=ref(old?.direction?.lens ?? old?.lens ?? 35);
const direction = ref<CameraDirection | undefined>(old?.direction && { ...old.direction });
const lens = computed({
  get: () => direction.value?.lens ?? baseLens.value,
  set: mm => {
    if (direction.value) direction.value.lens = mm;
    baseLens.value = mm;
  },
});
function applyDirection(value?: CameraDirection) {
  if (value) baseLens.value = value.lens;
  direction.value = value;
}
const point=ref<CameraPoint>(old ? [...old.point] : [.5,.68]);
const target=ref<CameraPoint|undefined>(old && usableCameraAim(old.point,old.target) ? [...old.target] : undefined);
const manualBox=ref<CameraBox>();
const rotating=ref(false), aspect=ref(16/9);
const surface=ref<HTMLDivElement>(), url=ref(""), error=ref(""), busy=ref(false);
const analysis=shallowRef<AbortController>(), suggestions=shallowRef<CameraSuggestion[]>([]), analysisError=ref("");
const selectedAnalysisShotId=ref(props.currentShotId);
const analysisShot=computed(()=>props.analysisShots.find(shot=>shot.id===selectedAnalysisShotId.value));
const analysisShotId=computed(()=>analysisShot.value?.id ?? "");
const analysisHasContent=computed(()=>analysisShot.value?.hasContent ?? props.analysisShots.some(shot=>shot.hasContent));
const selectedIndices=ref<number[]>([]), submittedIndices=ref<number[]>([]);
const queueBusy=ref(false), queueError=ref(""), queueStatus=ref(""), imageReady=ref(false);

type Gesture = {
  action:"move"|"aim"|"range"|"place";
  id:number;
  start:CameraPoint;
  screen:CameraPoint;
  point:CameraPoint;
  target?:CameraPoint;
  box?:CameraBox;
  moved:boolean;
};
const gesture=shallowRef<Gesture>();
const boxDraft=ref<CameraBox>();
const captureLocked=computed(()=>busy.value || !!gesture.value || !!analysis.value || queueBusy.value);
const selectedSuggestions=computed(()=>suggestions.value.filter((_,index)=>selectedIndices.value.includes(index)));
const ready=computed(()=>!rotating.value && usableCameraAim(point.value,target.value));
const frustum=computed(()=>target.value ? cameraFrustum(point.value,target.value,lens.value,aspect.value) : undefined);
const activeSuggestion=computed(()=>ready.value && !gesture.value ? suggestions.value.find(suggestion =>
  suggestion.lens===lens.value && sameMeasurements(point.value,suggestion.point) &&
  sameMeasurements(target.value,suggestion.target) && sameMeasurements(manualBox.value,suggestion.box)) : undefined);
const visibleBox=computed(()=>boxDraft.value ?? manualBox.value ?? (frustum.value && automaticCameraBox(frustum.value)));
const boxConflict=computed(()=>!!target.value && !!visibleBox.value && !cameraBoxContains(visibleBox.value,target.value));
const boxCenter=computed(()=>{
  if (!manualBox.value) return;
  const [x,y,width,height]=manualBox.value;
  const center:CameraPoint=[x+width/2,y+height/2];
  return usableCameraAim(point.value,center) ? center : undefined;
});
const view=computed<CameraDraft|undefined>(()=>imageReady.value && visibleBox.value && target.value ? {
  box:[...visibleBox.value],boxMode:manualBox.value || boxDraft.value ? "manual" : "auto",
  point:[...point.value],target:[...target.value],lens:lens.value,overviewAspect:aspect.value,
  ...(direction.value && {direction:{...direction.value}}),
} : undefined);
const canConfirm=computed(()=>!!view.value && ready.value && !boxConflict.value && !busy.value && !gesture.value && !queueBusy.value);
const previewOpen = ref(false);
const overviewImage = ref<HTMLImageElement>();
const markedPreview = ref<HTMLCanvasElement>(), cropPreview = ref<HTMLCanvasElement>();
const includeDetail = computed(() => props.canAddDetail(direction.value));
watch([view, ready, previewOpen, markedPreview, cropPreview, gesture], () => {
  if (!previewOpen.value || !ready.value || boxConflict.value || gesture.value || !view.value || !overviewImage.value || !markedPreview.value) return;
  cameraRegion(overviewImage.value, view.value, true, markedPreview.value);
  if (cropPreview.value) cameraRegion(overviewImage.value, view.value, false, cropPreview.value);
}, { flush: "post" });
const hint=computed(()=>boxConflict.value ? "目标在取景框外。请将准星移入框内、重画范围，或恢复自动范围。" :
  rotating.value ? "移动鼠标调整镜头朝向，点一下画面锁定。" :
  ready.value ? (manualBox.value ? "指定范围已固定。可拖动准星调整朝向，或重新框选。" : "绿色取景框随焦段和朝向自动调整，也可在图上拖出指定范围。") :
    "拖动相机移动位置，单击相机后移动鼠标调整朝向。默认离地 1.5 米平视，可在拍摄要求中另行指定。");

const files=useWorkspaceFiles(props.directory);
const image=props.overview.image!;
const handle=files.acquireUrl(image.path,image.mimeType);
let alive=true;
void handle.url.then(src=>{if(alive)url.value=src;}).catch(()=>{if(alive)error.value="无法读取片场总览";});
onScopeDispose(()=>{alive=false;stopAnalysis();handle.release();});
watch(analysisShotId,()=>{
  stopAnalysis();
  if (activeSuggestion.value) {
    point.value=old ? [...old.point] : [.5,.68];
    target.value=old && usableCameraAim(old.point,old.target) ? [...old.target] : undefined;
    manualBox.value=restoredManualCameraBox(old,aspect.value);
    lens.value=old?.direction?.lens ?? old?.lens ?? 35;
  }
  analysisError.value="";
  setSuggestions([]);
},{flush:"sync"});

function sameMeasurements(current:readonly number[]|undefined,suggested:readonly number[]|undefined) {
  return current===suggested || (!!current && !!suggested && current.every((value,index)=>value===suggested[index]));
}
function stopAnalysis() {
  analysis.value?.abort();
  analysis.value=undefined;
}
function setSuggestions(result:CameraSuggestion[]) {
  selectedIndices.value=[];
  submittedIndices.value=[];
  queueError.value="";
  queueStatus.value="";
  suggestions.value=result;
}
async function analyzeOverview() {
  if (!url.value || !props.analysisModel || captureLocked.value) return;
  const controller=new AbortController();
  analysis.value=controller;
  analysisError.value="";
  try {
    const result=await props.analyze(analysisShotId.value,controller.signal);
    if (alive && !controller.signal.aborted) setSuggestions(result);
  } catch (cause) {
    if (alive && !controller.signal.aborted) analysisError.value=cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (analysis.value===controller) analysis.value=undefined;
  }
}
function previewSuggestion(suggestion:CameraSuggestion) {
  if (busy.value || gesture.value || queueBusy.value) return;
  point.value=[...suggestion.point];
  target.value=[...suggestion.target];
  manualBox.value=suggestion.box ? [...suggestion.box] : undefined;
  lens.value=suggestion.lens;
  rotating.value=false;
}
async function submitSuggestions() {
  if (captureLocked.value || !imageReady.value || !props.imageModelAvailable || !selectedSuggestions.value.length) return;
  const indices=[...selectedIndices.value];
  const selection=selectedSuggestions.value;
  const source=suggestions.value;
  queueBusy.value=true;
  queueError.value="";
  queueStatus.value="";
  try {
    await props.queueSuggestions(selection,aspect.value);
    if (!alive || suggestions.value!==source) return;
    submittedIndices.value.push(...indices);
    selectedIndices.value=[];
    queueStatus.value=`已将 ${selection.length} 个机位加入生图队列。`;
  } catch (cause) {
    if (alive && suggestions.value===source) queueError.value=cause instanceof Error ? cause.message : String(cause);
  } finally {
    queueBusy.value=false;
  }
}

function readAspect(event:Event) {
  const img=event.target as HTMLImageElement;
  if (img.naturalWidth && img.naturalHeight) {
    aspect.value=img.naturalWidth/img.naturalHeight;
    if (!imageReady.value) manualBox.value=restoredManualCameraBox(old,aspect.value);
    imageReady.value=true;
  }
}
function anchorStyle([x,y]:CameraPoint) {
  return {left:x*100+"%",top:y*100+"%"};
}
function cursor(event:PointerEvent):CameraPoint {
  const rect=surface.value!.getBoundingClientRect();
  return [clampFrameValue((event.clientX-rect.left)/rect.width),clampFrameValue((event.clientY-rect.top)/rect.height)];
}
function setPoint(location:CameraPoint) {
  point.value=[clampFrameValue(location[0],.02,.98),clampFrameValue(location[1],.02,.98)];
}
function setAim(location:CameraPoint) {
  if(!usableCameraAim(point.value,location)) return;
  target.value=location;
}
function toggleRotation() {
  if(!busy.value)rotating.value=!rotating.value;
}
function toggleFromKeyboard(event:MouseEvent) {
  if(event.detail===0)toggleRotation();
}
function start(event:PointerEvent) {
  if(event.button!==0 || !event.isPrimary || busy.value || gesture.value || !surface.value) return;
  const anchor=event.target instanceof Element ? event.target.closest<HTMLButtonElement>(".cameraAnchor") : null;
  const action=anchor?.dataset.anchor==="camera" ? "move" : anchor?.dataset.anchor==="target" || rotating.value ? "aim" : ready.value ? "range" : "place";
  event.preventDefault();
  (anchor ?? surface.value).focus({preventScroll:true});
  gesture.value={action,id:event.pointerId,start:cursor(event),screen:[event.clientX,event.clientY],
    point:point.value,target:target.value,box:manualBox.value,moved:false};
  surface.value.setPointerCapture(event.pointerId);
}
function move(event:PointerEvent) {
  if(busy.value || !surface.value) return;
  const current=gesture.value;
  if(!current) {
    if(rotating.value && event.pointerType!=="touch")setAim(cursor(event));
    return;
  }
  if(current.id!==event.pointerId) return;
  if(!current.moved && Math.hypot(event.clientX-current.screen[0],event.clientY-current.screen[1])<5) return;
  current.moved=true;
  const location=cursor(event);
  if(current.action==="move") {
    const next=moveCameraFraming(current.point,current.target,[location[0]-current.start[0],location[1]-current.start[1]],current.box);
    point.value=next.point;
    target.value=next.target;
    manualBox.value=next.box;
  } else if(current.action==="range") boxDraft.value=cameraRectangle(current.start,location);
  else if(current.action==="place") {
    setPoint(current.start);
    setAim(location);
  } else setAim(location);
}
function finish(event:PointerEvent) {
  const current=gesture.value;
  if(current?.id!==event.pointerId) return;
  move(event);
  if(current.action==="move" && !current.moved)toggleRotation();
  if(current.action==="aim") {
    setAim(cursor(event));
    if(target.value)rotating.value=false;
  }
  if(current.action==="place" && !current.moved) {
    setPoint(cursor(event));
    rotating.value=true;
  }
  if(current.action==="range" && boxDraft.value && boxDraft.value[2]>=.02 && boxDraft.value[3]>=.02) manualBox.value=boxDraft.value;
  boxDraft.value=undefined;
  gesture.value=undefined;
}
function cancel(event:PointerEvent) {
  const current=gesture.value;
  if(current?.id!==event.pointerId) return;
  point.value=current.point;
  target.value=current.target;
  manualBox.value=current.box;
  boxDraft.value=undefined;
  gesture.value=undefined;
}
function keyboard(event:KeyboardEvent) {
  if(busy.value || gesture.value) return;
  if(event.target===surface.value && event.key==="Enter") {
    event.preventDefault();
    toggleRotation();
    return;
  }
  const deltas:Record<string,CameraPoint>={ArrowLeft:[-.02,0],ArrowRight:[.02,0],ArrowUp:[0,-.02],ArrowDown:[0,.02]};
  const delta=deltas[event.key];
  if(!delta) return;
  event.preventDefault();
  if(event.shiftKey && event.target===surface.value && ready.value && frustum.value) {
    const [x,y,width,height]=manualBox.value ?? automaticCameraBox(frustum.value);
    manualBox.value=[x,y,clampFrameValue(width+delta[0],.02,1-x),clampFrameValue(height+delta[1],.02,1-y)];
    return;
  }
  const aim=event.target instanceof HTMLElement && event.target.dataset.anchor==="target";
  if(aim || rotating.value && event.target===surface.value) {
    const origin=target.value ?? point.value;
    setAim([clampFrameValue(origin[0]+delta[0]),clampFrameValue(origin[1]+delta[1])]);
  } else {
    const next=moveCameraFraming(point.value,target.value,delta,manualBox.value);
    point.value=next.point;
    target.value=next.target;
    manualBox.value=next.box;
  }
}
async function confirm() {
  const draft=view.value;
  if(!canConfirm.value || !draft) return;
  const reason=activeSuggestion.value?.reason;
  busy.value=true;
  error.value="";
  try {
    const images=await markCameraImage(files,image,draft);
    if(alive)emit("capture",{...draft,source:props.overview.id,...images},reason);
  } catch(cause) {error.value=cause instanceof Error ? cause.message : String(cause);}
  finally {busy.value=false;}
}
</script>

<style scoped lang="scss">
.cameraCapture {
  display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:max-content;gap:10px;max-height:min(74dvh, calc(100dvh - 120px));overflow:auto;
  .mapArea {display:grid;place-items:center;width:100%;min-height:96px;background:#141618;border-radius:8px;overflow:hidden;}
  .imageSurface {
    position:relative;max-width:100%;overflow:hidden;touch-action:none;cursor:crosshair;user-select:none;
    &.cameraDrag {cursor:grabbing;}
    &:focus-visible {outline:2px solid #b7ed64;outline-offset:-2px;}
    img {display:block;width:auto;height:auto;max-width:100%;max-height:clamp(160px,calc(74dvh - 178px),63dvh);pointer-events:none;}
    svg {position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
    polygon {fill:rgba(175,237,99,.19);stroke:#b7ed64;stroke-width:1.5;vector-effect:non-scaling-stroke;}
    rect {fill:rgba(175,237,99,.12);stroke:#c6f480;stroke-width:2;vector-effect:non-scaling-stroke;}
    rect.conflict {fill:rgb(245 108 108 / 14%);stroke:#ff8888;}
    line {stroke:#ffbf64;stroke-width:2;stroke-dasharray:5 4;vector-effect:non-scaling-stroke;}
  }
  .cameraAnchor {
    position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;
    width:28px;height:28px;padding:0;border-radius:50%;border:1px solid #ffbf64;
    background:rgb(21 23 24 / 88%);color:#fff;box-shadow:0 2px 5px #0008;cursor:grab;
    &:active {cursor:grabbing;}
    &:focus-visible {outline:2px solid #fff;outline-offset:2px;}
    &.aimAnchor {width:24px;height:24px;color:#ffcc80;}
    &.positionAnchor[aria-pressed="true"] {background:#ffbf64;color:#241b0d;}
  }
  .cameraHint,.captureError {margin:0;color:var(--lum-muted);font-size:12px;text-align:center;}
  .cameraHint {
    display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:3px 8px;
    p {margin:0;line-height:1.5;}
    .viewSummary {flex-basis:100%;color:var(--lum-text);font-weight:600;}
    button {padding:2px 5px;border:0;border-radius:4px;background:var(--lum-glass-input);color:var(--lum-text);font:inherit;cursor:pointer;}
  }
  .captureError {color:var(--el-color-danger);}
  .referencePreview {
    font-size:12px;color:var(--lum-muted);
    summary {cursor:pointer;width:fit-content;}
    .regions {display:flex;gap:10px;align-items:center;margin-top:8px;}
    canvas {min-width:0;max-width:100%;flex:1;height:clamp(100px,20dvh,220px);object-fit:contain;border-radius:6px;background:#141618;}
  }
  .captureFooter,.captureControls,.captureControls label,.analysisControls,.analysisControls label {display:flex;align-items:center;gap:8px;}
  .captureFooter {justify-content:space-between;flex-wrap:wrap;}
  .captureControls,.analysisControls {flex-wrap:wrap;color:var(--lum-muted);font-size:12px;}
  .analysisControls label {min-width:0;max-width:100%;white-space:nowrap;}
  .analysisControls select {min-width:0;max-width:min(56vw,300px);text-overflow:ellipsis;}
  .analysisStatus {margin:0;color:var(--lum-muted);font-size:12px;}
  .analysisSuggestions {
    display:grid;gap:8px;
    ul {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,215px),1fr));gap:6px;list-style:none;margin:0;padding:0;}
    li {display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:4px 8px;padding:8px;min-width:0;
      border:1px solid var(--lum-line);border-radius:7px;background:var(--lum-glass-input);font-size:12px;overflow-wrap:anywhere;}
    li.previewing {border-color:#b7ef69;}
    li button {padding:3px 7px;white-space:nowrap;}
    li p,li small {grid-column:1 / -1;margin:0;color:var(--lum-muted);}
    .suggestionOption {display:flex;align-items:flex-start;gap:6px;min-width:0;line-height:1.5;}
    .suggestionOption input {width:16px;height:16px;flex:none;margin:1px 0 0;accent-color:#b7ef69;}
    .suggestionActions .confirm {margin-left:auto;}
    .captureError {text-align:left;}
  }
  .captureFooter button,.captureFooter select,.analysisControls button,.analysisControls select,.analysisSuggestions button {
    background:var(--lum-glass-input);border:1px solid var(--lum-line);color:var(--lum-text);border-radius:7px;padding:6px 10px;cursor:pointer;
  }
  .captureFooter .confirm,.suggestionActions .confirm {min-width:94px;background:#b7ef69;color:#19200e;}
  .captureFooter button:disabled,.analysisControls :is(button,select):disabled,.analysisSuggestions button:disabled {opacity:.45;cursor:default;}
  .analysisControls :is(button,select):focus-visible,.analysisSuggestions :is(button,input):focus-visible {outline:2px solid #b7ef69;outline-offset:2px;}
}
</style>
