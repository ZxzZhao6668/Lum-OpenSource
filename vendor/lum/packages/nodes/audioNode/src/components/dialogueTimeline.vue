<template>
  <el-dialog title="台词时间轴" :modelValue="true" width="min(760px, 92vw)" alignCenter appendToBody
    :closeOnClickModal="false" @close="emit('close')">
    <div class="timelineBody nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
      <div class="controls">
        <el-select v-model="videoId" clearable filterable placeholder="关联画布视频 · 静音同步预览" aria-label="关联视频">
          <el-option v-for="item in videos" :key="item.id" :value="item.id" :label="item.name" />
        </el-select>
        <span>视频偏移（秒）</span>
        <el-input-number v-model="offset" :step="0.1" :precision="2" :min="-86400" :max="86400" aria-label="视频偏移秒数" />
      </div>
      <p v-if="videoError || (videoId && !linked)" role="alert">{{ videoError || '关联视频不可用，请重新选择。' }}</p>
      <video v-if="videoSrc" :key="videoSrc" ref="video" :src="videoSrc" muted playsinline preload="metadata"
        @loadedmetadata="sync" @error="videoError = '视频无法预览，仍可编辑台词。'" />
      <div class="subtitle" aria-live="off">{{ active || '—' }}</div>
      <audioPlayer ref="player" :src="src" :mimeType="file.mimeType" v-model:pcmOptions="pcmOptions" />
      <div class="tools">
        <el-button :disabled="!duration || time >= duration" @click="addCue">在当前位置加台词</el-button>
        <span>{{ time.toFixed(2) }} / {{ duration.toFixed(2) }} 秒 · {{ cues.length }} 句</span>
      </div>
      <div v-if="!cues.length" class="paste">
        <el-input v-model="draft" type="textarea" :rows="3" placeholder="每行一句，可粘贴台词后按字数预分时间，再逐句校准" />
        <el-button :disabled="!draft.trim() || !duration" @click="splitDraft">按行预排</el-button>
      </div>
      <div v-else class="cues">
        <div class="cue"><span>定位</span><span>起点（秒）</span><span>终点（秒）</span><span>台词</span></div>
        <div v-for="(cue, index) in visibleCues" :key="cue.id" class="cue" :class="{ current: cue.from <= time && cue.to > time }">
          <el-button text size="small" :aria-label="'跳到第' + (startIndex + index + 1) + '句'" @click="player?.seekTo(cue.from)">{{ startIndex + index + 1 }}</el-button>
          <el-input-number v-model="cue.from" :min="0" :max="duration" :precision="2" :controls="false" aria-label="开始秒数" />
          <el-input-number v-model="cue.to" :min="0" :max="duration" :precision="2" :controls="false" aria-label="结束秒数" />
          <el-input v-model="cue.text" placeholder="输入台词" aria-label="台词内容" />
          <el-button text size="small" @click="cues.splice(startIndex + index, 1)">移除</el-button>
        </div>
      </div>
      <el-pagination v-if="cues.length > pageSize" v-model:currentPage="page" layout="prev, pager, next" :pageSize="pageSize" :total="cues.length" />
      <p v-if="problem" role="alert">{{ problem }}</p>
    </div>
    <template #footer>
      <el-button @click="emit('close')">取消</el-button>
      <el-button type="primary" :disabled="!!problem || !duration" @click="save">保存时间轴</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useNode, useVueFlow } from "@vue-flow/core";
import { ElButton, ElDialog, ElInput, ElInputNumber, ElOption, ElPagination, ElSelect } from "element-plus";
import { useNodeFiles, type NodeMediaValue } from "@lum/nodes-scaffold/runtime";
import type { PcmOptions } from "@lum/node-shared/pcmPreview";
import audioPlayer from "./audioPlayer.vue";

type Cue = { id: string; from: number; to: number; text: string };
type Timeline = { audio: string; videoId: string; offset: number; cues: Cue[] };
const props = defineProps<{ file: NodeMediaValue; src: string; script?: string }>();
const pcmOptions = defineModel<Partial<PcmOptions>>("pcmOptions", { default: () => ({}) });
const emit = defineEmits<{ close: [] }>();
const { node } = useNode();
const { getNodes } = useVueFlow();
const files = useNodeFiles();
const previous = node.data.dialogueTimeline as Timeline | undefined;
const saved = previous?.audio === props.file.url ? previous : undefined;
const cues = ref<Cue[]>(saved?.cues?.map(cue => ({ ...cue })) ?? []);
const pageSize = 24;
const page = ref(1);
const startIndex = computed(() => (page.value - 1) * pageSize);
const visibleCues = computed(() => cues.value.slice(startIndex.value, startIndex.value + pageSize));
const draft = ref(props.script ?? "");
const videoId = ref(saved?.videoId ?? "");
const offset = ref(saved?.offset ?? 0);
const player = ref<InstanceType<typeof audioPlayer>>();
const time = computed(() => player.value?.currentTime ?? 0);
const duration = computed(() => Math.floor((player.value?.duration ?? 0) * 100) / 100);
const video = ref<HTMLVideoElement>();
const videoError = ref("");
const videos = computed(() => getNodes.value.flatMap(item => {
  const out = item.data.outputs?.video;
  return out?.dataType === "VIDEO" && out.value?.url
    ? [{ id: item.id, name: String(item.data.label || "视频"), file: out.value as NodeMediaValue }] : [];
}));
const linked = computed(() => videos.value.find(item => item.id === videoId.value)?.file);
const videoSrc = files.useFileUrl(linked, () => { videoError.value = "视频读取失败，请重新关联。"; });
const active = computed(() => cues.value.filter(cue => cue.from <= time.value && cue.to > time.value).map(cue => cue.text).join("  "));
const problem = computed(() => {
  if (!Number.isFinite(offset.value)) return "请填写视频偏移秒数。";
  const bad = cues.value.findIndex(cue => !cue.text.trim() || !(cue.from >= 0 && cue.from < cue.to && cue.to <= duration.value));
  return bad >= 0 ? "请检查第 " + (bad + 1) + " 句台词和起止时间。" : "";
});
function sync() {
  const element = video.value;
  if (!element || !Number.isFinite(element.duration) || !Number.isFinite(offset.value) || videoError.value) return;
  const target = time.value + offset.value;
  const playing = player.value?.playing && target >= 0 && target < element.duration;
  if (!playing) element.pause();
  const position = Math.max(0, Math.min(target, element.duration));
  if (Math.abs(element.currentTime - position) > (playing ? 0.12 : 0.01)) {
    element.currentTime = position;
  }
  if (playing && element.paused) void element.play().catch(error => {
    if (video.value === element && error?.name !== "AbortError") videoError.value = "视频同步播放失败。";
  });
}
watch([time, () => player.value?.playing, offset], sync);
watch(linked, () => { videoError.value = ""; });
onBeforeUnmount(() => { player.value?.pause(); video.value?.pause(); });

function addCue() {
  const from = Math.floor(time.value * 100) / 100;
  cues.value.push({ id: crypto.randomUUID(), from, to: Math.min(duration.value, from + 2), text: "" });
  page.value = Math.ceil(cues.value.length / pageSize);
}
function splitDraft() {
  const lines = draft.value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const total = lines.reduce((sum, line) => sum + line.length, 0);
  let pos = 0;
  const cursor = () => Math.round((pos / total) * duration.value * 100) / 100;
  cues.value = lines.map(text => {
    const from = cursor();
    pos += text.length;
    return { id: crypto.randomUUID(), from, to: cursor(), text };
  });
}
function save() {
  if (problem.value || !duration.value || node.data.outputs?.audio?.value?.url !== props.file.url) return;
  node.data.dialogueTimeline = {
    audio: props.file.url, videoId: videoId.value || "", offset: offset.value,
    cues: cues.value.map(cue => ({ ...cue, text: cue.text.trim() })).sort((a, b) => a.from - b.from),
  } satisfies Timeline;
  emit("close");
}
</script>

<style scoped lang="scss">
.timelineBody {
  max-height: 70vh;
  overflow: auto;
  display: grid;
  gap: 12px;
  .controls, .tools, .paste { display: flex; align-items: center; gap: 10px; }
  .controls span { white-space: nowrap; }
  .tools { justify-content: space-between; font-size: 12px; }
  video { width: 100%; height: 23vh; object-fit: contain; background: #101010; border-radius: 8px; }
  .subtitle { text-align: center; font-size: 16px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .cues { max-height: 24vh; overflow: auto; }
  .cue { display: grid; gap: 6px; grid-template-columns: 44px 88px 88px 1fr 52px; align-items: center; padding: 4px; font-size: 12px; }
  .cue :deep(.el-input-number) { width: 100%; }
  .current { background: var(--el-color-primary-light-8); }
  p { color: var(--el-color-warning); margin: 0; }
}
</style>
