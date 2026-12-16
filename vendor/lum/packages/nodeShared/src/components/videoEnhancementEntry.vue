<template>
  <el-button v-if="!inline" :text="!target" :size="target ? 'small' : undefined" :icon="!target && !editable ? IconBadgeHd : undefined" :title="!target && !editable ? '高清视频超分' : undefined" :disabled="disabled || creating || !getCanvasActive() || !!target && !file" @click.stop="open">
    {{ editable ? '创建可编辑副本' : target ? target.data.videoEnhancementAttempt ? '查看报价与任务' : '配置超分' : '高清' }}
  </el-button>
  <videoEnhancementPanel v-if="(inline || opened || dispatching) && target" :key="file?.url" :visible="opened" :node="node" :file="file" :target="target" :inline="inline" @dispatching="setDispatching" @close="close" />
</template>

<script setup lang="ts">
import { defineAsyncComponent, inject, nextTick, ref, watch } from "vue";
import { ElButton, ElMessage } from "element-plus";
import { IconBadgeHd } from "@tabler/icons-vue";
import { useVueFlow, type GraphNode } from "@vue-flow/core";
import type { NodeMediaValue } from "@lum/nodes-scaffold/runtime";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";

import { enhancementBounds, enhancementError, nextEnhancementPosition, videoEnhancementNodeType } from "../videoEnhancement";

const props = defineProps<{ node: GraphNode; file?: NodeMediaValue; target?: GraphNode; disabled?: boolean; inline?: boolean; editable?: boolean }>();
const emit = defineEmits<{ dispatching: [active: boolean] }>();
const dispatching = ref(false);
function setDispatching(active: boolean) {
  dispatching.value = active;
  emit("dispatching", active);
}
const videoEnhancementPanel = defineAsyncComponent(() => import("./videoEnhancementPanel.vue"));
const getCanvasActive = inject("nodeCanvasActive", () => true);
const getPersistence = useNodePersistence();
const flow = useVueFlow();
const batchHistory = inject<(action: () => Promise<void>) => Promise<void>>("batchCanvasHistory", action => action());
const opened = ref(false);
const creating = ref(false);
function close() { opened.value = false; }
async function open() {
  if (props.disabled || creating.value || !getCanvasActive()) return;
  if (props.target) { opened.value = !!props.file; return; }
  const context = getPersistence?.(), source = props.node;
  if (!context || flow.findNode(source.id) !== source) return;
  if (!flow.nodeTypes?.value?.[videoEnhancementNodeType]) { ElMessage.error("请先启用视频节点插件"); return; }
  creating.value = true;
  try {
    const existingDraft = !props.editable && flow.getEdges.value.filter(edge => edge.source === source.id && edge.sourceHandle === "video" && edge.targetHandle === "derivedFrom")
      .map(edge => flow.findNode(edge.target)).find(node => node?.type === videoEnhancementNodeType && node.data.videoEnhancementDraft && !node.data.videoEnhancementAttempt);
    const id = existingDraft ? existingDraft.id : crypto.randomUUID();
    const file = props.file;
    if (props.editable && !file) return;
    if (!existingDraft) {
      await batchHistory(async () => {
        const position = nextEnhancementPosition(source, flow.getNodes.value.map(enhancementBounds));
        const data = props.editable && file ? { label: "超分视频 · 编辑副本", outputs: { video: { dataType: "VIDEO", value: { url: file.url, mimeType: file.mimeType } } } } : { label: "视频超分", videoEnhancementDraft: true };
        flow.addNodes({ id, type: videoEnhancementNodeType, position, data });
        flow.addEdges({ id: crypto.randomUUID(), source: source.id, sourceHandle: "video", target: id, targetHandle: "derivedFrom" });
      });
      await context.save();
    }
    await nextTick();
    const current = getPersistence?.(), child = flow.findNode(id);
    if (!child || !getCanvasActive() || context.directory !== current?.directory || context.canvasPath !== current.canvasPath) return;
    flow.removeSelectedElements();
    flow.addSelectedNodes([child]);
    flow.nodesSelectionActive.value = false;
    void flow.fitView({ nodes: [source.id, id], padding: 0.2, maxZoom: 1, duration: 180 });
  } catch (error) { ElMessage.error(enhancementError(error)); }
  finally { creating.value = false; }
}
watch([() => props.node, () => props.file, () => props.file?.url, () => props.file?.mimeType, () => props.disabled,
  () => getPersistence?.()?.directory, () => getPersistence?.()?.canvasPath, getCanvasActive], close, { flush: "sync" });
</script>
