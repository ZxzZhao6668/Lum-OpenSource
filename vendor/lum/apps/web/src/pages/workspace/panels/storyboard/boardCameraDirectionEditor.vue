<template>
  <button type="button" class="directionEntry" :disabled="disabled" @click="begin">
    导演画面控制器<span v-if="direction"> · {{ direction.framing }} {{ direction.lens }} mm</span>
  </button>
  <el-dialog v-if="draft" :modelValue="true" title="导演画面控制器" appendToBody width="min(980px, 95vw)"
    :closeOnClickModal="false" @close="draft=undefined">
    <div class="directorView">
      <section class="monitor">
        <header>起幅构图 · {{ ratio === 'auto' ? '按 16:9 示意' : ratio }}<span>{{ draft.framing }}　{{ draft.lens }} mm</span></header>
        <div class="viewfinder">
          <canvas ref="screen" aria-label="构图示意，橙色十字表示对焦点"
            @pointerdown="place" @pointermove="drag" />
        </div>
        <div class="targets">
          <button v-for="(person, index) in draft.subjects" :key="index" type="button"
            :aria-pressed="selected===index" @click="selected=index">{{ person.name || person.shape + (index + 1) }}</button>
          <button type="button" :aria-pressed="selected<0" @click="selected=-1">对焦点</button>
          <button type="button" :disabled="draft.subjects.length >= 8" @click="addSubject">＋ 站位</button>
        </div>
        <small>选中主体或焦点，在画面上点击或拖动定位。浅色轮廓为第一主体。画面仅示意位置与占比。</small>
        <div v-if="target" class="targetSettings">
          <div class="targetName">
            <select v-if="subject" v-model="subject.shape" aria-label="主体类型"><option>人物</option><option>物体</option></select>
            <input v-model="target.name" :aria-label="subject ? '主体名称' : '对焦目标'" :placeholder="subject ? '角色或物体名称' : '例如，主角右眼'" maxlength="60" />
            <button v-if="subject" type="button" @click="removeSubject">移除站位</button>
          </div>
          <label>距左 {{ target.x }}%<input v-model.number="target.x" type="range" min="0" max="100" /></label>
          <label>距顶 {{ target.y }}%<input v-model.number="target.y" type="range" min="0" max="100" /></label>
          <label v-if="subject" class="full">主体占画高 {{ subject.scale }}%<input v-model.number="subject.scale" type="range" min="3" max="100" /></label>
        </div>
      </section>
      <section class="cameraSettings">
        <div class="lensSettings">
          <label>景别
            <select v-model="draft.framing" @change="updateScale"><option v-for="(_, key) in framingScales" :key="key">{{ key }}</option></select>
          </label>
          <label>焦段
            <select v-model.number="draft.lens"><option v-for="mm in cameraLenses" :key="mm" :value="mm">{{ mm }} mm</option></select>
          </label>
          <label>景深
            <select v-model="draft.depth"><option v-for="value in depthOptions" :key="value">{{ value }}</option></select>
          </label>
        </div>
        <label class="measure">机位高度<input v-model.number="draft.height" type="range" min="0" max="2000" step="5" /><output>{{ draft.height }} cm</output></label>
        <label class="measure">方位角<input v-model.number="draft.azimuth" type="range" min="-180" max="180" /><output>{{ draft.azimuth }}°</output></label>
        <label class="measure">俯仰角<input v-model.number="draft.pitch" type="range" min="-90" max="90" /><output>{{ draft.pitch }}°</output></label>
        <small>方位以主体正面为 0°，右侧为正。俯仰以平视为 0°，仰拍为正。</small>
        <header>运镜路径 · 俯视 <button type="button" :disabled="!draft.path.length" @click="draft.path.pop()">撤回一点</button></header>
        <div class="route">
          <svg viewBox="0 0 200 200" role="img" aria-label="机位路径，中心为起点，上方为向前" @click="addWaypoint">
            <path d="M0 100H200M100 0V200M50 0V200M150 0V200M0 50H200M0 150H200" stroke="#596776" fill="none" stroke-dasharray="3 3" />
            <path :d="`M100 100 L${100-105*18/draft.lens} -5 H${100+105*18/draft.lens} Z`" fill="#b7ed6426" />
            <polyline :points="route" stroke="#ffb347" stroke-width="2" fill="none" />
            <circle v-for="(point,index) in draft.path" :key="index" :cx="100+point.x*10" :cy="100-point.y*10" r="3" fill="#ffb347" />
            <path d="M100 93L106 105H94Z" fill="#b7ed64" />
          </svg>
          <div>
            <small>从中心开始，点击增加途经点。上方为前进方向，虚线每格 5 米。</small>
            <div class="targets">
              <button v-for="preset in paths" :key="preset.label" type="button" @click="draft.path=preset.points.map(p=>({...p}))">{{ preset.label }}</button>
            </div>
            <template v-if="endpoint">
              <label>终点左右 {{ endpoint.x }} m<input v-model.number="endpoint.x" type="range" min="-10" max="10" step=".1" /></label>
              <label>终点前后 {{ endpoint.y }} m<input v-model.number="endpoint.y" type="range" min="-10" max="10" step=".1" /></label>
            </template>
            <button type="button" :disabled="draft.path.length>=10" @click="draft.path.push({x:0,y:0})">＋ 途经点</button>
          </div>
        </div>
        <label>运镜要求<input v-model="draft.motion" maxlength="120" placeholder="例如，缓推后停住，视线始终跟随人物" /></label>
        <label class="guideOption"><input v-model="draft.guide" type="checkbox" />生图时附上起幅构图参考图</label>
        <small role="status">{{ !draft.guide ? '仅通过文字提交画面要求。' : canAttach ? '会额外提交起幅构图参考图，具体效果取决于模型。' : '模型未声明可接收更多图片或参考位已满，将只提交画面要求文字。' }}</small>
      </section>
    </div>
    <details class="directionSummary"><summary>查看画面要求</summary><p>{{ cameraDirectionText(draft) }}</p></details>
    <template #footer>
      <el-button v-if="direction" :disabled="disabled" @click="apply(undefined)">关闭画面控制</el-button>
      <el-button @click="draft=undefined">取消</el-button>
      <el-button type="primary" :disabled="disabled || !validCameraDirection(draft)" @click="apply(draft)">采用画面要求</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watchPostEffect } from "vue";
import { cameraDirectionText, cameraLenses, depthOptions, drawCameraGuide, framingScales, newCameraDirection,
  validCameraDirection, type CameraDirection } from "./boardCameraDirection";

const props = defineProps<{ ratio: string; disabled?: boolean; canAttach: boolean; lens?: number; size?: string; emptyScene?: boolean }>();
const direction = defineModel<CameraDirection>();
const draft = ref<CameraDirection>();
const screen = ref<HTMLCanvasElement>();
const selected = ref(0);
const subject = computed(() => draft.value?.subjects[selected.value]);
const target = computed(() => subject.value ?? draft.value?.focus);
const route = computed(() => "100,100 " + draft.value?.path.map(p => (100 + p.x * 10) + "," + (100 - p.y * 10)).join(" "));
const endpoint = computed(() => draft.value?.path.at(-1));
const paths = [
  { label: "清空", points: [] },
  { label: "推近", points: [{ x: 0, y: 2 }] },
  { label: "拉远", points: [{ x: 0, y: -2 }] },
  { label: "横移", points: [{ x: 3, y: 0 }] },
  { label: "弧移", points: [{ x: 2, y: .5 }, { x: 3.5, y: 2 }, { x: 4, y: 4 }] },
];

watchPostEffect(() => {
  if (screen.value && draft.value) drawCameraGuide(screen.value, draft.value, props.ratio);
});
function begin() {
  draft.value = direction.value ? JSON.parse(JSON.stringify(direction.value)) : newCameraDirection(props.lens, props.size);
  if (props.emptyScene && !direction.value && draft.value) draft.value.subjects = [];
  selected.value = draft.value?.subjects.length ? 0 : -1;
}
function apply(value?: CameraDirection) {
  direction.value = value;
  draft.value = undefined;
}
function updateScale() {
  const item = draft.value;
  if (!item) return;
  const primary = item.subjects[0];
  if (primary) primary.scale = framingScales[item.framing];
}
function addSubject() {
  const d = draft.value;
  if (!d || d.subjects.length >= 8) return;
  selected.value = d.subjects.length;
  d.subjects.push({ name: "", shape: props.emptyScene ? "物体" : "人物", x: d.subjects.length % 2 ? 75 : 25, y: 50, scale: framingScales[d.framing] });
}
function removeSubject() {
  const d = draft.value;
  if (!d || !subject.value) return;
  d.subjects.splice(selected.value, 1);
  selected.value = Math.min(selected.value, d.subjects.length - 1);
}
function place(event: PointerEvent) {
  const canvas = screen.value;
  if (!canvas || !target.value || event.button !== 0) return;
  canvas.setPointerCapture(event.pointerId);
  drag(event);
}
function drag(event: PointerEvent) {
  const canvas = screen.value;
  if (!canvas?.hasPointerCapture(event.pointerId) || !target.value) return;
  const box = canvas.getBoundingClientRect();
  const pct = (value: number) => Math.max(0, Math.min(100, Math.round(value * 100)));
  target.value.x = pct((event.clientX - box.left) / box.width);
  target.value.y = pct((event.clientY - box.top) / box.height);
}
function addWaypoint(event: MouseEvent) {
  const d = draft.value;
  if (!d || d.path.length >= 10) return;
  const box = (event.currentTarget as SVGElement).getBoundingClientRect();
  const meters = (value: number) => Math.round(value * 200 - 100) / 10;
  d.path.push({ x: meters((event.clientX - box.left) / box.width), y: -meters((event.clientY - box.top) / box.height) });
}
</script>

<style scoped lang="scss">
.directionEntry, .directorView :is(input,button,select) {
  font: inherit; color: var(--lum-text); cursor: pointer;
  border: 1px solid var(--lum-line); border-radius: 6px; background: var(--lum-input);
  box-sizing: border-box; min-width: 0; padding: 6px 8px;
  &:disabled { opacity: .5; cursor: default; }
}
.directionEntry { font-size: 12px; }
.directorView {
  display: grid; grid-template-columns: 1.1fr 1fr; gap: 20px; color: var(--lum-text); font-size: 12px;
  max-height: 65dvh; overflow: auto; overscroll-behavior: contain;
  section { min-width: 0; display: grid; align-content: start; gap: 10px; }
  header { display: flex; align-items: center; justify-content: space-between; font-weight: 600; }
  span, small { font-size: 12px; color: var(--lum-muted); line-height: 1.6; }
  label { display: grid; gap: 5px; min-width: 0; }
  input:not([type]) { cursor: text; }
  input[type="range"], input[type="checkbox"] { padding: 0; margin: 0; accent-color: var(--lum-accent); }
  input[type="range"] { width: 100%; }
  .monitor {
    .viewfinder { display: grid; grid-template-columns: minmax(0, 1fr); place-items: center; background: #14181e; border-radius: 7px; overflow: hidden; }
    canvas { max-width: 100%; max-height: 34dvh; touch-action: none; cursor: crosshair; }
    .targetSettings { display: grid; gap: 8px 12px; grid-template-columns: repeat(2, minmax(0,1fr)); }
    .targetName, .full { grid-column: 1 / -1; }
    .targetName { display: flex; gap: 6px; flex-wrap: wrap; input { flex: 1 1 100px; } }
  }
  .targets {
    display: flex; flex-wrap: wrap; gap: 5px;
    button { padding: 4px 6px; overflow-wrap: anywhere; }
    [aria-pressed="true"] { border-color: var(--lum-accent); background: color-mix(in srgb,var(--lum-accent) 15%,transparent); }
  }
  .cameraSettings {
    .lensSettings { display: grid; gap: 8px; grid-template-columns: repeat(3,minmax(0,1fr)); }
    .measure { grid-template-columns: 58px 1fr 64px; align-items: center; output { text-align: right; font-variant-numeric: tabular-nums; } }
    .guideOption { display: flex; gap: 6px; }
    .route {
      display: grid; grid-template-columns: minmax(110px,42%) 1fr; gap: 12px;
      svg { width: 100%; background: #202a36; border-radius: 6px; cursor: crosshair; }
      & > div { display: grid; gap: 8px; }
    }
  }
  @media (max-width: 720px) { grid-template-columns: minmax(0,1fr); }
  @media (max-width: 460px) {
    .cameraSettings .route { grid-template-columns: minmax(0,1fr); svg { max-width: 190px; justify-self: center; } }
    .cameraSettings .lensSettings { grid-template-columns: repeat(2,minmax(0,1fr)); }
  }
}
.directionSummary {
  margin-top: 9px; font-size: 12px;
  summary { cursor: pointer; }
  p { margin: 6px 0; white-space: pre-wrap; }
}
</style>
