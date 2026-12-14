<template>
  <div class="gallery">
    <div class="heading">
      <h3>美术风格</h3>
      <button type="button" :disabled="disabled || !value" @click="choose(undefined)">
        <icon-restore :size="14" aria-hidden="true" />
        {{ project ? "沿用原设置" : "跟随上层设定" }}
      </button>
    </div>
    <div class="artGrid" role="group" aria-label="美术风格">
      <button v-for="art in artStyles" :key="art.id" type="button" :disabled="disabled" :title="art.prompt"
        :aria-pressed="value === art.id" @click="choose(art.id)">
        <span class="sample" aria-hidden="true">
          <span v-if="art.id !== 'custom'" class="still" :style="{ backgroundPosition: positions[art.id] }" />
          <span v-else class="custom"><icon-brush :size="25" stroke="1.6" /></span>
          <span v-if="value === art.id" class="tick"><icon-check :size="14" stroke="3" /></span>
        </span>
        <span>{{ art.name }}</span>
      </button>
    </div>
    <p aria-live="polite">
      <template v-if="active"><strong v-if="!value">跟随{{ active.name }} · </strong>{{ active.prompt }}</template>
      <template v-else>点选画风后应用到指定范围。示例图只用于对比，不会作为生成参考。</template>
    </p>
  </div>
</template>

<script setup lang="ts">
import { IconBrush, IconCheck, IconRestore } from "@tabler/icons-vue";
import { artStyles, type ArtStyleId } from "@lum/node-shared/artStyle";

const value = defineModel<ArtStyleId>();
defineProps<{ disabled: boolean; project: boolean; active?: typeof artStyles[number] }>();
const emit = defineEmits<{ change: [] }>();

// 示例图固定为三行三列，按风格 ID 定位，选项调序时画面仍然对应。
const positions = {
  live: "0% 0%", guomanSanwei: "50% 0%", cartoon3d: "100% 0%",
  anime: "0% 50%", guofengErwei: "50% 50%", western: "100% 50%",
  shuimoXieyi: "0% 100%", toon3d: "50% 100%", clay: "100% 100%",
};
function choose(next?: ArtStyleId) {
  if (value.value === next) return;
  value.value = next;
  emit("change");
}
</script>

<style scoped lang="scss">
.gallery {
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
    h3 { margin: 0; font-size: 15px; }
    button {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 0;
      font-size: 12px;
      color: var(--directorMuted);
      background: none;
      border: none;
      &:hover:not(:disabled) { color: var(--directorText); }
    }
  }
  p { margin: 12px 0 0; color: var(--directorMuted); font-size: 12px; }
  .artGrid {
    display: grid;
    grid-template-columns: repeat(5,minmax(0,1fr));
    gap: 13px 12px;
    button {
      display: flex;
      flex-direction: column;
      align-items: stretch;
      justify-content: flex-start;
      gap: 6px;
      min-width: 0;
      padding: 0;
      font-size: 13px;
      line-height: 1.4;
      font-weight: 500;
      color: var(--directorText);
      background: none;
      border: 0;
      &:hover .sample { box-shadow: 0 0 0 1px var(--directorMuted); }
      &[aria-pressed=true] {
        font-weight: 650;
        .sample { box-shadow: 0 0 0 2px var(--lum-surface), 0 0 0 4px var(--directorLink); }
      }
    }
    .sample {
      display: block;
      position: relative;
      aspect-ratio: 3 / 2;
      border-radius: 8px;
      overflow: hidden;
      background: var(--directorFill);
    }
    .still {
      position: absolute;
      inset: -1.5%;
      background: url("/director/artExamples.webp") no-repeat;
      background-size: 300% 300%;
    }
    .custom {
      display: grid;
      position: absolute;
      inset: 0;
      place-items: center;
      border-radius: inherit;
      border: 1px dashed color-mix(in srgb, var(--directorMuted) 55%, var(--directorBorder));
      color: var(--directorMuted);
    }
    .tick {
      position: absolute;
      display: grid;
      place-items: center;
      right: 6px;
      top: 6px;
      width: 19px;
      height: 19px;
      border-radius: 50%;
      background: var(--directorAccent);
      color: var(--directorOnAccent);
      box-shadow: 0 1px 5px #0004;
    }
    @media (min-width: 741px) and (max-width: 896px), (max-width: 560px) {
      grid-template-columns: repeat(3,minmax(0,1fr));
    }
    @media (max-width: 370px) { grid-template-columns: 1fr 1fr; }
  }
}
</style>
