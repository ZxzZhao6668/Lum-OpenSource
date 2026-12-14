<template>
  <el-button v-if="available" text :icon="IconSparkles" :disabled="disabled" :title="'在当前节点展开' + kind + '生成，保留现有素材和连线'"
    @click.stop="open">{{ kind }}生成</el-button>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { useNode, useVueFlow } from "@vue-flow/core";
import { ElButton } from "element-plus";
import { IconSparkles } from "@tabler/icons-vue";
import type { NodeHandle } from "@lum/nodes-scaffold/runtime";

const props = defineProps<{ kind: "图片" | "视频" | "音频"; disabled?: boolean }>();
const { node } = useNode();
const flow = useVueFlow();
const type = computed(() => ({ 图片: "remote-imageGenerationNode", 视频: "remote-videoGenerationNode", 音频: "remote-audioGenerationNode" })[props.kind]);
const available = computed(() => {
  const handles = (flow.nodeTypes?.value?.[type.value] as { handles?: NodeHandle[] } | undefined)?.handles;
  if (!handles || node.data.writingSource || node.data.imageWorkbenchCrop || node.data.storyboardShotId || node.data.videoContinuationResult || node.data.mediaTask) return false;
  // 有专用来源关系的节点保留其原有处理流程，不能将关系线改成模型输入。
  return flow.getEdges.value.every(edge =>
    (edge.target !== node.id || handles.some(handle => handle.type === "target" && handle.id === edge.targetHandle)) &&
    (edge.source !== node.id || handles.some(handle => handle.type === "source" && handle.id === edge.sourceHandle)));
});
function open() {
  if (!available.value || props.disabled || flow.findNode(node.id) !== node) return;
  flow.updateNode(node.id, { type: type.value, data: { ...node.data, mediaPanelOpen: true, mediaImported: true } });
}
</script>
