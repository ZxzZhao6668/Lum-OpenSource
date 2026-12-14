<template>
  <el-select v-if="levels.length" class="codexThinking" :modelValue="level && levels.includes(level) ? level : ''"
    :disabled="disabled" size="small" aria-label="Codex 推理档位" @update:modelValue="level = $event || undefined">
    <el-option value="" label="推理：默认" />
    <el-option v-for="item in levels" :key="item" :value="item" :label="`推理：${thinkingLevelLabels[item] ?? item}`" />
  </el-select>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { ElOption, ElSelect } from "element-plus";
import type { NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { thinkingLevelLabels } from "../useTextModel";

const props = defineProps<{ model?: NodeAiModel; disabled?: boolean }>();
const level = defineModel<string>();
const levels = computed(() => props.model?.protocol === "lum-codex" ? props.model.reasoningLevels ?? [] : []);
</script>

<style scoped>
.codexThinking { flex: 0 0 110px; width: 110px; min-width: 0; }
</style>
