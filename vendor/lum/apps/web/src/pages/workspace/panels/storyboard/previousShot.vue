<template>
  <section v-if="previousShot" class="previousPanel">
    <button :disabled="!source" @click="openPanel">承接上一镜</button>
    <span>{{ previousShot.name }}{{ source ? ' · 已采纳版本' : ' · 请先采纳一个视频版本' }}</span>
    <span v-if="resultLabel" role="status">{{ resultLabel }}</span>
    <el-dialog v-model="visible" title="承接上一镜" width="min(520px, 94vw)" appendToBody destroyOnClose>
      <div v-if="source" class="previousDialog">
        <strong>{{ previousShot.name }} · {{ source.modelLabel }}</strong>
        <p v-if="!model">请在视频生成区选择支持参考素材的视频模型。</p>
        <label v-else>用于「{{ model.label }}」的素材
          <select v-model="method" :disabled="busy || !choices.length">
            <option v-if="!choices.length" value="">当前模型与已有参考不兼容</option>
            <option v-for="choice in choices" :key="choice" :value="choice">{{ labels[choice] }}</option>
          </select>
        </label>
        <p v-if="model && !choices.length">请调整本镜首尾帧、参考素材或视频模型，再准备衔接素材。</p>
        <p v-if="!info && !error" role="status">正在读取上一镜的视频时长…</p>
        <template v-if="info && method">
          <label v-if="method === 'clip'">参考末尾 {{ secondsText(length) }} 秒
            <input type="range" :min="minLength" :max="maxLength" step="0.1" v-model.number="slider" :disabled="busy" aria-label="参考末尾秒数" />
          </label>
          <label v-else>从最后一帧回退 {{ backFrames }} 帧
            <input type="range" min="0" :max="maxBack" step="1" v-model.number="backFrames" :disabled="busy" aria-label="衔接帧回退数量" />
          </label>
          <p>{{ method === 'clip' ? '静音动作参考区间' : '衔接帧预览位置' }} · {{ secondsText(previewTime) }}{{ method === 'clip' ? '–' + secondsText(info.duration) : '' }} 秒</p>
          <video v-if="previewUrl" ref="player" :src="previewUrl" muted playsinline preload="metadata" @loadedmetadata="seek" />
          <button v-if="method === 'clip' && previewUrl" @click="play">播放所选末段</button>
          <p v-if="method === 'first' && shot.frames.first">应用后将替换本镜当前首帧。</p>
        </template>
        <p v-if="error" role="alert">{{ error }}</p>
      </div>
      <template #footer>
        <el-button @click="visible = false">关闭</el-button>
        <el-button type="primary" :loading="busy" :disabled="!method || !info || !!resultLabel" @click="apply">提取并用于本镜</el-button>
      </template>
    </el-dialog>
  </section>
</template>
<script setup lang="ts">
import { computed, ref, shallowRef, watch, onScopeDispose } from "vue";
import { ElDialog, ElButton } from "element-plus";
import { useNodeFfmpeg } from "@lum/nodes-scaffold/nodeFfmpeg";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { probeMedia } from "@lum/node-video/videoProcessing";
import { readVideoClip, extractVideoTailClip, extractVideoTailFrame, type VideoClipInfo } from "@lum/node-video/videoContinuationPlan";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { ensureFolder } from "@/lib/storyboardBridge";
import { isBoardAssetPath, type BoardShot, type BoardAsset } from "./boardProject";
import { availableBoardModes, boardVideoMedia } from "./boardVideoModel";

const props = defineProps<{ previousShot?: BoardShot; shot: BoardShot; referenceIds: string[]; directory: string; assets: BoardAsset[]; addAsset: (asset: BoardAsset) => void; persist: () => Promise<void> }>();
type Method = "first" | "clip" | "image";
const labels: Record<Method, string> = { first: "PNG · 作为本镜首帧", clip: "MP4 · 作为视频参考", image: "PNG · 作为普通图片参考" };
const source = computed(() => props.previousShot?.video?.versions.find(v => v.id === props.previousShot?.video?.adoptedId && v.state === "ready" && isBoardAssetPath(v.path)));
const { videoModels } = useMediaModels();
const model = computed(() => videoModels.value.find(item => modelKey(item) === props.shot.video?.model));
const loadFfmpeg = useNodeFfmpeg();
const visible = ref(false), busy = ref(false), error = ref(""), resultLabel = ref("");
const info = shallowRef<VideoClipInfo>();
const method = ref<Method | "">("");
const slider = ref(2), backFrames = ref(0);
const maxLength = computed(() => Math.ceil((info.value?.duration ?? 2) * 10) / 10);
const minLength = computed(() => Math.min(maxLength.value, Math.max(0.1, Math.ceil((info.value?.frameDuration ?? 0.1) * 10) / 10)));
const length = computed(() => Math.min(info.value?.duration ?? 0, slider.value));
const maxBack = computed(() => info.value ? Math.max(0, Math.min(48, Math.ceil(info.value.duration / info.value.frameDuration) - 1)) : 0);
const previewTime = computed(() => info.value ? Math.max(0, info.value.duration - (method.value === "clip" ? length.value : (backFrames.value + 0.5) * info.value.frameDuration)) : 0);
const previewUrl = ref(""), player = ref<HTMLVideoElement>();
const prefix = computed(() => "assets/storyboard/continuity/" + source.value?.id + "-");
const baseShot = computed(() => {
  // 重新取同一版本的衔接素材时，只替换此前从该版本提取的引用。
  const previous = new Set(props.assets.filter(asset => asset.path.startsWith(prefix.value)).map(asset => asset.id));
  return { ...props.shot, refs: props.shot.refs.filter(id => !previous.has(id)),
    frames: { ...props.shot.frames, first: previous.has(props.shot.frames.first) ? "" : props.shot.frames.first } };
});
const choices = computed<Method[]>(() => {
  if (!model.value || !source.value?.path) return [];
  const result: Method[] = [];
  try {
    const kept = new Set(baseShot.value.refs);
    const media = boardVideoMedia({ ...baseShot.value, refs: props.referenceIds.filter(id => kept.has(id) || !props.shot.refs.includes(id)) }, props.assets);
    const frame = { path: source.value.path, mimeType: "image/png" };
    if (availableBoardModes(model.value, { ...media, firstFrame: frame }).length) result.push("first");
    if (baseShot.value.refs.length < 64) {
      if (availableBoardModes(model.value, { ...media, videos: [...media.videos, { path: source.value.path, mimeType: "video/mp4" }] }).length) result.push("clip");
      if (availableBoardModes(model.value, { ...media, images: [...media.images, frame] }).length) result.push("image");
    }
  } catch { /* 无效的现有引用会在视频生成区列出。 */ }
  return result;
});
watch(choices, available => { if (!method.value || !available.includes(method.value)) method.value = available[0] ?? ""; }, { immediate: true });
const secondsText = (value: number) => Number(value.toFixed(3)).toString();
function openPanel() {
  error.value = ""; resultLabel.value = "";
  slider.value = 2; backFrames.value = 0;
  visible.value = true;
}
function seek() {
  if (!player.value || !info.value) return;
  player.value.pause(); player.value.currentTime = previewTime.value;
}
function play() { seek(); void player.value?.play().catch(cause => { error.value = String(cause); }); }
watch(previewTime, seek, { flush: "post" });
let operation: AbortController | undefined;
watch([() => props.directory, () => props.shot.id, () => source.value?.id], () => { visible.value = false; resultLabel.value = ""; }, {flush: "sync"});
watch([visible, () => source.value?.path, () => props.directory], async ([open, path, directory], _, cleanup) => {
  operation?.abort(); busy.value = false; info.value = undefined; previewUrl.value = "";
  if (!open || !path) return;
  const controller = new AbortController(), signal = controller.signal;
  const handle = useWorkspaceFiles(directory).acquireUrl(path, source.value?.mimeType, undefined, 512 * 1024 * 1024);
  cleanup(() => { controller.abort(); handle.release(); });
  void handle.url.then(url => { if (!signal.aborted) previewUrl.value = url; }, cause => { if (!signal.aborted) error.value = String(cause); });
  try {
    const ffmpeg = await loadFfmpeg(signal);
    const data = readVideoClip(await probeMedia(ffmpeg, path, signal));
    signal.throwIfAborted();
    info.value = data;
    slider.value = Math.min(maxLength.value, Math.max(minLength.value, slider.value));
  } catch (cause) { if (!signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause); }
}, {flush:"sync"});
onScopeDispose(() => operation?.abort());
type KeyframeWorkflow = "first" | "both";

function continuationBaseline(shot: BoardShot) {
  const video = shot.video;
  return JSON.stringify([shot.refs, shot.frames, video?.model, video?.workflow, video?.cardFirst, video?.cardFirstPath, video?.cardLast, video?.cardLastPath]);
}

async function saveContinuation(selected: Method, back: number, seconds: number, clip?: VideoClipInfo, workflow?: KeyframeWorkflow) {
  const version = source.value, previous = props.previousShot, shot = props.shot, directory = props.directory;
  if (busy.value || !version?.path || !previous) throw new Error("请先采用上一镜的视频。");
  if (!workflow && !choices.value.includes(selected)) throw new Error("当前模型与所选衔接方式不兼容。");
  const controller = operation = new AbortController(), signal = controller.signal;
  const files = useWorkspaceFiles(directory);
  const baseline = continuationBaseline(shot);
  const id = crypto.randomUUID(), output = prefix.value + id + (selected === "clip" ? ".mp4" : ".png");
  busy.value = true;
  try {
    const ffmpeg = await loadFfmpeg(signal);
    for (const [parent, folder] of [["", "assets"], ["assets", "storyboard"], ["assets/storyboard", "continuity"]] as const) {
      signal.throwIfAborted(); await ensureFolder(files, parent, folder);
    }
    const time = selected === "clip" && clip
      ? (await extractVideoTailClip(ffmpeg, version.path, output, clip, seconds, signal)).start
      : (await extractVideoTailFrame(ffmpeg, version.path, output, { backFrames: back, signal })).time;
    signal.throwIfAborted();
    if (version !== source.value || shot !== props.shot || baseline !== continuationBaseline(shot) || (!workflow && !choices.value.includes(selected))) {
      throw new Error("镜头、引用或模型已变化，请重新选择衔接素材");
    }
    const assetName = previous.name + " · " + (selected === "clip" && clip
      ? "末段 " + secondsText(time) + "–" + secondsText(clip.duration) + " 秒" : secondsText(time) + " 秒衔接帧");
    const next = workflow ? shot : baseShot.value;
    props.addAsset({ id, name: assetName, path: output, kind: "reference", mimeType: selected === "clip" ? "video/mp4" : "image/png" });
    shot.frames.first = selected === "first" ? id : next.frames.first;
    if (shot.video && selected === "first") {
      shot.video.cardFirst = "";
      delete shot.video.cardFirstPath;
      shot.video.workflow = workflow ?? (shot.frames.last || shot.video.cardLast ? "both" : "first");
    } else if (shot.video && selected !== "first") shot.video.workflow = "multi";
    if (!workflow) shot.refs = selected === "first" ? next.refs : [...next.refs, id];
    await props.persist();
    signal.throwIfAborted();
    return "已引用 " + assetName + " · " + labels[selected];
  } finally { if (operation === controller) busy.value = false; }
}

async function apply() {
  const selected = method.value, clip = info.value;
  if (busy.value || !clip || !selected) return;
  error.value = "";
  try {
    resultLabel.value = await saveContinuation(selected, backFrames.value, length.value, clip);
    visible.value = false;
  } catch (cause) { if (!operation?.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause); }
}

async function useTailAsFirst(workflow: KeyframeWorkflow) {
  resultLabel.value = await saveContinuation("first", 0, 0, undefined, workflow);
}

defineExpose({ useTailAsFirst });
</script>
<style scoped lang="scss">
.previousPanel {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px;
  span { color: var(--el-text-color-secondary); }
}
.previousPanel button, .previousDialog button, .previousDialog select {
  color: inherit; background: var(--el-fill-color-blank); border: 1px solid var(--el-border-color); border-radius: 5px; padding: 6px 10px; font: inherit; cursor: pointer;
  &:disabled { opacity: .55; cursor: default; }
}
.previousDialog {
  display: grid; gap: 12px;
  label { display: grid; gap: 6px; }
  p { margin: 0; }
  video { display: block; width: 100%; max-height: 280px; background: #16181c; }
}
</style>
