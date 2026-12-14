<template>
  <el-dialog :modelValue="true" appendToBody alignCenter :title="title" width="min(940px, 94vw)"
    :closeOnClickModal="false" destroyOnClose @update:modelValue="!$event && emit('close')">
    <section class="shotScreen nodrag nopan" @keydown.stop @pointerdown.stop @wheel.stop>
      <p v-if="!current || !directory" role="alert">没有找到与本镜对应的成片，请先在本脚本的视频组中生成视频。</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <p v-else-if="!reviewPanel || !videoPlayer" role="status">请更新 Lum 以启用成片审片和局部重拍草稿。</p>
      <p v-else-if="!preview" role="status">正在读取本镜视频…</p>
      <template v-else>
        <div class="playerBox">
          <component :is="videoPlayer" ref="player" :src="preview" :label="title"
            @error="error = '无法播放本镜视频，请检查视频文件或编码。'" />
        </div>
        <div v-if="previous || references.length" class="shotOptions">
          <el-checkbox v-if="previous" v-model="usePrevious">对照上一镜尾帧</el-checkbox>
          <el-checkbox v-if="references.length" v-model="useReferences">对照角色图（{{ references.length }} 张）</el-checkbox>
        </div>
        <component :is="reviewPanel" :key="current.id" :directory="directory" :previewUrl="preview"
          :version="current" :shot="boardShot" :previousShot="usePrevious ? previous : undefined"
          :castStages="castStages" :assets="useReferences ? references : []" :referenceIds="boardShot.refs"
          @pause="player?.pause()" @seek="player?.seek($event)" @close="emit('close')" />
      </template>
    </section>
  </el-dialog>
</template>

<script lang="ts">
// 同一视频在当前画布中重开时复用故事板的会话审片报告，异稿、异片或更换项目不复用。
type ReviewVersion = { id: string; path: string; mimeType: string; prompt: string; state: "ready" };
const versions = new WeakMap<object, ReviewVersion>();
</script>

<script setup lang="ts">
import { computed, inject, ref, watch, type Component } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElCheckbox, ElDialog } from "element-plus";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { dialogueText, mentionedAssets, plainDescription, type Shot, type ShotDocument } from "./shotData";

const props = defineProps<{ shot: Shot; document: ShotDocument; ownerId: string }>();
const emit = defineEmits<{ close: [] }>();
const reviewPanel = inject<Component | undefined>("lumShotReview", undefined);
const videoPlayer = inject<Component | undefined>("lumShotPlayer", undefined);
const { useFileUrl } = useNodeFiles();
const flow = useVueFlow(), persistence = useNodePersistence();
const original = persistence?.();
const directory = computed(() => {
  const active = persistence?.();
  return active && original && active.canvasPath === original.canvasPath && active.directory === original.directory ? active.directory : undefined;
});
const index = computed(() => props.document.shots.findIndex(shot => shot.id === props.shot.id));
const title = computed(() => "成片审片 · 镜头 " + String(index.value + 1).padStart(2, "0"));
const error = ref(""), player = ref<{ pause(): void; seek(time: number): void }>();
const usePrevious = ref(true), useReferences = ref(true);

function assetPath(path: unknown): path is string {
  return typeof path === "string" && path.startsWith("assets/") && !/[:\\\u0000-\u001f]/.test(path) &&
    path.split("/").every(part => part && part !== "." && part !== "..");
}
function videoVersion(shot: Shot | undefined) {
  if (!shot || !directory.value || flow.findNode(props.ownerId)?.type !== "remote-shotScriptNode") return;
  const id = props.document.batch.videoNodes[shot.id], node = id && flow.findNode(id);
  if (!node || node.type !== "remote-videoGenerationNode") return;
  const source = node.data.shotSource, output = node.data.outputs?.video;
  if (source?.ownerId !== props.ownerId || source.shotId !== shot.id || source.nodeId !== id || output?.dataType !== "VIDEO") return;
  const file = output.value;
  if (!assetPath(file?.url) || typeof file.mimeType !== "string" || !/^video\/[a-z0-9.+-]+$/i.test(file.mimeType)) return;
  const version: ReviewVersion = {
    id: JSON.stringify([directory.value, props.ownerId, id, shot.id, file.url, file.mimeType]),
    path: file.url, mimeType: file.mimeType, prompt: shot.videoPrompt, state: "ready",
  };
  const cached = versions.get(node);
  if (cached?.id === version.id && cached.prompt === version.prompt) return cached;
  versions.set(node, version);
  return version;
}
const current = computed(() => index.value >= 0 && props.document.shots[index.value] === props.shot ? videoVersion(props.shot) : undefined);
const castStages = computed<Record<string,string> | undefined>(() => {
  const id=props.document.batch.videoNodes[props.shot.id];
  if (current.value && id) return flow.findNode(id)?.data.castStages;
});
const previous = computed(() => {
  const shot = props.document.shots[index.value - 1];
  const version = videoVersion(shot);
  if (version && version.path !== current.value?.path) return { video: { adoptedId: version.id, versions: [version] } };
});
const file = computed(() => current.value && { url: current.value.path, mimeType: current.value.mimeType });
watch(file, () => { error.value = ""; }, { flush: "sync" });
const preview = useFileUrl(file, cause => { error.value = cause instanceof Error ? cause.message : "无法读取成片视频"; });
const references = computed(() => {
  const shot = props.shot;
  const assets = mentionedAssets(shot.description, props.document.assets, shot.originalAssets);
  const used = new Set<string>();
  return assets.flatMap(asset => {
    const image = asset.image;
    if (asset.kind !== "character" || !image || !assetPath(image.path) || !/^image\/(png|jpeg|webp)$/i.test(image.mimeType) || used.has(image.path)) return [];
    used.add(image.path);
    return [{ id: asset.id, name: asset.name, kind: asset.kind, ...image }];
  }).slice(0, 3);
});

const boardShot = computed(() => {
  const shot = props.shot, direction = shot.direction, scene = plainDescription(shot.description);
  const dialogue = dialogueText(shot), camera = [shot.camera, shot.lens].filter(Boolean).join("，");
  const beats = direction?.beats.filter(b => b.from >= 0 && b.to > b.from && b.to <= shot.duration) ?? [];
  const ranges = beats.length ? beats : [{ from: 0, to: shot.duration, acting: "", camera: "", sound: "" }];
  const segments = ranges.map((beat, i) => ({
    id: shot.id + "-" + i, from: beat.from, to: beat.to, scene, dialogue, camera, shotSize: shot.shotSize, cut: "",
    directing: direction && {
      purpose: direction.purpose, performance: [direction.performance, direction.action, beat.acting].filter(Boolean).join("，"),
      camera: [direction.lens, direction.movement, beat.camera].filter(Boolean).join("，"),
      environment: direction.environment, sound: [direction.sound, beat.sound].filter(Boolean).join("，"),
      continuity: direction.continuity, image: "", video: "",
    },
  }));
  return { id: shot.id, name: title.value, duration: shot.duration, segments, refs: references.value.map(a => a.id),
    prompt: [scene, camera, shot.lighting, dialogue, shot.sound, shot.videoPrompt].filter(Boolean).join("\n") };
});
</script>

<style scoped>
.shotScreen { max-height: 78vh; overflow: auto; overscroll-behavior: contain; }
.playerBox { height: min(48vh, 440px); background: #101114; border-radius: 8px; overflow: hidden; }
.playerBox:has(~ [data-expanded="true"]) { height: clamp(165px, 32vh, 320px); }
.shotOptions { display: flex; flex-wrap: wrap; gap: 4px 18px; margin-top: 8px; }
.shotScreen p { color: var(--el-text-color-secondary); }
.shotScreen p[role="alert"] { color: var(--el-color-danger); }
</style>
