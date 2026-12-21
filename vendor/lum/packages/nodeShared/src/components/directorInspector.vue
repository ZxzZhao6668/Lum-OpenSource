<template>
  <aside class="directorInspector">
    <nav aria-label="调度参数">
      <button v-for="item in tabs" :key="item" type="button" :disabled="disabled" :aria-pressed="item === tab" @click="emit('tab', item)">{{ item }}</button>
    </nav>
    <div class="scroll">
      <fieldset :disabled="disabled" @focusin="emit('pause')">
        <template v-if="tab === '角色' || tab === '表演'">
          <details v-if="canInherit" class="inherit">
            <summary>继承上一镜尾帧</summary>
            <p>用上一镜结束时的角色和姿态替换本镜角色轨道，本镜机位保留。</p>
            <button type="button" @click="emit('inherit')">确认继承</button>
          </details>
          <section v-if="actor && pose" class="cast">
            <div class="row">
              <select aria-label="当前角色" :value="actor.id" @change="emit('select', valueOf($event))">
                <option v-for="(item, i) in plan.actors" :key="item.id" :value="item.id">{{ i + 1 }} · {{ item.name }}</option>
              </select>
              <button type="button" title="移除角色轨道" aria-label="移除角色轨道" @click="emit('remove')"><icon-trash :size="15" /></button>
            </div>
            <div class="frameInfo">
              <span>{{ time.toFixed(2) }} 秒 · {{ actor.keys.some(k => k.time === time) ? '关键帧' : '修改自动加帧' }}</span>
              <label><input type="checkbox" :checked="!pose.hidden" @change="emit('edit', { hidden: !pose.hidden })" />入画</label>
            </div>
          </section>
          <template v-if="actor && pose && tab === '角色'">
            <section class="fields">
              <label>角色名称<input :value="actor.name" maxlength="60" @change="rename" /></label>
              <label>骨架类型
                <select :value="actor.form" title="切换类型会重置该角色各关键帧骨架" @change="selectForm">
                  <option value="human">人形</option><option value="nonhuman">非人形</option>
                </select>
              </label>
              <label v-if="assets.length || bound" class="binding">绑定素材
                <select :value="binding" @change="selectAsset">
                  <option v-if="binding === -2" :value="-2" disabled>{{ actor.name }}（已绑定）</option>
                  <option :value="-1">{{ bound ? '解除绑定' : '未绑定' }}</option>
                  <option v-for="(asset, index) in assets" :key="asset.image?.path ?? asset.id" :value="index">{{ asset.name }}</option>
                </select>
              </label>
              <label v-for="axis in axes" :key="axis">脚底 {{ axis.toUpperCase() }} %
                <input type="number" min="0" max="100" step="0.1" :value="rounded(pose[axis])" @change="editNumber($event, axis)" />
              </label>
            </section>
            <section class="sliders">
              <label v-for="field in sliders" :key="field.id">
                {{ field.name }}
                <input type="range" :min="field.min" :max="field.max" :value="rounded(pose[field.id])" step="0.1" @pointerdown="emit('begin')" @keydown="emit('begin')"
                  @input="editNumber($event, field.id, true)" />
                <input type="number" :aria-label="field.name" :min="field.min" :max="field.max" :value="rounded(pose[field.id])" step="0.1" @change="editNumber($event, field.id)" />
              </label>
              <p>深度 0 最近，100 最远。朝向从正右起顺时针计。</p>
            </section>
            <section>
              <div class="row">
                <select aria-label="姿态预设" :value="pose.pose" @change="preset(valueOf($event))">
                  <option v-if="!presets.includes(pose.pose)" :value="pose.pose">{{ pose.pose }}</option>
                  <option v-for="name in presets" :key="name" :value="name">{{ name }}</option>
                </select>
                <button type="button" :aria-pressed="tool === 'pose'" @click="emit('tool', tool === 'pose' ? 'move' : 'pose')"><icon-bone :size="15" />调整关节</button>
              </div>
              <svg v-if="tool === 'pose'" class="posePad" viewBox="-10 -10 120 120" aria-label="拖动关节精调姿态">
                <path d="M 50 0 V 100 M 0 100 H 100" stroke="#a8b0c36b" stroke-dasharray="2 2" stroke-width=".5" />
                <directorRig :form="actor.form" :pose="pose" color="#9ce6ce" :editable="!disabled" @begin="emit('begin')" @move="emit('edit', $event, true)" />
              </svg>
            </section>
            <section class="targets">
              <div v-for="item in targets" :key="item.id" class="row">
                <button type="button" :aria-pressed="tool === item.id" @click="emit('tool', tool === item.id ? 'move' : item.id)">{{ item.name }}</button>
                <span v-if="pose[item.id]">{{ xy(pose[item.id]!) }}</span><span v-else>在画面上指定</span>
                <button type="button" :disabled="!pose[item.id]" @click="emit('edit', { [item.id]: undefined })">清除</button>
              </div>
            </section>
          </template>
          <section v-else-if="actor && pose" class="performance">
            <label v-for="item in performanceFields" :key="item.id">{{ item.name }}
              <textarea :rows="item.rows" :value="pose[item.id]" :maxlength="item.max" @change="emit('edit', { [item.id]: valueOf($event) })"></textarea>
            </label>
          </section>
          <p v-else>从素材栏拖入角色，或点击“添加角色”设置站位。</p>
        </template>
        <template v-else-if="tab === '镜头'">
          <section>
            <h3>取景中心 · {{ time.toFixed(2) }} 秒</h3>
            <div class="fields">
              <label v-for="axis in axes" :key="axis">{{ axis.toUpperCase() }} %
                <input type="number" min="0" max="100" step="0.1" :value="rounded(camera[axis])" @change="editNumber($event, axis)" />
              </label>
            </div>
          </section>
          <section>
            <label>机位运动<textarea :value="plan.motion" rows="4" maxlength="1200" @change="emit('description', { motion: valueOf($event) })"></textarea></label>
            <label>画面与调度要求<textarea :value="plan.note" rows="5" maxlength="1200" @change="emit('description', { note: valueOf($event) })"></textarea></label>
          </section>
        </template>
        <section v-else class="prompt">
          <div class="row">
            <button type="button" :aria-pressed="!still" @click="still = false">视频</button>
            <button type="button" :aria-pressed="still" @click="still = true">当前帧</button>
            <button type="button" :disabled="!prompt" @click="copy"><icon-copy :size="15" />复制</button>
          </div>
          <textarea ref="text" rows="13" readonly aria-label="调度提示词预览" :value="prompt"></textarea>
        </section>
      </fieldset>
      <section v-if="canAnalyze" class="analysis">
        <label>AI 分析要求<textarea v-model="request" :disabled="disabled" rows="3" maxlength="1200" @focus="emit('pause')"></textarea></label>
        <button v-if="analyzing" type="button" @click="emit('cancel')">取消分析</button>
        <button v-else type="button" :disabled="disabled" @click="emit('analyze', request)"><icon-sparkles :size="16" />AI 分析调度</button>
        <p v-if="analysisError" class="error" role="alert">{{ analysisError }}</p>
      </section>
    </div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { ElMessage } from "element-plus";
import { IconBone, IconCopy, IconSparkles, IconTrash } from "@tabler/icons-vue";
import { cameraAt, directionPrompt, poseJoints, poseNames, type DirectorActor, type DirectorAsset, type DirectorKey, type DirectorPoint, type SceneDirecting } from "../sceneDirector";
import directorRig from "./directorRig.vue";

const tabs = ["角色", "表演", "镜头", "提示词"] as const;
const sliders = [
  { id: "scale", name: "占画高 %", min: 3, max: 100 },
  { id: "depth", name: "深度", min: 0, max: 100 },
  { id: "facing", name: "朝向 °", min: 0, max: 360 },
] as const;
const axes = ["x", "y"] as const;
const targets = [{ id: "gaze", name: "视线" }, { id: "attack", name: "攻击" }] as const;
const performanceFields = [
  { id: "action", name: "身体动作", max: 400, rows: 3 },
  { id: "leftHand", name: "左手 / 左侧肢体", max: 200, rows: 2 },
  { id: "rightHand", name: "右手 / 右侧肢体", max: 200, rows: 2 },
  { id: "expression", name: "表情", max: 200, rows: 2 },
  { id: "interaction", name: "互动与接触", max: 400, rows: 3 },
] as const;

type Tool = "move" | "route" | "pose" | "gaze" | "attack";
type Tab = typeof tabs[number];
const props = defineProps<{
  plan: SceneDirecting; actor?: DirectorActor; assets: DirectorAsset[]; pose?: DirectorKey; tab: Tab; time: number; tool: Tool;
  disabled: boolean; canAnalyze: boolean; analyzing: boolean; analysisError: string; canInherit: boolean;
}>();
const emit = defineEmits<{
  tab: [tab: Tab]; tool: [value: Tool]; select: [id: string]; begin: []; pause: []; edit: [patch: Partial<DirectorKey>, dragging?: boolean];
  actor: [patch: Partial<Pick<DirectorActor, "form" | "name">>]; bind: [asset?: DirectorAsset]; remove: []; camera: [point: DirectorPoint];
  description: [patch: Partial<Pick<SceneDirecting, "motion" | "note">>]; inherit: []; analyze: [request: string]; cancel: [];
}>();
const camera = computed(() => cameraAt(props.plan, props.time));
const bound = computed(() => !!(props.actor?.assetId || props.actor?.image));
const binding = computed(() => {
  const actor = props.actor;
  if (!actor || !bound.value) return -1;
  const index = props.assets.findIndex(a => actor.image ? a.image?.path === actor.image.path : a.id === actor.assetId);
  return index < 0 ? -2 : index;
});
function selectAsset(event: Event) {
  const select = event.target as HTMLSelectElement;
  const index = Number(select.value);
  select.value = String(binding.value);
  emit("bind", props.assets[index]);
}
function selectForm(event: Event) {
  const select = event.target as HTMLSelectElement;
  const form = select.value === "human" ? "human" : "nonhuman";
  select.value = props.actor!.form;
  emit("actor", { form });
}
const presets = computed(() => props.actor ? poseNames(props.actor.form) : []);
const still = ref(false);
const text = ref<HTMLTextAreaElement>();
const request = ref("");
const prompt = computed(() => directionPrompt(props.plan, still.value ? props.time : undefined));
const rounded = (n: number) => Math.round(n * 100) / 100;
const xy = (p: DirectorPoint) => `${rounded(p.x)}%, ${rounded(p.y)}%`;
const valueOf = (event: Event) => (event.target as HTMLInputElement).value;
function rename(event: Event) {
  const input = event.target as HTMLInputElement;
  input.value = input.value.trim() || props.actor!.name;
  if (input.value !== props.actor!.name) emit("actor", { name: input.value });
}
function preset(name: string) {
  if (props.actor) emit("edit", { pose: name, joints: poseJoints(props.actor.form, name) });
}
function editNumber(event: Event, field: "x" | "y" | "depth" | "scale" | "facing", dragging = false) {
  const input = event.target as HTMLInputElement;
  const value = rounded(Math.min(+input.max, Math.max(+input.min, input.valueAsNumber)));
  if (!Number.isFinite(value)) {
    input.value = String(rounded(props.tab === "镜头" && (field === "x" || field === "y") ? camera.value[field] : props.pose![field]));
    return;
  }
  input.value = String(value);
  if (props.tab === "镜头") emit("camera", { ...camera.value, [field]: value });
  else emit("edit", { [field]: value }, dragging);
}
async function copy() {
  try {
    await navigator.clipboard.writeText(prompt.value);
    ElMessage.success("已复制调度提示词");
  } catch {
    text.value?.select();
    ElMessage.warning("无法访问剪贴板，已选中文本，请手动复制");
  }
}
</script>

<style lang="scss" scoped>
.directorInspector {
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid var(--stageLine);
  background: #d7edff04;
  nav {
    display: flex;
    flex: none;
    padding: 0 10px;
    border-bottom: 1px solid var(--stageLine);
    button {
      flex: 1;
      min-height: 52px;
      color: var(--stageMuted);
      background: transparent;
      border: 0;
      border-bottom: 2px solid transparent;
      border-radius: 0;
      &:enabled:hover { color: var(--stageText); }
      &[aria-pressed=true] { color: var(--stageAccent); background: transparent; border-bottom-color: var(--stageAccent); }
    }
  }
  .scroll {
    flex: 1;
    overflow: auto;
    padding: 0 15px 18px;
    fieldset { min-width: 0; margin: 0; border: 0; padding: 0; }
    fieldset > p { margin-top: 14px; }
    section, .inherit {
      padding: 13px 0;
      display: grid;
      gap: 10px;
      border-bottom: 1px solid var(--stageLine);
    }
    p, label, .frameInfo, .targets { font-size: 12px; color: var(--stageMuted); }
    p { line-height: 1.6; overflow-wrap: anywhere; }
    input, select, textarea { width: 100%; font-size: 13px; }
    input { margin: 0; }
    label { display: grid; gap: 5px; }
    .row {
      display: flex;
      gap: 7px;
      align-items: center;
      > button:last-child { margin-left: auto; }
    }
    .inherit {
      summary { cursor: pointer; color: var(--stageAccent); }
      p { margin: 6px 0; }
    }
    .frameInfo {
      display: flex;
      align-items: center;
      justify-content: space-between;
      label { display: inline-flex; align-items: center; white-space: nowrap; cursor: pointer; }
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(2, minmax(0,1fr));
      gap: 10px;
      .binding { grid-column: 1 / -1; }
    }
    .sliders {
      label { grid-template-columns: 54px minmax(0,1fr) 66px; gap: 9px; align-items: center; }
      input[type="number"] { padding: 4px 5px; }
    }
    .posePad {
      justify-self: center;
      width: min(100%, 275px);
      background: #04081170;
      border-radius: 8px;
      touch-action: none;
    }
    .prompt textarea { line-height: 1.7; }
    .analysis { border: 0; button { color: var(--stageAccent); } .error { color: #ffa897; } }
  }
  @media (max-width: 830px) {
    border-left: 0;
    min-height: 315px;
    flex: 1 0 auto;
    nav { position: sticky; top: 0; background: #18202c; z-index: 1; button { min-height: 42px; } }
    .scroll { overflow: visible; }
  }
}
</style>
