<template>
  <el-dialog v-model="visible" :title="saving ? '保存选区为工作流' : '我的工作流'" width="min(560px, calc(100vw - 32px))"
    alignCenter appendToBody destroyOnClose :closeOnClickModal="!busy" :closeOnPressEscape="!busy" :showClose="!busy">
    <div class="workflowForm">
      <template v-if="saving">
        <label>工作流名称<el-input v-model="name" maxlength="100" placeholder="例如：人物商品短片" @keyup.enter="save" /></label>
        <p>{{ draft?.nodes.length }} 个节点 · {{ draft?.edges.length }} 条内部连线</p>
        <p>将保存布局和生成参数。图片、音视频、文本正文，以及含文件路径或凭据的提示词，在使用时重新填写。</p>
      </template>
      <template v-else>
        <label v-if="library.length">选择工作流
          <el-select v-model="selectedKey" :disabled="busy" aria-label="选择工作流" @change="resetInputs">
            <el-option v-for="entry in library" :key="entry.key" :value="entry.key" :label="entry.workflow.name" />
          </el-select>
        </label>
        <div v-else class="emptyLibrary">
          <strong>还没有保存的工作流</strong>
          <p>框选节点或选择分组，点击「存为工作流」就能在其他画布复用。</p>
        </div>
        <template v-if="selected">
          <p>{{ selected.nodes.length }} 个节点 · {{ selected.edges.length }} 条内部连线</p>
          <label v-for="slot in inputSlots" :key="selectedKey + slot.key">
            {{ slot.label }} · {{ inputLabels[slot.kind] }}
            <el-input v-if="slot.kind === 'text' || slot.kind === 'prompt'" v-model="texts[slot.key]" type="textarea" :rows="2" :disabled="busy" />
            <input v-else type="file" :accept="slot.kind + '/*'" :disabled="busy" @change="chooseFile(slot.key, $event)" />
          </label>
          <p v-if="inputSlots.length">也可以留空，插入后在画布上补充。</p>
        </template>
      </template>
      <p v-if="errorText" class="workflowError" role="alert">{{ errorText }}</p>
    </div>
    <template #footer>
      <el-button :disabled="busy" @click="visible = false">取消</el-button>
      <el-button v-if="saving" type="primary" :disabled="!name.trim()" @click="save">保存工作流</el-button>
      <el-button v-else type="primary" :disabled="!selected" :loading="busy" @click="insert">插入当前画布</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { ElMessage } from "element-plus";
import { uploadNodeFile } from "@lum/nodes-scaffold/workspaceFiles";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { cloneCanvasGraph, listCanvasWorkflows, prepareCanvasWorkflow, saveCanvasWorkflow, workflowInputs, type CanvasWorkflow } from "../canvasWorkflow";
import { getCanvasFileType } from "../canvasDrop";
import { getSelectionTree } from "../selectionNodes";

const props = defineProps<{ directory: string; availableNodes: { type: string }[]; disabled: boolean; getSignal: () => AbortSignal;
  batchHistory: (action: () => Promise<void>) => Promise<void> }>();
const flow = useVueFlow();
const visible = ref(false), saving = ref(false), busy = ref(false);
const draft = shallowRef<CanvasWorkflow>();
const library = shallowRef<ReturnType<typeof listCanvasWorkflows>>([]);
const selectedKey = ref(""), name = ref(""), errorText = ref("");
const selected = computed(() => library.value.find(item => item.key === selectedKey.value)?.workflow);
const inputLabels = { text: "文本 / 台词", prompt: "提示词", image: "参考图片", audio: "音频", video: "视频" };
const inputSlots = computed(() => selected.value?.nodes.flatMap(node => workflowInputs(node).map(kind => ({
  kind, key: node.id + "." + kind, label: node.data?.label ?? "节点",
}))) ?? []);
const texts = ref<Record<string, string>>({});
const files = new Map<string, File>();
let operation: AbortController | undefined;

function resetInputs() {
  files.clear();
  texts.value = {};
  errorText.value = "";
  for (const node of selected.value?.nodes ?? []) texts.value[node.id + ".prompt"] = node.data?.prompt ?? "";
}

function chooseFile(key: string, event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) files.set(key, file);
  else files.delete(key);
}

function openSave() {
  if (props.disabled || busy.value) return;
  const nodes = getSelectionTree(flow.getSelectedNodes.value, flow.getNodes.value);
  if (!nodes.length) return;
  const ids = new Set(nodes.map(node => node.id));
  try {
    draft.value = prepareCanvasWorkflow("", nodes.map(node => ({ ...node,
      position: ids.has(node.parentNode ?? "") ? node.position : node.computedPosition,
      style: typeof node.style === "function" ? node.style(node) ?? undefined : node.style })), flow.getEdges.value);
    name.value = nodes[0]?.type === "canvasGroup" ? draft.value.nodes[0]!.data?.label ?? "" : "";
    saving.value = visible.value = true;
    errorText.value = "";
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "读取选区失败"); }
}

function save() {
  if (!draft.value || !name.value.trim() || props.disabled) return;
  try {
    saveCanvasWorkflow({ ...draft.value, name: name.value });
    visible.value = false;
    ElMessage.success("已保存到「我的工作流」");
  } catch (error) { errorText.value = error instanceof Error ? error.message : "保存工作流失败"; }
}

function openLibrary() {
  if (props.disabled || busy.value) return;
  saving.value = false;
  visible.value = true;
  try {
    library.value = listCanvasWorkflows();
    selectedKey.value = library.value[0]?.key ?? "";
    resetInputs();
  } catch (error) {
    library.value = [];
    errorText.value = error instanceof Error ? error.message : "读取工作流失败";
  }
}

async function insert() {
  const template = selected.value;
  if (!template || busy.value || props.disabled) return;
  const controller = new AbortController();
  operation = controller;
  const signal = AbortSignal.any([controller.signal, props.getSignal()]);
  busy.value = true;
  errorText.value = "";
  const workspace = useWorkspaceFiles(props.directory);
  const uploaded: string[] = [];
  let inserted = false;
  try {
    const missing = template.nodes.find(node => node.type !== "canvasGroup" && !props.availableNodes.some(item => item.type === node.type));
    if (missing) throw new Error("请先启用对应的节点插件：" + missing.type);
    const { x, y, zoom } = flow.viewport.value;
    const { width, height } = flow.dimensions.value;
    const graph = cloneCanvasGraph(template.nodes, template.edges, { x: (width * 0.25 - x) / zoom, y: (height * 0.25 - y) / zoom });
    for (const [index, saved] of template.nodes.entries()) {
      const copy = graph.nodes[index]!;
      for (const kind of workflowInputs(saved)) {
        const key = saved.id + "." + kind;
        if (kind === "text") copy.data.textSnapshot = texts.value[key] ?? "";
        else if (kind === "prompt") {
          copy.data.prompt = texts.value[key] ?? "";
          copy.data.promptModel = copy.data.prompt.split("\n").map((text: string) => [{ type: "Write", text }]);
        } else {
          const file = files.get(key);
          if (!file) continue;
          const type = getCanvasFileType(file);
          if (kind !== type.kind) throw new Error(copy.data.label + "：请选择" + inputLabels[kind] + "文件");
          signal.throwIfAborted();
          const url = await uploadNodeFile(workspace, copy.id, file);
          uploaded.push(url);
          copy.data.outputs = { [kind]: { dataType: kind.toUpperCase(), value: { url, mimeType: type.mimeType } } };
        }
      }
    }
    signal.throwIfAborted();
    await props.batchHistory(async () => {
      signal.throwIfAborted();
      flow.removeSelectedElements();
      flow.addNodes(graph.nodes);
      flow.addEdges(graph.edges);
      inserted = true;
    });
    if (!signal.aborted) {
      visible.value = false;
      ElMessage.success("工作流已插入当前画布");
    }
  } catch (error) {
    if (!inserted) await Promise.allSettled(uploaded.map(path => workspace.remove(path)));
    if (!signal.aborted) errorText.value = error instanceof Error ? error.message : "插入工作流失败";
  } finally { busy.value = false; operation = undefined; }
}

watch(() => props.disabled, disabled => { if (disabled) { operation?.abort(); visible.value = false; } }, { flush: "sync" });
onScopeDispose(() => operation?.abort());
defineExpose({ openSave, openLibrary });
</script>

<style scoped lang="scss">
.workflowForm {
  display: grid;
  gap: 14px;
  max-height: 60vh;
  overflow: auto;
  grid-template-columns: minmax(0, 1fr);
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  .emptyLibrary {
    text-align: center;
    padding: 24px 12px;
    strong { display: block; color: var(--lum-text); margin-bottom: 8px; }
  }
  label {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
    font-size: 13px;
    color: var(--lum-text);
    input[type="file"] {
      box-sizing: border-box;
      width: 100%;
      padding: 5px;
      text-overflow: ellipsis;
      overflow: hidden;
      color: var(--lum-muted);
      border-radius: 9px;
      border: 1px solid var(--lum-line);
      &::file-selector-button {
        background: var(--el-fill-color);
        border: none;
        border-radius: 6px;
        color: var(--lum-text);
        padding: 6px 10px;
        margin-right: 8px;
      }
      &:enabled::file-selector-button { cursor: pointer; }
      &:enabled:hover::file-selector-button { background: var(--lum-accent-soft); }
      &:focus-visible { outline: 1px solid var(--lum-link); outline-offset: -1px; }
    }
  }
  p { margin: 0; color: var(--lum-muted); font-size: 13px; line-height: 1.65; }
  .workflowError { color: var(--el-color-danger); }
}
</style>
