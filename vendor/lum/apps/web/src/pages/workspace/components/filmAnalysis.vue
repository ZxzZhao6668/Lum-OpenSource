<template>
  <el-dialog v-model="visible" :title="review ? '核对导演手册' : 'AI 分析填写'" class="directorDialog analysisDialog" width="min(860px, 95vw)" alignCenter
    appendToBody destroyOnClose :closeOnClickModal="false" @close="stopAll" @closed="emit('close')">
    <template #header="{ titleId }">
      <div class="directorHeading">
        <icon-sparkles :size="20" aria-hidden="true" />
        <h2 :id="titleId">{{ review ? '核对导演手册' : 'AI 分析填写' }}</h2>
        <span>{{ review ? '第 2 步 · 选择要填入的设定' : '第 1 步 · 准备原稿' }}</span>
      </div>
    </template>
    <div class="analysisBody">
      <template v-if="!review">
        <div class="choices">
          <label>分析来源
            <select :value="sourceId" :disabled="busy || listing" @change="pick(($event.target as HTMLSelectElement).value)">
              <option value="">直接粘贴原稿</option>
              <optgroup v-for="group of groups" :key="group.kind" :label="group.kind">
                <option v-for="item of group.items" :key="item.id" :value="item.id">{{ item.label }}</option>
              </optgroup>
            </select>
          </label>
          <label>语言模型
            <select :value="config.model || ''" :disabled="busy || loading" @change="choose(($event.target as HTMLSelectElement).value)">
              <option value="" disabled>{{ loading ? '正在读取模型…' : '请选择语言模型' }}</option>
              <option v-for="model of models" :key="modelKey(model)" :value="modelKey(model)">
                {{ model.providerLabel }} · {{ model.label }}{{ model.isDefault ? '（默认）' : '' }}
              </option>
            </select>
          </label>
        </div>
        <div class="bar">
          <span>{{ listing ? '正在查找画布和故事板…' : sources.length ? '已找到 '+sources.length+' 个来源' : '没有找到可用节点或故事板，可直接粘贴原稿' }}</span>
          <el-button text size="small" :icon="IconRefresh" :disabled="listing || reading || busy" @click="refresh">刷新来源</el-button>
        </div>
        <p v-for="warning of warnings" :key="warning" class="warning">{{ warning }}</p>
        <label class="sourceField">
          <span class="bar">待分析正文<small>编辑副本不会修改原稿</small></span>
          <textarea v-model="text" class="sourceText" :disabled="busy || reading" spellcheck="false" aria-label="待分析正文"
            @input="remember(($event.target as HTMLTextAreaElement).value)"
            :placeholder="reading ? '正在读取正文…' : '粘贴原稿，或从上方选择剧本、脚本、文本节点或故事板作品。'" />
        </label>
        <div class="bar">
          <span>{{ text.length.toLocaleString() }} 字符</span>
          <span v-if="sections.length && !busy">{{ sections.length > 1 ? '长稿将分 '+sections.length+' 段，依次发起 '+sections.length+' 次分析' : '预计 1 次分析' }}</span>
        </div>
        <div v-if="busy" class="running" role="status">
          <div class="bar"><span>正在分析第 {{ progress }} / {{ sections.length }} 段</span><span>已等待 {{ elapsed }} 秒</span></div>
          <progress :value="progress-1" :max="sections.length" aria-label="已分析段数" />
        </div>
        <p v-if="!loading && !models.length" class="warning">请先在设置里添加语言模型，或配置本机 Codex。</p>
        <p v-if="sections.length>20" class="warning">正文过长，请分次分析，每次最多 20 段。</p>
      </template>
      <template v-else>
        <div class="summary">
          <div><strong>已选 {{ chosen }} / {{ review.rows.length }} 项</strong><p>替换已有设定需单独勾选。下方建议可直接编辑。</p></div>
          <el-button size="small" :disabled="!chosen" @click="clearSelection">取消全选</el-button>
          <el-button size="small" @click="selectSafe">只选新增和补全</el-button>
        </div>
        <p v-for="warning of review.warnings" :key="warning" class="warning">{{ warning }}</p>
        <div v-if="review.rows.length" class="rows">
          <article v-for="(row,index) of review.rows" :key="index" :class="{checked:row.checked}">
            <div class="bar">
              <label class="tick"><input v-model="row.checked" type="checkbox" />{{ row.label }}</label>
              <span :class="{warning:row.status==='替换'}">{{ row.status }}</span>
            </div>
            <div v-if="row.before" class="original">原设定 · {{ row.before }}</div>
            <div v-if="row.oldKeywords && row.oldKeywords!==row.keywords" class="original">原别名 · {{ row.oldKeywords }}</div>
            <input v-if="row.entry" v-model="row.keywords" :aria-label="row.label+'的别名'" placeholder="别名或关键词，用逗号分隔" />
            <textarea v-model="row.after" :aria-label="row.label+'的建议'" rows="3" />
            <small v-if="!valid(row)" class="warning">请填写设定并控制在 1200 字内，别名和关键词合计最多 250 字。</small>
          </article>
        </div>
        <div v-else class="empty"><icon-file-text :size="34" stroke="1.5" />未提取到需要变更的设定。可返回检查原稿。</div>
      </template>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </div>
    <template #footer>
      <div class="directorFooter analysisFooter">
        <span>
          <icon-shield-lock :size="16" />
          {{ review ? '只更新手册草稿，保存后生效。原稿、参考图和应用开关保持不变。' : '仅向所选模型发送正文和提取要求，可能消耗额度。结果先供核对。' }}
        </span>
        <el-button v-if="busy" @click="cancel">停止分析</el-button>
        <template v-else>
          <el-button @click="visible=false">取消</el-button>
          <el-button v-if="review" @click="review=undefined; error=''">返回原稿</el-button>
          <el-button v-if="review" class="directorPrimary" type="primary" :disabled="!chosen" @click="apply">填入手册草稿（{{ chosen }}）</el-button>
          <el-button v-else class="directorPrimary" type="primary" :disabled="!selected || reading || listing || !sections.length || sections.length>20" @click="analyze">开始分析</el-button>
        </template>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef } from "vue";
import { IconSparkles, IconRefresh, IconShieldLock, IconFileText } from "@tabler/icons-vue";
import { useNodeAi, type NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { useTextModel } from "@lum/node-shared/useTextModel";
import type { FilmMemory } from "@lum/node-shared/filmMemory";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import type { BoardProject } from "../panels/storyboard/boardProject";
import { analysisInstruction, analysisSections, applyFilmChanges, filmSuggestions, readFilmAnalysis, type FilmChange } from "./filmAnalysis";
import { listFilmSources, type FilmSource } from "./filmSources";

const props = defineProps<{
  directory: string; draft: FilmMemory; readNodes: Parameters<typeof listFilmSources>[1]; currentWork?: BoardProject;
}>();
const emit = defineEmits<{ close: []; apply: [book:FilmMemory, count:number] }>();
const visible=ref(true), busy=ref(false), listing=ref(false), reading=ref(false);
const config=ref<{ model?:string; followDefaultModel?:boolean }>({});
const ai=useNodeAi("导演手册");
const film=useFilmMemory();
const { selected, models, choose, loading } = useTextModel(config,busy);
const modelKey = (model:NodeAiModel) => JSON.stringify([model.providerId,model.modelId]);
const sourceId=ref(""), sources=shallowRef<FilmSource[]>([]), text=ref(""), error=ref(""), warnings=ref<string[]>([]);
const groups=computed(()=>["剧本","脚本","文本","故事板"].map(kind=>({kind,items:sources.value.filter(row=>row.kind===kind)})).filter(group=>group.items.length));
const sections=computed(()=>analysisSections(text.value,selected.value?.contextWindow));
const progress=ref(0), elapsed=ref(0);
const review=ref<ReturnType<typeof filmSuggestions>>();
const chosen=computed(()=>review.value?.rows.filter(row=>row.checked).length ?? 0);
const lifetime=new AbortController();
let reader:AbortController|undefined, task:AbortController|undefined, timer:number|undefined;
const edits=new Map<string,string>();
function remember(value:string) {
  edits.set(sourceId.value,value);
  error.value="";
}
const problem = (cause:unknown) => cause instanceof Error ? cause.message : "暂时无法处理，请重试";

async function refresh() {
  if (listing.value || busy.value) return;
  listing.value=true;
  try {
    const result=await listFilmSources(props.directory,props.readNodes,props.currentWork,lifetime.signal,
      () => film.art("shots") ? film.visual?.("shots") : undefined);
    if (lifetime.signal.aborted) return;
    sources.value=result.sources;
    warnings.value=result.warnings;
    if (sourceId.value && !sources.value.some(item=>item.id===sourceId.value)) {
      const missing = {id:sourceId.value,kind:"文本" as const,label:"已移除的来源（原稿副本）",read:async()=>""};
      edits.set(missing.id,text.value);
      sources.value=[missing,...sources.value];
      warnings.value.push("原来源已移除或无法读取，编辑框中保留了之前的文字。");
    } else if (sourceId.value && !edits.has(sourceId.value)) await pick(sourceId.value);
  } catch (cause) { if (!lifetime.signal.aborted) warnings.value=[problem(cause)]; }
  finally { listing.value=false; }
}

async function pick(id:string) {
  if (busy.value) return;
  reader?.abort();
  sourceId.value=id;
  text.value=edits.get(id) ?? "";
  error.value="";
  reading.value=false;
  const source=sources.value.find(item=>item.id===id);
  if (!source || edits.has(id)) return;
  const current=reader=new AbortController();
  reading.value=true;
  try {
    const content=await source.read(current.signal);
    if (current.signal.aborted) return;
    text.value=content;
    if (!content.trim()) error.value="所选来源没有可分析的正文，请换一个来源或直接粘贴。";
  } catch (cause) { if (!current.signal.aborted) error.value="读取正文失败。"+problem(cause); }
  finally { if (reader===current) { reader=undefined;reading.value=false; } }
}

function cancel() {
  task?.abort();
  task=undefined;
  window.clearInterval(timer);
  busy.value=false;
  error.value="已停止，手册未改动。已经发出的请求仍可能计费。";
}
function stopAll() {
  lifetime.abort();
  reader?.abort();
  if (task) cancel();
}
onScopeDispose(stopAll);
void refresh();

async function analyze() {
  const model=selected.value, parts=sections.value;
  if (!model || busy.value || reading.value || listing.value || !parts.length || parts.length>20) return;
  const job=task=new AbortController();
  busy.value=true; error.value=""; elapsed.value=0;
  const start=Date.now();
  timer=window.setInterval(()=>{elapsed.value=Math.floor((Date.now()-start)/1000);},1000);
  try {
    const replies:ReturnType<typeof readFilmAnalysis>[]=[];
    for (const [i,part] of parts.entries()) {
      progress.value=i+1;
      const response=await ai.generate({
        providerId:model.providerId,modelId:model.modelId,directory:props.directory,signal:job.signal,
        systemPrompt:analysisInstruction,prompt:JSON.stringify({正文:part,段号:i+1,总段数:parts.length}),
        requireComplete:true,
      });
      job.signal.throwIfAborted();
      replies.push(readFilmAnalysis(response.text));
    }
    review.value=filmSuggestions(props.draft,replies);
  } catch (cause) {
    if (task===job) error.value=(parts.length>1 ? "第 "+progress.value+" 段分析失败。" : "分析失败。")+problem(cause);
  } finally {
    if (task===job) { window.clearInterval(timer); busy.value=false; task=undefined; }
  }
}
function valid(row:FilmChange) {
  return !!row.after.trim() && row.after.trim().length<=1200 && (row.keywords?.trim().length ?? 0)<=250;
}
function clearSelection() {
  for (const row of review.value?.rows ?? []) row.checked=false;
}
function selectSafe() {
  let slots=100-props.draft.entries.length;
  for (const row of review.value?.rows ?? []) {
    row.checked=row.status!=="替换" && valid(row) && (row.status!=="新增" || slots>0);
    if (row.checked && row.status==="新增") slots--;
  }
}
function apply() {
  if (!chosen.value || !review.value) return;
  try {
    const result=applyFilmChanges(props.draft,review.value.rows);
    emit("apply", result, chosen.value);
    visible.value=false;
  } catch (cause) { error.value=problem(cause); }
}
</script>

<style scoped lang="scss">
.analysisBody {
  display: flex;
  flex-direction: column;
  gap: 10px;
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 20px var(--directorGutter);
  .choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(245px,100%),1fr)); gap: 14px; }
  .bar, .summary, .tick { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
  .bar, .summary { justify-content: space-between; }
  .summary {
    > div { flex: 1; min-width: 200px; }
    strong { font-size: 15px; }
    p { margin-top: 4px; }
  }
  label:not(.tick) { display: grid; gap: 7px; min-width: 0; font-weight: 600; }
  input:not([type=checkbox]), textarea, select {
    font: inherit;
    font-weight: 400;
    width: 100%;
    min-width: 0;
    color: inherit;
    background: var(--directorFill);
    border: 1px solid var(--directorBorder);
    border-radius: 8px;
    padding: 9px 11px;
    box-sizing: border-box;
    &:disabled { opacity: .65; }
  }
  select {
    text-overflow: ellipsis;
    option, optgroup { background: var(--lum-surface); color: var(--directorText); }
  }
  textarea { resize: vertical; line-height: 1.7; }
  .sourceField {
    flex: 1;
    min-height: 188px;
    grid-template-rows: auto 1fr;
    padding-top: 8px;
    textarea { resize: none; padding: 14px; font-size: 14px; line-height: 1.85; }
  }
  p { margin: 0; }
  small, .bar > span, .original, .summary p { font-size: 12px; font-weight: 400; color: var(--directorMuted); }
  .original { white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  .warning, .bar > span.warning { color: var(--el-color-warning); }
  .error { color: var(--el-color-danger); }
  .rows {
    overflow: auto;
    scrollbar-width: thin;
    min-height: 150px;
    padding: 0 6px 0 2px;
    article {
      padding: 15px 5px;
      border-top: 1px solid var(--directorBorder);
      display: grid;
      gap: 9px;
      &.checked .tick { color: var(--directorLink); }
    }
  }
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 15px;
    flex: 1;
    color: var(--directorMuted);
  }
  .tick { font-weight: 600; cursor: pointer; overflow-wrap: anywhere; flex: 1; }
  .tick input { width: 15px; height: 15px; margin: 0; }
  progress { display: block; margin-top: 8px; width: 100%; height: 5px; accent-color: var(--directorLink); }
}
.analysisFooter > span {
  display: flex;
  align-items: center;
  margin-right: auto;
  gap: 6px;
  color: var(--directorMuted);
  font-size: 12px;
  line-height: 1.5;
  svg { flex-shrink: 0; }
}
@media (max-width: 640px) {
  .analysisBody { padding-block: 14px; }
  .analysisFooter > span { flex-basis: 100%; }
  .analysisFooter > button { padding-inline: 9px; }
}
</style>
