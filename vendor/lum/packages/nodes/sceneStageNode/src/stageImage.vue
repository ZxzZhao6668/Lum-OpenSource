<template>
  <img v-if="url && !failed" class="stageImage" :src="url" :alt="alt" draggable="false" @error="failed = true" />
  <span v-else class="stageImage loading" :title="failed ? '图片无法读取，请在片场中核对素材' : '正在读取图片'">
    <icon-photo-off v-if="failed" :size="18" aria-label="图片无法读取" />
    <icon-photo v-else :size="18" aria-label="正在读取图片" />
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { IconPhoto, IconPhotoOff } from "@tabler/icons-vue";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import type { SceneMedia } from "@lum/node-shared/sceneStage";

const props = defineProps<{ image: SceneMedia; alt: string }>();
const failed = ref(false);
const file = computed(() => ({ url: props.image.path, mimeType: props.image.mimeType }));
watch(file, () => { failed.value = false; });
const url = useNodeFiles().useFileUrl(file, () => { failed.value = true; });
</script>

<style scoped lang="scss">
.stageImage {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: var(--el-fill-color-dark);
  &.loading {
    display: grid;
    place-items: center;
    color: var(--el-text-color-secondary);
  }
}
</style>
