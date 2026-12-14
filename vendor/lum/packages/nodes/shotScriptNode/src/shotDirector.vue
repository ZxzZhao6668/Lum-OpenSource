<template>
  <el-dialog :modelValue="true" appendToBody width="min(1000px,96vw)" top="4vh"
    :closeOnClickModal="false" :beforeClose="() => leave('close')" title="逐镜导演">
    <section class="studio">
      <header class="bar">
        <el-button size="small" :disabled="index === 0 || running" @click="leave('prev')">上一镜</el-button>
        <b>第 {{ index + 1 }} / {{ count }} 镜 · {{ shot.duration }} 秒</b>
        <el-button size="small" :disabled="index + 1 >= count || running" @click="leave('next')">下一镜</el-button>
        <span class="spacer" />
        <span v-if="shot.directionDraft">已存草稿</span>
        <span v-if="shot.direction">有已采用版本</span>
        <el-button v-if="canReview" size="small" :disabled="running" @click="emit('review')">成片审片</el-button>
        <el-button size="small" :disabled="running || disabled || dirty" :title="dirty ? '请先采用，预演会读取已采用的版本' : ''" @click="emit('previs')">本镜白模预演</el-button>
      </header>
      <div class="scene">{{ shot.description || '请先填写画面描述' }}</div>
      <div class="bar">
        <el-input v-model="notes" class="request" clearable maxlength="1000" placeholder="可选要求，如先听见脚步声再回头，视线带动镜头" :disabled="running" />
        <el-button v-if="running" @click="controller?.abort()">停止分析</el-button>
        <el-button v-else :disabled="disabled || !shot.description.trim()" @click="design">AI 设计本镜</el-button>
      </div>
      <small>{{ model || '未选择语言模型' }} · AI 会按模型计费，锁定项保留手写内容。{{ withPictures ? '将附上本镜最多 3 张资产图。' : '仅发送文字。' }}</small>
      <div class="columns">
        <label v-for="key in directionKeys" :key="key">
          <span class="bar"><b>{{ directionFields[key][0] }}</b><span class="spacer" />
            <el-checkbox size="small" :modelValue="locks.includes(key)" :disabled="running" @change="toggle(key)">锁定</el-checkbox>
          </span>
          <el-input v-model="draft[key]" type="textarea" :rows="2" :disabled="running" maxlength="1600" :placeholder="directionFields[key][1]" />
        </label>
      </div>
      <header class="bar">
        <b>声画时间轴</b><span>单位为秒，首尾相接</span><span class="spacer" />
        <el-button size="small" :disabled="running || draft.beats.length >= 120" @click="split">拆分最长段</el-button>
      </header>
      <div v-for="(beat,i) in draft.beats" :key="i" class="beatRow">
        <span>{{ beat.from }} –</span>
        <input :value="beat.to" class="seconds" type="number" min="0" :max="shot.duration" step="0.1" :aria-label="'第'+(i+1)+'段结束秒数'" :disabled="running" @change="end(i, ($event.target as HTMLInputElement).valueAsNumber)" />
        <el-input v-model="beat.acting" maxlength="1600" :disabled="running" placeholder="动作 / 表演" />
        <el-input v-model="beat.camera" maxlength="1600" :disabled="running" placeholder="运镜 / 焦点" />
        <el-input v-model="beat.sound" maxlength="1600" :disabled="running" placeholder="拟音 / 配乐" />
        <el-button size="small" text :disabled="running || draft.beats.length < 2" @click="remove(i)">移除</el-button>
      </div>
    </section>
    <template #footer>
      <div class="bar">
        <el-button v-if="shot.direction || shot.directionDraft" text :disabled="running || disabled" @click="reset">清除设计</el-button>
        <span class="spacer" />
        <small v-if="issue" class="error">{{ issue }}</small><small v-else>采用后，重新合成提示词即可使用</small>
        <el-button :disabled="running || disabled || !!issue" @click="save(false)">存为草稿</el-button>
        <el-button type="primary" :disabled="running || disabled || !!issue" @click="save(true)">采用到本镜</el-button>
      </div>
    </template>
  </el-dialog>
</template>
<script setup lang="ts">
import { computed, onScopeDispose, ref } from "vue";
import { ElButton, ElCheckbox, ElDialog, ElInput, ElMessage, ElMessageBox } from "element-plus";
import { directionError, directionFields, directionKeys, shotContent, shotStamp, startDirection, type DirectionKey, type ShotDirection } from "./shotDirection";
import type { Shot } from "./shotData";

const props = defineProps<{ shot: Shot; index: number; count: number; model: string; canReview: boolean; withPictures: boolean; disabled: boolean;
  generate: (shot: Shot, notes: string, draft: ShotDirection, locks: DirectionKey[], signal: AbortSignal) => Promise<ShotDirection> }>();
const emit = defineEmits<{ close: []; move: [offset: number]; save: [plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean]; previs: []; review: [] }>();
const draft = ref(startDirection(props.shot));
const locks = ref([...(props.shot.directionLocks ?? [])]);
const notes = ref("");
const running = ref(false);
const source = () => shotStamp([...shotContent(props.shot),props.shot.direction,props.shot.directionDraft,props.shot.directionLocks]);
const baseline = source();
const initial = shotStamp([draft.value,locks.value]);
const dirty = computed(() => initial !== shotStamp([draft.value,locks.value]));
const issue = computed(() => source() !== baseline ? "本镜已修改，请关闭后重新打开" : directionError(draft.value,props.shot.duration));
let controller: AbortController | undefined;
onScopeDispose(() => controller?.abort());

async function leave(to: "prev" | "next" | "close") {
  if ((dirty.value || running.value) && !await ElMessageBox.confirm("未保存的设计将丢失，分析也会停止。", "离开本镜", {confirmButtonText:"放弃修改",cancelButtonText:"继续编辑"}).then(()=>true,()=>false)) return;
  controller?.abort();
  if (to === "close") emit("close");
  else emit("move",to === "prev" ? -1 : 1);
}
async function reset() {
  if (source() !== baseline) return ElMessage.warning("本镜已修改，请重新打开");
  if (await ElMessageBox.confirm("移除本镜设计与草稿，保留原剧本和已有提示词。","清除设计").then(()=>true,()=>false) && source() === baseline) emit("save",undefined,[],true);
}
function save(adopt: boolean) { if (!issue.value) emit("save",draft.value,locks.value,adopt); }
function toggle(key:DirectionKey) { locks.value = locks.value.includes(key) ? locks.value.filter(k=>k!==key) : [...locks.value,key]; }
function end(i:number,value:number) {
  const beats = draft.value.beats;
  if (Number.isFinite(value)) {
    beats[i]!.to=value;
    if (beats[i+1]) beats[i+1]!.from=value;
  }
}
function split() {
  const beats = draft.value.beats;
  const pick = beats.reduce((a,b)=>a.to-a.from >= b.to-b.from ? a : b);
  const mid = Math.round((pick.from+pick.to)*50)/100;
  if (mid<=pick.from || mid>=pick.to) return ElMessage.warning("当前时段太短，无法再拆分");
  beats.splice(beats.indexOf(pick)+1,0,{from:mid,to:pick.to,acting:"",camera:"",sound:""});
  pick.to = mid;
}
function remove(i:number) {
  const beats=draft.value.beats;
  const [part]=beats.splice(i,1);
  if (i===0) beats[0]!.from=0;
  else beats[i-1]!.to=part!.to;
}
async function design() {
  if (running.value || props.disabled) return;
  controller = new AbortController();
  running.value=true;
  try {
    const result=await props.generate(props.shot,notes.value,draft.value,locks.value,controller.signal);
    controller.signal.throwIfAborted();
    draft.value=result;
    ElMessage.success("设计已填入，请核对后采用");
  } catch(error) {
    if (!controller.signal.aborted) ElMessage.error(error instanceof Error ? error.message : String(error));
  } finally { running.value=false; }
}
</script>
<style scoped>
.studio{max-height:68vh;overflow:auto;display:grid;gap:10px;padding:0 10px 6px 1px;line-height:1.55}
.bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bar :deep(.el-button){margin:0}
.spacer{flex:1}
.scene{white-space:pre-wrap;overflow-wrap:anywhere;max-height:92px;overflow:auto;padding:10px 12px;border-radius:7px;background:var(--el-fill-color-light)}
.request{min-width:160px;flex:1}
small,.bar span{color:var(--el-text-color-secondary)}
.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 15px}
.columns label{min-width:0}
.beatRow{display:grid;grid-template-columns:auto 70px repeat(3,minmax(90px,1fr)) auto;align-items:center;gap:6px}
.seconds{background:var(--el-input-bg-color,var(--el-fill-color-blank));border:1px solid var(--el-border-color);border-radius:5px;min-width:0;color:inherit;padding:6px}
.error{color:var(--el-color-danger)}
@media(max-width:680px){.columns{grid-template-columns:1fr}.beatRow{grid-template-columns:auto 70px 1fr}}
</style>
