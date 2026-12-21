<template>
  <g ref="rig" class="directorRig" :class="{ editable }" stroke-linecap="round" stroke-linejoin="round"
    @pointermove="move" @pointerup="end" @pointercancel="end" @lostpointercapture="end">
    <path :d="bones" fill="none" stroke="#0a101a" stroke-width="5.4" />
    <path :d="bones" fill="none" :stroke="color" stroke-width="3.6" />
    <circle :cx="joints[0].x" :cy="joints[0].y" :r="form === 'human' ? 7 : 8" :fill="color" stroke="#141c28" stroke-width="1" />
    <path :transform="`translate(${joints[0].x},${joints[0].y}) rotate(${pose.facing})`" d="M 1 -3 L 5 0 L 1 3 Z" fill="#152531" />
    <g v-if="editable" data-control="">
      <circle v-for="(point, index) in joints" :key="index" :cx="point.x" :cy="point.y" r="2.3" stroke="#10151f" fill="#fff" stroke-width="0.8"
        @pointerdown.stop="begin($event, index)"><title>{{ labels[index] }}</title></circle>
    </g>
  </g>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { bonePairs, jointNames, type DirectorActor, type DirectorKey } from "../sceneDirector";
const props = defineProps<{ pose: DirectorKey; form: DirectorActor["form"]; color: string; editable: boolean }>();
const emit = defineEmits<{ begin: []; move: [patch: Partial<DirectorKey>] }>();
const rig = ref<SVGGElement>();
const labels = computed(() => jointNames(props.form));
const joints = computed(() => props.pose.joints);
const bones = computed(() => bonePairs(props.form).map(([a, b]) => {
  const start = joints.value[a], end = joints.value[b];
  return `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
}).join(" "));
let drag: { pointer: number; index: number; started: boolean } | undefined;
function begin(event: PointerEvent, index: number) {
  if (!props.editable || event.button || !event.isPrimary) return;
  event.preventDefault();
  drag = { pointer: event.pointerId, index, started: false };
  rig.value?.setPointerCapture(event.pointerId);
}
function move(event: PointerEvent) {
  if (!props.editable || !drag || event.pointerId !== drag.pointer) return;
  const matrix = rig.value?.getScreenCTM();
  if (!matrix) return;
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  const bound = (v: number) => Math.min(100, Math.max(0, Math.round(v * 10) / 10));
  if (!drag.started) { emit("begin"); drag.started = true; }
  const next = joints.value.slice();
  next[drag.index] = { x: bound(point.x), y: bound(point.y) };
  emit("move", { pose: "自定义", joints: next });
}
function end(event: PointerEvent) {
  if (event.pointerId !== drag?.pointer) return;
  drag = undefined;
  if (rig.value?.hasPointerCapture(event.pointerId)) rig.value.releasePointerCapture(event.pointerId);
}
</script>

<style scoped lang="scss">
.directorRig.editable {
  touch-action: none;
  g circle {
    cursor: grab;
    &:hover { fill: #ffda7c; stroke-width: 1.3; }
    &:active { cursor: grabbing; }
  }
}
</style>
