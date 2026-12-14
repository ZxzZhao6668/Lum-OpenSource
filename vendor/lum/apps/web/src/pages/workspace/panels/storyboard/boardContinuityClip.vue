<template>
  <div class="continuityClip">
    <button v-if="!url" type="button" :disabled="loading" @click="load">{{ loading ? '正在读取…' : '查看已采用版本的结尾' }}</button>
    <video v-else controls muted playsinline :src="url" @loadedmetadata="seekEnd" @error="error = '无法播放该版本，请核对前镜成片。'" />
    <small v-if="error" role="alert">{{ error }}</small>
  </div>
</template>
<script setup lang="ts">
import { onScopeDispose, ref } from "vue";
import useWorkspaceFiles from "@/lib/workspaceFiles";

const props = defineProps<{ directory: string; path: string; mimeType: string }>();
const url = ref(""), loading = ref(false), error = ref("");
let release: (() => void) | undefined;
onScopeDispose(() => release?.());
async function load() {
  if (loading.value || url.value) return;
  loading.value = true;
  error.value = "";
  try {
    const handle = useWorkspaceFiles(props.directory).acquireUrl(props.path, props.mimeType, undefined, 512 * 1024 * 1024);
    release = handle.release;
    url.value = await handle.url;
  } catch (cause) {
    release?.();
    release = undefined;
    error.value = cause instanceof Error ? cause.message : "无法加载上镜成片";
  } finally { loading.value = false; }
}
function seekEnd(event: Event) {
  const player = event.target as HTMLVideoElement;
  if (Number.isFinite(player.duration)) player.currentTime = Math.max(0, player.duration - 0.05);
}
</script>
<style scoped>
.continuityClip {
  margin: 8px 0;
  button { cursor: pointer; color: var(--lum-link); background: none; border: 0; }
  video { width: 100%; max-height: 230px; background: black; }
  small { color: var(--el-color-danger); }
}
</style>
