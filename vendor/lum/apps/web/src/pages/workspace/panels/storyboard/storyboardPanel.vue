<template>
  <section class="storyboardPanel" aria-label="故事板工作台">
    <div class="boardShell">
      <div v-if="loading && !project" role="status">正在读取项目故事板…</div>
      <boardSetup v-else-if="!project" :initialTitle="projectName" :busy="workBusy || loading || saving" :error="error || notice"
        @create="createWork" @open="reload" />
      <template v-else>
        <header class="workHeader">
          <div class="workTitle"><span v-if="project.styleId !== boardCustomStyleId" class="cover" :style="coverStyle"></span><div><small>{{ project.kind === "film" ? "单片" : "剧集" }} · {{ project.ratio }} · {{ project.styleId === boardCustomStyleId ? '自定义风格' : boardStyles.find(item => item.id === project?.styleId)?.name ?? project.styleId }}</small><h1>{{ project.title }}</h1></div></div>
          <div class="headerButtons"><button v-if="shot && !overview" @click="openAssets()">资产中心</button><button @click="tasksOpen=true">任务中心</button><el-popover trigger="click" :width="320" placement="bottom-end"><template #reference><button aria-label="Lum 外观设置"><icon-adjustments :size="16" /> 外观</button></template><lumAppearance /></el-popover><span role="status" class="saveStatus">{{ saving || pending ? "保存中…" : error ? "保存异常" : "已保存" }}</span><button :disabled="workBusy || loading" @click="overview = !overview">{{ overview ? "回到分镜" : "作品总览" }}</button></div>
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
          </button><button v-if="project.kind === 'series'" :disabled="workBusy" @click="addEpisode">＋ 添加剧集</button></div>
        </div>
        <div v-else-if="episode" class="boardDesk">
          <boardSceneTree :key="episode.id" :directory="directory" :episodes="project.episodes" :episode="episode" :series="project.kind === 'series'"
            :sceneId="scene?.id" :shotId="shot?.id" :assets="referenceMedia" :removeSceneReason="removeSceneReason" :openingBlockingDisabled="workBusy || loading"
            @episode="chooseEpisode" @import="importOpen = true" @select="selectShot" @selectScene="item => { sceneId = item.id; shotId = ''; }"
            @rename="rename" @addShot="addShot" @addScene="addScene" @removeScene="removeScene" @editOpeningBlocking="editOpeningBlocking" />
          <template v-if="shot">
            <main class="editColumn">
              <header class="shotHeader">
                <div><small>{{ episode.name }} / {{ scene?.name }}</small><h2>{{ shot.name }} <button class="editName" @click="rename(shot,'分镜')" aria-label="重命名分镜"><icon-pencil :size="14" /></button></h2></div>
                <div class="headerButtons">
                <button v-if="scene && scene.shots.length >= 2" @click="mergeOpen=true">合并分镜</button>
                <button v-if="canRestore" @click="restoreMergedShot">拆回原镜头</button>
                <button type="button" class="removeShot" :disabled="hasPendingShotMedia(shot)"
                  :title="hasPendingShotMedia(shot) ? '请等生成任务结束再删除' : undefined" @click="removeShot">删除分镜</button>
                <label>分镜时长 <input type="number" min="0.1" max="120" step="0.1" :value="shot.duration" @change="setDuration" aria-label="分镜时长" /> 秒</label></div>
              </header>
              <nav ref="modeTarget" class="modeTarget" aria-label="生成方式"></nav>
              <boardTimeline :key="shot.id" ref="timeline" :shot="shot" :directory="directory" :ratio="project.ratio" :stylePrompt="project.stylePrompt" :assets="selectableMedia" :mentionAssets="importMedia" :bindAssets="ids=>bindShotAssets(project!,shot!,ids)" :persist="persistCurrentWork">
                <template #references>
                  <button type="button" @click="openAssets(true)">@ 引用素材</button>
                  <button type="button" :disabled="!!referenceRequest || workBusy" :aria-busy="!!referenceRequest" @click="autoReferenceAssets">
                    {{ referenceRequest ? '正在分析素材…' : 'AI 自动引用素材' }}
                  </button>
                  <span v-if="referenceNotice" role="status">{{ referenceNotice }}</span>
                  <span v-for="asset in selectedAssets" :key="asset.id" class="assetChip">@{{ asset.name }} <button type="button" :aria-label="'移除引用 '+asset.name" @click="unreference(asset)">×</button></span>
                  <previousShotPanel v-if="previousShot" ref="previousShotControl" :previousShot="previousShot" :shot="shot" :assets="referenceMedia" :addAsset="addAsset" :directory="directory" :persist="persistCurrentWork" />
                </template>
                <template #settings>
                  <boardVideo v-if="historyTarget && modeTarget && submitTarget" ref="videoControls" :key="shot.id" :shot="shot" :directory="directory" :ratio="project.ratio" :prompt="videoPrompt" :submitTarget="submitTarget"
                    :historyTarget="historyTarget" :modeTarget="modeTarget" :assets="referenceMedia" :addAsset="addAsset" :persist="persistCurrentWork" :adoptVersion="adoptWorkVersion" :previousShot="previousShot" :usePreviousTail="usePreviousTail" />
                </template>
              </boardTimeline>
              <footer ref="submitTarget" class="submitTarget"></footer>
            </main>
            <aside ref="historyTarget" class="videoColumn" tabindex="-1" aria-label="当前分镜生成记录"></aside>
          </template>
          <div v-else class="noShot">
            <p>{{ scene ? "当前场次还没有分镜。" : "当前没有场景。" }}</p>
            <button v-if="scene" type="button" @click="addShot(scene, 0)">添加分镜</button>
            <button v-else type="button" @click="addScene">添加场次</button>
            <button type="button" @click="openAgent">AI 编剧</button>
          </div>
        </div>
        <div v-if="shot && !overview && !assetsOpen && !tasksOpen" class="boardEdge"><button @click="openAssets()">资产中心</button><button @click="tasksOpen=true">任务中心</button></div>
        <boardTasks v-if="tasksOpen" v-model="tasksOpen" :project="project" @locate="locateTask" @asset="(id,recordId) => openAssets(false,id,recordId)" />
        <boardShotMerge v-if="mergeOpen && scene && shot" :scene="scene" :shotId="shot.id" :directory="directory"
          :style="project.stylePrompt" :getTextModel="getAgentTextModel" @close="mergeOpen=false" @merge="applyShotMerge" />
        <boardScriptImport v-if="importOpen" v-model="importOpen" :directory="directory" :readNodes="readNodes" :readNode="readNode" :flushNodes="flushNodes" :assets="importMedia" :project="project" @apply="applyImport" />
        <boardAssets v-if="shot && assetsOpen" :key="shot.id" v-model="assetsOpen" :directory="directory" :shot="shot" :project="project" :persist="persistCurrentWork" :startPicker="assetPicker" :initialId="assetTarget" :initialRecord="assetRecord" @tasks="assetsOpen=false;tasksOpen=true" />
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
import { IconAdjustments, IconPencil } from "@tabler/icons-vue";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { modelKey } from "@lum/node-shared/useMediaModels";
import lumAppearance from "@/components/settings/panels/general/lumAppearance.vue";
import boardSceneTree from "./boardSceneTree.vue";
import boardTasks from "./boardTasks.vue";
import boardSetup from "./boardSetup.vue";
import previousShotPanel from "./previousShot.vue";
import boardTimeline from "./boardTimeline.vue";
import boardVideo from "./boardVideo.vue";
import boardAssets from "./boardAssets.vue";
import { provideAssetJobs } from "./boardAssetJobs";
import boardAgentDialog from "./boardAgentDialog.vue";
import { provideBoardAgent } from "./boardAgentContext";
import { availableAssets, shotAssetOptions, bindShotAssets, resolvedBoardAssetReferences } from "./boardAssetCatalog";
import { agentShotBaseline } from "./boardAgentStoryboard";
import { autoReferenceCandidates, autoReferenceInstruction, prepareAutoReferences, readAutoReferenceReply, referenceCandidateData, removeInlinePromptReference } from "./boardAutoReferences";
import { cameraShotContext } from "./boardCameraAnalysis";
import boardScriptImport from "./boardScriptImport.vue";
import boardShotMerge from "./boardShotMerge.vue";
import { boardCustomStyleId, boardStyles, createBoardEpisode, createBoardScene, createBoardShot, useBoardProject, type BoardEpisode, type BoardScene, type BoardShot, type BoardAsset, type BoardSetupInput, type BoardProjectChange } from "./boardProject";
import { hasPendingShotMedia } from "./boardShotMerge";
import { composeBoardVideoPrompt } from "./boardTimelineModel";
import type { BoardImport } from "./boardScriptSources";
import type { BoardVideoVersion } from "./boardVideoModel";
import type { DocumentNode, DocumentNodeOptions } from "../canvas/canvasFiles";

const props = defineProps<{
  directory: string; projectName: string;
  readNodes: (directory:string, options?: DocumentNodeOptions) => Promise<DocumentNode[]>;
  readNode: (directory:string, canvasPath:string, nodeId:string) => Promise<{label:string;outputs:{id:string;label:string;text:string}[]}>;
  flushNodes: () => Promise<void>;
  adoptVersion: (shot: BoardShot, version: BoardVideoVersion, commit: (link: NonNullable<BoardShot["canvasLink"]>) => Promise<void>) => Promise<void>;
  getAgentTextModel?: () => string | undefined;
}>();
provide("workspaceDirectory", () => props.directory);
const { project, works, loading, saving, error, load, open, save, create, remove } = useBoardProject(props.directory);
const boardAgent = provideBoardAgent();
const referenceAi = useNodeAi();
const referenceRequest = shallowRef<AbortController>();
const referenceNotice = ref("");
const notice = ref(""), overview = ref(false), assetsOpen = ref(false), importOpen = ref(false);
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
  return Boolean(item.prompt.trim() || item.imagePrompt?.trim() || item.segments.length || item.video?.versions.length);
}
const scene = computed(() => {
  const scenes = episode.value?.scenes ?? [];
  return scenes.find(item => item.id === sceneId.value) ?? scenes.find(item => item.shots.some(hasShotContent)) ?? scenes[0];
});
const shot = computed(() => {
  const shots = scene.value?.shots ?? [];
  return shots.find(item => item.id === shotId.value) ?? shots.find(hasShotContent) ?? shots[0];
});
watch([project, shot, overview, workBusy], () => {
  referenceRequest.value?.abort();
  referenceRequest.value = undefined;
  referenceNotice.value = "";
}, { flush: "sync" });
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
const assetPicker=ref(false),assetTarget=ref(""),assetRecord=ref("");
const selectedAssets=computed(()=>shot.value?.refs.flatMap(id=>project.value?.assets.find(a=>a.id===id)??[])??[]);
const referenceMedia=computed(()=>project.value?resolvedBoardAssetReferences(project.value):[]);
function addAsset(asset: BoardAsset) {
  project.value?.assets.push(asset);
}
const selectableMedia=computed(()=>project.value?availableAssets(project.value,shot.value):[]);
const importMedia=computed(()=>project.value?shotAssetOptions(project.value):[]);
const assetJobsRunning = provideAssetJobs(props.directory, project, persist);
const workHasPendingMedia = computed(() => project.value?.assetCatalog?.some(entry => entry.records.some(record => record.state === "pending")) ||
  project.value?.episodes.some(item => item.scenes.some(group => group.shots.some(hasPendingShotMedia))));
const workActionWait = computed(() => assetJobsRunning.value ? "请等资产生成结束再操作" :
  adoptingVersion.value ? "请等视频采用完成再操作" : undefined);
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
  const context = cameraShotContext(current);
  const remaining = 64 - current.refs.length;
  const candidates = autoReferenceCandidates(work, current);
  if (!context || remaining <= 0 || !candidates.length) {
    const existing = prepareAutoReferences(work, current, [], { assetIds: [] });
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
  const controller = new AbortController();
  referenceRequest.value = controller;
  referenceNotice.value = "";
  try {
    const key = props.getAgentTextModel?.();
    const models = await referenceAi.getModels();
    controller.signal.throwIfAborted();
    if (agentShotBaseline(current) !== baseline) throw new Error("分镜内容已变化，请重新分析素材。");
    const model = models.find(item => modelKey(item) === key) ?? models.find(item => item.isDefault) ?? models[0];
    if (!model) throw new Error("请先在设置中配置文本模型。");
    const { text } = await referenceAi.generate({
      directory: props.directory, providerId: model.providerId, modelId: model.modelId,
      signal: controller.signal, requireComplete: true, systemPrompt: autoReferenceInstruction,
      prompt: JSON.stringify({ 当前分镜: context, 已引用素材: alreadyReferenced, 可添加数量: remaining, 候选素材: supplied }),
    });
    controller.signal.throwIfAborted();
    if (project.value !== work || shot.value !== current || agentShotBaseline(current) !== baseline) {
      throw new Error("分镜内容已变化，请重新分析素材。");
    }
    const live = autoReferenceCandidates(work, current);
    const unchanged = new Set(referenceCandidateData(live).filter(item => allowed.get(item.id) === JSON.stringify(item)).map(item => item.id));
    const reply = readAutoReferenceReply(text);
    const result = prepareAutoReferences(work, current, live.filter(item => unchanged.has(item.asset.id)), reply);
    if (!result) {
      referenceNotice.value = reply.assetIds.some(id => allowed.has(id) && !unchanged.has(id)) ? "资产中心素材已变化，请重新分析。" : "没有找到匹配的新素材。";
      return;
    }
    current.refs = result.refs;
    current[result.promptField] = result.prompt;
    await persist();
    if (!controller.signal.aborted) referenceNotice.value = result.count ? `已自动引用 ${result.count} 个素材。` : "已将已有素材引用定位到提示词正文。";
  } catch (cause) {
    if (!controller.signal.aborted) referenceNotice.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (referenceRequest.value === controller) referenceRequest.value = undefined;
  }
}

function unreference(asset: BoardAsset) {
  const item=shot.value;if(!item)return;
  item.refs=item.refs.filter(id=>id!==asset.id);
  if(!selectedAssets.value.some(a=>a.name===asset.name)) {
    const names=selectableMedia.value.map(a=>a.name).concat(asset.name).filter(Boolean).sort((a,b)=>b.length-a.length);
    const strip=(s:string)=>s.split("@").map((part,i)=>i && names.find(n=>part.startsWith(n))===asset.name?part.slice(asset.name.length):i?"@"+part:part).join("");
    item.prompt=removeInlinePromptReference(item.prompt,asset.name,names);
    if (item.imagePrompt !== undefined) item.imagePrompt = removeInlinePromptReference(item.imagePrompt, asset.name, names);
    for (const frame of item.segments) {
      frame.scene = strip(frame.scene);
      if (frame.note) frame.note = strip(frame.note);
    }
  }
  void persist().catch(fail);
}
const videoPrompt = computed(()=>shot.value ? composeBoardVideoPrompt(shot.value, project.value?.stylePrompt) : "");
const coverStyle = computed(()=>({backgroundImage:"url(" + (boardStyles.find(style=>style.id===project.value?.styleId)?.image ?? "") + ")"}));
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
async function flushSave() {
  if (pending.value || saving.value) await persist();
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
}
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
  if (group.shots.some(hasPendingShotMedia)) return "请等场景中的生成任务结束再删除";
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
  if (!group || !current || hasPendingShotMedia(current)) return;

  const confirmed = await ElMessageBox.confirm(
    `要删除「${current.name}」吗？该分镜及其生成记录将从作品中移除。`,
    "删除分镜",
    { type: "warning", confirmButtonText: "删除", cancelButtonText: "取消", closeOnClickModal: false },
  ).then(() => true, () => false);
  if (!confirmed || scene.value !== group || shot.value !== current || hasPendingShotMedia(current)) return;

  const index = group.shots.indexOf(current);
  if (index < 0) return;
  group.shots.splice(index, 1);
  sceneId.value = group.id;
  shotId.value = (group.shots[index] ?? group.shots[index - 1])?.id ?? "";
  await persist().catch(fail);
}
const canRestore = computed(() => !!shot.value?.mergedFrom && !shot.value.video?.versions.length &&
  !shot.value.segments.some(frame => frame.imageTaskId || frame.imageResult || frame.imageHistory?.length));
function restoreMergedShot() {
  const current = shot.value, group = scene.value;
  if (!current?.mergedFrom || !group || !canRestore.value) return;
  const index = group.shots.indexOf(current);
  if (index < 0) return;
  group.shots.splice(index, 1, ...current.mergedFrom);
  selectShot(group, group.shots[index]!);
  void persist().catch(fail);
}
function applyShotMerge(id: string, sourceIds: string[], merged: BoardShot) {
  const group = scene.value;
  const index = group?.shots.findIndex(item => item.id === sourceIds[0]) ?? -1;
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
function applyImport({ scenes, assets, assetCatalog, script }: BoardImport) {
  const work=project.value, ep=episode.value;
  if (!work || !ep || !scenes.length) return;
  work.assets.push(...assets);
  if (assetCatalog) work.assetCatalog = assetCatalog;
  ep.scenes.push(...scenes);
  const first = scenes[0]!;
  sceneId.value = first.id;
  shotId.value = first.shots[0]?.id ?? "";
  importOpen.value = false;
  const count = scenes.reduce((sum, scene) => sum + scene.shots.length, 0);
  notice.value = `已导入 ${scenes.length} 场、${count} 条分镜${script ? `，资产中心新增 ${script.addedAssets} 项` : ""}。`;
  void persist().catch(fail);
}
onMounted(async () => {
  try {
    await load(preferredWorkId);
    overview.value = project.value?.kind === "series" || works.value.length > 1;
  } catch (cause) { fail(cause); }
});
function beforeUnload(event: BeforeUnloadEvent) {
  if (!pending.value && !saving.value) return;
  event.preventDefault();
  event.returnValue = "";
}
onMounted(()=>window.addEventListener("beforeunload",beforeUnload));
onScopeDispose(()=>{ referenceRequest.value?.abort(); clearTimeout(timer); window.removeEventListener("beforeunload",beforeUnload); });
defineExpose({flushSave,workTitle:computed(()=>project.value?.title),openAgent,closeAgent:()=>{boardAgent.visible.value=false;}});
</script>
<style scoped lang="scss">
.storyboardPanel {
  --board-mark:#b7f45a;
  position:absolute; inset:0; width:calc(100% - var(--agentWidth,0px)); overflow:auto; container:storyWork / inline-size; color:var(--lum-text);
  background-color:var(--lum-canvas); background-image:radial-gradient(var(--lum-dot) .7px,transparent .8px); background-size:16px 16px;
  .boardShell { padding:var(--workspace-panel-top,60px) clamp(10px,1vw,22px) 65px; max-width:2280px; margin:auto; }
  h1,h2,p { margin:0; } h1 { font-size:clamp(18px,1.5vw,23px); line-height:1.25; } h2 { font-size:17px; }
  .workHeader,.workTitle,.headerButtons,.shotHeader { display:flex; align-items:center; flex-wrap:wrap; gap:8px; }
  .workHeader,.shotHeader { justify-content:space-between; } .workHeader { margin-bottom:12px; }
  .cover {display:block;width:38px;height:38px;border-radius:9px;background-size:cover;background-position:center;background-color:var(--lum-panel);}
  .workTitle {min-width:0;} .workTitle h1 {overflow-wrap:anywhere;} small,.saveStatus,.selectedNames { color:var(--lum-muted);font-size:11px; }
  .headerButtons button,.workHeader button,.shotHeader button,.noShot button,.notice button,.episodeList button,.workChoices button { display:inline-flex;align-items:center;gap:5px;font:inherit;font-size:12px;color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:7px;padding:6px 10px;cursor:pointer; }
  button:focus-visible,select:focus-visible,input:focus-visible { outline:2px solid var(--lum-link);outline-offset:2px; }
  .boardDesk { display:grid;grid-template-columns:clamp(194px,16vw,282px) minmax(0,1fr) clamp(216px,19vw,350px); gap:10px;align-items:stretch; }
  .sceneTree,.editColumn,.videoColumn,.overview,.noShot { min-width:0; background:var(--lum-glass-sheen),var(--lum-glass); border:1px solid var(--lum-glass-line);border-radius:var(--lum-radius);box-shadow:var(--lum-glass-shadow);backdrop-filter:var(--lum-glass-filter); }
  .sceneTree,.videoColumn { align-self:start;position:sticky;top:8px;min-height:min(620px,66vh);max-height:calc(100vh - 158px); }
  .videoColumn {overflow:auto;scrollbar-width:thin;} .editColumn {overflow:hidden;}
  .submitTarget:not(:empty) { display:flex;align-items:center;justify-content:center;padding:9px;border-top:1px solid var(--lum-glass-line);background:var(--lum-glass-panel); }
  @container storyWork (min-width:891px) {
    .sceneTree,.videoColumn,.editColumn {height:calc(100dvh - 145px);max-height:none;min-height:405px;box-sizing:border-box;}
    .editColumn {display:flex;flex-direction:column;}
    .editColumn>.boardTimeline {flex:1;overflow:auto;min-height:0;scrollbar-width:thin;align-content:start;}
    .shotHeader,.modeTarget,.submitTarget {flex:none;}
  }
  .shotHeader {padding:12px 15px 8px;} .shotHeader h2 {display:flex;align-items:center;gap:3px;} .shotHeader .editName {background:none;border:0;padding:4px;}
  .shotHeader label {display:flex;align-items:center;gap:5px;font-size:12px;color:var(--lum-muted);} .shotHeader input {width:55px;padding:3px 5px;color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-line);border-radius:5px;}
  .shotHeader .removeShot:not(:disabled) {color:var(--el-color-danger);}
  .shotHeader .removeShot:disabled {opacity:.55;cursor:not-allowed;}
  .modeTarget {padding:0 14px;min-height:32px;border-bottom:1px solid var(--lum-glass-line);display:flex;align-items:end;}
  .assetChip {display:inline-flex;align-items:center;gap:3px;padding:1px 5px;border:1px solid var(--lum-glass-line);border-radius:12px;color:var(--lum-text);background:var(--lum-glass-input);}
  .assetChip button {border:0!important;background:none!important;padding:0 2px!important;}
  .boardEdge {position:fixed;left:0;top:48%;display:grid;gap:2px;z-index:2;transform:translateX(calc(-100% + 10px));transition:transform .15s;}
  .boardEdge:hover,.boardEdge:focus-within {transform:translateX(0);}
  .boardEdge button {writing-mode:vertical-rl;letter-spacing:2px;background:var(--lum-glass-panel);color:var(--lum-text);border:1px solid var(--lum-glass-line);border-radius:0 7px 7px 0;padding:10px 3px;cursor:pointer;}
  .notice,.overview,.noShot {padding:12px;margin:8px 0;} .notice {background:var(--lum-surface);border-radius:6px;}
  .overview {
    .overviewHeader {display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;}
    .removeWork:not(:disabled) {color:var(--el-color-danger);}
    button:disabled {opacity:.55;cursor:not-allowed;}
    .workChoices {
      display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-top:14px;
      button {max-width:100%;overflow-wrap:anywhere;}
      button[aria-current="true"] {border-color:var(--lum-link);color:var(--lum-link);}
    }
    h3 {margin:18px 0 6px;font-size:14px;}
  }
  .episodeList {display:flex;flex-wrap:wrap;gap:12px;margin-top:18px;} .episodeList button {display:grid;gap:9px;text-align:left;min-width:155px;padding:18px;}
  @container storyWork (max-width:1120px){ .boardDesk {grid-template-columns:174px minmax(0,1fr) 180px;gap:7px;} .boardShell{padding-inline:7px;} }
  @container storyWork (max-width:890px){ .boardDesk{grid-template-columns:165px minmax(0,1fr);} .videoColumn{grid-column:2;position:static;min-height:130px;} .sceneTree{grid-row:span 2;} }
  @container storyWork (max-width:640px){ .boardDesk{display:flex;flex-direction:column;} .sceneTree,.videoColumn{position:static;min-height:0;max-height:240px;width:100%;} .cover,.saveStatus{display:none;} .boardShell{padding-top:var(--workspace-panel-top,58px);} }
}
</style>
