<template>
  <figure class="boardFrameCard" :class="{ compact }">
    <figcaption><span v-for="(part, i) in heading" :key="i">{{ part }}</span>
      <span v-if="frame.directing" class="styleStatus">已采用导演设计</span>
      <span v-if="styleStatus" class="styleStatus">{{ styleStatus }}</span>
    </figcaption>
    <div class="picture" :style="{ aspectRatio: ratio.replace(':', '/') }">
      <mentionThumbnail v-if="frame.imagePath" :directory="directory" :thumbnail="{ url: frame.imagePath, mimeType: mediaMimeTypes[frame.imagePath.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png' }" />
      <p v-else>{{ frame.directing?.image || frame.scene || '等待分镜画面' }}</p>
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
const styleStatus = computed(() => {
  const record = props.frame.imageResult;
  if (!record?.stylization) return "";
  if (record.state === "pending") return "风格化进行中";
  if (record.state === "interrupted") return "风格化待取回";
  if (record.state === "failed") return "风格化失败";
  return record.path && props.frame.imagePath === record.stylization.source ? "风格化待采用" : "";
});
const rows = computed(() => boardCardRows(props.frame));
</script>

<style scoped lang="scss">
.boardFrameCard {
  margin: 0;
  width: 100%;
  overflow: hidden;
  text-align: left;
  color: var(--studio-ink);
  background: var(--studio-paper);
  border-radius: 10px;
  line-height: 1.55;

  figcaption {
    display: flex;
    flex-wrap: wrap;
    gap: 3px 12px;
    padding: 8px 10px;
    font-weight: 650;
    font-variant-numeric: tabular-nums;
    background: var(--studio-soft);
    border-bottom: 1px solid var(--studio-line);
    span:first-child { color: var(--studio-accent); }
  }
  .styleStatus { color: var(--studio-accent); font-weight: 500; }
  .picture {
    position: relative;
    display: grid;
    width: 100%;
    min-height: 50px;
    max-height: 390px;
    place-items: center;
    overflow: hidden;
    background: var(--studio-soft);
    &:has(.mentionThumbnail) { background: #151b1c; }

    :deep(.mentionThumbnail) { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 0; background: none; }
    :deep(img) { object-fit: contain; }
    p { margin: 8px 14px; color: var(--studio-muted); font-size: 13px; overflow-wrap: anywhere; }
  }
  dl {
    margin: 0;
    padding: 3px 10px 8px;

    > div { display: grid; grid-template-columns: 5em minmax(0, 1fr); gap: 5px; padding: 6px 0; border-bottom: 1px solid var(--studio-line); }
    > div:last-child { border-bottom: 0; }
    dt { color: var(--studio-muted); font-weight: 500; }
    dd { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  }
  &.compact {
    font-size: 12px; line-height:1.5;
    figcaption { padding: 7px 10px; gap: 2px 9px; align-items:center; }
    figcaption span:first-child { font-size:12px; letter-spacing:.04em; }
    .picture {max-height:clamp(145px,22vh,235px);}
    dl { padding: 2px 10px 6px; }
    dl > div { grid-template-columns: 5em minmax(0, 1fr); padding: 4px 0; }
    dd { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  }
}
</style>
