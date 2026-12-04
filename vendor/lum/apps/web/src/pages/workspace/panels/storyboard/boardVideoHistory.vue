<template>
  <section class="videoHistory" aria-label="视频生成记录">
    <header>
      <h3>视频生成记录</h3>
      <div class="filters" role="group" aria-label="生成记录筛选">
        <button type="button" :aria-pressed="!favoritesOnly" @click="favoritesOnly = false">全部</button>
        <button type="button" :aria-pressed="favoritesOnly" @click="favoritesOnly = true">收藏</button>
      </div>
    </header>
    <p v-if="!records.length" class="empty">{{ favoritesOnly ? '当前镜头暂无收藏' : '当前镜头暂无生成记录' }}</p>
    <div v-else class="records">
      <article v-for="{ version, label } in records" :key="version.id" ref="recordElements" :data-version-id="version.id" tabindex="-1" :aria-label="label">
        <div class="recordFace" :class="{ adopted: version.id === video.adoptedId }">
          <button v-if="version.state === 'ready'" type="button" class="playTile" :aria-label="'播放 ' + label" :title="label" @click="selected = version">
            <mentionThumbnail v-if="version.path && version.mimeType" class="thumbnail" :directory="directory" :thumbnail="{ url: version.path, mimeType: version.mimeType }" />
            <span class="play"><icon-player-play-filled :size="15" /></span>
            <span v-if="version.id === video.adoptedId" class="adoptedMark" aria-label="已采用"><icon-check :size="13" /></span>
          </button>
          <span v-else class="status" :class="{ failed: version.state === 'failed' }">{{ stateLabels[version.state] }}</span>
          <button class="star" type="button" :aria-pressed="!!version.favorite" :aria-label="(version.favorite ? '取消收藏 ' : '收藏 ') + label"
            :disabled="favoriting || removing" @click="favorite(version)"><component :is="version.favorite ? IconStarFilled : IconStar" :size="14" /></button>
        </div>
        <strong :title="label">{{ label }}</strong>
        <small>{{ [version.duration && version.duration + ' 秒', version.ratio, version.resolution].filter(Boolean).join(' · ') }}</small>
        <button v-if="canDownload(version)" class="recordAction" type="button" :disabled="!!downloading"
          :aria-label="'下载视频 ' + label" @click="download(version, label)">{{ downloading === version.id ? '正在下载…' : '下载' }}</button>
        <button v-if="version.state === 'failed'" class="recordAction removeRecord" type="button" :disabled="removing || favoriting"
          :aria-label="'删除失败记录 ' + label" @click="removeFailed(version, label)">删除记录</button>
        <p v-if="version.message" class="recordMessage" :title="version.message">{{ version.message }}</p>
        <button v-if="version.state === 'interrupted' || version.state === 'pending' && !busy" class="recordAction" type="button" :disabled="busy" @click="emit('recover', version)">复查原任务</button>
      </article>
    </div>
    <p v-if="saveError || downloadError" class="error" role="alert">{{ saveError || downloadError }}</p>
    <el-dialog :modelValue="!!selected" title="视频播放" width="min(880px, 92vw)" alignCenter appendToBody destroyOnClose @update:modelValue="!$event && (selected = undefined)">
      <template v-if="selected">
        <p v-if="playbackError" class="error" role="alert">{{ playbackError }}</p>
        <div v-else-if="previewUrl" class="playerBox"><videoPlayer :src="previewUrl" :label="selectedLabel" autoplay @error="playbackError = errorText($event)" /></div>
        <p v-else role="status">正在读取视频…</p>
        <footer class="reviewFooter">
          <strong>{{ selectedLabel }}</strong>
          <el-button v-if="canDownload(selected)" :loading="downloading === selected.id" :disabled="!!downloading" @click="download(selected, selectedLabel)">下载视频</el-button>
          <el-button :disabled="favoriting || removing" :aria-pressed="!!selected.favorite" @click="favorite(selected)">{{ selected.favorite ? '取消收藏' : '收藏' }}</el-button>
          <el-button type="primary" :loading="adopting" @click="emit('adopt', selected)">{{ video.adoptedId === selected.id ? '已采用 · 重新回填' : '采用此版本' }}</el-button>
        </footer>
        <p v-if="saveError || downloadError || actionError" class="error" role="alert">{{ saveError || downloadError || actionError }}</p>
      </template>
    </el-dialog>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElMessageBox } from "element-plus";
import { IconCheck, IconPlayerPlayFilled, IconStar, IconStarFilled } from "@tabler/icons-vue";
import { mediaMimeTypes } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import videoPlayer from "@/components/videoPlayer.vue";
import saveFile from "@/lib/saveFile";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { isBoardAssetPath } from "./boardProject";
import type { BoardVideoState, BoardVideoVersion } from "./boardVideoModel";

const props = defineProps<{ video: BoardVideoState; directory: string; busy: boolean; adopting: boolean; actionError: string; persist: () => Promise<void> }>();
const emit = defineEmits<{ adopt: [version: BoardVideoVersion]; recover: [version: BoardVideoVersion] }>();
const favoritesOnly = ref(false), favoriting = ref(false), removing = ref(false), saveError = ref("");
const downloading = ref(""), downloadError = ref("");
let active = true;
onScopeDispose(() => { active = false; });
const stateLabels = { pending: "生成中", interrupted: "等待复查", failed: "生成失败", ready: "可用" };
const versions = computed(() => props.video.versions.map((version, index) => ({
  version, label: "V" + (props.video.versions.length - index) + " · " + version.modelLabel,
})));
const records = computed(() => favoritesOnly.value ? versions.value.filter(({ version }) => version.favorite) : versions.value);
const selected = shallowRef<BoardVideoVersion>();
const recordElements = ref<HTMLElement[]>([]);
async function openVersion(id: string) {
  const version = props.video.versions.find(item => item.id === id);
  if (!version) return;
  favoritesOnly.value = false;
  await nextTick();
  const record = recordElements.value.find(item => item.dataset.versionId === id);
  record?.focus({ preventScroll: true });
  record?.scrollIntoView({ block: "nearest" });
  selected.value = version.state === "ready" ? version : undefined;
}
defineExpose({ openVersion });
const selectedLabel = computed(() => versions.value.find(({ version }) => version.id === selected.value?.id)?.label ?? "");
const previewUrl = ref(""), playbackError = ref("");
function errorText(cause: unknown) { return cause instanceof Error ? cause.message : String(cause); }
watch([selected, () => props.directory], ([version, directory], _, cleanup) => {
  previewUrl.value = ""; playbackError.value = "";
  if (!version || !isBoardAssetPath(version.path)) return;
  let active = true;
  const handle = useWorkspaceFiles(directory).acquireUrl(version.path, version.mimeType, undefined, 512 * 1024 * 1024);
  cleanup(() => { active = false; handle.release(); });
  void handle.url.then(url => { if (active) previewUrl.value = url; }, cause => { if (active) playbackError.value = errorText(cause); });
}, { flush: "sync" });
async function favorite(version: BoardVideoVersion) {
  if (favoriting.value || removing.value) return;
  const previous = version.favorite;
  version.favorite = !previous;
  favoriting.value = true; saveError.value = "";
  try { await props.persist(); }
  catch (cause) { version.favorite = previous; saveError.value = errorText(cause); }
  finally { favoriting.value = false; }
}

async function removeFailed(version: BoardVideoVersion, label: string) {
  if (version.state !== "failed" || removing.value || favoriting.value) return;
  const { video: state, persist } = props;
  removing.value = true;
  saveError.value = "";
  try {
    const confirmed = await ElMessageBox.confirm(`删除「${label}」的失败记录？`, "删除失败记录", {
      type: "warning", confirmButtonText: "删除", cancelButtonText: "取消",
    }).then(() => true, () => false);
    if (!confirmed || !active || props.video !== state || version.state !== "failed" || state.adoptedId === version.id) return;
    const index = state.versions.indexOf(version);
    if (index < 0) return;
    const previous = state.versions[index - 1]?.id, next = state.versions[index + 1]?.id;
    state.versions.splice(index, 1);
    try { await persist(); }
    catch (cause) {
      if (!state.versions.some(item => item.id === version.id)) {
        const nextIndex = state.versions.findIndex(item => item.id === next);
        const previousIndex = state.versions.findIndex(item => item.id === previous);
        const restoreIndex = nextIndex >= 0 ? nextIndex : previousIndex >= 0 ? previousIndex + 1 : state.versions.length;
        state.versions.splice(restoreIndex, 0, version);
      }
      saveError.value = errorText(cause);
    }
  } finally { removing.value = false; }
}

function canDownload(version: BoardVideoVersion): version is BoardVideoVersion & { path: string; mimeType: string } {
  return version.state === "ready" && isBoardAssetPath(version.path) && !!version.mimeType?.startsWith("video/");
}

async function download(version: BoardVideoVersion, label: string) {
  if (downloading.value || !canDownload(version)) return;
  const { id, path, mimeType } = version;
  const files = useWorkspaceFiles(props.directory);
  const name = `分镜视频 ${label}`.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 100);
  const extension = /\.([a-z0-9]{1,12})$/i.exec(path)?.[1] ?? Object.keys(mediaMimeTypes).find(key => mediaMimeTypes[key] === mimeType);
  downloading.value = id;
  downloadError.value = "";
  try {
    await saveFile(async () => new Blob([await files.read(path)], { type: mimeType }), extension ? `${name}.${extension}` : name);
  } catch (cause) { downloadError.value = errorText(cause); }
  finally { downloading.value = ""; }
}
</script>

<style scoped lang="scss">
.videoHistory {
  min-width: 0; padding: 13px 12px;
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px; margin-bottom: 14px; }
  h3 { margin: 0; font-size: 14px; }
  button { font: inherit; color: inherit; cursor: pointer; }
  button:disabled { cursor: default; opacity: .55; }
  .filters { display: flex; padding: 2px; border-radius: 7px; background: var(--lum-glass-panel); }
  .filters button { padding: 3px 7px; border: 0; border-radius: 5px; background: transparent; font-size: 11px; }
  .filters [aria-pressed="true"] { background: var(--lum-glass-input); color: var(--lum-link); }
  .records { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(98px, 100%), 1fr)); align-items: start; gap: 12px 8px; }
  article { display: grid; min-width: 0; gap: 3px; }
  article:focus { outline: 2px solid var(--lum-link); outline-offset: 2px; border-radius: 7px; }
  article strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; }
  small, .empty { color: var(--lum-muted); font-size: 11px; }
  .empty { margin: 20px 0; text-align: center; }
  .recordFace { position: relative; display: grid; place-items: center; aspect-ratio: 16/10; overflow: hidden; border-radius: 8px; border: 1px solid var(--lum-line); background: var(--lum-glass-panel); }
  .recordFace.adopted { border: 2px solid var(--lum-link); }
  .playTile, .thumbnail { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; padding: 0; border-radius: 0; }
  .playTile { display: grid; place-items: center; background: transparent; }
  .play, .star, .adoptedMark { display: grid; place-items: center; color: white; border: 0; }
  .play, .star { border-radius: 100%; background: rgb(0 0 0 / 60%); }
  .play { position: relative; width: 30px; height: 30px; }
  .star { position: absolute; top: 4px; right: 4px; width: 23px; height: 23px; }
  .star[aria-pressed="true"] { color: var(--el-color-warning-light-5); }
  .adoptedMark { position: absolute; bottom: 0; left: 0; padding: 3px; border-top-right-radius: 5px; color: var(--lum-on-accent); background: var(--lum-accent); }
  .status, .recordMessage { font-size: 11px; }
  .recordMessage { overflow-wrap: anywhere; margin: 0; color: var(--lum-muted); }
  .failed, .error { color: var(--el-color-danger); }
  .recordAction { justify-self: start; border: 0; padding: 2px 0; background: transparent; color: var(--lum-link); font-size: 11px; }
  .removeRecord { color: var(--el-color-danger); }
}
.playerBox { height: min(56vh, 480px); background: #101114; }
.reviewFooter { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.reviewFooter strong { margin-right: auto; }
.error { color: var(--el-color-danger); overflow-wrap: anywhere; }
</style>
