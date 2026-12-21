<template>
  <el-dialog class="sceneDirectorDialog" :modelValue="true" appendToBody alignCenter width="min(1690px, 97vw)"
    :closeOnClickModal="false" :showClose="false" :beforeClose="close">
    <template #header="{ titleId }">
      <div class="stageHeader">
        <icon-movie :size="20" /><h2 :id="titleId">场景调度台</h2><span>{{ title }}</span>
        <button type="button" title="撤销上次编辑" :disabled="!history.length || disabled" @click="undo"><icon-arrow-back-up :size="16" />撤销</button>
        <button type="button" title="导出构图参考图 PNG" :disabled="disabled || exporting" @click="download"><icon-download :size="16" />导出构图</button>
        <button type="button" class="primaryAction" :disabled="disabled" @click="save">{{ busy ? '保存中…' : '保存调度' }}</button>
        <button type="button" aria-label="取消并关闭" :disabled="busy" @click="close"><icon-x :size="18" /></button>
      </div>
    </template>
    <div class="stageLayout" @keydown.stop>
      <main class="stageMain" @pointerdown.capture="commitField">
        <directorStage ref="stage" :src="src" :plan="draft" :assets="assets" :selected="selected" :time="time"
          :cameraMode="cameraMode" :disabled="disabled" :playing="playing" :tool="tool"
          @tool="setTool" @select="selectActor" @add="addActor" @begin="checkpoint" @move="editKey($event, true)"
          @camera="editCamera($event, true)" @route="applyRoute">
          <template v-if="$slots.thumbnail" #thumbnail="{ asset }"><slot name="thumbnail" :asset="asset" /></template>
        </directorStage>
        <directorTimeline :time="time" :duration="draft.duration" :lockedDuration="lockedDuration" :frames="frames"
          :trackName="cameraMode ? '机位' : actor?.name" :playing="playing" :disabled="disabled" :cameraMode="cameraMode"
          @insert="insert" @remove="removeFrame" @retime="retimeFrame" @duration="changeDuration" @seek="seek" @play="togglePlay" />
      </main>
      <directorInspector :plan="draft" :actor="actor" :assets="assets" :pose="key" :time="time" :tab="tab" :tool="tool" :disabled="disabled"
        :canAnalyze="!!analyze" :analyzing="analyzing" :analysisError="analysisError" :canInherit="!!previous?.actors.length"
        @begin="checkpoint" @pause="pause" @tab="changeTab" @tool="setTool" @select="selectActor" @edit="editKey" @actor="editActor" @bind="bind" @remove="removeActor"
        @camera="editCamera" @description="editDescription" @inherit="inherit" @analyze="runAnalysis" @cancel="cancelAnalysis" />
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ElDialog, ElMessage, ElMessageBox } from "element-plus";
import { IconArrowBackUp, IconDownload, IconMovie, IconX } from "@tabler/icons-vue";
import { actorAt, cameraAt, directorActor, poseJoints, poseNames, retimeDirecting, type DirectorActor, type DirectorAsset, type DirectorKey, type DirectorPoint, type SceneDirecting } from "../sceneDirector";
import directorStage from "./directorStage.vue";
import directorTimeline from "./directorTimeline.vue";
import directorInspector from "./directorInspector.vue";
import { drawActorRoute } from "../directorRoute";

const props = defineProps<{
  initial: SceneDirecting; src: string; assets: DirectorAsset[]; title?: string; busy?: boolean;
  analyze?: (plan: SceneDirecting, request: string, signal: AbortSignal) => Promise<SceneDirecting>;
  previous?: SceneDirecting; lockedDuration?: boolean;
}>();
const emit = defineEmits<{ close: []; save: [plan: SceneDirecting] }>();
const clone = (plan: SceneDirecting): SceneDirecting => JSON.parse(JSON.stringify(plan));
const draft = ref(clone(props.initial));
const time = ref(0);
const playing = ref(false);
const history = ref<string[]>([]);
const analyzing = ref(false);
const disabled = computed(() => !!props.busy || analyzing.value);
const analysisError = ref("");
const stage = ref<InstanceType<typeof directorStage>>();
let controller: AbortController | undefined;
let animation = 0;

// 画面和时间轴在 pointerdown 就切换角色、帧；先触发原输入框的 change。
function commitField(event: PointerEvent) {
  const field = document.activeElement;
  if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && field !== event.target &&
    (event.currentTarget as HTMLElement).closest(".sceneDirectorDialog")?.contains(field)) field.blur();
}
function pause() {
  playing.value = false;
  cancelAnimationFrame(animation);
}
function seek(value: number) {
  pause();
  time.value = frames.value.includes(value) || value === 0 || value === draft.value.duration
    ? value : frames.value.find(frame => frame.toFixed(2) === value.toFixed(2)) ?? value;
}
function togglePlay() {
  if (playing.value) return pause();
  if (disabled.value) return;
  const start = time.value >= draft.value.duration ? 0 : time.value;
  const began = performance.now();
  playing.value = true;
  function tick(now: number) {
    if (!playing.value) return;
    const seconds = start + (now - began) / 1000;
    time.value = Math.min(draft.value.duration, Math.round(seconds * 100) / 100);
    if (time.value === draft.value.duration) pause();
    else animation = requestAnimationFrame(tick);
  }
  animation = requestAnimationFrame(tick);
}
function checkpoint() {
  pause();
  const snapshot = JSON.stringify(draft.value);
  if (history.value.at(-1) === snapshot) return;
  if (history.value.length >= 24) history.value.shift();
  history.value.push(snapshot);
}
function undo() {
  if (disabled.value) return;
  if (history.value.at(-1) === JSON.stringify(draft.value)) history.value.pop();
  const snapshot = history.value.pop();
  if (!snapshot) return;
  pause();
  draft.value = JSON.parse(snapshot);
  time.value = Math.min(time.value, draft.value.duration);
}
function cancelAnalysis() {
  controller?.abort();
  controller = undefined;
  analyzing.value = false;
}
async function runAnalysis(request: string) {
  if (!props.analyze || disabled.value) return;
  pause();
  const active = new AbortController();
  controller = active;
  analyzing.value = true;
  analysisError.value = "";
  try {
    const plan = await props.analyze(clone(draft.value), request.trim(), active.signal);
    if (controller !== active) return;
    checkpoint();
    draft.value = clone(plan);
    time.value = 0;
  } catch (error) {
    if (!active.signal.aborted) analysisError.value = error instanceof Error ? error.message : "分析失败，请重试";
  } finally {
    if (controller === active) { analyzing.value = false; controller = undefined; }
  }
}
function close() {
  if (props.busy) return;
  pause();
  cancelAnalysis();
  emit("close");
}
function save() {
  if (disabled.value) return;
  pause();
  emit("save", clone(draft.value));
}
onBeforeUnmount(() => { pause(); cancelAnalysis(); });

type StageTab = "角色" | "表演" | "镜头" | "提示词";
type StageTool = "move" | "route" | "pose" | "gaze" | "attack";
const tab = ref<StageTab>("角色");
const tool = ref<StageTool>("move");
const cameraMode = computed(() => tab.value === "镜头");
const selected = ref(draft.value.actors[0]?.id ?? "");
const actor = computed(() => draft.value.actors.find(item => item.id === selected.value));
const key = computed(() => actor.value && actorAt(actor.value, time.value));
const track = computed(() => cameraMode.value ? draft.value.camera : actor.value?.keys);
const frames = computed(() => track.value?.map(frame => frame.time) ?? []);
const exporting = ref(false);
watch(() => draft.value.actors.map(item => item.id), ids => {
  if (!ids.includes(selected.value)) selected.value = ids[0] ?? "";
});
function setTool(value: StageTool) {
  pause();
  if (value !== "move") tab.value = "角色";
  tool.value = value;
}
function applyRoute(path: DirectorPoint[], aspect: number, end: number) {
  const item = actor.value;
  if (!item || disabled.value || tool.value !== "route" || end > draft.value.duration) return;
  try {
    const keys = drawActorRoute(item, path, aspect, time.value, end);
    checkpoint();
    item.keys = keys;
    time.value = end;
    tool.value = "move";
    ElMessage.success("路线已写入时间轴，可播放预览或撤销整笔");
  } catch (error) { ElMessage.warning(error instanceof Error ? error.message : "请重新绘制路线"); }
}
function changeTab(value: StageTab) {
  setTool("move");
  tab.value = value;
}
function selectActor(id: string) {
  pause();
  if (cameraMode.value || tab.value === "提示词") changeTab("角色");
  if (selected.value !== id) tool.value = "move";
  selected.value = id;
}
function addActor(position?: DirectorPoint, asset?: DirectorAsset) {
  if (disabled.value || draft.value.actors.length >= 24) return;
  checkpoint();
  const item = directorActor(asset, position?.x, position?.y);
  if (!asset) item.name = "角色 " + (draft.value.actors.length + 1);
  item.keys[0].time = time.value;
  draft.value.actors.push(item);
  selectActor(item.id);
}
function removeActor() {
  if (disabled.value || !actor.value) return;
  checkpoint();
  draft.value.actors = draft.value.actors.filter(item => item.id !== selected.value);
}
function bind(asset?: DirectorAsset) {
  if (!asset) return editActor({ assetId: undefined, image: undefined });
  const { name, assetId, image, form } = directorActor(asset);
  return editActor({ name, assetId, image, form });
}
async function editActor(patch: Partial<Pick<DirectorActor, "form" | "name" | "assetId" | "image">>) {
  const item = actor.value;
  if (disabled.value || !item) return;
  if (patch.form && item.form !== patch.form) {
    pause();
    try {
      await ElMessageBox.confirm(`切换后将重置“${item.name}”的 ${item.keys.length} 个关键帧骨架，包括自定义关节。站位、轨迹和表演说明会保留。`,
        "切换骨架类型", { type: "warning", confirmButtonText: "重置并切换", cancelButtonText: "取消" });
    } catch (reason) {
      if (reason !== "cancel" && reason !== "close") throw reason;
      return;
    }
    if (disabled.value || item !== actor.value) return;
  }
  checkpoint();
  if (patch.form && item.form !== patch.form) {
    const form = patch.form;
    for (const frame of item.keys) {
      frame.pose = poseNames(form)[0];
      frame.joints = poseJoints(form, frame.pose);
    }
  }
  Object.assign(item, patch);
}
function canEditFrame() {
  if (disabled.value || !track.value) return false;
  if (track.value.length < 64 || frames.value.includes(time.value)) return true;
  ElMessage.warning({ message: "此轨道已有 64 个关键帧，请先移除一个关键帧", grouping: true });
  return false;
}
function editKey(patch: Partial<DirectorKey>, dragging = false) {
  const item = actor.value;
  if (!item || !canEditFrame() || cameraMode.value) return;
  if (!dragging) checkpoint();
  let frame = item.keys.find(k => k.time === time.value);
  if (!frame) {
    frame = actorAt(item, time.value);
    frame.time = time.value;
    if (time.value < item.keys[0].time) frame.hidden = false;
    item.keys.push(frame);
    item.keys.sort((a, b) => a.time - b.time);
  }
  Object.assign(frame, patch);
}
function editCamera(point: DirectorPoint, dragging = false) {
  if (!cameraMode.value || !canEditFrame()) return;
  if (!dragging) checkpoint();
  const camera = draft.value.camera;
  const frame = camera.find(k => k.time === time.value);
  if (frame) Object.assign(frame, point);
  else {
    camera.push({ ...point, time: time.value });
    camera.sort((a, b) => a.time - b.time);
  }
}
function editDescription(patch: Partial<Pick<SceneDirecting, "motion" | "note">>) {
  if (disabled.value) return;
  checkpoint();
  Object.assign(draft.value, patch);
}
function insert() {
  if (cameraMode.value) editCamera(cameraAt(draft.value, time.value));
  else editKey({});
}
function removeFrame() {
  if (disabled.value || !track.value || (!cameraMode.value && track.value.length === 1)) return;
  const index = frames.value.indexOf(time.value);
  if (index < 0) return;
  checkpoint();
  track.value.splice(index, 1);
}
function retimeFrame(from: number, to: number) {
  const keys = track.value;
  const frame = keys?.find(k => k.time === from);
  if (!keys || !frame || disabled.value || from === to) return;
  if (keys.some(k => k !== frame && k.time.toFixed(2) === to.toFixed(2))) {
    ElMessage.warning(`${to.toFixed(2)} 秒已有关键帧，已保留原时间`);
    return;
  }
  checkpoint();
  frame.time = to;
  keys.sort((a, b) => a.time - b.time);
  time.value = to;
}
function changeDuration(duration: number) {
  if (disabled.value || props.lockedDuration || duration === draft.value.duration) return;
  checkpoint();
  time.value = Math.min(duration, time.value * (duration / draft.value.duration));
  draft.value = retimeDirecting(draft.value, duration);
}
function inherit() {
  if (!props.previous || disabled.value) return;
  checkpoint();
  const end = props.previous.duration;
  draft.value.actors = clone(props.previous).actors.map(item => ({ ...item, keys: [{ ...actorAt(item, end), time: 0 }] }));
  time.value = 0;
  selectActor(draft.value.actors[0]?.id ?? "");
}
async function download() {
  if (!stage.value || exporting.value) return;
  pause();
  exporting.value = true;
  try {
    await stage.value.exportImage();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : "导出构图参考图失败");
  } finally {
    exporting.value = false;
  }
}
</script>

<style lang="scss">
html body .el-dialog.sceneDirectorDialog,
html[data-lum-theme] body .el-dialog.sceneDirectorDialog {
  --stageAccent: #9ce6ce;
  --stageLine: #c8dbff26;
  --stageMuted: #a4b0c3;
  --stageText: #edf1fa;
  --stagePanel: #c8dbff0c;
  --el-dialog-padding-primary: 0px;
  height: min(970px, 95dvh);
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: 16px;
  background: linear-gradient(120deg, #252e3aef, #10151df5 64%, #162129f2);
  color: var(--stageText);
  color-scheme: dark;
  backdrop-filter: blur(28px) saturate(1.3);
  border: 1px solid #e3edf835;
  box-shadow: 0 24px 90px #0007, inset 0 1px 0 #ffffff12;
  text-align: left;
  font-size: 13px;
  line-height: 1.45;
  *, *::after, *::before { box-sizing: border-box; scrollbar-width: thin; scrollbar-color: #bccde64a transparent; }
  .el-dialog__header { padding: 0; border-bottom: 1px solid var(--stageLine); }
  .el-dialog__body {
    flex: 1;
    min-height: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    color: inherit;
    font: inherit;
  }
}
:where(.el-dialog.sceneDirectorDialog) {
  h2, h3, p { margin: 0; }
  h2 { font-size: 17px; font-weight: 600; }
  h3 { font-size: 13px; font-weight: 600; }
  :is(button, input, textarea, select) { font: inherit; min-width: 0; accent-color: var(--stageAccent); }
  :is(button, input:not([type=range]), textarea, select) {
    color: inherit;
    border: 1px solid var(--stageLine);
    background: var(--stagePanel);
    border-radius: 7px;
    padding: 6px 9px;
  }
  :is(input:not([type=range]), textarea, select) { background: #050a12a8; color: var(--stageText); }
  option { background: #171c26; color: var(--stageText); }
  textarea { resize: vertical; }
  :is(button, select):enabled { cursor: pointer; }
  :is(button, input, textarea, select):focus-visible { outline: 2px solid var(--stageAccent); outline-offset: 1px; }
  :is(button, input, textarea, select):disabled { opacity: .45; cursor: default; }
  button {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 30px;
    white-space: nowrap;
    transition: background .12s, border-color .12s;
    svg { flex: none; }
    &:enabled:hover { background: #c8dbff19; border-color: #c8dbff54; }
    &[aria-pressed=true] { color: var(--stageAccent); border-color: #9ce6ce56; background: #9ce6ce14; }
    &.primaryAction { background: var(--stageAccent); border-color: transparent; color: #102d29; font-weight: 600; padding-inline: 16px; }
    &.primaryAction:enabled:hover { background: #baf0de; }
  }
  .stageHeader {
    min-height: 56px;
    padding: 9px 16px;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 7px;
    > svg { color: var(--stageAccent); }
    span { color: var(--stageMuted); flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    button:not(.primaryAction) { background: transparent; border-color: transparent; }
  }
  .stageLayout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(300px, 27vw, 385px);
    flex: 1;
    min-height: 0;
    .stageMain {
      display: flex;
      flex-direction: column;
      min-width: 0;
      min-height: 0;
      background: #080c1240;
    }
  }
  @media (max-width: 830px) {
    .stageHeader { padding: 7px 10px; min-height: 46px; gap: 3px; h2 { font-size: 15px; } }
    .stageLayout { display: flex; flex-direction: column; overflow: auto; .stageMain { min-height: max(420px, 60dvh); } }
  }
}
</style>
