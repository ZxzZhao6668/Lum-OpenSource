<template>
  <el-dialog :modelValue="true" title="AI 导演设计" width="min(1120px, 96vw)" top="4vh" appendToBody
    :closeOnClickModal="false" :closeOnPressEscape="!saving" :showClose="!saving" @close="close">
    <section class="directingPanel" aria-label="逐格导演设计">
      <div class="heading">
        <strong :title="shot.name">{{ shot.name }}</strong>
        <span>{{ shot.duration }} 秒 · {{ ratio }} · {{ art.name }}</span>
        <div class="switches" aria-label="创作方式">
          <button v-for="(name, key) in modes" :key="key" :aria-pressed="mode === key" :disabled="busy" @click="switchMode(key)">{{ name }}</button>
        </div>
      </div>
      <template v-if="current">
        <div class="body">
          <div class="settings">
            <select aria-label="导演文本模型" :value="modelKeyOfSelection" :disabled="busy" @change="textModel.choose(($event.target as HTMLSelectElement).value)">
              <option v-if="!modelKeyOfSelection" value="">请在设置中配置语言模型</option>
              <option v-for="option in textModel.models.value" :key="modelKey(option)" :value="modelKey(option)">{{ option.providerLabel }} · {{ option.label }}</option>
            </select>
            <codexThinking v-model="codexLevel" :model="textModel.selected.value" :disabled="busy" />
            <input v-model="instructions" :disabled="busy" maxlength="1200" aria-label="导演要求" placeholder="补充导演要求，例如让观众先于主角发现异常" />
            <select v-model="scope" aria-label="设计范围" :disabled="busy">
              <option value="all">整镜 · {{ shot.segments.length }} 格</option>
              <option value="one">只做本格</option>
              <option value="missing">只补空白 · {{ missing.length }} 格</option>
            </select>
            <button v-if="running" @click="cancel" :disabled="running.signal.aborted">停止分析</button>
            <button v-else class="primary" :disabled="busy || !target.length || !modelKeyOfSelection || !timingValid" @click="generateDraft">AI 生成方案</button>
          </div>
          <p class="helper" role="status">{{ running ? progress : mode === 'locked' ? '保留事件、台词和时间点，细化表演与声画。' : '另存剧情变化与伏笔，保留原台词、人物关系和时长。' }}
            <span v-if="!running">预计 {{ Math.ceil(target.length / batchSize) }} 次文本请求 · 仅写入草稿</span>
          </p>
          <progress v-if="running" :max="total" :value="completed" aria-label="已完成格数" />
          <nav aria-label="选择分镜格">
            <button v-for="(frame, i) in shot.segments" :key="frame.id" :aria-pressed="current.id === frame.id" @click="pick(frame)">
              <b>{{ boardCardNumber(i) }}</b><span>{{ frame.from }}–{{ frame.to }} 秒</span>
              <small>{{ status(frame) }}</small>
            </button>
          </nav>
          <div class="layout">
            <aside>
              <div class="sourceTitle"><b>原稿 · {{ boardCardNumber(index) }}</b><span>{{ current.from }}–{{ current.to }} 秒</span></div>
              <div v-if="current.imagePath" class="picture">
                <mentionThumbnail :directory="directory" :thumbnail="thumbnail" zoomLabel="放大本格分镜图" />
              </div>
              <p class="original">{{ original || '本格尚无画面描述' }}</p>
              <details v-if="shot.prompt || shot.imagePrompt">
                <summary>整镜原文</summary><p class="original">{{ source }}</p>
              </details>
              <p v-if="names.length">本格参考 · {{ names.join('、') }}</p>
              <details v-if="current.directing">
                <summary>已采用 · {{ modes[current.directingMode ?? 'locked'] }}</summary>
                <p class="original">{{ directedFrameText(current, current.directing, 'video') }}</p>
              </details>
              <details v-if="previous">
                <summary>保留的版本 · {{ modes[mode] }}</summary>
                <p class="original">{{ previous.image }}</p>
                <p class="original">{{ directedFrameText(current, previous, 'video') }}</p>
                <button :disabled="busy" @click="swapDraft">与当前草稿交换</button>
              </details>
              <p v-if="mode === 'creative'" class="notice">已采用的时段按改编分格生成，整镜原文作为背景与未分格台词依据。</p>
              <p v-if="current.direction" class="notice">已设定手动机位，生成时优先使用该构图及路径。</p>
              <p v-if="shot.video?.promptOverride !== undefined" class="notice">视频在用独立提示词。需要跟随设计时，请在视频生成设置里点「恢复分镜提示词」。</p>
            </aside>
            <div class="editor">
              <div class="tabs">
                <button v-for="(name, key) in tabs" :key="key" :aria-pressed="tab === key" @click="tab = key">{{ name }}</button>
              </div>
              <template v-if="tab === 'story'">
                <p>整镜共用这份构思。先写下剧情目标，逐格生成时 AI 会参考它。</p>
                <label v-for="(name, key) in storyLabels" :key="key">{{ name }}
                  <textarea rows="2" :disabled="busy" maxlength="500" :value="story?.[key]" :placeholder="storyHints[key]"
                    @input="editStory(key, ($event.target as HTMLTextAreaElement).value)" />
                </label>
              </template>
              <template v-else>
                <label v-for="key in visibleFields" :key="key">{{ directingLabels[key] }}
                  <textarea :rows="tab === 'prompt' ? 4 : 2" :disabled="busy" maxlength="1200"
                    :value="draft?.[key]" :placeholder="fieldHints[key]" @input="editField(key, ($event.target as HTMLTextAreaElement).value)" />
                </label>
                <p v-if="tab === 'design'">声音以每格起点为 0 秒，多条用分号分开。对白按原稿，只标一次入点。</p>
                <template v-else-if="draft">
                  <div v-for="kind in promptKinds" :key="kind" class="copyBlock">
                    <button @click="copy(kind)">复制</button>
                    <details><summary>{{ kind === 'image' ? '静帧合成文案' : '视频合成文案' }}</summary>
                      <p class="original">{{ directedFrameText(current, draft, kind) }}</p>
                    </details>
                  </div>
                  <p>这里显示本格文案。提交时还会加入作品画风和素材引用。</p>
                </template>
              </template>
            </div>
          </div>
        </div>
        <footer>
          <p v-if="!timingValid" class="notice">时长与分格不符，请先重新拆分时间段。</p>
          <p v-if="error" role="alert" class="notice">{{ error }}</p>
          <p v-else role="status">{{ message || '草稿随故事板保存。采用后只影响后续生成，已有图片和视频保留。' }}</p>
          <div class="actions">
            <button v-if="running" @click="close">收起到后台</button>
            <button :disabled="busy || !designed.length" @click="download">导出本版提示词</button>
            <button v-if="current.directing" :disabled="busy" @click="withdraw">本格恢复原稿</button>
            <button v-if="shot.segments.length > 1" :disabled="busy || !timingValid || designed.length !== shot.segments.length" @click="apply(shot.segments)">采用整镜</button>
            <button class="primary" :disabled="busy || !timingValid || !draft || isApplied(current)" @click="apply([current])">采用本格</button>
          </div>
        </footer>
      </template>
      <div v-else class="empty">
        <p>先把原稿拆成分镜格，就能逐格设计表演、摄影和声音。</p>
        <p v-if="!source" class="notice">请填写分镜提示词，或从脚本节点应用到故事板。</p>
        <template v-else>
          <button :disabled="busy" @click="single">按整镜建立一格</button>
          <button class="primary" :disabled="busy || !modelKeyOfSelection" @click="emit('split')">按当前间隔拆分</button>
        </template>
        <p v-if="error" role="alert" class="notice">{{ error }}</p>
      </div>
    </section>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref } from "vue";
import { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import type { BoardShotJobs } from "./boardFrameJobs";
import { availableAssets } from "./boardAssetCatalog";
import { ElDialog, ElMessageBox } from "element-plus";
import { modelKey } from "@lum/node-shared/useMediaModels";
import type { useTextModel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import saveFile from "@/lib/saveFile";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import { boardArt, type BoardArt, type BoardAsset, type BoardShot } from "./boardProject";
import { directedFrameText, suspendDirecting, type BoardFrame } from "./boardTimelineModel";
import { boardCardNumber } from "./boardCard";
import { buildDirectingRequest, readDirectingReply, directingLabels, storyLabels, validateSound,
  type DirectingMode, type StoryDirecting, type FrameDirecting } from "./boardDirecting";

type TextModel = ReturnType<typeof useTextModel>;
const props = defineProps<{
  shot: BoardShot; directory: string; initialFrame?: string; art: BoardArt; ratio: string; dramaticContext: string;
  byFrame: Map<string, BoardAsset[]>; persist: () => Promise<void>; textModel: TextModel; jobs: BoardShotJobs;
}>();
const emit = defineEmits<{close: []; select: [id: string]; split: []}>();
const codexLevel = defineModel<string>("codexLevel");
const modes = { locked: "原稿锁定", creative: "创意改编" };
const tabs = { story: "剧情深化", design: "声画设计", prompt: "生成提示词" };
const promptKinds = ["image", "video"] as const;
const storyHints: StoryDirecting = {
  goal: "谁想得到什么？为什么非得现在行动？", obstacle: "什么人在阻止他？双方各自知道什么？",
  choice: "在两个都要付出代价的选项间，他选了什么？", consequence: "观众从哪个动作看出他失去了什么？", reveal: "本镜何时揭示信息？留下哪个悬念？",
};
const fieldHints: FrameDirecting = {
  purpose: "这一格让观众明白什么？", performance: "按秒写起势、视线、微表情、呼吸、重心、停顿与收势",
  environment: "前中后景、光源、色彩、天气和人物动作带来的变化",
  camera: "起幅：景别、焦距、机位高度、方向、光圈与焦点\n运镜：路径、速度、焦点变化、落幅",
  sound: "0秒 环境：远处雨声；0.4秒 拟音：脚步停住", continuity: "人物从哪侧入画，视线、道具、动作和声音怎样接到下一格",
  image: "只写起幅这一瞬间的主体、站位、姿势和构图，环境与机位将自动加入",
  video: "从相同起幅开始，写主体移动、节奏转折与结束姿态，原台词与声画设计将自动加入",
};
const modelKeyOfSelection = computed(() => props.textModel.selected.value ? modelKey(props.textModel.selected.value) : "");
const selected = ref(props.initialFrame);
const index = computed(() => Math.max(0, props.shot.segments.findIndex(row => row.id === selected.value)));
const current = computed(() => props.shot.segments[index.value]);
const jobs = props.jobs;
const film = useFilmMemory();
const mode = ref<DirectingMode>(jobs.director.mode.value ?? current.value?.directingMode ?? (current.value?.directingDrafts?.creative && !current.value.directingDrafts.locked ? "creative" : "locked"));
const tab = ref<keyof typeof tabs>("design");
const scope = ref<"all" | "one" | "missing">(jobs.director.scope.value ?? (props.shot.segments.some(row => version(row)) ? "one" : "all"));
const { instructions, completed, total, progress, message, error } = jobs.director;
const running = computed(() => jobs.active.get("director"));
const saving = ref(false);
const busy = computed(() => !!running.value || saving.value);
const batchSize = 3;
const source = computed(() => [...new Set([props.shot.prompt.trim(), props.shot.imagePrompt?.trim()])].filter(Boolean).join("\n"));
const story = computed(() => props.shot.directorStories?.[mode.value]);
const draft = computed(() => current.value && version(current.value));
const previous = computed(() => current.value?.directingPrevious?.[mode.value]);
const names = computed(() => current.value ? assetNames(current.value) : []);
const thumbnail = computed(() => {
  const url = current.value?.imagePath ?? "";
  return { url, mimeType: getMediaMimeType({ name: url, type: "" }) || "image/png" };
});
const original = computed(() => {
  const f = current.value;
  return f ? [f.scene, f.shotSize, f.camera, f.dialogue, f.note, f.cut].filter(Boolean).join("\n") : "";
});
const visibleFields = computed(() => (Object.keys(directingLabels) as (keyof FrameDirecting)[]).filter(key =>
  (key === "image" || key === "video") === (tab.value === "prompt")));
const timingValid = computed(() => props.shot.segments.at(-1)?.to === props.shot.duration);
const designed = computed(() => props.shot.segments.filter(frame => complete(version(frame))));
const missing = computed(() => props.shot.segments.filter(frame => !version(frame)));
const target = computed(() => scope.value === "one" ? (current.value ? [current.value] : []) : scope.value === "missing" ? missing.value : props.shot.segments);

function assetNames(frame: BoardFrame) { return props.byFrame.get(frame.id)?.map(asset => asset.name) ?? []; }
function version(frame: BoardFrame) {
  return frame.directingDrafts?.[mode.value] ?? (frame.directingMode === mode.value ? frame.directing : undefined);
}
function complete(value?: FrameDirecting) { return !!value?.image.trim() && !!value.video.trim(); }
function isApplied(frame: BoardFrame) {
  const candidate = version(frame);
  return frame.directingMode === mode.value && !!frame.directing && !!candidate &&
    (Object.keys(directingLabels) as (keyof FrameDirecting)[]).every(key => frame.directing![key] === candidate[key]);
}
function status(frame: BoardFrame) {
  if (isApplied(frame)) return "已采用";
  if (version(frame)) return frame.directing ? "有变更" : "草稿";
  return frame.directing ? "另一版已采用" : "未设计";
}
function resetMessage() { message.value = ""; error.value = ""; }
function pick(frame: BoardFrame) {
  selected.value = frame.id;
  emit("select", frame.id);
  if (!busy.value) resetMessage();
}
function switchMode(value: DirectingMode) { mode.value = value; resetMessage(); }
function editStory(key: keyof StoryDirecting, value: string) {
  props.shot.directorStories = { ...props.shot.directorStories, [mode.value]: { goal: "", obstacle: "", choice: "", consequence: "", reveal: "", ...story.value, [key]: value } };
  resetMessage();
}
function editField(key: keyof FrameDirecting, value: string) {
  if (!current.value) return;
  current.value.directingDrafts = { ...current.value.directingDrafts, [mode.value]: { purpose: "", performance: "", environment: "", camera: "", sound: "", continuity: "", image: "", video: "", ...draft.value, [key]: value } };
  resetMessage();
}
function cancel() { running.value?.abort(); }
let disposed = false;
onScopeDispose(() => { disposed = true; });
function close() { if (!saving.value) emit("close"); }
function fail(reason: unknown) { error.value = reason instanceof Error ? reason.message : String(reason); }
async function save(done: string) {
  saving.value = true;
  try { await props.persist(); message.value = done; }
  catch (reason) { fail(reason); }
  finally { saving.value = false; }
}
async function single() {
  if (props.shot.segments.length || !source.value) return;
  props.shot.segments = [{ id: crypto.randomUUID(), from: 0, to: props.shot.duration, scene: props.shot.prompt || source.value, camera: "", dialogue: "", cut: "起始" }];
  await save("已建立一格，原提示词保留。");
}
function baseline() {
  const shot = props.shot;
  const used = new Set([...props.byFrame.values()].flat().map(asset => asset.id));
  const assets = availableAssets(jobs.work, shot).filter(asset => used.has(asset.id)).map(asset => [asset.id, asset.name, asset.path]);
  return JSON.stringify([props.directory, shot.id, shot.name, shot.duration, source.value, props.dramaticContext,
    boardArt(jobs.work, film.art("shot:" + shot.id)), jobs.work.ratio, shot.refs, assets, story.value,
    shot.segments.map(row => [row.id, row.from, row.to, row.scene, row.camera, row.shotSize, row.note, row.dialogue, row.cut, row.direction, row.directing, version(row), assetNames(row)])]);
}
async function generateDraft() {
  if (busy.value || !target.value.length || !timingValid.value) return;
  const shot = props.shot, todo = [...target.value];
  const replaceStory = scope.value === "all" || !story.value || Object.values(story.value).some(text => !text.trim());
  let originalState = baseline();
  resetMessage();
  if (todo.some(frame => version(frame)) || replaceStory && story.value) {
    try {
      await ElMessageBox.confirm("本次将重写「" + modes[mode.value] + "」的" + (replaceStory ? "剧情构思和" : "") + "所选分格草稿。已采用的内容继续生效，直到你再次采用。", "重写草稿", { confirmButtonText: "开始设计", cancelButtonText: "取消" });
    } catch { return; }
    if (disposed || shot !== props.shot || originalState !== baseline()) { error.value = "分镜已变更，请重新确认。"; return; }
  }
  const model = props.textModel.selected.value;
  if (!model || disposed || busy.value) return;
  const thinkingLevel = props.textModel.thinkingLevel.value || undefined;
  jobs.director.mode.value = mode.value;
  jobs.director.scope.value = scope.value;
  await jobs.run("director", async signal => {
    completed.value = 0;
    total.value = todo.length;
    let plan = story.value;
    try {
      while (completed.value < todo.length) {
        signal.throwIfAborted();
        const start = completed.value;
        const batch = todo.slice(start, start + batchSize);
        const verify = () => {
          signal.throwIfAborted();
          jobs.verify();
          if (shot !== props.shot || originalState !== baseline() || batch.some(f => !shot.segments.includes(f))) throw new Error("分镜已变更，未采用过期的回复。");
        };
        verify();
        progress.value = "正在设计第 " + (start + 1) + "–" + (start + batch.length) + " / " + todo.length + " 格";
        const input = buildDirectingRequest({
          mode: mode.value, story: plan, source: source.value, instructions: instructions.value.trim(),
          context: [props.dramaticContext, shot.name, props.ratio, props.art.name, props.art.prompt].filter(Boolean).join("\n"),
          frames: shot.segments.map(row => ({ ...row, directing: version(row) })),
          selected: batch, assets: Object.fromEntries(batch.map(row => [row.id, assetNames(row)])),
        });
        const { text: reply } = await jobs.ai.generate({
          activityTitle: "逐格导演 · " + progress.value,
          providerId: model.providerId, modelId: model.modelId, thinkingLevel, signal,
          prompt: film.append(input.prompt, "script", undefined, undefined, "shot:" + shot.id), systemPrompt: input.system,
        });
        verify();
        const result = readDirectingReply(reply, batch);
        if (!start && replaceStory) shot.directorStories = { ...shot.directorStories, [mode.value]: result.story };
        plan = story.value;
        for (const frame of batch) frame.directingDrafts = { ...frame.directingDrafts, [mode.value]: result.frames[frame.id]! };
        completed.value += batch.length;
        originalState = baseline();
        await props.persist();
      }
      tab.value = scope.value === "one" ? "design" : "story";
      message.value = "已生成 " + todo.length + " 格草稿，请核对后采用。";
    } catch (reason) {
      if (signal.aborted) message.value = "已停止，完成 " + completed.value + " 格。";
      else fail(reason);
    }
  });
}
async function apply(rows: BoardFrame[]) {
  if (busy.value || !timingValid.value) return;
  resetMessage();
  for (const row of rows) {
    const design = version(row);
    if (!design || !complete(design)) { tab.value = "prompt"; error.value = "请填写静帧和视频提示词后再采用。"; return; }
    try { validateSound(design.sound, row.to - row.from, boardCardNumber(props.shot.segments.indexOf(row))); }
    catch (reason) { pick(row); tab.value = "design"; fail(reason); return; }
  }
  for (const row of rows) {
    if (row.directing && !isApplied(row)) suspendDirecting(row);
    row.directing = { ...version(row)! };
    row.directingMode = mode.value;
  }
  await save("已采用" + (rows.length === 1 ? "本格" : "整镜") + "设计。原稿与之前生成的媒体保留。");
}
async function swapDraft() {
  const frame = current.value, prior = previous.value, editing = draft.value;
  if (!frame || !prior || busy.value) return;
  resetMessage();
  frame.directingDrafts = { ...frame.directingDrafts, [mode.value]: prior };
  const retained = { ...frame.directingPrevious };
  if (editing) retained[mode.value] = editing;
  else delete retained[mode.value];
  frame.directingPrevious = retained;
  await save("已交换草稿。核对后点击「采用本格」才会用于生成。");
}
async function withdraw() {
  if (!current.value || busy.value) return;
  resetMessage();
  suspendDirecting(current.value);
  await save("本格已恢复原稿，草稿仍保留。");
}
async function copy(kind: "image" | "video") {
  if (!current.value || !draft.value) return;
  resetMessage();
  try { await navigator.clipboard.writeText(directedFrameText(current.value, draft.value, kind)); message.value = "已复制本格文案。"; }
  catch { error.value = "未能复制，请展开合成文案手动选择。"; }
}
async function download() {
  resetMessage();
  const text = [props.shot.name + " · " + modes[mode.value]];
  if (story.value) for (const key of Object.keys(storyLabels) as (keyof StoryDirecting)[]) text.push(storyLabels[key] + "　" + story.value[key]);
  props.shot.segments.forEach((frame, i) => {
    const design = version(frame);
    text.push("\n" + boardCardNumber(i) + "　" + frame.from + "–" + frame.to + " 秒");
    if (!design) { text.push("尚未设计"); return; }
    text.push(design.purpose, "静帧提示词", directedFrameText(frame, design, "image"), "视频提示词", directedFrameText(frame, design, "video"));
  });
  try {
    const name = props.shot.name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").slice(0, 64);
    await saveFile(new Blob(["\uFEFF", text.join("\n")], { type: "text/plain;charset=utf-8" }), name + " · " + modes[mode.value] + ".txt");
  } catch (reason) { fail(reason); }
}
</script>

<style scoped lang="scss">
.directingPanel {
  --mark: #b9ee70;
  color:var(--lum-text); display:flex; flex-direction:column; gap:12px; max-height:calc(92dvh - 90px); font-size:13px;
  button, input, select, textarea {
    min-width:0; font:inherit; color:inherit; padding:7px 10px; background:var(--lum-glass-input); border:1px solid var(--lum-line); border-radius:8px;
    &:focus-visible { outline:2px solid var(--lum-link); outline-offset:1px; }
    &:disabled { opacity:.5; cursor:default; }
  }
  button, select, summary { cursor:pointer; }
  option { color:var(--lum-text); background:var(--lum-panel); }
  button {
    display:inline-flex; align-items:center; justify-content:center; gap:6px;
    &:hover:enabled, &[aria-pressed="true"] { border-color:var(--mark); background:rgba(160,213,99,.1); }
    &.primary { color:#1a260f; background:var(--mark); border-color:transparent; font-weight:600; &:enabled:hover {background:#ccf799;} }
  }
  p { color:var(--lum-muted); line-height:1.55; font-size:12px; margin:0; overflow-wrap:anywhere; }
  .heading,.settings,.tabs,.switches,.actions,.helper,.sourceTitle,footer { display:flex; flex-wrap:wrap; gap:7px; align-items:center; }
  .heading {
    strong { font-size:15px; max-width:min(400px,72vw); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    span { color:var(--lum-muted); font-size:12px; }
    .switches { margin-left:auto; }
  }
  .body { min-height:0; overflow-y:auto; padding:2px 5px 4px 1px; }
  .settings {
    input { flex:1 1 230px; }
    select { max-width:min(260px,74vw); }
  }
  .helper { justify-content:space-between; margin:9px 0; }
  progress { width:100%; accent-color:var(--mark); height:6px; }
  nav {
    display:flex; gap:7px; overflow-x:auto; padding:3px 1px 9px;
    button {
      flex:none; display:grid; grid-template-columns:auto 1fr; text-align:left; gap:4px 11px; font-variant-numeric:tabular-nums;
      small { grid-column:1/-1; color:var(--lum-muted); }
      span { font-size:12px; }
    }
  }
  .layout { display:grid; grid-template-columns:minmax(0, .82fr) minmax(0,1.45fr); gap:20px; margin-top:4px;
    aside { display:grid; align-content:start; gap:10px; }
    .sourceTitle { justify-content:space-between; span { color:var(--lum-muted); } }
    .picture {
      background:var(--lum-glass-input); border-radius:8px; overflow:hidden; height:clamp(115px,24vh,240px);
      :deep(.mentionThumbnail) { width:100%; height:100%; background:transparent; border-radius:0; }
      :deep(img) { object-fit:contain; }
    }
    .original { white-space:pre-wrap; max-height:24vh; overflow:auto; color:inherit; padding:10px; background:var(--lum-glass-input); border-radius:8px; line-height:1.7; }
    details summary { color:var(--lum-muted); padding-block:5px; }
    .editor {
      min-width:0; display:flex; flex-direction:column; gap:11px;
      .tabs { position:sticky; top:-2px; padding-bottom:5px; background:var(--lum-panel); z-index:1; }
      label { font-weight:550; display:grid; gap:6px; min-width:0; }
      textarea { width:100%; resize:vertical; min-height:60px; font-weight:400; box-sizing:border-box; line-height:1.55; }
      .copyBlock { button { float:right; padding:3px 9px; font-size:12px; } }
    }
  }
  footer { border-top:1px solid var(--lum-line); padding-top:11px; justify-content:space-between;
    p { flex:1 1 220px; }
  }
  .notice { color:var(--el-color-warning); }
  .empty { display:flex; flex-wrap:wrap; gap:10px; p {width:100%;} }
  @media(max-width:760px) {
    .heading .switches { margin-left:0; }
    .layout { grid-template-columns:minmax(0,1fr); gap:12px; }
    .heading strong { max-width:50vw; }
    button { font-size:12px; padding:5px 7px; }
    .body .layout .original { max-height:18vh; }
    footer { max-height:22vh; overflow:auto; }
  }
}
</style>
