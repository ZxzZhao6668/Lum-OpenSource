<template>
  <section class="videoReview" aria-label="AI 成片审片" :data-expanded="opened">
    <div class="reviewLine">
      <el-button :aria-expanded="opened" @click="toggleReview">{{ opened ? '收起审片' : 'AI 成片审片' }}</el-button>
      <span v-if="busy" role="status">{{ busy }}</span>
      <span v-else-if="report">{{ report.samples.length }} 帧 · {{ report.findings.length }} 条建议</span>
      <span v-else-if="expired" role="status">转写已修改，原报告已过期。请重新审片后再局部重拍。</span>
      <span v-else>{{ selectedRows.length ? '按导演要求逐格核对，点击时间码回看原片' : '对照分镜、角色和上一镜，按时间码查看问题' }}</span>
      <el-button v-if="job" :disabled="job.signal.aborted" @click="cancel">停止</el-button>
    </div>
    <div v-show="opened" class="reviewBody">
      <div v-if="designs.length" class="reviewLine">
        <label for="reviewScope">审片范围</label>
        <el-select id="reviewScope" v-model="scope" class="modelPicker" :disabled="!!busy">
          <el-option label="常规审片 · 整镜" value="basic" />
          <el-option :label="'全部导演设计 · ' + designs.length + ' 格'" value="all" />
          <el-option v-for="row in designs" :key="row.code" :value="row.code" :label="row.code + ' · ' + row.from + '–' + row.to + ' 秒'" />
        </el-select>
      </div>
      <details v-if="opened && selectedRows.length">
        <summary>查看当前导演要求 · {{ selectedRows.length }} 格</summary>
        <div v-for="row in selectedRows" :key="row.code">
          <strong>{{ row.code }} · {{ row.from }}–{{ row.to }} 秒</strong>
          <p v-for="(text, label) in row.directing" :key="label">{{ label }} · {{ text }}</p>
        </div>
      </details>
      <div class="reviewLine">
        <label for="reviewModel">视觉模型</label>
        <el-select id="reviewModel" v-model="modelKey" class="modelPicker" :disabled="!!busy" :loading="loading" placeholder="选择支持图片的语言模型">
          <el-option v-for="item in models" :key="keyOf(item)" :value="keyOf(item)" :label="item.providerLabel + ' · ' + item.label" />
        </el-select>
        <el-button :disabled="!!busy || loading" @click="loadModels">刷新模型</el-button>
        <el-button type="primary" :disabled="!!busy || !model || loading" @click="review">{{ report || expired ? "重新审片" : "开始审片" }}</el-button>
      </div>
      <div v-if="castEntries.length" class="reviewLine">
        <label><input type="checkbox" v-model="includeCast" :disabled="!!busy" /> 对照手册造型和定妆图</label>
        <span>{{ castEntries.map(role=>role.name+(role.activeStage ? ' · '+role.stages?.find(s=>s.id===role.activeStage)?.name : ' · 基础')).join('、') }} · 角色图合计最多 3 张</span>
      </div>
      <p v-if="staleCast">本镜锁定的角色或造型已更换，本次跳过手册对照。</p>
      <p>将提交本镜关键帧、分镜文本{{ selectedRows.length ? '、所选导演要求' : '' }}{{ previousPath ? '、上一镜尾帧' : '' }}{{ characters.length ? '和角色图（' + characters.map(item => item.name).join('、') + '）' : '' }}。抽帧无法覆盖每一瞬间，请结合原片核实。</p>
      <p v-if="selectedRows.length">本镜最多抽 {{ reviewSampleLimit }} 帧{{ selectedRows.length > reviewSampleLimit ? '，本次只能覆盖部分分镜，可选择单格审片' : '' }}。仅用转写核对台词文本，音效、配乐和声画同步请回听原片。</p>
      <details>
        <summary>核对对白 · {{ transcript.trim() ? '已填写转写' : '未提供转写，将跳过对白' }}</summary>
        <el-input v-model="transcript" type="textarea" :rows="2" maxlength="8000" :disabled="!!busy" placeholder="可粘贴成片的实际台词，不要填写剧本原文。审片时会将转写发送给所选模型。" />
        <div class="reviewLine">
          <el-button v-if="supportsAsr" :disabled="!!busy" @click="transcribe">转写本片语音</el-button>
          <span>{{ supportsAsr ? "浏览器识别可能使用在线服务，请核对结果后再审片。" : "当前浏览器不支持音轨转写，可手动粘贴。" }}</span>
        </div>
      </details>
      <p v-if="error" role="alert" class="reviewError">{{ error }}</p>
      <template v-if="report">
        <strong>审片意见 · {{ report.model }}</strong>
        <p>{{ report.summary }}</p>
        <div class="reviewLine">
          <span>原片采样</span>
          <button v-for="time in report.samples" :key="time" type="button" class="timecode" @click="emit('seek', time)">{{ reviewTime(time) }}</button>
        </div>
        <p v-if="report.limits.length">{{ report.limits.join(" · ") }}</p>
        <article v-for="(item, index) in report.findings" :key="index" class="finding">
          <div class="reviewLine">
            <button type="button" class="timecode" @click="emit('seek', item.time)">{{ reviewTime(item.time) }}</button>
            <button v-if="item.comparisonTime !== undefined" type="button" class="timecode" @click="emit('seek', item.comparisonTime)">对照 {{ reviewTime(item.comparisonTime) }}</button>
            <strong v-if="item.code">{{ item.code }}</strong>
            <strong>{{ item.type }}</strong>
            <el-button size="small" :disabled="!!busy" @click="editDraft(index)">{{ editing === index ? '收起草稿' : '局部重拍' }}</el-button>
          </div>
          <p v-if="item.script">{{ item.type === '对白' ? '剧本对白' : '分镜原文' }} · {{ item.script }}</p>
          <p v-if="item.requirement">导演要求 · {{ item.requirement }}</p>
          <p>依据 · {{ item.evidence }}</p>
          <p>局部重拍 · {{ item.advice }}</p>
          <template v-if="editing === index">
            <div class="reviewLine">
              <span>重拍时段（秒）</span>
              <el-input-number v-model="start" :precision="3" :step="0.1" :min="report.start" :max="report.end" aria-label="重拍开始秒数" :disabled="!!busy" />
              <span>至</span>
              <el-input-number v-model="end" :precision="3" :step="0.1" :min="report.start" :max="report.end" aria-label="重拍结束秒数" :disabled="!!busy" />
              <el-button :disabled="!validRange" @click="emit('seek', start!)">定位起点</el-button>
            </div>
            <p v-if="!validRange" class="reviewError">请选择原片范围内的有效时段，结束时间须晚于开始时间。</p>
            <el-input v-model="prompt" type="textarea" :rows="3" aria-label="局部重拍提示词" :disabled="!!busy" />
            <div class="reviewLine">
              <span>添加独立视频节点，原片保留。核对后再生成。</span>
              <el-button type="primary" :disabled="!!busy || !validRange || !prompt.trim() || !addRetake" @click="sendDraft">新建画布重拍草稿</el-button>
            </div>
          </template>
        </article>
      </template>
    </div>
  </section>
</template>

<script lang="ts">
// 复看同一版本时可直接查看上次意见，不把转写或模型输出写进项目。
const reports = new WeakMap<BoardVideoVersion, { directory: string; scope: string; source: string; transcript: string; report: ReviewReport }>();
</script>

<script setup lang="ts">
import { computed, inject, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { isBrowserAudioAsrSupported, transcribeBrowserAudio } from "@lum/asr";
import { useNodeAi, type NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { useNodeFfmpeg } from "@lum/nodes-scaffold/nodeFfmpeg";
import { addBoardRetakeKey } from "../canvas/canvasFiles";
import { isBoardAssetPath, type BoardShot, type BoardAsset } from "./boardProject";
import type { BoardVideoVersion } from "./boardVideoModel";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { castForPrompt, formatFilmMemory, missingCast } from "@lum/node-shared/filmMemory";
import { reviewBoardVideo, reviewSampleLimit, reviewTime, reviewTimeline, type ReviewReport } from "./boardVideoReview";

const props = defineProps<{
  directory: string; previewUrl: string; version: BoardVideoVersion; shot: BoardShot;
  castStages?: Record<string,string>; previousShot?: BoardShot; assets: BoardAsset[]; referenceIds: string[];
}>();
const emit = defineEmits<{ seek: [time: number]; pause: []; close: [] }>();
const ai = useNodeAi("视频审片"), loadFfmpeg = useNodeFfmpeg();
const addRetake = inject(addBoardRetakeKey, undefined);
const supportsAsr = isBrowserAudioAsrSupported();
const opened = ref(false), busy = ref(""), loading = ref(false), error = ref("");
const models = shallowRef<NodeAiModel[]>([]), modelKey = ref("");
const keyOf = (item: NodeAiModel) => JSON.stringify([item.providerId, item.modelId]);
const model = computed(() => models.value.find(item => keyOf(item) === modelKey.value));
const frames = computed(() => reviewTimeline(props.shot));
const designs = computed(() => frames.value.filter(row => row.directing));
function cachedReview() {
  const cached = reports.get(props.version);
  return cached && cached.directory === props.directory && cached.report.path === props.version.path ? cached : undefined;
}
const previous = cachedReview();
const scope = ref(previous && (previous.scope === "basic" || designs.value.some(row => row.code === previous.scope)) ? previous.scope : "all");
const selectedRows = computed(() => scope.value === "all" ? designs.value : designs.value.filter(row => row.code === scope.value));
const timeline = computed(() => selectedRows.value.length ? selectedRows.value : frames.value.map(({ directing, ...row }) => row));
const film = useFilmMemory(), includeCast = ref(false);
const originalScript = computed(() => props.shot.prompt || (selectedRows.value.length ? "" : props.version.prompt));
const castMatch = computed(()=>[originalScript.value,...timeline.value.map(row=>row.scene+" "+row.dialogue)].join("\n"));
const staleCast = computed(()=>film.read().enabled && film.read().media && missingCast(film.read(),props.castStages));
const castEntries = computed(()=>{
  const book=film.read();
  return book.enabled && book.media && !staleCast.value ? castForPrompt(book,castMatch.value,props.castStages) : [];
});
const script = computed(()=>{
  if (!includeCast.value || !castEntries.value.length) return originalScript.value;
  const roles = new Set(castEntries.value.map(item=>item.id));
  const book = film.read();
  const context = formatFilmMemory({...book,style:"",world:"",avoid:"",story:"",entries:book.entries.filter(item=>roles.has(item.id))},castMatch.value,"media",2500,props.castStages);
  return [originalScript.value,context].filter(Boolean).join("\n");
});
const transcript = ref(previous?.transcript ?? ""), report = shallowRef<ReviewReport>(), expired = ref(false);
const job = shallowRef<AbortController>(), lifetime = new AbortController();
const editing = ref(-1), start = ref<number>(), end = ref<number>(), prompt = ref("");
const validRange = computed(() => {
  const from = start.value, to = end.value, current = report.value;
  return !!current && typeof from === "number" && typeof to === "number" && from >= current.start && from < to && to <= current.end;
});
const previousPath = computed(() => {
  if (selectedRows.value.length && selectedRows.value[0]!.from > 0) return;
  const video = props.previousShot?.video;
  const path = video?.versions.find(item => item.id === video.adoptedId && item.state === "ready")?.path;
  return isBoardAssetPath(path) ? path : undefined;
});
const characters = computed(() => {
  const ids = new Set(props.referenceIds);
  const items = props.assets.filter(item => ids.has(item.id) && item.kind === "character" && item.mimeType.startsWith("image/") && isBoardAssetPath(item.path));
  const portraits:BoardAsset[] = includeCast.value ? castEntries.value.flatMap(role=>role.image && isBoardAssetPath(role.image.path)
    ? [{id:"film:"+role.id,name:role.name,kind:"character" as const,...role.image}] : []) : [];
  const names=new Set(portraits.map(item=>item.name));
  return [...new Map([...portraits,...items.filter(item=>!names.has(item.name))].map(item => [item.path, item])).values()].slice(0, 3);
});
const reviewSource = computed(() => JSON.stringify([scope.value, timeline.value, script.value, previousPath.value,
  characters.value.map(item => [item.name, item.path])]));
const failure = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

onScopeDispose(() => { lifetime.abort(); job.value?.abort(); });
watch([() => props.directory, () => props.shot.id, () => props.version.path, () => props.version.id], () => {
  job.value?.abort();
  report.value = undefined;
  includeCast.value=false;
  transcript.value = cachedReview()?.transcript ?? "";
  expired.value = false;
  editing.value = -1;
}, { flush: "sync" });
// 手填和语音识别走同一路径。识别完成写回转写时，不中止识别任务本身。
watch(transcript, text => {
  const cached = cachedReview();
  if (!report.value && (!cached || cached.transcript === text)) return;
  reports.delete(props.version);
  expired.value = true;
  report.value = undefined;
  editing.value = -1;
  prompt.value = "";
}, { flush: "sync" });
watch(reviewSource, source => {
  job.value?.abort();
  editing.value = -1;
  const cached = cachedReview();
  report.value = cached && cached.source === source && cached.transcript === transcript.value ? cached.report : undefined;
}, { immediate: true, flush: "sync" });

function toggleReview() {
  opened.value = !opened.value;
  if (opened.value && !models.value.length) void loadModels();
}
async function loadModels() {
  if (loading.value || busy.value) return;
  loading.value = true; error.value = "";
  try {
    const list = await ai.getModels(lifetime.signal);
    lifetime.signal.throwIfAborted();
    models.value = list;
    const selected = model.value ?? list.find(item => item.isDefault) ?? list[0];
    modelKey.value = selected ? keyOf(selected) : "";
    if (!selected) error.value = "请先在设置中配置支持图片的语言模型";
  } catch (cause) { if (!lifetime.signal.aborted) error.value = failure(cause); }
  finally { loading.value = false; }
}
function cancel() {
  job.value?.abort();
  busy.value = "正在停止…";
}
async function run(label: string, perform: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  emit("pause");
  const operation = job.value = new AbortController();
  busy.value = label; error.value = "";
  try { await perform(operation.signal); }
  catch (cause) {
    if (!lifetime.signal.aborted) error.value = operation.signal.aborted ? "已停止。已发出的请求仍可能计费。" : failure(cause);
  } finally { busy.value = ""; job.value = undefined; }
}
function transcribe() {
  return run("正在识别语音…", async signal => {
    const text = await transcribeBrowserAudio(props.previewUrl, { signal, lang: "zh-CN" });
    signal.throwIfAborted();
    if (!text.trim()) throw Error("未识别出语音，可手动填写转写");
    transcript.value = text;
  });
}
async function review() {
  const selected = model.value, path = props.version.path;
  if (!selected || busy.value || !isBoardAssetPath(path)) return;
  const directory = props.directory, shot = props.shot, version = props.version, source = reviewSource.value;
  const input = { directory, path, model: selected, ai, timeline: timeline.value, previousPath: previousPath.value, transcript: transcript.value,
    characters: characters.value.map(item => ({ ...item })), script: script.value };
  const isCurrent = () => !lifetime.signal.aborted && props.directory === directory && props.version === version && version.path === path
    && props.shot === shot && reviewSource.value === source && transcript.value === input.transcript;
  const scopeText = selectedRows.value.length ? "、所选 " + selectedRows.value.length + " 格导演要求" : "";
  try {
    await ElMessageBox.confirm("将向 " + selected.providerLabel + " · " + selected.label + " 发送审片图片、剧本" + scopeText + (includeCast.value ? "、已选手册造型和定妆图" : "") + "和已填写的转写，可能产生费用。仅分析一次，不生成视频。",
      "确认审片", { confirmButtonText: "确认审片", cancelButtonText: "取消" });
  } catch { return; }
  if (!isCurrent()) return;
  await run("正在读取原视频…", async signal => {
    const ffmpeg = await loadFfmpeg(signal);
    signal.throwIfAborted();
    const result = await reviewBoardVideo({ ...input, ffmpeg, signal, progress(label) { if (!signal.aborted) busy.value = label; } });
    signal.throwIfAborted();
    if (!isCurrent()) return;
    editing.value = -1;
    expired.value = false;
    report.value = result;
    reports.set(version, { directory, scope: scope.value, source, transcript: input.transcript, report: result });
  });
}
function editDraft(index: number) {
  if (editing.value === index) { editing.value = -1; return; }
  const item = report.value?.findings[index];
  if (!item) return;
  editing.value = index;
  start.value = item.start; end.value = item.end;
  prompt.value = item.advice;
  emit("seek", item.time);
}
async function sendDraft() {
  const current = report.value, cached = cachedReview();
  if (!current || cached?.report !== current || cached.source !== reviewSource.value || cached.transcript !== transcript.value ||
    editing.value < 0 || !addRetake || !validRange.value || busy.value || !prompt.value.trim()) return;
  busy.value = "正在创建重拍草稿…"; error.value = ""; emit("pause");
  try {
    await addRetake(props.directory, {
      path: current.path, sha256: current.sha256, start: start.value!, end: end.value!, prompt: prompt.value.trim(),
    }, props.version.mimeType || "video/mp4", props.shot.name + " · 审片重拍");
    emit("close");
  } catch (cause) { error.value = failure(cause); }
  finally { busy.value = ""; }
}
</script>

<style scoped>
.videoReview { margin-top: 12px; border-top: 1px solid var(--el-border-color-light); padding-top: 10px; font-size: 13px; }
.reviewLine { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.reviewLine span, .reviewBody p { color: var(--el-text-color-secondary); }
.reviewBody { display: grid; gap: 10px; max-height: 32vh; overflow: auto; padding: 10px 6px 0 0; line-height: 1.55; }
.reviewBody p { margin: 0; overflow-wrap: anywhere; }
.reviewBody summary { cursor: pointer; }
.reviewBody details[open] { display: grid; gap: 8px; }
.reviewBody .modelPicker { flex: 1; min-width: 170px; }
.reviewBody .reviewError { color: var(--el-color-danger); }
.finding { display: grid; gap: 8px; border-top: 1px solid var(--el-border-color-light); padding: 10px 0; }
.finding p { color: var(--el-text-color-primary); }
.timecode { background: var(--el-fill-color); color: var(--el-text-color-primary); font-variant-numeric: tabular-nums; border: 1px solid var(--el-border-color); border-radius: 6px; padding: 3px 6px; cursor: pointer; }
.timecode:hover { color: var(--el-color-primary); border-color: currentColor; }
</style>
