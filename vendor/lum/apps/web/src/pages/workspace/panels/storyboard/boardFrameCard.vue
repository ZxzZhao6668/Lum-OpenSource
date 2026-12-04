<template>
  <figure class="boardFrameCard" :class="{ compact }">
    <figcaption><span v-for="(part, i) in heading" :key="i">{{ part }}</span></figcaption>
    <div class="picture" :style="{ aspectRatio: ratio.replace(':', '/') }">
      <mentionThumbnail v-if="frame.imagePath" :directory="directory" :thumbnail="{ url: frame.imagePath, mimeType: mediaMimeTypes[frame.imagePath.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png' }" />
      <p v-else>{{ frame.scene || '等待分镜画面' }}</p>
    </div>
    <dl><div v-for="row in rows" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.text }}</dd></div></dl>
  </figure>
</template>

<script setup lang="ts">
import { computed } from "vue";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import { mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import { boardCardHeading, boardCardRows } from "./boardCard";
import type { BoardFrame } from "./boardTimelineModel";

const props = defineProps<{ frame: BoardFrame; index: number; directory: string; ratio: string; compact?: boolean }>();
const heading = computed(() => boardCardHeading(props.frame, props.index));
const rows = computed(() => boardCardRows(props.frame));
</script>

<style scoped lang="scss">
.boardFrameCard {
  margin: 0;
  width: 100%;
  overflow: hidden;
  text-align: left;
  color: #f6f7f9;
  background: #272c32;
  border-radius: 5px;

  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: 3px 12px;
    padding: 8px 10px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    background: #15191e;
  }
  .picture {
    position: relative;
    display: grid;
    width: 100%;
    min-height: 50px;
    max-height: 390px;
    place-items: center;
    overflow: hidden;
    background: #171b20;
    filter: grayscale(1);

    :deep(.mentionThumbnail) { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 0; background: none; }
    :deep(img) { object-fit: contain; }
    p { margin: 8px 12px; font-size: 12px; }
  }
  dl {
    margin: 0;
    padding: 3px 10px 8px;

    > div { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 5px; padding: 6px 0; border-bottom: 1px solid #424950; }
    dt { font-weight: 650; }
    dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  }
  &.compact {
    font-size: 11px; line-height:1.45;
    figcaption { padding: 5px 8px; gap: 2px 9px; align-items:center; }
    figcaption span:first-child { font-size:12px; letter-spacing:.04em; }
    .picture {max-height:clamp(145px,22vh,235px);}
    dl { padding: 0 6px 4px; }
    dl > div { grid-template-columns: 5em minmax(0, 1fr); padding: 3px 0; }
    dd { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  }
}
</style>
