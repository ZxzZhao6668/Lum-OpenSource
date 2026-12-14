<template>
  <el-dialog v-model="visible" title="画布节点搜索" width="min(480px, calc(100vw - 32px))" alignCenter appendToBody @opened="searchInput?.focus()">
    <div class="nodeSearch">
      <el-radio-group v-model="mode" aria-label="搜索方式">
        <el-radio-button value="keyword">关键词</el-radio-button>
        <el-radio-button value="semantic">语义</el-radio-button>
      </el-radio-group>
      <el-input
        ref="searchInput"
        v-model="query"
        :prefixIcon="IconSearch"
        :placeholder="mode === 'keyword' ? '搜索节点名称或类型' : '描述要找的画面'"
        :maxlength="mode === 'semantic' ? 2048 : undefined"
        aria-label="搜索画布节点"
        aria-controls="canvasSearchResults"
        :aria-activedescendant="results[activeIndex] ? `canvasSearchResult-${activeIndex}` : undefined"
        clearable
        @keydown="navigateResults" />
      <template v-if="mode === 'semantic'">
        <div class="searchActions">
          <el-button type="primary" :loading="busy" :disabled="!query.trim() || !images.length" @click="searchImages">搜索画面</el-button>
          <el-button v-if="busy" @click="resetSemantic">取消</el-button>
        </div>
        <p v-if="!images.length">当前画布没有可检索的本地图片或拉片关键帧。</p>
        <p v-else-if="images.length > limit">当前有 {{ images.length }} 个图片节点，本次检索前 {{ limit }} 个。</p>
        <p v-if="notice" role="status">{{ notice }}</p>
        <p v-if="issue" role="alert">{{ issue }} 请在「设置 → Chinese-CLIP」检查默认模型和推理组件。</p>
      </template>
      <div id="canvasSearchResults" ref="resultList" class="resultList" role="listbox" aria-label="画布节点">
        <button
          v-for="(item, index) in results"
          :id="`canvasSearchResult-${index}`"
          :key="item.node.id"
          class="nodeResult"
          :title="item.label"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="activeIndex === index"
          @mouseenter="activeIndex = index"
          @click="selectNode(index)">
          <component :is="getNodeIcon(item.node.type) ?? IconBox" class="nodeIcon" :size="16" aria-hidden="true" />
          <span class="nodeLabel">{{ item.label }}</span>
          <span v-if="item.label !== typeLabel(item.node.type)" class="nodeType">{{ typeLabel(item.node.type) }}</span>
        </button>
        <p v-if="!results.length && (mode === 'keyword' || searched)" class="empty">没有匹配的节点</p>
      </div>
      <div v-if="results.length" class="searchHint"><span>{{ results.length }} 个节点</span><span>↑ ↓ 选择　Enter 定位</span></div>
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch } from "vue";
import axios from "axios";
import { translate } from "@lum/i18n/vue";
import { useVueFlow } from "@vue-flow/core";
import { IconBox, IconSearch } from "@tabler/icons-vue";
import { getNodeIcon } from "../loadNodeComponent";
import type { InputInstance } from "element-plus";

const props = defineProps<{ disabled?: boolean; directory?: string; canvasId?: string; nodeOptions: { type: string; label: string }[] }>();
const typeLabels = computed(() => new Map(props.nodeOptions.map(node => [node.type, node.label])));
function typeLabel(type?: string) {
  if (type === "canvasGroup") return translate("分组");
  return typeLabels.value.get(type ?? "") || type?.replace(/^remote-/, "") || translate("未命名节点");
}
const emit = defineEmits<{ showRelations: [id: string] }>();
const flow = useVueFlow();
const visible = ref(false);
const query = ref("");
const activeIndex = ref(0);
const searchInput = ref<InputInstance>();
const resultList = ref<HTMLElement>();
const mode = ref<"keyword" | "semantic">("keyword");
const limit = 2048;
const images = computed(() => flow.getNodes.value.flatMap(node => {
  const output = node.data.outputs?.image;
  const path = output?.value?.url;
  if (node.hidden || output?.dataType !== "IMAGE" || typeof path !== "string" || !path || /[:\\?#\u0000-\u001f]/.test(path)
    || path.split("/").some(part => !part || part === "." || part === "..")) return [];
  return [{ id: node.id, path }];
}));
const rankings = ref<{ id: string; path: string }[]>([]);
const busy = ref(false);
const searched = ref(false);
const notice = ref("");
const issue = ref("");
let current: AbortController | undefined;

function resetSemantic() {
  current?.abort();
  current = undefined;
  rankings.value = [];
  issue.value = notice.value = "";
  searched.value = busy.value = false;
  activeIndex.value = 0;
}

async function searchImages() {
  if (props.disabled || !props.directory || !query.value.trim() || !images.value.length) return;
  resetSemantic();
  const controller = new AbortController();
  current = controller;
  busy.value = true;
  const items = images.value.slice(0, limit);
  const paths = new Map(items.map(item => [item.id, item.path]));
  try {
    const { data } = await axios.post<{ code: number; message?: string; data: { matches: { id: string; score: number }[]; skipped: number } }>(
      "/api/chineseClip/search", { directory: props.directory, query: query.value.trim(), items },
      { signal: controller.signal, headers: { "x-lum-workspace": "1" } });
    if (current !== controller) return;
    if (data.code !== 200 || !Array.isArray(data.data?.matches)) throw new Error(data.message || "语义搜索失败");
    rankings.value = data.data.matches.flatMap(match => paths.has(match.id) ? [{ id: match.id, path: paths.get(match.id)! }] : []);
    searched.value = true;
    if (data.data.skipped) notice.value = `已跳过 ${data.data.skipped} 项无法读取的图片。`;
  } catch (error) {
    if (current === controller) issue.value = axios.isAxiosError(error) ? error.response?.data?.message || error.message : error instanceof Error ? error.message : "语义搜索失败";
  } finally {
    if (current === controller) busy.value = false;
  }
}

watch([mode, query, visible, () => props.directory, () => props.canvasId], resetSemantic, { flush: "sync" });
onScopeDispose(resetSemantic);
const results = computed(() => {
  if (mode.value === "semantic") return rankings.value.flatMap(({ id, path }) => {
    const node = flow.findNode(id);
    return node && !node.hidden && node.data.outputs?.image?.value?.url === path
      ? [{ node, label: String(node.data.label || typeLabel(node.type)) }] : [];
  });
  const keyword = query.value.trim().toLocaleLowerCase();
  return flow.getNodes.value.filter(node => !node.hidden).map(node => ({
    node, label: String(node.data.label || typeLabel(node.type)),
  })).filter(item => `${item.label} ${item.node.type} ${typeLabel(item.node.type)} ${item.node.id}`.toLocaleLowerCase().includes(keyword));
});
watch(query, () => { activeIndex.value = 0; });
watch(activeIndex, async index => {
  await nextTick();
  resultList.value?.children[index]?.scrollIntoView({ block: "nearest" });
});
watch(() => props.disabled, disabled => { if (disabled) visible.value = false; });

function open() {
  if (props.disabled) return;
  query.value = "";
  activeIndex.value = 0;
  visible.value = true;
}

function navigateResults(event: Event | KeyboardEvent) {
  if (!(event instanceof KeyboardEvent) || event.isComposing || !["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) return;
  event.preventDefault();
  if (event.key === "Enter" && mode.value === "semantic" && !searched.value) {
    if (!busy.value) void searchImages();
    return;
  }
  if (event.key === "ArrowDown") activeIndex.value = Math.min(activeIndex.value + 1, results.value.length - 1);
  else if (event.key === "ArrowUp") activeIndex.value = Math.max(activeIndex.value - 1, 0);
  else void selectNode(activeIndex.value);
}

async function selectNode(index: number) {
  const node = results.value[index]?.node;
  if (!node || props.disabled) return;
  const showRelations = mode.value === "semantic";
  visible.value = false;
  flow.removeSelectedElements();
  flow.addSelectedNodes([node]);
  flow.nodesSelectionActive.value = false;
  await nextTick();
  await flow.fitView({ nodes: [node.id], padding: 0.4, maxZoom: 1.4, duration: 200 });
  if (showRelations && !props.disabled && flow.findNode(node.id) === node) emit("showRelations", node.id);
}

defineExpose({ open });
</script>

<style lang="scss" scoped>
.nodeSearch {
  display: flex;
  flex-direction: column;
  gap: 12px;

  p { margin: 0; color: var(--lum-muted); font-size: 13px; line-height: 1.65; overflow-wrap: anywhere; }
  p[role="alert"] { color: var(--el-color-danger); }
  .searchHint {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 6px;
    border-top: 1px solid var(--lum-line);
    padding-top: 10px;
    font-size: 12px;
    color: var(--lum-muted);
  }
  .resultList {
    max-height: min(360px, 50vh);
    overflow-y: auto;

    .nodeResult {
      display: flex;
      align-items: center;
      box-sizing: border-box;
      gap: 10px;
      width: 100%;
      padding: 10px 12px;
      border: 0;
      border-radius: 8px;
      background: transparent;
      color: var(--el-text-color-primary);
      font: inherit;
      text-align: left;
      cursor: pointer;

      &[aria-selected="true"] {
        background: var(--lum-accent-soft);
        .nodeIcon { color: var(--lum-link); }
      }
      .nodeIcon { flex-shrink: 0; color: var(--lum-muted); }
      .nodeLabel, .nodeType { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .nodeLabel { flex: 1; }
      .nodeType { max-width: 40%; color: var(--lum-muted); font-size: 12px; }
    }
    .empty { margin: 24px 0; color: var(--el-text-color-secondary); text-align: center; }
  }
}
</style>
