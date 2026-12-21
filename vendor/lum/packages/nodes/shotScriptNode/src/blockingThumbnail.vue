<template>
  <span ref="element" class="castImage">
    <img v-if="src" :src="src" draggable="false" alt="" @error="src = ''" />
    <icon-man v-else :size="17" />
  </span>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue";
import { IconMan } from "@tabler/icons-vue";
const props = defineProps<{ path: string; readFrame: (path: string) => Promise<Blob> }>();
const element = ref<HTMLElement>();
const src = ref("");
const visible = ref(false);
let observer: IntersectionObserver | undefined;
onMounted(() => {
  observer = new IntersectionObserver(entries => { visible.value = !!entries[0]?.isIntersecting; });
  if (element.value) observer.observe(element.value);
});
onBeforeUnmount(() => observer?.disconnect());
watch([visible, () => props.path], async ([show, path], _, onCleanup) => {
  if (!show) return;
  let disposed = false;
  let url = "";
  onCleanup(() => {
    disposed = true;
    if (url) URL.revokeObjectURL(url);
    src.value = "";
  });
  try {
    const image = await props.readFrame(path);
    if (!disposed) src.value = url = URL.createObjectURL(image);
  } catch {
    if (!disposed) src.value = "";
  }
});
</script>

<style scoped lang="scss">
.castImage {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  img { width: 100%; height: 100%; object-fit: cover; border-radius: 5px; }
}
</style>
