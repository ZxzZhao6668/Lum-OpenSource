<template>
  <el-dialog v-model="visible" title="宫格分镜图" appendToBody alignCenter width="min(1320px, 96vw)" :closeOnClickModal="false" :closeOnPressEscape="!zoomUrl">
    <div v-if="shot && settings && beat" class="gridDialog">
      <div class="gridToolbar">
        <label>统一取帧间隔
          <select v-model="intervalChoice" :disabled="editingBlocked || jobs.size > 0 || analyses.size > 0 || !!batch" :title="jobs.size || analyses.size ? '处理期间可单独调整其他镜头的取帧方式' : undefined">
            <option value="ai">AI 分析分镜</option>
            <option v-for="interval in gridIntervals" :key="interval" :value="interval">每 {{ interval }} 秒一帧</option>
          </select>
        </label>
        <label>当前镜头
          <select v-model="selectedId" :disabled="confirming">
            <option v-for="(item, index) in shots" :key="item.id" :value="item.id">{{ shotLabel(index) }} · {{ item.duration }} 秒{{ shotPlanLabel(item) }}</option>
          </select>
        </label>
        <label>本镜取帧方式
          <select :value="settings.timing ?? settings.interval ?? ''" :disabled="editingBlocked" @change="setShotInterval">
            <option v-if="settings.timing === 'segments' || settings.beats.some(item => item.action)" value="segments">按分镜时间段</option>
            <option value="">{{ aiMode && !normalized.shots[shot.id] ? '由 AI 判断' : '沿用统一间隔' }}</option>
            <option v-for="interval in gridIntervals" :key="interval" :value="interval">每 {{ interval }} 秒一帧</option>
          </select>
        </label>
        <label>生成方式
          <select v-model="continuous" :disabled="editingBlocked">
            <option :value="true">连戏生成</option>
            <option :value="false">独立生成</option>
          </select>
        </label>
        <label v-if="continuous">机位控制
          <select v-model="camera" :disabled="editingBlocked">
            <option value="auto">自动识别</option>
            <option value="locked">锁定机位</option>
            <option value="moving">跟随运镜</option>
          </select>
        </label>
        <label class="gridModel">生图模型
          <select :value="draft.imageModel" :disabled="editingBlocked || modelsLoading" :title="imageOptions.label" @change="setImageModel">
            <option value="auto">{{ modelsLoading ? '正在读取模型…' : defaultImageModel ? '默认 · ' + defaultImageModel.label : '暂无默认图片模型' }}</option>
            <option v-if="draft.imageModel !== 'auto' && !imageOptions.selected" :value="draft.imageModel" disabled>已选模型不可用，请重选</option>
            <optgroup v-for="group in imageGroups" :key="group.id" :label="group.label">
              <option v-for="item in group.models" :key="modelKey(item)" :value="modelKey(item)">{{ group.label }} · {{ item.label }}</option>
            </optgroup>
          </select>
        </label>
        <label class="gridSize">分辨率
          <input v-if="imageOptions.customSize" v-model.trim="customSize" maxlength="64" placeholder="模型默认" :disabled="editingBlocked || modelsLoading" />
          <select v-else v-model="draft.imageSize" :disabled="editingBlocked || modelsLoading || !imageOptions.sizes.length && draft.imageSize === 'auto'">
            <option value="auto">{{ imageOptions.defaultSize ? '默认（' + imageOptions.defaultSize + '）' : '模型默认' }}</option>
            <option v-if="imageOptions.invalidSize" :value="draft.imageSize" disabled>请重选分辨率</option>
            <option v-for="size in imageOptions.sizes" :key="size" :value="size">{{ size }}</option>
          </select>
        </label>
        <div class="gridStats">
          <div role="status">
            <span v-if="jobs.size + analyses.size">{{ jobs.size + analyses.size }} 镜处理中 · </span>
            <template v-if="awaitingPlan">本镜张数待分析</template>
            <template v-else>本镜需 <strong>{{ frames.length }}</strong> 张 · {{ continuous ? '已连戏' : '已出图' }} {{ completedCount }}/{{ frames.length }}</template>
          </div>
          <progress v-if="frames.length" :value="completedCount" :max="frames.length" :aria-label="continuous ? '本镜连戏进度' : '本镜出图进度'" />
        </div>
      </div>

      <div v-if="aiMode" class="analysisBar">
        <template v-if="batch">
          <div role="status">正在分析第 {{ batch.index + 1 }} 镜 · 已完成 {{ batch.done }}/{{ batch.total }} 镜 · 共需 {{ batch.frames }} 张</div>
          <progress :max="batch.total" :value="batch.done" aria-label="批量分析进度" />
          <el-button size="small" :disabled="batch.stopping" @click="stopAnalysis">{{ batch.stopping ? '正在停止…' : '停止分析' }}</el-button>
        </template>
        <template v-else>
          <div role="status">
            <strong v-if="plannedCount">已分镜 {{ plannedCount }}/{{ shots.length }} 镜 · 共需 {{ plannedFrames }} 张</strong>
            <span>{{ analyzing ? '正在判断关键画面和张数…' : analysisHint }}</span>
          </div>
          <el-button v-if="shots.length > 1" size="small" :disabled="!eligible.length || !allowGenerate || busy || confirming || analyses.size > 0"
            title="只分析有可用文本且未单独设置的镜头" @click="analyzeRemaining">批量分析（{{ eligible.length }} 镜）</el-button>
          <el-button v-if="analyzing" size="small" @click="analyses.get(shot.id)?.abort()">取消分析</el-button>
          <el-button v-else type="primary" size="small" :disabled="editingBlocked || !canAnalyze || !allowGenerate" @click="analyzeShot">
            {{ settings.timing === 'segments' ? '重新分析本镜' : '分析本镜' }}
          </el-button>
        </template>
      </div>

      <div class="gridLayout">
        <section class="cuePane" aria-label="机位和切换设置">
          <div class="sectionTitle">
            <h3>{{ shotTitle }}</h3>
            <el-button v-if="analyzing && !aiMode" size="small" text @click="analyses.get(shot.id)?.abort()">取消分析</el-button>
            <el-button v-else-if="suggestions.has(shot.id)" size="small" text :disabled="editingBlocked" @click="discardSuggestion">放弃草稿</el-button>
            <el-button v-if="!aiMode" type="primary" size="small" :loading="analyzing" :disabled="editingBlocked || !canAnalyze || !allowGenerate"
              title="按本镜视频运动提示词拆分画面时段" @click="analyzeShot">AI 分镜</el-button>
          </div>
          <div v-if="needsReview(shot)" class="gridError" role="alert">
            原稿已变更，请重新分析或核对当前画面。
            <el-button size="small" :disabled="editingBlocked" @click="settings.analysisSource = analysisSource(shot)">已核对，沿用分镜</el-button>
          </div>
          <p v-if="shot.description" class="shotDescription">{{ shot.description }}</p>
          <p v-if="suggestions.has(shot.id)" class="gridHelp" role="status">本镜草稿 · {{ frames.length }} 张。可调整时段与动作，核对后保存。</p>
          <div class="sectionTitle cueTitle"><h3>画面时段与切换点</h3></div>
          <div class="cueTabs" aria-label="选择画面时段">
            <button v-for="(item, index) in settings.beats" :key="index" type="button" :aria-pressed="index === cueIndex"
              @click="selectCue(index)">{{ frameTime(item.time, settings.beats[index + 1]?.time ?? gridShotDuration(shot)) }} · {{ gridViewLabel(item.view) }}</button>
          </div>
          <div class="cueActions">
            <el-button size="small" :disabled="!canAddCut || editingBlocked" @click="addCut(false)">添加切换点</el-button>
            <el-button v-if="settings.beats.length === 1" size="small" :disabled="!canAddCut || editingBlocked" @click="addCut(true)">设置正反打</el-button>
            <el-button v-if="cueIndex > 0" size="small" text type="danger" :disabled="editingBlocked" @click="removeCut">移除时段起点</el-button>
          </div>
          <fieldset class="cueEditor" :disabled="editingBlocked">
            <legend>{{ cueIndex === 0 ? '起始画面' : `${beat.time} 秒起的画面` }}</legend>
            <label v-if="cueIndex > 0">时段起点（秒）
              <input :key="beat.time" type="number" min="0.1" :max="maxCutTime / 10" step="0.1" :value="beat.time" @change="setCueTime" />
            </label>
            <label>画面视角
              <select v-model="beat.view">
                <option v-for="view in views" :key="view" :value="view">{{ gridViewLabel(view) }}</option>
              </select>
            </label>
            <label v-if="cueIndex > 0">切换方式
              <select v-model="beat.transition">
                <option value="continue">{{ gridTransitionLabel('continue') }}</option>
                <option value="cut">{{ gridTransitionLabel('cut') }}</option>
                <option value="dissolve">{{ gridTransitionLabel('dissolve') }}</option>
              </select>
            </label>
            <label v-for="field in cueFields" :key="field.key">{{ field.label }}
              <input v-model="beat[field.key]" :placeholder="scriptValue(field.key)" :maxlength="field.limit" />
            </label>
            <label class="actionField">画面动作
              <textarea v-model="beat.action" placeholder="补充本段的动作或表情" rows="3" maxlength="1000" />
            </label>
          </fieldset>
          <p v-if="cueError" class="gridError" role="alert">{{ cueError }}</p>
          <p class="gridHelp">景别和运镜留空时沿用分镜脚本。切换点会单独起一格。</p>
        </section>

        <section ref="previewPane" class="previewPane" aria-label="本镜宫格预览">
          <div class="sectionTitle previewTitle">
            <h3>本镜宫格</h3>
            <span v-if="continuous && !awaitingPlan" class="chainGuide">先确认首格定场，后续逐格参考本格资产、首格和上一格。</span>
            <el-button v-if="!awaitingPlan" size="small" :loading="exporting" :disabled="!pageReady" @click="exportSheets">{{ pageCount > 1 ? '导出本页 PNG' : '导出标注宫格 PNG' }}</el-button>
          </div>
          <p v-if="exportError" class="gridError" role="alert">{{ exportError }}</p>
          <div v-if="awaitingPlan" class="planPlaceholder">
            <h3>{{ analyzing ? '正在拆分关键画面…' : '按画面变化决定张数' }}</h3>
            <p>静止画面可只用一张，动作转折、运镜和切换处按需增加。</p>
            <p>分析后在这里核对每张图的时间、构图和动作。</p>
          </div>
          <div v-else class="frameGrid">
            <article v-for="({ frame, details }, index) in pageDetails" :key="frame.key" class="frameCard" :class="{ anchorCard: continuous && frame.from === 0 }">
              <div class="frameImage">
                <template v-if="pictures[frame.key]?.url">
                  <img :src="pictures[frame.key].url" :alt="`${shotTitle}第 ${page * pageSize + index + 1} 格`" />
                  <button class="zoomFrame" type="button" :aria-label="`放大第 ${page * pageSize + index + 1} 格`" @click="zoomKey = frame.key">放大</button>
                </template>
                <span v-else>{{ framePlaceholder(frame) }}</span>
                <span v-if="pictures[frame.key]?.url && (chain[frame.key]?.issue || chain[frame.key]?.pending)" class="frameBadge">{{ chain[frame.key]?.issue || '处理中' }} · 旧图</span>
                <span v-else-if="continuous && frame.from === 0" class="frameBadge">{{ firstConfirmed ? '首格已确认' : '首格定场' }}</span>
                <span v-else-if="continuous && frameStatus(frame) === 'ready'" class="frameBadge">{{ page * pageSize + index < linkedCount ? '已连戏' : '已有图片 · 待连戏' }}</span>
              </div>
              <div class="frameInfo">
                <div class="frameLine">
                  <strong>{{ frameTime(frame.from, frame.to) }}</strong>
                  <span>{{ frame.duration }} 秒</span>
                  <el-button v-if="frameStatus(frame) === 'ready'" size="small" class="retakeFrame" :icon="IconRefresh"
                    :aria-label="`重新生成第 ${page * pageSize + index + 1} 格`"
                    :disabled="chainBlocked" @click="request([frame], true, true)">重新生成</el-button>
                </div>
                <div class="frameLine"><span>{{ gridViewLabel(frame.view) }}</span><span>{{ gridTransitionLabel(frame.transition) }}</span></div>
                <dl v-if="details.shotSize || details.camera || details.movement || details.focalLength || details.aperture || details.action" class="frameDetails">
                  <template v-for="field in cueFields" :key="field.key">
                    <template v-if="details[field.key]"><dt>{{ field.label }}</dt><dd>{{ details[field.key] }}</dd></template>
                  </template>
                  <template v-if="details.action"><dt>动作</dt><dd>{{ details.action }}</dd></template>
                </dl>
              </div>
            </article>
          </div>
          <nav v-if="pageCount > 1" class="gridPagination" aria-label="宫格预览分页">
            <el-button size="small" :disabled="page === 0" @click="goToPage(page - 1)">上一页</el-button>
            <span>{{ page + 1 }} / {{ pageCount }}</span>
            <el-button size="small" :disabled="page >= pageCount - 1" @click="goToPage(page + 1)">下一页</el-button>
          </nav>
        </section>
      </div>
    </div>
    <p v-else>请先在镜头表中添加镜头。</p>

    <template #footer>
      <div class="gridFooter">
        <span v-if="progress" class="gridHelp" role="status">{{ progress }} · 可切换镜头或关闭窗口，连戏会在后台继续。</span>
        <span v-else-if="busy" class="gridHelp" role="status">正在处理分镜图任务…</span>
        <span v-else-if="analyzing" class="gridHelp" role="status">正在分析本镜，可切换镜头或关窗。完成后请核对草稿。</span>
        <span v-else-if="awaitingPlan" class="gridHelp">分析只生成可编辑的分镜草稿，确认后再生图。</span>
        <span v-else-if="!hasFrameContent && frames.length" class="gridHelp">请补充视频运动提示词，或用镜头描述做 AI 分析并填写各格动作。</span>
        <span v-else-if="continuous" class="gridHelp" role="status">{{ chainHint }}</span>
        <span v-else-if="allPendingFrames.length > gridBatchLimit" class="gridHelp">单次最多 {{ gridBatchLimit }} 帧，请按镜头或逐页处理。</span>
        <div class="gridFooterActions">
          <template v-if="progress">
            <el-button type="danger" plain title="只停止本镜后续画格，已提交的任务会继续" @click="emit('stop', selectedId)">停止本镜后续</el-button>
            <el-button type="primary" @click="emit('background')">后台继续</el-button>
          </template>
          <el-button v-else-if="analyzing" type="primary" @click="emit('background')">后台继续</el-button>
          <template v-else>
            <el-button :disabled="editingBlocked || !dirty" @click="save">保存设置</el-button>
            <template v-if="awaitingPlan">
              <el-button v-if="batch" type="primary" @click="emit('background')">后台继续</el-button>
            </template>
            <template v-else-if="continuous">
              <el-button v-if="firstReady && frames.length > 1 && readyCount === frames.length" :disabled="chainBlocked"
                @click="request([first], true, true, true)">重新生成本镜</el-button>
              <el-button v-if="firstReady && !firstConfirmed && page > 0" @click="goToPage(0)">返回首格</el-button>
              <el-button v-else-if="firstReady && !firstConfirmed" type="primary" :disabled="!canConfirm" @click="confirmFirst">确认首格</el-button>
              <template v-else-if="upcoming.length">
                <el-button :disabled="chainBlocked || alreadyCreated" @click="request(upcoming.slice(0, 1), false)">仅创建{{ firstConfirmed ? '下一格' : '首格' }}节点</el-button>
                <el-button type="primary" :disabled="chainBlocked" @click="request(upcoming, true)">{{ firstConfirmed ? `依次${readyCount === frames.length ? '重新生成' : '生成'}${moreBatches ? '本批' : '剩余'}（${upcoming.length}）` : '生成首格' }}</el-button>
              </template>
            </template>
            <template v-else>
              <el-button v-if="uncreatedFrames.length" :disabled="editingBlocked || !allowGenerate || !hasFrameContent" @click="request(uncreatedFrames, false)">仅创建{{ creatingPage ? '本页' : '本镜' }}节点（{{ uncreatedFrames.length }}）</el-button>
              <el-button v-if="pendingFrames.length" :disabled="editingBlocked || !allowGenerate || !hasFrameContent" @click="request(pendingFrames, true)">生成{{ generatingPage ? '本页' : '本镜' }}（{{ pendingFrames.length }}）</el-button>
              <el-button v-else-if="frames.length" :disabled="chainBlocked" @click="request(retakeFrames, true, true, true)">重新生成{{ frames.length > gridBatchLimit ? '本页' : '本镜' }}（{{ retakeFrames.length }}）</el-button>
              <el-button type="primary" :disabled="editingBlocked || !allowGenerate || !allPendingFrames.length || allPendingFrames.length > gridBatchLimit" @click="request(allPendingFrames, true)">生成全部（{{ allPendingFrames.length }}）</el-button>
            </template>
          </template>
        </div>
      </div>
    </template>
  </el-dialog>
  <el-image-viewer v-if="zoomUrl" :urlList="[zoomUrl]" teleported @close="zoomKey = ''" />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, reactive, ref, watch } from "vue";
import { ElButton, ElDialog, ElImageViewer, ElMessage, ElMessageBox } from "element-plus";
import { IconRefresh } from "@tabler/icons-vue";
import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { groupNodeModels } from "@lum/node-shared/groupNodeModels";
import { modelKey } from "@lum/node-shared/useMediaModels";
import { gridImageOptions, gridOutputMatches } from "./gridImageSettings";
import type { Shot } from "./shotData";
import { frameTime, gridBatchLimit, gridFrames, gridHasContent, gridIntervals, gridShotDuration, gridTransitionLabel, gridViewLabel, normalizeGrid } from "./storyboardGrid";
import type { GridBeat, GridFrame, GridInterval, GridSettings, GridShotSettings, GridView } from "./storyboardGrid";
import { downloadGridSheets, gridSheetPageSize } from "./storyboardGridSheet";
import { gridAction, gridCamera, isFixedCamera } from "./gridDirection";
import { analysisSource } from "./storyboardGridSuggestion";

type CameraMode = "auto" | "locked" | "moving";

const props = defineProps<{
  shots: Shot[];
  grid: GridSettings;
  busy: boolean;
  allowGenerate: boolean;
  available: Record<string, 'ready' | 'created'>;
  chain: Record<string, { confirmed?: boolean; linked?: boolean; imagePath?: string; camera?: CameraMode; pending?: boolean; issue?: string; output?: Record<string, unknown> }>;
  jobs: ReadonlyMap<string, { progress: string; camera: CameraMode; counts?: { completed: number; total: number } }>;
  readFrame: (key: string) => Promise<Blob | undefined>;
  model: string;
  imageModels: NodeMediaModel[];
  defaultImageModel?: NodeMediaModel;
  modelsLoading: boolean;
  projectRatio: string;
  stale: (shot: Shot) => boolean;
  suggest: (shotId: string, interval: GridInterval | "ai", signal: AbortSignal) => Promise<GridBeat[]>;
}>();
const visible = defineModel<boolean>("visible", { required: true });
const emit = defineEmits<{
  save: [GridSettings];
  generate: [{ grid: GridSettings; keys: string[]; run: boolean; replace?: boolean; camera?: CameraMode; standalone?: boolean }];
  confirmFirst: [key: string, imagePath: string];
  stop: [shotId: string];
  background: [];
  analysis: [state: { running: string[]; drafts: number }];
}>();

const views: GridView[] = ["main", "a", "b"];
const cueFields = [
  { key: "shotSize", label: "景别", limit: 20 },
  { key: "camera", label: "机位", limit: 120 },
  { key: "movement", label: "运镜", limit: 160 },
  { key: "focalLength", label: "焦距", limit: 40 },
  { key: "aperture", label: "光圈", limit: 40 },
] as const;
type Parameter = (typeof cueFields)[number]['key'];

function newBeat(time: number, view: GridView = "main"): GridBeat {
  return { time, view, transition: "cut", shotSize: "", camera: "", movement: "", focalLength: "", aperture: "", action: "" };
}

const draft = ref(normalizeGrid(props.grid, props.shots));
const imageGroups = computed(() => groupNodeModels(props.imageModels));
const imageOptions = computed(() => gridImageOptions(draft.value, props.imageModels, props.defaultImageModel, props.projectRatio));
const customSize = computed({
  get: () => draft.value.imageSize === "auto" ? "" : draft.value.imageSize,
  set(value: string) { draft.value.imageSize = value || "auto"; },
});
function setImageModel(event: Event) {
  draft.value.imageModel = (event.target as HTMLSelectElement).value;
  if (imageOptions.value.invalidSize || imageOptions.value.customSize) draft.value.imageSize = "auto";
}
const continuous = ref(true);
const camera = ref<CameraMode>("auto");
const normalized = computed(() => persistedSettings(draft.value));
const saved = computed(() => persistedSettings(props.grid));
const dirty = computed(() => JSON.stringify(normalized.value) !== JSON.stringify(saved.value));
const selectedId = ref(props.shots.find(item => props.jobs.has(item.id))?.id ?? props.shots[0]?.id ?? "");
const progress = computed(() => props.jobs.get(selectedId.value)?.progress);
const shot = computed(() => props.shots.find(item => item.id === selectedId.value) ?? props.shots[0]);
// AI 决定各镜的时间段。保留固定间隔，未分析的镜头不写入占位数据。
const aiMode = computed(() => !!draft.value.adaptive);
const intervalChoice = computed<GridInterval | "ai">({
  get: () => aiMode.value ? "ai" : draft.value.interval,
  set(value) {
    if (value === "ai") draft.value.adaptive = true;
    else {
      delete draft.value.adaptive;
      draft.value.interval = value;
    }
    goToPage(0);
  },
});
const hasFrameContent = computed(() => !!shot.value && gridHasContent(shot.value, normalized.value));
const shotIndex = computed(() => shot.value ? props.shots.indexOf(shot.value) : 0);
const shotLabel = (index: number) => `镜头 ${String(index + 1).padStart(2, '0')}`;
const shotTitle = computed(() => shotLabel(shotIndex.value));
const settings = ref<GridShotSettings>();
const cueIndex = ref(0);
const beat = computed(() => settings.value?.beats[cueIndex.value]);
const cueError = ref("");
const exportError = ref("");
const exporting = ref(false);
const confirming = ref(false);
const analyses = reactive(new Map<string, AbortController>());
const suggestions = reactive(new Set<string>());
const batch = ref<{ id: string; index: number; total: number; done: number; frames: number; stopping: boolean }>();
const planned = computed(() => Object.values(normalized.value.shots).filter(entry => entry.timing === "segments"));
const plannedCount = computed(() => planned.value.length);
const plannedFrames = computed(() => planned.value.reduce((count, entry) => count + entry.beats.length, 0));
function needsReview(item: Shot) {
  const source = normalized.value.shots[item.id]?.analysisSource;
  return !!source && source !== analysisSource(item);
}
function shotPlanLabel(item: Shot) {
  if (props.jobs.has(item.id)) return " · 出图中";
  if (analyses.has(item.id)) return " · 分析中";
  if (needsReview(item)) return " · 待核对";
  const entry = normalized.value.shots[item.id];
  const count = entry?.timing === "segments" ? ` · ${entry.beats.length} 张` : "";
  return count + (suggestions.has(item.id) ? " · 待保存" : "");
}
const needsPlan = (item: Shot) => aiMode.value && !normalized.value.shots[item.id];
const awaitingPlan = computed(() => !!shot.value && needsPlan(shot.value));
const hasText = (item: Shot) => !!(item.videoPrompt.trim() || item.description.trim());
const canAnalyze = computed(() => !!shot.value && (aiMode.value ? hasText(shot.value) && !props.stale(shot.value) : !!shot.value.videoPrompt.trim()));
function canPlan(item: Shot) {
  return needsPlan(item) && !saved.value.shots[item.id] && !props.jobs.has(item.id) && !analyses.has(item.id) &&
    !suggestions.has(item.id) && hasText(item) && !props.stale(item);
}
const eligible = computed(() => props.shots.filter(canPlan));
const analysisHint = computed(() => {
  if (!shot.value || !hasText(shot.value)) return "请先填写镜头描述或视频运动提示词。";
  if (props.stale(shot.value)) return "本镜内容已变更，请先核对视频提示词。";
  if (!shot.value.videoPrompt.trim()) return "仅用镜头描述分析。若要衔接视频，建议先合成视频提示词。";
  if (settings.value?.timing === "segments") return "每段一张，可修改时段和画面。";
  if (!awaitingPlan.value) return "本镜保留原取帧设置。分析本镜可重新规划。";
  return "根据动作、运镜和切镜判断关键画面，仅分析文字。";
});
const analyzing = computed(() => analyses.has(selectedId.value));
const editingBlocked = computed(() => props.busy || !!progress.value || confirming.value || analyzing.value);
const page = ref(0);
const pageSize = gridSheetPageSize;
const previewPane = ref<HTMLElement>();

function persistedSettings(grid: GridSettings): GridSettings {
  const result = normalizeGrid(grid, props.shots);
  for (const [id, entry] of Object.entries(result.shots)) {
    const head = entry.beats[0];
    if (entry.timing !== "segments" && head?.time === 0 && head.view === 'main' && !head.action && cueFields.every(field => !head[field.key])) entry.beats.shift();
    if (!entry.interval && !entry.beats.length) delete result.shots[id];
  }
  return result;
}

function ensureShotSettings(id: string) {
  const entry = draft.value.shots[id] ?? { beats: [] };
  if (entry.beats[0]?.time !== 0) entry.beats.unshift(newBeat(0));
  draft.value.shots[id] = entry;
  return draft.value.shots[id]!;
}

function loadShotSettings(id: string) {
  settings.value = ensureShotSettings(id);
}
watch(() => shot.value?.id, (id) => {
  if (id) selectedId.value = id;
  selectCue(0);
  goToPage(0);
  exportError.value = "";
  if (id) loadShotSettings(id);
  else settings.value = undefined;
}, { immediate: true });
// 后台保存可能在重新打开后才完成。同步未编辑的字段，保留用户在别镜的输入。
watch(saved, (next, previous) => {
  const local = normalized.value;
  if (local.interval === previous.interval) draft.value.interval = next.interval;
  if (local.adaptive === previous.adaptive) draft.value.adaptive = next.adaptive;
  if (local.imageModel === previous.imageModel && local.imageSize === previous.imageSize) {
    draft.value.imageModel = next.imageModel;
    draft.value.imageSize = next.imageSize;
  }
  for (const { id } of props.shots) {
    const before = JSON.stringify(previous.shots[id]);
    if (JSON.stringify(next.shots[id]) === before || JSON.stringify(local.shots[id]) !== before) continue;
    const entry = next.shots[id];
    if (entry) draft.value.shots[id] = { ...entry, beats: entry.beats.map(beat => ({ ...beat })) };
    else delete draft.value.shots[id];
    if (id === shot.value?.id) {
      selectCue(0);
      loadShotSettings(id);
    }
  }
});
// 关闭窗口后保留运行中的请求和未确认的 AI 分镜，直到保存、放弃或节点卸载。
watch(() => ({
  running: [...new Set([...analyses.keys(), ...(batch.value ? [batch.value.id] : [])])],
  drafts: suggestions.size,
}), state => emit("analysis", state), { flush: "sync" });
watch(() => props.shots.map(item => item.id), ids => {
  for (const [id, controller] of analyses) if (!ids.includes(id)) controller.abort();
  for (const id of suggestions) if (!ids.includes(id)) suggestions.delete(id);
});
watch([normalized, saved, () => props.busy, () => props.jobs.size, () => suggestions.size], ([local, persisted, busy]) => {
  if (busy) return;
  for (const id of suggestions) {
    if (!props.jobs.has(id) && JSON.stringify(local.shots[id]) === JSON.stringify(persisted.shots[id])) suggestions.delete(id);
  }
});
watch(visible, open => {
  if (!open || analyses.has(selectedId.value) || suggestions.has(selectedId.value) || props.jobs.has(selectedId.value)) return;
  const active = props.shots.find(item => analyses.has(item.id) || suggestions.has(item.id) || props.jobs.has(item.id));
  if (active) selectedId.value = active.id;
});
onScopeDispose(() => {
  stopAnalysis();
  for (const controller of analyses.values()) controller.abort();
});

const allFrames = computed(() => props.shots.flatMap(item => !needsPlan(item) && gridHasContent(item, normalized.value) && !props.jobs.has(item.id) && !analyses.has(item.id) ? gridFrames(item, normalized.value) : []));
const savedFrames = computed(() => new Map(props.shots.flatMap(item => {
  const before = saved.value.shots[item.id], after = normalized.value.shots[item.id];
  const changed = JSON.stringify(before) !== JSON.stringify(after) || !!before && saved.value.interval !== normalized.value.interval;
  return gridFrames(item, saved.value).filter(frame => !changed || props.chain[frame.key]?.camera)
    .map(frame => [frame.key, JSON.stringify(frame)] as const);
})));
const frames = computed(() => shot.value && !awaitingPlan.value ? gridFrames(shot.value, normalized.value) : []);
const pageCount = computed(() => Math.ceil(frames.value.length / pageSize));
const pageFrames = computed(() => frames.value.slice(page.value * pageSize, (page.value + 1) * pageSize));
const retakeFrames = computed(() => frames.value.length > gridBatchLimit ? pageFrames.value : frames.value);
const readyCount = computed(() => frames.value.filter(frame => frameStatus(frame) === 'ready').length);
const completedCount = computed(() => {
  const counts = props.jobs.get(selectedId.value)?.counts;
  if (counts && counts.total === frames.value.length) return counts.completed;
  let completed = 0;
  for (const [index, frame] of frames.value.entries()) {
    const entry = props.chain[frame.key];
    const ready = frameStatus(frame) === "ready" && entry && !entry.pending && !entry.issue;
    if (continuous.value && (!ready || index > 0 && !entry.linked)) break;
    if (ready) completed++;
  }
  return completed;
});
const pageReady = computed(() => !!pageFrames.value.length && pageFrames.value.every(frame => frameStatus(frame) === 'ready'));
const uncreatedShotFrames = computed(() => frames.value.filter(frame => !frameStatus(frame)));
const pendingShotFrames = computed(() => frames.value.filter(frame => frameStatus(frame) !== 'ready'));
const creatingPage = computed(() => uncreatedShotFrames.value.length > gridBatchLimit);
const generatingPage = computed(() => pendingShotFrames.value.length > gridBatchLimit);
const uncreatedFrames = computed(() => creatingPage.value ? pageFrames.value.filter(frame => !frameStatus(frame)) : uncreatedShotFrames.value);
const pendingFrames = computed(() => generatingPage.value ? pageFrames.value.filter(frame => frameStatus(frame) !== 'ready') : pendingShotFrames.value);
const allPendingFrames = computed(() => allFrames.value.filter(frame => !props.chain[frame.key]?.pending && frameStatus(frame) !== 'ready'));

watch(pageCount, count => { page.value = Math.max(0, Math.min(page.value, count - 1)); });

function goToPage(index: number) {
  page.value = index;
  if (previewPane.value) previewPane.value.scrollTop = 0;
}

function frameStatus(frame: GridFrame) {
  const status = props.available[frame.key];
  const entry = props.chain[frame.key];
  if (status === "created" && entry?.output && !entry.pending && !gridOutputMatches(imageOptions.value.output, entry.output)) return;
  return status && savedFrames.value.get(frame.key) === JSON.stringify(frame) ? status : undefined;
}

const pictures = reactive<Record<string, { path?: string; url?: string; error?: boolean }>>({});
const zoomKey = ref("");
const zoomUrl = computed(() => pictures[zoomKey.value]?.url);
function releasePicture(key: string) {
  if (zoomKey.value === key) zoomKey.value = "";
  if (pictures[key]?.url) URL.revokeObjectURL(pictures[key].url);
  delete pictures[key];
}
onScopeDispose(() => Object.keys(pictures).forEach(releasePicture));

const visiblePictures = computed(() => new Map(visible.value ? pageFrames.value
  .filter(frame => frameStatus(frame) === "ready")
  .map(frame => [frame.key, props.chain[frame.key]?.imagePath] as const) : []));
watch(visiblePictures, paths => {
  for (const key of Object.keys(pictures)) {
    if (!paths.has(key) || paths.get(key) !== pictures[key].path) releasePicture(key);
  }
  for (const [key, path] of paths) {
    if (pictures[key]) continue;
    pictures[key] = { path };
    const picture = pictures[key];
    void props.readFrame(key).then(async blob => {
      if (pictures[key] !== picture) return;
      if (!blob) { picture.error = true; return; }
      const image = new Image();
      image.src = URL.createObjectURL(blob);
      try {
        await image.decode();
        if (pictures[key] === picture) picture.url = image.src;
      } finally {
        if (!picture.url) URL.revokeObjectURL(image.src);
      }
    }).catch(() => { picture.error = true; });
  }
}, { immediate: true });

function framePlaceholder(frame: GridFrame) {
  const entry = props.chain[frame.key];
  if (entry?.issue && frameStatus(frame)) return entry.issue;
  if (entry?.pending) return "任务处理中";
  const status = frameStatus(frame);
  if (status === "ready") return pictures[frame.key]?.error ? "图片读取失败" : "读取图片中";
  return status === "created" ? "已创建图片节点" : "待生成";
}

function frameDetails(frame: GridFrame): GridFrame {
  if (!continuous.value || !shot.value) return frame;
  const savedMode = frameStatus(frame) === "ready" && props.chain[frame.key]?.linked && props.chain[frame.key]?.camera;
  const mode = savedMode || camera.value;
  const fixed = mode === "locked" || (mode === "auto" && isFixedCamera(shot.value, frame));
  const lens = gridCamera(shot.value, frame, fixed);
  return { ...frame, ...lens, action: gridAction(shot.value, frame), movement: fixed ? "固定机位" : lens.movement || "跟随运镜" };
}
const pageDetails = computed(() => pageFrames.value.map(frame => ({ frame, details: frameDetails(frame) })));
const first = computed(() => frames.value[0]);
const firstReady = computed(() => !!first.value && frameStatus(first.value) === "ready");
const firstConfirmed = computed(() => firstReady.value && !!props.chain[first.value.key]?.confirmed);
watch(() => shot.value?.id, id => {
  const job = id && props.jobs.get(id);
  if (job) continuous.value = true;
  camera.value = (job && job.camera) || (first.value && props.chain[first.value.key]?.camera) || "auto";
}, { immediate: true });

const linkedCount = computed(() => {
  if (!firstConfirmed.value) return 0;
  const next = frames.value.findIndex((frame, index) => index > 0 && (!props.chain[frame.key]?.linked || frameStatus(frame) !== "ready"));
  return next < 0 ? frames.value.length : next;
});
const moreBatches = computed(() => frames.value.length - linkedCount.value > gridBatchLimit);
const upcoming = computed(() => {
  if (!firstConfirmed.value) return firstReady.value ? [] : frames.value.slice(0, 1);
  return frames.value.slice(linkedCount.value, linkedCount.value + gridBatchLimit);
});
const pending = computed(() => frames.value.some(frame => props.chain[frame.key]?.pending));
const chainBlocked = computed(() => editingBlocked.value || !props.allowGenerate || !hasFrameContent.value || pending.value);
const alreadyCreated = computed(() => {
  const next = upcoming.value[0];
  return !!next && frameStatus(next) === "created" && !!props.chain[next.key]?.linked && props.chain[next.key]?.camera === camera.value;
});
const canConfirm = computed(() => {
  if (chainBlocked.value || !firstReady.value || firstConfirmed.value) return false;
  const key = first.value.key, preview = pictures[key];
  return !!preview?.url && !!preview.path && preview.path === props.chain[key]?.imagePath;
});
function confirmFirst() {
  const key = first.value?.key, path = pictures[key]?.path;
  if (path && canConfirm.value) emit("confirmFirst", key, path);
}
const chainHint = computed(() => {
  if (!first.value) return "";
  if (pending.value) return "本镜有任务尚未结束，请在画布核对进度。";
  if (!firstReady.value) {
    if (alreadyCreated.value) return "首格节点已创建。生成并确认首格后再继续。";
    return frameStatus(first.value) === "created"
      ? "将新建定场节点，原节点保留在画布。"
      : "先生成一张定场图，确认后再继续。";
  }
  if (!firstConfirmed.value) return pictures[first.value.key]?.error
    ? "无法预览首格，请检查图片或重新生成。"
    : "请核对构图、场景和光线。可直接确认已有首格，不会提交生成。";
  if (linkedCount.value > completedCount.value) return "部分画格仍显示旧图，请核对图片节点的任务状态。";
  if (!upcoming.value.length) return "本镜连戏已完成。";
  return `首格已确认 · 从第 ${linkedCount.value + 1} 格继续。已有图片保留在画布。`;
});

const maxCutTime = computed(() => shot.value ? Math.max(0, Math.round(gridShotDuration(shot.value) * 10) - 1) : 0);
const canAddCut = computed(() => maxCutTime.value >= (settings.value?.beats.length ?? 1));

function selectCue(index: number) {
  cueIndex.value = index;
  cueError.value = "";
}

function setShotInterval(event: Event) {
  if (!settings.value) return;
  const value = (event.target as HTMLSelectElement).value;
  if (value === "segments") {
    settings.value.timing = value;
    return;
  }
  delete settings.value.timing;
  if (value) settings.value.interval = Number(value) as GridInterval;
  else delete settings.value.interval;
}

async function discardSuggestion() {
  const id = selectedId.value;
  if (!await ElMessageBox.confirm("放弃本镜未保存的分镜时段和修改，恢复已保存设置。", "放弃分镜草稿",
    { confirmButtonText: "放弃草稿", cancelButtonText: "继续编辑" }).then(() => true, () => false)) return;
  if (id !== selectedId.value || editingBlocked.value || !suggestions.has(id)) return;
  const previous = saved.value.shots[id];
  if (previous) draft.value.shots[id] = { ...previous, beats: previous.beats.map(item => ({ ...item })) };
  else delete draft.value.shots[id];
  loadShotSettings(id);
  selectCue(0);
  goToPage(0);
  suggestions.delete(id);
}

async function confirmAnalysis(message: string, action: string) {
  confirming.value = true;
  try {
    return await ElMessageBox.confirm(message + " 仅提交文字，按所选文本模型计费。结果暂存为草稿，不会自动生图。",
      props.model || "AI 分析分镜", { confirmButtonText: action, cancelButtonText: "取消" }).then(() => true, () => false);
  } finally {
    confirming.value = false;
  }
}

async function analyzeShot() {
  const activeShot = shot.value;
  if (!activeShot || !canAnalyze.value || !props.allowGenerate || editingBlocked.value || batch.value) return;
  const existing = normalized.value.shots[activeShot.id];
  if (aiMode.value || existing?.beats.length) {
    const replace = existing?.beats.length ? "分析成功后会替换本镜的时段和画面设置。" : "";
    if (!await confirmAnalysis(`将分析第 ${shotIndex.value + 1} 镜。${replace}`, "分析本镜")) return;
    if (shot.value !== activeShot || !canAnalyze.value || !props.allowGenerate || editingBlocked.value) return;
  }
  await runAnalysis(activeShot, aiMode.value, false);
}

function stopAnalysis() {
  const current = batch.value;
  if (!current) return;
  current.stopping = true;
  analyses.get(current.id)?.abort();
}

async function analyzeRemaining() {
  if (batch.value || analyses.size || confirming.value || !aiMode.value || !props.allowGenerate || props.busy) return;
  const targets = eligible.value;
  const firstShot = targets[0];
  if (!firstShot) return;
  const model = props.model;
  const sources = new Map(targets.map(item => [item.id, analysisSource(item)]));
  const skipped = props.shots.length - targets.length;
  const note = skipped ? `跳过 ${skipped} 镜（已有设置、任务进行中、资料缺失或待核对）。` : "";
  if (!await confirmAnalysis(`将逐镜分析 ${targets.length} 镜，每镜调用一次模型。${note}`, "开始批量分析")) return;
  if (analyses.size || !aiMode.value || !props.allowGenerate || props.busy || (model && model !== props.model)) return;
  batch.value = { id: firstShot.id, index: props.shots.indexOf(firstShot), total: targets.length, done: 0, frames: 0, stopping: false };
  const state = batch.value;
  try {
    for (const item of targets) {
      if (state.stopping) break;
      // 后台进行时，其他镜头仍可编辑。每次提交前重新核对，绝不覆盖新设置。
      if (!props.shots.includes(item) || !canPlan(item) || !props.allowGenerate || (model && props.model !== model) ||
        sources.get(item.id) !== analysisSource(item)) {
        ElMessage.warning("镜头设置或模型已变更，已暂停批量分析。请核对后继续。");
        return;
      }
      state.id = item.id;
      state.index = props.shots.indexOf(item);
      const count = await runAnalysis(item, true, true);
      if (!count) break;
      state.done++;
      state.frames += count;
    }
    const summary = `已分析 ${state.done}/${state.total} 镜，共需 ${state.frames} 张。`;
    if (state.stopping) ElMessage.info("已停止。" + summary + "已完成的草稿保留在本节点。");
    else if (state.done === state.total) ElMessage.success(summary + "请核对后保存。");
  } finally {
    batch.value = undefined;
  }
}

async function runAnalysis(activeShot: Shot, adaptive: boolean, inBatch: boolean) {
  const entry = ensureShotSettings(activeShot.id);
  const controller = new AbortController();
  const id = activeShot.id, original = JSON.stringify(entry);
  const interval = adaptive ? "ai" : entry.interval ?? draft.value.interval;
  analyses.set(id, controller);
  if (shot.value === activeShot) cueError.value = "";
  try {
    const beats = await props.suggest(id, interval, controller.signal);
    if (controller.signal.aborted) return;
    if (!props.shots.includes(activeShot) || draft.value.shots[id] !== entry || JSON.stringify(entry) !== original ||
      (adaptive ? props.stale(activeShot) : (entry.interval ?? draft.value.interval) !== interval)) throw Error("分镜设置已修改，未覆盖原稿。");
    entry.beats = beats;
    entry.timing = "segments";
    if (adaptive) entry.analysisSource = analysisSource(activeShot);
    else delete entry.analysisSource;
    suggestions.add(id);
    if (shot.value === activeShot) {
      selectCue(0);
      goToPage(0);
    }
    if (!inBatch && (!visible.value || shot.value !== activeShot)) ElMessage.success(`${shotLabel(props.shots.indexOf(activeShot))} 需 ${beats.length} 张，请核对后保存。`);
    return beats.length;
  } catch (error) {
    if (controller.signal.aborted) return;
    const message = error instanceof Error ? error.message : "AI 分镜失败，请重试";
    if (visible.value && shot.value === activeShot) cueError.value = message;
    if (inBatch || !visible.value || shot.value !== activeShot) {
      ElMessage.error(shotLabel(props.shots.indexOf(activeShot)) + (inBatch ? " 分析暂停，已保留已完成草稿。" : " ") + message);
    }
  } finally {
    analyses.delete(id);
  }
}

function scriptValue(field: Parameter): string {
  if (field === 'shotSize' && shot.value?.shotSize) return `沿用 ${shot.value.shotSize}`;
  if (field === 'movement' && shot.value?.camera) return `沿用 ${shot.value.camera}`;
  return '未设置';
}

function addCut(reverse: boolean) {
  if (!settings.value || !canAddCut.value) return;
  const cues = settings.value.beats;
  let longest = 0;
  let start = 0;
  for (let index = 0; index < cues.length; index++) {
    const from = Math.round(cues[index].time * 10);
    const to = cues[index + 1] ? Math.round(cues[index + 1].time * 10) : maxCutTime.value + 1;
    if (to - from > longest) {
      longest = to - from;
      start = from;
    }
  }
  const time = (start + Math.floor(longest / 2)) / 10;
  const previous = [...cues].reverse().find(item => item.time < time);
  if (reverse) cues[0].view = 'a';
  const cue = newBeat(time, reverse ? 'b' : previous?.view ?? 'main');
  cues.push(cue);
  sortAndSelect(cue);
}

function sortAndSelect(cue: GridBeat) {
  const cues = settings.value?.beats;
  if (!cues) return;
  cues.sort((a, b) => a.time - b.time);
  selectCue(cues.findIndex(item => item.time === cue.time));
}

function removeCut() {
  if (cueIndex.value === 0 || !settings.value) return;
  settings.value.beats.splice(cueIndex.value, 1);
  selectCue(cueIndex.value - 1);
}

function setCueTime(event: Event) {
  const input = event.target as HTMLInputElement;
  const cue = beat.value;
  if (!cue || cueIndex.value === 0) return;
  const tick = Math.round(input.valueAsNumber * 10);
  const duplicate = settings.value?.beats.some(item => item !== cue && Math.round(item.time * 10) === tick);
  if (!Number.isFinite(tick) || tick <= 0 || tick > maxCutTime.value || duplicate) {
    cueError.value = duplicate ? '这个时间已有切换点。' : `切换时间需在 0.1 至 ${maxCutTime.value / 10} 秒之间。`;
    input.value = String(cue.time);
    return;
  }
  cue.time = tick / 10;
  input.value = String(cue.time);
  sortAndSelect(cue);
}

function save() {
  emit('save', normalized.value);
}

async function request(selectedFrames: GridFrame[], run: boolean, replace = false, wholeShot = false) {
  if (!selectedFrames.length || !props.allowGenerate || editingBlocked.value) return;
  const grid = normalized.value;
  if (props.modelsLoading) return ElMessage.info("正在读取图片模型，请稍后重试。");
  if (!imageOptions.value.selected && (run || grid.imageModel !== "auto")) return ElMessage.warning("请先选择可用的宫格生图模型。");
  if (imageOptions.value.invalidSize) return ElMessage.warning("所选模型不支持该分辨率，请重新选择。");
  const keys = selectedFrames.map(frame => frame.key);
  const mode = continuous.value ? camera.value : undefined;
  const index = frames.value.findIndex(frame => frame.key === keys[0]);
  if (replace && (chainBlocked.value || index < 0 || selectedFrames.some(frame => frameStatus(frame) !== "ready"))) return;
  if (mode && (chainBlocked.value || (replace ? keys.length !== 1 : keys.some((key, i) => key !== upcoming.value[i]?.key)))) return;
  const standalone = !!mode && replace && index > linkedCount.value;
  if (run) {
    const revision = () => JSON.stringify([normalized.value, imageOptions.value.output, selectedId.value, mode ? frames.value.map(frame => props.chain[frame.key]) : keys.map(key => props.chain[key])]);
    const before = revision();
    let title = "确认生成分镜图";
    let action = "开始生成";
    let plan = `将提交 ${keys.length} 帧。`;
    if (replace) {
      title = wholeShot ? (mode || frames.value.length <= gridBatchLimit ? "重新生成本镜" : "重新生成本页") : `重新生成第 ${index + 1} 格 · ${frameTime(selectedFrames[0]!.from, selectedFrames[0]!.to)}`;
      action = `重新生成 ${keys.length} 张`;
      if (!mode) plan = `独立生成 ${keys.length} 张，不会自动重做其他画格。`;
      else if (!index) {
        action = "先生成首格（1 张）";
        plan = "本次只重新生成首格。确认新首格后，再选择是否依次生成后续画格。";
      } else if (standalone) {
        action = "独立生成本格（1 张）";
        plan = `${firstConfirmed.value ? '前面的画格尚未连戏' : '首格尚未确认'}。本次仅按本格的素材和机位独立生成，不引用首格和上一格。之后按顺序连戏时会重做这一格。`;
      } else {
        plan = `沿用已确认的首格${index > 1 ? '和上一格' : ''}，仅重做第 ${index + 1} 格。${index + 1 < frames.value.length ? '后续画格将标为待连戏，不会自动提交。' : ''}`;
      }
      plan += "旧图保留在画布。";
    } else if (mode) {
      plan = firstConfirmed.value ? `从第 ${linkedCount.value + 1} 格起，按顺序生成 ${keys.length} 帧。每格出图后才提交下一格，已有图片保留在画布。`
        : "仅生成首格（1 帧），待你确认后再继续。";
    }
    confirming.value = true;
    try {
      await ElMessageBox.confirm(`${plan}将使用「${imageOptions.value.label}」。模型供应商可能按用量扣费。`, title, {
        type: 'warning', confirmButtonText: action, cancelButtonText: '取消',
      });
    } catch {
      return;
    } finally {
      confirming.value = false;
    }
    if (revision() !== before) {
      ElMessage.warning("分镜或图片状态已变化，请核对后重新提交。");
      return;
    }
  }
  if (visible.value && props.allowGenerate && !editingBlocked.value) emit('generate', { grid, keys, run, replace, camera: mode, standalone });
}

async function exportSheets() {
  if (exporting.value || !pageReady.value) return;
  const selectedFrames = frames.value.slice();
  for (const [index, item] of pageDetails.value.entries()) selectedFrames[page.value * pageSize + index] = item.details;
  const selectedPage = page.value + 1;
  exporting.value = true;
  exportError.value = "";
  try {
    await downloadGridSheets(`${shotTitle.value} 宫格分镜图`, selectedFrames, props.readFrame, selectedPage);
  } catch (error) {
    exportError.value = error instanceof Error ? error.message : '导出宫格时出错，请重试。';
  } finally {
    exporting.value = false;
  }
}
</script>

<style scoped>
.gridDialog { color: var(--el-text-color-primary); }
.gridToolbar { display: flex; gap: 12px 18px; align-items: end; flex-wrap: wrap; padding-bottom: 14px; border-bottom: 1px solid var(--el-border-color-lighter); }
.gridToolbar label, .cueEditor label { display: flex; flex-direction: column; gap: 5px; min-width: 0; font-size: 12px; }
.gridToolbar .gridModel { flex: 1 1 190px; max-width: min(290px, 100%); }
.gridToolbar .gridSize { width: min(124px, 100%); }
.gridToolbar select { max-width: 100%; text-overflow: ellipsis; }
.gridToolbar :is(select, input), .cueEditor input, .cueEditor select, .cueEditor textarea, .cueTabs button {
  box-sizing: border-box; min-height: 30px; min-width: 0; padding: 5px 8px; border: 1px solid var(--el-border-color);
  border-radius: 5px; background: var(--el-bg-color); color: var(--el-text-color-primary); font: inherit;
}
.gridToolbar :is(select, input):focus-visible, .cueEditor :is(input, select, textarea):focus-visible, .cueTabs button:focus-visible {
  outline: 2px solid var(--el-color-primary); outline-offset: 1px;
}
.gridStats { display: grid; gap: 7px; margin-left: auto; padding: 5px 0; font-size: 12px; color: var(--el-text-color-regular); font-variant-numeric: tabular-nums; }
.gridStats strong { color: var(--el-text-color-primary); }
.gridStats progress { width: 100%; height: 4px; appearance: none; border: none; border-radius: 4px; overflow: hidden; background: var(--el-fill-color-darker); }
.gridStats progress::-webkit-progress-bar { background: transparent; }
.gridStats progress::-webkit-progress-value { background: var(--el-color-primary); border-radius: inherit; }
.gridStats progress::-moz-progress-bar { background: var(--el-color-primary); border-radius: inherit; }
.analysisBar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 10px 12px; margin-top: 10px; border: 1px solid var(--el-border-color-light); border-radius: 8px; background: var(--el-fill-color-light); font-size: 12px; }
.analysisBar [role="status"] { flex: 1 1 260px; display: flex; flex-wrap: wrap; gap: 4px 14px; align-items: baseline; }
.analysisBar span, .planPlaceholder p { color: var(--el-text-color-regular); }
.analysisBar progress { width: 160px; accent-color: var(--el-color-primary); }
.analysisBar .el-button + .el-button { margin-left: 0; }
.planPlaceholder { margin: 20px 0; padding: clamp(40px, 12vh, 110px) 16px; text-align: center; background: var(--el-fill-color-lighter); border: 1px dashed var(--el-border-color); border-radius: 10px; }
.planPlaceholder h3 { margin: 0 0 12px; font-size: 16px; }
.planPlaceholder p { margin: 4px; font-size: 13px; }
.gridLayout { display: grid; grid-template-columns: minmax(260px, 330px) minmax(0, 1fr); gap: 18px; }
.cuePane, .previewPane { min-width: 0; max-height: min(62vh, 700px); overflow: auto; padding: 14px 4px 4px; scrollbar-gutter: stable; }
.cuePane { border-right: 1px solid var(--el-border-color-lighter); padding-right: 14px; }
.sectionTitle { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; }
.sectionTitle h3 { margin: 0; font-size: 15px; }
.shotDescription { margin: 6px 0 14px; font-size: 13px; color: var(--el-text-color-regular); white-space: pre-wrap; overflow-wrap: anywhere; }
.cueTitle { margin-top: 12px; }
.cueTabs, .cueActions { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.cueTabs button { cursor: pointer; font-size: 12px; }
.cueTabs button[aria-pressed="true"] { border-color: var(--el-color-primary); color: var(--el-color-primary); background: var(--el-color-primary-light-9); }
.cueActions .el-button + .el-button, .gridFooter .el-button + .el-button { margin-left: 0; }
.cueEditor { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 9px; margin: 10px 0 0; padding: 8px 9px 10px; border: 1px solid var(--el-border-color-lighter); border-radius: 5px; }
.cueEditor legend { padding: 0 4px; font-size: 12px; }
.cueEditor textarea { resize: vertical; }
.actionField { grid-column: 1 / -1; }
.gridHelp, .gridError { margin: 8px 0 0; font-size: 12px; color: var(--el-text-color-secondary); }
.gridError { color: var(--el-color-danger); }
.previewTitle { margin-bottom: 10px; }
.chainGuide { flex: 1 1 240px; color: var(--el-text-color-regular); font-size: 12px; line-height: 1.5; }
.frameGrid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.frameCard { overflow: hidden; align-self: start; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; }
.anchorCard { border-color: var(--el-color-primary); }
.frameImage { position: relative; display: grid; place-items: center; aspect-ratio: 16 / 9; background: var(--el-fill-color-light); color: var(--el-text-color-secondary); font-size: 12px; }
.frameImage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
.frameBadge, .zoomFrame { position: absolute; top: 7px; color: white; background: rgb(15 17 19 / 78%); padding: 4px 7px; line-height: 1.25; border-radius: 5px; }
.frameBadge { left: 7px; pointer-events: none; }
.zoomFrame { right: 7px; font: inherit; border: 1px solid rgb(255 255 255 / 38%); cursor: zoom-in; }
.zoomFrame:hover, .zoomFrame:focus-visible { border-color: white; background: rgb(15 17 19 / 92%); }
.frameInfo { display: grid; gap: 4px; padding: 8px; font-size: 12px; }
.frameInfo .retakeFrame { margin-left: auto; padding: 4px 8px; border-radius: 6px; }
.frameLine { display: flex; gap: 4px 8px; flex-wrap: wrap; justify-content: space-between; align-items: center; }
.frameDetails { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 3px 6px; margin: 0; }
.frameDetails dt { color: var(--el-text-color-secondary); }
.frameDetails dd { margin: 0; overflow-wrap: anywhere; }
.gridPagination, .gridFooter, .gridFooterActions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.gridPagination { justify-content: center; margin-top: 10px; font-size: 12px; }
.gridFooter { justify-content: space-between; }
.gridFooter .gridHelp { flex: 1 1 260px; text-align: left; line-height: 1.5; margin: 0; }
.gridFooterActions { justify-content: end; margin-left: auto; }
@media (max-width: 980px) { .frameGrid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 680px) {
  .gridDialog { max-height: 60vh; overflow: auto; }
  .gridLayout { grid-template-columns: minmax(0, 1fr); gap: 6px; }
  .cuePane, .previewPane { max-height: none; overflow: visible; }
  .cuePane { padding-right: 4px; border-right: 0; border-bottom: 1px solid var(--el-border-color-lighter); }
  .gridStats { margin-left: 0; }
}
</style>
