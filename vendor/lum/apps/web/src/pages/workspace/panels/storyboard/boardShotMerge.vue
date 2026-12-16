<template>
  <el-dialog :modelValue="true" title="合并分镜" width="min(560px, 94vw)" appendToBody :closeOnClickModal="false" @close="emit('close')">
    <form class="shotMerge" @submit.prevent="merge">
      <div class="range">
        <label>从<select v-model.number="start" :disabled="busy"><option v-for="(shot, i) in scene.shots" :key="shot.id" :value="i" :disabled="i>=end">{{ i+1 }}镜 · {{ shot.name }}</option></select></label>
        <label>到<select v-model.number="end" :disabled="busy"><option v-for="(shot, i) in scene.shots" :key="shot.id" :value="i" :disabled="i<=start">{{ i+1 }}镜 · {{ shot.name }}</option></select></label>
      </div>
      <ol aria-label="合并顺序">
        <li v-for="shot in selected" :key="shot.id"><span>{{ shot.name }}</span><span>{{ shot.duration }} 秒</span></li>
      </ol>
      <p>{{ selected.length }} 镜合并为 1 镜 · {{ duration }} 秒</p>
      <p v-if="hasDesigns">合并会保留导演草稿。优化提示词只使用已采用的设计，时长变化的格子会退回草稿。</p>
      <p v-if="boardMergeStories(selected).limited" role="status">部分剧情构思合计超过 500 字。这些栏位只带入第一段，拆回时可查看各镜完整构思。</p>
      <label>补充要求<textarea v-model="guidance" :disabled="busy" rows="2" maxlength="3000" placeholder="例如：保留原对白，让前后动作接得更顺" /></label>
      <p v-if="error" role="alert">{{ error }}</p>
      <button type="submit" :disabled="busy || selected.length<2 || selected.length>24 || duration>120">
        {{ busy ? '正在优化视频提示词…' : '合并并优化提示词' }}
      </button>
    </form>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref } from "vue";
import { ElDialog } from "element-plus";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { defaultTextModel } from "@lum/node-shared/groupNodeModels";
import { modelKey } from "@lum/node-shared/useMediaModels";
import type { BoardScene, BoardShot } from "./boardProject";
import { boardMergeDuration, boardMergeSources, boardMergeStories, createMergedBoardShot, hasPendingShotMedia } from "./boardShotMerge";

const props = defineProps<{ scene: BoardScene; shotId: string; directory: string; style: string; getTextModel?: () => string | undefined }>();
const emit = defineEmits<{ close: []; merge: [sceneId: string, ids: string[], shot: BoardShot] }>();
const ai = useNodeAi("合并分镜");
const start = ref(Math.max(0, Math.min(props.scene.shots.findIndex(shot => shot.id === props.shotId), props.scene.shots.length - 2)));
const end = ref(start.value + 1);
const selected = computed(() => props.scene.shots.slice(start.value, end.value + 1));
const duration = computed(() => boardMergeDuration(selected.value));
const hasDesigns = computed(() => selected.value.some(shot => shot.segments.some(frame => frame.directing || frame.directingDrafts || frame.directingPrevious)));
const guidance = ref(""), error = ref(""), busy = ref(false);
let pending: AbortController | undefined;
onScopeDispose(() => pending?.abort());

async function merge() {
  if (busy.value) return;
  error.value = "";
  const shots = selected.value;
  if (shots.some(hasPendingShotMedia)) {
    error.value = "所选镜头有生成任务正在运行，请等任务结束再合并。";
    return;
  }
  const origin = props.scene;
  const baseline = JSON.stringify(shots);
  const controller = pending = new AbortController();
  busy.value = true;
  try {
    const models = await ai.getModels(controller.signal);
    controller.signal.throwIfAborted();
    if (origin !== props.scene || JSON.stringify(selected.value) !== baseline) throw new Error("所选镜头已有改动，请按最新版本重新合并");
    const model = models.find(item => modelKey(item) === props.getTextModel?.()) ?? defaultTextModel(models);
    if (!model) throw new Error("请先在设置中配置用于优化提示词的文本模型");
    const { text } = await ai.generate({
      directory: props.directory, providerId: model.providerId, modelId: model.modelId,
      signal: controller.signal, requireComplete: true,
      systemPrompt: "把输入中依次排列的短镜整理成一段可直接用于视频生成的中文长分镜提示词。from、to 已是合并后的秒数。按原顺序写每段时间、景别、运镜、动作、台词和衔接，台词保持原字句，保留人物、地点、道具和已有的 @资产引用。有 directing 的格子按已采用的导演设计写表演、环境、声音和接戏，声音入点相对本格起点，手动机位优先。保持总时长与输入一致，每个输入镜头与其时段必须有对应内容。允许完善动作连续性和景别衔接，禁止新增情节。只输出提示词正文。",
      prompt: JSON.stringify({ totalSeconds: duration.value, style: props.style, instruction: guidance.value.trim(), shots: boardMergeSources(shots) }),
    });
    controller.signal.throwIfAborted();
    if (origin !== props.scene || JSON.stringify(selected.value) !== baseline) throw new Error("所选镜头已有改动，请按最新版本重新合并");
    const optimized = createMergedBoardShot(shots, text);
    emit("merge", origin.id, shots.map(shot => shot.id), optimized);
  } catch (cause) {
    if (!controller.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    pending = undefined;
    busy.value = false;
  }
}
</script>

<style scoped lang="scss">
.shotMerge { display:grid; gap:12px; }
.range { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
label { display:grid; gap:5px; }
select,textarea,button { min-width:0; padding:7px 9px; font:inherit; color:var(--lum-text); background:var(--lum-glass-input); border:1px solid var(--lum-glass-line); border-radius:7px; }
textarea { resize:vertical; }
ol { display:grid; gap:6px; margin:0; max-height:28vh; overflow:auto; padding:8px 12px 8px 32px; background:var(--lum-glass-input); border-radius:7px; }
li span:last-child { float:right; margin-left:8px; color:var(--lum-muted); }
p { margin:0; }
p[role="alert"] { color:var(--el-color-danger); }
button { justify-self:end; cursor:pointer; color:#19200e; background:#b7ef69; }
button:disabled { opacity:.55; cursor:default; }
</style>
