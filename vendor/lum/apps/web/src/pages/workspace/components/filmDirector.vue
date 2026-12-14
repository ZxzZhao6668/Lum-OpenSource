<template>
  <el-dialog v-model="visible" class="directorDialog visualDialog" title="视觉导演" width="min(1040px, 95vw)" alignCenter appendToBody destroyOnClose
    :closeOnClickModal="false" :showClose="!writing" :closeOnPressEscape="!writing">
    <template #header="{ titleId }">
      <div class="directorHeading">
        <icon-aperture :size="21" aria-hidden="true" />
        <h2 :id="titleId">视觉导演</h2>
        <span>统一画风、光影和镜头质感</span>
      </div>
    </template>
    <div v-if="loading" class="pending" role="status">正在读取项目视觉设定…</div>
    <p v-else-if="project.failure.value" role="alert">{{ project.failure.value }}</p>
    <visualPanel v-else-if="visible" :key="serial" :directory="directory" :assets="assets" :readNodes="readNodes"
      :target="target" :label="label" :initialImage="source" :project="project" v-model:writing="writing" @close="visible = false" />
  </el-dialog>
</template>

<script setup lang="ts">
import { ref, shallowRef } from "vue";
import { IconAperture } from "@tabler/icons-vue";
import type { DirectionImage } from "@lum/node-shared/filmDirection";
import type { BoardAsset } from "../panels/storyboard/boardProject";
import type { listFilmSources } from "./filmSources";
import { useDirectionProject } from "./useDirectionProject";
import visualPanel from "./visualPanel.vue";

const props = defineProps<{
  directory: string; assets: BoardAsset[]; readNodes: Parameters<typeof listFilmSources>[1];
}>();
const visible = ref(false), loading = ref(false), writing = ref(false), serial = ref(0);
const target = ref("project"), label = ref("整个项目"), source = shallowRef<DirectionImage>();
const project = useDirectionProject(props.directory, visible);
async function open(key = "project", name = "整个项目", image?: DirectionImage) {
  if (visible.value) return;
  target.value = key;
  label.value = name;
  source.value = image;
  serial.value++;
  loading.value = true;
  visible.value = true;
  await project.reload();
  loading.value = false;
}
defineExpose({ open, prompt: project.prompt, art: project.art });
</script>

<style scoped>
.pending { min-height: 120px; display:grid; place-items:center; }
[role=alert] { color: var(--el-color-danger); padding: 12px 24px; }
</style>
