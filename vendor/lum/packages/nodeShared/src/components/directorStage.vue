<template>
  <div class="directorStage">
    <div class="assetShelf">
      <button type="button" :disabled="disabled || full" @click="emit('add')"><icon-user-plus :size="16" />添加角色</button>
      <input v-if="assets.length > 6" v-model="search" type="search" aria-label="搜索角色与素材" placeholder="搜索角色与素材" />
      <div class="assets">
      <button v-for="asset in matches" :key="asset.id" type="button" class="asset" :disabled="disabled || full" :title="`拖入场景 · ${asset.name}`"
        @pointerdown="beginAsset($event, asset)" @pointermove="moveAsset" @pointerup="dropAsset" @pointercancel="cancelAsset" @lostpointercapture="cancelAsset"
        @dragstart.prevent @click="!$event.detail && emit('add', undefined, asset)">
        <slot name="thumbnail" :asset="asset">
          <img v-if="asset.src" :src="asset.src" alt="" loading="lazy" draggable="false" />
          <icon-man v-else :size="18" />
        </slot>
        <span>{{ asset.name }}</span>
      </button>
      <span v-if="full" role="status">已达 24 个角色</span>
      <span v-else-if="search && !matches.length">未找到素材</span>
      <span v-else-if="assets.length">拖到图中脚底位置</span>
      </div>
    </div>
    <div class="tools">
      <template v-if="!cameraMode">
        <button v-for="item in tools" :key="item.id" type="button" :aria-pressed="tool === item.id" :disabled="disabled || !selected" @click="emit('tool', item.id)">
          <component :is="item.icon" :size="15" />{{ item.name }}
        </button>
      </template>
      <label v-if="tool === 'route' && routeMax > time" class="routeTime">
        到 <input type="number" aria-label="路线结束时间（秒）" :min="time + 0.01" :max="routeMax" step="0.01"
          :value="routeEnd.toFixed(2)" @change="changeEnd($event)" /> 秒
      </label>
      <span>{{ hint }}</span>
    </div>
    <div class="viewport">
      <div v-if="src && !failed" class="frame" :style="{ width: 'min(100cqw, ' + ratio * 100 + 'cqh)', aspectRatio: String(ratio) }">
        <img :key="src" ref="image" :src="src" alt="原场景图" draggable="false" :style="{ visibility: size ? 'visible' : 'hidden' }" @load="loaded" @error="failed = true" />
        <svg v-if="size" ref="overlay" :viewBox="`0 0 ${width} 1000`" :class="{ targetMode }" aria-label="调度画面"
          @pointerdown="target" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="endDrag" @lostpointercapture="endDrag">
          <g v-if="!playing" data-control="" fill="none" stroke-width="4" pointer-events="none">
            <g v-for="item in actors" :key="item.actor.id" :stroke="item.color" :opacity="item.active ? 1 : 0.45">
              <polyline :points="item.actor.keys.map(pointText).join(' ')" stroke="#0b1522" stroke-width="8" />
              <polyline :points="item.actor.keys.map(pointText).join(' ')" stroke-width="5" stroke-dasharray="15 9" />
              <circle v-for="k in item.actor.keys" :key="k.time" :cx="px(k.x)" :cy="py(k.y)" r="6" fill="#162637" />
            </g>
            <polyline v-if="plan.camera.length" :points="plan.camera.map(pointText).join(' ')" stroke="#faca80" stroke-dasharray="16 8" />
          </g>
          <g v-for="item in actors" :key="item.actor.id" :class="{ movable: !targetMode }" :opacity="item.pose.hidden ? .32 : 1"
            :data-control="item.pose.hidden ? '' : undefined" :pointer-events="targetMode ? 'none' : 'auto'" @pointerdown.stop="beginActor($event, item)">
            <title>{{ item.actor.name }}</title>
            <g :transform="`translate(${pointText(item.pose)}) scale(${item.pose.scale / 10}) translate(-50,-100)`">
              <rect v-if="item.active && !playing" data-control="" x="0" y="0" width="100" height="100" rx="2" fill="#ffffff04"
                :stroke="item.color" stroke-width=".65" stroke-dasharray="3 3" pointer-events="none" />
              <rect :x="item.actor.form === 'human' ? 32 : 10" y="9" :width="item.actor.form === 'human' ? 36 : 80" height="91" fill="transparent" />
              <ellipse cx="50" cy="100" rx="16" ry="2.5" fill="#111a24" :stroke="item.color" stroke-width=".6" />
              <directorRig :pose="item.pose" :form="item.actor.form" :color="item.color" :editable="item.active && tool === 'pose' && !playing && !disabled"
                @begin="emit('begin')" @move="emit('move', $event)" />
              <path :transform="`translate(50,92) rotate(${item.pose.facing})`" d="M 0 -1.2 H 28 V -4 L 37 0 L 28 4 V 1.2 H 0 Z"
                :fill="item.color" stroke="#152531" stroke-width=".7" />
            </g>
            <g v-for="arrow in item.arrows" :key="arrow.type" :stroke="arrow.color" :transform="arrow.transform" pointer-events="none">
              <line :x2="arrow.length" y2="0" stroke-width="4" :stroke-dasharray="arrow.type === 'gaze' ? '9 8' : undefined" />
              <path :transform="`translate(${arrow.length},0)`" d="M -18 -9 L 0 0 L -18 9" stroke-width="5" fill="none" />
            </g>
            <text :x="px(item.pose.x)" :y="py(item.pose.y) + (item.pose.y > 95 ? -24 : 37)"
              :text-anchor="item.pose.x < 12 ? 'start' : item.pose.x > 88 ? 'end' : 'middle'" font-size="28" font-weight="600"
              :fill="item.color" stroke="#10141d" stroke-width="7" stroke-linejoin="round" paint-order="stroke">{{ item.actor.name }}</text>
          </g>
          <g v-if="plan.camera.length || cameraMode" :transform="`translate(${pointText(camera)})`" stroke="#ffd08b" stroke-width="4"
            fill="none" pointer-events="none" :data-control="!plan.camera.length ? '' : undefined">
            <circle r="18" /><path d="M -32 0 H 32 M 0 -32 V 32 M -55 -19 V -36 H -38 M 55 -19 V -36 H 38 M -55 19 V 36 H -38 M 55 19 V 36 H 38" />
          </g>
          <g v-if="tool === 'route' && active && !playing" data-control="" pointer-events="none" fill="none" :stroke="active.color">
            <circle :cx="px(active.pose.x)" :cy="py(active.pose.y)" r="21" stroke-width="4" />
            <polyline v-if="stroke.length" :points="[active.pose,...stroke].map(pointText).join(' ')" stroke-width="7" stroke-linejoin="round" />
            <circle v-if="stroke.length" :cx="px(stroke.at(-1)!.x)" :cy="py(stroke.at(-1)!.y)" r="11" stroke-width="5" fill="#0e1829" />
          </g>
          <g v-if="pending?.position" data-control="" :transform="`translate(${pointText(pending.position)})`" pointer-events="none">
            <circle r="15" fill="#98edd3" stroke="#0a1923" stroke-width="5" />
            <text y="-26" text-anchor="middle" fill="#fff" stroke="#10141d" stroke-width="7" paint-order="stroke" font-size="30">{{ pending.asset.name }}</text>
          </g>
        </svg>
      </div>
      <p v-else role="alert">{{ failed ? '场景图加载失败，请检查原图是否可用' : '请先选择场景图' }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconArrowsMove, IconBone, IconEye, IconMan, IconRoute, IconTargetArrow, IconUserPlus } from "@tabler/icons-vue";
import { actorAt, cameraAt, type DirectorAsset, type DirectorKey, type DirectorPoint, type SceneDirecting } from "../sceneDirector";
import directorRig from "./directorRig.vue";

type Tool = "move" | "route" | "pose" | "gaze" | "attack";
const props = defineProps<{
  plan: SceneDirecting; src: string; assets: DirectorAsset[]; selected: string; time: number;
  cameraMode: boolean; tool: Tool; disabled: boolean; playing: boolean;
}>();
const emit = defineEmits<{
  tool: [value: Tool]; select: [id: string]; add: [position?: DirectorPoint, asset?: DirectorAsset];
  begin: []; move: [patch: Partial<DirectorKey>]; camera: [point: DirectorPoint];
  route: [path: DirectorPoint[], aspect: number, end: number];
}>();
const search = ref("");
const matches = computed(() => props.assets.filter(asset => asset.name.toLowerCase().includes(search.value.trim().toLowerCase())));
watch(() => props.assets.length, length => { if (length <= 6) search.value = ""; });
const full = computed(() => props.plan.actors.length >= 24);
const tools = [
  { id: "move", name: "站位", icon: IconArrowsMove },
  { id: "route", name: "画路线", icon: IconRoute },
  { id: "pose", name: "骨架", icon: IconBone },
  { id: "gaze", name: "视线", icon: IconEye },
  { id: "attack", name: "攻击", icon: IconTargetArrow },
] as const;
const targetMode = computed(() => props.cameraMode || props.tool === "gaze" || props.tool === "attack" || props.tool === "route");
const active = computed(() => actors.value.find(item => item.active));
const nextKey = computed(() => active.value?.actor.keys.find(key => key.time > props.time));
const routeMax = computed(() => nextKey.value?.time ?? props.plan.duration);
const routeEnd = ref(0);
const stroke = ref<DirectorPoint[]>([]);
function changeEnd(event: Event) {
  const input = event.target as HTMLInputElement;
  const value = Math.round(input.valueAsNumber * 100) / 100;
  routeEnd.value = value > props.time ? Math.min(value, routeMax.value) : routeMax.value;
  input.value = routeEnd.value.toFixed(2);
}
const hint = computed(() => {
  if (props.cameraMode) return "点击或拖动取景中心，切换时间可设置运镜轨迹";
  if (!props.selected) return "先添加或选中角色";
  if (props.tool === "route") {
    if (props.time >= routeMax.value) return "已到片尾，请先将播放头往前拖";
    if (active.value?.pose.hidden) return "请先勾选入画";
    return nextKey.value && routeEnd.value === routeMax.value ? "拖出弯道，自动接到下一关键帧" : "从脚底拖出路线，或直接点终点";
  }
  return { move: "拖动角色定位，换时间再拖动添加轨迹", pose: "拖动白色关节点调整姿态", gaze: "点击或拖动指定视线终点", attack: "点击或拖动指定攻击目标" }[props.tool];
});

const size = ref<{ width: number; height: number }>();
const failed = ref(false);
const image = ref<HTMLImageElement>();
const overlay = ref<SVGSVGElement>();
watch(() => props.src, () => { size.value = undefined; failed.value = false; });
function loaded(event: Event) {
  const img = event.target as HTMLImageElement;
  size.value = { width: img.naturalWidth, height: img.naturalHeight };
}
const ratio = computed(() => size.value ? size.value.width / size.value.height : 1);
const width = computed(() => 1000 * ratio.value);

function cursor(event: PointerEvent) {
  const matrix = overlay.value?.getScreenCTM();
  if (!matrix) return;
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return { x: p.x / width.value * 100, y: p.y / 10 };
}
async function exportImage() {
  const img = image.value;
  if (!img || !size.value || !overlay.value) throw new Error("请等待场景图加载完成");
  const time = props.time;
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 4096 / Math.max(size.value.width, size.value.height));
  canvas.width = Math.max(1, Math.round(size.value.width * scale));
  canvas.height = Math.max(1, Math.round(size.value.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建画布");
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const drawing = overlay.value.cloneNode(true) as SVGSVGElement;
  drawing.querySelectorAll("[data-control]").forEach(handle => handle.remove());
  drawing.setAttribute("width", String(canvas.width));
  drawing.setAttribute("height", String(canvas.height));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(drawing)], { type: "image/svg+xml;charset=utf-8" }));
  try {
    const layer = new Image();
    layer.src = url;
    await layer.decode();
    ctx.drawImage(layer, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("导出构图参考图失败");
    const link = document.createElement("a");
    link.download = `构图参考图-${time.toFixed(2)}秒.png`;
    link.href = URL.createObjectURL(png);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 5000);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const px = (x: number) => x * width.value / 100;
const py = (y: number) => y * 10;
const pointText = (p: DirectorPoint) => `${px(p.x)},${py(p.y)}`;
const bound = (v: number) => Math.min(100, Math.max(0, Math.round(v * 100) / 100));
const point = (x: number, y: number) => ({ x: bound(x), y: bound(y) });
const camera = computed(() => cameraAt(props.plan, props.time));
const colors = ["#9df0d5", "#f4c18b", "#a9c4ff", "#f3acdd", "#dae594", "#99ddff"];
const actors = computed(() => props.plan.actors.map((actor, index) => {
  const pose = actorAt(actor, props.time);
  const arrows = (["attack", "gaze"] as const).flatMap(type => {
    const end = pose[type];
    if (!end) return [];
    const origin = pose.joints[type === "gaze" ? 0 : 7];
    const x = px(pose.x) + (origin.x - 50) * pose.scale / 10;
    const y = py(pose.y) + (origin.y - 100) * pose.scale / 10;
    const dx = px(end.x) - x, dy = py(end.y) - y;
    const angle = Math.atan2(dy, dx) * 180 / Math.PI;
    return [{ type, color: type === "gaze" ? "#7ae4ff" : "#ff817b", length: Math.hypot(dx, dy), transform: `translate(${x},${y}) rotate(${angle})` }];
  });
  return { actor, active: props.selected === actor.id && !props.cameraMode, pose, arrows, color: colors[index % colors.length] };
}).filter(item => !item.pose.hidden || (item.active && !props.playing)).sort((a,b) => b.pose.depth - a.pose.depth));

const pending = ref<{ pointer: number; asset: DirectorAsset; x: number; y: number; position?: DirectorPoint; moved: boolean }>();
function beginAsset(event: PointerEvent, asset: DirectorAsset) {
  if (props.disabled || full.value || !event.isPrimary || event.button) return;
  pending.value = { pointer: event.pointerId, asset, x: event.clientX, y: event.clientY, moved: false };
  (event.currentTarget as HTMLButtonElement).setPointerCapture(event.pointerId);
}
function moveAsset(event: PointerEvent) {
  const item = pending.value;
  if (!item || event.pointerId !== item.pointer) return;
  if (Math.hypot(event.clientX - item.x, event.clientY - item.y) > 5) item.moved = true;
  const p = cursor(event);
  item.position = p && p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100 ? point(p.x, p.y) : undefined;
}
function cancelAsset(event: PointerEvent) {
  if (event.pointerId !== pending.value?.pointer) return;
  pending.value = undefined;
}
function dropAsset(event: PointerEvent) {
  const item = pending.value;
  if (!item || event.pointerId !== item.pointer) return;
  moveAsset(event);
  if (!item.moved || item.position) emit("add", item.position, item.asset);
  cancelAsset(event);
}
let drag: { pointer: number; origin?: DirectorPoint; down?: DirectorPoint; started: boolean } | undefined;
watch([() => props.tool, () => props.selected, () => props.time, routeMax], () => {
  routeEnd.value = routeMax.value;
  stroke.value = [];
}, { immediate: true });
function beginActor(event: PointerEvent, item: typeof actors.value[number]) {
  if (props.disabled || event.button || !event.isPrimary) return;
  const p = cursor(event);
  if (!p) return;
  emit("select", item.actor.id);
  drag = { pointer: event.pointerId, origin: { x: item.pose.x - p.x, y: item.pose.y - p.y }, down: { x: event.clientX, y: event.clientY }, started: false };
  overlay.value?.setPointerCapture(event.pointerId);
}
function target(event: PointerEvent) {
  if (props.disabled || event.button || !event.isPrimary || !targetMode.value) return;
  drag = { pointer: event.pointerId, started: false };
  overlay.value?.setPointerCapture(event.pointerId);
  moveDrag(event);
}
function moveDrag(event: PointerEvent) {
  if (!drag || props.disabled || event.pointerId !== drag.pointer) return;
  const p = cursor(event);
  if (!p) return;
  if (!drag.started) {
    if (drag.down && Math.hypot(drag.down.x - event.clientX, drag.down.y - event.clientY) < 2) return;
    if (props.tool !== "route") emit("begin");
    drag.started = true;
  }
  if (props.tool === "route") {
    const last = stroke.value.at(-1);
    const sample = point(p.x, p.y);
    if (!last || Math.hypot((sample.x-last.x) * ratio.value, sample.y-last.y) > .45) {
      if (stroke.value.length >= 512) stroke.value = stroke.value.filter((_, i) => i % 2 === 0);
      stroke.value.push(sample);
    }
  } else if (drag.origin) emit("move", point(p.x + drag.origin.x, p.y + drag.origin.y));
  else if (props.cameraMode) emit("camera", point(p.x, p.y));
  else if (props.tool === "attack" || props.tool === "gaze") emit("move", { [props.tool]: point(p.x, p.y) });
}
function endDrag(event: PointerEvent) {
  if (drag?.pointer !== event.pointerId) return;
  if (event.type === "pointerup" && stroke.value.length && props.tool === "route") {
    moveDrag(event);
    emit("route", stroke.value, ratio.value, routeEnd.value);
  }
  stroke.value = [];
  drag = undefined;
  if (overlay.value?.hasPointerCapture(event.pointerId)) overlay.value.releasePointerCapture(event.pointerId);
}
defineExpose({ exportImage });
</script>

<style lang="scss" scoped>
.directorStage {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  .assetShelf, .assets, .tools {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    overflow-x: auto;
    flex: none;
    > span { color: var(--stageMuted); font-size: 12px; white-space: nowrap; }
  }
  .assetShelf {
    border-bottom: 1px solid var(--stageLine);
    min-height: 52px;
    input { flex: none; width: 126px; height: 34px; }
    button { min-height: 38px; }
  }
  .assets {
    flex: 1;
    min-width: 0;
    padding: 0;
    scrollbar-width: thin;
    .asset {
      cursor: grab;
      touch-action: pan-x;
      user-select: none;
      padding: 3px 9px 3px 4px;
      &:active { cursor: grabbing; }
      img { width: 30px; height: 30px; border-radius: 5px; object-fit: cover; }
      span { max-width: 110px; overflow: hidden; text-overflow: ellipsis; }
    }
  }
  .tools {
    button { padding: 4px 8px; border-color: transparent; background: transparent; }
    .routeTime { display: flex; gap: 4px; align-items: center; white-space: nowrap; font-size: 12px; color: var(--stageAccent); }
    .routeTime input { width: 68px; padding: 4px; }
    span { margin-left: auto; }
  }
  .viewport {
    flex: 1;
    min-height: 0;
    display: grid;
    place-items: center;
    container-type: size;
    background: #070b10c2;
    .frame {
      position: relative;
      user-select: none;
      img, svg { position: absolute; inset: 0; width: 100%; height: 100%; }
      img { pointer-events: none; }
      svg {
        touch-action: none;
        &.targetMode { cursor: crosshair; }
        .movable { cursor: grab; &:active { cursor: grabbing; } }
      }
    }
  }
}
</style>
