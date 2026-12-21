<template>
  <el-dialog :modelValue="visible" title="AI 片场" appendToBody width="min(1340px, 96vw)" alignCenter
    :closeOnClickModal="false" :beforeClose="close">
    <section class="studio nodrag nopan" @pointerdown.stop @wheel.stop @keydown.stop>
      <header>
        <b>{{ scene.name || '未命名片场' }}</b>
        <span>{{ stage.shots.length }} 镜 · {{ cameras.length }} 个机位</span>
        <i />
        <el-button v-if="inputImage" @click="useInput">采用输入图</el-button>
        <el-button :disabled="running" @click="loadLibrary">从故事板导入</el-button>
        <div class="modes">
          <button :aria-pressed="stage.mode==='normal'" @click="stage.mode='normal'">普通</button>
          <button :aria-pressed="stage.mode==='precise'" @click="stage.mode='precise'">精细 · 白模</button>
        </div>
      </header>
      <div class="columns">
        <div class="left">
          <button class="map" :aria-pressed="entry===scene" @click="select(scene)">
            <mentionThumbnail v-if="overview?.image" :directory="directory" :thumbnail="{url:overview.image.path,mimeType:overview.image.mimeType}"/>
            <span v-else>在右侧导入或生成鸟瞰图</span><b>鸟瞰总览</b>
          </button>
          <div class="bar">
            <strong>场景机位</strong><i />
            <el-button size="small" :disabled="!overview?.image" @click="addCamera">＋ 选区取景</el-button>
          </div>
          <div class="cameras">
            <button v-for="item in cameras" :key="item.id" :aria-pressed="item===entry" @click="select(item)">
              <mentionThumbnail v-if="thumbnail(item)" :directory="directory" :thumbnail="thumbnail(item)!" />
              <span v-else>待取景</span><b>{{ item.name }}</b>
              <small>{{ locked(item) ? '已锁定' : item.records.some(r=>r.state==='pending') ? '生成中' : adoptedRecord(item)?.image ? '待定版' : '未出图' }}</small>
            </button>
          </div>
          <div v-if="entry.kind==='camera'" class="current">
            <div class="bar">
              <strong>{{ entry.name }}</strong><i/>
              <el-button size="small" @click="inspector?.openCapture()" :disabled="!overview?.image">调整取景</el-button>
              <el-button size="small" type="primary" :disabled="!canLock" @click="lock">{{ locked(entry) ? '更新定版' : '锁定机位' }}</el-button>
            </div>
            <p v-if="!canLock">在当前总览上取景，再生成或导入对应的成图。</p>
            <p v-else-if="directingChanged" role="status">调度已修改。更新定版后，分配的镜头才会使用新调度。</p>
            <div v-if="stage.mode==='precise'" class="bar">
              <span>{{ guide ? '将附带白模图，仅参考构图和遮挡。' : '可从 TrumanMap 导出图片到画布。未选图时只用普通机位参考。' }}</span>
              <el-button size="small" @click="picking = entry.id">{{ guide?.label || '选白模构图' }}</el-button>
              <button v-if="guide" @click="delete settings.guides[entry.id]">移除</button>
            </div>
          </div>
          <template v-if="stage.shots.length">
            <div class="bar">
              <strong>分配镜头</strong><i/>
              <el-button v-if="locked(entry)" size="small" @click="assignEmpty">将此机位用于未分配镜头</el-button>
            </div>
            <label class="shot" v-for="shot in stage.shots" :key="shot.id">
              <b>第 {{ shot.number }} 镜</b><span :title="shot.description">{{ shot.description || '暂无描述' }}</span>
              <select :value="assigned(shot.id) ? stage.assignments[shot.id] : ''" @change="assign(shot.id, ($event.target as HTMLSelectElement).value)">
                <option value="">沿用原资产</option>
                <option v-for="item in views" :value="item.id" :key="item.id">{{ item.name }}</option>
              </select>
            </label>
          </template>
        </div>
        <boardAssetEditor :key="entry.id" ref="inspector" :entry="entry" :parent="entry.kind==='camera' ? scene : undefined"
          :project="work" :directory="directory" :shot="story.shots[0]!" :stageShots="stage.shots" :stageCast="stage.cast" :persist="save" :listCanvasImages="listImages"
          @preview="preview=$event" @chooseCamera="addCamera" @close="entry===scene ? close() : select(scene)" />
      </div>
      <footer>
        <span v-if="error" role="alert">{{ error }}</span>
        <span v-else>{{ running ? '生成任务在后台继续，可关闭片场。' : stage.source ? '保存分配后，在脚本的 AI 片场确认应用。' : '回到画布后，点选机位图设为节点输出。' }}</span>
        <el-button type="primary" :loading="closing" @click="close">保存并返回</el-button>
      </footer>
    </section>
    <el-dialog v-if="library" :modelValue="true" title="导入故事板片场" appendToBody @close="library=undefined">
      <p>仅复制已采用的总览和对应机位，不改动故事板。导入后请逐个核对并锁定机位。</p>
      <el-button v-for="item in library" :key="item.entry.id" @click="importScene(item)">{{ item.label }}</el-button>
      <p v-if="!library.length">当前项目没有已采用的鸟瞰图。</p>
    </el-dialog>
    <boardImagePicker v-if="picking" :directory="directory" entryName="白模构图" :listCanvasImages="listImages"
      :applyImage="image=>useGuide(image)" @close="picking=''" />
    <el-dialog v-if="preview" :modelValue="true" title="查看原图" appendToBody width="85vw" @close="preview=undefined">
      <div class="large"><mentionThumbnail :directory="directory" :thumbnail="{url:preview.path,mimeType:preview.mimeType}"/></div>
    </el-dialog>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElButton, ElDialog, ElMessageBox } from "element-plus";
import { isSceneImage, type SceneStage, type SceneMedia, type SceneView } from "@lum/node-shared/sceneStage";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import type { ListCanvasImages } from "../canvas/canvasFiles";
import { createBoardScene, createBoardShot, readBoardProjects, type BoardProject } from "./boardProject";
import { adoptedRecord, newAssetEntry, importLegacyEntries, recordDirecting, type AssetEntry, type AssetRecord } from "./boardAssetCatalog";
import { copyAssetImage } from "./boardAssetImages";
import { cameraDirectionText } from "./boardCameraDirection";
import { sameCameraView } from "./boardCameraFraming";
import { withoutCast } from "./boardAssetRequest";
import { provideAssetJobs } from "./boardAssetJobs";
import boardAssetEditor from "./boardAssetEditor.vue";
import boardImagePicker from "./boardImagePicker.vue";

const props = defineProps<{
  visible: boolean; stage: SceneStage; directory: string; inputImage?: SceneMedia; persist: () => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const listImages = inject<ListCanvasImages>("lumStageImages", async () => []);
const files = useWorkspaceFiles(props.directory);
const stage = props.stage;
const lifetime = new AbortController();
const error = ref(""), closing = ref(false), picking = ref("");
const inspector = ref<InstanceType<typeof boardAssetEditor>>();
const preview = shallowRef<SceneMedia>();
const library = shallowRef<{ label: string; entry: AssetEntry; project: BoardProject }[]>();
function fail(cause: unknown) {
  error.value = cause instanceof Error ? cause.message : String(cause);
}
function adoptMedia(entry: AssetEntry, media: SceneMedia, source?: AssetRecord) {
  const record: AssetRecord = { id: crypto.randomUUID(), at: new Date().toISOString(), state: "ready", prompt: entry.prompt,
    ids: [], image: { path:media.path, mimeType:media.mimeType }, directing: recordDirecting(source) };
  entry.records.unshift(record);
  entry.adopted = record.id;
}
function newProject(): BoardProject {
  const place = newAssetEntry("scene", stage.name);
  place.prompt = stage.description;
  if (isSceneImage(stage.overview)) adoptMedia(place, stage.overview);
  return {
    lumStoryboard: true, version: 1, id: crypto.randomUUID(), title: stage.name, synopsis: stage.description, kind: "film",
    styleId: "custom", stylePrompt: "", ratio: stage.ratio || "16:9", assets: [], assetCatalog: [place],
    episodes: [{ id: crypto.randomUUID(), name: "工作流", scenes: [createBoardScene(stage.name)] }],
  };
}
// 项目仅存在片场节点内。引用工作区中的媒体，不写故事板文件。
stage.project ??= newProject();
const work = stage.project as BoardProject;
work.canvasStage ??= { mode: stage.mode, guides: {} };
const settings = work.canvasStage;
const story = work.episodes[0]!.scenes[0]!;
const scene = computed(() => work.assetCatalog!.find(item => item.kind === "scene")!);
const cameras = computed(() => work.assetCatalog!.filter(item => item.kind === "camera" && item.parentId === scene.value.id));
const activeId = ref("");
const entry = computed(() => cameras.value.find(item => item.id === activeId.value) ?? scene.value);
const overview = computed(() => adoptedRecord(scene.value));
const guide = computed(() => settings.guides[entry.value.id]);
watch(() => [stage.shots, stage.ratio], () => {
  work.ratio = stage.ratio || "16:9";
  story.shots = stage.shots.length ? stage.shots.map(shot => ({
    ...createBoardShot("第 " + shot.number + " 镜"), id: shot.id, duration: shot.duration,
    prompt: [shot.description, shot.shotSize, shot.lens, shot.camera, shot.lighting].filter(Boolean).join("\n"),
  })) : [createBoardShot("片场取景")];
}, { immediate: true });
watch(() => stage.mode, mode => { settings.mode = mode; }, { immediate: true, flush: "sync" });
watch(() => scene.value.name, name => { story.name = stage.name = name; }, { immediate: true });
watch(() => scene.value.prompt, value => { stage.description = value; });
watch(overview, record => {
  stage.overviewId = record?.id;
  stage.overview = record?.image;
}, { immediate: true });
const views = computed(() => stage.views.filter(view => view.overviewId === overview.value?.id));
function locked(item: AssetEntry) { return views.value.find(view => view.id === item.id); }
function thumbnail(item: AssetEntry) {
  const image = adoptedRecord(item)?.image ?? (item.capture?.source === overview.value?.id ? item.capture?.marked : undefined);
  if (image) return { url: image.path, mimeType: image.mimeType };
}
let saving = Promise.resolve();
async function save() {
  saving = saving.catch(() => {}).then(async () => {
    if (lifetime.signal.aborted) throw Error("片场已关闭，请返回原画布查看。");
    await nextTick();
    await props.persist();
  });
  return saving;
}
const running = provideAssetJobs(props.directory, computed(() => work), save);
let timer: ReturnType<typeof setTimeout> | undefined;
watch(() => [stage.project, stage.assignments, stage.views, stage.mode], () => {
  clearTimeout(timer);
  timer = setTimeout(() => void save().catch(fail), 600);
}, { deep: true });
onScopeDispose(() => { lifetime.abort(); clearTimeout(timer); });
async function close() {
  if (closing.value) return;
  closing.value = true;
  try {
    clearTimeout(timer);
    await save();
    picking.value = "";
    preview.value = library.value = undefined;
    emit("close");
  } catch (cause) { fail(cause); }
  finally { closing.value = false; }
}
function select(item: AssetEntry) { activeId.value = item.id; error.value = ""; }
async function addCamera() {
  if (!overview.value?.image) return;
  const camera = newAssetEntry("camera", "机位 " + String(cameras.value.length + 1).padStart(2, "0"), scene.value.id);
  work.assetCatalog!.push(camera);
  select(camera);
  await nextTick();
  inspector.value?.openCapture();
}
const canLock = computed(() => {
  const current = adoptedRecord(entry.value);
  return entry.value.kind === "camera" && current?.state === "ready" && isSceneImage(current.image)
    && !!current.capture && current.capture.source === overview.value?.id && !!entry.value.name.trim();
});
const directingChanged = computed(() => {
  const view = locked(entry.value);
  return view && JSON.stringify(view.directing) !== JSON.stringify(adoptedRecord(entry.value)?.directing);
});
async function lock() {
  const item = entry.value, current = adoptedRecord(item);
  if (!canLock.value || !current?.image || !current.capture) return;
  const capture = current.capture;
  if (!sameCameraView(capture, item.capture)) {
    if (!await ElMessageBox.confirm("采用图的拍摄参数和编辑区有差异。按采用图保存的原机位定版？", "核对机位").then(()=>true,()=>false)) return;
    if (entry.value !== item || current !== adoptedRecord(item) || !canLock.value) return;
  }
  const { box, point, target } = capture;
  const directing = recordDirecting(current);
  const direction = directing && capture.direction ? withoutCast(capture.direction) : capture.direction;
  const view: SceneView = {
    id: item.id, version: current.id, name: item.name, overviewId: capture.source, image: { ...current.image },
    directing,
    capture: { box: [...box], point: [...point], target: [...target], lens: capture.direction?.lens ?? capture.lens },
    instruction: [direction ? cameraDirectionText(direction, false) : "机位焦段 " + capture.lens + " mm", item.prompt].filter(Boolean).join("\n"),
  };
  stage.views = [...stage.views.filter(old => old.id !== item.id), view];
  const suggested = (item as AssetEntry & { suggestedShots?: string[] }).suggestedShots;
  for (const shot of stage.shots) {
    if ((suggested?.includes(shot.id) || stage.shots.length === 1) && !assigned(shot.id)) assign(shot.id, item.id);
  }
  await save().catch(fail);
}
function assigned(id: string) { return views.value.some(view => view.id === stage.assignments[id]); }
function assign(id: string, viewId: string) {
  if (viewId && views.value.some(view => view.id === viewId)) stage.assignments[id] = viewId;
  else delete stage.assignments[id];
}
function assignEmpty() {
  for (const shot of stage.shots) if (!assigned(shot.id)) assign(shot.id, entry.value.id);
}
async function useInput() {
  const image = props.inputImage;
  if (!isSceneImage(image)) return;
  try {
    const next = await copyAssetImage(files, image);
    if (props.inputImage?.path !== image.path || lifetime.signal.aborted) throw Error("输入图已变化，请重新选择。");
    adoptMedia(scene.value, next);
    select(scene.value);
    await save();
  } catch (cause) { fail(cause); }
}
async function useGuide(image: SceneMedia & { label: string }) {
  const id = picking.value;
  const copy = await copyAssetImage(files, image);
  if (!id || lifetime.signal.aborted || entry.value.id !== id || !isSceneImage(copy)) throw Error("请重新选择本机位的白模构图图像。");
  settings.guides[id] = { ...copy, label: image.label };
  await save();
}
async function loadLibrary() {
  try {
    const projects = await readBoardProjects(props.directory, lifetime.signal);
    library.value = projects.flatMap(project => {
      importLegacyEntries(project);
      return project.assetCatalog!.filter(item => item.kind === "scene" && isSceneImage(adoptedRecord(item)?.image))
        .map(entry => ({ label: project.title + " · " + entry.name, project, entry }));
    });
  } catch (cause) { fail(cause); }
}

async function importScene(item: { project: BoardProject; entry: AssetEntry }) {
  const selected = adoptedRecord(item.entry);
  if (!selected || !isSceneImage(selected.image) || running.value) return;
  if (overview.value && !await ElMessageBox.confirm("将采用新总览。旧图保留在生成记录，旧机位与关联镜头需重新核对。", "导入片场").then(()=>true,()=>false)) return;
  if (running.value || lifetime.signal.aborted) return;
  try {
    const root = scene.value;
    root.name = item.entry.name;
    root.prompt = item.entry.prompt;
    root.sceneMode = item.entry.sceneMode;
    adoptMedia(root, selected.image, selected);
    const source = root.adopted!;
    for (const child of item.project.assetCatalog ?? []) {
      if (child.kind !== "camera" || child.parentId !== item.entry.id) continue;
      const result = adoptedRecord(child);
      const capture = result?.capture ?? child.capture;
      if (!result || !isSceneImage(result.image) || capture?.source !== selected.id) continue;
      const next = newAssetEntry("camera", child.name, root.id);
      next.sceneMode = child.sceneMode;
      next.prompt = child.prompt;
      next.capture = { ...capture, source };
      adoptMedia(next, result.image, result);
      next.records[0]!.capture = JSON.parse(JSON.stringify(next.capture));
      work.assetCatalog!.push(next);
    }
    select(root);
    library.value = undefined;
    await save();
  } catch (cause) { fail(cause); }
}
</script>

<style scoped lang="scss">
.studio {
  height:min(79vh,900px); display:flex; flex-direction:column; gap:14px;
  color:var(--studio-ink); font-size:13px; line-height:1.5;
  header, footer, .bar, .modes { display:flex; gap:10px; align-items:center; flex-wrap:wrap; }
  header { b {font-size:17px;} span {color:var(--studio-muted);} }
  i { flex:1; }
  button:not(.el-button),select { font:inherit; color:inherit; background:var(--studio-soft); border:1px solid var(--studio-line); border-radius:8px; padding:6px 10px; cursor:pointer;
    &:enabled:hover {background:var(--studio-hover);}
    &[aria-pressed="true"] { color:var(--studio-accent); background:var(--studio-tint); border-color:var(--studio-accent); }
  }
  option { color: var(--studio-ink); background:var(--studio-solid); }
  .columns {
    min-height:0; flex:1; display:grid; grid-template-columns:minmax(0,1fr) minmax(390px,38%);
    background:var(--studio-pane);border:1px solid var(--studio-line);border-radius:14px;overflow:hidden;
    .left { overflow:auto; padding:16px; min-width:0; }
    .left .map { width:100%; height:clamp(175px,31vh,355px); display:grid; place-items:center; position:relative; padding:0; overflow:hidden;
      b { position:absolute; bottom:12px; left:12px; padding:4px 10px; border-radius:6px; background:#121b20ba; color:white; }
    }
    .left .map :deep(.mentionThumbnail) { width:100%; height:100%; min-height:0; }
    .left :deep(.mentionThumbnail img) { width:100%; height:100%; min-height:0; object-fit:contain; }
    .bar { padding:13px 0; }
    .cameras { display:grid; grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:10px;
      button {display:flex; flex-direction:column; gap:3px; min-width:0; text-align:left;
        :deep(img),span { width:100%; height:82px; object-fit:contain; border-radius:5px; background:#141b2240; display:grid; place-items:center; }
        b,small { width:100%; overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }
      }
    }
    .current { .bar { padding-bottom:5px; } p { color: var(--studio-muted); } }
    .shot { display:grid; grid-template-columns:65px 1fr minmax(130px,28%); align-items:center; gap:8px; padding-block:10px; border-top:1px solid var(--studio-line);
      span { overflow:hidden; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; }
      select { min-width:0; width:100%; }
    }
  }
  .modes {gap:4px;}
  footer {justify-content:space-between;span {flex:1;color:var(--studio-muted);} [role="alert"] {color:var(--el-color-danger);} }
  @media(max-width:820px) {
    .columns { display:block;overflow:auto; .left {overflow:visible;} }
  }
}
.large { display:grid; place-items:center; :deep(.mentionThumbnail) {width:100%;height:75vh;} :deep(.mentionThumbnail img) {object-fit:contain;} }
</style>
