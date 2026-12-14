<template>
  <button type="button" class="animaticTrigger" :disabled="!timedShot(shot)" @click="open">
    <icon-movie :size="14" />动态试映
  </button>
  <el-dialog v-model="visible" title="动态分镜试映" width="min(1100px, 96vw)" top="4vh" appendToBody destroyOnClose @close="close">
    <section v-if="active" class="animaticPlayer" aria-label="动态分镜试映">
      <header class="options">
        <div class="scopes" role="group" aria-label="试映范围">
          <button type="button" :aria-pressed="!wholeScene" @click="switchScope(false)">本镜</button>
          <button type="button" :aria-pressed="wholeScene" :disabled="!sceneShots?.length" @click="switchScope(true)">本场</button>
        </div>
        <span>{{ frames.length }} 格 · {{ previewTime(total) }}</span>
        <label><input v-model="subtitles" type="checkbox" />字幕</label>
        <label><input v-model="motion" type="checkbox" />模拟运镜</label>
        <label><input v-model="effects" type="checkbox" :disabled="running" />临时音效</label>
        <label><input type="checkbox" :checked="narration && voices.length > 0" :disabled="running || !voices.length" @change="narration = ($event.target as HTMLInputElement).checked" />本机配音</label>
        <select v-if="voices.length && narration" v-model="voice" aria-label="本地音色" :disabled="running">
          <option value="auto">按角色分配音色</option>
          <option v-for="item in voices" :key="item.voiceURI" :value="item.voiceURI">{{ item.name }}</option>
        </select>
        <select v-model="rate" aria-label="对白语速" :disabled="running">
          <option v-for="value in [.8, 1, 1.15, 1.3]" :key="value" :value="value">语速 {{ value }}×</option>
        </select>
      </header>
      <p v-if="!voices.length || speechError || soundError" class="notice" role="status">
        {{ !voices.length ? "未检测到本地语音，使用字幕和预估时长。" : speechError }} {{ soundError }}
      </p>
      <div class="stageLayout">
        <div class="screen">
          <div class="stage">
            <div class="picture" :style="pictureStyle">
              <div v-for="frame in onDeck" :key="frame.key" class="layer" :class="{ preload: frame !== active }"
                :style="{transform: frame === active && motion ? previewMotion(frame.camera, progress) : undefined}">
                <mentionThumbnail v-if="frame.imagePath" :thumbnail="{url: frame.imagePath, mimeType: getMediaMimeType({ name: frame.imagePath, type: '' }) || 'image/png'}" :directory="directory">
                  <span>分镜图加载中或不可用</span>
                </mentionThumbnail>
                <div v-else class="textCard">
                  <strong>{{ frame.placeholder || '本格暂无图片' }}</strong>
                  <span>{{ frame.scene }}</span>
                </div>
              </div>
              <div v-if="subtitles && subtitle" class="subtitle">
                <span v-if="subtitle.speaker">{{ subtitle.speaker }}</span>{{ subtitle.text }}
              </div>
            </div>
            <span class="timecode">{{ active.number }}　{{ previewTime(time) }}</span>
          </div>
          <div class="transport">
            <button type="button" class="play" :disabled="reading" @click="play()">{{ playing ? "暂停" : time >= total ? "重播" : "播放" }}</button>
            <button type="button" :disabled="running || !!active.placeholder" @click="play(true)">单格预演</button>
            <button type="button" @click="seek(0)">停止</button>
            <input type="range" aria-label="试映时间" min="0" :max="total" step="0.01" :value="time" @input="seek(Number(($event.target as HTMLInputElement).value))" />
            <output>{{ previewTime(time) }} / {{ previewTime(total) }}</output>
          </div>
          <div class="sceneInfo">
            <strong>{{ active.shotName }} · {{ active.number }}</strong>
            <span v-if="active.camera && !active.directing">{{ active.camera }}</span>
            <span v-if="active.sounds[0]?.text">声画对照 · 本格 {{ previewTime(time - active.start) }} · 点击提示定位</span>
            <span v-if="effects && effectNames">临时音效 · {{ effectNames }}</span>
          </div>
          <div v-if="active.sounds[0]?.text" :key="active.key" class="cueList" role="group" aria-label="按声音提示定位本格时间">
            <button v-for="(cue, i) in active.sounds" :key="i" type="button" :disabled="cue.from >= cue.to"
              :class="{ current: time >= cue.from && time < cue.to }" :title="'定位至 ' + previewTime(cue.from)" @click="seek(cue.from)">
              {{ cue.text }}{{ cue.from >= cue.to ? ' · 时段无效' : '' }}
            </button>
          </div>
          <div v-if="notes.length" :key="'notes' + active.key" class="notes">
            <div v-for="[label, text] in notes" :key="label"><strong>{{ label }}</strong><span>{{ text }}</span></div>
          </div>
        </div>
        <aside class="timing">
          <header><strong>对白计时</strong><span :class="{ late: overruns > 0 }">{{ overruns ? overruns + " 格可能超时" : "暂无超时" }}</span></header>
          <div ref="queue" class="queue" aria-label="试映分镜列表">
            <button v-for="(item, i) in timing" :key="item.frame.key" type="button" :aria-pressed="i === index" @click="seek(item.frame.start)">
              <span class="rowTitle">{{ wholeScene ? item.frame.shotName + ' · ' : '' }}{{ item.frame.number }}</span>
              <span>{{ previewTime(item.frame.start) }}　{{ item.duration.toFixed(1) }} 秒
                <template v-if="item.duration - item.available >= .05 && item.frame.lines.length"> · 对白可用 {{ item.available.toFixed(1) }} 秒</template>
              </span>
              <span :class="{ late: item.over }">{{ item.label }}{{ item.over ? ' · 超 ' + item.extra + ' 秒' : '' }}</span>
            </button>
          </div>
          <div v-if="detail" class="readout">
            <div class="readHeader">
              <strong>{{ active.number }} · {{ detail.label }}</strong>
              <button type="button" :disabled="playing || !active.lines.length || !voices.length" @click="read">{{ reading ? '停止试读' : '完整试读' }}</button>
            </div>
            <p v-if="detail.over" class="late">建议保留原词，延长对白时段约 {{ detail.extra }} 秒，或在停顿处拆到下一格。</p>
            <p v-else-if="cutShort.has(active.key)">对白在预定时段内未读完，可完整试读后调整时长。</p>
            <p v-else>{{ active.placeholder || (active.lines.length ? "播放按分镜切换，完整试读可测出整格对白用时。" : "本格没有对白。") }}</p>
          </div>
        </aside>
      </div>
      <footer>试映只朗读本格台词，临时音效仅模拟部分环境声、拟音和转场。不会修改脚本或调用生成模型。预估按字数和语速计算，实测仅计完整朗读。</footer>
    </section>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElDialog } from "element-plus";
import { IconMovie } from "@tabler/icons-vue";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import type { BoardShot } from "./boardProject";
import { previewFrames, previewMotion, previewTime, timedShot, type AnimaticFrame } from "./boardAnimatic";
import { useAnimaticAudio } from "./boardAnimaticAudio";

const props = defineProps<{ shot: BoardShot; sceneShots?: BoardShot[]; directory: string; ratio: string }>();
const emit = defineEmits<{ open: [] }>();
const visible = ref(false), wholeScene = ref(false);
const subtitles = ref(true), motion = ref(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
const effects = ref(false), narration = ref(true);
const frames = shallowRef<AnimaticFrame[]>([]);
const queue = ref<HTMLDivElement>();
const playing = ref(false), reading = ref(false), time = ref(0);
const running = computed(() => playing.value || reading.value);
const measured = ref(new Map<string, number>());
const cutShort = ref(new Set<string>());
const audio = useAnimaticAudio();
const { voices, voice, rate, speechError, soundError } = audio;
let speakerOrder: string[] = [];
const total = computed(() => frames.value.at(-1)?.end ?? 0);
const index = computed(() => {
  const i = frames.value.findIndex(frame => frame.end > time.value);
  return i < 0 ? frames.value.length - 1 : i;
});
const active = computed(() => frames.value[index.value]);
const effectNames = computed(() => active.value?.sounds.filter(cue => cue.effect && time.value >= cue.from && time.value < cue.to).map(cue => cue.effect).join("、"));
const notes = computed(() => {
  const frame = active.value;
  if (!frame?.directing) return [];
  const { performance, environment, purpose, continuity } = frame.directing;
  return [["表演", performance], ["运镜", frame.camera], ["环境", environment], ["意图", purpose], ["接戏", continuity]].filter(([, text]) => text);
});
const onDeck = computed(() => frames.value.slice(index.value, index.value + 2));
const progress = computed(() => {
  const frame = active.value;
  return frame ? (time.value - frame.start) / (frame.end - frame.start) : 0;
});
const pictureStyle = computed(() => {
  const [x, y] = props.ratio.split(":").map(Number);
  const ratio = x && y ? x / y : 16 / 9;
  const height = frames.value.some(frame => frame.directing) ? 42 : 52;
  return { aspectRatio: String(ratio), width: "min(100%, " + (ratio * height) + "vh)" };
});
const timing = computed(() => frames.value.map(frame => {
  const duration = frame.end - frame.start;
  const available = frame.readUntil - frame.readFrom;
  const length = measured.value.get(frame.key);
  const seconds = length ?? frame.lines.reduce((sum, line) => sum + line.seconds / rate.value, 0);
  const over = seconds - available >= .05;
  const label = frame.placeholder ? "待拆分" : !frame.lines.length ? "无对白" : (length === undefined ? "预估 " : "实测 ") + seconds.toFixed(1) + " 秒";
  return { frame, label, duration, available, over, extra: (seconds - available).toFixed(1) };
}));
const overruns = computed(() => timing.value.filter(item => item.over).length);
const detail = computed(() => timing.value[index.value]);
function currentLine(frame: AnimaticFrame) {
  if (time.value < frame.readFrom || time.value >= frame.readUntil) return -1;
  let elapsed = (time.value - frame.readFrom) * rate.value;
  for (const [i, line] of frame.lines.entries()) {
    elapsed -= line.seconds;
    if (elapsed < 0) return i;
  }
  return frame.lines.length;
}
const subtitle = computed(() => {
  const frame = active.value;
  if (!frame) return;
  if (audio.lineIndex.value >= 0) return frame.lines[audio.lineIndex.value];
  if (playing.value && measured.value.has(frame.key) && narration.value && voices.value.length && !speechError.value) return;
  return frame.lines[currentLine(frame)];
});

let animation = 0;
function pause() {
  cancelAnimationFrame(animation);
  playing.value = false;
  reading.value = false;
  audio.stop();
}
function seek(seconds: number) {
  pause();
  time.value = Math.max(0, Math.min(seconds, total.value));
}
function switchScope(scene: boolean) {
  seek(0);
  wholeScene.value = scene;
  frames.value = previewFrames(scene && props.sceneShots?.length ? props.sceneShots : [props.shot]);
  // 先在本镜试读，再切换到本场时保持同一角色的音色。
  speakerOrder = [...new Set([...speakerOrder, ...frames.value.flatMap(frame => frame.lines.map(line => line.speaker))])];
  if (queue.value) queue.value.scrollTop = 0;
}
function open() {
  emit("open");
  measured.value.clear();
  cutShort.value.clear();
  speakerOrder = [];
  switchScope(false);
  audio.connect();
  visible.value = true;
  document.addEventListener("visibilitychange", pauseHidden);
}
function pauseHidden() {
  if (document.hidden) pause();
}
function close() {
  pause();
  audio.disconnect();
  document.removeEventListener("visibilitychange", pauseHidden);
}
watch([voice, rate], () => {
  measured.value.clear();
  cutShort.value.clear();
});
watch(index, async i => {
  await nextTick();
  const list = queue.value;
  const row = list?.children[i] as HTMLElement | undefined;
  if (!row || !list) return;
  if (row.offsetTop < list.scrollTop || row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
    list.scrollTop = row.offsetTop;
  }
});
watch([() => props.directory, () => props.shot], () => {
  visible.value = false;
  close();
});
onScopeDispose(close);

function narrate(frame: AnimaticFrame, first: number, complete: boolean) {
  audio.speak(frame, speakerOrder, first, seconds => {
    if (complete && seconds !== undefined && seconds > 0) {
      measured.value.set(frame.key, seconds);
      cutShort.value.delete(frame.key);
    }
    reading.value = false;
  });
}
function read() {
  if (reading.value) return pause();
  const frame = active.value;
  if (!frame) return;
  seek(frame.readFrom);
  reading.value = true;
  narrate(frame, 0, true);
}

function play(single = false) {
  if (playing.value) return pause();
  if (single && active.value) seek(active.value.start);
  else if (time.value >= total.value) time.value = 0;
  if (!active.value) return;
  const first = active.value;
  const end = single ? first.end : total.value;
  playing.value = true;
  if (effects.value) audio.startSound();
  const start = performance.now() - time.value * 1000;
  let lastFrame: AnimaticFrame | undefined;
  let narrated = false;
  function advance(now: number) {
    const next = Math.max(time.value, (now - start) / 1000);
    const ended = next >= end;
    time.value = ended && single ? first.start : Math.min(next, end);
    const frame = active.value;
    if (lastFrame && audio.lineIndex.value >= 0 && (ended || frame !== lastFrame || time.value >= lastFrame.readUntil)) {
      cutShort.value.add(lastFrame.key);
      audio.cancelSpeech();
    }
    if (ended || !frame) return pause();
    if (frame !== lastFrame) {
      lastFrame = frame;
      narrated = false;
      if (effects.value) audio.playCues(frame, time.value);
    }
    if (!narrated && time.value >= frame.readFrom && time.value < frame.readUntil && narration.value && voices.value.length && frame.lines.length) {
      narrated = true;
      narrate(frame, currentLine(frame), time.value - frame.readFrom < .1);
    }
    animation = requestAnimationFrame(advance);
  }
  advance(performance.now());
}
</script>

<style scoped lang="scss">
.animaticTrigger, .animaticPlayer button, .animaticPlayer select {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  border: 1px solid var(--lum-line); border-radius: 6px; background: var(--lum-glass-input);
  font: inherit; font-size: 12px; color: var(--lum-text); padding: 5px 8px; cursor: pointer;
  &:disabled { opacity: .5; cursor: default; }
  &:enabled:hover { border-color: var(--lum-link); }
  &:focus-visible { outline: 2px solid var(--lum-link); outline-offset: 2px; }
}
.animaticPlayer {
  --highlight: #b7f45a;
  max-height: 78vh; overflow: auto; scrollbar-width: thin; color: var(--lum-text); font-size: 12px;
  .options, .scopes, .transport, .sceneInfo, .readHeader, .timing header {
    display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
  }
  .options {
    margin-bottom: 12px;
    label { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
    span { color: var(--lum-muted); margin-right: auto; }
    select { max-width: 144px; }
    option { background-color: var(--lum-panel); }
  }
  .scopes { gap: 4px; }
  input { accent-color: var(--lum-link); margin: 0; cursor: pointer; }
  .scopes [aria-pressed=true], .play { color: #162600; background: var(--highlight); border-color: transparent; font-weight: 650; }
  .notice { margin: 0 0 10px; color: var(--lum-muted); }
  .stageLayout { display: grid; grid-template-columns: minmax(0,1fr) 262px; gap: 14px; align-items: stretch; }
  .screen { min-width: 0; }
  .stage {
    position: relative; display: grid; grid-template-columns: minmax(0,1fr); place-items: center; background: #0b0d10; border-radius: 9px;
    min-height: min(260px, 40vh); overflow: hidden; color: #e6e9ef;
  }
  .picture { position: relative; overflow: hidden; }
  .layer {
    position: absolute; inset: 0;
    &.preload { opacity: 0; pointer-events: none; }
    :deep(.mentionThumbnail) { width: 100%; height: 100%; border-radius: 0; background: none; }
    :deep(img) { object-fit: contain; }
  }
  .textCard {
    box-sizing: border-box; height: 100%; display: grid; align-content: center; text-align: center;
    padding: 9%; background: #1e2127; line-height: 1.65; gap: 6px;
    strong { color: #abb2bd; }
    span { display: -webkit-box; -webkit-line-clamp: 5; -webkit-box-orient: vertical; overflow: hidden; }
  }
  .subtitle {
    position: absolute; bottom: 7%; left: 50%; transform: translateX(-50%); width: max-content; max-width: 88%;
    padding: 3px 9px; border-radius: 4px; color: white; text-align: center; background: #090a0dbd;
    font-size: clamp(13px, 1.25vw, 18px); line-height: 1.55; overflow-wrap: anywhere;
    span { margin-right: .7em; color: var(--highlight); font-size: .82em; }
  }
  .timecode { position: absolute; top: 9px; left: 9px; padding: 3px 7px; border-radius: 4px; background: #0b0d10b8; }
  .transport {
    margin: 10px 0;
    input { flex: 1; min-width: 54px; }
    output { color: var(--lum-muted); }
  }
  .sceneInfo {
    color: var(--lum-muted); line-height: 1.5; overflow-wrap: anywhere; max-height: 5em; overflow: auto;
    strong { color: var(--lum-text); }
  }
  .cueList {
    display: flex; flex-wrap: wrap; gap: 6px; margin-top: 7px; max-height: 8em; overflow: auto;
    button {
      text-align: left; line-height: 1.4; overflow-wrap: anywhere; white-space: normal;
      &.current { color: var(--lum-link); border-color: currentColor; }
    }
  }
  .notes {
    margin-top: 8px; line-height: 1.6; max-height: 8em; overflow: auto; scrollbar-width: thin;
    div { display: grid; grid-template-columns: 3em minmax(0, 1fr); }
    strong { color: var(--lum-muted); }
    span { overflow-wrap: anywhere; white-space: pre-line; }
  }
  .timing {
    display: grid; grid-template-rows: auto minmax(130px, 1fr) auto; border: 1px solid var(--lum-line); border-radius: 8px;
    min-width: 0; overflow: hidden; background: var(--lum-glass-panel);
    header, .readHeader { justify-content: space-between; }
    header { padding: 11px; border-bottom: 1px solid var(--lum-line); }
  }
  .queue {
    position: relative; min-height: 0; overflow: auto; contain: size; scrollbar-width: thin;
    button {
      display: grid; justify-content: stretch; width: calc(100% - 12px); margin: 6px; padding: 8px;
      gap: 3px; font-size: 11px; color: var(--lum-muted); text-align: left; background: transparent; border-color: transparent;
      &[aria-pressed=true] { border-color: var(--lum-link); background: var(--lum-glass-input); }
      &:hover { background: var(--lum-glass-input); }
    }
    .rowTitle { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--lum-text); font-size: 12px; font-weight: 600; }
  }
  .readout {
    padding: 10px; border-top: 1px solid var(--lum-line);
    p { margin: 6px 0 0; line-height: 1.5; color: var(--lum-muted); }
  }
  .timecode, .transport output, .timing { font-variant-numeric: tabular-nums; }
  .late, .readout p.late { color: var(--el-color-danger); }
  footer { margin-top: 12px; color: var(--lum-muted); line-height: 1.5; }
  @media (max-width: 790px) {
    .stageLayout { grid-template-columns: minmax(0, 1fr); }
    .timing { grid-template-rows: auto 140px auto; }
  }
}
</style>
