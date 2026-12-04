<template>
  <div class="feedbackHint nodrag nopan" role="group" aria-label="提修改意见">
    <el-radio-group v-model="mode" size="small" aria-label="意见作用范围">
      <el-radio-button value="nodes">框选节点</el-radio-button>
      <el-radio-button value="text">选择文字</el-radio-button>
    </el-radio-group>
    <small>{{ mode === 'nodes' ? '在画布上拖动，或点击单个节点' : '拖选原文，或点击节点选取文字' }}</small>
    <el-button v-if="mode === 'nodes' && selected.length" size="small" text @click="chooseNodes(selected)">使用当前选区（{{ selected.length }}）</el-button>
    <el-button size="small" text aria-label="退出提意见" @click="emit('close')">退出</el-button>
  </div>
  <teleport to="body"><div v-if="box" class="feedbackBox" :style="box" /></teleport>
  <el-dialog :modelValue="!!targetIds.length" title="提修改意见" width="min(460px, calc(100vw - 32px))" alignCenter appendToBody :showClose="!sending" :closeOnPressEscape="!sending" :closeOnClickModal="!sending" @update:modelValue="cancelDialog">
    <div class="feedbackForm">
      <div v-if="mode === 'nodes'" class="feedbackTargets" aria-label="目标节点">
        <span v-for="target in targets" :key="target.id">{{ target.label }}</span>
      </div>
      <template v-else>
        <el-radio-group v-if="fields.length > 1" :modelValue="field" :disabled="sending" size="small" @change="selectField($event as Field)">
          <el-radio-button v-for="item in fields" :key="item.key" :value="item.key">{{ item.label }}</el-radio-button>
        </el-radio-group>
        <label v-if="!excerpt || changingRange">拖选要修改的原文
          <textarea ref="sourceInput" class="feedbackSource" :value="snapshot" readonly :disabled="sending" aria-label="选择要修改的原文" @select="readInputSelection" />
        </label>
        <blockquote v-if="excerpt">{{ excerpt.original }}</blockquote>
        <el-button v-if="excerpt && !changingRange" size="small" text :disabled="sending" @click="changeRange">重新选择文字</el-button>
      </template>
      <label>修改意见<textarea ref="noteInput" v-model="note" :readonly="sending" rows="3" maxlength="6000" aria-label="修改意见" placeholder="希望这里怎么改？" /></label>
      <p v-if="errorText" role="alert">{{ errorText }}</p>
    </div>
    <template #footer>
      <el-button :disabled="sending" @click="cancelDialog">取消</el-button>
      <el-button type="primary" :loading="sending" :disabled="!note.trim() || (mode === 'text' && !excerpt)" @click="submit">发送给 Agent</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onScopeDispose, ref, watch } from "vue";
import { useVueFlow, type GraphNode } from "@vue-flow/core";
import { ElMessage } from "element-plus";
import { getSelectionTree } from "../selectionNodes";
import type { RevisionFeedback } from "@/components/agent/canvasRevision";

type Field = "text" | "prompt";
type Excerpt = { nodeId: string; field: Field; start: number; end: number; original: string };
const props = defineProps<{ directory: string; canvasId: string; showAgent: () => Promise<void> }>();
const emit = defineEmits<{ close: [] }>();
const flow = useVueFlow(), mode = ref<"nodes" | "text">("nodes");
const selected = computed(() => flow.getSelectedNodes.value.filter(node => !node.hidden));
const targetIds = ref<string[]>([]), note = ref(""), errorText = ref(""), sending = ref(false);
const field = ref<Field>("text"), snapshot = ref(""), excerpt = ref<Excerpt>(), changingRange = ref(false);
const sourceInput = ref<HTMLTextAreaElement>(), noteInput = ref<HTMLTextAreaElement>();
const targets = computed(() => targetIds.value.map(id => ({ id, label: String(flow.findNode(id)?.data?.label || id) })));
const fields = computed(() => fieldOptions(flow.findNode(targetIds.value[0] ?? "")));
const drag = ref<{ x: number; y: number; endX: number; endY: number; pointer: number; nodeId?: string }>();
const box = computed(() => {
  const d = drag.value;
  if (!d || mode.value !== "nodes" || Math.abs(d.endX-d.x)+Math.abs(d.endY-d.y)<4) return;
  return { left: Math.min(d.x,d.endX)+"px", top: Math.min(d.y,d.endY)+"px", width: Math.abs(d.endX-d.x)+"px", height: Math.abs(d.endY-d.y)+"px" };
});
function fieldOptions(node?: GraphNode) {
  if (!node) return [];
  const values: {key: Field; label: string; value: string}[] = [];
  const text = node.data?.outputs?.text?.value ?? node.data?.textSnapshot;
  if (node.type === "remote-textNode" && typeof text === "string" && text.length) values.push({ key: "text", label: "正文", value: text });
  if (["remote-imageGenerationNode", "remote-videoGenerationNode", "remote-audioGenerationNode"].includes(node.type)
    && typeof node.data?.prompt === "string" && node.data.prompt.length) values.push({ key: "prompt", label: "提示词", value: node.data.prompt });
  return values;
}
function chooseNodes(nodes: GraphNode[]) {
  const items = getSelectionTree(nodes, flow.nodes.value).filter(node => !node.hidden && node.type !== "canvasGroup");
  if (!items.length) { ElMessage.info("请框选至少一个可编辑节点。"); return; }
  targetIds.value = [...new Set(items.map(node => node.id))];
  nextTick(() => noteInput.value?.focus());
}
function selectField(key: Field) {
  const item = fields.value.find(candidate => candidate.key === key);
  if (!item) return;
  field.value = item.key; snapshot.value = item.value; excerpt.value = undefined; changingRange.value = true;
}
function chooseText(id: string, selectedText: string, selectionStart?: number) {
  const options = fieldOptions(flow.findNode(id));
  if (!options.length) { ElMessage.info("请选择文本节点的正文，或生成节点的提示词。"); return; }
  targetIds.value = [id];
  const candidates = selectedText ? options.filter(item => item.value.includes(selectedText)) : [];
  const item = candidates.length === 1 ? candidates[0]! : options[0]!;
  selectField(item.key);
  // Rich text can render the same sentence more than once. Require an explicit offset when ambiguous.
  const start = selectionStart ?? item.value.indexOf(selectedText);
  if (selectedText && candidates.length === 1 && start >= 0 && item.value.slice(start, start+selectedText.length) === selectedText
    && (selectionStart !== undefined || start === item.value.lastIndexOf(selectedText))) {
    excerpt.value = { nodeId: id, field: item.key, start, end: start+selectedText.length, original: selectedText };
    changingRange.value = false;
    nextTick(() => noteInput.value?.focus());
  } else nextTick(() => sourceInput.value?.focus());
}
function readInputSelection() {
  const input = sourceInput.value;
  if (!input) return;
  const start = input.selectionStart, end = input.selectionEnd;
  excerpt.value = end > start ? { nodeId: targetIds.value[0]!, field: field.value, start, end, original: snapshot.value.slice(start,end) } : undefined;
}
function changeRange() { excerpt.value = undefined; changingRange.value = true; nextTick(() => sourceInput.value?.focus()); }
function cancelDialog() { if (sending.value) return; attempt = undefined; targetIds.value = []; errorText.value = note.value = ""; excerpt.value = undefined; changingRange.value = false; }

function onDown(event: PointerEvent) {
  const el = event.target;
  if (targetIds.value.length || event.button !== 0 || !event.isPrimary || !(el instanceof Element)) return;
  const pane = flow.vueFlowRef.value;
  if (!pane?.contains(el) || el.closest(".feedbackHint") || !el.closest(".vue-flow__pane, .vue-flow__transformationpane")) return;
  const nodeId = el.closest(".vue-flow__node")?.getAttribute("data-id") ?? undefined;
  if (mode.value === "text" && !nodeId) return;
  event.stopImmediatePropagation();
  if (mode.value === "nodes") event.preventDefault();
  drag.value = { x:event.clientX,y:event.clientY,endX:event.clientX,endY:event.clientY,pointer:event.pointerId,nodeId };
}
function onMouseDown(event: MouseEvent) {
  if (!drag.value) return;
  event.stopImmediatePropagation();
  if (mode.value === "nodes") event.preventDefault();
}
function onMove(event: PointerEvent) {
  if (!drag.value || drag.value.pointer !== event.pointerId) return;
  drag.value.endX=event.clientX; drag.value.endY=event.clientY;
}
function renderedOffset(selection: Selection, nodeElement: Element, source: string) {
  const range = selection.getRangeAt(0);
  let block = range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
    ? range.commonAncestorContainer as Element : range.commonAncestorContainer.parentElement;
  while (block && block !== nodeElement && nodeElement.contains(block)) {
    const text = block.textContent;
    if (text) {
      const offset = source.indexOf(text);
      if (offset >= 0 && offset === source.lastIndexOf(text)) {
        const prefix = range.cloneRange();
        prefix.selectNodeContents(block);
        prefix.setEnd(range.startContainer, range.startOffset);
        const start = offset + prefix.toString().length;
        if (source.slice(start, start + selection.toString().length) === selection.toString()) return start;
      }
    }
    block = block.parentElement;
  }
}
function onUp(event: PointerEvent) {
  const d = drag.value, pane = flow.vueFlowRef.value;
  if (!d || event.pointerId !== d.pointer || !pane) return;
  drag.value = undefined;
  suppressClickUntil = performance.now() + 300;
  if (mode.value === "text" && d.nodeId) {
    const selection = window.getSelection(), input = document.activeElement;
    const nodeEl = [...pane.querySelectorAll(".vue-flow__node[data-id]")].find(el => el.getAttribute("data-id") === d.nodeId);
    if (input instanceof HTMLTextAreaElement && nodeEl?.contains(input) && fieldOptions(flow.findNode(d.nodeId)).some(option => option.value === input.value)) {
      return chooseText(d.nodeId, input.value.slice(input.selectionStart,input.selectionEnd), input.selectionStart);
    }
    const selectedText = selection?.rangeCount && nodeEl && nodeEl.contains(selection.anchorNode) && nodeEl.contains(selection.focusNode) ? selection.toString() : "";
    const candidates = selectedText ? fieldOptions(flow.findNode(d.nodeId)).filter(item => item.value.includes(selectedText)) : [];
    const offset = candidates.length === 1 && nodeEl && selection ? renderedOffset(selection, nodeEl, candidates[0]!.value) : undefined;
    chooseText(d.nodeId, selectedText, offset); return;
  }
  if (Math.abs(event.clientX-d.x) + Math.abs(event.clientY-d.y) < 5) {
    const node = d.nodeId ? flow.findNode(d.nodeId) : undefined;
    if (node) chooseNodes([node]);
    return;
  }
  const left = Math.min(d.x,event.clientX), top = Math.min(d.y,event.clientY), right = Math.max(d.x,event.clientX), bottom = Math.max(d.y,event.clientY);
  const hits = [...pane.querySelectorAll<HTMLElement>(".vue-flow__node[data-id]")].flatMap(el => {
    const r = el.getBoundingClientRect(), node = flow.findNode(el.dataset.id ?? "");
    if (!node || node.hidden || !r.width || !r.height) return [];
    if (node.type === "canvasGroup" && (r.left < left || r.right > right || r.top < top || r.bottom > bottom)) return [];
    return r.left < right && r.right > left && r.top < bottom && r.bottom > top ? [node] : [];
  });
  chooseNodes(hits);
}
let disposed = false;
let attempt: { key: string; id: string } | undefined;
async function submit() {
  if (sending.value || !note.value.trim() || !targetIds.value.length) return;
  errorText.value = "";
  if (targetIds.value.some(id => !flow.findNode(id))) {errorText.value="所选节点已变化，请重新选择。"; return;}
  if (mode.value === "text" && (!excerpt.value || fields.value.find(option => option.key === field.value)?.value !== snapshot.value)) {
    errorText.value="原文已变化，请重新选择文字。"; return;
  }
  const draft = { directory: props.directory, canvasId: props.canvasId, nodeIds: [...targetIds.value], prompt: note.value.trim(), textRange: excerpt.value ? {...excerpt.value} : undefined };
  const key = JSON.stringify(draft);
  if (attempt?.key !== key) attempt = { key, id: crypto.randomUUID() };
  const detail: RevisionFeedback = { ...draft, requestId: attempt.id };
  sending.value = true;
  try {
    await props.showAgent();
    if (disposed) return;
    window.dispatchEvent(new CustomEvent("lum:canvasRevisionFeedback",{detail}));
    if (!detail.completion) throw new Error(detail.error || "Agent 尚未就绪，请稍后再试。");
    await detail.completion;
    if (!disposed) emit("close");
  } catch (error) { errorText.value = error instanceof Error ? error.message : "发送意见失败"; }
  finally { sending.value = false; }
}
const listeners = new AbortController();
let suppressClickUntil = 0;
function stopDrag() { drag.value=undefined; }
watch(mode, stopDrag);
onMounted(() => {
  const options = { capture: true, signal: listeners.signal };
  watch(mode, value => flow.vueFlowRef.value?.classList.toggle("selectFeedbackText", value === "text"), { immediate: true });
  window.addEventListener("pointerdown",onDown,options);
  window.addEventListener("mousedown",onMouseDown,options);
  window.addEventListener("pointermove",onMove,options);
  window.addEventListener("pointerup",onUp,options);
  window.addEventListener("pointercancel",stopDrag,options);
  window.addEventListener("click",event => {
    if (performance.now() < suppressClickUntil && event.target instanceof Element && event.target.closest(".vue-flow__pane, .vue-flow__transformationpane")) {
      event.preventDefault(); event.stopImmediatePropagation(); suppressClickUntil = 0;
    }
  },options);
  window.addEventListener("blur",stopDrag,{signal: listeners.signal});
  window.addEventListener("keydown",event => { if(event.key==="Escape" && !targetIds.value.length){event.stopPropagation();emit("close");} },options);
});
onScopeDispose(() => { disposed = true; listeners.abort(); flow.vueFlowRef.value?.classList.remove("selectFeedbackText"); });
</script>

<style scoped lang="scss">
.feedbackHint {
  position: absolute; bottom: 70px; left: 50%; transform: translateX(-50%); z-index: 6; pointer-events: auto;
  display: flex; align-items: center; flex-wrap: wrap; justify-content: center; gap: 6px; padding: 6px 9px; width: max-content; max-width: calc(100% - 28px);
  color: var(--el-text-color-primary); background: var(--el-bg-color-overlay); border: 1px solid var(--el-border-color); border-radius: 9px;
  small { color: var(--el-text-color-secondary); }
}
.feedbackBox { position: fixed; pointer-events: none; z-index: 2500; border: 1px solid var(--el-color-primary); background: color-mix(in srgb, var(--el-color-primary) 14%, transparent); }
:global(.selectFeedbackText .vue-flow__node), :global(.selectFeedbackText .vue-flow__node *) { user-select: text; cursor: text; }
.feedbackForm {
  display: grid; gap: 12px;
  .feedbackTargets { display: flex; flex-wrap: wrap; gap: 4px; max-height: 90px; overflow: auto; }
  .feedbackTargets span { background: var(--el-fill-color-light); border-radius: 4px; padding: 3px 6px; }
  label { display: grid; gap: 6px; }
  textarea { resize: vertical; width: 100%; box-sizing: border-box; padding: 8px; color: inherit; background: var(--el-fill-color-blank); border: 1px solid var(--el-border-color); border-radius: 6px; font: inherit; }
  .feedbackSource { height: min(180px, 30dvh); }
  blockquote { margin: 0; padding: 6px 10px; border-left: 2px solid var(--el-color-primary); max-height: 96px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
  [role=alert] { color: var(--el-color-danger); }
}
</style>
