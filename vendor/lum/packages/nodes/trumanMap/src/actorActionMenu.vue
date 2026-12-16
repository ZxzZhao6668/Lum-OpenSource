<template>
  <div class="actorActions" @keydown.stop @wheel.stop>
    <strong>人物动作库</strong>
    <template v-if="actors.length">
      <label>演员
        <select v-model="actorId" :disabled="disabled" aria-label="选择骨骼人物">
          <option v-for="(actor, index) in actors" :key="actor.id" :value="actor.id">{{ index + 1 }} · {{ actor.name }}</option>
        </select>
      </label>
      <label>动作
        <select v-model="animationId" :disabled="disabled" aria-label="选择表演动作">
          <optgroup v-for="{ category, entries } in animationGroups" :key="category" :label="category">
            <option v-for="item in entries" :key="item.id" :value="item.id">{{ item.name }} · {{ item.duration.toFixed(1) }} 秒</option>
          </optgroup>
        </select>
      </label>
      <label v-if="selected">写入
        <select v-model="replace" aria-label="动作写入方式" :disabled="disabled">
          <option :value="false">追加到轨道末尾</option>
          <option :value="true">替换所选动作 · 保持时长</option>
        </select>
      </label>
      <label v-if="!replacing">速度
        <select v-model="speed" aria-label="动作播放速度" :disabled="disabled">
          <option v-for="value in speeds" :key="value" :value="value">{{ value }} ×</option>
        </select>
      </label>
      <p v-if="replacing">将替换「{{ replacing.name }}」{{ replacing.motion ? '及其局部骨骼动作' : '' }}，保留原时间段。</p>
      <p v-else>{{ track ? '接在已有动作和走位之后' : '自动新建轨道，从原地开始' }}，持续 {{ (animation.duration / speed).toFixed(2) }} 秒。</p>
      <p v-if="shared">该组共用动线，组内骨骼人物会同步表演。</p>
      <p v-if="warning" role="alert">{{ warning }}</p>
      <button type="button" :disabled="disabled || !!warning" @click="apply">{{ replacing ? '替换所选动作' : '添加动作' }}</button>
    </template>
    <p v-else>请先在素材库添加骨骼人物，或显示已隐藏的骨骼人物。胶囊人不支持动作库。</p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { animationGroups, getCharacterAnimation } from "./characterAnimations";
import { getPerformanceClips, getPerformanceClipDuration, type PerformanceClip } from "./performanceClips";
import { getPerformanceObjectIds, getPerformanceSubjectIds, type PerformanceTrack } from "./performanceDocument";
import type { SceneObject, SceneObjectGroup } from "./sceneDocument";

const props = defineProps<{
  objects: SceneObject[];
  groups?: SceneObjectGroup[];
  tracks: PerformanceTrack[];
  subjectId?: string;
  selectedTrackId?: string;
  selectedClipId?: string;
  disabled?: boolean;
}>();
const emit = defineEmits<{ apply: [track: PerformanceTrack, clipId: string] }>();
const actors = computed(() => props.objects.filter(object => object.visible && object.asset.shape === "riggedPerson"));
const selectedTrack = props.tracks.find(track => track.id === props.selectedTrackId);
const initialIds = selectedTrack ? getPerformanceSubjectIds(selectedTrack, props.tracks, props.groups) : [];
const actorId = ref(actors.value.find(actor => actor.id === props.subjectId)?.id
  ?? actors.value.find(actor => initialIds.includes(actor.id))?.id ?? actors.value[0]?.id);
const actor = computed(() => actors.value.find(item => item.id === actorId.value));
const track = computed(() => props.tracks.find(item => item.objectId === actorId.value)
  ?? props.tracks.find(item => actorId.value && getPerformanceSubjectIds(item, props.tracks, props.groups).includes(actorId.value)));
const shared = computed(() => {
  const ids = track.value ? getPerformanceSubjectIds(track.value, props.tracks, props.groups)
    : getPerformanceObjectIds(actorId.value ?? "", props.groups).filter(id => !props.tracks.some(item => item.controller === "object" && item.objectId === id));
  return ids.length > 1;
});
const clips = computed(() => {
  const current = track.value;
  const object = current && props.objects.find(item => item.id === current.objectId);
  return object ? getPerformanceClips(current, object) : [];
});
const selected = computed(() => {
  const clip = track.value?.id === props.selectedTrackId && clips.value.find(item => item.id === props.selectedClipId);
  return clip && clip.kind === "pose" ? clip : undefined;
});
const replace = ref(false);
const replacing = computed(() => replace.value ? selected.value : undefined);
const animationId = ref(animationGroups[0]!.entries[0]!.id);
const animation = computed(() => getCharacterAnimation(animationId.value)!);
const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
const speed = ref(1);
const rate = computed(() => replacing.value ? animation.value.duration / getPerformanceClipDuration(replacing.value) : speed.value);
const warning = computed(() => {
  const current = track.value;
  if (!actor.value) return "请重新选择演员。";
  if (!current) return "";
  if (current.enabled === false) return "请先启用演员轨道。";
  if (replacing.value) {
    if (replacing.value.enabled === false) return "所选动作已停用，请选择其他片段。";
    if (rate.value < 0.1 || rate.value > 8) return "片段与动作时长差距过大，请改为追加。";
  } else {
    if (current.clips && current.clips.length >= 128) return "轨道已有 128 个片段，请替换已有动作。";
    if (current.clips?.some(clip => clip.kind === "pose" && clip.enabled !== false && clip.trigger)) return "该轨动作由其他片段触发，请选中动作进行替换。";
    if (!current.clips && current.points.length >= 64 && current.events?.some(event => event.at === current.points.length - 1)) return "路线已满，请替换已有动作。";
  }
  return "";
});

function apply() {
  const person = actor.value;
  if (!person || props.disabled || warning.value) return;
  const current = track.value;
  const original = replacing.value;
  const id = original?.id ?? crypto.randomUUID();
  const { name, duration, id: animation } = getCharacterAnimation(animationId.value)!;
  const timing = { animation, sourceIn: 0, sourceOut: duration, rate: rate.value };
  const label = original?.name.startsWith("说：") ? original.name : name;
  // 旧式逐点路线保留瞬移、惯性和路径点事件，避免为添加动作重建整条动线。
  if (current && !current.clips && current.controller !== "object") {
    const events = current.events ?? [];
    const previous = original && events.find(event => (event.clipId ?? "event" + event.at) === original.id);
    if (original && !previous) return;
    const last = current.points.length - 1;
    const at = previous?.at ?? (events.some(event => event.at === last) ? last + 1 : last);
    const points = at > last ? [...current.points, current.points[last]!] : current.points;
    const event = { at, text: label, seconds: duration / rate.value, clipId: id, clipKind: "pose" as const, ...timing, ...(previous?.target ? { target: previous.target } : {}) };
    emit("apply", { ...current, points, events: [...events.filter(item => item !== previous), event] }, id);
    return;
  }
  const start = original?.start ?? Math.max(0, ...clips.value.filter(clip => clip.enabled !== false && (clip.kind === "move" || clip.kind === "pose")).map(clip => clip.start + getPerformanceClipDuration(clip)));
  const clip: PerformanceClip = {
    id, kind: "pose", name: label, start, sourceDuration: duration, ...timing,
    ...(original?.target ? { target: original.target } : {}), ...(original?.trigger ? { trigger: original.trigger } : {}),
  };
  const base: PerformanceTrack = current ?? {
    id: crypto.randomUUID(), objectId: person.id, points: [[person.position.x, person.position.y, person.position.z]],
  };
  const next = original ? clips.value.map(item => item.id === id ? clip : item) : [...clips.value, clip];
  emit("apply", { ...base, clips: next }, id);
}
</script>

<style scoped>
.actorActions {
  display: grid;
  gap: 10px;
  max-height: min(65vh, 400px);
  overflow: auto;
  font-size: 13px;
  color: var(--el-text-color-primary);
  label { display: grid; grid-template-columns: 36px minmax(0, 1fr); align-items: center; }
  select, button { font: inherit; min-height: 32px; border-radius: 7px; padding: 0 7px; }
  select { min-width: 0; background: var(--el-bg-color-overlay); color: inherit; border: 1px solid var(--el-border-color); }
  button { background: var(--el-color-primary); color: var(--el-color-white); border: 0; cursor: pointer; }
  button:disabled { opacity: .55; cursor: default; }
  p { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; overflow-wrap: anywhere; }
  p[role="alert"] { color: var(--el-color-warning); }
}
</style>
