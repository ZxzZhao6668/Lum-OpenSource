<template>
  <aside v-if="root || selected" class="nodeRelations nodrag nopan nowheel" :class="{ expanded: !!root }" aria-label="节点关系" @dblclick.stop @contextmenu.stop>
    <el-button v-if="!root && selected" size="small" :icon="IconHierarchy" @click="open(selected.id)">只看相关节点</el-button>
    <template v-if="root && graph">
      <header>
        <strong :title="label(root)">{{ label(root) }}</strong>
        <el-button text size="small" :icon="IconX" aria-label="退出关系视图" title="退出关系视图" @click="close" />
      </header>
      <div class="relationContent">
        <p v-if="nodeModelLabel(root)">模型 · {{ nodeModelLabel(root) }}</p>
        <details v-if="prompt(root)"><summary>提示词</summary><p>{{ prompt(root) }}</p></details>
        <div v-for="section in sections" :key="section.name">
          <h4>{{ section.name }} · {{ section.rows.length }}</h4>
          <ul v-if="section.rows.length">
            <li v-for="node in section.rows" :key="node.id">
              <button type="button" :title="label(node)" @click="locate(node.id)">{{ label(node) }}</button>
              <small v-if="nodeModelLabel(node)">{{ nodeModelLabel(node) }}</small>
              <details v-if="prompt(node)"><summary>提示词</summary><p>{{ prompt(node) }}</p></details>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, watch, watchEffect } from "vue";
import { type GraphNode, useVueFlow } from "@vue-flow/core";
import { IconHierarchy, IconX } from "@tabler/icons-vue";
import { traceNodeRelations, nodeModelLabel } from "../nodeRelations";

const flow = useVueFlow();
const rootId = ref("");
const root = computed(() => rootId.value ? flow.findNode(rootId.value) : undefined);
const selected = computed(() => flow.getSelectedNodes.value.length === 1 && flow.getSelectedNodes.value[0]?.type !== "canvasGroup" ? flow.getSelectedNodes.value[0] : undefined);
const graph = computed(() => root.value ? traceNodeRelations(root.value.id, flow.edges.value) : undefined);
const sections = computed(() => !graph.value ? [] : [
  { name: "输入来源", rows: nodesFor(graph.value.inputs) },
  { name: "使用此节点", rows: nodesFor(graph.value.uses) },
]);
function label(node: GraphNode) { return String(node.data.label || node.type || node.id); }
function prompt(node: GraphNode) { return typeof node.data.prompt === "string" ? node.data.prompt.trim() : ""; }
function nodesFor(ids: Set<string>) {
  return [...ids].map(id => flow.findNode(id)).filter((node): node is GraphNode => !!node && !node.hidden);
}
function close() { rootId.value = ""; }
function open(id: string) { if (flow.findNode(id) && !flow.findNode(id)?.hidden) rootId.value = id; }
async function locate(id: string) {
  const node = flow.findNode(id);
  if (!node || node.hidden) return;
  flow.removeSelectedElements();
  flow.addSelectedNodes([node]);
  flow.nodesSelectionActive.value = false;
  await nextTick();
  await flow.fitView({ nodes: [id], padding: 0.4, maxZoom: 1.25, duration: 180 });
}
watch(root, node => { if (!node && rootId.value) close(); });

// Apply presentation only to Vue Flow's rendered elements. Canvas JSON, selection and undo history stay independent.
watchEffect(onCleanup => {
  const pane = flow.vueFlowRef.value, relation = graph.value;
  if (!pane || !relation) return;
  const visible = new Set(relation.nodeIds);
  for (const id of visible) {
    const parent = flow.findNode(id)?.parentNode;
    if (parent) visible.add(parent);
  }
  function paint(element: Element) {
    const id = element.getAttribute("data-id");
    if (!id) return;
    if (element.classList.contains("vue-flow__node")) element.toggleAttribute("data-lum-dimmed", !visible.has(id));
    if (element.classList.contains("vue-flow__edge")) element.toggleAttribute("data-lum-dimmed", !relation!.edgeIds.has(id));
  }
  const selector = ".vue-flow__node[data-id], .vue-flow__edge[data-id]";
  pane.querySelectorAll(selector).forEach(paint);
  const observer = new MutationObserver(records => {
    for (const record of records) for (const el of record.addedNodes) {
      if (!(el instanceof Element)) continue;
      if (el.matches(selector)) paint(el);
      else if (!el.closest(".vue-flow__node, .vue-flow__edge")) el.querySelectorAll(selector).forEach(paint);
    }
  });
  observer.observe(pane, { childList: true, subtree: true });
  onCleanup(() => { observer.disconnect(); pane.querySelectorAll("[data-lum-dimmed]").forEach(el => el.removeAttribute("data-lum-dimmed")); });
}, { flush: "post" });
onScopeDispose(close);
defineExpose({ open, close });
</script>

<style scoped lang="scss">
.nodeRelations {
  position: absolute; inset: 64px auto auto 16px; z-index: 4; pointer-events: auto;
  max-width: min(278px, calc(100% - 32px)); color: var(--el-text-color-primary);
  &.expanded { width: 258px; border: 1px solid var(--el-border-color); background: var(--el-bg-color-overlay); border-radius: 10px; box-shadow: var(--el-box-shadow-light); }
  header { display: flex; align-items: center; gap: 8px; padding: 5px 8px 5px 12px; border-bottom: 1px solid var(--el-border-color-lighter); }
  strong, li button { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  strong { flex: 1; }
  .relationContent { max-height: min(45dvh, 440px); padding: 8px 12px 12px; overflow: auto; font-size: 12px; }
  h4 { margin: 6px 0; font-size: 12px; color: var(--el-text-color-secondary); }
  ul { list-style: none; margin: 0; padding: 0; }
  li { padding: 3px 0; }
  li button { display: block; max-width: 100%; background: transparent; color: inherit; border: none; padding: 2px 0; text-align: left; cursor: pointer; }
  li button:hover { text-decoration: underline; }
  small, summary { color: var(--el-text-color-secondary); }
  summary { cursor: pointer; }
  p { margin: 4px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
}
:global(.vue-flow__node[data-lum-dimmed]) { opacity: .22; }
:global(.vue-flow__edge[data-lum-dimmed]) { opacity: .1; }
</style>
