<template>
  <section class="blockingDirector">
    <div class="sourceRow">
      <strong>原图调度</strong>
      <select :value="selected?.id" :disabled="disabled || loading || !!plate || !!stage.directing || !choices.length" aria-label="调度底图"
        @change="picked = ($event.target as HTMLSelectElement).value">
        <option v-if="!choices.length" value="">请先准备场景图或画布图片</option>
        <option v-for="item in choices" :key="item.id" :value="item.id">{{ item.name }}</option>
      </select>
      <button type="button" class="open" :disabled="disabled || loading || !selected || !!issue" @click="open">
        <icon-movie :size="16" />{{ loading ? '读取原图…' : '场景调度台' }}
      </button>
      <button v-if="stage.directing" type="button" :disabled="disabled || loading" @click="emit('change')">移除本镜调度</button>
    </div>
    <p v-if="issue" class="issue" role="alert">{{ issue }}</p>
    <p v-else>
      <b>{{ stage.directing ? '本镜原图调度' : plate?.directing ? '定版机位调度' : '俯视站位' }}</b>
      <span v-if="active"> · {{ active.actors.length }} 个角色 · {{ active.camera.length }} 个机位关键帧</span>
      <span v-if="plate"> · 已锁定定版底图</span>
      <span v-else-if="stage.directing"> · 换底图前请移除本镜调度</span>
      <span v-else-if="selected?.directing"> · 已选图片附带调度，打开后可编辑为本镜草稿</span>
      <span> · 保存调度只更新草稿，点击「确认并同步」后生效</span>
    </p>
    <sceneDirector v-if="session" :src="session.src" :initial="session.plan" :assets="cast" :previous="previous" :busy="saving" lockedDuration
      :title="`镜 ${number} · ${scene.name} · 保存后请确认并同步`" :analyze="analyze" @save="save" @close="close">
      <template #thumbnail="{ asset }">
        <blockingThumbnail v-if="asset.image" :path="asset.image.path" :readFrame="readFrame" />
      </template>
    </sceneDirector>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { ElMessage } from "element-plus";
import { IconMovie } from "@tabler/icons-vue";
import type { NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import sceneDirector from "@lum/node-shared/sceneDirector.vue";
import { newDirecting, retimeDirecting, type DirectorAsset, type SceneDirecting } from "@lum/node-shared/sceneDirector";
import { isSceneImage, type SceneMedia } from "@lum/node-shared/sceneStage";
import { useSceneDirector } from "@lum/node-shared/useSceneDirector";
import type { ShotStage, StageFrame, StageScene } from "./blockingTypes";
import type { Shot, ShotAsset } from "./shotData";
import blockingThumbnail from "./blockingThumbnail.vue";

const props = defineProps<{
  shot: Shot; number: number; stage: ShotStage; scene: StageScene; assets: ShotAsset[];
  frameChoices?: (StageFrame & { label: string; directing?: SceneDirecting })[];
  plate?: { asset: ShotAsset; directing?: SceneDirecting }; previous?: SceneDirecting;
  disabled: boolean; readFrame: (path: string) => Promise<Blob>; directory: () => Promise<string>;
  model?: NodeAiModel; thinking?: string;
}>();
const emit = defineEmits<{ pause: []; change: [value?: SceneDirecting] }>();
type Source = { id: string; name: string; image: SceneMedia; script?: boolean; directing?: SceneDirecting };
const picked = ref("");
const loading = ref(false);
const saving = ref(false);
const session = shallowRef<{ src: string; plan: SceneDirecting; directory: string }>();
const active = computed(() => props.stage.directing ?? props.plate?.directing);
const choices = computed(() => {
  const fixed = props.plate, own = props.stage.directing;
  if (fixed) {
    const { image, name } = fixed.asset;
    return isSceneImage(image) ? [{ id: image.path, name: "定版机位 · " + name, image, directing: active.value }] : [];
  }
  const result = new Map<string, Source>();
  const scenes = props.assets.filter(item => item.kind === "scene");
  const current = scenes.find(item => item.id === props.scene.id) ?? scenes.find(item => item.name === props.scene.name)
    ?? scenes.find(item => item.name === props.shot.originalScene);
  for (const item of current ? [current, ...scenes] : scenes) {
    if (!isSceneImage(item.image) || result.has(item.image.path)) continue;
    result.set(item.image.path, { id: item.image.path, name: (item === current ? "本场景 · " : "脚本场景 · ") + item.name, image: item.image, script: true });
  }
  for (const [index, frame] of (props.frameChoices ?? []).entries()) {
    const image = { path: frame.url, mimeType: frame.mimeType };
    if (!isSceneImage(image)) continue;
    const entry = result.get(image.path);
    const directing = frame.directing?.image.path === image.path ? frame.directing : undefined;
    if (entry && !directing) continue;
    // 同图的多个画布节点可有各自的调度，不能让后一个覆盖前一个。
    const id = entry?.directing ? "variant:" + index + ":" + image.path : image.path;
    const name = entry?.script ? entry.name + " · " + frame.label : "画布 · " + frame.label;
    result.set(id, { id, name, image, directing });
  }
  if (own) return [{ id: own.image.path, name: "本镜原图 · " + own.image.path, image: own.image, directing: own }];
  return [...result.values()];
});
watch(() => props.stage.sceneId, () => { picked.value = ""; });
const selected = computed(() => choices.value.find(item => item.id === picked.value) ?? choices.value[0]);
const issue = computed(() => {
  if (props.plate && props.stage.directing && props.stage.directing.image.path !== props.plate.asset.image?.path)
    return "本镜旧调度的底图与定版机位不符。请移除本镜调度后，用定版机位重新编排。";
  if (props.plate && !selected.value) return "定版机位底图不可用，请在 AI 片场重新确认机位。";
  if (props.plate && active.value && active.value.image.path !== props.plate.asset.image?.path)
    return "定版机位调度与底图不符，请在 AI 片场重新确认机位。";
  if (props.shot.duration < 1 || props.shot.duration > 300) return "原图调度支持 1 至 300 秒，请先调整镜头时长。";
  return "";
});
const cast = computed(() => {
  const list: DirectorAsset[] = [];
  for (const item of props.assets) {
    if (item.kind !== "character" || !item.name.trim()) continue;
    list.push({ id: item.id, name: item.name, form: item.characterForm, image: isSceneImage(item.image) ? item.image : undefined });
  }
  for (const actor of props.scene.actors) {
    if (!list.some(item => item.id === actor.id || item.name === actor.name)) list.push({ id: actor.id, name: actor.name });
  }
  return list;
});
const { analyze } = useSceneDirector(() => cast.value, () => {
  const { shot, scene, number } = props;
  return JSON.stringify({ 镜号: number, 场景: scene.name, 景别: shot.shotSize, 机位运动: shot.camera, 镜头: shot.lens,
    光线: shot.lighting, 画面: shot.description, 导演参数: shot.direction, 对白: shot.dialogues, 声音: shot.sound });
}, async () => {
  const directory = await props.directory();
  if (directory !== session.value?.directory) throw Error("工作区已切换，请关闭调度台后重新核对");
  return directory;
}, () => props.model, () => props.thinking);

let disposed = false;
async function open() {
  const source = selected.value;
  if (props.disabled || issue.value || !source || loading.value || session.value) return;
  emit("pause");
  loading.value = true;
  try {
    const directory = await props.directory();
    const blob = await props.readFrame(source.image.path);
    if (disposed || props.disabled) return;
    if (directory !== await props.directory() || source.id !== selected.value?.id || issue.value)
      throw Error("工作区或底图已变化，请重新打开调度台");
    if (disposed) return;
    const plan = source.directing
      ? retimeDirecting(source.directing, props.shot.duration)
      : newDirecting(source.image, props.shot.duration);
    session.value = { src: URL.createObjectURL(blob), plan, directory };
  } catch (error) {
    if (!disposed) ElMessage.error(error instanceof Error ? error.message : "读取调度底图失败");
  } finally { loading.value = false; }
}
function close() {
  if (session.value) URL.revokeObjectURL(session.value.src);
  session.value = undefined;
}
async function save(plan: SceneDirecting) {
  const current = session.value;
  if (!current || props.disabled || saving.value) return;
  saving.value = true;
  try {
    const directory = await props.directory();
    if (current !== session.value || disposed || props.disabled) return;
    if (directory !== current.directory || plan.image.path !== selected.value?.image.path || plan.duration !== props.shot.duration || issue.value)
      throw Error("工作区、镜头或底图已变化，请关闭调度台后重新核对");
    emit("change", plan);
    close();
    ElMessage.success("本镜调度已更新到走位草稿，请点击「确认并同步」");
  } catch (error) {
    if (!disposed) ElMessage.error(error instanceof Error ? error.message : "无法更新调度草稿");
  } finally { saving.value = false; }
}
onBeforeUnmount(() => { disposed = true; close(); });
</script>

<style scoped lang="scss">
.blockingDirector {
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color);
  background: var(--el-fill-color-light);
  border-radius: 8px;
  .sourceRow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 7px 10px;
    strong { font-size: 14px; }
    button, select {
      color: inherit;
      background: var(--el-bg-color);
      font: inherit;
      min-height: 32px;
      border: 1px solid var(--el-border-color);
      border-radius: 6px;
      padding: 5px 10px;
      cursor: pointer;
      &:disabled { cursor: default; opacity: .65; }
      &:enabled:hover { border-color: var(--el-color-primary); }
      &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: 1px; }
    }
    select { min-width: 0; flex: 1 1 190px; max-width: 100%; text-overflow: ellipsis; }
    .open { display: inline-flex; align-items: center; gap: 6px; background: var(--lum-accent, var(--el-color-primary)); color: var(--lum-on-accent, var(--el-color-white)); border-color: transparent; }
  }
  p { margin: 7px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; b { color: var(--el-text-color-primary); } }
  .issue { color: var(--el-color-danger); }
}
</style>
