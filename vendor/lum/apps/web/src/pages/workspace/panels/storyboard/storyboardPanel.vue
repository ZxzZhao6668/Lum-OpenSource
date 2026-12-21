<template>
  <section class="storyboardPanel" aria-label="故事板工作台">
    <div class="boardShell">
      <div v-if="scriptRequest && !loading" class="notice" role="status">
        {{ project ? "请选择要接收脚本的作品和集。" : "创建作品后即可预览当前脚本。" }}
        <button type="button" @click="emit('finishScriptRequest')">取消导入</button>
      </div>
      <div v-if="loading && !project" class="notice" role="status">正在读取项目故事板…</div>
      <boardSetup v-else-if="!project" :initialTitle="projectName" :busy="workBusy || loading || saving" :error="error || notice"
        @create="createWork" @open="reload" />
      <template v-else>
        <header class="workHeader">
          <div class="workTitle">
            <span class="cover" :style="coverStyle" aria-hidden="true"><icon-movie v-if="!coverStyle" :size="20" /></span>
            <div>
              <small>{{ project.kind === "film" ? "单片" : "剧集" }} · {{ project.ratio }} · {{ art.name }}</small>
              <h1 :title="project.title">{{ project.title }}</h1>
            </div>
            <span role="status" class="saveStatus">
              <icon-check v-if="!saving && !pending && !error" :size="14" aria-hidden="true" />
              {{ saving ? "保存中…" : error ? "保存异常" : pending ? "待保存" : "已保存" }}
            </span>
          </div>
          <div class="headerButtons">
            <button @click="handbook.open"><icon-book-2 :size="16" aria-hidden="true" />导演手册</button>
            <button v-if="shot && !overview" @click="openAssets()"><icon-library :size="16" aria-hidden="true" />资产中心</button>
            <button @click="tasksOpen=true"><icon-list-check :size="16" aria-hidden="true" />任务中心</button>
            <el-popover trigger="click" :width="320" placement="bottom-end">
              <template #reference><button aria-label="Lum 外观设置"><icon-adjustments :size="16" aria-hidden="true" />外观</button></template>
              <lumAppearance />
            </el-popover>
            <button v-if="!scriptRequest" :disabled="workBusy || loading" @click="overview = !overview">
              <icon-layout-grid :size="16" aria-hidden="true" />{{ overview ? "回到分镜" : "作品总览" }}
            </button>
          </div>
        </header>
        <div v-if="error || notice" class="notice" role="alert">{{ error || notice }} <button v-if="error" @click="persist().catch(() => {})">重试保存</button><button v-if="notice" @click="notice = ''">关闭提示</button></div>
        <div v-if="overview" class="overview">
          <header class="overviewHeader">
            <h2>作品总览</h2>
            <div class="headerButtons">
              <button type="button" :disabled="workControlsDisabled" :title="workActionWait" @click="showNewWork">新建作品</button>
              <button type="button" class="removeWork" :disabled="workControlsDisabled || workHasPendingMedia"
                :title="workActionWait || (workHasPendingMedia ? '请等生成任务结束再删除' : undefined)" @click="removeWork">删除作品</button>
            </div>
          </header>
          <nav v-if="works.length > 1" class="workChoices" aria-label="切换作品">
            <button v-for="work in works" :key="work.id" type="button" :aria-current="work.id === project.id ? 'true' : undefined"
              :disabled="workControlsDisabled" :title="workActionWait" @click="openWork(work.id)">
              <span>{{ work.title }}</span><small>{{ work.kind === "film" ? "单片" : "剧集" }}</small>
            </button>
          </nav>
          <h3>{{ project.kind === "series" ? "剧集列表" : "作品内容" }}</h3>
          <p v-if="project.synopsis">{{ project.synopsis }}</p>
          <div class="episodeList"><button v-for="(item, i) in project.episodes" :key="item.id" :disabled="workBusy" @click="openEpisode(item)">
            <small>{{ project.kind === "series" ? "EP. " + String(i + 1).padStart(2, "0") : "正片" }}</small><strong>{{ item.name }}</strong><span>{{ item.scenes.length }} 场 · {{ item.scenes.reduce((sum, scene) => sum + scene.shots.length, 0) }} 条分镜</span>
          </button><button v-if="project.kind === 'series'" :disabled="workBusy" class="episodePlus" @click="addEpisode"><icon-plus :size="19" aria-hidden="true" /> 添加剧集</button></div>
        </div>
        <div v-else-if="episode" class="boardDesk">
          <boardSceneTree :key="episode.id" :directory="directory" :episodes="project.episodes" :episode="episode" :series="project.kind === 'series'"
            :sceneId="scene?.id" :shotId="shot?.id" :assets="referenceMedia" :removeSceneReason="removeSceneReason" :openingBlockingDisabled="workBusy || loading"
            @episode="chooseEpisode" @import="openScriptImport()" @select="selectShot" @selectScene="item => { sceneId = item.id; shotId = ''; }"
            @rename="rename" @addShot="addShot" @addScene="addScene" @removeScene="removeScene" @editOpeningBlocking="editOpeningBlocking" />
          <template v-if="shot">
            <main class="editColumn">
              <header class="shotHeader">
                <div class="shotTitle">
                  <small :title="episode.name + ' / ' + scene?.name">{{ episode.name }} / {{ scene?.name }}</small>
                  <h2><span :title="shot.name">{{ shot.name }}</span><button class="editName" @click="rename(shot,'分镜')" aria-label="重命名分镜"><icon-pencil :size="14" /></button></h2>
                </div>
                <div class="headerButtons">
                <template v-if="shot.scriptSource">
                  <button type="button" @click="originalOpen = true">查看原稿</button>
                  <button type="button" @click="openScriptImport(shot.scriptSource)">检查脚本更新</button>
                </template>
                <button v-if="scene && scene.shots.length >= 2" :disabled="mergeDisabled || shotBusy(shot)" @click="mergeOpen=true">合并分镜</button>
                <button v-if="shot.mergedFrom" :disabled="mergeDisabled || shotBusy(shot)"
                  :title="shotBusy(shot) ? '请等生成任务结束再拆回' : undefined" @click="restoreMergedShot">拆回原镜头</button>
                <button type="button" class="removeShot" :disabled="shotBusy(shot)"
                  :title="shotBusy(shot) ? '请等生成任务结束再删除' : undefined" @click="removeShot">删除分镜</button>
                <label>分镜时长 <input type="number" min="0.1" max="120" step="0.1" :value="shot.duration" @change="setDuration" aria-label="分镜时长" /> 秒</label></div>
              </header>
              <nav ref="modeTarget" class="modeTarget" aria-label="生成方式"></nav>
              <boardTimeline v-if="videoReferences" :key="project.id + '/' + shot.id" ref="timeline" :dramaticContext="dramaticContext" :frameJobs="frameJobs.forShot(shot)" :shot="shot" :videoReferences="videoReferences" :directory="directory" :ratio="project.ratio" :art="art" :assets="selectableMedia" :assetCatalog="project.assetCatalog" :mentionAssets="importMedia" :bindAssets="ids=>bindShotAssets(project!,shot!,ids)" :persist="persistCurrentWork">
                <template #animatic="{ stop }">
                  <boardAnimatic :shot="shot" :sceneShots="scene?.shots" :directory="directory" :ratio="project.ratio" @open="stop" />
                </template>
                <template #references>
                  <button type="button" @click="openAssets(true)">@ 引用素材</button>
                  <button type="button" :disabled="!!referenceRequest || workBusy" :aria-busy="!!referenceRequest" @click="autoReferenceAssets">
                    {{ referenceRequest ? '正在分析素材…' : 'AI 自动引用素材' }}
                  </button>
                  <button v-if="referenceRequest" type="button" @click="referenceRequest.abort()">停止分析</button>
                  <span v-if="referenceStatus" role="status">{{ referenceStatus }}</span>
                  <label v-if="sceneChoices.length" class="sceneChoice">本镜调度
                    <select :disabled="shotBusy(shot)" :value="shot.directedAsset ?? ''" @change="selectDirecting(($event.target as HTMLSelectElement).value)">
                      <option value="">仅引用图片</option>
                      <option v-for="item in sceneChoices" :key="item.id" :value="item.id">{{ item.name }} · {{ item.plan.actors.length }} 个角色</option>
                    </select>
                    <small v-if="shot.directedAsset">已确认的逐格设计和独立视频提示词优先</small>
                  </label>
                  <span v-if="videoReferences.byFrame.size">整条视频引用</span>
                  <span v-for="asset in selectedAssets" :key="asset.id" class="assetChip"><span :title="asset.name">@{{ asset.name }}</span> <button type="button" :aria-label="'移除引用 '+asset.name" @click="unreference(asset)">×</button></span>
                  <previousShotPanel v-if="previousShot" ref="previousShotControl" :previousShot="previousShot" :shot="shot" :referenceIds="videoReferences.refs" :assets="referenceMedia" :addAsset="addAsset" :directory="directory" :persist="persistCurrentWork" />
                </template>
                <template #settings>
                  <boardVideo v-if="historyTarget && modeTarget && submitTarget" ref="videoControls" :key="project.id + '/' + shot.id" :jobs="frameJobs.forShot(shot)" :shot="shot" :referenceIds="videoReferences.refs" :directing="videoReferences.directing" :promptOverride="videoReferences.override" :directory="directory" :ratio="project.ratio" :prompt="videoPrompt" :submitTarget="submitTarget"
                    :artId="art.id" :historyTarget="historyTarget" :modeTarget="modeTarget" :assets="referenceMedia" :addAsset="addAsset" :persist="persistCurrentWork" :adoptVersion="adoptWorkVersion" :previousShot="previousShot" :previousSceneShot="previousSceneShot" :usePreviousTail="usePreviousTail" />
                </template>
              </boardTimeline>
              <footer ref="submitTarget" class="submitTarget"></footer>
            </main>
            <aside ref="historyTarget" class="videoColumn" tabindex="-1" aria-label="当前分镜生成记录"></aside>
          </template>
          <div v-else class="noShot">
            <icon-movie :size="34" stroke="1.5" aria-hidden="true" />
            <p>{{ scene ? "当前场次还没有分镜" : "当前剧集还没有场次" }}</p>
            <button v-if="scene" type="button" @click="addShot(scene, 0)">添加分镜</button>
            <button v-else type="button" @click="addScene">添加场次</button>
            <button type="button" @click="openAgent">AI 编剧</button>
          </div>
        </div>
        <div v-if="shot && !overview && !assetsOpen && !tasksOpen" class="boardEdge"><button @click="openAssets()">资产中心</button><button @click="tasksOpen=true">任务中心</button></div>
        <boardTasks v-if="tasksOpen" v-model="tasksOpen" :project="project" :tracking="frameJobs.tracking" @locate="locateTask" @asset="(id,recordId) => openAssets(false,id,recordId)" />
        <boardShotMerge v-if="mergeOpen && scene && shot" :scene="scene" :shotId="shot.id" :directory="directory"
          :style="art.prompt || handbook.visual?.('shot:' + shot.id) || ''" :getTextModel="getAgentTextModel" @close="mergeOpen=false" @merge="applyShotMerge" />
        <boardScriptImport v-if="importOpen && episode" v-model="importOpen" :directory="directory" :readNodes="readNodes" :readNode="readNode" :flushNodes="flushNodes" :assets="importMedia" :project="project" :episode="episode" :initialSource="importSource" @apply="applyImport" />
        <el-dialog v-model="originalOpen" :title="(shot?.name ?? '分镜') + ' · 来源脚本原稿'" width="min(800px, 94vw)" appendToBody>
          <p v-if="originalError" role="alert">{{ originalError }}</p>
          <pre v-else-if="originalText" class="originalClipText">{{ originalText }}</pre>
          <p v-else role="status">正在读取原稿…</p>
        </el-dialog>
        <boardAssets v-if="shot && assetsOpen" :key="shot.id" v-model="assetsOpen" :directory="directory" :shot="shot" :jobs="frameJobs.forShot(shot)" :referenceIds="videoReferences?.refs ?? shot.refs" :project="project" :persist="persistCurrentWork" :listCanvasImages="listCanvasImages" :startPicker="assetPicker" :initialId="assetTarget" :initialRecord="assetRecord" @tasks="assetsOpen=false;tasksOpen=true" />
        <boardAgentDialog v-if="!workBusy" :key="project.id" :project="project" :directory="directory" :persist="persistCurrentWork" :getTextModel="getAgentTextModel" @selectShot="selectAgentShot" />
        <el-dialog v-if="openingBlockingScene" :modelValue="true" :title="openingBlockingScene.name + ' · 开场走位'"
          width="min(520px, 94vw)" alignCenter appendToBody :closeOnClickModal="false"
          :closeOnPressEscape="!openingBlockingSaving" :showClose="!openingBlockingSaving" @update:modelValue="closeOpeningBlocking">
          <el-input v-model="openingBlockingDraft" type="textarea" :rows="6" :disabled="openingBlockingSaving"
            aria-label="开场时人物的位置和朝向" placeholder="记录开场时人物的位置和朝向" />
          <p v-if="openingBlockingError" role="alert">{{ openingBlockingError }}</p>
          <template #footer>
            <el-button :disabled="openingBlockingSaving" @click="closeOpeningBlocking">取消</el-button>
            <el-button type="primary" :loading="openingBlockingSaving" @click="saveOpeningBlocking">确认保存</el-button>
          </template>
        </el-dialog>
        <el-dialog v-model="newWorkOpen" title="新建作品" width="min(760px, 94vw)" alignCenter appendToBody destroyOnClose
          :closeOnClickModal="false" :closeOnPressEscape="!workBusy" :showClose="!workBusy">
          <boardSetup inDialog :busy="workBusy" :error="error || notice" @create="createWork" @cancel="newWorkOpen = false" />
        </el-dialog>
      </template>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, provide, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElButton, ElDialog, ElInput, ElMessageBox, ElPopover } from "element-plus";
import { IconAdjustments, IconBook2, IconCheck, IconLayoutGrid, IconLibrary, IconListCheck, IconMovie, IconPencil, IconPlus } from "@tabler/icons-vue";
import { defaultTextModel } from "@lum/node-shared/groupNodeModels";
import { dialogueText, normalizeShotDocument } from "@lum/node-shot-script/shotData";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { originalClipIdentity, originalClipTexts, originalShotTemplates } from "./boardOriginalFrames";
import { modelKey } from "@lum/node-shared/useMediaModels";
import lumAppearance from "@/components/settings/panels/general/lumAppearance.vue";
import boardSceneTree from "./boardSceneTree.vue";
import boardTasks from "./boardTasks.vue";
import boardSetup from "./boardSetup.vue";
import previousShotPanel from "./previousShot.vue";
import boardTimeline from "./boardTimeline.vue";
import boardAnimatic from "./boardAnimatic.vue";
import boardVideo from "./boardVideo.vue";
import boardAssets from "./boardAssets.vue";
import { useBoardFrameJobs } from "./boardFrameJobs";
import { provideAssetJobs } from "./boardAssetJobs";
import boardAgentDialog from "./boardAgentDialog.vue";
import { provideBoardAgent } from "./boardAgentContext";
import { availableAssets, directedScenes, shotAssetOptions, bindShotAssets, resolvedBoardAssetReferences, createAssetFamily } from "./boardAssetCatalog";
import type { WritingScriptContext } from "@lum/node-shot-script/shotData";
import type { WritingBoardOptions, WritingBoardTarget } from "../writing/writingProduction";
import { agentShotBaseline } from "./boardAgentStoryboard";
import { autoReferenceCandidates, autoReferenceInstruction, prepareAutoReferences, readAutoReferenceReply, referenceCandidateData, removeInlinePromptReference } from "./boardAutoReferences";
import { cameraShotContext } from "./boardCameraAnalysis";
import boardScriptImport from "./boardScriptImport.vue";
import boardShotMerge from "./boardShotMerge.vue";
import { BoardSaveOutcomeUnknown, isBoardAssetPath, boardArt, boardStyles, createBoardEpisode, createBoardScene, createBoardShot, useBoardProject, type BoardEpisode, type BoardScene, type BoardShot, type BoardAsset, type BoardSetupInput, type BoardProjectChange } from "./boardProject";
import { boardMergeDuration, hasPendingShotMedia, planShotRestore } from "./boardShotMerge";
import { composeBoardVideoPrompt } from "./boardTimelineModel";
import { prepareShotVideoReferences } from "./boardFrameReferences";
import { importShotDocument, type BoardImport } from "./boardScriptSources";
import { applyScriptScenes, initialPlaceholder, linkedEpisode, planScriptUpdate } from "./boardScriptSync";
import type { BoardVideoVersion } from "./boardVideoModel";
import type { ListCanvasImages, DocumentNode, DocumentNodeOptions } from "../canvas/canvasFiles";

type ScriptLocation = { canvasPath: string; nodeId: string };
const emit = defineEmits<{ finishScriptRequest: [] }>();
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
const handbook = useFilmMemory();
const props = defineProps<{
  directory: string; projectName: string;
  scriptRequest?: ScriptLocation;
  readNodes: (directory:string, options?: DocumentNodeOptions) => Promise<DocumentNode[]>;
  readNode: (directory:string, canvasPath:string, nodeId:string) => Promise<{label:string;outputs:{id:string;label:string;text:string}[]}>;
  flushNodes: () => Promise<void>;
  adoptVersion: (shot: BoardShot, version: BoardVideoVersion, commit: (link: NonNullable<BoardShot["canvasLink"]>) => Promise<void>) => Promise<void>;
  getAgentTextModel?: () => string | undefined;
}>();
provide("workspaceDirectory", () => props.directory);
const { project, works, loading, saving, error, load, open, save, create, remove } = useBoardProject(props.directory);
const boardAgent = provideBoardAgent();
const frameJobs = useBoardFrameJobs(project);
const notice = ref(""), overview = ref(false), assetsOpen = ref(false), importOpen = ref(false);
const importSource = shallowRef<ScriptLocation>();
const originalOpen = ref(false), originalText = ref(""), originalError = ref("");
const boardLoaded = ref(false);
const newWorkOpen = ref(false), workBusy = ref(false), adoptingVersion = ref(false);
const openingBlockingScene = shallowRef<BoardScene>();
const openingBlockingDraft = ref(""), openingBlockingSaving = ref(false), openingBlockingError = ref("");
const episodeId = ref(""), sceneId = ref(""), shotId = ref("");
const historyTarget = ref<HTMLElement>(), modeTarget = ref<HTMLElement>();
const submitTarget = ref<HTMLElement>();
const timeline = ref<InstanceType<typeof boardTimeline>>();
const videoControls = ref<InstanceType<typeof boardVideo>>();
const previousShotControl = ref<InstanceType<typeof previousShotPanel>>();
async function usePreviousTail(workflow: "first" | "both") {
  if (!previousShotControl.value) throw new Error("上一镜的衔接工具尚未就绪。");
  await previousShotControl.value.useTailAsFirst(workflow);
}
const tasksOpen = ref(false), mergeOpen = ref(false);
async function locateTask(ep:BoardEpisode, group:BoardScene, item:BoardShot, frameId:string|undefined, taskId:string) {
  episodeId.value=ep.id;
  overview.value=false;
  selectShot(group,item);
  await nextTick();
  if (frameId) timeline.value?.openFrame(frameId,true,taskId);
  else videoControls.value?.openVersion(taskId);
}
const selectionKey = "lum.storyboard.selection:" + props.directory;
let preferredWorkId: string | undefined;
try {
  const selection = JSON.parse(sessionStorage.getItem(selectionKey) ?? "{}");
  if (typeof selection.work === "string") preferredWorkId = selection.work;
  if (typeof selection.episode === "string") episodeId.value = selection.episode;
  if (typeof selection.scene === "string") sceneId.value = selection.scene;
  if (typeof selection.shot === "string") shotId.value = selection.shot;
} catch { /* 项目内容仍从磁盘读取。 */ }
watch(() => project.value?.id, id => {
  if (preferredWorkId && preferredWorkId !== id) {
    episodeId.value = "";
    sceneId.value = "";
    shotId.value = "";
  }
  preferredWorkId = id;
}, { flush: "sync" });
watch([() => project.value?.id, episodeId, sceneId, shotId], ([work,episode,scene,shot]) => {
  try { sessionStorage.setItem(selectionKey, JSON.stringify({ work, episode, scene, shot })); } catch { /* 浏览器未提供会话存储。 */ }
});
const episode = computed(()=>project.value?.episodes.find(item=>item.id===episodeId.value) ?? project.value?.episodes[0]);
function hasShotContent(item: BoardShot) {
  return Boolean(item.prompt.trim() || item.imagePrompt?.trim() || item.video?.promptOverride?.trim() || item.segments.length || item.video?.versions.length);
}
const scene = computed(() => {
  const scenes = episode.value?.scenes ?? [];
  return scenes.find(item => item.id === sceneId.value) ?? scenes.find(item => item.shots.some(hasShotContent)) ?? scenes[0];
});
const shot = computed(() => {
  const shots = scene.value?.shots ?? [];
  return shots.find(item => item.id === shotId.value) ?? shots.find(hasShotContent) ?? shots[0];
});
const currentJobs = computed(() => shot.value && frameJobs.forShot(shot.value));
const referenceRequest = computed(() => currentJobs.value?.active.get("references"));
const referenceStatus = computed(() => currentJobs.value?.errors.get("references") || currentJobs.value?.referenceNotice.value);
const agentTarget = computed(() => {
  if (!episode.value) return;
  const current=overview.value ? undefined : shot.value;
  return {kind:"shot" as const,id:current?.id ?? "",episodeId:episode.value.id,sceneId:overview.value ? undefined : scene.value?.id,label:"故事板 / "+(current?.name ?? episode.value.name)};
});
watch([agentTarget,assetsOpen],([target,assetVisible]) => {
  if (target && !assetVisible) boardAgent.follow(target);
  else if (!target && !assetVisible) boardAgent.visible.value = false;
});
function openAgent() {
  if (!agentTarget.value || workBusy.value) return false;
  boardAgent.open(agentTarget.value);
  return true;
}
const previousShot = computed(()=>{
  const current = scene.value, selected = shot.value;
  if (!current || !selected) return;
  const index = current.shots.findIndex(item=>item.id===selected.id);
  return index>0 ? current.shots[index-1] : undefined;
});
const dramaticContext = computed(() => {
  const current = scene.value, work = project.value, selected = shot.value;
  if (!current || !work || !selected) return "";
  const index = current.shots.indexOf(selected);
  const prior = previousShot.value ?? previousSceneShot.value;
  const next = current.shots[index + 1];
  const leadIn = prior?.segments.at(-1);
  return [
    work.title, work.synopsis.slice(0, 1600), episode.value?.name, current.name, current.openingBlocking,
    prior && "上一镜收势：" + [prior.name, leadIn?.directing?.continuity, leadIn?.scene ?? prior.prompt].filter(Boolean).join(" ").slice(-750),
    next && "下一镜起势：" + [next.name, next.segments[0]?.scene ?? next.prompt].join(" ").slice(0, 750),
  ].filter(Boolean).join("\n");
});
const previousSceneShot = computed(() => {
  const scenes = episode.value?.scenes;
  if (previousShot.value || !scenes || scene.value?.shots[0] !== shot.value) return;
  const index = scenes.findIndex(item => item === scene.value);
  return index > 0 ? scenes[index - 1].shots.at(-1) : undefined;
});
const assetPicker=ref(false),assetTarget=ref(""),assetRecord=ref("");
const art = computed(() => boardArt(project.value, handbook.art(!overview.value && shot.value ? "shot:" + shot.value.id : undefined)));
const referenceMedia=computed(()=>project.value?resolvedBoardAssetReferences(project.value):[]);
function addAsset(asset: BoardAsset) {
  project.value?.assets.push(asset);
}
const selectableMedia=computed(()=>project.value?availableAssets(project.value,shot.value):[]);
const videoReferences = computed(() => shot.value && prepareShotVideoReferences(shot.value, selectableMedia.value, project.value?.assetCatalog ?? [], timeline.value?.referenceLimit));
const sceneChoices = computed(() => shot.value ? directedScenes(shot.value, project.value?.assetCatalog ?? []) : []);
function selectDirecting(id: string) {
  if (!shot.value) return;
  if (id && sceneChoices.value.some(item => item.id === id)) shot.value.directedAsset = id;
  else delete shot.value.directedAsset;
  void persist().catch(fail);
}
const selectedAssets = computed(() => videoReferences.value?.refs.flatMap(id => referenceMedia.value.find(asset => asset.id === id) ?? []) ?? []);
const listCanvasImages: ListCanvasImages = async (signal, canvasPath) => {
  const nodes = await props.readNodes(props.directory, { canvasPath, includeImageOutputs: true, signal });
  return nodes.flatMap(({ canvasPath, nodeId, label, imageOutput }) =>
    imageOutput?.path.startsWith("assets/") && isBoardAssetPath(imageOutput.path)
      ? [{ canvasPath, nodeId, label, ...imageOutput }] : []);
};
const importMedia=computed(()=>project.value?shotAssetOptions(project.value):[]);
function shotBusy(item: BoardShot) {
  return hasPendingShotMedia(item) || frameJobs.forShot(item).active.size > 0;
}
const assetJobsRunning = provideAssetJobs(props.directory, project, persist);
const workHasPendingMedia = computed(() => project.value?.assetCatalog?.some(entry => entry.records.some(record => record.state === "pending")) ||
  project.value?.episodes.some(item => item.scenes.some(group => group.shots.some(hasPendingShotMedia))));
const workActionWait = computed(() => assetJobsRunning.value ? "请等资产生成结束再操作" :
  frameJobs.running.size ? "请等当前作品的后台任务完成后再切换作品" :
  adoptingVersion.value ? "请等视频采用完成再操作" : undefined);
const mergeDisabled = computed(() => workBusy.value || loading.value || adoptingVersion.value);
const workControlsDisabled = computed(() => workBusy.value || loading.value || !!workActionWait.value);

function openAssets(picker=false,id="",record="") {
  if (workBusy.value) return;
  assetRecord.value=record; tasksOpen.value=false;assetPicker.value=picker;assetTarget.value=id;assetsOpen.value=true;
}
async function adoptWorkVersion(shot: BoardShot, version: BoardVideoVersion) {
  const work = project.value, state = shot.video;
  if (workBusy.value || adoptingVersion.value || !work || !state) throw new Error("作品正在切换或采用视频，请稍后再试。");
  adoptingVersion.value = true;
  try {
    await props.adoptVersion(shot, version, link => persist(() => {
      if (project.value !== work || shot.video !== state || !work.episodes.some(episode => episode.scenes.some(scene => scene.shots.includes(shot)))
        || !state.versions.some(item => item.id === version.id && item.state === "ready")) throw new Error("作品或视频版本已变更，请重新选择。");
      const previousLink = shot.canvasLink, previousVersion = state.adoptedId;
      shot.canvasLink = link;
      state.adoptedId = version.id;
      return {
        undo() {
          shot.canvasLink = previousLink;
          state.adoptedId = previousVersion;
        },
        confirms(works) {
          const storedWork = works.find(item => item.id === work.id);
          return !!storedWork?.episodes.some(episode => episode.scenes.some(scene => scene.shots.some(item =>
            item.id === shot.id && item.canvasLink?.canvasPath === link.canvasPath && item.canvasLink.nodeId === link.nodeId
            && item.video?.adoptedId === version.id && item.video.versions.some(saved =>
              saved.id === version.id && saved.state === "ready" && saved.path === version.path && saved.mimeType === version.mimeType))));
        },
      };
    }));
  } finally { adoptingVersion.value = false; }
}
async function autoReferenceAssets() {
  const work = project.value, current = shot.value;
  if (!work || !current || referenceRequest.value || workBusy.value) return;
  const jobs = frameJobs.forShot(current);
  const { referenceNotice, ai } = jobs;
  jobs.errors.delete("references");
  const scope = videoReferences.value!;
  const source = { ...current, prompt: scope.prompt, imagePrompt: scope.imagePrompt };
  const context = cameraShotContext(source);
  const remaining = 64 - current.refs.length;
  const candidates = autoReferenceCandidates(work, current);
  if (!context || remaining <= 0 || !candidates.length) {
    const existing = prepareAutoReferences(work, source, [], { assetIds: [] }, scope.refs);
    if (existing) {
      current[existing.promptField] = existing.prompt;
      try {
        await persist();
        if (project.value === work && shot.value === current) referenceNotice.value = "已将已有素材引用定位到提示词正文。";
      } catch (cause) {
        if (project.value === work && shot.value === current) referenceNotice.value = cause instanceof Error ? cause.message : String(cause);
      }
      return;
    }
    referenceNotice.value = !context ? "请先填写分镜提示词或时间段内容。" : remaining <= 0 ? "本镜引用已达 64 个。" : "资产中心暂无可新增引用的素材。";
    return;
  }

  const baseline = agentShotBaseline(current);
  const supplied = referenceCandidateData(candidates);
  const allowed = new Map(supplied.map(item => [item.id, JSON.stringify(item)]));
  const alreadyReferenced = selectedAssets.value.map(asset => asset.name);
  referenceNotice.value = "";
  await jobs.run("references", async signal => {
    const key = props.getAgentTextModel?.();
    const models = await ai.getModels(signal);
    signal.throwIfAborted();
    jobs.verify();
    if (agentShotBaseline(current) !== baseline) throw new Error("分镜内容已变化，请重新分析素材。");
    const model = models.find(item => modelKey(item) === key) ?? defaultTextModel(models);
    if (!model) throw new Error("请先在设置中配置文本模型。");
    const { text } = await ai.generate({
      activityTitle: "故事板 · 自动引用素材",
      directory: props.directory, providerId: model.providerId, modelId: model.modelId,
      signal, requireComplete: true, systemPrompt: autoReferenceInstruction,
      prompt: JSON.stringify({ 当前分镜: context, 已引用素材: alreadyReferenced, 可添加数量: remaining, 候选素材: supplied }),
    });
    signal.throwIfAborted();
    jobs.verify();
    if (agentShotBaseline(current) !== baseline) {
      throw new Error("分镜内容已变化，请重新分析素材。");
    }
    const live = autoReferenceCandidates(work, current);
    const unchanged = new Set(referenceCandidateData(live).filter(item => allowed.get(item.id) === JSON.stringify(item)).map(item => item.id));
    const reply = readAutoReferenceReply(text);
    const result = prepareAutoReferences(work, source, live.filter(item => unchanged.has(item.asset.id)), reply, scope.refs);
    if (!result) {
      referenceNotice.value = reply.assetIds.some(id => allowed.has(id) && !unchanged.has(id)) ? "资产中心素材已变化，请重新分析。" : "没有找到匹配的新素材。";
      return;
    }
    current.refs = result.refs;
    current[result.promptField] = result.prompt;
    await persist();
    referenceNotice.value = `本镜当前引用 ${result.refs.length} 个素材。`;
  });
}

function unreference(asset: BoardAsset) {
  const item=shot.value;if(!item)return;
  item.refs=item.refs.filter(id=>id!==asset.id);
  if (item.directedAsset === asset.id) delete item.directedAsset;
  if(!selectableMedia.value.some(a=>item.refs.includes(a.id) && a.name===asset.name)) {
    const names=selectableMedia.value.map(a=>a.name).concat(asset.name).filter(Boolean).sort((a,b)=>b.length-a.length);
    const strip=(s:string)=>removeInlinePromptReference(s,asset.name,names);
    item.prompt=removeInlinePromptReference(item.prompt,asset.name,names);
    if (item.imagePrompt !== undefined) item.imagePrompt = removeInlinePromptReference(item.imagePrompt, asset.name, names);
    if (item.video?.promptOverride !== undefined) item.video.promptOverride = removeInlinePromptReference(item.video.promptOverride, asset.name, names);
    for (const frame of item.segments) {
      frame.scene = strip(frame.scene);
      frame.camera = strip(frame.camera);
      if (frame.shotSize) frame.shotSize = strip(frame.shotSize);
      if (frame.note) frame.note = strip(frame.note);
    }
  }
  void persist().catch(fail);
}
const videoPrompt = computed(() => {
  const current = shot.value, scope = videoReferences.value;
  if (!current || !scope) return "";
  const allowed = new Set(scope.refs);
  const frameNames = new Map([...scope.byFrame].map(([id, assets]) => [id, assets.filter(asset => allowed.has(asset.id)).map(asset => asset.name)]));
  return composeBoardVideoPrompt({ prompt: scope.prompt, segments: current.segments }, art.value.prompt,
    (current.video?.workflow ?? (current.frames.first || current.frames.last ? "first" : "multi")) === "multi" ? frameNames : undefined);
});
const coverStyle = computed(() => {
  const image = boardStyles.find(style => style.id === art.value.id)?.image;
  return image ? { backgroundImage: "url(" + image + ")" } : undefined;
});
const pending = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
let revision = 0;
watch(project, (current, previous) => {
  if (!current || previous !== current) return;
  revision++;
  pending.value = true;
  clearTimeout(timer);
  timer = setTimeout(()=>{ void persist().catch(()=>{}); },450);
},{deep:true,flush:"sync"});
async function persist(change?: BoardProjectChange) {
  if (!project.value) return;
  clearTimeout(timer);
  const editingRevision = revision;
  await save(change);
  if (editingRevision === revision) pending.value = false;
}
const persistCurrentWork = computed(() => {
  const work = project.value;
  return async () => {
    if (work && project.value === work) await persist();
  };
});
function writingBoardOptions(origin: ScriptLocation): WritingBoardOptions {
  if (loading.value || workBusy.value || !boardLoaded.value) throw Error("故事板正在加载，请稍后再试。");
  if (error.value) throw Error(error.value);
  const work = project.value;
  return {
    canvasPath: origin.canvasPath, workId: work?.id ?? "", title: work?.title ?? "", series: work?.kind === "series",
    episodes: work?.episodes.map(ep => ({
      id: ep.id, name: ep.name, linked: linkedEpisode(ep, origin), empty: !!initialPlaceholder(ep),
    })) ?? [],
  };
}

async function importWritingShots(target: WritingBoardTarget, nodeId: string, chapter: { id: string; title: string; text: string }, signal: AbortSignal) {
  const work = project.value;
  if (!work || target.workId !== work.id) throw Error("故事板作品已切换，请重新选择目标。");
  const check = () => {
    signal.throwIfAborted();
    if (work !== project.value || loading.value || workBusy.value || importOpen.value || props.scriptRequest || adoptingVersion.value) {
      throw Error("故事板已切换或正在导入，请先完成当前操作。");
    }
  };
  check();
  if (!/^writing-[\w-]+$/.test(nodeId)) throw Error("写作脚本节点标识无效。");
  await flushSave();
  check();
  const snapshot = await useWorkspaceFiles(props.directory).readTextSnapshot("assets/" + nodeId + "/shots.json", { signal });
  check();
  const raw = JSON.parse(snapshot.text);
  if (raw?.writingSync?.sourceId !== chapter.id || raw?.originalScript !== chapter.text.replace(/^\uFEFF/, "")) {
    throw Error("脚本来源或拍摄稿已变化，请重新送入。");
  }
  const origin = { canvasPath: target.canvasPath, nodeId };
  const next = !target.episodeId && work.kind === "series";
  const ep = next ? createBoardEpisode(chapter.title.replace(/ · 拍摄剧本$/, "")) : work.episodes.find(item => item.id === target.episodeId);
  if (!ep) throw Error("目标集已变更，请重新选择。");
  const draft = importShotDocument(raw, work, chapter.title, origin);
  const update = planScriptUpdate(ep, draft.scenes, undefined, work.assetCatalog);
  if (!next && (update.conflicts.length || !initialPlaceholder(ep) && !linkedEpisode(ep, origin))) {
    openEpisode(ep);
    openScriptImport(origin);
    return update.conflicts.length ? `有 ${update.conflicts.length} 处差异，请核对后应用到本集。` : "此集已有其他内容，请核对分镜后应用。";
  }
  if (next) work.episodes.push(ep);
  openEpisode(ep);
  commitImport(draft, update);
  await persist();
  return "";
}

async function importWritingAssets(assets: WritingScriptContext["assets"]) {
  const work = project.value;
  if (!work) throw Error(error.value || "请先在故事板创建或打开一部作品。");
  if (workBusy.value || loading.value) throw Error("故事板正在切换作品，请稍后再试。");
  const key = (item: { kind?: string; name: string }) => item.kind + ":" + item.name.normalize("NFKC").trim().toLowerCase();
  const known = new Set([...(work.assetCatalog ?? []), ...work.assets].map(key));
  const newKeys = new Set<string>();
  const entries = assets.flatMap(asset => {
    if (known.has(key(asset)) || newKeys.has(key(asset))) return [];
    newKeys.add(key(asset));
    const family = createAssetFamily(asset.kind, asset.name);
    family[0]!.prompt = asset.description;
    return family;
  });
  const added = newKeys.size;
  if (added) {
    const ids = new Set(entries.map(entry => entry.id));
    await persist(() => {
      if (work !== project.value || [...(work.assetCatalog ?? []), ...work.assets].some(entry => newKeys.has(key(entry)))) {
        throw Error("资产目录已变化，请重新同步。");
      }
      work.assetCatalog = [...(work.assetCatalog ?? []), ...entries];
      return {
        undo() { work.assetCatalog = work.assetCatalog?.filter(entry => !ids.has(entry.id)); },
        confirms(items) {
          const saved = items.find(item => item.id === work.id)?.assetCatalog;
          return !!saved && entries.every(entry => saved.some(item => item.id === entry.id));
        },
      };
    }).catch(cause => {
      if (!(cause instanceof BoardSaveOutcomeUnknown)) throw cause;
      error.value = "资产中心保存结果无法确认，请重新打开故事板后核对新增资产。";
      throw Error(error.value);
    });
  }
  return `「${work.title}」资产中心新增 ${added} 项` + (added < assets.length ? `，同名跳过 ${assets.length - added} 项` : "");
}
async function flushSave(reason?: "leave") {
  if (pending.value || saving.value) await persist();
  if (reason === "leave" && workActionWait.value) {
    const error = new Error("故事板仍有任务执行中，请先停止分析或等待完成，再离开项目。");
    error.name = "WorkspaceTaskRunning";
    throw error;
  }
}
function fail(cause:unknown) { notice.value = cause instanceof Error ? cause.message : String(cause); }
async function reload() {
  try { await load(preferredWorkId); notice.value = project.value ? "" : "当前项目还没有分镜作品。"; } catch (cause) { fail(cause); }
}
function showNewWork() {
  notice.value = "";
  newWorkOpen.value = true;
}
async function changeWork(change: () => Promise<void>, showOverview: boolean) {
  if (workControlsDisabled.value) return;
  workBusy.value = true;
  assetsOpen.value = false;
  importOpen.value = false;
  tasksOpen.value = false;
  mergeOpen.value = false;
  boardAgent.visible.value = false;
  boardAgent.scope.value = undefined;
  boardAgent.host.value = undefined;
  boardAgent.trigger.value = undefined;
  try {
    await flushSave();
    if (workActionWait.value) throw new Error(workActionWait.value);
    await change();
    notice.value = "";
    overview.value = showOverview;
    newWorkOpen.value = false;
  } catch (cause) { fail(cause); }
  finally { workBusy.value = false; }
}
async function createWork(input: BoardSetupInput) {
  await changeWork(() => create(input), newWorkOpen.value || input.kind === "series");
}
async function openWork(id: string) {
  if (project.value?.id === id) return;
  await changeWork(() => open(id), true);
}
async function removeWork() {
  const work = project.value;
  if (!work || workControlsDisabled.value || workHasPendingMedia.value) return;
  const confirmed = await ElMessageBox.confirm(
    `要删除「${work.title}」吗？该作品的场次、分镜和生成记录将移除，素材文件会保留。`,
    "删除作品",
    { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消", closeOnClickModal: false },
  ).then(() => true, () => false);
  if (!confirmed || project.value !== work || workHasPendingMedia.value) return;
  await changeWork(() => {
    if (workHasPendingMedia.value) throw new Error("请等生成任务结束再删除。");
    return remove(work.id);
  }, true);
}
function openEpisode(item:BoardEpisode) {
  episodeId.value = item.id; sceneId.value = ""; shotId.value = ""; overview.value = false;
  if (props.scriptRequest) {
    openScriptImport(props.scriptRequest);
    emit("finishScriptRequest");
  }
}
function openScriptImport(source?: ScriptLocation) {
  importSource.value = source ? { canvasPath: source.canvasPath, nodeId: source.nodeId } : undefined;
  importOpen.value = true;
}
watch([() => props.scriptRequest, boardLoaded, workBusy, loading, () => project.value?.id], () => {
  if (!props.scriptRequest || !boardLoaded.value || workBusy.value || loading.value || !project.value) return;
  if (works.value.length === 1 && project.value.episodes.length === 1) {
    openEpisode(project.value.episodes[0]!);
  } else { overview.value = true; }
});
watch([originalOpen, shot], async ([active, current], _previous, onCleanup) => {
  originalText.value = "";
  originalError.value = "";
  if (!active || !current?.scriptSource) return;
  const { canvasPath, nodeId, shotKey } = current.scriptSource;
  const controller = new AbortController(), { signal } = controller;
  onCleanup(() => controller.abort());
  try {
    const nodes = await props.readNodes(props.directory, { canvasPath, signal });
    if (!nodes.some(node => node.nodeId === nodeId && node.nodeType === "remote-shotScriptNode")) throw new Error("来源脚本节点已移走或删除。");
    if (!nodeId || /[\\/:\u0000-\u001f]/.test(nodeId) || nodeId === "." || nodeId === "..") throw new Error("脚本节点标识无效。");
    const doc = normalizeShotDocument(await useWorkspaceFiles(props.directory).readJson("assets/" + nodeId + "/shots.json", signal));
    signal.throwIfAborted();
    const link = doc.writingSync;
    const stableId = link && (Object.entries(link.legacyKeys ?? {}).find(([, key]) => key === shotKey)?.[0] ?? shotKey);
    const template = stableId && originalShotTemplates(doc).get(stableId);
    const originalKey = link ? template && originalClipIdentity(template)?.key : shotKey;
    const clip = originalKey && originalClipTexts(doc.originalScript ?? "").get(originalKey);
    if (clip) { originalText.value = clip; return; }
    const item = doc.shots.find(source => source.id === (stableId || shotKey) || (!link && doc.mode === "original" && originalClipIdentity(source)?.key === shotKey));
    if (!item) throw new Error("当前脚本中找不到这条分镜的原稿。");
    originalText.value = [
      ["时长", item.duration + " 秒"], ["画面", item.description], ["景别", item.shotSize], ["摄影参数", item.lens],
      ["运镜", item.camera], ["光影", item.lighting], ["对白", dialogueText(item)], ["声音", item.sound],
      ["图片提示词", item.imagePrompt], ["视频提示词", item.videoPrompt],
    ].filter(([, value]) => value).map(([label, value]) => label + "：" + value).join("\n\n");
  } catch (cause) {
    if (!signal.aborted) originalError.value = cause instanceof Error ? cause.message : "读取原稿失败。";
  }
});
function chooseEpisode(id:string) { const item = project.value?.episodes.find(item=>item.id===id); if (item) openEpisode(item); }
function selectShot(selectedScene:BoardScene, selected:BoardShot) { sceneId.value=selectedScene.id; shotId.value=selected.id; }
function selectAgentShot(epId: string, id: string) {
  const ep = episode.value;
  if (!ep || ep.id !== epId) return;
  const group = ep.scenes.find(item => item.shots.some(shot => shot.id === id));
  const item = group?.shots.find(shot => shot.id === id);
  if (group && item) { overview.value = false; selectShot(group, item); }
}
async function nameFor(title:string, value:string) {
  const result = await ElMessageBox.prompt("名称",title,{inputValue:value,inputPattern:/\S/,inputErrorMessage:"请输入名称",confirmButtonText:"保存",cancelButtonText:"取消"}).catch(()=>null);
  return result && "value" in result ? String(result.value).trim().slice(0,160) : "";
}
async function rename(item:{name:string},label:string) {
  const name = await nameFor("重命名"+label,item.name);
  if (name) item.name=name;
}
function editOpeningBlocking(group: BoardScene) {
  if (workBusy.value || loading.value) return;
  openingBlockingScene.value = group;
  openingBlockingDraft.value = group.openingBlocking ?? "";
  openingBlockingError.value = "";
}
function closeOpeningBlocking() {
  if (!openingBlockingSaving.value) openingBlockingScene.value = undefined;
}
async function saveOpeningBlocking() {
  const group = openingBlockingScene.value;
  if (!group || openingBlockingSaving.value) return;
  if (workBusy.value || loading.value || !episode.value?.scenes.includes(group)) {
    openingBlockingError.value = "场次已切换，请重新打开开场走位。";
    return;
  }
  const previous = group.openingBlocking;
  const value = openingBlockingDraft.value.trim() || undefined;
  openingBlockingSaving.value = true;
  openingBlockingError.value = "";
  group.openingBlocking = value;
  try {
    await persist();
    openingBlockingScene.value = undefined;
  } catch (cause) {
    group.openingBlocking = previous;
    openingBlockingError.value = cause instanceof Error ? cause.message : "开场走位保存失败。";
  } finally {
    openingBlockingSaving.value = false;
  }
}
async function addEpisode() {
  const work=project.value;
  if (!work || work.kind!=="series") return;
  const name=await nameFor("添加剧集","第 "+(work.episodes.length+1)+" 集");
  if (!name) return;
  const item=createBoardEpisode(name); work.episodes.push(item); openEpisode(item);
}
async function addScene() {
  const ep=episode.value; if (!ep) return;
  const name=await nameFor("添加场次","场景 "+(ep.scenes.length+1)); if (!name) return;
  const item=createBoardScene(name); ep.scenes.push(item); sceneId.value=item.id; shotId.value="";
}
function removeSceneReason(group: BoardScene) {
  if (workBusy.value || loading.value) return "请等作品载入或切换完成";
  if (adoptingVersion.value) return "请等视频采用完成再删除";
  if (group.shots.some(shotBusy)) return "请等场景中的生成任务结束再删除";
}
async function removeScene(group: BoardScene) {
  const currentEpisode = episode.value;
  if (!currentEpisode?.scenes.includes(group) || removeSceneReason(group)) return;

  const name = group.name;
  const shotIds = group.shots.map(item => item.id);
  const confirmed = await ElMessageBox.confirm(
    `要删除「${name}」吗？该场景及其中的 ${shotIds.length} 条分镜和生成记录将从作品中移除。素材文件会保留。`,
    "删除场景",
    { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消", closeOnClickModal: false },
  ).then(() => true, () => false);
  if (!confirmed || episode.value !== currentEpisode) return;

  const scenes = currentEpisode.scenes;
  const index = scenes.indexOf(group);
  if (index < 0) return;
  const blocked = removeSceneReason(group);
  if (blocked) {
    notice.value = blocked;
    return;
  }
  if (group.name !== name || group.shots.length !== shotIds.length || group.shots.some((item, at) => item.id !== shotIds[at])) {
    notice.value = "场景内容已变化，请重新确认删除。";
    return;
  }

  const selected = scene.value === group;
  scenes.splice(index, 1);
  if (selected) {
    sceneId.value = (scenes[index] ?? scenes[index - 1])?.id ?? "";
    shotId.value = "";
  }
  await persist().catch(fail);
}
async function addShot(item:BoardScene, at:number) {
  const name=await nameFor("添加分镜","镜头 "+(item.shots.length+1)); if (!name) return;
  const next=createBoardShot(name); item.shots.splice(at,0,next); selectShot(item,next);
}
async function removeShot() {
  const group = scene.value;
  const current = shot.value;
  if (!group || !current || shotBusy(current)) return;

  const confirmed = await ElMessageBox.confirm(
    `要删除「${current.name}」吗？该分镜及其生成记录将从作品中移除。`,
    "删除分镜",
    { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消", closeOnClickModal: false },
  ).then(() => true, () => false);
  if (!confirmed || scene.value !== group || shot.value !== current || shotBusy(current)) return;

  const index = group.shots.indexOf(current);
  if (index < 0) return;
  group.shots.splice(index, 1);
  sceneId.value = group.id;
  shotId.value = (group.shots[index] ?? group.shots[index - 1])?.id ?? "";
  await persist().catch(fail);
}
async function restoreMergedShot() {
  const current = shot.value, group = scene.value;
  if (!current || !group || mergeDisabled.value || shotBusy(current)) return;
  const plan = planShotRestore(current);
  if (!plan) return;
  const restored = [...plan.shots];
  if (plan.reason) {
    const baseline = JSON.stringify(current);
    const confirmed = await ElMessageBox.confirm(
      plan.reason + "。拆回时会把「" + current.name + "」作为独立分镜放在原镜头后，保留其设计、素材和记录，场次时长会增加 " + boardMergeDuration(plan.shots) + " 秒。",
      "拆回并保留合并镜", { confirmButtonText: "拆回并保留", cancelButtonText: "取消", closeOnClickModal: false },
    ).then(() => true, () => false);
    if (!confirmed || scene.value !== group || shot.value !== current) return;
    if (mergeDisabled.value || shotBusy(current) || JSON.stringify(current) !== baseline) {
      notice.value = "镜头或任务状态已变化，请重新确认拆回。";
      return;
    }
    const { mergedFrom, ...independent } = current;
    restored.push(independent);
  }
  const index = group.shots.indexOf(current);
  if (index < 0) return;
  group.shots.splice(index, 1, ...restored);
  selectShot(group, group.shots[index]!);
  notice.value = plan.reason ? "已拆回原镜头，合并镜作为独立分镜保留在其后。" : "已拆回原镜头，逐格导演设计和草稿已保留。";
  void persist().catch(fail);
}
function applyShotMerge(id: string, sourceIds: string[], merged: BoardShot) {
  const group = scene.value;
  const index = group?.shots.findIndex(item => item.id === sourceIds[0]) ?? -1;
  if (mergeDisabled.value || group?.shots.some(item => sourceIds.includes(item.id) && shotBusy(item))) {
    notice.value = "请等所选镜头的任务或作品切换完成再合并。";
    mergeOpen.value = false;
    return;
  }
  if (!group || group.id !== id || index < 0 || !sourceIds.every((sourceId, i) => group.shots[index + i]?.id === sourceId)) {
    notice.value = "所选镜头的顺序已变化，请重新合并。";
    return;
  }
  group.shots.splice(index, sourceIds.length, merged);
  selectShot(group, merged);
  mergeOpen.value = false;
  notice.value = "已将 " + sourceIds.length + " 镜合并为 " + merged.duration + " 秒长分镜，并写入优化后的提示词。";
  void persist().catch(fail);
}
function setDuration(event:Event) {
  const input=event.target as HTMLInputElement, value=input.valueAsNumber;
  if (!shot.value) return;
  if (!Number.isFinite(value) || value<=0 || value>120) { input.value=String(shot.value.duration); notice.value="时长应大于 0 秒且不超过 120 秒。"; return; }
  shot.value.duration=value;
}
function applyImport(draft: BoardImport, update?: ReturnType<typeof planScriptUpdate>) {
  commitImport(draft, update);
  void persist().catch(fail);
}
function commitImport({ scenes, assets, assetCatalog, script }: BoardImport, update?: ReturnType<typeof planScriptUpdate>) {
  const work=project.value, ep=episode.value;
  if (!work || !ep || !scenes.length) return;
  work.assets.push(...assets);
  if (assetCatalog) work.assetCatalog = assetCatalog;
  if (update) applyScriptScenes(ep, update.scenes);
  else ep.scenes.push(...scenes);
  const focus = update?.firstShotId || scenes[0]!.shots[0]?.id;
  const selected = ep.scenes.find(group => group.shots.some(item => item.id === focus));
  if (selected && focus) { sceneId.value = selected.id; shotId.value = focus; }
  importOpen.value = false;
  const count = scenes.reduce((sum, scene) => sum + scene.shots.length, 0);
  notice.value = update ? `已应用脚本：新增 ${update.added} 镜，更新 ${update.updated} 镜，资产中心新增 ${script?.addedAssets ?? 0} 项。` : `已导入 ${scenes.length} 场、${count} 条分镜。`;
}
onMounted(async () => {
  try {
    await load(preferredWorkId);
    overview.value = project.value?.kind === "series" || works.value.length > 1;
  } catch (cause) { fail(cause); }
  finally { boardLoaded.value = true; }
});
function beforeUnload(event: BeforeUnloadEvent) {
  if (!pending.value && !saving.value && !workActionWait.value) return;
  event.preventDefault();
  event.returnValue = "";
}
onMounted(()=>window.addEventListener("beforeunload",beforeUnload));
onScopeDispose(()=>{ clearTimeout(timer); window.removeEventListener("beforeunload",beforeUnload); });
defineExpose({flushSave,boardLoaded,importWritingAssets,writingBoardOptions,importWritingShots,multipleWorks:computed(()=>works.value.length>1),selectableMedia,handbookWork:project,workTitle:computed(()=>project.value?.title),openAgent,closeAgent:()=>{boardAgent.visible.value=false;}});
</script>
<style scoped lang="scss">
.originalClipText { white-space: pre-wrap; overflow-wrap: anywhere; max-height: 65vh; overflow: auto; font: inherit; line-height: 1.65; }
.storyboardPanel {
  --board-mark:var(--lum-accent);
  --boardMeta:color-mix(in srgb, var(--lum-muted) 76%, var(--lum-text));
  position:absolute; inset:0; width:calc(100% - var(--agentWidth,0px)); overflow:auto; container:storyWork / inline-size; color:var(--lum-text);
  background:transparent;
  .boardShell {
    padding: var(--workspace-panel-top,60px) 14px 14px; max-width:2280px; margin:auto;
    &:has(> .boardSetup) {
      min-height: 100%;
      box-sizing: border-box;
      display:flex;
      flex-direction:column;
      > .boardSetup { margin-block:auto; }
    }
  }
  h1,h2,p { margin:0; } h1 { font-size:clamp(18px,1.5vw,23px); line-height:1.25; } h2 { font-size:17px; }
  .workHeader,.workTitle,.headerButtons,.shotHeader { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
  .workHeader,.sceneTree,.videoColumn,.editColumn,.noShot {
    box-sizing:border-box; min-width:0; color:var(--studio-ink);
    background:var(--studio-pane); border:1px solid var(--studio-edge); border-radius:16px;
    box-shadow:var(--studio-shadow); backdrop-filter:var(--studio-blur);
  }
  .workHeader,.shotHeader { justify-content:space-between; }
  .workHeader {
    flex:none; margin-bottom:12px; padding:10px 16px;
    .cover {
      display:grid; place-items:center; flex:none; width:40px; height:40px; border-radius:9px;
      background-size:cover; background-position:center; background-color:var(--studio-tint);
      border:1px solid var(--studio-line); color:var(--studio-accent);
    }
    .headerButtons button {min-height:32px; font-size:13px; background:var(--studio-soft); border-color:var(--studio-line);}
    .headerButtons svg,.saveStatus svg {color:var(--studio-accent);}
  }
  .workTitle {
    flex:1 1 250px;
    min-width:0;
    flex-wrap:nowrap;
    gap:10px;
    > div {min-width:0;}
    h1 {margin-top:2px;font-size:18px;}
  }
  .workTitle h1,.workTitle small,.shotHeader h2 span,.shotTitle small {display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  small,.saveStatus,.selectedNames {color:var(--boardMeta);font-size:12px;}
  .saveStatus {display:inline-flex;align-items:center;gap:3px;flex:none;align-self:flex-end;margin-bottom:2px;}
  .headerButtons button,.workHeader button,.shotHeader button,.noShot button,.notice button,.episodeList button,.workChoices button { display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12px;color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:7px;padding:6px 10px;cursor:pointer; }
  .headerButtons {
    button:enabled:hover {color:var(--lum-link);background:var(--lum-hover);}
    button:disabled {cursor:not-allowed;opacity:.55;}
  }
  button:focus-visible,select:focus-visible,input:focus-visible { outline:2px solid var(--lum-link);outline-offset:2px; }
  .boardDesk {
    --board-mark:var(--studio-accent);
    display:grid; grid-template-columns:clamp(208px,16cqw,282px) minmax(0,1fr) clamp(224px,19cqw,350px);
    gap:12px; align-items:stretch;
  }
  .videoColumn {overflow:auto;scrollbar-width:thin;} .editColumn {overflow:hidden;}
  .submitTarget:not(:empty) {display:flex;align-items:center;justify-content:center;padding:10px;border-top:1px solid var(--studio-line);background:var(--studio-soft);}
  @container storyWork (min-width:891px) {
    .boardShell:has(.boardDesk) {display:flex;flex-direction:column;height:100%;box-sizing:border-box;}
    .boardDesk {flex:1 0 405px;grid-template-rows:minmax(0,1fr);min-height:405px;}
    .sceneTree,.videoColumn,.editColumn {min-height:0;}
    .editColumn {display:flex;flex-direction:column;}
    .editColumn>.boardTimeline {flex:1;overflow:auto;min-height:0;scrollbar-width:thin;align-content:start;}
    .shotHeader,.modeTarget,.submitTarget {flex:none;}
  }
  .workHeader,.boardDesk {
    small,.saveStatus {color:var(--studio-muted);}
    .headerButtons {
      button {color:var(--studio-ink);border-radius:8px;}
      button:enabled:hover {color:var(--studio-accent);background:var(--studio-hover);}
    }
    :is(button,select,input):focus-visible {outline-color:var(--studio-accent);}
  }
  .shotHeader {
    padding:14px 16px 10px;
    .shotTitle {flex:1 1 190px;min-width:0;max-width:100%;}
    h2 {display:flex;align-items:center;gap:4px;margin-top:3px;}
    .editName {color:var(--studio-muted);background:transparent;border:0;padding:4px;}
    .editName:hover {color:var(--studio-accent);background:var(--studio-hover);}
    .headerButtons button {background:var(--studio-soft);border-color:var(--studio-line);}
    .headerButtons .removeShot:enabled {color:var(--el-color-danger);}
    label {display:flex;align-items:center;gap:6px;font-size:12px;color:var(--studio-muted);}
    input {width:56px;padding:6px;color:var(--studio-ink);background:var(--studio-paper);border:1px solid var(--studio-line);border-radius:7px;font-variant-numeric:tabular-nums;}
  }
  .modeTarget {padding:0 16px 12px;min-height:32px;border-bottom:1px solid var(--studio-line);display:flex;align-items:end;}
  .sceneChoice {
    display:flex;align-items:center;flex-wrap:wrap;gap:6px;
    select {max-width:180px;border-radius:6px;padding:4px;border:1px solid var(--studio-line);background:var(--studio-paper);color:var(--studio-ink);}
    small {color:var(--studio-muted);}
  }
  .assetChip {
    display:inline-flex;min-width:0;max-width:100%;align-items:center;gap:5px;padding:3px 6px;
    border:1px solid var(--studio-line);border-radius:6px;color:var(--studio-accent);background:var(--studio-tint);
    span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  }
  .assetChip button {border:0!important;background:none!important;padding:0 2px!important;}
  .boardEdge {position:fixed;left:0;top:48%;display:grid;gap:2px;z-index:2;transform:translateX(calc(-100% + 10px));transition:transform .15s;}
  .boardEdge:hover,.boardEdge:focus-within {transform:translateX(0);}
  .boardEdge button {
    writing-mode:vertical-rl;letter-spacing:2px;background:var(--studio-paper);color:var(--studio-ink);
    border:1px solid var(--studio-edge);border-radius:0 8px 8px 0;padding:12px 6px;cursor:pointer;
    &:hover {color:var(--studio-accent);background:var(--studio-solid);}
  }
  @media (prefers-reduced-motion:reduce) { .boardEdge {transition:none;} }
  .notice {margin-block:10px;padding:12px;background:var(--studio-paper);color:var(--studio-ink);border:1px solid var(--studio-edge);border-radius:12px;overflow-wrap:anywhere;}
  .noShot {
    grid-column:2/-1;display:flex;flex-wrap:wrap;align-content:center;justify-content:center;align-items:center;gap:12px;min-height:240px;padding:24px;
    > svg,p {width:100%;color:var(--studio-muted);text-align:center;}
    button {background:var(--studio-soft);border-color:var(--studio-line);color:var(--studio-ink);}
    button:first-of-type {background:var(--studio-accent);color:var(--studio-solid);}
  }
  .boardShell .overview {
    min-width:0;box-sizing:border-box;
    background:var(--studio-pane); color:var(--studio-ink); border:1px solid var(--studio-edge);
    box-shadow:var(--studio-shadow); backdrop-filter:var(--studio-blur); border-radius:16px;
    --boardMeta:var(--studio-muted);
    .headerButtons button, .workChoices button, .episodeList button {
      background:var(--studio-soft); color:var(--studio-ink); border-color:var(--studio-line); border-radius:10px;
      &:enabled:hover { background:var(--studio-hover); border-color:var(--studio-accent); }
    }
    .episodeList button {
      padding:20px; border-radius:13px;
      small { color:var(--studio-accent); font-size:12px; font-weight:650; }
    }
    .overviewHeader h2 { font-size:20px; }
    padding:clamp(16px,2cqw,30px);
    p {max-width:68em;line-height:1.75;overflow-wrap:anywhere;color:var(--boardMeta);}
    .overviewHeader {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;}
    .removeWork:not(:disabled) {color:var(--el-color-danger);}
    button:disabled {opacity:.55;cursor:not-allowed;}
    .workChoices {
      display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:14px;
      button {max-width:100%;overflow-wrap:anywhere;}
      button[aria-current="true"] {border-color:var(--studio-accent);color:var(--studio-accent);background:var(--studio-tint);}
    }
    h3 {margin:18px 0 6px;font-size:14px;}
  }
  .episodeList {
    display:grid;grid-template-columns:repeat(auto-fill,minmax(min(212px,100%),1fr));gap:12px;margin-top:18px;
    button {display:grid;grid-template-columns:minmax(0,1fr);gap:8px;text-align:left;padding:16px;overflow-wrap:anywhere;border-color:var(--lum-line);}
    button:enabled:hover {border-color:var(--lum-link);}
    strong {font-size:15px;}
    span {color:var(--boardMeta);}
    .episodePlus {place-items:center;border-style:dashed;background:transparent;min-height:100px;}
  }
  @container storyWork (max-width:1120px){ .boardDesk {grid-template-columns:174px minmax(0,1fr) 180px;gap:10px;} .boardShell{padding-inline:10px;} .headerButtons {gap:5px;} .workHeader button {padding:6px 8px;} }
  @container storyWork (max-width:890px) {
    .boardDesk {grid-template-columns:168px minmax(0,1fr);gap:10px;}
    .sceneTree {grid-row:span 2;align-self:start;position:sticky;top:var(--workspace-panel-top,60px);max-height:calc(100dvh - var(--workspace-panel-top,60px) - 14px);}
    .videoColumn {grid-column:2;min-height:130px;max-height:360px;}
    .workHeader {padding:10px 12px;}
    .shotHeader {padding:12px;}
    .modeTarget {padding-inline:12px;}
  }
  @container storyWork (max-width:640px){ .boardEdge {display:none;} .workHeader button {font-size:12px;} .workHeader .headerButtons button svg {display:none;} .shotHeader .shotTitle {flex-basis:100%;} .boardDesk{display:flex;flex-direction:column;} .sceneTree,.videoColumn{position:static;min-height:0;max-height:240px;width:100%;} .workHeader .cover{display:none;} .saveStatus{font-size:11px;} .boardShell{padding:var(--workspace-panel-top,58px) 8px 68px;} }
}
</style>
