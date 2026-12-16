<template>
  <el-dialog :modelValue="visible" title="场景一致性检查" width="min(1080px, 96vw)" appendToBody alignCenter destroyOnClose
    :closeOnClickModal="false" :closeOnPressEscape="!zoomUrl" @update:modelValue="!$event && emit('close')">
    <section class="review nodrag nopan" @pointerdown.stop @wheel.stop @keydown.stop>
      <div class="summary">
        <div class="summaryText" role="status">
          <strong>已检查 {{ completed }} / {{ rows.length }} 张</strong>
          <span v-if="issueCount" class="bad">偏差 {{ issueCount }}</span>
          <span v-if="active">检查中 {{ running.size }} · 排队 {{ queue.length }}</span>
          <span v-if="errors.size" class="bad">失败 {{ errors.size }}</span>
        </div>
        <el-checkbox :modelValue="autoEnabled" :disabled="asking || !ready" @change="toggleAuto">自动检查后续新图</el-checkbox>
        <progress v-if="rows.length" :value="completed" :max="rows.length" aria-label="已检查分镜图数量" />
      </div>
      <p v-if="saveError" role="alert">{{ saveError }} <el-button size="small" @click="save">重试保存</el-button></p>
      <div v-if="rows.length" class="reviewLayout">
        <nav aria-label="选择检查画面">
          <el-checkbox v-model="issuesOnly">只看偏差与失败</el-checkbox>
          <div class="rowList">
            <button v-for="item in shown" :key="item.key" type="button" :aria-pressed="item.key === selected?.key" @click="selectedKey = item.key">
              <span>{{ item.label }}</span><small :class="tone(status(item.key))">{{ status(item.key) }}</small>
            </button>
            <p v-if="!shown.length">没有偏差或失败记录。</p>
          </div>
        </nav>
        <main v-if="selected" class="detail">
          <div class="images">
            <figure v-for="pic in pictures" :key="pic.name">
              <figcaption>{{ pic.name }}</figcaption>
              <div class="preview">
                <template v-if="pic.url">
                  <img :src="pic.url" :alt="pic.name" />
                  <button type="button" :aria-label="'放大' + pic.name" @click="zoomUrl = pic.url">放大</button>
                </template>
                <span v-else>{{ pic.error || "读取中…" }}</span>
              </div>
            </figure>
          </div>
          <details v-if="selected.description || selected.instruction">
            <summary>本镜描述与机位要求</summary>
            <p>{{ selected.description }}</p><p>{{ selected.instruction }}</p>
          </details>
          <div class="actions">
            <strong :class="tone(status(selected.key))">{{ status(selected.key) }}</strong>
            <el-button size="small" @click="emit('locate', selected.nodeId)">定位原图</el-button>
            <el-button size="small" :disabled="busy" @click="emit('redo', selected)">重做本张</el-button>
            <el-button type="primary" size="small" :disabled="asking || !ready || busy" @click="enqueue([selected])">
              {{ errors.has(selected.key) ? '重试检查' : report ? '重新检查' : '检查本张' }}
            </el-button>
          </div>
          <p v-if="errors.has(selected.key)" role="alert">{{ errors.get(selected.key) }}</p>
          <template v-if="report">
            <small>{{ busy || errors.has(selected.key) ? "上次结果" : "检查结果" }} · {{ report.model }}</small>
            <dl>
              <div v-for="name in categories" :key="name">
                <dt>{{ name }}</dt>
                <dd :class="tone(report.report.checks[name].status)">{{ report.report.checks[name].status }}</dd>
                <dd>{{ report.report.checks[name].evidence }}</dd>
              </div>
            </dl>
            <p v-if="report.report.correction" class="suggestion"><strong>修正建议</strong>{{ report.report.correction }}</p>
          </template>
          <p v-else-if="!busy && !errors.has(selected.key)">检查空间结构、材质、固定地标、环境光影、机位和人物站位。看不清的部分将标为待核。</p>
        </main>
      </div>
      <p v-else>为镜头绑定已采用的机位图，再生成分镜图。已有图片可手动检查，新图可开启自动检查。</p>
      <footer>
        <p v-if="ready">{{ model?.label }} · 每张将发送上方对照图和本镜要求，可能消耗额度。{{ autoEnabled ? '本次画布内生效。' : '' }}</p>
        <p v-else>请先在脚本节点选择支持多张图片的语言模型。</p>
        <el-button v-if="active" type="danger" plain @click="stop()">停止检查</el-button>
        <el-button :disabled="!ready || asking || !unverified.length" @click="confirmBatch">检查未完成（{{ unverified.length }}）</el-button>
        <el-button @click="emit('close')">{{ active ? '后台继续' : '关闭' }}</el-button>
      </footer>
    </section>
  </el-dialog>
  <el-image-viewer v-if="zoomUrl" :urlList="[zoomUrl]" teleported @close="zoomUrl = ''" />
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowReactive, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { isNodeOutput } from "@lum/nodes-scaffold/values";
import { ElButton, ElCheckbox, ElDialog, ElImageViewer, ElMessage, ElMessageBox } from "element-plus";
import type { useNodeAi } from "@lum/nodes-scaffold/nodeAi";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import { categories, parseReview, readReview, reviewInput, validPicture, type SceneReviewRow } from "./sceneReview";

const props = defineProps<{
  visible: boolean;
  rows: SceneReviewRow[];
  directory: string;
  ai: ReturnType<typeof useNodeAi>;
  model?: { providerId: string; modelId: string; label: string };
  thinkingLevel?: string;
  store: Record<string, unknown>;
  persist: () => Promise<void>;
}>();
const emit = defineEmits<{ close: []; locate: [nodeId: string]; redo: [row: SceneReviewRow] }>();

const flow = useVueFlow();
const ready = computed(() => !!(props.directory && props.store && props.model?.modelId && props.model.providerId));
const autoEnabled = ref(false), asking = ref(false), issuesOnly = ref(false);
const selectedKey = ref(""), zoomUrl = ref(""), saveError = ref("");
const errors = shallowReactive(new Map<string, string>());
type Task = { key: string; automatic: boolean };
const queue = shallowRef<Task[]>([]);
const running = shallowReactive(new Map<string, Task & { controller: AbortController }>());
const inFlight = computed(() => queue.value.length + running.size);
const active = computed(() => inFlight.value > 0);
const byKey = computed(() => new Map(props.rows.map(row => [row.key, row])));
const storageKey = (row: SceneReviewRow) => "node:" + row.nodeId;
const reports = computed(() => {
  const list = new Map<string, NonNullable<ReturnType<typeof readReview>>>();
  for (const row of props.rows) {
    const saved = readReview(props.store?.[storageKey(row)], row.key);
    if (saved) list.set(row.key, saved);
  }
  return list;
});
const completed = computed(() => reports.value.size);
function verdict(key: string) {
  const checks = reports.value.get(key)?.report.checks;
  if (!checks) return "未检查";
  if (categories.some(name => checks[name].status === "偏差")) return "偏差";
  return categories.some(name => checks[name].status === "待核") ? "待核" : "一致";
}
const issueCount = computed(() => props.rows.filter(row => verdict(row.key) === "偏差").length);
defineExpose({ active, issueCount, autoEnabled, inFlight });
const queued = computed(() => new Set(queue.value.map(item => item.key)));
const unverified = computed(() => props.rows.filter(row => !reports.value.has(row.key) && !running.has(row.key) && !queued.value.has(row.key)));
const shown = computed(() => issuesOnly.value ? props.rows.filter(row => verdict(row.key) === "偏差" || errors.has(row.key)) : props.rows);
const selected = computed(() => shown.value.find(row => row.key === selectedKey.value) ?? shown.value[0]);
const report = computed(() => selected.value && reports.value.get(selected.value.key));
const busy = computed(() => !!selected.value && (running.has(selected.value.key) || queued.value.has(selected.value.key)));
function status(key: string) {
  return running.has(key) ? "检查中" : queued.value.has(key) ? "排队中" : errors.has(key) ? "失败" : verdict(key);
}
function tone(result: string) {
  if (result === "偏差" || result === "失败") return "bad";
  if (result === "待核") return "uncertain";
  if (result === "一致") return "ok";
}

const { useFileUrl } = useNodeFiles();
function preview(field: "reference" | "image" | "overview", name: string) {
  const image = computed(() => props.visible && selected.value?.[field]);
  const error = ref("");
  watch(image, () => { error.value = ""; }, { flush: "sync" });
  const url = useFileUrl(() => {
    const pic = image.value;
    if (pic && validPicture(pic)) return { url: pic.path, mimeType: pic.mimeType };
  }, () => { error.value = "无法读取图片"; });
  return computed(() => ({ name, url: url.value, error: image.value && !validPicture(image.value) ? "图片格式或路径不可用" : error.value }));
}
const reference = preview("reference", "机位参考"), image = preview("image", "本镜分镜"), overview = preview("overview", "鸟瞰总览");
const pictures = computed(() => {
  const row = selected.value;
  const base = [reference.value, image.value];
  if (row?.overview && row.overview.path !== row.reference.path && row.overview.path !== row.image.path) base.push(overview.value);
  return base;
});
watch([() => props.visible, () => selected.value?.key], () => { zoomUrl.value = ""; });

let disposed = false;
let generation = 0;
const seen = new Set<string>();
// 自动模式只看开启后首次出现的分镜文件。仅切换机位、修改要求或还原同一张图不会再发请求。
function enqueue(rows: SceneReviewRow[], automatic = false) {
  if (disposed || !ready.value || (automatic && !autoEnabled.value)) return;
  const additions: Task[] = [];
  const taken = new Set(queued.value);
  for (const row of rows) {
    if (!byKey.value.has(row.key) || running.has(row.key) || taken.has(row.key)) continue;
    taken.add(row.key);
    errors.delete(row.key);
    additions.push({ key: row.key, automatic });
  }
  queue.value = [...queue.value, ...additions];
  pump();
}

function pump() {
  // 只限制检查请求本身，画布的生图与其他镜头不受影响。
  while (!disposed && ready.value && running.size < 2 && queue.value.length) {
    const [job, ...rest] = queue.value;
    queue.value = rest;
    const row = byKey.value.get(job.key);
    if (row && !running.has(job.key)) void inspect(job, row);
  }
}
async function inspect(job: Task, row: SceneReviewRow) {
  const model = props.model!;
  const controller = new AbortController();
  running.set(job.key, { ...job, controller });
  const valid = () => !disposed && !controller.signal.aborted && byKey.value.has(job.key);
  try {
    const response = await props.ai.generate({
      ...reviewInput(row), providerId: model.providerId, modelId: model.modelId, directory: props.directory,
      thinkingLevel: props.thinkingLevel || undefined, signal: controller.signal, maxResponseBytes: 2 * 1024 * 1024,
    });
    if (!valid()) return;
    const next = parseReview(response.text);
    props.store[storageKey(row)] = { key: job.key, model: model.label, report: next };
    await save();
  } catch (error) {
    if (!valid()) return;
    errors.set(job.key, error instanceof Error ? error.message : "检查失败，请检查图片和模型。");
    if (autoEnabled.value || queue.value.length) {
      queue.value = [];
      autoEnabled.value = false;
      ElMessage.warning("场景检查遇到错误，已停止后续检查。请核对模型和图片后重试。");
    }
  } finally {
    if (running.get(job.key)?.controller === controller) running.delete(job.key);
    pump();
  }
}

let saving = Promise.resolve();
function save() {
  const scope = generation;
  saving = saving.then(async () => {
    if (disposed || generation !== scope) return;
    try {
      await props.persist();
      if (generation === scope) saveError.value = "";
    } catch (error) {
      if (generation === scope) saveError.value = "报告尚未保存。" + (error instanceof Error ? error.message : "");
    }
  });
  return saving;
}

function stop(automaticOnly = false) {
  autoEnabled.value = false;
  seen.clear();
  queue.value = automaticOnly ? queue.value.filter(job => !job.automatic) : [];
  for (const [key, task] of running) {
    if (automaticOnly && !task.automatic) continue;
    running.delete(key);
    task.controller.abort();
  }
  pump();
}
function reset() {
  generation++;
  stop();
  errors.clear();
  saveError.value = "";
}
watch([() => props.directory, () => props.store, () => props.model?.providerId, () => props.model?.modelId, () => props.thinkingLevel], reset, { flush: "sync" });
onScopeDispose(() => { disposed = true; reset(); });
watch(byKey, rows => {
  for (const key of errors.keys()) if (!rows.has(key)) errors.delete(key);
  for (const [key, task] of running) {
    if (rows.has(key)) continue;
    task.controller.abort();
    running.delete(key);
  }
  queue.value = queue.value.filter(job => rows.has(job.key));
  if (!autoEnabled.value) return pump();
  const fresh: SceneReviewRow[] = [];
  for (const row of rows.values()) {
    if (seen.has(row.image.path)) continue;
    seen.add(row.image.path);
    if (!reports.value.has(row.key)) fresh.push(row);
  }
  enqueue(fresh, true);
});
async function confirm(title: string, message: string) {
  if (asking.value || !ready.value || disposed) return false;
  const scope = generation;
  asking.value = true;
  try {
    await ElMessageBox.confirm(message + " 已发出的请求可能计费，停止后不会撤回。", title,
      { confirmButtonText: "确认", cancelButtonText: "取消" });
    return !disposed && props.visible && ready.value && scope === generation;
  } catch { return false; }
  finally { asking.value = false; }
}
async function toggleAuto() {
  if (autoEnabled.value) return stop(true);
  if (!await confirm("自动检查新图", "仅此次打开画布期间，每张新分镜图都会将机位图、分镜图、可用的鸟瞰图和本镜要求发给「" + props.model?.label + "」检查一次。关闭检查面板后仍会继续。")) return;
  // 未绑定机位的已有图片暂时不在 rows 中，之后补绑也不应自动计费。
  for (const node of flow.getNodes.value) {
    for (const output of Object.values(node.data.outputs ?? {})) {
      if (isNodeOutput(output) && output.dataType === "IMAGE") seen.add(output.value.url);
    }
  }
  for (const row of props.rows) seen.add(row.image.path);
  autoEnabled.value = true;
}
async function confirmBatch() {
  const batch = unverified.value;
  if (!batch.length || !await confirm("检查未完成的分镜", "将用「" + props.model?.label + "」检查 " + batch.length + " 张分镜图，每张单独提交图片和本镜要求。")) return;
  enqueue(batch.filter(item => !reports.value.has(item.key)));
}
</script>

<style scoped lang="scss">
.review {
  display: grid;
  gap: 14px;
  max-height: 78vh;
  overflow: auto;
  overscroll-behavior: contain;
  color: var(--el-text-color-primary);
  font-size: 13px;
  line-height: 1.55;
  p { margin: 0; color: var(--el-text-color-secondary); overflow-wrap: anywhere; }
  small { color: var(--el-text-color-secondary); font-size: 12px; }
  button:not(.el-button) { font: inherit; color: inherit; cursor: pointer; }
  button:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
  .summary, .summaryText, .actions, footer {
    display: flex;
    gap: 8px 14px;
    align-items: center;
    flex-wrap: wrap;
    :deep(.el-button) { margin: 0; }
  }
  .summary {
    justify-content: space-between;
    .summaryText { font-variant-numeric: tabular-nums; }
    progress { width: 100%; height: 4px; border: none; accent-color: var(--el-color-success); }
  }
  .reviewLayout {
    display: grid;
    grid-template-columns: minmax(166px, 22%) minmax(0, 1fr);
    gap: 16px;
    min-height: 280px;
    nav {
      min-width: 0;
      padding: 6px;
      border: 1px solid var(--el-border-color-lighter);
      border-radius: 12px;
      background: var(--el-fill-color-extra-light);
      :deep(.el-checkbox) { margin-left: 9px; }
      .rowList {
        max-height: 48vh;
        overflow: auto;
        overscroll-behavior: contain;
        button {
          display: flex;
          align-items: center;
          gap: 6px;
          width: 100%;
          padding: 9px;
          background: transparent;
          border: 1px solid transparent;
          border-radius: 8px;
          text-align: left;
          &:hover { background: var(--el-fill-color-light); }
          &[aria-pressed="true"] { background: var(--el-fill-color); border-color: var(--el-border-color-darker); }
          span { flex: 1; overflow-wrap: anywhere; }
          small { white-space: nowrap; }
        }
        p { margin: 9px; }
      }
    }
    .detail {
      display: grid;
      gap: 12px;
      align-content: start;
      max-height: 56vh;
      overflow: auto;
      padding-right: 4px;
      user-select: text;
      .images {
        display: flex;
        gap: 10px;
        figure {
          flex: 1;
          min-width: 0;
          margin: 0;
          figcaption { margin-bottom: 5px; font-weight: 600; }
          .preview {
            display: grid;
            place-items: center;
            background: #141617;
            height: clamp(120px, 23vh, 260px);
            border-radius: 10px;
            overflow: hidden;
            position: relative;
            color: #e5e7e8;
            img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
            button {
              position: absolute;
              right: 6px;
              top: 6px;
              padding: 3px 8px;
              border-radius: 6px;
              background: #141617c9;
              border: 1px solid #ffffff40;
              font-size: 12px;
            }
          }
        }
      }
      details {
        summary { cursor: pointer; }
        p { white-space: pre-wrap; margin-top: 6px; }
      }
      .actions { gap: 8px; strong { margin-right: auto; } }
      dl {
        display: grid;
        margin: 0;
        div {
          display: grid;
          grid-template-columns: 72px 48px minmax(0, 1fr);
          gap: 10px;
          border-top: 1px solid var(--el-border-color-lighter);
          padding: 8px 0;
          dd { margin: 0; overflow-wrap: anywhere; }
          dt { font-weight: 600; }
        }
      }
      .suggestion {
        background: var(--el-fill-color-light);
        border-radius: 8px;
        padding: 10px 12px;
        color: inherit;
        strong { display: block; margin-bottom: 3px; }
      }
    }
  }
  footer {
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 12px;
    p { flex: 1 1 240px; font-size: 12px; }
  }
  .bad, [role="alert"] { color: var(--el-color-danger); }
  .uncertain { color: var(--el-color-warning); }
  .ok { color: var(--el-color-success); }
  @media (max-width: 720px) {
    .reviewLayout {
      grid-template-columns: 1fr;
      nav .rowList { max-height: 120px; }
      .detail { max-height: none; .images { flex-wrap: wrap; figure { min-width: 144px; } } }
    }
  }
}
</style>
