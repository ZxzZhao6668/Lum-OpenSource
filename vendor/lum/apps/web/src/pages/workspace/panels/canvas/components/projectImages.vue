<template>
  <section class="projectImages">
    <el-radio-group v-model="mode" size="small" aria-label="项目图片搜索方式">
      <el-radio-button value="name">文件名</el-radio-button>
      <el-radio-button value="semantic">语义</el-radio-button>
    </el-radio-group>
    <el-input v-model="query" aria-label="搜索项目图片" :maxlength="2048" :placeholder="mode === 'name' ? '搜索项目图片文件名' : '描述要找的项目图片'" clearable @keydown.enter.prevent="search" />
    <div class="actions">
      <el-button v-if="mode === 'semantic'" size="small" type="primary" :disabled="loading || busy || !query.trim() || !files.length" @click="search">搜索项目图片</el-button>
      <el-button v-if="busy" size="small" @click="reset">取消搜索</el-button>
      <el-button v-else size="small" :loading="loading" @click="load">刷新</el-button>
    </div>
    <p v-if="loading || busy" role="status">{{ loading ? '正在读取项目图片…' : '正在匹配图片…' }}</p>
    <p v-if="errorText || loadError" role="alert">{{ errorText || loadError }}</p>
    <p v-if="skipped" role="status">{{ skipped }} 张图片无法读取。</p>
    <p v-if="mode === 'semantic' && files.length > 2048">本次检索前 2048 张，共 {{ files.length }} 张。</p>
    <p v-if="!loading && !busy && (mode === 'name' || searched)">{{ results.length }} 张图片</p>
    <el-scrollbar class="results">
      <div v-for="entry in results.slice(0, shown)" :key="entry.path">
        <div class="imageRow" :class="{ located: sourcePath === entry.path }">
          <button class="imageResult" type="button" :aria-expanded="sourcePath === entry.path" :title="'定位图片与关联节点 · ' + entry.path" @click="findUses(entry)">
            <mentionThumbnail class="thumb" :directory="directory" :thumbnail="{url: entry.path, mimeType: mime(entry)}" />
            <span><strong>{{ entry.name }}</strong><small>{{ entry.path }}</small></span>
          </button>
          <el-button size="small" text aria-label="预览图片" title="预览图片" @click="preview(entry)">预览</el-button>
        </div>
        <div v-if="sourcePath === entry.path" class="sourceList">
          <small v-if="sourceBusy" role="status">查找所在画布…</small>
          <small v-else-if="!locations.length">尚未关联到画布节点</small>
          <button v-for="item in locations" :key="JSON.stringify([item.canvasPath,item.nodeId])" type="button" @click="locate(entry.path, item)">{{ item.canvasPath }} · {{ item.label }}</button>
        </div>
      </div>
      <el-button v-if="results.length > shown" text @click="shown += 48">显示更多</el-button>
    </el-scrollbar>
    <el-image-viewer v-if="previewUrl" :urlList="[previewUrl]" teleported hideOnClickModal @close="closePreview" />
  </section>
</template>

<script setup lang="ts">
import axios from "axios";
import { computed, inject, onMounted, onScopeDispose, ref, shallowRef, watch } from "vue";
import type { ImageNodeLocation, ProjectImageNavigation } from "../nodeRelations";
import { getMediaMimeType } from "@lum/node-shared/mediaTypes";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";

interface ImageEntry { name: string; path: string }
const props = defineProps<{ directory: string }>();
const workspace = useWorkspaceFiles(() => props.directory);
const files = shallowRef<ImageEntry[]>([]);
const matches = shallowRef<ImageEntry[]>([]);
const query = ref(""), mode = ref<"name" | "semantic">("name");
const loading = ref(false), busy = ref(false), searched = ref(false);
const errorText = ref(""), loadError = ref(""), previewUrl = ref("");
const shown = ref(48), skipped = ref(0);
let scan: AbortController | undefined, ranking: AbortController | undefined;
const navigation = inject<ProjectImageNavigation>("projectImageNavigation");
const sourcePath = ref(""), sourceBusy = ref(false), locations = shallowRef<ImageNodeLocation[]>([]);
let lookup: AbortController | undefined;
async function locate(path: string, match: ImageNodeLocation) {
  try { await navigation?.locate(props.directory, path, match); }
  catch (error) { errorText.value = message(error); }
}
async function findUses(entry: ImageEntry) {
  if (!navigation) return preview(entry);
  lookup?.abort();
  const request = new AbortController();
  lookup = request;
  sourcePath.value = entry.path; sourceBusy.value = true; locations.value = []; errorText.value = "";
  try {
    const found = await navigation.find(props.directory, entry.path, request.signal);
    if (request.signal.aborted) return;
    locations.value = found;
    if (found.length === 1) await locate(entry.path, found[0]!);
    else if (!found.length) await preview(entry);
  } catch (error) { if (!request.signal.aborted) errorText.value = message(error); }
  finally { if (lookup === request) sourceBusy.value = false; }
}
let handle: ReturnType<typeof workspace.acquireUrl> | undefined;
const results = computed(() => mode.value === "semantic" ? matches.value : files.value.filter(entry => entry.name.toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase())));
const mime = (entry: ImageEntry) => getMediaMimeType({ name: entry.name, type: "" });
function message(error: unknown) {
  return axios.isAxiosError(error) ? String(error.response?.data?.message || error.message) : error instanceof Error ? error.message : String(error);
}
function reset() {
  lookup?.abort(); sourcePath.value = ""; locations.value = []; sourceBusy.value = false;
  ranking?.abort(); ranking = undefined;
  busy.value = searched.value = false;
  shown.value = 48; skipped.value = 0; errorText.value = ""; matches.value = [];
}
async function load() {
  scan?.abort(); reset();
  const request = new AbortController();
  scan = request; loading.value = true; loadError.value = "";
  try {
    const folders = [""], entries: ImageEntry[] = [];
    for (let i = 0; i < folders.length; i++) {
      const listing = await workspace.list(folders[i], request.signal);
      for (const item of listing.entries) {
        if (item.type === "directory") folders.push(item.path);
        else if (/\.(?:png|jpe?g|webp|gif|avif|bmp)$/i.test(item.name)) entries.push(item);
      }
    }
    if (scan === request) files.value = entries;
  } catch (error) { if (!request.signal.aborted) loadError.value = message(error); }
  finally { if (scan === request) loading.value = false; }
}
async function search() {
  if (mode.value !== "semantic" || !query.value.trim() || loading.value || busy.value || !files.value.length) return;
  reset();
  const request = new AbortController(), entries = files.value.slice(0, 2048);
  ranking = request; busy.value = true;
  try {
    const { data } = await axios.post("/api/chineseClip/search", { directory: props.directory, query: query.value.trim(),
      items: entries.map((entry, index) => ({ id: String(index), path: entry.path })) }, { headers: { "x-lum-workspace": "1" }, signal: request.signal });
    if (ranking !== request) return;
    if (data.code !== 200 || !Array.isArray(data.data?.matches)) throw new Error(data.message || "图片检索失败");
    matches.value = data.data.matches.flatMap((match: { id: string }) => entries[Number(match.id)] ?? []);
    skipped.value = data.data.skipped; searched.value = true;
  } catch (error) { if (!request.signal.aborted) errorText.value = message(error); }
  finally { if (ranking === request) busy.value = false; }
}
function closePreview() { previewUrl.value = ""; handle?.release(); handle = undefined; }
async function preview(entry: ImageEntry) {
  closePreview();
  const next = workspace.acquireUrl(entry.path, mime(entry)); handle = next;
  try { const url = await next.url; if (next === handle) previewUrl.value = url; }
  catch (error) { if (next === handle) { closePreview(); errorText.value = message(error); } }
}
watch([mode, query], reset, { flush: "sync" });
onMounted(load);
onScopeDispose(() => { scan?.abort(); reset(); closePreview(); });
</script>

<style scoped lang="scss">
.projectImages {
  display: flex; flex: 1; min-height: 0; flex-direction: column; gap: 8px; padding: 4px 12px 12px;
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    .el-button { margin: 0; }
  }
  p { margin: 0; font-size: 12px; color: var(--lum-muted); line-height: 1.6; overflow-wrap: anywhere; }
  p[role="alert"] { color: var(--el-color-danger); }
  .results { min-height: 0; }
  .imageRow {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-bottom: 2px;
    border-radius: 8px;
    &:hover { background: var(--lum-hover); }
    &.located { background: var(--lum-accent-soft); }
  }
  .imageRow .imageResult { min-width: 0; }
  .sourceList {
    margin: 6px 8px 12px 26px;
    padding-left: 12px;
    border-left: 1px solid var(--lum-line);
    button {
      display: block;
      border: 0;
      padding: 4px;
      background: none;
      color: var(--lum-link);
      cursor: pointer;
      text-align: left;
      overflow-wrap: anywhere;
      &:hover { text-decoration: underline; }
    }
  }
  button:focus-visible { outline: 1px solid var(--lum-link); outline-offset: -1px; border-radius: 7px; }
  .imageResult { display: flex; align-items: center; gap: 8px; width: 100%; padding: 6px; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
  .thumb { width: 44px; height: 44px; flex: 0 0 44px; border-radius: 6px; overflow: hidden; }
  .imageResult > span:last-child { min-width: 0; }
  strong, small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  small { color: var(--lum-muted); line-height: 1.7; }
}
</style>
