<template>
  <el-dialog :modelValue="true" appendToBody width="min(1000px,96vw)" top="4vh"
    :closeOnClickModal="false" :beforeClose="() => leave('close')" title="逐镜导演">
    <section class="studio">
      <header class="bar">
        <el-button size="small" :disabled="index === 0 || batch.adopting" @click="leave('prev')">上一镜</el-button>
        <b>第 {{ index + 1 }} / {{ count }} 镜 · {{ shot.duration }} 秒</b>
        <el-button size="small" :disabled="index + 1 >= count || batch.adopting" @click="leave('next')">下一镜</el-button>
        <span class="spacer" />
        <span v-if="shot.directionDraft">{{ batch.current ? '本批草稿' : '已存草稿' }}</span>
        <span v-if="shot.direction">有已采用版本</span>
        <el-button v-if="canReview" size="small" :disabled="running" @click="emit('review')">成片审片</el-button>
        <el-button size="small" :disabled="running || disabled || dirty || singleCount > 0" :title="dirty ? '请先采用，预演会读取已采用的版本' : ''" @click="emit('previs')">本镜白模预演</el-button>
      </header>
      <div class="scene">{{ shot.description || '请先填写画面描述' }}</div>
      <div class="bar">
        <el-input v-model="notes" class="request" clearable maxlength="1000" placeholder="可选要求，如先听见脚步声再回头，视线带动镜头" :disabled="running" />
        <el-button v-if="singleJob" @click="emit('stopSingle', shot.id)">停止本镜分析</el-button>
        <template v-else-if="!batch.progress">
          <el-button :disabled="disabled || !shot.description.trim() || source() !== baseline" @click="emit('design', shot, notes, draft, locks)">AI 设计本镜</el-button>
          <el-button :disabled="batchDisabled" @click="emit('batch','all',notes)">AI 分析全部（{{ count }} 镜）</el-button>
        </template>
      </div>
      <small>{{ model || '未选择语言模型' }} · 逐镜计费，保留锁定项。{{ withPictures ? '每镜最多附 3 张资产图。' : '仅发送文字。' }}{{ dirty && !singleJob ? '请先保存本镜修改，再操作整批。' : '分析结束后只保存草稿，切镜或关闭窗口不停止。' }}</small>
      <div v-if="singleCount" class="bar batchInfo" role="status">
        <b>{{ singleJob ? '本镜分析中' : '其他镜头分析中' }} · 共 {{ singleCount }} 镜</b><span class="spacer" />
        <el-button size="small" :disabled="dirty && !singleJob" @click="emit('background')">后台继续</el-button>
      </div>
      <div v-if="batch.progress || batch.ready || batch.pending || batch.stale || batch.adopting" class="bar batchInfo" role="status">
        <template v-if="batch.progress">
          <b>{{ batch.progress }}</b><span class="spacer" />
          <el-button size="small" @click="emit('stop')">停止分析</el-button>
          <el-button size="small" @click="emit('background')">后台继续</el-button>
        </template>
        <template v-else-if="batch.adopting">正在保存本批设计…</template>
        <template v-else>
          <b>本批草稿 {{ batch.ready }} 镜</b>
          <span v-if="batch.stale">{{ batch.stale }} 镜已变化或无效，已排除</span>
          <span v-else-if="batch.ready">可用上一镜、下一镜核对</span>
          <span class="spacer" />
          <el-button v-if="batch.pending" size="small" :disabled="batchDisabled" @click="emit('batch','resume',notes)">继续分析 {{ batch.pending }} 镜</el-button>
          <el-button v-if="batch.ready" size="small" :disabled="batchDisabled" @click="emit('adoptBatch')">采用本批（{{ batch.ready }} 镜）</el-button>
        </template>
      </div>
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
import { computed, ref, watch } from "vue";
import { ElButton, ElCheckbox, ElDialog, ElInput, ElMessage, ElMessageBox } from "element-plus";
import { directionError, directionFields, directionKeys, shotContent, shotStamp, startDirection, type DirectionKey, type ShotDirection } from "./shotDirection";
import type { Shot } from "./shotData";
import type { DirectionBatchMode } from "./directionBatch";

const props = defineProps<{ shot: Shot; index: number; count: number; model: string; canReview: boolean; withPictures: boolean; disabled: boolean;
  revision: number; batch: { progress: string; adopting: boolean; current: boolean; ready: number; pending: number; stale: number; notes?: string };
  singleCount: number; singleJob?: { notes: string; draft: ShotDirection; locks: DirectionKey[] } }>();
const emit = defineEmits<{ close: []; move: [offset: number]; save: [plan: ShotDirection | undefined, locks: DirectionKey[], adopt: boolean]; previs: []; review: [];
  design: [shot: Shot, notes: string, draft: ShotDirection, locks: DirectionKey[]]; stopSingle: [shotId: string]; background: [];
  batch: [mode: DirectionBatchMode, notes: string]; stop: []; adoptBatch: [] }>();
const draft = ref(props.singleJob?.draft ?? startDirection(props.shot));
const locks = ref([...(props.singleJob?.locks ?? props.shot.directionLocks ?? [])]);
const notes = ref(props.singleJob?.notes ?? (props.batch.progress ? "" : props.batch.notes ?? ""));
const running = computed(() => !!props.singleJob || !!props.batch.progress || props.batch.adopting);
const source = () => shotStamp([...shotContent(props.shot),props.shot.direction,props.shot.directionDraft,props.shot.directionLocks]);
const baseline = ref(source());
const initial = ref(shotStamp([startDirection(props.shot),props.shot.directionLocks ?? []]));
const dirty = computed(() => initial.value !== shotStamp([draft.value,locks.value]));
const batchDisabled = computed(() => props.disabled || props.singleCount > 0 || running.value || dirty.value || source() !== baseline.value);
const issue = computed(() => !running.value && source() !== baseline.value ? "本镜已修改，请关闭后重新打开" : directionError(draft.value,props.shot.duration));
watch(() => props.revision, () => {
  // 父节点只在当前镜的设计成功写入后更新版本，其他镜完成不会重置本镜编辑。
  draft.value = startDirection(props.shot);
  locks.value = [...(props.shot.directionLocks ?? [])];
  baseline.value = source();
  initial.value = shotStamp([draft.value,locks.value]);
});

async function leave(to: "prev" | "next" | "close") {
  if (props.batch.adopting) return;
  if (dirty.value && !props.singleJob && !await ElMessageBox.confirm("未保存的设计将丢失。", "离开本镜", {confirmButtonText:"放弃修改",cancelButtonText:"继续编辑"}).then(()=>true,()=>false)) return;
  if (to === "close") emit("close");
  else emit("move",to === "prev" ? -1 : 1);
}
async function reset() {
  if (source() !== baseline.value) return ElMessage.warning("本镜已修改，请重新打开");
  if (await ElMessageBox.confirm("移除本镜设计与草稿，保留原剧本和已有提示词。","清除设计").then(()=>true,()=>false) && source() === baseline.value) emit("save",undefined,[],true);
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
</script>
<style scoped>
.studio{max-height:68vh;overflow:auto;display:grid;gap:10px;padding:0 10px 6px 1px;line-height:1.55}
.bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.bar :deep(.el-button){margin:0}
.spacer{flex:1}
.scene{white-space:pre-wrap;overflow-wrap:anywhere;max-height:92px;overflow:auto;padding:10px 12px;border-radius:7px;background:var(--el-fill-color-light)}
.request{min-width:160px;flex:1}
.batchInfo{padding:8px 12px;border:1px solid var(--el-border-color-lighter);background:var(--el-fill-color-light);border-radius:8px}
.batchInfo span{font-size:12px}
small,.bar span{color:var(--el-text-color-secondary)}
.columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 15px}
.columns label{min-width:0}
.beatRow{display:grid;grid-template-columns:auto 70px repeat(3,minmax(90px,1fr)) auto;align-items:center;gap:6px}
.seconds{background:var(--el-input-bg-color,var(--el-fill-color-blank));border:1px solid var(--el-border-color);border-radius:5px;min-width:0;color:inherit;padding:6px}
.error{color:var(--el-color-danger)}
@media(max-width:680px){.columns{grid-template-columns:1fr}.beatRow{grid-template-columns:auto 70px 1fr}}
</style>
