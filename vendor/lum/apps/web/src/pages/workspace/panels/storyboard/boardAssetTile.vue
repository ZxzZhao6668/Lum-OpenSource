<template>
  <div class="assetTile" :class="{selected,portrait,look:entry.kind==='look'}">
    <button class="open" @click="emit('edit',entry)" :aria-label="entryLabels[entry.kind]+' '+entry.name" :aria-pressed="selected">
      <mentionThumbnail v-if="image" :directory="directory" :thumbnail="{url:image.path,mimeType:image.mimeType}" />
      <icon-photo v-else class="empty" :size="26" /><span class="name" :title="entry.name">{{ entry.name || entryLabels[entry.kind] }}</span>
    </button>
    <button class="remove" @click="emit('remove',entry)" :aria-label="'移除'+entry.name">×</button>
    <div v-if="image" class="tileTools"><button @click="emit('preview',image,entry)" :aria-label="'放大'+entry.name"><icon-zoom-in :size="15"/></button>
      <button @click="emit('reference',entry)" :aria-label="'引用'+entry.name"><icon-link :size="15"/></button></div>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { IconPhoto, IconZoomIn, IconLink } from "@tabler/icons-vue";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import { adoptedRecord, entryLabels, type AssetEntry, type AssetMedia } from "./boardAssetCatalog";
const props=defineProps<{entry:AssetEntry;directory:string;selected?:boolean;portrait?:boolean}>();
const emit=defineEmits<{edit:[entry:AssetEntry];remove:[entry:AssetEntry];preview:[image:AssetMedia,entry:AssetEntry];reference:[entry:AssetEntry]}>();
const image=computed(()=>adoptedRecord(props.entry)?.image);
</script>
<style scoped lang="scss">
.assetTile {position:relative;min-width:0;overflow:hidden;border:1px solid var(--studio-line);border-radius:8px;background:var(--studio-soft);
  &.selected {border-color:var(--studio-accent);box-shadow:0 0 0 1px var(--studio-accent);}
  &:hover:not(.selected) {border-color:var(--studio-muted);}
  &:focus-within {outline:2px solid var(--studio-accent);outline-offset:1px;}
  .open:focus-visible {outline:2px solid var(--studio-accent);outline-offset:-2px;}
  @media (hover:hover) and (pointer:fine) {
    &:not(:hover):not(:focus-within) .remove {opacity:0;pointer-events:none;}
  }
  button {cursor:pointer;color:inherit;font:inherit;} .open {position:relative;display:grid;place-items:center;width:100%;height:100%;min-height:65px;padding:0;border:0;background:transparent;}
  .mentionThumbnail {position:absolute;inset:0;height:100%;width:100%;border-radius:0;background:#17191a;}
  .open .mentionThumbnail :deep(img){object-fit:contain;} &.portrait .open .mentionThumbnail :deep(img){object-fit:cover;}
  .empty {color:var(--studio-muted);} .name {position:absolute;bottom:0;left:0;right:0;text-align:left;padding:6px 7px 5px;background:linear-gradient(transparent,#080909d9);color:#fff;font-size:12px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:0 1px 2px #000;}
  .remove,.tileTools button {display:grid;place-items:center;border:0;background:#141615b8;color:white;border-radius:50%;padding:0;width:24px;height:24px;}
  .remove {position:absolute;right:4px;top:4px;} .tileTools {position:absolute;bottom:28px;left:5px;display:flex;gap:4px;visibility:hidden;} &:hover .tileTools,&:focus-within .tileTools{visibility:visible;}
  @media (hover:none) {.tileTools {visibility:visible;}}

  &.portrait {
    .open .mentionThumbnail :deep(img) {object-position:center 30%;}
    .name {background:rgb(8 9 9 / 76%);}
    &:hover .name,&:focus-within .name {padding-right:58px;}
    .tileTools {bottom:4px;left:auto;right:5px;}
  }

  &:not(.look) .open:has(.empty) .name {background:var(--studio-paper);color:var(--studio-ink);text-shadow:none;}
  &.look {
    .open {grid-template-rows:minmax(0,1fr) auto;min-height:0;}
    .mentionThumbnail {position:static;min-height:0;}
    .name {position:static;align-self:stretch;width:100%;box-sizing:border-box;background:var(--studio-soft);color:var(--studio-ink);text-shadow:none;}
  }
}
</style>
