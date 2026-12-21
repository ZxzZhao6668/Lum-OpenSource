<template>
  <fieldset class="directorTimeline" :disabled="disabled" aria-label="调度时间轴">
    <div class="transport">
      <button type="button" aria-label="上一关键帧" title="上一关键帧" :disabled="time <= 0" @click="emit('seek', previous)"><icon-player-skip-back :size="16" /></button>
      <button type="button" class="play" :aria-label="playing ? '暂停' : '播放'" @click="emit('play')">
        <icon-player-pause-filled v-if="playing" :size="15" /><icon-player-play-filled v-else :size="15" />
      </button>
      <button type="button" aria-label="下一关键帧" title="下一关键帧" :disabled="time >= duration" @click="emit('seek', next)"><icon-player-skip-forward :size="16" /></button>
      <div class="timing">
        <input type="number" aria-label="当前时间（秒）" min="0" :max="duration" step="0.01" :value="(drag?.to ?? time).toFixed(2)" @change="changeTime($event)" />
        <span>/</span>
        <span v-if="lockedDuration">{{ duration }}</span>
        <input v-else type="number" aria-label="镜头时长（秒）" min="1" max="300" step="0.1" :value="duration" @change="changeTime($event, true)" />
        秒
      </div>
      <span class="trackName" :title="trackName">{{ trackName }}</span>
      <button type="button" class="keyAction" :disabled="!trackName || atFrame || frames.length >= 64" @click="emit('insert')"><icon-keyframe :size="16" />加关键帧</button>
      <button type="button" aria-label="移除关键帧" title="移除关键帧" :disabled="!atFrame || (!cameraMode && frames.length < 2)" @click="emit('remove')"><icon-trash :size="16" /></button>
    </div>
    <div class="scrub">
      <div class="ticks" aria-hidden="true">
        <span v-for="i in 6" :key="i">{{ +((i - 1) * duration / 5).toFixed(2) }}s</span>
      </div>
      <div ref="rail" class="rail" @pointermove="move" @pointerup="drop" @pointercancel="cancel" @lostpointercapture="cancel">
        <i class="elapsed" :style="{ width: position(time) }" />
        <input type="range" min="0" :max="duration" step="0.01" :value="time" aria-label="拖动播放头" @input="emit('seek', ($event.target as HTMLInputElement).valueAsNumber)" />
        <button v-for="frame in frames" :key="frame" type="button" :style="{ left: position(frame) }" :aria-pressed="time === frame"
          :title="`${+frame.toFixed(2)} 秒 · 拖动调整时刻`" :aria-label="`跳转到 ${+frame.toFixed(2)} 秒`"
          @pointerdown.prevent="begin($event, frame)" @click="!$event.detail && emit('seek', frame)"><icon-keyframe-filled :size="15" /></button>
        <i v-if="drag" class="previewKey" :style="{ left: position(drag.to) }"><icon-keyframe-filled :size="17" /></i>
      </div>
    </div>
  </fieldset>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { IconKeyframe, IconKeyframeFilled, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlayerSkipBack, IconPlayerSkipForward, IconTrash } from "@tabler/icons-vue";

const props = defineProps<{
  time: number; duration: number; frames: number[]; trackName?: string;
  playing: boolean; disabled: boolean; lockedDuration?: boolean; cameraMode: boolean;
}>();
const emit = defineEmits<{
  seek: [time: number]; duration: [seconds: number]; play: []; insert: []; remove: []; retime: [from: number, to: number];
}>();
const previous = computed(() => props.frames.findLast(t => t < props.time) ?? 0);
const next = computed(() => props.frames.find(t => t > props.time) ?? props.duration);
const atFrame = computed(() => props.frames.includes(props.time));
const position = (t: number) => t / props.duration * 100 + "%";
const rail = ref<HTMLDivElement>();
const drag = ref<{ pointer: number; from: number; to: number; x: number }>();
function begin(event: PointerEvent, frame: number) {
  if (props.disabled || event.button || !event.isPrimary) return;
  emit("seek", frame);
  drag.value = { pointer: event.pointerId, from: frame, to: frame, x: event.clientX };
  rail.value?.setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  const item = drag.value;
  const width = rail.value?.getBoundingClientRect().width;
  if (!item || !width || event.pointerId !== item.pointer) return;
  const delta = event.clientX - item.x;
  const seconds = item.from + delta * props.duration / width;
  item.to = Math.abs(delta) < 2 ? item.from : Math.min(props.duration, Math.max(0, Math.round(seconds * 100) / 100));
}
function drop(event: PointerEvent) {
  const item = drag.value;
  if (!item || event.pointerId !== item.pointer) return;
  move(event);
  if (!props.disabled && item.from !== item.to) emit("retime", item.from, item.to);
  cancel(event);
}
function cancel(event: PointerEvent) {
  if (event.pointerId !== drag.value?.pointer) return;
  drag.value = undefined;
  if (rail.value?.hasPointerCapture(event.pointerId)) rail.value.releasePointerCapture(event.pointerId);
}
function changeTime(event: Event, setDuration = false) {
  const input = event.target as HTMLInputElement;
  let value = input.valueAsNumber;
  if (!Number.isFinite(value)) value = setDuration ? props.duration : props.time;
  if (setDuration) {
    value = Math.min(300, Math.max(1, Math.round(value * 10) / 10));
    emit("duration", value);
  } else {
    value = Math.min(props.duration, Math.max(0, Math.round(value * 100) / 100));
    emit("seek", value);
  }
  input.value = String(value);
}
</script>

<style lang="scss" scoped>
.directorTimeline {
  border: 0;
  border-top: 1px solid var(--stageLine);
  padding: 10px 15px 9px;
  margin: 0;
  min-width: 0;
  background: #ffffff04;
  font-variant-numeric: tabular-nums;
  .transport {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
    align-items: center;
    button { border: 0; background: transparent; padding: 5px; min-height: 28px; }
    .play { width: 30px; height: 30px; background: var(--stageAccent); color: #12232c; border-radius: 50%; }
    .timing {
      display: inline-flex;
      gap: 6px;
      margin-left: 4px;
      align-items: center;
      color: var(--stageMuted);
      input { padding: 3px; text-align: center; width: 51px; appearance: textfield; }
      input::-webkit-inner-spin-button { appearance: none; }
      input:first-child { width: 58px; }
    }
    .trackName { margin-left: auto; min-width: 0; max-width: 20%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--stageMuted); }
    .keyAction { color: var(--stageAccent); }
  }
  .scrub {
    padding: 7px 6px 0;
    .ticks {
      font-size: 11px;
      display: flex;
      justify-content: space-between;
      color: var(--stageMuted);
      padding-bottom: 5px;
      background: repeating-linear-gradient(to right, var(--stageLine) 0 1px, transparent 1px 2%) left bottom / 100% 4px no-repeat;
    }
    .rail {
      position: relative;
      height: 36px;
      &::before, .elapsed { position: absolute; content: ""; height: 3px; top: 8px; background: #565f70; inset-inline: 0; }
      .elapsed { background: var(--stageAccent); }
      input {
        position: absolute;
        width: calc(100% + 10px);
        height: 18px;
        appearance: none;
        margin: 0;
        left: -5px;
        cursor: ew-resize;
        background: transparent;
        &::-webkit-slider-thumb { appearance: none; width: 10px; height: 17px; border-radius: 2px; background: #f6faff; }
        &::-moz-range-thumb { width: 10px; height: 17px; border-radius: 2px; background: #f6faff; }
      }
      button, .previewKey {
        position: absolute;
        transform: translateX(-50%);
        top: 19px;
        min-height: 16px;
        color: var(--stageMuted);
        background: transparent;
        border: 0;
        padding: 0;
        cursor: grab;
        touch-action: none;
        filter: drop-shadow(0 0 1px #000);
        &[aria-pressed=true] { color: var(--stageAccent); }
      }
      .previewKey { pointer-events: none; color: #fff; }
    }
  }
  @media (max-width: 1000px) {
    padding: 8px;
    .transport { gap: 3px; .trackName { display: none; } .keyAction { margin-left: auto; } }
  }
}
</style>
