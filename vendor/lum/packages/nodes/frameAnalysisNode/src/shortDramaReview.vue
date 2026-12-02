<template>
  <el-dialog
    v-model="visible" title="核对短剧拆解" width="min(1040px, calc(100vw - 32px))" alignCenter appendToBody destroyOnClose
    :showClose="!saving" :closeOnClickModal="false" :closeOnPressEscape="!saving">
    <div class="review nodrag nopan nowheel" @pointerdown.stop @mousedown.stop @dblclick.stop @keydown.stop>
      <div class="reviewHeading">
        <label class="titleField"><span>剧名</span><el-input v-model="draft.title" :disabled="saving" aria-label="剧名" /></label>
        <p>{{ draft.scenes.length }} 场 · {{ shots.length }} 个镜头 · {{ draft.subtitles.length }} 条字幕</p>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" showIcon />
      <details v-if="unmatchedCues.length" class="unmatchedDetails" @toggle="onUnmatchedToggle">
        <summary>{{ unmatchedCues.length }} 条字幕在镜头时间范围外</summary>
        <template v-if="unmatchedOpen">
          <ol :start="(unmatchedPage - 1) * cuePageSize + 1">
            <li v-for="cue in unmatchedPageCues" :key="cue.id">
              <div class="cueRange">{{ formatCueTime(cue) }} · {{ subtitleSpeaker(cue) }}</div>
              <p>{{ cue.text }}</p>
            </li>
          </ol>
          <el-pagination v-if="unmatchedCues.length > cuePageSize" v-model:currentPage="unmatchedPage" :total="unmatchedCues.length" :pageSize="cuePageSize" layout="prev, pager, next" small />
        </template>
      </details>
      <div class="reviewLayout">
        <el-scrollbar class="shotNavigation" height="var(--shotNavHeight, min(55vh, 540px))">
          <nav aria-label="场次与镜头">
            <section v-for="scene in draft.scenes" :key="scene.shots[0].startMs" class="sceneGroup">
              <h3>{{ scene.name }}</h3>
              <button
                v-for="shot in scene.shots" :key="shot.startMs" type="button" class="shotButton"
                :class="{ selected: shot.startMs === selected?.shot.startMs }" :aria-pressed="shot.startMs === selected?.shot.startMs"
                @click="selectedStart = shot.startMs">
                <span>{{ shot.name }}</span>
                <small>{{ formatTime(shot.startMs) }} – {{ formatTime(shot.endMs) }}</small>
              </button>
            </section>
          </nav>
        </el-scrollbar>
        <el-scrollbar ref="detailScroll" height="min(55vh, 540px)">
          <div v-if="selected" class="shotDetails">
            <div class="sceneControls">
              <label><span>场次名称</span><el-input v-model="selected.scene.name" :disabled="saving" aria-label="场次名称" /></label>
              <el-button v-if="selected.shotIndex" :disabled="saving || draft.scenes.length >= shortDramaLimits.scenes" size="small" @click="splitScene">从此镜头分场</el-button>
              <el-button v-else-if="selected.sceneIndex" :disabled="saving" size="small" @click="mergeScene">并入上一场</el-button>
            </div>
            <label><span>镜头名称</span><el-input v-model="selected.shot.name" :disabled="saving" aria-label="镜头名称" /></label>
            <div v-if="selected.shot.imagePath" class="keyframePreview">
              <img v-if="previewUrl && !previewError" :src="previewUrl" :alt="`${selected.shot.name}关键帧`" @error="previewError = true" />
              <p v-else role="status">{{ previewError ? '关键帧无法读取' : '正在读取关键帧…' }}</p>
            </div>
            <label><span>镜头提示词</span><el-input v-model="selected.shot.prompt" type="textarea" :rows="3" :disabled="saving" aria-label="镜头提示词" /></label>
            <label><span>分镜对白</span><el-input v-model="selected.shot.dialogue" type="textarea" :rows="3" :disabled="saving" aria-label="分镜对白" /></label>
            <section class="sourceCues">
              <h3>原字幕</h3>
              <p v-if="!selectedCues.length" class="subtitleStatus">此镜头时间范围内没有字幕。</p>
              <ol v-else :start="(selectedPage - 1) * cuePageSize + 1">
                <li v-for="cue in selectedPageCues" :key="cue.id">
                  <div class="cueRange">{{ formatCueTime(cue) }} · {{ subtitleSpeaker(cue) }}</div>
                  <p>{{ cue.text }}</p>
                </li>
              </ol>
              <el-pagination v-if="selectedCues.length > cuePageSize" v-model:currentPage="selectedPage" :total="selectedCues.length" :pageSize="cuePageSize" layout="prev, pager, next" small />
            </section>
          </div>
        </el-scrollbar>
      </div>
    </div>
    <template #footer>
      <el-button v-if="downloadUrl" tag="a" :href="downloadUrl" download="shortDrama.json">下载已保存 JSON</el-button>
      <el-button :disabled="saving" @click="visible = false">关闭</el-button>
      <el-button type="primary" :loading="saving" @click="emit('save')">保存拆解</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElAlert, ElButton, ElDialog, ElInput, ElPagination, ElScrollbar } from "element-plus";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import { shortDramaLimits, subtitleSpeaker, type ShortDramaDraft, type SubtitleCue } from "./shortDrama";

const props = defineProps<{ draft: ShortDramaDraft; saving: boolean; error: string; downloadUrl: string }>();
const visible = defineModel<boolean>({ required: true });
const emit = defineEmits<{ save: [] }>();
const files = useNodeFiles();
const detailScroll = ref<InstanceType<typeof ElScrollbar>>();
const selectedStart = ref<number>();
const previewError = ref(false);
const cuePageSize = 40;
const unmatchedOpen = ref(false);
const unmatchedPage = ref(1);
const selectedPage = ref(1);
const shots = computed(() => props.draft.scenes.flatMap((scene, sceneIndex) =>
  scene.shots.map((shot, shotIndex) => ({ shot, scene, sceneIndex, shotIndex }))));
const selected = computed(() => shots.value.find(item => item.shot.startMs === selectedStart.value) ?? shots.value[0]);
const cueById = computed(() => new Map(props.draft.subtitles.map(cue => [cue.id, cue])));
const selectedCues = computed(() => selected.value?.shot.subtitleIds.flatMap(id => {
  const cue = cueById.value.get(id);
  return cue ? [cue] : [];
}) ?? []);
const unmatchedCues = computed(() => {
  const used = new Set(shots.value.flatMap(({ shot }) => shot.subtitleIds));
  return props.draft.subtitles.filter(cue => !used.has(cue.id));
});
const unmatchedPageCues = computed(() => unmatchedCues.value.slice((unmatchedPage.value - 1) * cuePageSize, unmatchedPage.value * cuePageSize));
const selectedPageCues = computed(() => selectedCues.value.slice((selectedPage.value - 1) * cuePageSize, selectedPage.value * cuePageSize));
const previewFile = computed(() => visible.value && selected.value?.shot.imagePath
  ? { url: selected.value.shot.imagePath, mimeType: "image/jpeg" } : undefined);
const previewUrl = files.useFileUrl(previewFile, () => { previewError.value = true; });
watch(previewFile, () => { previewError.value = false; }, { flush: "sync" });
watch(selectedStart, () => {
  selectedPage.value = 1;
  detailScroll.value?.setScrollTop(0);
});
watch(() => props.draft, () => { selectedStart.value = undefined; unmatchedPage.value = selectedPage.value = 1; });
watch(visible, open => { if (!open) unmatchedOpen.value = false; });

function onUnmatchedToggle(event: Event) {
  unmatchedOpen.value = (event.currentTarget as HTMLDetailsElement).open;
}

function formatTime(milliseconds: number) {
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = (milliseconds % 60000 / 1000).toFixed(3);
  return `${String(minutes).padStart(2, "0")}:${seconds.padStart(6, "0")}`;
}

function formatCueTime(cue: SubtitleCue) {
  return cue.timecodes?.join(" – ") ?? `${formatTime(cue.startMs)} – ${formatTime(cue.endMs)}`;
}

function splitScene() {
  const item = selected.value;
  if (!item?.shotIndex || props.draft.scenes.length >= shortDramaLimits.scenes) return;
  const name = `场次 ${props.draft.scenes.length + 1}`;
  props.draft.scenes.splice(item.sceneIndex + 1, 0, { name, shots: item.scene.shots.splice(item.shotIndex) });
}

function mergeScene() {
  const item = selected.value;
  if (!item?.sceneIndex || item.shotIndex) return;
  props.draft.scenes[item.sceneIndex - 1].shots.push(...item.scene.shots);
  props.draft.scenes.splice(item.sceneIndex, 1);
}
</script>

<style scoped lang="scss">
.review {
  .cueRange { overflow-wrap: anywhere; }
  .reviewHeading {
    display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px 16px; margin-bottom: 16px;
    .titleField { display: flex; align-items: center; gap: 12px; flex: 1 1 220px; max-width: 440px; span { white-space: nowrap; } }
    p { margin: 0; color: var(--el-text-color-secondary); font-size: 12px; }
  }
  > .el-alert { margin-bottom: 12px; }
  .unmatchedDetails {
    margin-bottom: 12px; color: var(--el-text-color-secondary); font-size: 12px;
    summary { cursor: pointer; }
    ol { max-height: 120px; overflow: auto; padding-left: 24px; }
    p { white-space: pre-wrap; overflow-wrap: anywhere; }
  }
  .reviewLayout {
    display: grid; grid-template-columns: 216px minmax(0, 1fr); gap: 20px;
    .shotNavigation {
      border-right: 1px solid var(--el-border-color-lighter);
      .sceneGroup { padding: 0 12px 12px 0; }
      h3 { color: var(--el-text-color-secondary); margin: 4px 0 6px; font-size: 12px; overflow-wrap: anywhere; }
      .shotButton {
        width: 100%; display: grid; gap: 4px; padding: 8px; margin-bottom: 4px; text-align: left; cursor: pointer;
        color: var(--el-text-color-primary); background: transparent; border: 1px solid transparent; border-radius: var(--el-border-radius-base);
        font: inherit; overflow-wrap: anywhere;
        &:hover { background: var(--el-fill-color-light); }
        &.selected { background: var(--el-color-primary-light-9); border-color: var(--el-color-primary-light-5); }
        &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
        small { color: var(--el-text-color-secondary); font-variant-numeric: tabular-nums; }
      }
    }
    .shotDetails {
      display: grid; gap: 12px; padding: 0 12px 4px 0;
      label { display: grid; gap: 6px; font-size: 12px; }
      .sceneControls { display: flex; flex-wrap: wrap; align-items: end; gap: 8px; label { flex: 1 1 160px; } }
      .keyframePreview {
        display: grid; place-items: center; height: clamp(140px, 30vh, 320px); overflow: hidden;
        border: 1px solid var(--el-border-color-lighter); border-radius: var(--el-border-radius-base);
        background: var(--el-fill-color-light);
        img { width: 100%; height: 100%; min-height: 0; object-fit: contain; }
        p { color: var(--el-text-color-secondary); }
      }
      .sourceCues {
        border-top: 1px solid var(--el-border-color-lighter); padding-top: 12px;
        h3 { margin: 0 0 8px; font-size: 13px; }
        ol { display: grid; gap: 8px; margin: 0; padding-left: 24px; }
        p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 4px 0 0; }
        .cueRange, .subtitleStatus { color: var(--el-text-color-secondary); font-size: 12px; }
      }
    }
  }
  @media (max-width: 640px) {
    .reviewLayout {
      --shotNavHeight: 120px;
      grid-template-columns: minmax(0, 1fr); gap: 12px;
      .shotNavigation { border-right: 0; border-bottom: 1px solid var(--el-border-color-lighter); }
      .shotDetails { padding-right: 8px; }
    }
  }
}
</style>
