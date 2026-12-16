<template>
  <fieldset class="stageQuality" :disabled="disabled">
    <legend>渲染模式</legend>
    <div class="modes">
      <button v-for="item in profiles" :key="item.id" type="button" :aria-pressed="settings.profile === item.id" @click="selectProfile(item.id)">{{ item.label }}</button>
    </div>
    <p>{{ description }}</p>
    <template v-if="settings.profile !== 'basic'">
      <label v-if="settings.profile === 'cinema'">渲染引擎
        <select v-model="settings.engine" aria-label="渲染引擎"><option value="eevee">EEVEE · 快速着色</option><option value="cycles">Cycles · 光线追踪</option></select>
      </label>
      <label>环境效果
        <select v-model="settings.atmosphere"><option value="none">关闭</option><option value="mist">薄雾</option><option value="dust">浮尘</option><option value="both">薄雾与浮尘</option></select>
      </label>
      <label>风力<input v-model.number="settings.wind" type="range" min="0" max="1" step=".05" /><output>{{ Math.round(settings.wind * 100) }}%</output></label>
      <label>景深
        <select v-model.number="settings.aperture"><option :value="0">关闭</option><option v-for="v in [1.4, 2.8, 4, 5.6, 8, 11, 16]" :key="v" :value="v">跟随机位目标 · f/{{ v }}</option></select>
      </label>
      <label>动态模糊
        <select v-model.number="settings.shutter"><option :value="0">关闭</option><option v-for="v in [.25,.4,.5,.75]" :key="v" :value="v">快门角 {{ Math.round(v * 360) }}°</option></select>
      </label>
      <p>实时监看使用简模。请先渲染当前帧确认造型、构图与焦点。风力影响内置长袍与环境效果。</p>
    </template>
    <div class="sizes">
      <button v-for="size in sizes" :key="size.label" type="button" :aria-pressed="settings.width === size.width && settings.height === size.height" :title="size.width + ' × ' + size.height" @click="settings.width = size.width; settings.height = size.height">{{ size.label }}</button>
    </div>
    <div class="dimensions">
      <label>宽<input v-model.number="settings.width" aria-label="渲染宽度" type="number" min="64" :max="limit" step="2" /></label>
      <button type="button" title="交换宽高" aria-label="交换宽高" @click="swap">⇄</button>
      <label>高<input v-model.number="settings.height" aria-label="渲染高度" type="number" min="64" :max="limit" step="2" /></label>
    </div>
    <label>帧率<input v-model.number="settings.fps" type="number" min="1" max="60" /></label>
    <p v-if="valid" role="status">{{ frames }} 帧 · {{ duration }} 秒<span v-if="slow"> · 建议先试渲单帧，完整视频耗时较长</span></p>
    <p v-else role="alert">宽高需为 64 至 {{ limit }} 的偶数，总像素不超过 {{ limit === 1920 ? '1920×1080' : '3840×2160' }}，帧率为 1 至 60 的整数。</p>
  </fieldset>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { fitsOutput, type StageOutput } from "./stageOutput";
const settings = defineModel<StageOutput>({ required: true });
const props = defineProps<{ duration: number; disabled: boolean }>();
const profiles = [
  { id: "basic", label: "普通白模" }, { id: "detail", label: "精细白模" }, { id: "cinema", label: "电影彩模" },
] as const;
const description = computed(() => ({
  basic: "沿用场景原有简模，快速确认走位和运镜。",
  detail: "布景与角色以白模显示，柔光和环境遮蔽突出层次。可选薄雾区分远近。",
  cinema: "保留衣装配色和角色材质。选中人物可绑定资产图与骨骼 GLB。",
})[settings.value.profile]);
const limit = computed(() => settings.value.profile === "basic" ? 1920 : 3840);
const valid = computed(() => fitsOutput(settings.value.width, settings.value.height, limit.value === 1920) &&
  Number.isInteger(settings.value.fps) && settings.value.fps > 0 && settings.value.fps <= 60);
const frames = computed(() => Math.ceil(props.duration * settings.value.fps));
const slow = computed(() => settings.value.width * settings.value.height > 2073600 ||
  settings.value.profile === "cinema" && settings.value.engine === "cycles");
const sizes = computed(() => {
  const { width, height } = settings.value;
  const ratio = width >= 64 && height >= 64 ? width / height : 16 / 9;
  const rows = [{ label: "720P", edge: 1280 }, { label: "1080P", edge: 1920 }, { label: "2K", edge: 2560 }, { label: "4K", edge: 3840 }];
  return rows.filter(item => item.edge <= limit.value).map(({label, edge}) => {
    const w = Math.min(edge, edge * ratio, Math.sqrt(edge * edge * (9/16) * ratio));
    const even = (v: number) => Math.max(64, 2 * Math.floor(v / 2 + 1e-6));
    return {label, width: even(w), height: even(w / ratio)};
  });
});
function selectProfile(value: StageOutput["profile"]) {
  settings.value.profile = value;
  if (value === "basic" && !valid.value) {
    const size = sizes.value[1]!;
    settings.value.width = size.width;
    settings.value.height = size.height;
  }
}
function swap() {
  const { width, height } = settings.value;
  settings.value.width = height;
  settings.value.height = width;
}
</script>

<style scoped lang="scss">
.stageQuality {
  margin: 4px 0 10px; padding: 0; min-width: 0; border: 0; display: grid; gap: 9px;
  legend { padding: 0 0 7px; font-weight: 600; }
  .modes, .sizes, .dimensions { display: flex; gap: 4px; align-items: center; }
  .modes button, .sizes button { flex: 1; min-width: 0; font-size: 12px; padding: 6px 2px; }
  button[aria-pressed=true] { color: #e5fbcd; border-color: #b6e376; background: #b6e37624; }
  label { display: flex; gap: 6px; align-items: center; min-width: 0; margin: 0; font-size: 12px; }
  input, select { flex: 1; width: 0; min-width: 0; }
  input[type=range] { accent-color: #b6e376; }
  p { font-size: 12px; line-height: 1.55; margin: 0; opacity: .8; }
  [role=alert] { color: #ffac92; }
}
</style>
