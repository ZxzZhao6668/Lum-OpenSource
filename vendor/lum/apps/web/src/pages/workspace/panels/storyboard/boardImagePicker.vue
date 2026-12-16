<template>
  <el-dialog :modelValue="true" :title="replaceImage ? '替换图片' : referenceProject ? '为「' + entryName + '」选择参考图' : '从画布导入到「' + entryName + '」'" width="min(720px, 94vw)" appendToBody
    :closeOnClickModal="!importing" :closeOnPressEscape="!importing" :showClose="!importing" @close="emit('close')">
    <section class="canvasImages">
      <div v-if="referenceProject || replaceImage" class="sourceBar" role="group" aria-label="图片来源">
        <button type="button" :aria-pressed="source==='canvas'" :disabled="importing" @click="source='canvas'">{{ replaceImage ? '画布资产' : '画布图片' }}</button>
        <button type="button" :aria-pressed="source==='catalog'" :disabled="importing" @click="source='catalog'">资产中心</button>
        <button type="button" class="localUpload" :disabled="importing" @click="localInput?.click()">本地上传</button>
        <input ref="localInput" hidden type="file" accept="image/*" :multiple="!!referenceProject" @change="pickFiles" />
      </div>
      <div v-if="source==='catalog'" class="categoryBar" role="group" aria-label="资产分类">
        <button v-for="tab in assetTabs" :key="tab.kind" type="button" :aria-pressed="category===tab.kind" :disabled="importing" @click="selectCategory(tab.kind)">
          {{ tab.kind==='scene' ? '场景' : tab.label }}
        </button>
      </div>
      <input v-model="search" type="search" :aria-label="searchLabel" :placeholder="searchLabel" :disabled="importing" />
      <p v-if="loading" role="status">{{ source==='canvas' ? '正在读取画布图片…' : '正在读取资产中心…' }}</p>
      <div v-else-if="filtered.length" class="imageList" :aria-label="referenceProject ? '可选参考图' : '可导入的图片'">
        <button v-for="item in filtered" :key="item.key" type="button"
          :aria-pressed="positions.has(selectionKey(item))" :disabled="importing || attached.has(item.path)" @click="toggle(item)">
          <span v-if="attached.has(item.path)" class="choiceBadge">已添加</span>
          <span v-else-if="referenceProject && positions.has(item.path)" class="choiceBadge">{{ positions.get(item.path) }}</span>
          <mentionThumbnail :directory="directory" :thumbnail="{url:item.path,mimeType:item.mimeType}" />
          <strong :title="item.label">{{ item.label }}</strong>
          <small :title="item.detail">{{ item.detail }}</small>
        </button>
      </div>
      <p v-else-if="!error" role="status">{{ images.length ? '没有匹配的图片' : source==='catalog' ? '这个分类还没有已采用的成图' : '当前工作区没有已出图的图片节点' }}</p>
      <div v-if="(referenceProject || replaceImage) && selected.length" class="selection" aria-label="已选图片">
        <button v-for="(item,index) in selected" :key="item.sourceKey" type="button" :disabled="importing"
          :aria-label="'取消选择 '+item.label" :title="item.label" @click="deselect(item.sourceKey)">{{ index+1 }} · {{ item.label }} ×</button>
      </div>
      <label v-if="orientation"><input v-model="splitSheet" type="checkbox" :disabled="importing" />
        按{{ orientation==='portrait' ? '竖版四格' : '横版四栏' }}定妆表拆出角色和默认妆造
      </label>
      <p v-if="error" class="importError" role="alert">{{ error }}</p>
    </section>
    <template #footer>
      <el-button :disabled="importing" @click="emit('close')">取消</el-button>
      <el-button type="primary" :loading="importing" :disabled="!canConfirm" @click="confirm">{{ replaceImage ? '确认替换' : referenceProject ? (selected.length ? '添加 '+selected.length+' 张参考图' : '添加参考图') : '导入成图' }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import type { CanvasImageChoice, ListCanvasImages } from "../canvas/canvasFiles";
import { adoptedRecord, assetTabs, assetReferenceName, characterReferenceAsset, entryLabels, importLegacyEntries, type AssetKind, type AssetMedia, type AssetTab, type SheetOrientation } from "./boardAssetCatalog";
import { getMediaMimeType, nodeImageSizeLimit, type ReplaceNodeImage } from "@lum/node-shared/mediaTypes";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { PickedReference } from "./boardAssetImages";
import { readBoardProjects, type BoardProject } from "./boardProject";

type Choice = AssetMedia & { key: string; label: string; detail: string; canvasPath?: string };
function canvasChoice(image: CanvasImageChoice): Choice {
  return { ...image, key: JSON.stringify([image.canvasPath, image.nodeId]), detail: image.canvasPath.replace(/\.json$/i, "") };
}

const props = defineProps<{
  directory: string; entryName?: string; entryKind?: AssetKind; orientation?: SheetOrientation;
  listCanvasImages: ListCanvasImages;
  referenceProject?: BoardProject;
  attachedKeys?: string[];
  addReferences?: (images: PickedReference[]) => Promise<void>;
  applyImage?: (image: AssetMedia & { label: string }, orientation?: SheetOrientation) => Promise<void>;
  replaceImage?: ReplaceNodeImage;
}>();
const emit = defineEmits<{ close: [] }>();
const source = ref<"canvas" | "catalog">("canvas");
const canvasImages = shallowRef<Choice[]>([]);
type Selection = { sourceKey: string; label: string } & ({ choice: Choice } | { file: File });
const selected = shallowRef<Selection[]>([]);
const attached = computed(() => new Set(props.attachedKeys));
const positions = computed(() => new Map(selected.value.map((item, index) => [item.sourceKey, index + 1])));
const localInput = ref<HTMLInputElement>();

function deselect(key: string) {
  selected.value = selected.value.filter(item => item.sourceKey !== key);
}
function selectionKey(choice: Choice) {
  return props.referenceProject ? choice.path : choice.key;
}
function toggle(choice: Choice) {
  const item = { sourceKey: selectionKey(choice), label: choice.label, choice };
  if (!props.referenceProject) selected.value = [item];
  else if (positions.value.has(choice.path)) deselect(choice.path);
  else selected.value = [...selected.value, item];
}
function pickFiles(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = "";
  if (!files.length) return;
  error.value = "";
  const invalid = files.find(file => !file.size || !getMediaMimeType(file).startsWith("image/"));
  if (invalid) { error.value = "请选择有效的图片："+invalid.name; return; }
  if (props.replaceImage) {
    const file = files[0]!;
    selected.value = [{ sourceKey: "local", label: file.name, file }];
    return;
  }
  const keys = new Set([...attached.value, ...positions.value.keys()]);
  const added: Selection[] = [];
  for (const file of files) {
    const sourceKey = JSON.stringify(["local", file.name, file.size, file.lastModified]);
    if (keys.has(sourceKey)) continue;
    keys.add(sourceKey);
    added.push({ sourceKey, label: file.name, file });
  }
  selected.value = [...selected.value, ...added];
}
function categoryOf(kind: AssetKind): AssetTab {
  return kind === "look" ? "character" : kind === "camera" ? "scene" : kind;
}
const category = ref<AssetTab>(categoryOf(props.entryKind ?? "character"));
function selectCategory(next: AssetTab) {
  if (next === category.value) return;
  category.value = next;
  if (props.replaceImage) selected.value = [];
  search.value = "";
  error.value = "";
}
const savedProjects = shallowRef<BoardProject[]>([]);
async function loadCatalog(signal: AbortSignal) {
  const works = await readBoardProjects(props.directory, signal);
  signal.throwIfAborted();
  for (const project of works) importLegacyEntries(project);
  savedProjects.value = works;
}
const catalogImages = computed(() => {
  const projects = props.referenceProject?.canvasStage ? [props.referenceProject, ...savedProjects.value]
    : props.referenceProject ? [props.referenceProject] : savedProjects.value;
  return projects.flatMap(project => (project.assetCatalog ?? []).flatMap(entry => {
    const record = adoptedRecord(entry);
    if (record?.state !== "ready") return [];
    const image = entry.kind === "character" || entry.kind === "look"
      ? characterReferenceAsset(project, entry) ?? record.sheet ?? record.image : record.image;
    if (!image?.mimeType.startsWith("image/")) return [];
    const key = JSON.stringify([project.id, entry.kind, record.ids[0] ?? entry.id]);
    const detail = projects.length > 1 ? project.title + " · " + entryLabels[entry.kind] : entryLabels[entry.kind];
    return [{ category: categoryOf(entry.kind), key, label: assetReferenceName(project, entry, 0, true), detail, path: image.path, mimeType: image.mimeType }];
  }));
});
const images = computed<Choice[]>(() => source.value === "catalog"
  ? catalogImages.value.filter(item => item.category === category.value) : canvasImages.value);
const searchLabel = computed(() => source.value === "canvas" ? "搜索图片节点或画布" : "搜索当前分类的资产");
const loading = ref(true), importing = ref(false), splitSheet = ref(false), search = ref(""), error = ref("");
const lifetime = new AbortController();
onScopeDispose(() => lifetime.abort());
const filtered = computed(() => {
  const term = search.value.toLowerCase().trim();
  return images.value.filter(item => (item.label + " " + item.detail).toLowerCase().includes(term));
});
const canConfirm = computed(() => selected.value.length > 0 && (!!props.replaceImage || !!props.referenceProject ||
  (!loading.value && filtered.value.some(item => positions.value.has(selectionKey(item))))));
watch(source, async (value, _, cleanup) => {
  search.value = "";
  error.value = "";
  if (props.replaceImage) selected.value = [];
  loading.value = value === "canvas" || !!props.replaceImage || !!props.referenceProject?.canvasStage;
  if (!loading.value) return;
  const request = new AbortController();
  cleanup(() => request.abort());
  canvasImages.value = [];
  try {
    if (value === "catalog") await loadCatalog(request.signal);
    else {
      const nodes = await props.listCanvasImages(request.signal);
      if (!request.signal.aborted) canvasImages.value = nodes.map(canvasChoice);
    }
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally {
    if (!request.signal.aborted) loading.value = false;
  }
}, { immediate: true });

async function confirm() {
  if (importing.value || !canConfirm.value) return;
  importing.value = true;
  error.value = "";
  try {
    if (selected.value.some(item => "choice" in item && item.choice.canvasPath)) {
      const nodes = await props.listCanvasImages(lifetime.signal);
      lifetime.signal.throwIfAborted();
      canvasImages.value = nodes.map(canvasChoice);
    }
    if ((props.replaceImage || props.referenceProject?.canvasStage) && selected.value.some(item => "choice" in item && !item.choice.canvasPath)) {
      await loadCatalog(lifetime.signal);
    }
    const picks: PickedReference[] = [];
    for (const item of selected.value) {
      if ("file" in item) {
        picks.push({ sourceKey: item.sourceKey, label: item.label, image: item.file });
        continue;
      }
      const choice = item.choice;
      const list = choice.canvasPath ? canvasImages.value : catalogImages.value;
      const current = list.find(candidate => candidate.key === choice.key);
      if (!current || current.path !== choice.path || current.mimeType !== choice.mimeType) {
        deselect(item.sourceKey);
        throw new Error("「"+choice.label+"」的来源图片已变化，请重新选择");
      }
      picks.push({ sourceKey: item.sourceKey, label: current.label, image: current });
    }
    if (props.replaceImage) {
      const image = picks[0]!.image;
      let file: File;
      if (image instanceof File) file = image;
      else {
        const blob = await useWorkspaceFiles(props.directory).readBlob(image.path, image.mimeType, nodeImageSizeLimit, lifetime.signal);
        file = new File([blob], image.path.split("/").at(-1)!, { type: image.mimeType });
      }
      lifetime.signal.throwIfAborted();
      await props.replaceImage(file, lifetime.signal);
    } else if (props.referenceProject && props.addReferences) await props.addReferences(picks);
    else if (props.applyImage) {
      const item = picks[0];
      if (!item || item.image instanceof File) throw new Error("请选择画布图片");
      await props.applyImage({ ...item.image, label: item.label }, splitSheet.value ? props.orientation : undefined);
    } else throw new Error("当前入口无法应用图片");
    if (!lifetime.signal.aborted) emit("close");
  } catch (cause) {
    if (!lifetime.signal.aborted) error.value = cause instanceof Error ? cause.message : String(cause);
  } finally { importing.value = false; }
}
</script>

<style scoped lang="scss">
.canvasImages {
  display:grid;grid-template-columns:minmax(0,1fr);gap:12px;
  :is(input,button):focus-visible {outline:2px solid var(--lum-link);outline-offset:0;}
  button:hover:enabled {border-color:var(--lum-muted);}
  p[role=status] {padding:24px 10px;text-align:center;color:var(--lum-muted);}
  .sourceBar,.categoryBar {display:flex;align-items:center;gap:6px;flex-wrap:wrap;}
  .sourceBar button,.categoryBar button {padding:6px 10px;border:1px solid var(--lum-glass-line);border-radius:6px;background:var(--lum-glass-input);color:var(--lum-text);font:inherit;cursor:pointer;}
  .categoryBar button {min-width:4em;border-radius:14px;padding:3px 10px;}
  .sourceBar .localUpload {margin-left:auto;}
  input[type=search] {min-width:0;padding:8px 10px;border:1px solid var(--lum-glass-line);border-radius:7px;background:var(--lum-glass-input);color:var(--lum-text);}
  .imageList {display:grid;grid-template-columns:repeat(auto-fill,minmax(min(132px,100%),1fr));gap:8px;max-height:55vh;overflow:auto;padding:2px;}
  .choiceBadge {position:absolute;top:8px;right:8px;z-index:1;min-width:1.5em;padding:2px 5px;border-radius:6px;background:var(--lum-accent);color:var(--lum-on-accent);text-align:center;font-weight:650;}
  .selection {display:flex;gap:5px;flex-wrap:wrap;max-height:72px;overflow:auto;}
  .selection button {max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 8px;border:1px solid var(--lum-glass-line);border-radius:6px;background:var(--lum-glass-input);color:var(--lum-text);font:inherit;cursor:pointer;}
  .imageList button {position:relative;display:grid;gap:4px;min-width:0;padding:5px;text-align:left;cursor:pointer;color:var(--lum-text);background:var(--lum-glass-input);border:1px solid var(--lum-glass-line);border-radius:8px;}
  button[aria-pressed=true] {border-color:var(--lum-link);box-shadow:inset 0 0 0 1px var(--lum-link);}
  .mentionThumbnail {width:100%;height:auto;aspect-ratio:4/3;}
  .mentionThumbnail :deep(img) {object-fit:contain;}
  strong,small {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  small,p {color:var(--lum-muted);}
  label {display:flex;align-items:center;gap:6px;}
  .importError {color:var(--el-color-danger);}
}
</style>
