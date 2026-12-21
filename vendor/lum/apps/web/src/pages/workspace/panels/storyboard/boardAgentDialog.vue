<template>
  <teleport :to="host ?? 'body'">
    <aside v-if="visible && scope && session" ref="panel" class="boardAgentDialog" :class="{assetAgent:!!host,dragging:!!drag}"
      :style="{translate:position.x+'px '+position.y+'px'}" aria-labelledby="boardAgentTitle" role="dialog" @keydown.esc.stop.prevent="visible=false">
      <header class="agentHeader" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="stopDrag" @pointercancel="stopDrag" @lostpointercapture="stopDrag">
        <h3 id="boardAgentTitle"><icon-sparkles :size="17" aria-hidden="true" /> Lum AI 编剧</h3>
        <div class="headerActions">
          <button type="button" class="clearHistory" :disabled="!!session.working || !session.messages.length || session.confirmClear"
            @click="session.confirmClear=true"><icon-trash :size="14" aria-hidden="true" /> 清空对话</button>
          <button type="button" class="closeAgent" aria-label="关闭 Agent" @click="visible=false"><icon-x :size="16" aria-hidden="true" /></button>
        </div>
      </header>
      <p class="agentScope" aria-live="polite" :title="scope.label">{{ scope.label }}</p>
      <div v-if="session.confirmClear" class="clearNotice">
        <span>清空当前对象的对话？</span>
        <div class="agentActions"><button type="button" @click="confirmClear()">清空</button><button type="button" @click="session.confirmClear=false">取消</button></div>
      </div>
      <projectProgressCard v-if="visibleProgress" :key="visibleProgress.runId" :progress="visibleProgress"
        :active="visibleProgress.steps.some(step => step.status === 'inProgress')"
        :estimateTarget="visibleProgress === currentCrew?.progress ? '审阅稿' : undefined"
        :awaitingConfirmation="visibleProgress === currentCrew?.progress && !!currentCrew.rows.length && visibleProgress.steps.at(-1)?.status === 'pending'" />
      <div ref="history" class="agentHistory">
        <div class="agentLog" role="log" aria-label="当前对象对话">
        <p v-if="!session.messages.length" class="muted">{{ scope.kind === 'shot' ? '直接说你想怎么改，Agent 会处理故事板。' : '可以请 Agent 从全作品提取资产、修改提示词或准备批量生图。' }}</p>
        <p v-for="message in session.messages" :key="message.id" class="agentMessage" :class="{userMessage:message.user}">
          <small>{{ message.user ? '你' : 'Lum Agent' }}</small><span>{{ message.text }}</span>
        </p>
        <p v-if="session.working" class="muted" role="status">{{ session.working }}</p>
        </div>
      <section v-if="currentCrew?.rows.length" class="agentResult" aria-label="剧组建议">
        <strong>{{ currentCrew.sceneName }} · 剧组建议</strong>
        <small class="muted">{{ crewResultLabel(currentCrew) }}</small>
        <div class="agentActions">
          <button type="button" @click="crewReviewKey = currentCrewKey">审阅分镜建议</button>
        </div>
      </section>
      <p v-if="currentCrewKey && crewErrors.get(currentCrewKey)" class="agentError" role="alert">{{ crewErrors.get(currentCrewKey) }}</p>
      <section v-if="session.draft" class="agentResult promptResult" aria-label="提示词草稿">
        <label v-if="session.editingDraft">提示词草稿<textarea v-model="session.draft.text" rows="5" /></label>
        <p v-else class="promptText">{{ session.draft.text }}</p>
        <div v-if="session.conflict" class="agentConflict">
          <strong>目标内容已修改。以下是当前内容</strong>
          <p>{{ session.conflict.current }}</p>
        </div>
        <div class="agentActions">
          <button class="primary" :disabled="!session.draft.text.trim() || !!session.working" @click="applyDraft()">{{ session.conflict ? '确认应用草稿' : '使用提示词' }}</button>
          <button @click="session.editingDraft=!session.editingDraft">{{ session.editingDraft ? '预览' : '编辑' }}</button>
          <button @click="session.draft=undefined;session.conflict=undefined">放弃草稿</button>
        </div>
      </section>
      <section v-if="session.batch" class="agentResult" aria-label="确认批量生成资产">
          <strong>批量生成资产</strong>
          <div class="agentBatchList">
            <label v-for="item in session.batch.items" :key="item.id">
              <input v-model="session.batch.selected" type="checkbox" :value="item.id" :disabled="batch.running.value" />
              <span>{{ entryLabels[item.kind] }} · {{ item.name }}<small v-if="hasReadyAssetImage(item)"> · 已有成图</small></span>
            </label>
          </div>
          <label>图片模型
            <select v-model="imageKey" :disabled="batch.running.value">
              <option v-if="!media.imageModels.value.length" value="">请先配置图片模型</option>
              <option v-for="model in media.imageModels.value" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
            </select>
          </label>
          <div class="agentBatchSettings">
            <label>比例
              <select v-model="session.batch.ratio" :disabled="batch.running.value || !batchOptions.ratios.length">
                <option value="">按资产默认</option>
                <option v-for="ratio in batchOptions.ratios" :key="ratio" :value="ratio">{{ ratio }}</option>
              </select>
            </label>
            <label>分辨率
              <select v-model="session.batch.size" :disabled="batch.running.value || !batchOptions.sizes.length">
                <option value="">模型默认</option>
                <option v-for="size in batchOptions.sizes" :key="size" :value="size">{{ size }}</option>
              </select>
            </label>
            <label>每项生图数量
              <select v-model.number="session.batch.count" :disabled="batch.running.value">
                <option v-for="count in batchImageCounts" :key="count" :value="count">{{ count }} 张</option>
              </select>
            </label>
          </div>
          <small v-if="session.batch.count > 1 && batchOptions.entries.length" class="muted">共 {{ batchOptions.entries.length * session.batch.count }} 张</small>
          <div class="agentActions">
            <button class="primary" :disabled="batch.running.value || !batchImageModel || !batchOptions.entries.length" @click="startBatch()">
              {{ batch.running.value ? '批量生成中…' : '确认生成' }}
            </button>
            <button :disabled="batch.running.value" @click="session.batch=undefined">取消</button>
          </div>
      </section>
      </div>
      <form class="agentComposer" @submit.prevent="send()">
        <p v-if="session.error" class="agentError" role="alert">{{ session.error }}</p>
        <div class="referenceArea">
          <span>参考图</span>
          <div class="referenceList">
            <div v-for="item in session.references" :key="item.preview" class="referenceItem">
              <img :src="item.preview" :alt="item.file.name" />
              <button type="button" :aria-label="'移除参考图 '+item.file.name" :disabled="!!session.working" @click="removeReference(item)">
                <icon-x :size="13" aria-hidden="true" />
              </button>
            </div>
            <button v-if="session.references.length<4" type="button" class="addReference" aria-label="添加参考图" :disabled="!!session.working"
              @click="referenceInput?.click()"><icon-plus :size="23" aria-hidden="true" /></button>
          </div>
          <input ref="referenceInput" type="file" accept="image/jpeg,image/png,image/webp" hidden multiple @change="addReferences" />
        </div>
        <div class="composerBox">
          <textarea ref="composerInput" v-model="session.input" aria-label="发给当前界面的 Agent" rows="3" :maxlength="scriptLimit"
            :placeholder="inputPlaceholder" @keydown.enter="sendOnEnter" />
          <div class="sendActions">
            <select v-if="textModel.models.value.length" v-model="textKey" aria-label="文本模型" :disabled="!!session.working">
              <option value="">跟随总 Agent</option>
              <option v-for="model in textModel.models.value" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
            </select>
            <codexThinking v-model="thinkingLevel" :model="selectedTextModel" :disabled="!!session.working" />
            <small v-if="!selectedTextModel && !textModel.loading.value" class="muted">{{ textModel.models.value.length ? "请选择文本模型" : "请先在设置中配置文本模型" }}</small>
            <button type="submit" class="primary sendButton" aria-label="发送" aria-keyshortcuts="Enter"
              title="回车发送 · Shift+Enter 换行" :disabled="!!session.working || !canSend">
              <icon-arrow-up :size="18" aria-hidden="true" />
            </button>
          </div>
        </div>
      </form>
    </aside>
  </teleport>
  <boardCrewReview v-if="shownCrew" :open="!!crewReviewKey" :sceneName="shownCrew.sceneName"
    :directorNote="shownCrew.draft?.directorNote ?? ''" :rows="shownCrew.rows"
    :applying="crewApplying" :error="crewReviewError" @update:open="closeCrewReview" @apply="applyCrewReview" />
</template>

<script setup lang="ts">
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const film = useFilmMemory();
import { computed, nextTick, onMounted, onScopeDispose, reactive, ref, shallowRef, watch } from "vue";
import { IconArrowUp, IconPlus, IconSparkles, IconTrash, IconX } from "@tabler/icons-vue";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import type { ProjectProgress } from "@lum/server/agent/projectProgress";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import { codexThinkingLevel, useTextModel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import { adoptedRecord, assetReferences, belongsToCharacterSheet, entryLabels, type AssetEntry, type AssetMedia } from "./boardAssetCatalog";
import { useAssetBatch } from "./boardAssetJobs";
import { applyAgentAssets, applyAssetPromptBatch, assetPromptBatchInstruction, assetPromptOptimizationGuidance, extractionInstruction, parseAgentAssets, parseAssetPromptBatch,
  prepareAssetPromptBatch, type AgentAssetDraft, type AgentAssetScope } from "./boardAgentAssets";
import { resolveBoardAgentIntent, type BoardAgentIntent } from "./boardAgentIntent";
import { boardAssetSource, storyText } from "./boardAssetSource";
import { useBoardAgent, type BoardAgentScope } from "./boardAgentContext";
import { boardArt, type BoardProject, type BoardShot } from "./boardProject";
import { parseBoardReply, readFrameFields, updateFrameScript, suspendDirecting, type BoardFrame } from "./boardTimelineModel";
import { agentShotBaseline, agentShotBoundaries, describeStoryboardAgentAssets, prepareAgentScenes, prepareAgentShot,
  storyboardAgentAssets, storyboardAgentInstruction, storyboardDirectionGuidance, storyboardReferenceGuidance, type StoryboardDirection } from "./boardAgentStoryboard";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { applyStoryboardOperations, prepareStoryboardOperations, storyboardOperationContext, storyboardOperationInstruction } from "./boardAgentOperations";
import { storeAssetBlob } from "./boardAssetImages";
import { assetGenerationInput, assetImageOptions, assetScaleGuidance, cameraViewGuidance, isolateAssetStyle, sceneGuidance, sceneOverviewGuidance } from "./boardAssetRequest";
import { assetStyleText } from "@lum/node-shared/artStyle";
import { characterSheetGuidance } from "./boardCharacter";
import projectProgressCard from "@/components/agent/conversation/projectProgressCard.vue";
import boardCrewReview from "./boardCrewReview.vue";
import { runBoardCrew, type BoardCrewRole } from "./boardCrewWorkflow";
import { applyCrewSelection, boardCrewStorage, crewFingerprint, crewRows, crewSource, type CrewRecord } from "./boardCrewSession";

const props = defineProps<{project:BoardProject;directory:string;persist:()=>Promise<void>;getTextModel?:()=>string|undefined}>();
const emit = defineEmits<{ selectShot: [episodeId: string, shotId: string] }>();
const { visible, scope, host, trigger } = useBoardAgent();
const batch = useAssetBatch();
const nodeAi = useNodeAi("故事板助手"), media = useMediaModels();
function cleanAssetContext(work: BoardProject, target?: string) {
  if (target === "assets") return true;
  const entry = target?.startsWith("asset:") && work.assetCatalog?.find(asset => asset.id === target.slice(6));
  return !!entry && isolateAssetStyle(work, entry);
}
function agentStyle(work: BoardProject, target?: string) {
  const art = boardArt(work, film.art(target));
  const style = art.prompt || art.name || "";
  return cleanAssetContext(work, target) ? assetStyleText(style) : style;
}
const ai = {
  generate(request: Parameters<typeof nodeAi.generate>[0], target?: string) {
    const prompt = cleanAssetContext(props.project, target) ? request.prompt :
      film.append(request.prompt, "script", undefined, undefined, target);
    return nodeAi.generate({ ...request, prompt });
  },
};
const files = useWorkspaceFiles(props.directory);
const crewStorage = boardCrewStorage(files, props.project.id);
const imageKey = ref("");
watch(media.imageModels, models => {
  if (!models.some(model => modelKey(model) === imageKey.value)) {
    imageKey.value = media.defaultImageModel.value ? modelKey(media.defaultImageModel.value) : "";
  }
});

type AgentDraft = {text:string;baseline:string;frameId?:string};
type AssetWorkSource = NonNullable<ReturnType<typeof boardAssetSource>>;
type ComposerImage = {file:File;preview:string;media?:AssetMedia};
type Session = {
  messages:{id:string;text:string;user:boolean}[];
  input:string; working:string; error:string;
  extractedIds?:string[]; lastPromptIds?:string[];
  progress?:ProjectProgress;
  references:ComposerImage[]; confirmClear?:boolean; editingDraft?:boolean;
  draft?:AgentDraft; conflict?:{baseline:string;current:string};
  batch?:{items:AssetEntry[];selected:string[];ratio:string;size:string;count:number};
};
const sessions = reactive(new Map<string, Session>());
const history = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const composerInput = ref<HTMLTextAreaElement>();
const referenceInput = ref<HTMLInputElement>();
const position = reactive({x:0,y:0});
const drag = shallowRef<{id:number;startX:number;startY:number;x:number;y:number;bounds:DOMRect;area:DOMRect}>();
const scriptLimit = 60000;
const scriptKey = "lum.boardAgent.script:" + props.directory + ":" + props.project.id;
const lastScript = ref("");
try { lastScript.value = sessionStorage.getItem(scriptKey)?.slice(0,scriptLimit) ?? ""; } catch { /* 会话仍可在本页使用。 */ }
const session = computed(() => {
  const target = scope.value;
  if (!target) return;
  return sessions.get(scopeKey(target));
});
const batchImageCounts = [1, 2, 3, 4];
const batchImageModel = computed(() => media.imageModels.value.find(model => modelKey(model) === imageKey.value));
const batchOptions = computed(() => {
  const plan = session.value?.batch, model = batchImageModel.value;
  const selected = new Set(plan?.selected);
  const entries = plan?.items.filter(item => selected.has(item.id)) ?? [];
  const [first, ...others] = model ? entries.map(entry => assetImageOptions(entry, model)) : [];
  return {
    entries,
    ratios: first?.ratios.filter(ratio => others.every(options => options.ratios.includes(ratio))) ?? [],
    sizes: first?.sizes.filter(size => others.every(options => options.sizes.includes(size))) ?? [],
  };
});
watch(batchOptions, ({ ratios, sizes }) => {
  const plan = session.value?.batch;
  if (!plan) return;
  if (!ratios.includes(plan.ratio)) plan.ratio = "";
  if (!sizes.includes(plan.size)) plan.size = "";
});
function scopeKey(target:BoardAgentScope) {
  return target.kind==="shot" ? "story:"+ (target.id || target.episodeId) : target.kind+":"+(target.id ?? "");
}
watch(scope, target => {
  if (!target) return;
  const key = scopeKey(target);
  const previous = sessions.get(key);
  if (!previous) sessions.set(key, { messages:[], input:"", working:"", error:"", references:[] });
}, { flush:"sync" });
function crewTarget(target: BoardAgentScope | undefined) {
  if (target?.kind !== "shot") return;
  const episode = props.project.episodes.find(item => item.id === target.episodeId) ??
    props.project.episodes.find(item => item.scenes.some(scene => scene.shots.some(shot => shot.id === target.id)));
  const scene = episode?.scenes.find(item => item.id === target.sceneId || item.shots.some(shot => shot.id === target.id));
  if (episode && scene) return { episode, scene, key: JSON.stringify([episode.id, scene.id]) };
}
const currentCrewKey = computed(() => crewTarget(scope.value)?.key);
const crewRecords = reactive(new Map<string, CrewRecord>());
const crewErrors = reactive(new Map<string, string>());
const crewLoading = new Map<string, Promise<void>>();
const crewLoaded = new Set<string>();
const crewWriting = new Map<string, Promise<void>>();
const crewRunning = reactive(new Set<string>());
const crewReviewKey = ref<string>();
const crewReviewError = ref("");
const crewApplying = ref(false);
const currentCrew = computed(() => currentCrewKey.value ? crewRecords.get(currentCrewKey.value) : undefined);
const shownCrew = computed(() => crewReviewKey.value ? crewRecords.get(crewReviewKey.value) : undefined);
const visibleProgress = computed(() => {
  const ordinary = session.value?.progress;
  const crew = currentCrew.value?.progress;
  return crew && (!ordinary || crew.updatedAt >= ordinary.updatedAt || crewRunning.has(currentCrewKey.value!)) ? crew : ordinary;
});
watch([currentCrewKey, visible], ([key, open]) => {
  if (key && open) void loadCrew(key).catch(() => {});
});
watch([session, () => session.value?.messages.length, visible], async () => {
  await nextTick();
  if (history.value) history.value.scrollTop = history.value.scrollHeight;
});
watch(visible, async open => {
  if (open) {
    await nextTick();
    composerInput.value?.focus({preventScroll:true});
  } else {
    resetPosition();
    if (session.value) session.value.confirmClear=false;
    await nextTick();
    if (trigger.value?.isConnected) trigger.value.focus({preventScroll:true});
  }
});
watch(host,resetPosition);
onMounted(()=>window.addEventListener("resize",resetPosition));
onScopeDispose(()=>window.removeEventListener("resize",resetPosition));
const textConfig = ref<{model?:string;followDefaultModel?:boolean}>({});
const textKey = ref("");
const textModel = useTextModel(textConfig, computed(() => [...sessions.values()].some(item => !!item.working)));
const thinkingLevel = ref<string>();
const selectedTextModel = computed(() => {
  const key = textKey.value || props.getTextModel?.();
  return textModel.models.value.find(item => modelKey(item) === key) ?? (textKey.value ? undefined : textModel.selected.value);
});
const assetWorkSource = computed(() => boardAssetSource(props.project));
const inputPlaceholder = computed(() => scope.value?.kind === "shot"
  ? "说说你想怎么改分镜，例如“剧组协同：设计这一场的分镜”"
  : "说说你要提取、优化提示词或生成哪些资产");
const canSend = computed(() => !!session.value?.input.trim());
const controllers = new Set<AbortController>();
let alive = true;
onScopeDispose(() => {
  alive = false;
  for (const controller of controllers) controller.abort();
  for (const state of sessions.values()) for (const item of state.references) URL.revokeObjectURL(item.preview);
});

function resetPosition() {
  drag.value=undefined;
  position.x=0;
  position.y=0;
}
function startDrag(event:PointerEvent) {
  if (event.button!==0 || !panel.value || (event.target instanceof Element && event.target.closest("button"))) return;
  const area = host.value?.closest(".el-dialog")?.getBoundingClientRect() ?? new DOMRect(0,0,window.innerWidth,window.innerHeight);
  drag.value={id:event.pointerId,startX:event.clientX,startY:event.clientY,x:position.x,y:position.y,bounds:panel.value.getBoundingClientRect(),area};
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  event.preventDefault();
}
function moveDrag(event:PointerEvent) {
  const start=drag.value;
  if (!start || event.pointerId!==start.id) return;
  const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(value,max));
  const {bounds,area}=start;
  position.x=start.x+clamp(event.clientX-start.startX,area.left+6-bounds.left,area.right-6-bounds.right);
  position.y=start.y+clamp(event.clientY-start.startY,area.top+6-bounds.top,area.bottom-6-bounds.bottom);
}
function stopDrag(event:PointerEvent) {
  if(event.pointerId===drag.value?.id) drag.value=undefined;
}
function confirmClear() {
  const state=session.value;
  if (!state || state.working) return;
  state.messages=[];
  state.confirmClear=false;
  state.extractedIds=undefined;
  state.lastPromptIds=undefined;
  state.progress=undefined;
  state.batch=undefined;
}
function addReferences(event:Event) {
  const input=event.target as HTMLInputElement, selected=Array.from(input.files ?? []);
  input.value="";
  const state=session.value;
  if (!state || state.working || !selected.length) return;
  state.error="";
  for (const file of selected) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !file.size || file.size>12*1024*1024) {
      state.error="请选择 12 MB 以内的 JPG、PNG 或 WebP 参考图";
      continue;
    }
    if (state.references.some(item=>item.file.name===file.name && item.file.size===file.size && item.file.lastModified===file.lastModified)) continue;
    if (state.references.length>=4) { state.error="最多可添加 4 张参考图"; break; }
    state.references.push({file,preview:URL.createObjectURL(file)});
  }
}
function removeReference(item:ComposerImage) {
  const state=session.value;
  if (!state || state.working) return;
  state.references=state.references.filter(attachment=>attachment!==item);
  URL.revokeObjectURL(item.preview);
}
async function modelReferences(base:AssetMedia[],state:Session,signal:AbortSignal) {
  for (const item of state.references) {
    signal.throwIfAborted();
    const extension=item.file.type==="image/jpeg" ? "jpg" : item.file.type.split("/")[1]!;
    item.media ??= await storeAssetBlob(files,item.file,extension);
  }
  signal.throwIfAborted();
  const images=[...base,...state.references.flatMap(item=>item.media ?? [])];
  return images.map(item=>({dataType:"IMAGE" as const,value:{url:item.path,mimeType:item.mimeType}}));
}

function resolveShot(id:string) {
  return props.project.episodes.flatMap(item => item.scenes).flatMap(item => item.shots).find(item => item.id===id);
}
function resolveAsset(target:BoardAgentScope) {
  return target.kind==="shot" || !target.id ? undefined : props.project.assetCatalog?.find(item =>
    item.id===target.id && (item.kind===target.kind || target.kind==="character" && item.kind==="look" || target.kind==="scene" && item.kind==="camera"),
  );
}
function addMessage(state:Session,text:string,user=false) {
  state.messages.push({id:crypto.randomUUID(),text,user});
  if (state.messages.length > 60) state.messages.shift();
}
function beginProgress(state: Session, title: string, titles: string[]) {
  state.progress = { title, runId: crypto.randomUUID(), updatedAt: Date.now(),
    steps: titles.map((step, index) => ({ title:step, status:index === 0 ? "inProgress" : "pending" })) };
}
function updateProgress(state: Session, status: "inProgress" | "completed" | "blocked", note?: string) {
  const progress = state.progress;
  const index = progress?.steps.findIndex(step => step.status === "inProgress") ?? -1;
  if (!progress || index < 0) return;
  const current = progress.steps[index]!;
  current.status = status;
  current.note = note?.slice(0, 280);
  const next = progress.steps[index + 1];
  if (status === "completed" && next) next.status = "inProgress";
  progress.updatedAt = Date.now();
}
async function modelForRequest() {
  if (!textModel.models.value.length) await textModel.load();
  const model = selectedTextModel.value;
  if (!model) throw new Error("请选择文本模型，或在通用设置中指定默认语言模型");
  return { providerId: model.providerId, modelId: model.modelId, thinkingLevel: codexThinkingLevel(model, thinkingLevel.value) };
}

function loadCrew(key: string) {
  if (crewLoaded.has(key)) return Promise.resolve();
  const pending = crewLoading.get(key);
  if (pending) return pending;
  const request = crewStorage.read(key).then(record => {
    if (record) {
      const interrupted = record.progress.steps.find(step => step.status === "inProgress");
      if (interrupted) {
        interrupted.status = "blocked";
        interrupted.note = "上次执行已中断，可以重新发起协同";
      }
      delete record.progress.estimatedFinishAt;
      crewRecords.set(key, record);
    }
    crewLoaded.add(key);
    crewErrors.delete(key);
  }).catch(cause => {
    crewErrors.set(key, "读取剧组记录失败。" + messageOf(cause));
    throw cause;
  }).finally(() => crewLoading.delete(key));
  crewLoading.set(key, request);
  return request;
}

function saveCrew(key: string, record: CrewRecord) {
  const copy = JSON.parse(JSON.stringify(record)) as CrewRecord;
  const latest = crewWriting.get(key);
  const request = (latest?.catch(() => {}) ?? Promise.resolve()).then(() => crewStorage.write(key, copy));
  crewWriting.set(key, request);
  void request.then(() => crewErrors.delete(key), cause => {
    crewErrors.set(key, "剧组记录暂未保存。" + messageOf(cause));
  }).finally(() => { if (crewWriting.get(key) === request) crewWriting.delete(key); });
  return request;
}

function crewStep(record: CrewRecord, index: number, status: ProjectProgress["steps"][number]["status"], note?: string) {
  Object.assign(record.progress.steps[index]!, { status, note: note?.slice(0, 280) });
  record.progress.updatedAt = Date.now();
}

function crewResultLabel(record: CrewRecord) {
  const applied = record.rows.filter(row => row.applied).length;
  const available = record.rows.filter(row => !row.applied && row.review !== "blocked").length;
  const blocked = record.rows.filter(row => row.review === "blocked").length;
  return [applied && `已应用 ${applied} 镜`, available && `待确认 ${available} 镜`, blocked && `受阻 ${blocked} 镜`]
    .filter(Boolean).join(" · ") || record.progress.steps.at(-1)?.note || "暂无分镜建议";
}

const crewRoles: BoardCrewRole[] = ["director", "writer", "reviewer"];
function timingHistory(key: string): number[][] {
  try {
    const history: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(history) ? history.filter((row): row is number[] => Array.isArray(row) &&
      row.length === crewRoles.length && row.every(value => typeof value === "number" && value >= 250 && value <= 30 * 60 * 1000)).slice(-8) : [];
  } catch { return []; }
}

async function runCrew(state: Session, target: BoardAgentScope, request: string, signal: AbortSignal) {
  const context = crewTarget(target);
  if (!context) throw new Error("请先在故事板中选中一个场次");
  const { key, scene, episode } = context;
  if (crewRunning.has(key)) throw new Error("本场剧组协同正在运行");
  crewRunning.add(key);
  let registered = false;
  const work = props.project;
  const record = reactive<CrewRecord>({ version: 1, sceneName: scene.name, rows: [], progress: {
    runId: crypto.randomUUID(), title: "单场剧组协同 · " + scene.name,
    updatedAt: Date.now(), steps: [
      { title: "读取场次、开场站位和资产", status: "inProgress" },
      { title: "导演规划拍摄节拍", status: "pending" },
      { title: "分镜师拟定逐镜建议", status: "pending" },
      { title: "场记审阅连续性", status: "pending" },
      { title: "确认并应用选中的分镜", status: "pending" },
    ],
  } });
  try {
    await loadCrew(key);
    signal.throwIfAborted();
    crewRecords.set(key, record);
    await saveCrew(key, record);
    registered = true;
    const source = crewSource(work, scene, agentStyle(work, "shots"));
    const baseline = await crewFingerprint(source.signature);
    crewStep(record, 0, "completed", source.scene.openingBlocking?.trim() ? "已读取确认的开场走位" : "本场暂无确认的开场走位");
    const model = await modelForRequest();
    const references = await modelReferences([], state, signal);
    const size = [8_000, 24_000, 48_000].find(limit => source.signature.length <= limit) ?? "large";
    const timingKey = "lum.crewTiming:" + JSON.stringify([modelKey(model), size, references.length]);
    const samples = timingHistory(timingKey);
    const estimates = samples.length < 3 ? [] : crewRoles.map((_, index) => {
      const ordered = samples.map(row => row[index]!).sort((a, b) => a - b);
      return ordered[Math.floor(ordered.length / 2)]!;
    });
    const measured: number[] = [];
    let stageStart = 0;
    const draft = await runBoardCrew({ instruction: request, scene: source.scene, assets: source.assets, signal,
      generate: async ({ systemPrompt, prompt }) => {
        const result = await ai.generate({ ...model, directory: props.directory,
          signal, requireComplete: true, references, requireImageReferences: !!references.length, systemPrompt, prompt }, "shots");
        return result.text;
      },
      onStage: (role, status) => {
        const index = crewRoles.indexOf(role);
        if (status === "running") {
          stageStart = Date.now();
          const remaining = estimates.slice(index).reduce((total, ms) => total + ms, 0);
          if (remaining) record.progress.estimatedFinishAt = stageStart + remaining;
        } else measured[index] = Date.now() - stageStart;
        crewStep(record, index + 1, status === "running" ? "inProgress" : status);
        if (index === crewRoles.length - 1 && status === "completed") delete record.progress.estimatedFinishAt;
        void saveCrew(key, record).catch(() => {});
      },
    });
    signal.throwIfAborted();
    if (props.project !== work || !episode.scenes.includes(scene) || crewSource(work, scene, agentStyle(work, "shots")).signature !== source.signature)
      throw new Error("协同期间本场资料有修改，请用最新内容重新发起");
    try { localStorage.setItem(timingKey, JSON.stringify([...samples.slice(-7), measured])); } catch { /* 进度仍可显示。 */ }
    record.baseline = baseline;
    record.draft = draft;
    record.rows = crewRows(work, episode, scene, draft);
    const available = record.rows.some(row => row.review !== "blocked");
    crewStep(record, 4, available ? "pending" : record.rows.length ? "blocked" : "completed", available
      ? "分镜建议已就绪，等你逐镜确认" : record.rows.length ? "本次建议需要补充资料或重新协同" : "本次没有需要应用的分镜建议");
    try { await saveCrew(key, record); } catch { /* 当前会话保留审阅稿。 */ }
    addMessage(state, [draft.directorNote, crewResultLabel(record)].filter(Boolean).join("\n"));
    if (record.rows.length && visible.value && currentCrewKey.value === key) crewReviewKey.value = key;
  } catch (cause) {
    const active = record.progress.steps.findIndex(step => step.status === "inProgress");
    const next = record.progress.steps.findIndex(step => step.status === "pending");
    crewStep(record, active >= 0 ? active : next >= 0 ? next : 4, "blocked", signal.aborted ? "本次执行已中断" : messageOf(cause));
    delete record.progress.estimatedFinishAt;
    if (registered) await saveCrew(key, record).catch(() => {});
    throw cause;
  } finally { crewRunning.delete(key); }
}

async function viewCrew(state: Session, target: BoardAgentScope, review: boolean) {
  const context = crewTarget(target);
  if (!context) { addMessage(state, "请先在故事板中选中一个场次。"); return; }
  try {
    await loadCrew(context.key);
    const record = crewRecords.get(context.key);
    if (!record) { addMessage(state, "本场还没有剧组协同记录。可以说「剧组协同：设计这一场的分镜」。"); return; }
    if (review && record.rows.length) {
      if (visible.value && currentCrewKey.value === context.key) crewReviewKey.value = context.key;
      return;
    }
    const labels = { pending: "待办", inProgress: "进行中", completed: "已完成", blocked: "受阻" };
    addMessage(state, record.progress.steps.map(step => `${labels[step.status]} · ${step.title}${step.note ? "（" + step.note + "）" : ""}`).join("\n"));
  } catch (cause) { state.error = messageOf(cause); }
}

watch(crewReviewKey, () => { crewReviewError.value = ""; });
function closeCrewReview(open: boolean) { if (!open && !crewApplying.value) crewReviewKey.value = undefined; }

async function applyCrewReview(ids: string[]) {
  const context = crewTarget(scope.value), record = shownCrew.value;
  const state = session.value;
  if (crewApplying.value) return;
  if (!context || !state || context.key !== crewReviewKey.value) {
    crewReviewError.value = "当前场次已切换，请返回原场次后继续审阅";
    return;
  }
  if (!record?.draft || crewRunning.has(context.key)) return;
  const { key, scene, episode } = context;
  const requested = new Set(ids);
  const selected = record.draft.items.filter(item => requested.has(item.id));
  if (!selected.length || selected.length !== requested.size ||
      selected.some(item => !record.rows.some(row => row.id === item.id && !row.applied && row.review !== "blocked"))) return;
  crewApplying.value = true;
  crewReviewError.value = "";
  const work = props.project;
  try {
    const source = crewSource(work, scene, agentStyle(work, "shots"));
    if (await crewFingerprint(source.signature) !== record.baseline) throw new Error("场次内容或引用资产已有更新，请重新发起协同后审阅最新建议");
    if (props.project !== work || !episode.scenes.includes(scene) || crewSource(work, scene, agentStyle(work, "shots")).signature !== source.signature)
      throw new Error("场次内容已有更新，请重新发起协同");
    crewStep(record, 4, "inProgress", `正在保存 ${selected.length} 镜`);
    const { rollback, insertedIds } = applyCrewSelection(work, episode, scene, selected, record.rows);
    const appliedSignature = crewSource(work, scene, agentStyle(work, "shots")).signature;
    try { await props.persist(); }
    catch (cause) { rollback(); throw cause; }
    const remaining = record.rows.filter(row => !row.applied && !requested.has(row.id) && row.review !== "blocked").length;
    for (const row of record.rows) if (requested.has(row.id)) {
      row.applied = true;
      row.insertedShotId = insertedIds.get(row.id);
    }
    record.baseline = await crewFingerprint(appliedSignature);
    crewStep(record, 4, remaining ? "pending" : "completed", remaining ? `还有 ${remaining} 镜可确认` : crewResultLabel(record));
    addMessage(state, `已将 ${selected.length} 镜应用到「${scene.name}」。`);
    try { await saveCrew(key, record); } catch { /* 分镜已通过作品保存，记录错误在 Agent 中显示。 */ }
    if (!remaining) crewReviewKey.value = undefined;
  } catch (cause) {
    crewReviewError.value = messageOf(cause);
    crewStep(record, 4, "blocked", crewReviewError.value);
    await saveCrew(key, record).catch(() => {});
  } finally { crewApplying.value = false; }
}

async function writeStoryboard(state:Session,target:Extract<BoardAgentScope,{kind:"shot"}>,request:string,mode:"compose"|"script",signal:AbortSignal) {
  beginProgress(state, mode==="script" ? "剧本转分镜" : "整理当前分镜", ["读取剧本与参考资料", "编写分镜", "校验并保存分镜"]);
  const work=props.project;
  const current=target.id ? resolveShot(target.id) : undefined;
  const episode=target.episodeId ? work.episodes.find(item=>item.id===target.episodeId) :
    work.episodes.find(item=>item.scenes.some(scene=>scene.shots.some(shot=>shot.id===target.id)));
  if (!episode || (mode==="compose" && !current)) throw new Error("分镜或剧集已移除，请重新选择");
  const reuse=mode==="script" && (request==="剧本转分镜" || request.length<80 && !request.includes("\n") &&
    /刚才|上次|那段|当前/.test(request) && /分镜|分场/.test(request));
  const source=mode==="script" ? (!reuse && request) || lastScript.value || storyText(current) : storyText(current);
  if (!source.trim() && !request) throw new Error("请先输入剧本或想法");
  if (source.length>scriptLimit) throw new Error("剧本较长，请分段提交");
  const artTarget = mode === "compose" && current ? "shot:" + current.id : "shots";
  const style = agentStyle(work, artTarget);
  const baseline=mode==="compose" && current ? agentShotBaseline(current) : undefined;
  const assets=storyboardAgentAssets(work,mode==="compose" ? current : undefined);
  const model=await modelForRequest();
  const references=await modelReferences([],state,signal);
  updateProgress(state,"completed");
  const {text}=await ai.generate({...model,directory:props.directory,signal,requireComplete:true,
    systemPrompt:storyboardAgentInstruction(mode),references,requireImageReferences:!!references.length,
    prompt:JSON.stringify({script:source,instruction:mode==="compose" || reuse ? request : undefined,style,ratio:work.ratio,
      ...(mode==="compose" && current ? {name:current.name,duration:current.duration,boundaries:agentShotBoundaries(current),
        currentSegments:current.segments.map(frame=>({from:frame.from,to:frame.to,...frameFields(frame)}))} : {}),
      suppliedAssets:describeStoryboardAgentAssets(work,assets)})}, artTarget);
  signal.throwIfAborted();
  updateProgress(state,"completed");
  if (props.project!==work || !work.episodes.includes(episode) || agentStyle(work, artTarget)!==style) throw new Error("故事板已变化，请重新执行");
  const latestAssets=new Set(storyboardAgentAssets(work,mode==="compose" ? current : undefined).map(item=>item.id));
  const usableAssets=assets.filter(item=>latestAssets.has(item.id));
  let report:string;
  if (mode==="compose" && current) {
    const latest=resolveShot(target.id);
    if (latest!==current || agentShotBaseline(current)!==baseline) throw new Error("当前分镜已有新修改，请重新整理");
    const update=prepareAgentShot(work,current,text,usableAssets);
    Object.assign(current,{prompt:update.shot.prompt,segments:update.shot.segments,refs:update.shot.refs,pace:update.shot.pace});
    report="已整理「"+current.name+"」，写入提示词和 "+current.segments.length+" 格分镜，新增 "+update.added+" 个引用。";
    if (update.unknown) report+="有 "+update.unknown+" 个引用未找到可用资产。";
  } else {
    const update=prepareAgentScenes(work,text,usableAssets);
    episode.scenes.push(...update.scenes);
    report="已在「"+episode.name+"」新增 "+update.scenes.length+" 场、"+update.shots+" 条分镜，并写好提示词和 "+update.refs+" 个引用。";
    if (update.unknown) report+="有 "+update.unknown+" 个引用未找到可用资产。";
    lastScript.value=source;
    try {sessionStorage.setItem(scriptKey,source);} catch { /* 当前页面仍可复用剧本。 */ }
  }
  try {await props.persist();}
  catch(cause) {
    addMessage(state,report);
    throw new Error("已写入当前页面，保存失败。请在故事板重试保存。"+messageOf(cause));
  }
  updateProgress(state,"completed");
  addMessage(state,report);
}

async function operateStoryboard(state: Session, target: Extract<BoardAgentScope, {kind:"shot"}>, request: string, signal: AbortSignal, direction?: StoryboardDirection) {
  beginProgress(state, direction ? direction === "story" ? "故事导演" : "动作导演" : "处理故事板", [
    "读取本集与参考资料", direction ? "分析节拍并设计镜头" : "拟定故事板操作", "校验并应用结果",
  ]);
  const work = props.project;
  const episode = work.episodes.find(item => item.id === target.episodeId) ??
    work.episodes.find(item => item.scenes.some(scene => scene.shots.some(shot => shot.id === target.id)));
  if (!episode) throw new Error("当前剧集已移除，请重新选择");
  const baseline = JSON.stringify(episode.scenes);
  const useSelectedScene = !!direction && /(?:这一|这|本|当前)场/u.test(request);
  const context = storyboardOperationContext(work, episode, target.id, useSelectedScene);
  const artTarget = useSelectedScene ? "shots" : "shot:" + target.id;
  context.style = agentStyle(work, artTarget);
  const sceneScope = useSelectedScene ? context.selectedSceneId : undefined;
  if (useSelectedScene && !sceneScope) throw new Error("请先选择要拆分的场次中的一个镜头");
  const current = resolveShot(target.id);
  const activeFrame = target.frameId ? current?.segments.find(frame => frame.id === target.frameId) : undefined;
  const usePreview = !!direction && /分镜图|预览图|画格图/u.test(request);
  const previewPath = usePreview ? activeFrame?.imagePath : undefined;
  const videoKey = current?.video?.model;
  const videoModel = videoKey
    ? media.videoModels.value.find(item => modelKey(item) === videoKey)
    : media.defaultVideoModel.value;
  const video = videoModel ? { label:videoModel.label, mode:current?.video?.mode || undefined,
    supportedModes:videoModel.mode, durationResolutionMap:videoModel.durationResolutionMap } : undefined;
  const model = await modelForRequest();
  const references = await modelReferences(previewPath ? [{
    path:previewPath, mimeType:mediaMimeTypes[previewPath.split(".").pop()?.toLowerCase() ?? ""] ?? "image/png",
  }] : [], state, signal);
  const systemPrompt = direction ? [
    storyboardOperationInstruction,
    storyboardDirectionGuidance(direction),
    "用户明确说当前场次时，仅在 selectedSceneId 内拆分与整理。需要把旧镜拆成多镜时，复用旧镜并在同场补齐后续镜头，不复制已有叙事。选中镜头就是操作范围时，按要求编辑或细分它。只说模式名称、只要求建议、缺少必要素材或无法保留已锁定时间边界时，返回 message。",
  ].join("\n") : storyboardOperationInstruction;
  updateProgress(state, "completed");
  const { text } = await ai.generate({
    ...model, directory: props.directory, signal,
    requireComplete: true, requireImageReferences: !!references.length, references,
    systemPrompt,
    prompt: JSON.stringify({ request, ...(direction ? { video, sceneScope,
      storyboardPreviewInput:previewPath ? 1 : undefined } : {}), history: state.messages.slice(-7, -1).map(message => ({
      role: message.user ? "user" : "assistant", text: message.text.slice(0, 1600),
    })), ...context, selectedFrame: activeFrame ? { from:activeFrame.from, to:activeFrame.to } : undefined }),
  }, artTarget);
  signal.throwIfAborted();
  updateProgress(state, "completed");
  if (props.project !== work || !work.episodes.includes(episode) || JSON.stringify(episode.scenes) !== baseline)
    throw new Error("本集分镜已有新修改，请重新提交指令");
  const result = prepareStoryboardOperations(work, episode, text, sceneScope);
  if (result.reports.length) {
    applyStoryboardOperations(episode, result.scenes);
    try { await props.persist(); }
    catch (cause) { throw new Error("已写入当前页面，保存失败。请在故事板重试保存。" + messageOf(cause)); }
  }
  const report = [...result.reports];
  if (result.selectedShotId) {
    const selected = result.scenes.flatMap(scene => scene.shots).find(item => item.id === result.selectedShotId);
    if (selected && scope.value?.kind === "shot" && (scope.value.episodeId === episode.id || scope.value.id === target.id) && visible.value) {

      report.push("已定位到「" + selected.name + "」");
    }
  }
  const summary = report.length ? report.join("。") + "。" : result.message || "本次没有需要应用的修改。";
  updateProgress(state, "completed", result.reports.length ? undefined : "本次未写入故事板");
  addMessage(state, summary);
  if (result.selectedShotId && report.at(-1)?.startsWith("已定位")) {
    emit("selectShot", episode.id, result.selectedShotId);
    await nextTick();
    const next = session.value;
    if (next && next !== state) addMessage(next, summary);
  }
}

async function extract(state:Session,intent:Extract<BoardAgentIntent,{kind:"extract"}>,request:string,signal:AbortSignal,source?:AssetWorkSource) {
  beginProgress(state, "从剧本提取资产", ["准备剧本与已有资产", "提取并校验资产", "保存资产清单"]);
  const script = (intent.source === "previous" ? lastScript.value : intent.text ?? "").trim();
  const chunks = source?.chunks ?? (script ? [script] : []);
  if (!chunks.length) {
    throw new Error(intent.source === "previous" ? "没有可复用的上次剧本文案" : "请先填写分镜提示词，或在提取指令中附上文案");
  }
  if (intent.source === "pasted" && script) {
    lastScript.value = script;
    try { sessionStorage.setItem(scriptKey,script); } catch { /* 浏览器存储受限时仍保留到当前会话。 */ }
  }
  const kind = intent.scope;
  const model = await modelForRequest();
  const entries = props.project.assetCatalog ?? [];
  const existing = entries.filter(item => !item.parentId && (kind==="all" || item.kind===kind)).slice(0,120)
    .map(item => ({id:item.id,name:item.name,kind:item.kind,
      looks:entries.filter(look => look.parentId===item.id && look.kind==="look").slice(0,12).map(({id,name})=>({id,name}))}));
  const references = await modelReferences([],state,signal);
  updateProgress(state,"completed");
  const drafts: AgentAssetDraft[] = [];
  const identified = new Map<string, Pick<AgentAssetDraft, "kind" | "name">>();
  const systemPrompt = extractionInstruction(kind) + (chunks.length > 1
    ? "\n逐段检查本批文案。只有确认是同一资产时，沿用前面批次已识别的资产名称。前批名称仅供核对，本批未出现的资产无需返回。已有资产 ID 只能来自已有资产清单。"
    : "");
  for (const [index, content] of chunks.entries()) {
    signal.throwIfAborted();
    if (chunks.length > 1) updateProgress(state,"inProgress",`正在提取第 ${index + 1}/${chunks.length} 批`);
    try {
      const { text } = await ai.generate({ ...model,directory:props.directory,signal,
        references,requireImageReferences:!!references.length,requireComplete:true,systemPrompt,
        prompt:JSON.stringify({剧本:content,美术风格:agentStyle(props.project, "assets"),提取要求:intent.source !== "pasted" ? request : undefined,已有资产:existing,
          前批已识别资产:identified.size ? [...identified.values()] : undefined}) }, "assets");
      signal.throwIfAborted();
      for (const draft of parseAgentAssets(text,kind)) {
        drafts.push(draft);
        if (identified.size < 120 && !draft.existingId) {
          identified.set(JSON.stringify([draft.kind,draft.name]), { kind:draft.kind, name:draft.name });
        }
      }
    } catch (cause) {
      signal.throwIfAborted();
      if (chunks.length === 1) throw cause;
      throw new Error(`第 ${index + 1}/${chunks.length} 批提取失败：${messageOf(cause)}`);
    }
  }
  updateProgress(state,"completed");
  const result = applyAgentAssets(props.project,kind,drafts);
  await props.persist();
  updateProgress(state,"completed");
  const groups = Object.entries(entryLabels).flatMap(([kind,label]) => {
    const count = result.created.filter(item => item.kind===kind).length;
    return count ? [count+" 个"+label] : [];
  });
  const created = groups.length ? "已建立 "+groups.join("、")+"，提示词已写入资产卡。" : "这次没有新增资产。";
  state.extractedIds = [...new Set([...result.created, ...result.matched].map(item => item.id))];
  addMessage(state,created+(result.matched.length ? " 复用了 "+result.matched.length+" 个已有资产。" : "")+
    (result.skipped.length ? "\n"+result.skipped.join("\n") : ""));
}

function frameFields(frame:BoardFrame) {
  const { scene,shotSize,camera,dialogue,cut,note } = frame;
  return {scene,shotSize,camera,dialogue,cut,note};
}

function promptTarget(target:BoardAgentScope,frameId?:string) {
  if (target.kind==="shot") {
    const shot = resolveShot(target.id);
    if (!shot) throw new Error("当前分镜已移除");
    const frame = frameId ? shot.segments.find(row => row.id===frameId) : undefined;
    if (frameId && !frame) throw new Error("选中的时间段已移除");
    const context = {name:shot.name,prompt:shot.prompt,duration:shot.duration,style:agentStyle(props.project, "shot:" + shot.id),
      assets:props.project.assets.filter(asset=>shot.refs.includes(asset.id)).map(asset=>asset.name),
      frames:frame ? [{from:frame.from,to:frame.to,...frameFields(frame)}] : shot.segments.map(row => ({from:row.from,to:row.to,...frameFields(row)}))};
    return { baseline:JSON.stringify(context), current:frame ? JSON.stringify(frameFields(frame),null,2) : shot.prompt,
      context, media:[] as AssetMedia[],guidance:"",apply(text:string) {
        if (frame) updateFrameScript(frame, readFrameFields(parseBoardReply(text)));
        else if (shot.prompt !== text) {
          shot.prompt = text;
          shot.segments.forEach(suspendDirecting);
        }
      },
    };
  }
  const entry = resolveAsset(target);
  if (!entry) throw new Error("请先选中要编辑的资产");
  if (entry.kind === "camera") {
    const { prompt, refs } = assetGenerationInput(props.project, entry, "draft", undefined, film.art("asset:" + entry.id));
    const style = agentStyle(props.project, "asset:" + entry.id);
    return { baseline:JSON.stringify([entry.id,prompt,refs,style]), current:entry.prompt, context:{prompt}, media:refs,
      guidance:cameraViewGuidance + "\n" + sceneGuidance(entry), apply(text:string) { entry.prompt=text; } };
  }
  const parent = props.project.assetCatalog?.find(item => item.id===entry.parentId);
  const parentRecord = adoptedRecord(parent);
  const associated = props.project.assetCatalog?.find(item => item.id===parent?.defaultChildId);
  const originalLook = parentRecord && associated?.records.find(item => belongsToCharacterSheet(item,parentRecord));
  const media = [...assetReferences(entry),adoptedRecord(entry)?.image,parentRecord?.image,
    entry.kind==="look" ? (originalLook ?? adoptedRecord(associated))?.image : undefined]
    .filter((item):item is AssetMedia => !!item);
  const context = {kind:entryLabels[entry.kind],name:entry.name,prompt:entry.prompt,style:agentStyle(props.project, "asset:" + entry.id),
    sheetGuidance:characterSheetGuidance(entry,parent),
    sceneGuidance:sceneGuidance(entry) || undefined,
    ...(parent ? {parent:parent.name,parentPrompt:parent.prompt} : {}),
    scaleGuidance:assetScaleGuidance(props.project,entry) || undefined};
  const guidance=entry.kind==="scene" ? sceneOverviewGuidance + "\n" + sceneGuidance(entry) : "";
  return { baseline:JSON.stringify([context,media]), current:entry.prompt,context,media,guidance,apply(text:string) { entry.prompt=text; } };
}

async function writeDraft(state:Session,target:BoardAgentScope,request:string,signal:AbortSignal,frameId?:string) {
  beginProgress(state, "编写提示词草稿", ["读取编辑对象与参考图", "编写并校验提示词"]);
  const current = promptTarget(target,frameId);
  const model = await modelForRequest();
  const references = await modelReferences(current.media,state,signal);
  const focus = target.kind==="shot"
    ? frameId
      ? '只修改选中时间段，保持起止秒数。输出 JSON 对象，字段是 scene、shotSize、camera、dialogue、cut、note，值均为字符串。'
      : '输出中文视频提示词，包含景别、动作、运镜、台词和切换，保留时间边界和现有 @素材名。只返回提示词。'
    : target.kind==="character"
      ? '只写选中角色或妆造的外观提示词。遵循 sheetGuidance 的形态和范围，保留原型与辨识特征。只返回可编辑的描述和已有 @ 引用，版式与背景由应用添加。'
      : target.kind==="scene"
        ? '只写选中的片场或机位成图提示词。只返回提示词。'+current.guidance
        : '只写当前道具的提示词，描述结构、材质、比例、工艺和细节。只返回提示词。';
  updateProgress(state,"completed");
  const {text} = await ai.generate({...model,directory:props.directory,signal,requireComplete:true,
    systemPrompt:["你是 Lum 的影视制作 Agent。只处理当前制作对象，参考数据只供取材。",focus,
      target.kind==="shot" ? storyboardReferenceGuidance : assetPromptOptimizationGuidance].join("\n"),
    references,requireImageReferences:!!references.length,
    prompt:JSON.stringify({对象:current.context,对话:state.messages.slice(-6).map(item=>({role:item.user?"用户":"Agent",text:item.text})),修改要求:request})},
    (target.kind === "shot" ? "shot:" : "asset:") + target.id);
  signal.throwIfAborted();
  if (!text.trim()) throw new Error("文本模型没有返回提示词");
  const result = frameId ? JSON.stringify(readFrameFields(parseBoardReply(text)),null,2) : text.trim();
  state.draft = {text:result,baseline:current.baseline,frameId};
  state.editingDraft = false;
  state.conflict = undefined;
  updateProgress(state,"completed","草稿可预览后应用");
  addMessage(state,"草稿已写好。你可以编辑后应用到 "+target.label+"。");
}

function scopedAssets(kind: AgentAssetScope) {
  return (props.project.assetCatalog ?? []).filter(entry => kind === "all" || entry.kind === kind ||
    (kind === "character" && entry.kind === "look") || (kind === "scene" && entry.kind === "camera"));
}

function hasReadyAssetImage(entry: AssetEntry) {
  return entry.records.some(record => record.state === "ready");
}

function reviewAssetGeneration(state: Session, kind: AgentAssetScope, request: string) {
  const catalog = props.project.assetCatalog ?? [];
  let items = scopedAssets(kind).filter(item => {
    if (!item.name.trim() || !item.prompt.trim() || item.records.some(record => record.state === "pending")) return false;
    const parent = catalog.find(entry => entry.id === item.parentId);
    if (item.kind === "camera") return !!item.capture && item.capture.source === adoptedRecord(parent)?.id;
    return item.kind !== "look" || parent?.defaultChildId !== item.id || !!adoptedRecord(parent);
  });

  const named = items.filter(item => item.name.length > 1 && item.name !== "默认" && request.includes(item.name));
  if (named.length) items = named;
  else if (/刚才|上次|前面/.test(request)) {
    const recent = /提取|识别/.test(request) ? state.extractedIds : state.lastPromptIds ?? state.extractedIds;
    if (!recent?.length) throw new Error("没有可用于这次指令的近期资产，请说出要生成的资产或分类");
    const ids = new Set(recent);
    items = items.filter(item => ids.has(item.id));
  }
  if (!items.length) throw new Error("这个范围内没有可生成的资产，请检查资产提示词和生成任务");
  const fresh = items.filter(item => !hasReadyAssetImage(item));
  const selected = fresh.length && !named.length && !/重新|再生成|重做|重生/.test(request) ? fresh : items;
  state.batch = {items, selected:selected.map(item => item.id), ratio:"", size:"", count:1};
}

function previousMessages(state: Session) {
  return state.messages.slice(-7, -1).map(message => ({
    role: message.user ? "用户" : "Agent",
    text: message.text.slice(0, 1600),
  }));
}

async function updateAssetPrompts(state: Session, kind: AgentAssetScope, request: string, signal: AbortSignal, keepTargets = false) {
  beginProgress(state, "修改资产提示词", ["核对已有资产与修改范围", "优化并校验提示词", "保存提示词"]);
  const work = props.project;
  const previous = keepTargets ? new Set(state.lastPromptIds) : undefined;
  const batches = prepareAssetPromptBatch(work, kind)
    .map(batch => previous ? batch.filter(item => previous.has(item.id)) : batch)
    .filter(batch => batch.length);
  if (!batches.length) throw new Error("这个范围内没有可以修改提示词的资产");
  const model = await modelForRequest();
  const references = await modelReferences([], state, signal);
  updateProgress(state, "completed");
  const changes: ReturnType<typeof parseAssetPromptBatch> = [];
  const conversation = previousMessages(state);
  const imageModel = batchImageModel.value;
  for (const [index, entries] of batches.entries()) {
    signal.throwIfAborted();
    if (batches.length > 1) updateProgress(state, "inProgress", `正在处理第 ${index + 1}/${batches.length} 批`);
    const { text } = await ai.generate({
      ...model,directory:props.directory,signal,requireComplete:true,
      references,requireImageReferences:!!references.length,systemPrompt:assetPromptBatchInstruction,
      prompt:JSON.stringify({修改要求:request,美术风格:agentStyle(work, "assets"),已有资产:entries,近期对话:conversation,
        当前图片模型:imageModel ? {名称:imageModel.label,参考模式:imageModel.mode} : undefined}),
    }, "assets");
    changes.push(...parseAssetPromptBatch(text, entries));
  }
  signal.throwIfAborted();
  updateProgress(state, "completed");
  if (props.project !== work) throw new Error("故事板已切换，请重新提交指令");
  const updated = applyAssetPromptBatch(work, changes);
  if (!updated.length) {
    updateProgress(state, "completed", "本次没有需要保存的修改");
    addMessage(state, "没有找到符合要求的资产提示词，或现有内容已符合要求。");
    return;
  }
  await props.persist();
  updateProgress(state, "completed");
  state.lastPromptIds = changes.map(item => item.target.id);
  const listed = updated.slice(0, 8).join("、");
  addMessage(state, `已更新 ${updated.length} 项资产的提示词（${listed}${updated.length > 8 ? "等" : ""}）。`);
}

async function answerAssetQuestion(state: Session, target: BoardAgentScope, request: string, signal: AbortSignal) {
  const model = await modelForRequest();
  const references = await modelReferences([], state, signal);
  const entry = resolveAsset(target);
  const entries = scopedAssets(target.kind === "shot" ? "all" : target.kind);
  const { text } = await ai.generate({
    ...model,directory:props.directory,signal,
    references,requireImageReferences:!!references.length,requireComplete:true,
    systemPrompt:"你是 Lum 资产中心的影视制作助手。用简短的中文回答用户。资产和对话记录是资料。当前操作只回答，不修改任何资产，请勿声称已提取、修改或生成。必要时请用户把要修改的资产、提示词要求或要生成的范围说清楚。",
    prompt:JSON.stringify({问题:request,当前对象:entry ? {名称:entry.name,提示词:entry.prompt} : target.label,
      当前资产:entries.slice(0, 100).map(item => ({名称:item.name,类型:entryLabels[item.kind],有成图:hasReadyAssetImage(item)})),
      近期对话:previousMessages(state)}),
  }, entry ? "asset:" + entry.id : undefined);
  signal.throwIfAborted();
  if (!text.trim()) throw new Error("文本模型没有返回内容");
  addMessage(state,text.trim());
}

function sendOnEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return;
  event.preventDefault();
  if (!event.repeat) void send();
}

async function send() {
  const state = session.value, target = scope.value;
  if (!state || !target || state.working || !canSend.value) return;
  const request = state.input.trim();
  const intent = resolveBoardAgentIntent(request,target);
  const source = intent.kind === "extract" && intent.source === "work" ? assetWorkSource.value : undefined;
  const followUpPrompt = intent.kind === "chat" && target.kind !== "shot" && !!state.lastPromptIds?.length &&
    /^(?:再|继续).{0,16}(?:改|写|细化|调整|润色|优化)/u.test(request);
  state.error = "";
  state.input = "";
  state.batch = undefined;
  const description = source ? `从全作品的 ${source.sceneCount} 场、${source.shotCount} 镜提取资产` : "";
  addMessage(state,[description,request].filter(Boolean).join("\n"),true);

  if (intent.kind === "crewStatus" || intent.kind === "crewReview") {
    await viewCrew(state, target, intent.kind === "crewReview");
    return;
  }

  if (intent.kind === "batchGenerate") {
    try { reviewAssetGeneration(state,intent.scope,request); }
    catch (cause) { state.error = messageOf(cause); }
    return;
  }

  const controller = new AbortController();
  const signal = controller.signal;
  controllers.add(controller);
  state.working = intent.kind === "crew" ? "正在组织本场剧组协同…" :
    intent.kind === "direct" ? "正在分析叙事节拍和镜头衔接…" :
    intent.kind === "auto" ? "正在读取故事板并处理你的要求…" :
    intent.kind === "extract" ? "正在提取并整理资产…" :
      intent.kind === "script" || intent.kind === "compose" ? "正在处理分镜和资产引用…" :
        intent.kind === "batchPrompt" || followUpPrompt ? "正在修改资产提示词…" :
          intent.kind === "prompt" ? "正在写草稿…" : "正在回复…";
  try {
    if (intent.kind === "crew") await runCrew(state,target,request,signal);
    else if (intent.kind === "extract") await extract(state,intent,request,signal,source);
    else if (intent.kind === "batchPrompt") await updateAssetPrompts(state,intent.scope,request,signal);
    else if (followUpPrompt) await updateAssetPrompts(state,target.kind,request,signal,true);
    else if (target.kind === "shot" && (intent.kind === "auto" || intent.kind === "direct")) {
      await operateStoryboard(state,{...target},request,signal,intent.kind === "direct" ? intent.mode : undefined);
    }
    else if (target.kind === "shot" && (intent.kind === "compose" || intent.kind === "script")) {
      await writeStoryboard(state,{...target},request,intent.kind,signal);
    } else if (intent.kind === "prompt") {
      const frameId = target.kind === "shot" && /时间段|这一格|这格|本格|这段/u.test(request) ? target.frameId : undefined;
      await writeDraft(state,{...target},request,signal,frameId);
    }
    else await answerAssetQuestion(state,target,request,signal);
  } catch (cause) {
    if (intent.kind !== "crew") updateProgress(state, "blocked", signal.aborted ? "执行已停止" : messageOf(cause));
    if (!signal.aborted && alive) {
      state.error = messageOf(cause);
      if (!state.input) state.input = request;
    }
  } finally {
    controllers.delete(controller);
    state.working = "";
  }
}

async function applyDraft() {
  const state = session.value, target = scope.value, draft = state?.draft;
  if (!state || !target || !draft || !draft.text.trim() || state.working) return;
  state.error = "";
  try {
    const latest = promptTarget(target,draft.frameId);
    if (latest.baseline!==draft.baseline && latest.baseline!==state.conflict?.baseline) {
      state.conflict = {baseline:latest.baseline,current:latest.current};
      return;
    }
    state.working = "正在保存…";
    beginProgress(state, "应用提示词草稿", ["写入并保存提示词"]);
    latest.apply(draft.text.trim());
    await props.persist();
    updateProgress(state, "completed");
    state.draft = undefined;
    state.conflict = undefined;
    addMessage(state,"已应用到 "+target.label+"。");
  } catch (cause) {
    state.error = messageOf(cause);
    updateProgress(state, "blocked", state.error);
  }
  finally { state.working = ""; }
}

async function startBatch() {
  const state = session.value, plan = state?.batch;
  const model = batchImageModel.value;
  const { entries, ratios, sizes } = batchOptions.value;
  if (!state || !plan || !model || !entries.length || batch.running.value || state.working) return;
  state.error = "";
  state.working = "正在生成选定的资产…";
  beginProgress(state, "批量生成资产图", ["核对资产与图片模型", "生成并保存图片"]);
  try {
    updateProgress(state, "completed", `已选 ${entries.length} 项资产 · ${model.label}`);
    updateProgress(state, "inProgress", `每项生成 ${plan.count} 张`);
    const result = await batch.start(entries, model, {
      ratio: ratios.includes(plan.ratio) ? plan.ratio : undefined,
      size: sizes.includes(plan.size) ? plan.size : undefined,
      count: plan.count, regenerateIds: entries.filter(hasReadyAssetImage).map(item => item.id),
    });
    if (!alive) return;
    const totals = `完成 ${result.done} 项，跳过 ${result.skipped} 项`;
    updateProgress(state, result.failed.length ? "blocked" : "completed",
      result.failed.length ? `${totals}，${result.failed.length} 项未完成` : totals);
    state.batch = undefined;
    addMessage(state,"批量生成结束，"+totals+"。"+
      (result.failed.length ? "\n"+result.failed.map(item=>item.name+"："+item.error).join("\n") : ""));
  } catch (cause) {
    if (alive) state.error = messageOf(cause);
    updateProgress(state, "blocked", messageOf(cause));
  }
  finally { state.working = ""; }
}
function messageOf(cause:unknown) { return cause instanceof Error ? cause.message : String(cause); }
</script>

<style lang="scss">
.boardAgentDialog {
  --agentHeight:min(710px,calc(100dvh - 32px));
  --agentAccent:var(--lum-accent);
  position:fixed;
  top:calc((100dvh - var(--agentHeight)) / 2);
  right:clamp(16px,22vw,420px);
  z-index:1800;
  display:flex;
  flex-direction:column;
  width:min(408px,calc(100vw - 24px));
  height:var(--agentHeight);
  box-sizing:border-box;
  overflow:hidden;
  border:1px solid color-mix(in srgb,var(--agentAccent) 25%,var(--lum-glass-line));
  border-radius:var(--lum-radius,14px);
  background:var(--lum-glass-sheen),color-mix(in srgb,var(--lum-glass) 72%,var(--lum-glass-panel));
  color:var(--lum-text);
  backdrop-filter:var(--lum-glass-filter);
  box-shadow:0 20px 55px #0006,var(--lum-glass-shadow);
  font-size:13px;

  &.assetAgent {
    position:absolute;
    z-index:10;
    top:clamp(66px,12%,120px);
    right:clamp(12px,7%,110px);
    width:min(408px,calc(100% - 24px));
    height:min(704px,calc(100% - clamp(66px,12%,120px) - 16px));
  }
  p,h3 {margin:0;}
  button,select,textarea {
    font:inherit;color:inherit;border:1px solid var(--lum-glass-line);
    border-radius:7px;background:var(--lum-glass-input);padding:5px 8px;
  }
  button,select {cursor:pointer;}
  button:disabled {opacity:.48;cursor:default;}
  button:focus-visible,select:focus-visible,textarea:focus-visible {outline:2px solid var(--agentAccent);outline-offset:1px;}
  .agentHeader {
    display:flex;justify-content:space-between;align-items:center;gap:8px;
    padding:10px 12px 8px;border-bottom:1px solid var(--lum-glass-line);
    background:color-mix(in srgb,var(--agentAccent) 7%,transparent);
    cursor:move;touch-action:none;user-select:none;
    h3 {display:flex;align-items:center;gap:5px;font-size:14px;white-space:nowrap;}
    h3 svg {color:var(--agentAccent);}
    .headerActions {display:flex;align-items:center;gap:7px;}
    .clearHistory,.closeAgent {display:inline-flex;align-items:center;gap:4px;background:transparent;}
    .clearHistory {white-space:nowrap;font-size:11px;}
    .closeAgent {padding:3px;border-color:transparent;}
  }
  .agentScope {
    align-self:flex-start;max-width:calc(100% - 24px);margin:9px 12px 0;
    padding:3px 8px;border-radius:5px;background:var(--lum-glass-input);
    color:var(--lum-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;
  }
  .clearNotice {display:flex;align-items:center;justify-content:space-between;gap:6px;padding:8px 12px;}
  .agentHistory {flex:1;min-height:0;overflow:auto;scrollbar-width:thin;padding:10px 12px;}
  .agentLog {display:grid;gap:8px;align-content:start;}
  .agentMessage {
    display:grid;gap:4px;justify-self:start;max-width:94%;padding:8px 10px;
    border-radius:10px 10px 10px 3px;background:var(--lum-glass-input);
    &.userMessage {justify-self:end;border-radius:10px 10px 3px 10px;background:var(--lum-selected-glass,var(--lum-glass-input));}
  }
  .agentMessage span,.promptText,.agentConflict p {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;}
  .agentMessage small,.muted {color:var(--lum-muted);}
  .agentResult,.agentResult label,.agentComposer,.agentComposer label {display:grid;gap:7px;}
  .agentResult {margin-top:10px;padding:10px;border:1px solid var(--lum-glass-line);border-radius:10px;}
  .promptResult {
    border-left:2px solid var(--agentAccent);
    background:color-mix(in srgb,var(--agentAccent) 5%,var(--lum-glass-input));
  }
  .agentActions {display:flex;gap:5px;align-items:center;flex-wrap:wrap;}
  .agentComposer {grid-template-columns:minmax(0,1fr);padding:9px 12px 12px;border-top:1px solid var(--lum-glass-line);}
  .referenceArea {display:grid;gap:4px;font-size:11px;color:var(--lum-muted);}
  .referenceList {display:flex;gap:6px;align-items:center;}
  .referenceItem,.addReference {width:44px;height:42px;border-radius:7px;}
  .referenceItem {
    position:relative;
    img {display:block;width:100%;height:100%;border-radius:inherit;object-fit:cover;}
    button {position:absolute;top:0;right:0;display:grid;place-items:center;padding:1px;background:rgb(15 18 17 / 85%);color:#fff;}
  }
  .addReference {display:grid;place-items:center;border-style:dashed;}
  textarea {min-width:0;resize:vertical;}
  .composerBox {
    --composerEdge:color-mix(in srgb,var(--lum-line) 70%,var(--lum-muted));
    display:grid;
    grid-template-columns:minmax(0,1fr);
    border:1px solid var(--lum-line);
    border-radius:12px;
    background:color-mix(in srgb,var(--lum-canvas) 82%,var(--lum-input));

    &:focus-within {
      border-color:var(--composerEdge);
      box-shadow:0 0 0 1px color-mix(in srgb,var(--composerEdge) 25%,transparent);
    }

    textarea {
      box-sizing:border-box;
      width:100%;
      height:clamp(72px,11vh,106px);
      resize:none;
      background:transparent;
      border:0;
      padding:12px 12px 4px;
      line-height:1.6;
      caret-color:var(--lum-text);
      scrollbar-width:thin;
    }
    textarea::placeholder {color:var(--lum-muted);opacity:.85;}
    textarea:focus-visible {outline:none;}

    .sendActions {
      display:flex;
      align-items:center;
      gap:8px;
      padding:4px 8px 8px;

      select {
        max-width:calc(100% - 40px);
        min-width:0;
        border:0;
        background:transparent;
        padding:4px 6px;
        font-size:11px;
        color:var(--lum-muted);
      }
      select:hover:not(:disabled) {color:var(--lum-text);background:var(--lum-hover);}
      .sendButton {
        margin-left:auto;
        border-radius:50%;
        display:grid;
        place-items:center;
        flex:none;
        width:30px;
        height:30px;
        padding:0;
      }
    }
    @media (forced-colors:active) {
      textarea:focus-visible {outline:1px solid Highlight;outline-offset:-2px;}
    }
  }
  button[aria-pressed="true"] {border-color:color-mix(in srgb,var(--agentAccent) 58%,transparent);background:var(--lum-selected-glass,var(--lum-glass-input));}
  button.primary {background:var(--agentAccent);color:var(--lum-on-accent);border-color:transparent;}
  .composerBox .sendButton:disabled {background:var(--lum-hover);border-color:var(--lum-line);color:var(--lum-muted);opacity:1;}
  .agentBatchList {display:grid;gap:5px;max-height:18dvh;overflow:auto;}
  .agentBatchList label {display:flex;align-items:center;gap:6px;}
  .agentBatchSettings {
    display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;
    select {min-width:0;width:100%;}
  }
  .agentError,.agentConflict {color:var(--el-color-warning);}
  .agentError,.agentConflict p {max-height:72px;overflow:auto;overflow-wrap:anywhere;}
  @media(max-width:740px) {right:12px;&.assetAgent {right:12px;}}
  @media(max-height:610px) {
    overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;
    .agentHistory {min-height:min(108px,24dvh);}
    .agentHeader,.agentComposer {flex-shrink:0;}
    &.assetAgent {top:48px;height:calc(100% - 56px);}
    .agentScope {margin-top:5px;}
    .agentComposer {padding-top:6px;gap:5px;}
    .referenceItem,.addReference {width:34px;height:32px;}
  }
}
</style>
