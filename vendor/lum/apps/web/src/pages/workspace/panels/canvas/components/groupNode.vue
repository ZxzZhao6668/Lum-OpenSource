<template>
  <div class="groupNode" :class="{ selected, resizing: !!resize }">
    <input
      v-if="editingLabel && !readOnly"
      ref="labelInput"
      v-model="labelDraft"
      class="groupLabelInput nodrag nopan"
      aria-label="分组名称"
      @pointerdown.stop
      @mousedown.stop
      @click.stop
      @dblclick.stop
      @keydown.stop
      @keydown.enter="confirmLabel"
      @keydown.esc.prevent="editingLabel = false"
      @blur="saveLabel" />
    <span v-else class="groupLabel" :tabindex="readOnly ? undefined : 0" :title="readOnly ? data.label || '分组' : `${data.label || '分组'}（双击编辑名称）`" @dblclick.stop="editLabel" @keydown.enter.stop.prevent="editLabel">
      {{ data.label || "分组" }}
    </span>
    <div v-if="scene && !readOnly" class="sceneActions nodrag nopan" @pointerdown.stop @mousedown.stop @click.stop @dblclick.stop>
      <button type="button" @click="returnToScene">返回写作场次</button>
      <button type="button" aria-haspopup="dialog" @click="openImages">采用到本场分镜</button>
      <dialog ref="imageDialog" class="sceneImageDialog" aria-label="采用到本场分镜" @close="showImages = false">
        <h3>采用到本场分镜</h3>
        <p>{{ data.label }}</p>
        <label v-if="images.length">组内图片
          <select v-model="chosenImage" aria-label="选择本场分镜图片" :disabled="adopting">
            <option value="">选择图片</option>
            <option v-for="image in images" :key="image.id" :value="image.id">{{ image.name }}</option>
          </select>
        </label>
        <button v-if="images.length" type="button" :disabled="!chosenImage || adopting" @click="adoptImage">确认为本场新镜头</button>
        <span v-else>将有图片输出的节点拖入此组后可采用。</span>
        <p role="status">{{ receipt }}</p>
        <button type="button" @click="imageDialog?.close()">关闭</button>
      </dialog>
    </div>
    <button
      v-for="corner in readOnly ? [] : resizeCorners"
      :key="corner.name"
      class="resizeCorner nodrag nopan"
      :class="corner.name"
      type="button"
      :aria-label="`调整分组${corner.label}`"
      @pointerdown.stop.prevent="startResize($event, corner)"
      @pointermove.stop="moveResize"
      @pointerup.stop="finishResize"
      @pointercancel="finishResize"
      @lostpointercapture="finishResize"
      @mousedown.stop
      @click.stop
      @dblclick.stop />
  </div>
</template>

<script setup lang="ts">
import { computed, inject, nextTick, onBeforeUnmount, ref, shallowRef, watch } from "vue";
import { embeddedHostOrigin, embeddedProjectId } from "@/lib/embeddedProject";
import { parseWritingScene, sceneImageOutput } from "../writingScene";
import { useVueFlow, type GraphNode, type NodeProps } from "@vue-flow/core";
import { ElMessage } from "element-plus";

const props = withDefaults(defineProps<NodeProps & { readOnly?: boolean }>(), { readOnly: false });
const flow = useVueFlow();
const hostOrigin = embeddedHostOrigin();
const scene = computed(() => {
  if (!hostOrigin || !props.data?.writingScene) return;
  try { return parseWritingScene(props.data.writingScene, embeddedProjectId()); } catch { return; }
});
const showImages = ref(false), chosenImage = ref(""), receipt = ref(""), adopting = ref(false);
const imageDialog = ref<HTMLDialogElement>();
function openImages() {
  showImages.value = true;
  imageDialog.value?.showModal();
}
const images = computed(() => !scene.value || !showImages.value ? [] : flow.getNodes.value.flatMap(node => {
  const image = sceneImageOutput(flow.getNodes.value, props.id, node.id);
  return image ? [{ id:node.id, name:image.name }] : [];
}));
function returnToScene() {
  if (scene.value) window.parent.postMessage({type:"lum:returnWritingScene",scene:{...scene.value}},hostOrigin);
}
let cancelAdoption: (() => void) | undefined;
function adoptImage() {
  if (!scene.value || adopting.value || !images.value.some(image => image.id === chosenImage.value)) return;
  const id = crypto.randomUUID();
  adopting.value = true; receipt.value = "正在核对原图…";
  const cleanup = () => {
    clearTimeout(timer); window.removeEventListener("message", receive);
    adopting.value = false; cancelAdoption = undefined;
  };
  const receive = (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== hostOrigin || event.data?.type !== "lum:adoptionResponse" || event.data.id !== id) return;
    cleanup();
    receipt.value = event.data.error || event.data.result?.error || (event.data.result?.shotId ? "已保存到本场分镜：" + event.data.result.name : "未收到采用回执");
  };
  const timer = setTimeout(() => { cleanup(); receipt.value = "采用回执超时，请返回本场核对或重试"; },120000);
  window.addEventListener("message", receive); cancelAdoption = cleanup;
  window.parent.postMessage({type:"lum:adoptionRequest",id,method:"sceneImage",groupId:props.id,nodeId:chosenImage.value},hostOrigin);
}
onBeforeUnmount(() => cancelAdoption?.());
const batchHistory = inject<((action: () => Promise<void>) => Promise<void>) | undefined>("batchCanvasHistory", undefined);
const editingLabel = ref(false);
const labelDraft = ref("");
const labelInput = ref<HTMLInputElement>();
const resizeCorners = [
  { name: "topLeft", label: "左上角", x: -1, y: -1 },
  { name: "topRight", label: "右上角", x: 1, y: -1 },
  { name: "bottomLeft", label: "左下角", x: -1, y: 1 },
  { name: "bottomRight", label: "右下角", x: 1, y: 1 },
] as const;
type ResizeCorner = typeof resizeCorners[number];
const resize = shallowRef<{
  node: GraphNode;
  corner: ResizeCorner;
  element: HTMLElement;
  pointerId: number;
  point: { x: number; y: number };
  position: { x: number; y: number };
  width: number;
  height: number;
  resolve: () => void;
}>();

async function editLabel() {
  if (props.readOnly) return;
  labelDraft.value = props.data.label || "分组";
  editingLabel.value = true;
  await nextTick();
  labelInput.value?.select();
}

function saveLabel() {
  if (props.readOnly || !editingLabel.value) return;
  const label = labelDraft.value.trim();
  if (label) flow.updateNodeData(props.id, { label });
  editingLabel.value = false;
}

function confirmLabel(event: KeyboardEvent) {
  if (props.readOnly || event.isComposing) return;
  event.preventDefault();
  saveLabel();
}

function startResize(event: PointerEvent, corner: ResizeCorner) {
  if (props.readOnly || event.button !== 0 || resize.value) return;
  const node = flow.findNode(props.id);
  if (!node) return;
  const action = () => new Promise<void>(resolve => {
    if (props.readOnly) return resolve();
    const element = event.currentTarget as HTMLElement;
    resize.value = {
      node, corner, element, pointerId: event.pointerId,
      point: flow.screenToFlowCoordinate({ x: event.clientX, y: event.clientY }),
      position: { ...node.position }, width: node.dimensions.width, height: node.dimensions.height, resolve,
    };
    node.resizing = true;
    element.setPointerCapture(event.pointerId);
  });
  void (batchHistory ? batchHistory(action) : action()).catch(error => {
    finishResize();
    ElMessage.error(error instanceof Error ? error.message : "分组缩放失败");
  });
}

function moveResize(event: PointerEvent) {
  if (props.readOnly) return finishResize();
  const state = resize.value;
  if (!state || event.pointerId !== state.pointerId) return;
  if (flow.findNode(props.id) !== state.node) return finishResize();
  const point = flow.screenToFlowCoordinate({ x: event.clientX, y: event.clientY });
  const width = Math.max(120, state.width + (point.x - state.point.x) * state.corner.x);
  const height = Math.max(80, state.height + (point.y - state.point.y) * state.corner.y);
  const position = {
    x: state.position.x + (state.corner.x < 0 ? state.width - width : 0),
    y: state.position.y + (state.corner.y < 0 ? state.height - height : 0),
  };
  const dx = position.x - state.node.position.x;
  const dy = position.y - state.node.position.y;
  for (const child of flow.getNodes.value) {
    if (child.parentNode === props.id) flow.updateNode(child.id, { position: { x: child.position.x - dx, y: child.position.y - dy } });
  }
  flow.updateNode(props.id, {
    position,
    style: { ...(typeof state.node.style === "object" ? state.node.style : {}), width: `${width}px`, height: `${height}px` },
  });
  state.node.dimensions = { width, height };
}

function finishResize(event?: PointerEvent) {
  const state = resize.value;
  if (!state || (event && event.pointerId !== state.pointerId)) return;
  resize.value = undefined;
  state.node.resizing = false;
  if (state.element.hasPointerCapture(state.pointerId)) state.element.releasePointerCapture(state.pointerId);
  state.resolve();
}

onBeforeUnmount(() => finishResize());
watch(() => props.readOnly, readOnly => {
  if (!readOnly) return;
  editingLabel.value = false;
  finishResize();
});

watch(
  () => props.readOnly ? [] : flow.getNodes.value.filter(node => node.parentNode === props.id),
  children => {
    if (props.readOnly) return;
    // ACT: 拖动期间保持分组框不变，松手后由画布统一贴合内容。
    children.forEach(node => { node.expandParent = false; });
  },
  { immediate: true },
);
</script>

<style lang="scss" scoped>
.groupNode {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border: 1px solid var(--el-border-color);
  border-radius: var(--el-border-radius-base);
  background: color-mix(in srgb, var(--groupColor, var(--el-fill-color-light)) var(--groupOpacity, 25%), transparent);

  &.selected {
    border-color: color-mix(in srgb, var(--el-color-primary) 50%, var(--el-border-color));
  }

  &:hover,
  &.selected,
  &.resizing {
    .resizeCorner { opacity: 1; }
  }

  .groupLabel,
  .groupLabelInput {
    position: absolute;
    left: 0;
    bottom: calc(100% + 8px);
    height: 22px;
    max-width: 100%;
    line-height: 20px;
  }

  .groupLabel {
    color: var(--el-text-color-secondary);
    font-size: 12px;
    user-select: none;
    display: inline-block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .groupLabelInput {
    box-sizing: border-box;
    width: 100%;
    padding: 0 3px;
    border: 1px solid var(--el-color-primary);
    border-radius: var(--el-border-radius-small);
    outline: none;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    font-family: inherit;
    font-size: 12px;
  }

  .resizeCorner {
    position: absolute;
    width: 9px;
    height: 9px;
    padding: 0;
    border: 1px solid var(--el-color-primary);
    border-radius: 2px;
    background: var(--el-bg-color);
    opacity: 0;
    touch-action: none;

    &:focus-visible { opacity: 1; }
    &.topLeft { top: -5px; left: -5px; cursor: nwse-resize; }
    &.topRight { top: -5px; right: -5px; cursor: nesw-resize; }
    &.bottomLeft { bottom: -5px; left: -5px; cursor: nesw-resize; }
    &.bottomRight { bottom: -5px; right: -5px; cursor: nwse-resize; }
  }
  .sceneActions {
    position: absolute;
    z-index: 2;
    inset: 4px 12px auto;
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    width: fit-content;
    padding: 2px 4px;
    background: var(--el-bg-color);
    font-size: 12px;
    button, select { font: inherit; color: var(--el-text-color-regular); background: var(--el-bg-color); border: 1px solid var(--el-border-color); border-radius: 4px; }
    button { cursor: pointer; }
    .sceneImageDialog {
      color: var(--el-text-color-primary); background: var(--el-bg-color);
      border: 1px solid var(--el-border-color); border-radius: 10px; padding: 18px 22px; font-size: 14px;
      button, select { padding: 4px 8px; margin: 3px; }
      &::backdrop { background: rgb(0 0 0 / .35); }
    }
  }
}
</style>
