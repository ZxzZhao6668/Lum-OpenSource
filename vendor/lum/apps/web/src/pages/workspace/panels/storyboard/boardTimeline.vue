<template>
  <section class="boardTimeline" aria-label="镜头脚本与时间轴">
    <div class="previewZone">
      <div class="previewHeading"><h3>分镜预览</h3><span v-if="active">{{ shot.segments.length }} 格 · {{ endTime }} 秒</span></div>
      <div v-if="active" ref="strip" class="filmstrip" aria-label="分镜时间段">
        <button v-for="(row, index) in shot.segments" :key="row.id" type="button" :aria-label="'放大分镜卡 '+boardCardNumber(index)" :aria-pressed="active.id === row.id" @click="openFrame(row.id)">
          <boardFrameCard :frame="row" :index="index" :directory="directory" :ratio="ratio" compact />
        </button>
      </div>
      <div v-else class="emptyStrip"><icon-movie :size="34" stroke-width="1.2" /><span>填写分镜提示词，然后拆分时间段。</span></div>
      <div v-if="busy==='batch'" class="batchProgress" role="status">
        <span>正在生成分镜预览 · 已配图 {{ shot.segments.length-missingImages.length }} / {{ shot.segments.length }}</span>
        <progress :max="shot.segments.length" :value="shot.segments.length-missingImages.length" aria-label="分镜预览完成格数"></progress>
      </div>
      <div v-if="active" class="transport">
        <button type="button" :disabled="!matchesDuration" @click="togglePlayback">{{ playing ? '暂停' : '播放预览' }}</button>
        <input aria-label="预览时间" type="range" :value="time" min="0" :max="endTime" step="0.01" @input="seek(Number(($event.target as HTMLInputElement).value))" />
        <output>{{ time.toFixed(1) }} / {{ endTime }} s</output>
        <button type="button" @click="openFrame(active.id, true)">编辑本格</button>
      </div>
      <p v-if="shot.segments.length && !matchesDuration" role="status">镜头时长已变化，请重新拆分时间段。</p>
      <p v-if="batchStatus" class="batchStatus" role="status">{{ batchStatus }}</p>
    </div>
    <div class="editGrid">
      <div class="promptBox">
        <div class="promptHeading">
          <h3>{{ videoPromptLabel }}</h3>
          <div class="promptActions">
            <button v-if="shot.prompt.trim()" type="button" @click="togglePromptView">{{ showPromptReader ? '编辑提示词' : '阅读排版' }}</button>
            <button type="button" @click="assistantOpen=true">分镜工具</button>
            <button type="button" @click="openScopedAgent"><icon-sparkles :size="14" /> AI 编剧</button>
          </div>
        </div>
        <div v-if="showPromptReader" class="promptReader" role="region" :aria-label="videoPromptLabel + '阅读内容'" tabindex="0">
          <div v-for="(section, index) in promptSections" :key="index" class="promptSection">
            <h4 v-if="section.heading">{{ section.heading }}</h4>
            <p v-for="(line, lineIndex) in section.lines" :key="lineIndex" class="promptLine">
              <strong v-if="line.label">{{ line.label }}</strong>
              <template v-for="(part, partIndex) in line.parts" :key="partIndex">
                <mark v-if="part.kind" class="promptReference" :data-kind="part.kind">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </p>
          </div>
        </div>
        <div v-else ref="promptEditor" class="promptEditor" @scroll.capture="syncPromptScroll" @compositionstart="composingPrompt=true" @compositionend="composingPrompt=false">
          <div v-if="hasPromptHighlights && !composingPrompt" class="promptHighlightLayer" :style="promptHighlightStyle" aria-hidden="true">
            <div :style="{ transform: promptHighlightOffset }">
              <template v-for="(part, index) in promptParts" :key="index">
                <mark v-if="part.kind" class="promptReference" :data-kind="part.kind">{{ part.text }}</mark>
                <template v-else>{{ part.text }}</template>
              </template>
            </div>
          </div>
          <el-mention id="boardShotPrompt" v-model="shot.prompt" type="textarea" :aria-label="videoPromptLabel" placeholder="描述画面、人物动作和运镜，输入 @ 引用项目素材"
            :autosize="{ minRows: 6, maxRows: 11 }" :options="mentions" @focus="promptView = 'edit'" @select="selectMention" @blur="saveMentions(shot.prompt)" />
        </div>
        <details v-if="shot.imagePrompt !== undefined" class="imagePromptDetails">
          <summary>分镜图提示词</summary>
          <el-mention v-model="shot.imagePrompt" type="textarea" aria-label="分镜图提示词"
            :autosize="{ minRows: 3, maxRows: 8 }" :options="mentions" @select="selectMention" @blur="saveMentions(shot.imagePrompt ?? '')" />
        </details>
        <div class="referenceActions"><slot name="references" /></div>
        <div class="timelineTools">
          <label>分格间隔 <select v-model="pace" aria-label="分镜间隔" :disabled="!!busy">
            <option value="ai">AI 自动分析</option><option v-for="step in intervals" :key="step" :value="step">{{ step }} 秒</option>
          </select></label>
          <button type="button" :disabled="!!busy || hasTasks || (pace==='ai' && !planningPrompt)" @click="plan(false)">{{ busy==='plan' ? '分析中…' : '拆分时间段' }}</button>
          <button v-if="pace !== 'ai'" type="button" :disabled="!!busy || hasTasks || !planningPrompt" @click="plan(true)">AI 按间隔填格</button>
        </div>
        <div class="imageSettings">
          <label class="imageSelect">分镜图片模型 <select v-model="imageKey" aria-label="分镜图片模型" :disabled="!!busy">
            <option v-if="!imageModels.length" value="">请先配置图片模型</option>
            <option v-for="model in imageModels" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
          </select></label>
          <label class="imageSelect">分镜图风格 <select v-model="previewImageStyle" :disabled="!!busy">
            <option v-for="(style, value) in previewImageStyles" :key="value" :value="value">{{ style.label }}</option>
          </select></label>
        </div>
        <div class="previewActions">
          <button v-if="busy !== 'batch'" class="previewAction" :disabled="!!busy || (!active && !planningPrompt)" @click="previewSequence">
            <icon-photo :size="15" />分镜预览</button>
          <button v-else :disabled="stopBatch" @click="stopBatch = true">{{ stopBatch ? '本格完成后停止' : '停止后续出图' }}</button>
          <button v-if="shot.segments.some(item=>item.imagePath)" :disabled="!!busy || hasTasks" @click="clearPreviewOpen=true">清除预览</button>
        </div>
      </div>
      <div class="settingsBox"><slot name="settings" /></div>
    </div>
    <p v-if="errorMessage" class="errorMessage" role="alert">{{ errorMessage }}</p>
    <el-dialog :modelValue="!!candidates" @update:modelValue="value => { if (!value) candidates=undefined; }" title="核对分镜时间段" width="min(620px, 94vw)" appendToBody>
      <div v-if="candidates" class="candidateList">
        <strong>{{ candidates.rows.length }} 格 · 共 {{ candidates.duration }} 秒</strong>
        <p v-for="(row,i) in candidates.rows" :key="row.id"><b>{{ boardCardNumber(i) }} · {{ row.from }}–{{ row.to }} 秒</b>{{ row.scene || '待填写镜头描述' }}</p>
        <p v-if="shot.segments.length">采用后将替换本镜时间轴。</p>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </div>
      <template #footer><el-button @click="candidates=undefined">取消</el-button><el-button type="primary" @click="adoptPlan">采用分段</el-button></template>
    </el-dialog>
    <el-dialog v-model="frameOpen" class="boardCardDialog" :title="editingFrame ? '编辑分镜卡' : '分镜图预览'" width="min(860px, 94vw)" appendToBody destroyOnClose>
      <div v-if="active" class="frameDetail" @keydown.left.self.prevent="stepFrame(-1)" @keydown.right.self.prevent="stepFrame(1)" tabindex="0">
        <div class="frameToolbar">
          <el-button :disabled="activeIndex<=0" @click="stepFrame(-1)">上一格</el-button>
          <span>{{ boardCardNumber(activeIndex) }} / {{ shot.segments.length }}</span>
          <el-button :disabled="activeIndex>=shot.segments.length-1" @click="stepFrame(1)">下一格</el-button>
          <el-button @click="editingFrame=!editingFrame">{{ editingFrame ? '查看整卡' : '编辑本格' }}</el-button>
          <el-button v-if="active.imagePath" :disabled="!!busy" @click="downloadCard(active,activeIndex)">下载整卡 PNG</el-button>
        </div>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
        <div v-if="editingFrame">
      <fieldset class="frameEditor" :disabled="playing || busy === 'batch'">
        <legend>第 {{ activeIndex + 1 }} 格 · {{ active.from }}–{{ active.to }} 秒</legend>
        <label class="wideField">镜头描述
          <el-mention v-model="active.scene" type="textarea" :autosize="{ minRows: 2, maxRows: 6 }" :options="mentions" @select="selectMention" @blur="saveMentions(active.scene)" />
        </label>
        <label>景别<input v-model="active.shotSize" placeholder="如：中近景" @change="save" /></label>
        <label>运镜<input v-model="active.camera" placeholder="如：跟拍、缓推" @change="save" /></label>
        <label>切换<input v-model="active.cut" placeholder="延续、硬切或叠化" @change="save" /></label>
        <label class="wideField">台词<textarea v-model="active.dialogue" rows="3" @change="save" /></label>
        <label class="wideField">备注<textarea v-model="active.note" rows="2" @change="save" /></label>
      </fieldset>
      <div class="imageTools">
        <label>本镜分镜图风格 <select v-model="previewImageStyle" :disabled="!!busy || playing">
          <option v-for="(style, value) in previewImageStyles" :key="value" :value="value">{{ style.label }}</option>
        </select></label>
        <label v-if="activeRecords.length">本格出图记录
          <select v-model="imageRecordId" aria-label="本格出图记录"><option value="">选择任务记录</option>
            <option v-for="record in activeRecords" :key="record.id" :value="record.id">{{ record.at ? new Date(record.at).toLocaleString() : '原任务' }} · {{ imageStatus[record.state] }}</option>
          </select>
        </label>
        <template v-if="focusedRecord"><small>{{ focusedRecord.id }} {{ focusedRecord.message }}</small>
          <button v-if="focusedRecord.path" :disabled="!!busy || !!active.imageTaskId || active.imagePath===focusedRecord.path" @click="restoreImage">{{ active.imagePath===focusedRecord.path ? "当前画面" : "采用这张历史图" }}</button>
        </template>
        <button :disabled="!!busy || playing || (!active.imageTaskId && !imageModel)" @click="makeImage(active)">
          {{ busy === 'image' ? '取图中…' : active.imageTaskId ? '取回本格结果' : active.imagePath ? '重新生成本格图' : '生成本格图' }}
        </button>
        <label v-if="projectImages.length">本格用图
          <select :value="active.imagePath ?? ''" :disabled="!!busy || playing || !!active.imageTaskId" aria-label="从项目图片选择本格预览" @change="useProjectImage(active, ($event.target as HTMLSelectElement).value)">
            <option disabled :value="active.imagePath && !projectImages.some(item => item.path === active?.imagePath) ? active.imagePath : ''">{{ active.imagePath ? '当前预览图' : '选择项目图片' }}</option>
            <option v-for="asset in projectImages" :key="asset.id" :value="asset.path">{{ asset.name }}</option>
          </select>
        </label>
      </div>

        </div>
        <boardFrameCard v-else :frame="active" :index="activeIndex" :directory="directory" :ratio="ratio" />
      </div>
    </el-dialog>
    <el-dialog v-model="clearPreviewOpen" title="清除本镜预览" width="min(400px, 92vw)" appendToBody>
      <p>移除本镜各格的预览图片及对应的视频参考卡选择。时间段、说明和工作区图片文件会保留。</p>
      <template #footer><el-button @click="clearPreviewOpen=false">取消</el-button><el-button type="primary" @click="clearPreview">清除预览</el-button></template>
    </el-dialog>
    <el-dialog v-model="batchConfirm" title="生成整条预览" width="min(440px, 94vw)" appendToBody>
      <p>本镜共 {{ shot.segments.length }} 格，已配图 {{ shot.segments.length - missingImages.length }} 格。将取回 {{ missingImages.length - newImageCount }} 个已有任务，并向{{ imageModel?.label || '图片模型' }}新提交 {{ newImageCount }} 次出图请求。</p>
      <p v-if="newImageCount">新生成的分镜图风格为「{{ previewImageStyles[previewImageStyle].label }}」。</p>
      <template #footer>
        <el-button @click="batchConfirm = false">取消</el-button>
        <el-button type="primary" :disabled="!!busy || !matchesDuration || !missingImages.length || (!!newImageCount && !imageModel)" @click="makeBatch">确认生成</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="assistantOpen" title="分镜工具" width="min(540px, 94vw)" appendToBody>
      <section class="writerPanel">
        <strong>{{ shot.name }} · {{ shot.duration }} 秒</strong>
    <label class="textModel">文本模型
      <select :value="textConfig.model" @change="textModel.choose(($event.target as HTMLSelectElement).value)">
        <option v-if="!textModel.models.value.length" value="">请先配置文本模型</option>
        <option v-for="model in textModel.models.value" :key="modelKey(model)" :value="modelKey(model)">{{ model.providerLabel }} · {{ model.label }}</option>
      </select>
    </label>

        <div class="writerActions">
          <el-button :disabled="!!busy || !scriptForAssets.trim()" @click="extractAssets">{{ busy === 'assets' ? '提取中…' : '提取资产' }}</el-button>
          <el-button :disabled="!!busy || !scriptForAssets.trim()" @click="writePrompt">{{ busy === 'prompt' ? '撰写中…' : '写视频提示词' }}</el-button>
          <el-button :disabled="!!busy || !active" @click="rewriteOpen=true">改一个时间段</el-button>
        </div>
        <label v-if="active">当前时间段 <select :value="active.id" @change="selectFrame(($event.target as HTMLSelectElement).value)"><option v-for="(frame,index) in shot.segments" :key="frame.id" :value="frame.id">{{ boardCardNumber(index) }} · {{ frame.from }}–{{ frame.to }} 秒</option></select></label>
        <template v-if="promptDraft"><label>视频提示词建议<textarea v-model="promptDraft.text" rows="6" /></label><el-button :disabled="!promptDraft.text.trim()" @click="applyPrompt">应用到分镜提示词</el-button></template>
      <div v-if="assetDraft" class="assetMatches">
        <strong>已匹配项目资产</strong>
        <label v-for="asset in matchedAssets" :key="asset.id">
          <input v-model="assetDraft.selected" type="checkbox" :value="asset.id" :disabled="shot.refs.includes(asset.id)" />
          {{ asset.name }}{{ shot.refs.includes(asset.id) ? ' · 已引用' : '' }}
        </label>
        <span v-if="!matchedAssets.length">当前脚本未匹配到已有资产。</span>
        <button v-if="matchedAssets.length" :disabled="!assetDraft.selected.some(id => !shot.refs.includes(id))" @click="adoptAssets">引用勾选资产</button>
        <strong v-if="assetDraft.missing.length">待创建资产</strong>
        <span v-for="name in assetDraft.missing" :key="name">{{ name }}</span>
      </div>

        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </section>
    </el-dialog>
    <el-drawer v-model="rewriteOpen" title="AI 局部改稿" appendToBody size="min(480px, 94vw)">
      <section v-if="active" class="rewriteDrawer">
        <strong>第 {{ activeIndex + 1 }} 格 · {{ active.from }}–{{ active.to }} 秒</strong>
        <h4>当前版本</h4><p>{{ active.scene || shot.prompt }}</p>
        <p>景别 {{ active.shotSize || '—' }} · 运镜 {{ active.camera || '—' }}</p>
        <p>台词 {{ active.dialogue || '—' }} · 切换 {{ active.cut || '—' }}</p>
        <label>修改要求<textarea v-model="direction" rows="3" placeholder="例如：改为肩后近景" /></label>
        <el-button :disabled="!!busy || !direction.trim()" @click="rewrite">{{ busy === 'rewrite' ? '改稿中…' : '生成改稿' }}</el-button>
        <div v-if="proposal && proposal.id === active.id" class="proposal">
          <h4>改稿建议</h4><p>{{ proposal.fields.scene }}</p>
          <p>景别 {{ proposal.fields.shotSize || '—' }} · 运镜 {{ proposal.fields.camera || '—' }}</p>
          <p>台词 {{ proposal.fields.dialogue || '—' }} · 切换 {{ proposal.fields.cut || '—' }}</p>
          <el-button type="primary" @click="adoptRewrite">采用到本格</el-button>
          <el-button @click="proposal = undefined">放弃</el-button>
        </div>
        <p v-if="errorMessage" role="alert">{{ errorMessage }}</p>
      </section>
    </el-drawer>

  </section>
</template>
<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch, type CSSProperties } from "vue";
import { ElButton, ElDialog, ElDrawer, ElMention, type MentionOption } from "element-plus";
import { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { modelKey, useMediaModels } from "@lum/node-shared/useMediaModels";
import { useTextModel } from "@lum/node-shared/useTextModel";
import { IconMovie, IconPhoto, IconSparkles } from "@tabler/icons-vue";
import saveFile from "@/lib/saveFile";
import boardFrameCard from "./boardFrameCard.vue";
import { useBoardTimelineDraft } from "./boardTimelineDraft";
import { useBoardAgent } from "./boardAgentContext";
import { boardCardNumber, createBoardCardPng } from "./boardCard";
import { isBoardAssetPath, type BoardAsset, type BoardPreviewImageStyle, type BoardShot } from "./boardProject";
import { groupBoardAssetReferences } from "./boardAssetCatalog";
import { mentionedBoardAssetIds } from "./boardScriptSources";
import { readBoardPrompt } from "./boardPromptLayout";
import { boardImageRecords, fixedBoardSegments, parseBoardReply, readBoardSegments, readFrameFields, type BoardFrame, type BoardPace } from "./boardTimelineModel";

const props = defineProps<{ shot: BoardShot; directory: string; ratio: string; stylePrompt: string; assets: BoardAsset[]; mentionAssets: BoardAsset[]; bindAssets:(ids:string[])=>void; persist: () => Promise<void> }>();
const strip = ref<HTMLElement>();
const promptView = ref<"read" | "edit">();
const promptEditor = ref<HTMLElement>();
const composingPrompt = ref(false);
const promptHighlightStyle = ref<CSSProperties>();
const promptHighlightOffset = ref("");
type PromptPart = { text: string; kind?: NonNullable<BoardAsset["kind"]> };

const promptAssetNames = computed(() => {
  const boundIds = new Set(props.shot.refs);
  const names = new Map<string, BoardAsset[]>();
  for (const asset of props.assets) {
    if (!asset.name || asset.name.includes("@")) continue;
    const bound = names.get(asset.name) ?? [];
    if (boundIds.has(asset.id)) bound.push(asset);
    names.set(asset.name, bound);
  }
  return [...names].sort(([first], [second]) => second.length - first.length);
});
function markedPrompt(text: string): PromptPart[] {
  const parts: PromptPart[] = [];
  let start = 0;
  for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1)) {
    const match = promptAssetNames.value.find(([name]) => text.startsWith(name, at + 1));
    if (!match || match[1].length !== 1) continue;
    const end = at + 1 + match[0].length;
    if (at > start) parts.push({ text: text.slice(start, at) });
    parts.push({ text: text.slice(at, end), kind: match[1][0]!.kind ?? "reference" });
    start = end;
  }
  if (start < text.length) parts.push({ text: text.slice(start) });
  return parts;
}
const promptParts = computed(() => markedPrompt(props.shot.prompt));
const hasPromptHighlights = computed(() => promptParts.value.some(part => part.kind !== undefined));
const promptSections = computed(() => readBoardPrompt(props.shot.prompt).map(section => ({
  ...section, lines: section.lines.map(line => ({ ...line, parts: markedPrompt(line.text) })),
})));
const showPromptReader = computed(() => {
  const text = props.shot.prompt.trim();
  return !!text && (promptView.value === "read" ||
    (promptView.value === undefined && (text.length >= 180 || promptSections.value.some(section => section.heading))));
});

function syncPromptScroll(event: Event) {
  const input = event.target;
  if (input instanceof HTMLTextAreaElement) {
    promptHighlightOffset.value = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  }
}
watch(promptEditor, (editor, _, onCleanup) => {
  composingPrompt.value = false;
  const input = editor?.querySelector("textarea");
  if (!input) return;
  const measure = () => {
    const style = getComputedStyle(input);
    promptHighlightStyle.value = {
      insetInlineStart: `${input.clientLeft}px`, insetBlockStart: `${input.clientTop}px`,
      width: `${input.clientWidth}px`, height: `${input.clientHeight}px`, padding: style.padding,
      fontFamily: style.fontFamily, fontSize: style.fontSize, fontStyle: style.fontStyle, fontWeight: style.fontWeight,
      letterSpacing: style.letterSpacing, lineHeight: style.lineHeight, textAlign: style.textAlign as CSSProperties["textAlign"], textIndent: style.textIndent,
      direction: style.direction as CSSProperties["direction"], tabSize: style.tabSize,
    };
    promptHighlightOffset.value = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`;
  };
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(input);
  onCleanup(() => observer.disconnect());
}, { flush: "post" });

async function editPrompt() {
  promptView.value = "edit";
  await nextTick();
  document.getElementById("boardShotPrompt")?.focus();
}
function togglePromptView() {
  if (showPromptReader.value) void editPrompt();
  else promptView.value = "read";
}
const frameOpen = ref(false), editingFrame = ref(false), assistantOpen = ref(false), clearPreviewOpen = ref(false);
const { promptDraft,assetDraft,candidates,proposal,direction } = useBoardTimelineDraft(props.shot);
const intervals = [1, 1.5, 2, 3] as const;
const pace = ref<BoardPace>(props.shot.pace ?? "ai");
const busy = ref("");
const textConfig = ref<{model?: string; followDefaultModel?: boolean}>({});
const textModel = useTextModel(textConfig, computed(() => !!busy.value));
const ai = useNodeAi();
const { imageModels, defaultImageModel } = useMediaModels();
const previewImageStyles = {
  sketch: {
    label: "素描线稿",
    instruction: "绘制一张电影制作使用的黑白石墨铅笔分镜稿。使用细线排线与自然明暗、可信的人物比例和清楚的空间构图，保留纸面质感。画面只用黑白灰表现。",
  },
  realistic: {
    label: "彩色写实质感",
    instruction: "生成一张彩色写实的电影分镜预览，以真实摄影质感呈现。保持清楚的空间构图和可信的人物比例，表现真实光照、色彩、景深、皮肤纹理、服装与环境材质。使用剧本和作品风格提供的合理色调，避免黑白、素描、线稿和手绘效果。",
  },
} satisfies Record<BoardPreviewImageStyle, { label: string; instruction: string }>;
const previewImageStyle = computed<BoardPreviewImageStyle>({
  get: () => props.shot.previewImageStyle ?? "sketch",
  set: style => {
    props.shot.previewImageStyle = style;
    void save();
  },
});
const imageKey = ref("");
const imageModel = computed(() => imageModels.value.find(model => modelKey(model) === imageKey.value));
watch(imageModels, () => {
  if (!imageModel.value) imageKey.value = defaultImageModel.value ? modelKey(defaultImageModel.value) : "";
}, { immediate: true });
const rewriteOpen = ref(false);
const videoPromptLabel = computed(() => props.shot.imagePrompt === undefined ? "分镜提示词" : "视频运动提示词");
const planningPrompt = computed(() => props.shot.prompt.trim() || props.shot.imagePrompt?.trim() || "");
const scriptForAssets = computed(() => [props.shot.prompt, props.shot.imagePrompt, ...props.shot.segments.flatMap(row => [row.scene, row.dialogue])].filter(Boolean).join("\n"));
const matchedAssets = computed(() => props.mentionAssets.filter(asset => assetDraft.value?.ids.includes(asset.id)));
const errorMessage = ref("");
const time = ref(0);
const playing = ref(false);
const endTime = computed(() => props.shot.segments.at(-1)?.to ?? 0);
const matchesDuration = computed(() => endTime.value === props.shot.duration);
const activeIndex = computed(() => {
  const index = props.shot.segments.findIndex(frame => frame.to > time.value);
  return index < 0 ? props.shot.segments.length - 1 : index;
});
const active = computed(() => props.shot.segments[activeIndex.value]);
const boardAgent = useBoardAgent();
function openScopedAgent() {
  boardAgent.open({kind:"shot",id:props.shot.id,label:"故事板 / "+props.shot.name,frameId:active.value?.id});
}
const imageRecordId=ref("");
const imageStatus={pending:"进行中",ready:"已完成",interrupted:"待复查",failed:"失败"};
const activeRecords=computed(()=>active.value ? boardImageRecords(active.value) : []);
const focusedRecord=computed(()=>activeRecords.value.find(record=>record.id===imageRecordId.value));
async function restoreImage() {
  const frame=active.value, path=focusedRecord.value?.path;
  if (!frame || !isBoardAssetPath(path) || frame.imageTaskId || busy.value) return;
  frame.imagePath=path;
  await save();
}
const hasTasks = computed(() => props.shot.segments.some(frame => frame.imageTaskId));
const projectImages = computed(() => props.assets.filter(asset => asset.mimeType.startsWith("image/") && isBoardAssetPath(asset.path)));
const missingImages = computed(() => props.shot.segments.filter(frame => !frame.imagePath));
const newImageCount = computed(() => missingImages.value.filter(frame => !frame.imageTaskId).length);
const batchConfirm = ref(false), stopBatch = ref(false), batchStatus = ref("");
const mentions = computed(() => props.mentionAssets.map(asset => ({
  id: asset.id, value: asset.name,
})));
function selectMention(option: MentionOption) {
  const id = option.id;
  if (id !== props.shot.frames.first && id !== props.shot.frames.last && props.assets.some(asset => asset.id === id) && !props.shot.refs.includes(id)) {
    try {props.bindAssets([id]);}catch(cause){errorMessage.value=String(cause);return;}
    void save();
  }
}
async function saveMentions(text: string) {
  const shot = props.shot;
  const choices = new Map(props.mentionAssets.map(asset => [asset.id, asset]));
  for (const asset of props.assets) if (shot.refs.includes(asset.id)) choices.set(asset.id, asset);
  const mentioned = mentionedBoardAssetIds(text, [...choices.values()]).filter(id => id !== shot.frames.first && id !== shot.frames.last);
  // 保持既有版本绑定，用户明确选取新版时才替换同一视角的旧版。
  const additions=mentioned.filter(id=>{
    const asset=props.mentionAssets.find(a=>a.id===id);
    return asset && !props.assets.some(a=>shot.refs.includes(a.id) && a.name===asset.name);
  });
  try{if(additions.length)props.bindAssets(additions);}catch(cause){errorMessage.value=String(cause);}
  await save();
}

let lifetime = new AbortController();
let animation = 0;
function stop() {
  cancelAnimationFrame(animation);
  playing.value = false;
}
function seek(value: number) {
  stop();
  time.value = value;
}
function selectFrame(id:string) {
  const frame=props.shot.segments.find(row=>row.id===id);
  if (frame) seek(frame.from);
}
function openFrame(id:string, edit=false, recordId="") {
  selectFrame(id);
  imageRecordId.value=recordId;
  editingFrame.value=edit;
  frameOpen.value=true;
}
function stepFrame(delta:number) {
  const next=props.shot.segments[activeIndex.value+delta];
  if(next) seek(next.from);
}
function previewSequence() {
  if (!active.value || !matchesDuration.value) {
    if (hasTasks.value) { errorMessage.value="请先取回进行中的分镜图任务，再调整时间轴。";return; }
    void plan(false,true);
  }
  else if (missingImages.value.length) {
    if (newImageCount.value && !imageModel.value) errorMessage.value="请先选择分镜图片模型，或在「编辑本格」里选用已有图片。";
    else batchConfirm.value=true;
  } else openFrame(active.value.id);
}
async function clearPreview() {
  if (busy.value || hasTasks.value) return;
  stop();
  for (const row of props.shot.segments) delete row.imagePath;
  if (props.shot.video?.cardRefs) props.shot.video.cardRefs = [];
  clearPreviewOpen.value=false;
  batchStatus.value="";
  await save();
}
defineExpose({openFrame});
watch(activeIndex,async()=>{
  await nextTick();
  const track=strip.value, element=track?.children[activeIndex.value];
  if (!track || !element) return;
  const item=element.getBoundingClientRect(), rail=track.getBoundingClientRect();
  if (item.left<rail.left || item.right>rail.right) track.scrollLeft+=item.left-rail.left;
});
function togglePlayback() {
  if (playing.value) return stop();
  const start = performance.now() - (time.value >= endTime.value ? 0 : time.value * 1000);
  playing.value = true;
  function advance(now: number) {
    time.value = Math.min((now - start) / 1000, endTime.value);
    if (time.value >= endTime.value) stop();
    else animation = requestAnimationFrame(advance);
  }
  animation = requestAnimationFrame(advance);
}
function reset() {
  lifetime.abort();
  lifetime = new AbortController();
  seek(0);
  proposal.value = undefined;
  candidates.value = undefined;
  direction.value = "";
  rewriteOpen.value = false;
  assetDraft.value = undefined;
  batchConfirm.value = false;
  stopBatch.value = false;
  batchStatus.value = "";
  busy.value = "";
  errorMessage.value = "";
  pace.value = props.shot.pace ?? "ai";
  promptView.value = undefined;
}
watch([() => props.directory, () => props.shot], reset, { flush: "sync" });
watch(() => props.shot.duration, () => seek(0));
onScopeDispose(() => { lifetime.abort(); stop(); });
async function run(action: string, work: (signal: AbortSignal) => Promise<void>) {
  if (busy.value) return;
  const signal = lifetime.signal;
  stop();
  busy.value = action;
  errorMessage.value = "";
  try { await work(signal); }
  catch (error) { if (!signal.aborted) errorMessage.value = error instanceof Error ? error.message : String(error); }
  finally { if (!signal.aborted) busy.value = ""; }
}
async function save() {
  const signal = lifetime.signal;
  try { await props.persist(); }
  catch (error) { if (!signal.aborted) errorMessage.value = error instanceof Error ? error.message : String(error); }
}
function planBaseline() {
  return JSON.stringify([props.shot.duration, props.shot.prompt, props.shot.imagePrompt, props.shot.segments]);
}
const fieldsInstruction = "每段写 scene（镜头描述，包含人物站位、动作和关键物件）、shotSize（景别）、camera（运镜）、dialogue（按人物逐行写台词）、cut（起始、延续或切换方式）、note（声音、光线或连续性备注）。无台词时留空，保留原有 @素材名。";
async function plan(fillFixed: boolean, fromPreview = false) {
  if (hasTasks.value) return;
  await run("plan", async signal => {
    const shot = props.shot;
    const duration = shot.duration;
    const selectedPace = pace.value;
    const baseline = planBaseline();
    let rows: BoardFrame[];
    if (selectedPace === "ai" || fillFixed) {
      if (!planningPrompt.value) throw new Error("请先填写镜头脚本，再按 AI 节奏拆分");
      const fixed = selectedPace === "ai" ? undefined : fixedBoardSegments(duration, selectedPace, shot.segments);
      const timing = fixed ? "严格使用给定 boundaries 逐格填写，每格保留原始起止秒数。"
        : "先沿用剧本中明确的起止秒数，再按动作转折、运镜和对白安排其余时间段，可以非等长。";
      const reply = await textModel.generate(JSON.stringify({ script: planningPrompt.value, duration, style: props.stylePrompt,
        boundaries: fixed?.map(({ from, to }) => ({ from, to })) }),
        timing + '每段的 from、to 为镜内秒数，覆盖从 0 到 duration 的连续时间，不重叠。' + fieldsInstruction + '只返回 {"segments":[...]} 的 JSON。', undefined, signal);
      signal.throwIfAborted();
      rows = readBoardSegments(reply, duration);
      if (fixed && (rows.length !== fixed.length || rows.some((row, index) => row.from !== fixed[index]?.from || row.to !== fixed[index]?.to))) {
        throw new Error("模型修改了固定时间边界，请重试");
      }
    } else {
      rows = fixedBoardSegments(duration, selectedPace, shot.segments);
    }
    candidates.value = { rows, pace: selectedPace, baseline, duration, fromPreview };
  });
}
async function adoptPlan() {
  const draft = candidates.value;
  if (!draft) return;
  if (hasTasks.value || planBaseline() !== draft.baseline) {
    errorMessage.value = "镜头已变化，请重新拆分";
    return;
  }
  const video = props.shot.video;
  if (video?.cardRefs) {
    const retained = new Set(draft.rows.filter(row => isBoardAssetPath(row.imagePath)).map(row => row.id));
    video.cardRefs = video.cardRefs.filter(id => retained.has(id));
  }
  props.shot.segments = draft.rows;
  props.shot.pace = draft.pace;
  candidates.value = undefined;
  proposal.value = undefined;
  seek(0);
  await save();
  if (draft.fromPreview) previewSequence();
}
function writingBaseline() {
  return JSON.stringify([planBaseline(),props.ratio,props.stylePrompt,props.shot.refs,matchedNames()]);
}
function matchedNames() {
  return props.assets.filter(item=>props.shot.refs.includes(item.id)).map(item=>item.name);
}
async function writePrompt() {
  await run("prompt",async signal=>{
    const baseline=writingBaseline();
    const text=await textModel.generate(JSON.stringify({
      script:planningPrompt.value, duration:props.shot.duration,ratio:props.ratio,style:props.stylePrompt,
      segments:props.shot.segments.map(({from,to,scene,shotSize,camera,dialogue,cut,note})=>({from,to,scene,shotSize,camera,dialogue,cut,note})),
      references:matchedNames(),
    }),"将剧本整理为可直接使用的中文视频运动提示词。按时间顺序写起止秒数、景别、人物动作、运镜与切换，保留原有时间边界、台词和 @素材名。连续覆盖总时长，仅输出提示词。",undefined,signal);
    signal.throwIfAborted();
    if (baseline!==writingBaseline()) throw new Error("分镜已修改，请重新生成提示词。");
    if (!text.trim()) throw new Error("文本模型没有返回提示词。");
    promptDraft.value={baseline,text:text.trim()};
  });
}
async function applyPrompt() {
  const draft=promptDraft.value;
  if (!draft) return;
  if (draft.baseline!==writingBaseline()) { errorMessage.value="分镜已修改，请重新生成提示词。";return; }
  props.shot.prompt=draft.text.trim();
  promptDraft.value=undefined;
  await saveMentions(props.shot.prompt);
  assistantOpen.value=false;
}
async function rewrite() {
  await run("rewrite", async signal => {
    const frame = active.value;
    if (!frame) return;
    const baseline = JSON.stringify(frame);
    const reply = await textModel.generate(JSON.stringify({
      script: planningPrompt.value, style: props.stylePrompt, frame, instruction: direction.value,
    }), "仅修改输入 frame 的内容，保持该段时间和其他分镜不变。" + fieldsInstruction + "只返回包含上述字段的单个 JSON 对象。", undefined, signal);
    signal.throwIfAborted();
    proposal.value = { id: frame.id, fields: readFrameFields(parseBoardReply(reply)), baseline };
  });
}
async function adoptRewrite() {
  const frame = active.value;
  const draft = proposal.value;
  if (!frame || !draft || frame.id !== draft.id) return;
  if (JSON.stringify(frame) !== draft.baseline) {
    errorMessage.value = "本格已有新修改，请重新生成建议";
    return;
  }
  Object.assign(frame, draft.fields);
  proposal.value = undefined;
  rewriteOpen.value = false;
  await save();
}
function assetsBaseline() {
  return JSON.stringify([scriptForAssets.value, props.mentionAssets.map(asset => [asset.id, asset.name, asset.kind])]);
}
async function extractAssets() {
  await run("assets", async signal => {
    const baseline = assetsBaseline();
    const catalog = props.mentionAssets.map(({ id, name, kind }) => ({ id, name, kind }));
    const reply = await textModel.generate(JSON.stringify({ script: scriptForAssets.value, catalog }),
      '从脚本中找出实际出场的角色、场景、道具。匹配已有资产时只返回 catalog 中的 id，未匹配的只列待创建名称，不扩写剧情。只输出 {"matched":["资产id"],"missing":["资产名称"]}，没有时返回空数组。', undefined, signal);
    signal.throwIfAborted();
    const raw = parseBoardReply(reply);
    if (!raw || typeof raw !== "object" || !("matched" in raw) || !Array.isArray(raw.matched)
      || !raw.matched.every(id => catalog.some(asset => asset.id === id))
      || !("missing" in raw) || !Array.isArray(raw.missing)
      || !raw.missing.every(name => typeof name === "string" && name.trim().length > 0)) {
      throw new Error("模型返回了无效的资产名称或 ID，请重新提取");
    }
    if (baseline !== assetsBaseline()) throw new Error("脚本或项目资产已变化，请重新提取");
    const ids = [...new Set<string>(raw.matched)];
    assetDraft.value = { ids, selected: [...ids], missing: [...new Set<string>(raw.missing.map(name => name.trim()))], baseline };
  });
}
async function adoptAssets() {
  const draft = assetDraft.value;
  if (!draft) return;
  if (draft.baseline !== assetsBaseline()) {
    errorMessage.value = "脚本或项目资产已变化，请重新提取";
    return;
  }
  const ids=draft.selected.filter(id=>id!==props.shot.frames.first && id!==props.shot.frames.last);
  try{props.bindAssets(ids);}catch(cause){errorMessage.value=String(cause);return;}
  await save();
}
async function downloadCard(frame: BoardFrame, index: number) {
  await run("export", async signal => {
    const directory = props.directory;
    const snapshot = { ...frame };
    await saveFile(() => createBoardCardPng(directory, snapshot, index, signal), boardCardNumber(index) + "-分镜卡.png");
  });
}
async function makeImage(frame: BoardFrame) {
  await run("image", signal => generateFrameImage(frame, previewImageStyle.value, signal));
}
async function useProjectImage(frame: BoardFrame, path: string) {
  if (busy.value || frame.imageTaskId || !projectImages.value.some(asset => asset.path === path)) return;
  frame.imagePath = path;
  batchStatus.value = "";
  await save();
}
async function makeBatch() {
  batchConfirm.value = false;
  await run("batch", async signal => {
    const rows = [...missingImages.value];
    const model = imageKey.value, duration = props.shot.duration, style = previewImageStyle.value;
    stopBatch.value = false;
    let completed = 0;
    for (const frame of rows) {
      signal.throwIfAborted();
      if (stopBatch.value) break;
      if (props.shot.duration !== duration || imageKey.value !== model || previewImageStyle.value !== style || !props.shot.segments.includes(frame)) {
        batchStatus.value = "镜头、模型或出图风格已变化，已停止后续出图";
        return;
      }
      if (frame.imagePath) continue;
      const index = props.shot.segments.indexOf(frame) + 1;
      batchStatus.value = `正在${frame.imageTaskId ? '取回' : '生成'}第 ${index} 格 · 本次完成 ${completed}/${rows.length}`;
      try { await generateFrameImage(frame, style, signal); }
      catch (cause) {
        signal.throwIfAborted();
        batchStatus.value = `第 ${index} 格未完成，已停止后续出图。本次完成 ${completed}/${rows.length} 格。`;
        throw cause;
      }
      completed++;
    }
    signal.throwIfAborted();
    if (missingImages.value.length) {
      batchStatus.value = `已停止后续出图 · 本次完成 ${completed} 格，剩余 ${missingImages.value.length} 格待配图`;
    } else {
      batchStatus.value = `整条预览已就绪 · 共 ${props.shot.segments.length} 格`;
      if (matchesDuration.value) { seek(0); togglePlayback(); }
    }
  });
}
async function generateFrameImage(frame: BoardFrame, style: BoardPreviewImageStyle, signal: AbortSignal) {
  const { directory, persist, shot } = props;
  const model = imageModel.value;
  const resumeId = frame.imageTaskId;
  const taskId = resumeId ?? crypto.randomUUID();
  // Agent 编辑分镜时会保留任务 ID，但可能替换时间段对象。
  const pendingFrame = () => shot.segments.find(row => row.id === frame.id && row.imageTaskId === taskId);
  let terminal = false;
  const options = { taskId, onStatus: (status: { state?: string; resumable?: boolean; result?: {code: number} }) => {
    terminal = !!status.result && !(status.state === "interrupted" && status.resumable);
  } };
  try {
    const result = resumeId
      ? await ai.resumeMedia(directory, resumeId, signal, options)
      : await submit();
    signal.throwIfAborted();
    const image = result.find(file => file.mediaType === "image" && isBoardAssetPath(file.path));
    if (!image) throw new Error("模型没有返回工作区图片");
    const live = pendingFrame();
    if (!live) return;
    live.imageResult={id:taskId,at:new Date().toISOString(),state:"ready",path:image.path};
    live.imagePath = image.path;
    delete live.imageTaskId;
    await persist();
  } catch (error) {
    const live = pendingFrame();
    if (!signal.aborted && live) {
      const failed=terminal || !!(error as {mediaTaskRejected?: boolean})?.mediaTaskRejected;
      live.imageResult={id:taskId,at:new Date().toISOString(),state:failed ? "failed" : "interrupted",message:error instanceof Error ? error.message : String(error)};
      if (failed) delete live.imageTaskId;
      await persist();
    }
    throw error;
  }
  async function submit() {
    if (!model) throw new Error("请先选择图片模型");
    const stillPrompt = shot.imagePrompt?.trim();
    if (!frame.scene.trim() && !stillPrompt) throw new Error("请填写本格镜头描述，或先使用 AI 按间隔填格");
    const selected = shot.refs.map(id => props.assets.find(asset => asset.id === id));
    if (selected.some(asset => !asset)) throw new Error("参考素材已失效，请重新选择");
    const refs = groupBoardAssetReferences(selected.filter((asset): asset is BoardAsset => !!asset && asset.mimeType.startsWith("image/")));
    if (refs.length > 64 || (model.mode?.length && !model.mode.some(mode => {
      if (mode === "text") return !refs.length;
      if (mode === "singleImage") return refs.length === 1;
      if (mode === "multiReference") return refs.length > 0;
      return (Array.isArray(mode) ? mode : [mode]).some(rule => /^imageReference:\d+$/.test(rule) && refs.length > 0 && refs.length <= Number(rule.split(":")[1]));
    }))) throw new Error("所选图片模型不支持当前参考图数量，请调整素材或模型");
    const ratio = props.ratio;
    if (model.imageRatios?.length && !model.imageRatios.includes(ratio)) throw new Error("图片模型不支持当前画幅，请调整画幅或模型");
    const prompt = [
      previewImageStyles[style].instruction,
      "本次选定的分镜图风格决定成图的表现形式。剧本、全片风格和参考素材用于确定情节、站位、镜头、场景和造型，采用与所选风格兼容的细节。",
      "仅生成一张占满画幅的镜头画面，卡片标题、说明、台词和边框由 Lum 排版。画面内不要加字幕、说明文字、构图辅助线或水印。",
      props.stylePrompt && `全片的场景与造型参考：${props.stylePrompt}`,
      stillPrompt && `分镜图提示词：${stillPrompt}`,
      shot.imagePrompt === undefined && shot.prompt && `镜头剧本上下文：${shot.prompt}`,
      frame.scene && `只表现本格 ${frame.from}–${frame.to} 秒的画面：${frame.scene}`,
      frame.shotSize, frame.camera, frame.note,
      ...refs.map(({ names }, index) => `参考图 ${index + 1}：${names.map(name => "@" + name).join("、")}`),
    ].filter(Boolean).join("\n");
    const request = { directory, providerId: model.providerId, modelId: model.modelId, prompt, ratio,
      outputDirectory: "assets/storyboard", images: refs.map(({ asset: { path, mimeType } }) => ({ path, mimeType })) };
    const previousResult=frame.imageResult;
    const previousHistory=frame.imageHistory;
    frame.imageHistory=boardImageRecords(frame);
    frame.imageTaskId = taskId;
    frame.imageResult={id:taskId,at:new Date().toISOString(),state:"pending"};
    try {
      await persist();
      signal.throwIfAborted();
    } catch (error) {
      const live = pendingFrame();
      if (live) {
        delete live.imageTaskId;
        live.imageResult=previousResult;
        live.imageHistory=previousHistory;
        // 此时还未发出生图请求，撤回已经保存的待恢复记录。
        if (signal.aborted) await persist();
      }
      throw error;
    }
    return ai.generateImage(request, signal, options);
  }
}
</script>

<style scoped lang="scss">
.boardTimeline {
  display:grid;min-width:0;color:var(--lum-text);font-size:13px;
  h3,p { margin:0; } h3 {font-size:14px;font-weight:650;}
  button,select {color:inherit;background:var(--lum-glass-input);font:inherit;font-size:12px;border:1px solid var(--lum-line);border-radius:6px;padding:5px 8px;cursor:pointer;}
  button:disabled {cursor:default;opacity:.5;} button:focus-visible {outline:2px solid var(--lum-link);outline-offset:2px;}
  button:hover:enabled {border-color:var(--lum-link);}
  .previewZone {position:relative;padding:12px 14px 10px;}
  .batchProgress {display:grid;gap:5px;padding:7px 10px;background:var(--lum-glass);border:1px solid var(--lum-line);border-radius:6px;}
  .batchProgress progress {width:100%;height:5px;accent-color:var(--board-mark);}
  .previewHeading,.promptHeading,.transport,.timelineTools,.previewActions,.referenceActions {display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
  .previewHeading,.promptHeading {justify-content:space-between;margin-bottom:9px;} .previewHeading span,.transport output,.batchStatus {color:var(--lum-muted);font-size:11px;font-variant-numeric:tabular-nums;}
  .filmstrip {display:flex;gap:9px;align-items:stretch;min-width:0;overflow-x:auto;padding:2px 2px 8px;scrollbar-width:thin;scrollbar-color:var(--lum-faint) transparent;}
  .filmstrip button {display:flex;flex:0 0 clamp(265px,45%,460px);padding:0;background:#252a30;border:1px solid #3e4248;border-radius:7px;text-align:left;overflow:hidden;}
  .filmstrip button[aria-pressed=true] {border-color:var(--board-mark,var(--lum-accent));box-shadow:0 0 0 1px var(--board-mark,var(--lum-accent));}
  .emptyStrip {min-height:clamp(160px,22vh,250px);display:grid;align-content:center;justify-items:center;gap:10px;border:1px dashed var(--lum-line);border-radius:8px;color:var(--lum-muted);background:var(--lum-glass-panel);}
  .transport {padding-top:6px;} .transport input {flex:1;min-width:45px;accent-color:var(--lum-link);} .batchStatus {margin:6px 0 0;}
  .editGrid {display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr);border-top:1px solid var(--lum-glass-line);align-items:start;}
  .promptBox,.settingsBox {display:grid;min-width:0;gap:10px;padding:14px;}
  .settingsBox {border-left:1px solid var(--lum-glass-line);align-self:stretch;align-content:start;}
  .promptHeading {margin:0;} .promptHeading button,.previewAction {display:inline-flex;align-items:center;gap:3px;}
  .promptActions {display:flex;gap:5px;flex-wrap:wrap;}
  .imagePromptDetails {
    min-width:0;padding:8px 10px;border:1px solid var(--lum-line);border-radius:6px;
    summary {cursor:pointer;font-size:13px;font-weight:650;}
    &[open] summary {margin-bottom:8px;}
    :deep(.el-mention) {width:100%;}
  }
  .promptReader {
    display:grid;align-content:start;gap:10px;max-height:clamp(175px,42vh,410px);overflow:auto;scrollbar-width:thin;
    padding:10px 11px;background:var(--lum-glass-input);border:1px solid var(--lum-line);border-radius:6px;
    &:focus-visible {outline:2px solid var(--lum-link);outline-offset:2px;}
    .promptSection {min-width:0;}
    .promptSection + .promptSection {padding-top:8px;border-top:1px solid var(--lum-line);}
    h4 {margin:0 0 5px;font-size:13px;color:var(--lum-link);font-variant-numeric:tabular-nums;}
    .promptLine {white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.65;}
    .promptLine + .promptLine {margin-top:4px;}
    strong {margin-inline-end:4px;font-weight:650;}
  }
  .promptBox :deep(.el-textarea__inner) {background:var(--lum-glass-input);color:var(--lum-text);padding:9px 11px;font-size:13px;line-height:1.6;}
  .promptEditor {
    position:relative;isolation:isolate;min-width:0;border-radius:var(--lum-control-radius,6px);
    background:var(--lum-glass-input);
    :deep(.el-mention) {position:relative;width:100%;}
    :deep(.el-textarea__inner) {background:transparent;white-space:pre-wrap;overflow-wrap:break-word;}
    .promptHighlightLayer {
      position:absolute;inset:0;box-sizing:border-box;overflow:hidden;pointer-events:none;user-select:none;
      color:transparent;white-space:pre-wrap;overflow-wrap:break-word;
      .promptReference {color:transparent;}
    }
  }
  .promptReference {
    --referenceAccent:var(--lum-muted);
    &[data-kind="character"] {--referenceAccent:#20b56e;}
    &[data-kind="scene"] {--referenceAccent:#3b9ff1;}
    &[data-kind="prop"] {--referenceAccent:#e5b638;}
    color:var(--lum-text);background:color-mix(in srgb,var(--referenceAccent) 25%,transparent);
    box-shadow:inset 0 -1px var(--referenceAccent);border-radius:3px;
    -webkit-box-decoration-break:clone;box-decoration-break:clone;
  }
  @media (forced-colors:active) {
    .promptEditor .promptHighlightLayer {display:none;}
    .promptReader .promptReference {text-decoration:underline;}
  }
  .referenceActions {font-size:12px;color:var(--lum-muted);} .referenceActions :deep(button) {font:inherit;color:var(--lum-text);background:var(--lum-input);border:1px solid var(--lum-line);border-radius:5px;padding:4px 7px;cursor:pointer;}
  .timelineTools,.imageSelect {font-size:12px;color:var(--lum-muted);}
  .imageSettings {display:flex;align-items:end;flex-wrap:wrap;gap:7px;}
  .imageSelect {display:grid;gap:3px;min-width:0;}
  .imageSelect:first-child {flex:2 1 180px;}
  .imageSelect:last-child {flex:1 1 105px;}
  .imageSelect select {width:100%;max-width:100%;}
  .previewAction {background:var(--lum-accent-soft);font-weight:650;}
  .errorMessage {padding:5px 14px 12px;color:var(--el-color-danger);}
  @container storyWork (max-width:1080px) { .editGrid {grid-template-columns:minmax(0,1fr);} .settingsBox {border-left:0;border-top:1px solid var(--lum-glass-line);} .promptBox,.settingsBox{padding:10px;} }
}
.candidateList,.writerPanel,.frameDetail,.rewriteDrawer {display:grid;gap:10px;color:var(--lum-text);min-width:0;}
.candidateList {max-height:58vh;overflow:auto;} .candidateList p {display:grid;gap:4px;margin:0;padding:7px;border-bottom:1px solid var(--lum-line);}
.frameDetail {max-height:72vh;overflow:auto;overscroll-behavior:contain;} .frameToolbar {display:flex;align-items:center;gap:5px;flex-wrap:wrap;position:sticky;top:0;z-index:1;background:var(--lum-surface);padding:5px;}
.frameToolbar .el-button,.writerActions .el-button {margin:0;} .writerActions,.imageTools,.writerPanel .assetMatches {display:flex;align-items:center;gap:7px;flex-wrap:wrap;}
.writerPanel label,.frameEditor label,.rewriteDrawer label {display:grid;gap:5px;}
.frameEditor {display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;padding:12px;margin:0 0 8px;border:1px solid var(--lum-line);border-radius:8px;}
.frameEditor .wideField {grid-column:1/-1;} .frameEditor label,.writerPanel .assetMatches {font-size:12px;}
.frameEditor input,.frameEditor textarea,.writerPanel textarea,.rewriteDrawer textarea,.writerPanel select,.imageTools select,.imageTools button {box-sizing:border-box;min-width:0;max-width:100%;color:var(--lum-text);background:var(--lum-input);font:inherit;border:1px solid var(--lum-line);border-radius:6px;padding:5px 9px;}
.frameDetail p[role="alert"],.writerPanel p[role="alert"] {color:var(--el-color-danger);}
</style>
