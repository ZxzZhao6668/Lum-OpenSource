<template>
  <div class="designView">
    <p class="summary">{{ design.summary }}</p>
    <details open>
      <summary>人物关系图 · {{ design.relationships.length }}</summary>
      <p v-if="!nodes.length" class="empty">本集没有明确的人物关系。</p>
      <div v-else class="network">
        <svg v-if="nodes.length <= 12" viewBox="0 0 320 220" role="img" aria-label="人物关系图，关系方向和变化见下方列表">
          <line v-for="(edge, index) in edges" :key="index" :x1="edge.from.x" :x2="edge.to.x" :y1="edge.from.y" :y2="edge.to.y"
            :class="{ highlighted: focus === index }" />
          <g v-for="node in nodes" :key="node.name" :class="{ highlighted: focus !== undefined && [edges[focus]?.from.name, edges[focus]?.to.name].includes(node.name) }">
            <title>{{ node.name }}</title>
            <rect :x="node.x - 34" :y="node.y - 12" width="68" height="24" rx="12" />
            <text :x="node.x" :y="node.y + 4">{{ node.name.length > 5 ? node.name.slice(0, 4) + '…' : node.name }}</text>
          </g>
        </svg>
        <div v-for="(item, index) in design.relationships" :key="index" class="relation" tabindex="0" @focus="focus = index" @blur="focus = undefined" @mouseenter="focus = index" @mouseleave="focus = undefined">
          <b>{{ item.from }} → {{ item.to }}</b> {{ item.relation }}
        </div>
      </div>
    </details>
    <details open>
      <summary>情绪曲线 · {{ design.beats.length }} 个节拍</summary>
      <svg v-if="points.length" class="curve" viewBox="0 0 320 112" role="img" aria-label="按剧情顺序呈现情绪强度，从零到十">
        <g v-for="tick in [0, 5, 10]" :key="tick">
          <text x="10" :y="104 - tick * 9">{{ tick }}</text>
          <line x1="26" x2="310" :y1="100 - tick * 9" :y2="100 - tick * 9" />
        </g>
        <polyline :points="points.map(point => point.x + ',' + point.y).join(' ')" />
        <circle v-for="(point, i) in points" :key="i" :cx="point.x" :cy="point.y" r="3.5"><title>{{ point.beat.label }} · {{ point.beat.emotion }} {{ point.beat.intensity }}</title></circle>
      </svg>
      <ol><li v-for="(beat, index) in design.beats" :key="index"><b>{{ beat.emotion }} {{ beat.intensity }}/10</b> {{ beat.label }}</li></ol>
    </details>
    <details v-for="(label, key) in groups" :key="key">
      <summary>{{ label }} · {{ design[key].length }}</summary>
      <ol v-if="design[key].length"><li v-for="(item, index) in design[key]" :key="index">{{ item }}</li></ol>
      <p v-else class="empty">本次没有相关条目。</p>
    </details>
    <details open>
      <summary>本集资产 · {{ design.assets.length }}</summary>
      <p v-for="(item, index) in design.assets" :key="index"><b>{{ assetLabels[item.kind] }} · {{ item.name }}</b><br />{{ item.description }}</p>
      <slot />
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import type { EpisodeDesign } from "@lum/node-shared/scriptDocument";
import { assetLabels } from "./studio";

const props = defineProps<{ design: EpisodeDesign }>();
const groups = { foreshadowing: "伏笔与回收", logic: "剧情逻辑诊断", dialogue: "台词与潜台词", visual: "视觉化建议" };
const focus = ref<number>();
const nodes = computed(() => {
  const names = [...new Set(props.design.relationships.flatMap(item => [item.from, item.to]))];
  return names.map((name, i) => {
    const angle = (2 * i / names.length - 0.5) * Math.PI;
    return { name, x: 160 + Math.cos(angle) * 120, y: 110 + Math.sin(angle) * 94 };
  });
});
const edges = computed(() => {
  const byName = new Map(nodes.value.map(node => [node.name, node]));
  return props.design.relationships.map(item => ({ from: byName.get(item.from)!, to: byName.get(item.to)! }));
});
const points = computed(() => props.design.beats.map((beat, i, beats) => ({
  beat, x: beats.length === 1 ? 168 : 26 + 284 * i / (beats.length - 1), y: 100 - 9 * beat.intensity,
})));
</script>

<style lang="scss" scoped>
.designView {
  overflow-wrap: anywhere;
  .summary { white-space: pre-wrap; }
  .empty { color: var(--el-text-color-secondary); }
  details {
    padding: 10px 0;
    border-top: 1px solid var(--el-border-color-lighter);
    summary { cursor: pointer; font-weight: 600; color: var(--el-text-color-primary); }
    p { margin: 8px 0; }
    ol { margin: 8px 0 0; padding-left: 22px; }
    li + li { margin-top: 6px; }
    b { font-weight: 500; color: var(--el-color-primary); }
    svg {
      display: block;
      width: 100%;
      margin: 8px 0;
      text { fill: var(--el-text-color-regular); font-size: 12px; text-anchor: middle; }
      line { stroke: var(--el-border-color); stroke-width: 1.5; }
      rect { fill: var(--el-fill-color-light); stroke: var(--el-border-color); }
      polyline, circle, line.highlighted, .highlighted rect { stroke: var(--el-color-primary); stroke-width: 2; }
      polyline { fill: none; stroke-linejoin: round; }
      circle { fill: var(--el-bg-color); }
    }
    .network .relation {
      padding: 5px;
      border-radius: 5px;
      &:hover, &:focus { background: var(--el-fill-color-light); }
    }
  }
}
</style>
