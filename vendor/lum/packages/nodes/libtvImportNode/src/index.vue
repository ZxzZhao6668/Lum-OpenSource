<template>
  <nodeSkeleton v-bind="nodeProps" :topVisible="false" :fullscreenVisible="false" style="width: 360px">
    <form class="importPanel nodrag nopan nowheel" @submit.prevent="readLink" @keydown.stop @dblclick.stop>
      <details class="cliHelp">
        <summary>首次使用需安装 LibTV 官方 CLI · 操作说明</summary>
        <cliSetup />
      </details>
      <label :for="inputId">LibTV 画布分享链接</label>
      <el-input :id="inputId" v-model="link" type="url" placeholder="粘贴 LibTV 画布链接" :maxlength="2048" :disabled="adding" />
      <details v-if="pending.length">
        <summary>已导入 · 待补素材 {{ pending.length }} 个</summary>
        <ul><li v-for="item in pending" :key="item.id">{{ item.title }}</li></ul>
        <small>重新读取同一份分享链接可补齐空节点。手动换过的素材会保留。</small>
      </details>
      <template v-if="graph && stats">
        <p v-if="plan?.repeat" class="summary">已导入这份工作流 · {{ plan.ids.size ? "待补 "+plan.ids.size+" 份素材" : "无需重复追加" }}</p>
        <p v-else class="summary">可导入 {{ stats.addedNodes }} 个节点、{{ stats.addedEdges }} 条连线</p>
        <p v-if="stats.skippedNodes || stats.skippedEdges">将跳过 {{ stats.skippedNodes }} 个节点、{{ stats.skippedEdges }} 条连线<span v-if="stats.unsupportedKinds.length">（{{ stats.unsupportedKinds.join('、') }}）</span>。</p>
        <el-checkbox v-if="availableMedia" v-model="includeMedia" :disabled="adding || completed || !!pendingImport || plan?.repeat">同时复制 {{ availableMedia }} 个节点的素材</el-checkbox>
        <p v-if="unavailableMedia">{{ unavailableMedia }} 个节点的素材需要在 Lum 中补充。</p>
        <p v-if="stats.convertedTextNodes">{{ stats.convertedTextNodes }} 个剧本或分镜将作为可编辑文本导入。</p>
        <p v-for="warning in warnings" :key="warning">{{ warning }}</p>
        <details v-if="failures.length && includeMedia" open>
          <summary>{{ failures.length }} 个节点的素材复制失败</summary>
          <ul><li v-for="item in failures" :key="item.id">{{ item.title }}（{{ item.id }}） · {{ item.reason }}</li></ul>
        </details>
        <details v-if="graph.nodes.length">
          <summary>查看源节点（{{ graph.nodes.length }}）</summary>
          <ul><li v-for="item in graph.nodes" :key="item.id">{{ item.title || item.kind }} <small>{{ item.kind }}<template v-if="item.detailStatus && item.detailStatus !== '已读取'"> · {{ item.detailStatus }}</template></small></li></ul>
        </details>
      </template>
      <p v-if="errorText" class="errorText" role="alert">{{ errorText }}</p>
      <p v-if="status" role="status">{{ status }}</p>
      <div class="actions">
        <el-button nativeType="submit" :loading="reading" :disabled="adding || !link.trim()">{{ graph ? '重新读取' : '读取预览' }}</el-button>
        <el-button v-if="graph" type="primary" :loading="adding" :disabled="!stats?.addedNodes || completed || reading || (!pendingImport && plan?.repeat && !availableMedia)" @click="append(false)">{{ appendLabel }}</el-button>
      </div>
      <el-button v-if="failures.length && includeMedia && !completed && !pendingImport" :disabled="adding || reading" @click="append(true)">{{ plan?.repeat ? "仅补入成功项并跳过" : "确认保留节点并跳过" }} {{ failures.length }} 份失败素材</el-button>
      <el-button v-if="copying" @click="controller?.abort()">取消复制</el-button>
    </form>
  </nodeSkeleton>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, useId, watch } from "vue";
import { IconFileImport } from "@tabler/icons-vue";
import { ElButton, ElCheckbox, ElInput } from "element-plus";
import { nodeSkeleton, useNode } from "@lum/nodes-scaffold/runtime";
import { useImportGraph } from "./importGraph";
import { copyMedia, type SourceGraph } from "./importMedia";
import cliSetup from "./cliSetup.vue";

defineOptions({ inheritAttrs: false, icon: IconFileImport, handles: [] });
const { nodeProps, files } = useNode({ label: "导入 LibTV 工作流" });
const { importGraph, previewGraph, mediaPlan, pending } = useImportGraph();
const inputId = useId();
const link = ref("");
const graph = shallowRef<SourceGraph>();
const stats = computed(() => graph.value && previewGraph(graph.value));
const includeMedia = ref(true);
const plan = shallowRef<Awaited<ReturnType<typeof mediaPlan>>>();
const targets = computed(()=>graph.value?.nodes.filter(n=>plan.value?.ids.has(n.id)) ?? []);
const availableMedia = computed(() => targets.value.filter(n=>n.mediaTicket).length);
const unavailableMedia = computed(() => targets.value.filter(n => (n.hasAsset || plan.value?.repeat) && !n.mediaTicket).length);
const warnings = ref<string[]>([]);
const reading = ref(false);
const adding = ref(false);
const completed = ref(false);
const pendingImport = shallowRef<SourceGraph>();
const failures = ref<Awaited<ReturnType<typeof copyMedia>>>([]);
const appendLabel = computed(() => {
  if (completed.value) return "已导入";
  if (adding.value) return "正在导入";
  if (pendingImport.value) return "重试保存";
  if (failures.value.length && includeMedia.value) return "重试失败素材";
  return plan.value?.repeat ? (availableMedia.value ? "仅补齐缺失素材" : "无可补素材") : "追加到画布";
});
const copying = ref(false);
const errorText = ref("");
const status = ref("");
let controller: AbortController | undefined;

watch(link, () => {
  controller?.abort();
  reading.value = false;
  graph.value = undefined;
  pendingImport.value = undefined;
  failures.value = [];
  warnings.value = [];
  errorText.value = "";
  status.value = "";
  completed.value = false;
}, { flush: "sync" });
onScopeDispose(() => controller?.abort());

async function readLink() {
  if (reading.value || adding.value || !link.value.trim()) return;
  const request = new AbortController();
  controller = request;
  graph.value = undefined;
  pendingImport.value = undefined;
  failures.value = [];
  status.value = "";
  errorText.value = "";
  completed.value = false;
  reading.value = true;
  try {
    const response = await fetch("/api/libtv/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-lum-workspace": "1" },
      body: JSON.stringify({ url: link.value.trim() }),
      signal: request.signal,
    });
    if (!response.headers.get("content-type")?.includes("application/json")) throw new Error("请使用支持 LibTV 导入的 Lum 服务。");
    const result = await response.json();
    if (!response.ok || result.code !== 200) throw new Error(result.message || "读取 LibTV 画布失败。");
    if (!Array.isArray(result.data?.nodes) || !Array.isArray(result.data?.edges)) throw new Error("LibTV 返回的画布结构无法识别。");
    if (request.signal.aborted) return;
    const source:SourceGraph = { nodes: result.data.nodes, edges: result.data.edges };
    const current=await mediaPlan(source);
    if (request.signal.aborted) return;
    plan.value=current;
    if (current.repeat) includeMedia.value=true;
    completed.value=current.repeat && !current.ids.size;
    graph.value=source;
    warnings.value = (result.data.warnings ?? []).filter((value: unknown) => typeof value === "string");
  } catch (error) {
    if (!request.signal.aborted) errorText.value = error instanceof Error ? error.message : "读取失败，请重试。";
  } finally {
    if (controller === request) reading.value = false;
  }
}

async function append(acceptMissing: boolean) {
  if (adding.value || reading.value || completed.value || !graph.value) return;
  adding.value = true;
  errorText.value = "";
  const transfer = new AbortController();
  controller = transfer;
  try {
    const source = graph.value;
    const current = await mediaPlan(source);
    transfer.signal.throwIfAborted();
    if (!pendingImport.value && plan.value?.repeat!==current.repeat) throw Error("导入记录有变，请重新读取");
    plan.value=current;
    if (!pendingImport.value && !acceptMissing && includeMedia.value && availableMedia.value) {
      copying.value = true;
      failures.value = [];
      failures.value = await copyMedia({...source,nodes:targets.value}, files.getWorkspaceFiles(), transfer.signal, (done, total) => {
        status.value = `正在复制素材 ${done}/${total}`;
      });
      copying.value = false;
      if (failures.value.length) {
        status.value = `已复制 ${source.nodes.filter(n => n.media).length}/${availableMedia.value} 份素材。可重试失败项，或确认跳过后追加。`;
        return;
      }
    }
    transfer.signal.throwIfAborted();
    const imported = pendingImport.value ?? (includeMedia.value ? source : { ...source, nodes: source.nodes.map(n => ({ ...n, media: undefined })) });
    pendingImport.value = imported;
    const result = await importGraph(imported);
    status.value = result.addedNodes
      ? `已追加 ${result.addedNodes} 个节点、${result.addedEdges} 条连线。${includeMedia.value && availableMedia.value ? `已复制 ${imported.nodes.filter(n => n.media).length} 个节点的素材。` : ""}`
      : result.filledMedia ? `已为原有节点补入 ${result.filledMedia} 份素材。` : "这份工作流已导入。";
    pendingImport.value = undefined;
    completed.value = true;
  } catch (error) {
    status.value = transfer.signal.aborted ? "已取消复制。再次追加时会继续复制剩余素材。" : "";
    if (!transfer.signal.aborted) errorText.value = error instanceof Error ? error.message : "导入失败，请重试。";
  } finally { adding.value = false; copying.value = false; }
}
</script>

<style scoped>
.importPanel { display: grid; gap: 10px; padding: 14px; font-size: 13px; }
.importPanel label, .summary { font-weight: 600; }
.importPanel p { margin: 0; line-height: 1.5; overflow-wrap: anywhere; }
.importPanel summary { cursor: pointer; }
.importPanel ul { max-height: 140px; overflow: auto; padding-inline-start: 18px; margin: 6px 0 0; }
.importPanel li { overflow-wrap: anywhere; }
.importPanel small { color: var(--el-text-color-secondary); }
.importPanel .errorText { color: var(--el-color-danger); user-select: text; }
.actions { display: flex; justify-content: flex-end; }
</style>
