<template>
  <sceneDirector v-if="src && initial" :initial="initial" :src="src" :assets="assets"
    :title="entry.name" :analyze="analyze" :busy="saving" @save="save" @close="!saving && emit('close')">
    <template #thumbnail="{ asset }">
      <mentionThumbnail v-if="asset.image" class="castThumb" :directory="directory" :thumbnail="{url:asset.image.path,mimeType:asset.image.mimeType}" />
    </template>
  </sceneDirector>
</template>

<script setup lang="ts">
import { inject, onMounted, onScopeDispose, ref, shallowRef } from "vue";
import { ElMessage } from "element-plus";
import type { NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { isSceneImage, type SceneShot } from "@lum/node-shared/sceneStage";
import { newDirecting, type DirectorAsset, type SceneDirecting } from "@lum/node-shared/sceneDirector";
import { useSceneDirector } from "@lum/node-shared/useSceneDirector";
import sceneDirector from "@lum/node-shared/sceneDirector.vue";
import { stageCharactersKey } from "@lum/node-shared/stageCharacters";
import mentionThumbnail from "@/components/agent/mentionThumbnail.vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { ListCanvasImages } from "../canvas/canvasFiles";
import { adoptedRecord, assetReferenceName, characterReferenceAsset, recordDirecting, type AssetEntry, type AssetRecord } from "./boardAssetCatalog";
import { cameraShotContext } from "./boardCameraAnalysis";
import { characterFormOf } from "./boardCharacter";
import type { BoardProject, BoardShot } from "./boardProject";

const props = defineProps<{
  entry: AssetEntry; record: AssetRecord; directory: string; project: BoardProject; shot: BoardShot;
  model?: NodeAiModel; thinkingLevel?: string;
  stageShots?: SceneShot[]; stageCast?: DirectorAsset[]; listCanvasImages: ListCanvasImages; persist: () => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();
const files = useWorkspaceFiles(props.directory);
const readCharacters = inject(stageCharactersKey, undefined);
const lifetime = new AbortController();
const src = ref(""), saving = ref(false);
const assets = shallowRef<DirectorAsset[]>([]);
const { record, entry, project } = props;
const image = record.image;
const original = record.directing;
const initial = original ? recordDirecting(record) : isSceneImage(image) ? newDirecting(image, props.shot.duration) : undefined;
const { analyze } = useSceneDirector(() => assets.value, () => JSON.stringify({
  画面: entry.kind === "scene" ? "鸟瞰总览" : "机位成图", 名称: entry.name, 描述: entry.prompt.slice(0, 2000),
  剧情: props.stageShots?.length ? props.stageShots.map(item => [item.number, item.description]) : cameraShotContext(props.shot),
}), () => props.directory, () => props.model, () => props.thinkingLevel || undefined);

async function loadCast() {
  const { signal } = lifetime;
  const choices = new Map<string, DirectorAsset>();
  function add(asset: DirectorAsset) {
    if (typeof asset?.name !== "string" || !asset.name.trim() || typeof asset.id !== "string" || !asset.id ||
        asset.image && !isSceneImage(asset.image)) return;
    const key = asset.image?.path ?? asset.id;
    if (key !== image?.path && !choices.has(key)) choices.set(key, asset);
  }
  if (Array.isArray(props.stageCast)) for (const actor of props.stageCast) add(actor);
  for (const item of project.assetCatalog ?? []) {
    if (item.kind !== "character" && item.kind !== "look" || adoptedRecord(item)?.state !== "ready") continue;
    const media = characterReferenceAsset(project, item);
    if (!media) continue;
    const parent = project.assetCatalog?.find(candidate => candidate.id === item.parentId);
    add({ id: media.id, name: assetReferenceName(project, item, 0, true), form: characterFormOf(item, parent),
      image: { path: media.path, mimeType: media.mimeType } });
  }
  assets.value = [...choices.values()];
  const [catalog, canvas] = await Promise.allSettled([
    props.stageShots && readCharacters ? readCharacters() : Promise.resolve([]), props.listCanvasImages(signal),
  ]);
  if (signal.aborted) return;
  if (catalog.status === "fulfilled") {
    for (const { id, name, path, mimeType } of catalog.value) add({ id, name, image: { path, mimeType } });
  } else ElMessage.warning("无法读取资产中心的角色图。" + String(catalog.reason));
  if (canvas.status === "fulfilled") {
    const prefix = /^(?:角色|妆造)\s*[·:：]\s*/;
    for (const { nodeId, label, path, mimeType } of canvas.value) {
      if (prefix.test(label)) add({ id: nodeId, name: label.replace(prefix, ""), image: { path, mimeType } });
    }
  } else ElMessage.warning("无法读取画布角色图。" + String(canvas.reason));
  assets.value = [...choices.values()];
}

let handle: ReturnType<typeof files.acquireUrl> | undefined;
onScopeDispose(() => { lifetime.abort(); handle?.release(); });
onMounted(async () => {
  try {
    if (!initial || !image || record.state !== "ready") {
      throw Error("场景图或调度版本无效，请重新选择成图。");
    }
    handle = files.acquireUrl(image.path, image.mimeType);
    src.value = await handle.url;
    if (!lifetime.signal.aborted) await loadCast();
  } catch (cause) {
    if (lifetime.signal.aborted) return;
    ElMessage.error(cause instanceof Error ? cause.message : String(cause));
    emit("close");
  }
});

async function save(value: SceneDirecting) {
  if (saving.value) return;
  const plan = recordDirecting({ image: record.image, directing: value });
  if (!plan || !project.assetCatalog?.includes(entry) || !entry.records.includes(record) || record.directing !== original) {
    ElMessage.error("成图或调度已经变化，请重新打开这一版。");
    return;
  }
  saving.value = true;
  record.directing = plan;
  const submitted = record.directing;
  try {
    await props.persist();
    const next = entry.adopted !== record.id ? "采用此图后可使用调度。" :
      props.stageShots && entry.kind === "camera" ? "锁定或更新定版后，可在脚本中应用调度。" : "原图保持不变。";
    ElMessage.success("调度已保存到当前图版。" + next);
    emit("close");
  } catch (cause) {
    if (record.directing === submitted) record.directing = original;
    ElMessage.error(cause instanceof Error ? cause.message : String(cause));
  } finally { saving.value = false; }
}
</script>

<style scoped lang="scss">
.castThumb {width:30px;height:30px;border-radius:5px;}
</style>
