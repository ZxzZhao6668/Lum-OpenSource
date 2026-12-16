<template>
  <nodeSkeleton
    v-bind="nodeProps"
    v-model:bottomVisible="node.selected"
    :topVisible="node.selected"
    topWidth="max-content"
    :downloadUrl="downloadUrl"
    :downloadName="`${nodeProps.label || '文本'}.md`"
    :bottomWidth="660"
    @fullscreen="fullscreen = true; editing = true">
    <div class="textContent" :class="{ empty: !outputs.text.value.trim(), resized }">
      <el-alert v-if="documentState.error" :title="documentState.error" type="error" :closable="false" showIcon>
        <el-button text size="small" :disabled="generating || textReloading" @click="editing = true">查看并复制当前正文</el-button>
        <el-button text size="small" :disabled="generating" :loading="textReloading" @click="reloadText">重新读取磁盘</el-button>
      </el-alert>
      <div v-if="outputs.text.value.trim() && previewReady" class="textPreview nopan nowheel" aria-label="文本内容">
        <markdownPreview :modelValue="outputs.text.value" :files="textReady ? textFiles : undefined" :path="textPath" :active="previewReady" />
      </div>
      <el-button v-if="draft || history.length || generating" text size="small" class="nodrag nopan" @click.stop="openCompare">{{ generating ? '查看生成中草稿' : draft ? draft.partial ? '查看中断草稿' : '查看 AI 草稿' : '版本对比' }}</el-button>
      <el-button class="editButton nodrag nopan" :icon="IconEdit" :disabled="generating || !textReady" text @dblclick.stop @click.stop="editing = true">编辑</el-button>
    </div>
    <template #bottom>
      <el-card class="promptCard" shadow="never" :bodyStyle="{ padding: '14px 16px 12px' }">
        <div class="promptHeader" v-if="refList.length">
          <referenceItem
            v-model="refList"
            @preview="setReferencePreview"
            @remove="removeReference" />
        </div>
        <promptInput v-model="promptModel" v-model:text="prompt" :references="referenceMentions" />
        <label class="defaultModelFollow"><input type="checkbox" :checked="data.followDefaultModel !== false" :disabled="generating" @change="data.followDefaultModel = ($event.target as HTMLInputElement).checked" />使用默认语言模型</label>
        <div class="draftBar">
          <label v-if="outputs.text.value.trim()"><input v-model="data.includeOriginal" type="checkbox" :disabled="generating" />附上正文改写</label>
          <el-button v-if="outputs.text.value || history.length || draft || generating" text size="small" :disabled="!textReady" @click="openCompare">草稿与版本 {{ history.length }}</el-button>
          <span v-if="generating">草稿 {{ draft?.text.length || 0 }} 字</span>
        </div>
        <div class="promptFooter">
          <el-select :modelValue="selectedModel ? model : ''" class="modelSelect" filterable :loading="modelsLoading" :disabled="generating" placeholder="选择模型" aria-label="生成模型" noDataText="请先在设置中添加模型" placement="top-start" @update:modelValue="data.followDefaultModel = false; model = $event" @visible-change="visible => visible && loadModels()">
            <template v-if="!selectedModel" #prefix><icon-sparkles :size="17" /></template>
            <template #label="{ label }"><modelLabel :label="label" :providerId="selectedModel?.providerId" :modelId="selectedModel?.modelId" /></template>
            <el-option-group v-for="provider in modelGroups" :key="provider.id" :label="provider.label">
              <el-option v-for="item in provider.models" :key="item.modelId" :label="item.label" :value="JSON.stringify([item.providerId, item.modelId])">
                <modelLabel :label="item.label" :providerId="item.providerId" :modelId="item.modelId" />
              </el-option>
            </el-option-group>
          </el-select>
          <codexThinking v-model="data.thinkingLevel" :model="selectedModel" :disabled="generating" />
          <div class="promptActions">
            <el-button v-if="generating" size="small" @click="controller?.abort()">停止并保留</el-button>
            <el-button v-else class="sendButton" :icon="IconArrowUp" :loading="generating" :disabled="!prompt.trim() || !selectedModel || generating || !textReady" title="生成" aria-label="生成" @click="generateText" />
          </div>
        </div>
      </el-card>
    </template>
  </nodeSkeleton>
  <el-dialog v-model="comparing" title="草稿与版本对比" width="min(1080px, 96vw)" appendToBody alignCenter>
    <div class="draftBar">
      <el-select v-model="selectedVersion" style="max-width:330px" aria-label="对照版本" :disabled="savingVersion || generating">
        <el-option v-if="draft || generating" value="draft" :label="generating ? '生成中' : draft?.partial ? 'AI 草稿 · 未完成' : 'AI 草稿'" />
        <el-option v-for="item in history" :key="item.url" :value="item.url" :label="item.label + ' · ' + new Date(item.date).toLocaleString()" />
      </el-select>
      <el-button :disabled="savingVersion || generating || !outputs.text.value" @click="checkpoint">保存当前版本</el-button>
      <span v-if="selectedVersion === 'draft' && draft?.partial">仅保留已收到的片段</span>
      <el-button v-if="unsavedDraft" text type="warning" :loading="savingVersion" @click="retryDraft">草稿未保存 · 重试</el-button>
      <el-button v-if="unsavedDraft" text :disabled="savingVersion" @click="discardDraft">放弃未保存片段</el-button>
    </div>
    <div class="versions">
      <label>当前正文 · {{ outputs.text.value.length }} 字<textarea readonly :value="outputs.text.value" /></label>
      <label>{{ selectedVersion === 'draft' ? 'AI 草稿' : '历史版本' }} · {{ comparison.length }} 字<textarea readonly :value="comparison" /></label>
    </div>
    <template #footer>
      <el-button @click="comparing=false">关闭</el-button>
      <el-button v-if="generating" @click="controller?.abort()">停止并保留</el-button>
      <el-button v-else type="primary" :disabled="savingVersion || !comparison || comparison === outputs.text.value || !textReady" @click="adopt">{{ selectedVersion === 'draft' ? '采用草稿' : '恢复此版本' }}</el-button>
    </template>
  </el-dialog>
  <el-dialog v-model="editing" title="编辑文本" width="min(860px, calc(100vw - 32px))" :fullscreen="fullscreen" alignCenter appendToBody @closed="fullscreen = false">
    <div class="textEditor" :class="{ fullscreen }">
      <markdownEditor v-model="outputs.text.value" :files="textReady ? textFiles : undefined" :path="textPath" :active="editing" :disabled="generating || textReloading" :readonly="!!documentState.error" ariaLabel="编辑文本内容" />
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { useDefaultModel } from "@lum/node-shared/useDefaultModel";
import { computed, inject, onMounted, onScopeDispose, ref, watch } from "vue";
import { ElAlert, ElButton, ElCard, ElSelect, ElDialog, ElOption, ElOptionGroup, ElMessage, ElMessageBox } from "element-plus";
import { IconEdit, IconFileText, IconSparkles, IconArrowUp } from "@tabler/icons-vue";
import { nodeSkeleton, nodeTools, useNode, z, type NodeAiModel, type NodeHandle } from "@lum/nodes-scaffold/runtime";
import { defaultTextModel, groupNodeModels } from "@lum/node-shared/groupNodeModels";
import { codexThinkingLevel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import modelLabel from "@lum/node-shared/modelLabel";
import { useNodeReferences } from "@lum/node-shared/useNodeReferences";
import markdownEditor from "./markdownEditor.vue";
import markdownPreview from "./markdownPreview.vue";
import referenceItem from "@lum/node-shared/referenceItem";
import promptInput from "@lum/node-shared/promptInput";
import { useNodeDocumentState, type NodeDocumentContext } from "@lum/nodes-scaffold/nodeDocument";

type PromptModel = NonNullable<InstanceType<typeof promptInput>["$props"]["modelValue"]>;

defineOptions({
  inheritAttrs: false,
  icon: IconFileText,
  handles: [
    { id: "in", type: "target", dataType: ["VIDEO", "IMAGE", "STRING", "FILE"], label: "视频、图片、文本、文件输入" },
    { id: "text", type: "source", dataType: "STRING", label: "文本输出" },
  ] satisfies NodeHandle[],
});
const { node, nodeProps, outputs, ai, files, nodeEvent, previewReady } = useNode({
  label: "文本",
  outputs: { text: { dataType: "STRING", value: "" } },
});
const { refList, referenceMentions, setReferencePreview, removeReference } = useNodeReferences();
const editing = ref(false);
const fullscreen = ref(false);
const downloadUrl = ref("");
const documentContext = inject<NodeDocumentContext | undefined>("nodeDocument", undefined);
const resized = computed(() => !documentContext?.targets.has(node.id) && typeof node.style === "object" && !!node.style.height);
watch([() => outputs.value.text.value, () => node.selected || !!documentContext?.targets.has(node.id)], ([text, visible], _previous, onCleanup) => {
  downloadUrl.value = "";
  if (!visible || !text.trim()) return;
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  downloadUrl.value = url;
  onCleanup(() => URL.revokeObjectURL(url));
}, { immediate: true });
const data = computed(() => node.data as typeof node.data & { prompt?: string; promptModel?: PromptModel; model?: string; followDefaultModel?: boolean; thinkingLevel?: string; textPath?: string; textSnapshot?: string; includeOriginal?: boolean; textDraft?: Revision; revisions?: Revision[]; writingSource?: { key?: string; sourceKey?: string; content?: string } });
const prompt = computed({ get: () => data.value.prompt ?? "", set: (value: string) => { data.value.prompt = value; } });
const model = computed({ get: () => data.value.model ?? "", set: (value: string) => { data.value.model = value; } });
const models = ref<NodeAiModel[]>([]);
const modelsLoading = ref(false);
const generating = ref(false);
useDefaultModel(data, models, generating);
const selectedModel = computed(() => models.value.find(item => JSON.stringify([item.providerId, item.modelId]) === model.value));
const modelGroups = computed(() => groupNodeModels(models.value));
const textReady = ref(false);
type Revision = { url:string; label:string; partial:boolean; date:number };
type Draft = { text:string; partial:boolean };
const history = computed(() => data.value.revisions ?? []);
const draft = ref<Draft>();
const unsavedDraft = ref(false);
const selectedVersion = ref("draft");
const comparing = ref(false), savingVersion = ref(false);
const previous = ref("");
const comparison = computed(() => selectedVersion.value === "draft" ? draft.value?.text ?? "" : previous.value);
let controller: AbortController | undefined;
let draftSaving: Promise<void> | undefined;
let disposed = false;
onScopeDispose(() => { disposed=true; controller?.abort(); });
async function revisionText(item:Revision) {
  if (!/^assets\/[^/\\:]+\/text[\da-f-]{36}\.md$/.test(item.url) || !item.url.startsWith("assets/"+node.id+"/")) throw Error("版本路径无效");
  return (await textFiles.readTextSnapshot(item.url)).text;
}
watch(selectedVersion, async (key,_,cleanup) => {
  let active = true;
  cleanup(() => { active = false; });
  previous.value = "";
  const item = history.value.find(item=>item.url === key);
  if (!item) return;
  try {
    const text = await revisionText(item);
    if (active) previous.value = text;
  } catch { if (active) ElMessage.warning("版本文件无法读取，请检查工作区"); }
});
function openCompare() {
  selectedVersion.value = draft.value || generating.value ? "draft" : history.value[0]?.url ?? "";
  comparing.value = true;
}
async function snapshot(text:string,label:string,partial=false) {
  const url = "assets/"+node.id+"/text"+crypto.randomUUID()+".md";
  await textFiles.write(url,text,true);
  return { url, label, partial, date:Date.now() };
}
function keep(item:Revision) {
  data.value.revisions = [item,...history.value.filter(old=>old.url!==item.url)].slice(0,8);
}
async function saveDraft(item: Draft) {
  const saved = await snapshot(item.text, item.partial ? "中断草稿" : "AI 草稿", item.partial);
  if (data.value.textDraft) keep(data.value.textDraft);
  data.value.textDraft = saved;
  unsavedDraft.value = false;
}
async function discardDraft() {
  if (!unsavedDraft.value || savingVersion.value || generating.value) return;
  if (!await ElMessageBox.confirm("确定已复制需要的片段并放弃这次未保存的草稿？", "放弃未保存片段").then(() => true, () => false)) return;
  if (!unsavedDraft.value || savingVersion.value || generating.value) return;
  unsavedDraft.value = false;
  draft.value = undefined;
  comparing.value = false;
  const item = data.value.textDraft;
  if (item) {
    savingVersion.value = true;
    try { draft.value = { text: await revisionText(item), partial: item.partial }; }
    catch { ElMessage.warning("旧草稿无法读取，正文已保留"); }
    finally { savingVersion.value = false; }
  }
}
async function retryDraft() {
  if (!draft.value || savingVersion.value || generating.value || !textReady.value) return;
  savingVersion.value = true;
  try {
    draftSaving = saveDraft(draft.value);
    await draftSaving;
    ElMessage.success("已保存草稿");
  } catch { ElMessage.error("保存失败，请先复制草稿再关闭"); }
  finally { savingVersion.value = false; draftSaving = undefined; }
}
async function checkpoint() {
  if (savingVersion.value || !textReady.value || generating.value) return;
  savingVersion.value=true;
  try {
    const item=await snapshot(outputs.value.text.value,"手动保存");
    keep(item);
    selectedVersion.value=item.url;
    ElMessage.success("已保存当前版本");
  } catch { ElMessage.error("无法保存版本，请检查工作区"); }
  finally { savingVersion.value=false; }
}
async function adopt() {
  const text = comparison.value, before = outputs.value.text.value, source=selectedVersion.value;
  if (!text || savingVersion.value || !textReady.value || generating.value) return;
  savingVersion.value=true;
  try {
    if (before && !await ElMessageBox.confirm("确认后将替换正文，并保留替换前的版本。", "更新文本").then(()=>true,()=>false)) return;
    if (before) keep(await snapshot(before,"替换前"));
    if (disposed || outputs.value.text.value !== before || !textReady.value || comparison.value !== text || generating.value) throw Error("正文或草稿已变化，请重新核对");
    outputs.value.text.value=text;
    await textSaving;
    if (source === "draft") {
      if (unsavedDraft.value && data.value.textDraft) keep(data.value.textDraft);
      delete data.value.textDraft;
      draft.value = undefined;
      unsavedDraft.value = false;
    }
    comparing.value=false;
  } catch (error) { ElMessage.error(error instanceof Error ? error.message : "更新正文失败"); }
  finally { savingVersion.value=false; }
}
const textReloading = ref(false);
const textPath = `assets/${node.id}/content.md`;
let textFiles: ReturnType<typeof files.getWorkspaceFiles>;
let textLoading: Promise<void> | undefined;
let textSaving = Promise.resolve();
let textSnapshot: Awaited<ReturnType<typeof textFiles.readTextSnapshot>> | undefined;
let textRevision = 0;
let initialLockConflict = false;
const documentState = useNodeDocumentState();
function guardDraft(reason?: string) {
  if (reason !== "reload" && reason !== "leave") return;
  const message = generating.value ? "文本正在生成，请完成或停止后再离开项目或刷新节点"
    : savingVersion.value ? "文本版本正在保存，请稍后再试"
    : unsavedDraft.value ? "AI 草稿尚未保存，请在「草稿与版本」中重试或采用草稿" : "";
  if (message) throw Object.assign(new Error(message), { name: "WorkspaceTaskRunning" });
}
watch(() => generating.value || savingVersion.value || unsavedDraft.value, (pending, _, cleanup) => {
  if (!pending) return;
  const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
  window.addEventListener("beforeunload", warn);
  cleanup(() => window.removeEventListener("beforeunload", warn));
});
function saveText(value: string) {
  const revision = ++textRevision;
  documentState.dirty = true;
  textSaving = textSaving.catch(() => {}).then(async () => {
    if (!textSnapshot) throw new Error("文本尚未加载，无法保存");
    textSnapshot.revision = await textFiles.writeTextSnapshot(textPath, value, textSnapshot);
    textSnapshot.text = value;
    if (revision === textRevision && outputs.value.text.value === value) {
      documentState.dirty = false;
      documentState.error = "";
    }
  }).catch(error => {
    documentState.error = (error as { response?: { data?: { message?: string } } })?.response?.data?.message
      || (error instanceof Error ? error.message : "文本保存失败");
    throw error;
  });
  return textSaving;
}
nodeEvent.on("save", async (reason) => {
  await textLoading;
  if (!textReady.value && initialLockConflict && !data.value.textPath && data.value.textSnapshot !== undefined && !textReloading.value) {
    textLoading = loadText();
    await textLoading;
  }
  if (!textReady.value) throw new Error(documentState.error || "文本尚未加载，无法保存");
  guardDraft(reason);
  await draftSaving;
  let pending: Promise<void>;
  do {
    pending = textSaving;
    try { await pending; }
    catch { await saveText(outputs.value.text.value); }
  } while (pending !== textSaving);
  guardDraft(reason);
});
onMounted(() => { textLoading = loadText(); });
async function loadText(fromDisk = false) {
  initialLockConflict = false;
  textReloading.value = true;
  textReady.value = false;
  try {
    if (!node.id || /[\\/]/.test(node.id) || node.id === "." || node.id === "..") throw new Error("节点 ID 不能作为文件夹名称");
    if (data.value.textPath !== undefined && data.value.textPath !== textPath) throw new Error("文本文件路径无效");
    textFiles = files.getWorkspaceFiles();
    const source = data.value.writingSource;
    let value = data.value.textSnapshot ?? outputs.value.text.value;
    if (typeof value !== "string") throw new Error("文本内容无效");
    textSnapshot = undefined;
    if (data.value.textPath || fromDisk) {
      textSnapshot = await textFiles.readTextSnapshot(textPath);
      value = fromDisk ? textSnapshot.text : data.value.textSnapshot ?? textSnapshot.text;
    } else if (source?.sourceKey?.startsWith("clip:manuscript:") && source.key === source.sourceKey + ":text"
      && typeof source.content === "string" && typeof data.value.textSnapshot === "string") {
      // The old importer could save the file but leave the inline draft pending.
      // Reconcile each side against the last import, keeping independent edits.
      const baseline = source.content.replace(/^\uFEFF/, "");
      const inline = value.replace(/^\uFEFF/, "");
      const output = outputs.value.text.value.replace(/^\uFEFF/, "");
      try {
        textSnapshot = await textFiles.readTextSnapshot(textPath);
      } catch (error) {
        if ((error as { response?: { data?: { data?: { code?: string } } } }).response?.data?.data?.code !== "ENOENT") throw error;
      }
      if (output && output !== baseline && output !== inline) {
        if (inline !== baseline) throw new Error("画布快照与节点正文均已修改，请先保留修改再重新读取");
        value = output;
      }
      if (textSnapshot) {
        const draft = value.replace(/^\uFEFF/, "");
        if (draft === baseline || draft === textSnapshot.text) value = textSnapshot.text;
        else if (textSnapshot.text === baseline) value = draft;
        else {
          outputs.value.text.value = draft;
          throw new Error("文本文件和画布正文均已修改，请先复制当前正文再重新读取磁盘");
        }
      }
    }
    if (!textSnapshot) {
      for (const directory of ["assets", `assets/${node.id}`]) {
        await textFiles.mkdir(directory).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
          if (error.response?.data?.data?.code !== "EEXIST") throw error;
        });
      }
      await textFiles.write(textPath, value, true).catch((error: { response?: { data?: { data?: { code?: string } } } }) => {
        if (error.response?.data?.data?.code !== "EEXIST") throw error;
      });
      textSnapshot = await textFiles.readTextSnapshot(textPath);
      // The snapshot decoder represents a UTF-8 signature in the encoding field.
      if (textSnapshot.encoding === "utf-8-bom" && value.startsWith("\uFEFF")) value = value.slice(1);
      if (textSnapshot.text !== value) throw new Error("文本文件已被其他编辑器修改，请重新加载节点");
    } else if (textSnapshot.text !== value) {
      textSnapshot.revision = await textFiles.writeTextSnapshot(textPath, value, textSnapshot);
      textSnapshot.text = value;
    }
    outputs.value.text.value = value;
    data.value.textPath = textPath;
    delete data.value.textSnapshot;
    // ACT: 成功落盘后才排除内联正文；迁移失败时画布仍保留原内容。
    if (!Object.hasOwn(outputs.value, "toJSON")) Object.defineProperty(outputs.value, "toJSON", { value: () => ({}) });
    textSaving = Promise.resolve();
    if (data.value.textDraft && !draft.value) {
      try { draft.value = { text: await revisionText(data.value.textDraft), partial:data.value.textDraft.partial }; }
      catch { ElMessage.warning("原稿已保留，AI 草稿文件无法读取"); }
    }
    textReady.value = true;
    documentState.dirty = false;
    documentState.error = "";
  } catch (error) {
    const response = (error as { response?: { data?: { message?: string; data?: {code?: string} } } })?.response?.data;
    initialLockConflict = response?.data?.code === 'EBUSY';
    documentState.error = response?.message || (error instanceof Error ? error.message : "文本加载失败");
    ElMessage.error(documentState.error);
  } finally { textReloading.value = false; }
}

async function reloadText() {
  if (generating.value || textReloading.value) return;
  const confirmed = await ElMessageBox.confirm("重新读取将用磁盘内容替换当前正文。未保存的修改会被放弃，请先复制需要保留的内容。", "重新读取文本", {
    confirmButtonText: "重新读取", cancelButtonText: "取消", type: "warning", closeOnClickModal: false,
  }).then(() => true, () => false);
  if (!confirmed || generating.value || textReloading.value) return;
  const fromDisk = textReady.value || !!textSnapshot || !!data.value.textPath;
  textReloading.value = true;
  textReady.value = false;
  await textSaving.catch(() => {});
  textLoading = loadText(fromDisk);
  await textLoading;
}

watch(() => outputs.value.text.value, async (value) => {
  if (!textReady.value) return;
  documentState.dirty = true;
  try { await saveText(value); }
  catch (error) { ElMessage.error(error instanceof Error ? error.message : "文本保存失败"); }
}, { flush: "sync" });
nodeEvent.on("copy", () => {
  if (!textReady.value) throw new Error("文本尚未加载");
  return { textPath: undefined, textSnapshot: outputs.value.text.value, textDraft:undefined, revisions:undefined };
});

onMounted(()=>{void loadModels();window.addEventListener("lum:provider-config-changed",loadModels);});
onScopeDispose(()=>window.removeEventListener("lum:provider-config-changed",loadModels));

async function loadModels() {
  if (modelsLoading.value) return;
  modelsLoading.value = true;
  try {
    models.value = await ai.getModels();
    if (!model.value) {
      const first = defaultTextModel(modelGroups.value.flatMap(group => group.models));
      model.value = first ? JSON.stringify([first.providerId, first.modelId]) : "";
    }
  } catch (error) {
    if (error instanceof Error && error.name !== "AbortError") ElMessage.error(error.message);
  } finally {
    modelsLoading.value = false;
  }
}

async function generateText() {
  const choice = selectedModel.value;
  if (!textReady.value || generating.value || savingVersion.value || !choice || !prompt.value.trim()) return;
  const before=outputs.value.text.value;
  if (unsavedDraft.value) { openCompare(); ElMessage.warning("请先保存或采用上次的草稿"); return; }
  const oldDraft=draft.value;
  generating.value = true;
  controller=new AbortController();
  let text = "";
  let complete=false;
  try {
    if (refList.value.some(item => item.value === undefined)) throw new Error("引用节点暂无内容，请先补充引用内容");
    const references = refList.value
      .filter(item => item.value !== undefined && (item.dataType === "STRING" || item.dataType === "IMAGE" || item.dataType === "VIDEO" || item.dataType === "FILE"))
      .map(item => item.dataType === "STRING" ? { dataType: item.dataType, value: item.value } : { dataType: item.dataType, value: { ...item.value } });
    if (before && data.value.includeOriginal) references.push({dataType:"STRING",value:"需要改写的原文\n"+before});
    const input = { providerId: choice.providerId, modelId: choice.modelId, prompt: prompt.value.trim(), references,
      thinkingLevel: codexThinkingLevel(choice, data.value.thinkingLevel) };
    const directory = references.some(item => item.dataType !== "STRING") ? (await textFiles.list()).directory : undefined;
    controller.signal.throwIfAborted();
    draft.value={text:"",partial:true};
    selectedVersion.value="draft";
    const result = await ai.generate({
      ...input, requireComplete:true, signal:controller.signal,
      directory,
      onEvent(event) {
        if (event.type === "text") draft.value!.text = text += event.delta;
      },
    });
    controller.signal.throwIfAborted();
    if (!result.text.trim()) throw Error("模型未返回正文");
    text=result.text;
    complete=true;
  } catch (error) {
    if (error instanceof Error && error.name !== "AbortError") ElMessage.error(error.message);
  } finally {
    try {
      if (!text.trim()) draft.value=oldDraft;
      else {
        draft.value={text,partial:!complete};
        if (disposed) return;
        draftSaving = saveDraft(draft.value);
        await draftSaving;
        if (!disposed) openCompare();
      }
    } catch {
      unsavedDraft.value = true;
      if (!disposed) { openCompare(); ElMessage.error("草稿未能保存，请重试或复制内容"); }
    } finally { generating.value=false; draftSaving=undefined; }

  }
}
const promptModel = computed({ get: () => data.value.promptModel ?? [], set: (value: PromptModel) => { data.value.promptModel = value; } });

nodeTools.register({
  name: "setText",
  description: "修改此节点的文本输出",
  parameters: z.strictObject({ text: z.string(), expectedText: z.string().optional() }),
  async execute({ text, expectedText }) {
    if (!textReady.value) throw new Error("文本尚未加载");
    if (generating.value) throw new Error("文本生成中，请稍后修改");
    if (expectedText !== undefined && expectedText !== outputs.value.text.value) throw new Error("正文已变化，请重新预览修改");
    if (outputs.value.text.value === text) await saveText(text);
    else { outputs.value.text.value = text; await textSaving; }
    return { text };
  },
});
</script>

<style lang="scss" scoped>
.draftBar { display:flex; align-items:center; gap:12px; flex-wrap:wrap; margin:6px 0; font-size:12px; color:var(--el-text-color-secondary); }
.versions { display:grid; gap:12px; grid-template-columns:1fr 1fr; margin-top:14px;
  textarea { display:block; box-sizing:border-box; margin-top:8px; width:100%; height:52vh; background:var(--el-fill-color-light); color:inherit; font:inherit; line-height:1.7; border:1px solid var(--el-border-color); padding:12px; border-radius:6px; resize:none; }
}
.textEditor {
  height: min(560px, calc(100dvh - 144px));
  min-height: 0;

  &.fullscreen {
    height: calc(100dvh - 112px);
  }
}

.textContent {
  min-height: 110px;

  &.resized {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;

    .textPreview {
      flex: 1;
      min-height: 0;
      max-height: none;
    }

    .editButton { flex-shrink: 0; }
  }

  &.empty {
    display: flex;
    align-items: center;
    justify-content: center;

    .editButton {
      margin: 0;
    }
  }

  .textPreview {
    min-height: 110px;
    max-height: 240px;
    overflow: auto;
    overflow-wrap: anywhere;
    user-select: none;
  }

  .editButton {
    display: flex;
    margin-left: auto;
  }
}

.promptCard {
  .promptHeader {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .promptFooter {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;

    .modelSelect {
      width: 190px;
      min-width: 0;

      &:deep(.el-select__wrapper) {
        gap: 6px;
        padding: 0;
        box-shadow: none;
        background: transparent;
      }
    }

    .promptActions {
      display: flex;
      align-items: center;
      gap: 12px;

      .toolButton {
        width: 28px;
        height: 28px;
        padding: 0;
      }

      .generationCount {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: var(--el-text-color-secondary);
        font-size: 12px;
      }

      .sendButton {
        width: 32px;
        height: 32px;
        margin: 0;
        padding: 0;
        --el-button-bg-color: var(--el-text-color-primary);
        --el-button-border-color: transparent;
        --el-button-text-color: var(--el-bg-color);
        --el-button-hover-bg-color: var(--el-text-color-regular);
        --el-button-hover-border-color: transparent;
        --el-button-hover-text-color: var(--el-bg-color);
      }
    }
  }
}
</style>
