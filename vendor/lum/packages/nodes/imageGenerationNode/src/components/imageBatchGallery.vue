<template>
  <div class="candidateGallery nodrag nopan nowheel" :class="{ expanded }" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop @wheel.stop @keydown.esc.stop="expanded = false">
    <div v-if="expanded" class="candidateGrid">
      <div v-for="(slot, i) in group.slots" :key="i" class="candidate" :class="{ current: slot.file && slot.file.url === activeUrl }">
        <button v-if="slot.file" type="button" class="useCandidate" :disabled="busy" :aria-label="`使用第 ${i + 1} 张作为输出`" @click="choose(i)">
          <img v-if="urls[i]?.value" :src="urls[i].value" alt="" draggable="false" />
          <span class="caption">{{ i + 1 }}{{ slot.file.url === activeUrl ? ' · 当前输出' : '' }}</span>
        </button>
        <button v-else type="button" class="retryCandidate" :disabled="busy" :title="slot.error" @click="emit('retry', i)">
          {{ i + 1 }} · {{ slot.error ? '重试此张' : busy ? '等待结果' : '继续生成' }}
        </button>
        <label v-if="slot.file" class="assetCheck" :title="slot.saved ? '已存入素材库' : '勾选存入素材库'">
          <input v-model="checked" type="checkbox" :value="i" :disabled="saving || slot.saved" :aria-label="`收藏第 ${i + 1} 张`" />
          <span v-if="slot.saved">已存</span>
        </label>
        <button v-if="slot.file" class="zoomCandidate" :aria-label="`放大查看第 ${i + 1} 张`" @click="zoom = i"><icon-maximize :size="13" /></button>
        <button v-if="slot.file" type="button" class="directCandidate" :disabled="busy" title="视觉导演 · 评价候选图"
          :aria-label="`视觉导演 · 评价第 ${i + 1} 张`" @click="emit('direct', slot.file)"><icon-eye :size="14" /></button>
      </div>
    </div>
    <div class="galleryFooter">
      <button v-if="expanded && checked.length" type="button" class="pill" :disabled="saving" @click="save">{{ saving ? '保存中…' : `存入素材库 (${checked.length})` }}</button>
      <button type="button" class="pill toggle" :aria-expanded="expanded" :aria-label="expanded ? '收起候选图' : '展开候选图'" @click="expanded = !expanded">
        <icon-stack-2 :size="14" />
        {{ busy || ready < group.slots.length ? `${ready}/${group.slots.length}` : `${ready} 张` }}
        <component :is="expanded ? IconChevronUp : IconChevronDown" :size="13" />
      </button>
    </div>
    <el-image-viewer v-if="zoom !== undefined && urls[zoom]?.value" :urlList="[urls[zoom]!.value]" teleported @close="zoom = undefined" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { ElImageViewer, ElMessage } from "element-plus";
import { IconStack2, IconChevronDown, IconChevronUp, IconMaximize, IconEye } from "@tabler/icons-vue";
import type { NodeMediaValue } from "@lum/nodes-scaffold/values";
import { useNodeFiles } from "@lum/nodes-scaffold/workspaceFiles";
import { showNodeError } from "@lum/node-shared/showNodeError";
import type { ImageBatch } from "../imageBatch";

const props = defineProps<{ group: ImageBatch; activeUrl?: string; busy: boolean; label: string }>();
const emit = defineEmits<{ select: [index: number]; retry: [index: number]; saved: [groupId: string, index: number]; direct: [file: NodeMediaValue] }>();
const expanded = ref(false);
const checked = ref<number[]>([]);
const zoom = ref<number>();
const saving = ref(false);
const files = useNodeFiles();
const urls = Array.from({ length: 4 }, (_, i) => files.useFileUrl(() => expanded.value ? props.group.slots[i]?.file : undefined, e => showNodeError(e, "候选图预览失败")));
const ready = computed(() => props.group.slots.filter(slot => slot.file).length);
watch(() => props.group.id, () => { expanded.value = false; checked.value = []; zoom.value = undefined; });

function choose(index: number) {
  emit("select", index);
  expanded.value = false;
}

async function save() {
  if (saving.value || !checked.value.length) return;
  const group = props.group;
  const indices = [...checked.value];
  const workspace = files.getWorkspaceFiles();
  const label = props.label.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_").trim().slice(0, 70) || "生成图片";
  saving.value = true;
  try {
    for (const i of indices) {
      const slot = group.slots[i];
      if (!slot?.file || slot.saved) continue;
      const ext = slot.file.url.match(/\.[a-z0-9]{1,8}$/i)?.[0] ?? "";
      const name = `${label}-${group.id.slice(0, 8)}-${i + 1}${ext}`;
      const content = await workspace.read(slot.file.url);
      const response = await fetch(`/api/assets/save?path=${encodeURIComponent(name)}`, { method: "PUT", body: content, headers: { "Content-Type": "application/octet-stream", "x-lum-workspace": "1" } });
      const result = await response.json();
      if (!response.ok || result.code !== 200) throw Error(result.message || "素材保存失败");
      emit("saved", group.id, i);
      if (props.group.id === group.id) checked.value = checked.value.filter(value => value !== i);
    }
    ElMessage.success("已存入素材库");
  } catch (error) { showNodeError(error, "候选图保存失败"); }
  finally { saving.value = false; }
}
</script>

<style scoped lang="scss">
.candidateGallery {
  position: absolute; right: 6px; bottom: 6px; z-index: 3;
  color: #fff; font-size: 11px; line-height: 1.3;
  &.expanded { inset: 0; display: flex; flex-direction: column; padding: 6px; background: #202123; container-type: inline-size; }
  button { color: inherit; cursor: pointer; font: inherit; }
  button:disabled { cursor: default; }
  button:focus-visible, input:focus-visible { outline: 2px solid #b4e97c; outline-offset: -2px; }
  .candidateGrid { display: grid; flex: 1; min-height: 0; grid-template-columns: repeat(2,minmax(0,1fr)); grid-auto-rows: minmax(72px,1fr); gap: 4px; overflow-y: auto; }
  @container (width < 160px) {
    .candidateGrid { grid-template-columns: minmax(0,1fr); }
  }
  .candidate { position: relative; container-type: inline-size; min-width: 0; min-height: 0; border-radius: 6px; overflow: hidden; border: 1px solid #535558; background: #171819;
    &.current { border-color: #b4e97c; }
    .useCandidate,.retryCandidate { display: grid; place-items: center; width: 100%; height: 100%; padding: 0; background: transparent; border: 0; }
    img { width: 100%; height: 100%; position: absolute; inset: 0; object-fit: contain; }
    .caption { position: absolute; bottom: 3px; left: 3px; padding: 1px 5px; background: #151618dc; border-radius: 4px; font-size: 10px; }
    .assetCheck,.zoomCandidate,.directCandidate { position: absolute; top: 3px; display: flex; align-items: center; justify-content: center; min-width: 23px; height: 21px; padding: 0; border-radius: 4px; border: 0; background: #151618dd; }
    .assetCheck { right: 3px; input { margin: 0; accent-color: #b4e97c; } }
    .zoomCandidate { left: 3px; }
    .directCandidate { left: 29px; }
    @container (width < 100px) {
      .directCandidate { left: 3px; top: 27px; }
      .assetCheck span { display: none; }
    }
  }
  .galleryFooter { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px; }
  &.expanded .galleryFooter { margin-top: 4px; }
  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 3px 7px; background: #202123ef; border: 1px solid #ffffff45; border-radius: 7px; font-size: 11px; }
  &:not(.expanded) .toggle { box-shadow: 1px 2px 0 #57595b,2px 4px 0 #343537; }
}
</style>
