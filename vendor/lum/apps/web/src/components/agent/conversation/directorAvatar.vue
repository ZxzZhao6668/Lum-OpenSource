<template>
  <span class="directorAvatar" aria-hidden="true">
    <span v-if="portrait" class="directorPortrait" :style="portrait"></span>
    <img v-else-if="directorId === 'auto'" class="directorLogo" src="/brand/lumLogo.png" alt="" draggable="false" />
    <icon-file-pencil v-else class="directorFallback" stroke="1.55" />
  </span>
</template>

<script lang="ts">
import type { CSSProperties } from "vue";
import narrativePortraitsUrl from "./directorPortraits/narrative.png";
import genrePortraitsUrl from "./directorPortraits/genre.png";
import productionPortraitsUrl from "./directorPortraits/production.png";
import deliveryPortraitsUrl from "./directorPortraits/delivery.png";

// Each portrait sheet has three columns and two rows, with the last cell unused.
const portraitSheets = [
  { url: narrativePortraitsUrl, ids: ["realistDrama", "verticalDrama", "dialoguePerformance", "documentaryInterview", "mysteryThriller"] },
  { url: genrePortraitsUrl, ids: ["atmosphericHorror", "lightComedy", "romanticDrama", "historicalDrama", "easternFantasy"] },
  { url: productionPortraitsUrl, ids: ["scienceFiction", "actionSpectacle", "animationStoryboard", "largeScaleScenes", "virtualSetCoverage"] },
  { url: deliveryPortraitsUrl, ids: ["longTakeBlocking", "productCommercial", "musicVideoRhythm", "continuityReview", "videoPromptDirection"] },
];
const directorPortraits = new Map<string, CSSProperties>(portraitSheets.flatMap(({ url, ids }) => ids.map((id, index) => [
  id,
  { backgroundImage: `url("${url}")`, backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 100}%` },
] as const)));
</script>

<script setup lang="ts">
import { computed } from "vue";
import { IconFilePencil } from "@tabler/icons-vue";

const props = defineProps<{ directorId: string }>();
const portrait = computed(() => directorPortraits.get(props.directorId));
</script>

<style lang="scss" scoped>
.directorAvatar {
  display: grid;
  width: var(--directorAvatarSize, 34px);
  height: var(--directorAvatarSize, 34px);
  flex-shrink: 0;
  box-sizing: border-box;
  place-items: center;
  overflow: hidden;
  border: 1px solid var(--el-border-color-light);
  border-radius: 50%;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);

  .directorPortrait {
    width: 100%;
    height: 100%;
    background-repeat: no-repeat;
    background-size: 300% 200%;
  }

  .directorLogo { width: 84%; height: 84%; object-fit: contain; pointer-events: none; }
  .directorFallback { width: 50%; height: 50%; }
}
</style>
