<template>
  <el-dialog v-model="open" title="导入剧本或脚本" width="min(760px, 94vw)" appendToBody>
    <div class="scriptImport">
      <div class="sourceTabs" role="group" aria-label="剧本来源">
        <button type="button" :aria-pressed="source === 'paste'" @click="switchSource('paste')">粘贴剧本</button>
        <button type="button" :aria-pressed="source === 'canvas'" @click="switchSource('canvas')">工作区节点</button>
      </div>
      <template v-if="source === 'canvas'">
        <label>来源节点<select :value="selectedKey" @change="selectNode(($event.target as HTMLSelectElement).value)">
          <option value="">{{ listing ? "正在读取画布…" : nodes.length ? "选择来源节点" : "没有可导入的工作区节点" }}</option>
          <option v-for="item in nodes" :value="nodeKey(item)" :key="nodeKey(item)">{{ importNodeLabels.get(item.nodeType ?? "") }}{{ item.label }} · {{ item.canvasPath }}</option>
        </select></label>
        <label v-if="sections.length">导入内容<select v-model="sectionIndex" @change="selectSection">
          <option v-for="(section,index) in sections" :value="index" :key="index">{{ section.title }}</option>
        </select></label>
      </template>
      <label v-if="source === 'paste' || sections.length">剧本正文<textarea v-model="body" rows="7" aria-label="剧本正文" @input="draft = undefined" /></label>
      <div v-if="body.trim()" class="commands">
        <button type="button" :disabled="busy" @click="oneShot">作为一个镜头</button>
        <select v-model="modelId" aria-label="拆镜文本模型" :disabled="busy">
          <option v-if="!modelId" value="">{{ models.length ? "请选择文本模型" : "请先配置文本模型" }}</option>
          <option v-for="item in models" :key="keyForModel(item)" :value="keyForModel(item)">{{ item.providerLabel }} · {{ item.label }}</option>
        </select>
        <codexThinking v-model="thinkingLevel" :model="selectedModel" :disabled="busy" />
        <button type="button" :disabled="busy || !modelId" @click="split">AI 分场拆镜</button>
      </div>
      <p v-if="modelError && body.trim()" role="status">暂时无法读取拆镜文本模型：{{ modelError }}</p>
      <p v-if="busy" role="status">正在读取或解析剧本…</p>
      <p v-if="error || comparison?.error" role="alert">{{ error || comparison?.error }}</p>
      <div v-if="draft && !comparison?.error" class="preview">
        <h3>导入预览</h3>
        <p v-if="preview" class="assetSummary">{{ project.title }} / {{ episode.name }} · 新增 {{ preview.added }} 镜 · 更新 {{ preview.updated }} 镜</p>
        <fieldset v-if="preview?.conflicts.length" class="conflicts">
          <legend>两边都改过的内容</legend>
          <p>默认保留故事板版本。勾选要采用的脚本修改。</p>
          <div v-for="item in preview.conflicts" :key="item.key" class="conflictRow">
            <label><input v-model="useScript" type="checkbox" :value="item.key" :disabled="item.locked" />{{ item.label }}</label>
            <small v-if="item.locked">此时段已有画面或任务，保留故事板的时间安排。</small>
            <details><summary>对照修改</summary><p>故事板 · {{ item.local || '（空）' }}</p><p>脚本 · {{ item.source || '（空）' }}</p></details>
          </div>
        </fieldset>
        <p v-if="draft.script" class="assetSummary">资产中心 {{ draft.script.assetCount }} 项 · {{ draft.script.addedAssets }} 项新增 · {{ draft.script.imageAssets }} 项可引用图片</p>
        <p v-if="draft.shortDramaTitle" class="assetSummary">短剧拆解 · {{ draft.shortDramaTitle }}</p>
        <details v-for="scene in draft.scenes" :key="scene.id" open>
          <summary>{{ scene.name }} · {{ scene.shots.length }} 镜</summary>
          <article v-for="shot in scene.shots" :key="shot.id">
            <strong>{{ shot.name }} · {{ shot.duration }} 秒<span v-if="draft.script"> · {{ shot.segments.length }} 格</span></strong>
            <details v-if="draft.script && shot.segments.length">
              <summary>镜内时段与资产</summary>
              <p v-if="shot.scriptAssets?.length">出场资产 · {{ shot.scriptAssets.join('、') }}</p>
              <p v-if="shot.directedAsset">已关联原图调度，按分镜时间读取人物站位和动作。</p>
              <details v-for="frame in shot.segments" :key="frame.id">
                <summary>{{ frame.from }}–{{ frame.to }} 秒</summary>
                <p>{{ [frame.scene, frame.shotSize, frame.camera, frame.dialogue, frame.note].filter(Boolean).join('\n') }}</p>
              </details>
            </details>
            <details v-if="shot.imagePrompt !== undefined">
              <summary>分镜图片提示词</summary><p>{{ shot.imagePrompt }}</p>
            </details>
            <details v-if="draft.script">
              <summary>视频运动提示词</summary><p>{{ shot.prompt }}</p>
            </details>
            <p v-else>{{ shot.prompt }}</p>
            <template v-if="draft.shortDramaTitle">
              <p>{{ shot.segments[0]?.note }}</p>
              <p v-if="shot.segments[0]?.dialogue">{{ shot.segments[0].dialogue }}</p>
            </template>
          </article>
        </details>
      </div>
    </div>
    <template #footer>
      <el-button @click="open = false">取消</el-button>
      <el-button type="primary" :disabled="!draft || busy || !!comparison?.error" @click="apply">{{ draft?.script ? '应用到当前集' : '添加到当前集' }}</el-button>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from "vue";
import { ElButton, ElDialog } from "element-plus";
import axios from "axios";
import { useNodeAi, type NodeAiModel } from "@lum/nodes-scaffold/nodeAi";
import { defaultTextModel } from "@lum/node-shared/groupNodeModels";
import { codexThinkingLevel } from "@lum/node-shared/useTextModel";
import codexThinking from "@lum/node-shared/codexThinking";
import { normalizeScriptDocument, composeScriptMarkdown } from "@lum/node-shared/scriptDocument";
import type { DocumentNode, DocumentNodeOptions } from "../canvas/canvasFiles";
import useWorkspaceFiles from "@/lib/workspaceFiles";
import { createBoardShot, type BoardAsset, type BoardEpisode, type BoardProject } from "./boardProject";
import { importShortDramaDocument, importShotDocument, mentionedBoardAssetIds, parseImportedScenes, type BoardImport } from "./boardScriptSources";
import { planScriptUpdate } from "./boardScriptSync";
import { parseBoardReply } from "./boardTimelineModel";

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  directory: string; assets: BoardAsset[]; project: BoardProject; episode: BoardEpisode;
  initialSource?: { canvasPath: string; nodeId: string };
  readNodes: (directory: string, options?: DocumentNodeOptions) => Promise<DocumentNode[]>;
  readNode: (directory: string, canvasPath: string, id: string) => Promise<{label: string; outputs: {id: string;label: string;text: string}[]}>;
  flushNodes: () => Promise<void>;
}>();
const emit = defineEmits<{ apply: [draft: BoardImport, update?: ReturnType<typeof planScriptUpdate>] }>();
const ai = useNodeAi("导入脚本");
const models = shallowRef<NodeAiModel[]>([]), modelId = ref(""), modelError = ref("");
const keyForModel = (model: NodeAiModel) => JSON.stringify([model.providerId, model.modelId]);
const selectedModel = computed(() => models.value.find(item => keyForModel(item) === modelId.value));
const thinkingLevel = ref<string>();
const source = ref<"paste" | "canvas">("paste"), selectedKey = ref(""), nodes = shallowRef<DocumentNode[]>([]);
const body = ref(""), sections = shallowRef<{title: string; text: string}[]>([]), sectionIndex = ref(0);
const draft = shallowRef<BoardImport>(), error = ref(""), busy = ref(false), listing = ref(false);
const scriptSource = shallowRef<{ node: DocumentNode; path: string; raw: unknown; revision: string }>();
const useScript = ref<string[]>([]);
const comparison = computed(() => {
  if (!draft.value?.script) return;
  try { return { update: planScriptUpdate(props.episode, draft.value.scenes, new Set(useScript.value), props.project.assetCatalog) }; }
  catch (cause) { return { error: describe(cause) }; }
});
const preview = computed(() => comparison.value?.update);
const importNodeLabels = new Map([
  ["remote-scriptNode", ""], ["remote-shotScriptNode", "脚本节点 · "], ["remote-textNode", ""],
  ["remote-frameAnalysisNode", "短剧拆解 · "],
]);
const nodeKey = (item: DocumentNode) => JSON.stringify([item.canvasPath, item.nodeId]);
const title = computed(() => sections.value[sectionIndex.value]?.title || "导入场景");
let session = 0, listRequest = 0, operation: AbortController | undefined;
const describe = (e: unknown) => e instanceof Error ? e.message : String(e);
function resetContent() {
  operation?.abort(); operation = undefined;
  selectedKey.value = ""; sections.value = []; sectionIndex.value = 0; body.value = ""; draft.value = undefined; scriptSource.value = undefined;
  busy.value = false; error.value = ""; useScript.value = [];
}
function switchSource(next: typeof source.value) {
  if (source.value === next) return;
  resetContent(); source.value = next;
  nodes.value = []; listing.value = false;
  const request = ++listRequest;
  if (next === "canvas") void listNodes(request);
}
async function listNodes(request: number) {
  const epoch = session;
  const isCurrent = () => epoch === session && request === listRequest;
  listing.value = true;
  try {
    const items = await props.readNodes(props.directory);
    if (!isCurrent()) return;
    nodes.value = items.filter(item => importNodeLabels.has(item.nodeType ?? "")
      && (item.nodeType !== "remote-frameAnalysisNode" || item.shortDramaArtifact));
    const initial = props.initialSource;
    if (initial) {
      const node = nodes.value.find(item => item.nodeType === "remote-shotScriptNode" && item.canvasPath === initial.canvasPath && item.nodeId === initial.nodeId);
      if (node) await selectNode(nodeKey(node));
      else error.value = "当前工作区找不到这个脚本节点，请重新选择来源。";
    }
  } catch (e) { if (isCurrent()) error.value = describe(e); }
  finally { if (isCurrent()) listing.value = false; }
}
watch([open, () => props.directory, () => props.project.id, () => props.episode.id], async ([active]) => {
  const epoch = ++session;
  resetContent(); source.value = "paste"; nodes.value = []; listing.value = false; modelError.value = "";
  if (!active) return;
  if (props.initialSource) switchSource("canvas");
  try {
    const items = await ai.getModels();
    if (session !== epoch) return;
    models.value = items;
    const item = selectedModel.value ?? defaultTextModel(items);
    modelId.value = item ? keyForModel(item) : "";
  } catch (e) { if (session === epoch) modelError.value = describe(e); }
}, { immediate: true, flush: "sync" });
onScopeDispose(() => { session++; operation?.abort(); });
function selectSection() {
  operation?.abort(); operation = undefined;
  busy.value = false; body.value = sections.value[sectionIndex.value]?.text ?? ""; draft.value = undefined; error.value = "";
}
async function selectNode(key: string) {
  resetContent(); selectedKey.value = key;
  const node = nodes.value.find(n => nodeKey(n) === key);
  if (!node) return;
  const directory = props.directory, files = useWorkspaceFiles(directory);
  const signal = (operation = new AbortController()).signal;
  busy.value = true;
  try {
    await props.flushNodes(); signal.throwIfAborted();
    if (node.nodeType === "remote-textNode") {
      const result = await props.readNode(directory, node.canvasPath, node.nodeId);
      signal.throwIfAborted();
      sections.value = result.outputs.filter(o => o.text.trim()).map(o => ({ title: result.outputs.length === 1 ? result.label : o.label, text: o.text }));
    } else {
      if (!node.nodeId || /[\\/:\x00-\x1f]/.test(node.nodeId) || node.nodeId === ".." || node.nodeId === ".") throw Error("节点标识无效");
      const root = "assets/" + node.nodeId + "/";
      if (node.nodeType === "remote-frameAnalysisNode") {
        const source = (await props.readNodes(directory, { canvasPath: node.canvasPath, signal }))
          .find(item => item.nodeId === node.nodeId && item.nodeType === node.nodeType)?.shortDramaArtifact;
        signal.throwIfAborted();
        if (!source) throw new Error("当前素材没有已保存的拆解草稿，请在逐帧拉片节点重新保存");
        const snapshot = await files.readTextSnapshot(root + "shortDrama.json", { maxBytes: 8 * 1024 ** 2, signal }).catch(cause => {
          if (axios.isAxiosError(cause) && cause.response?.status === 404) throw new Error("请先在逐帧拉片节点保存短剧拆解草稿");
          throw cause;
        });
        signal.throwIfAborted();
        draft.value = importShortDramaDocument(JSON.parse(snapshot.text), source);
        return;
      }
      if (node.nodeType === "remote-shotScriptNode") {
        const path = root + "shots.json";
        const snapshot = await files.readTextSnapshot(path, { signal });
        signal.throwIfAborted();
        const raw: unknown = JSON.parse(snapshot.text);
        draft.value = importShotDocument(raw, props.project, node.label, node);
        scriptSource.value = { raw, revision: snapshot.revision, node, path };
        return;
      }
      const doc = normalizeScriptDocument(await files.readJson(root + "script.json", signal)); signal.throwIfAborted();
      sections.value = [
        ...doc.episodes.filter(ep => ep.content.trim()).map(ep => ({ title: ep.title, text: ep.content })),
        { title: doc.title + "（全文）", text: composeScriptMarkdown(doc) },
      ];
    }
    if (!sections.value.length) throw Error("所选节点没有可导入的正文");
    body.value = sections.value[0]!.text;
  } catch (e) { if (!signal.aborted) error.value = describe(e); }
  finally { if (!signal.aborted) busy.value = false; }
}
function oneShot() {
  if (!body.value.trim()) return;
  const shot = createBoardShot();
  shot.prompt = body.value.trim();
  shot.refs = mentionedBoardAssetIds(shot.prompt, props.assets);
  draft.value = { scenes: [{ id: crypto.randomUUID(), name: title.value, shots: [shot] }], assets: [] };
  error.value = "";
}
async function split() {
  const model = selectedModel.value;
  if (!model || !body.value.trim() || busy.value) return;
  operation?.abort();
  const controller = operation = new AbortController(), text = body.value;
  error.value = ""; busy.value = true; draft.value = undefined;
  try {
    const result = await ai.generate({ directory: props.directory, providerId: model.providerId, modelId: model.modelId,
      thinkingLevel: codexThinkingLevel(model, thinkingLevel.value),
      prompt: text, signal: controller.signal, requireComplete: true,
      systemPrompt: '将用户提供的剧本按叙事顺序分场拆镜。保留人物、对白、@资产名称与动作连续性，给每镜生成可独立使用的中文视频提示词。不要添加新情节。只返回 JSON，结构为 {"scenes":[{"name":"场景名","shots":[{"name":"镜头名","duration":5,"prompt":"画面、动作、运镜和对白"}]}]}。duration 是大于 0 且不超过 60 的秒数。' });
    controller.signal.throwIfAborted();
    if (body.value !== text) throw Error("正文已修改，请按新正文重新拆镜");
    draft.value = { scenes: parseImportedScenes(parseBoardReply(result.text), props.assets), assets: [] };
  } catch (e) { if (!controller.signal.aborted) error.value = describe(e); }
  finally { if (!controller.signal.aborted) busy.value = false; }
}
async function apply() {
  if (!draft.value || busy.value || comparison.value?.error) return;
  const script = scriptSource.value;
  if (!script) { emit("apply", draft.value); open.value = false; return; }
  const signal = (operation = new AbortController()).signal;
  busy.value = true; error.value = "";
  try {
    await props.flushNodes();
    const latest = await useWorkspaceFiles(props.directory).readTextSnapshot(script.path, { signal });
    signal.throwIfAborted();
    if (latest.revision !== script.revision) {
      const raw: unknown = JSON.parse(latest.text);
      draft.value = importShotDocument(raw, props.project, script.node.label, script.node);
      scriptSource.value = { ...script, revision: latest.revision, raw };
      useScript.value = [];
      error.value = "预览期间脚本已修改。已读取新版，请核对后再应用。";
      return;
    }
    const current = importShotDocument(script.raw, props.project, script.node.label, script.node);
    const update = planScriptUpdate(props.episode, current.scenes, new Set(useScript.value), props.project.assetCatalog);
    emit("apply", current, update);
    open.value = false;
  } catch (cause) { if (!signal.aborted) error.value = describe(cause); }
  finally { if (!signal.aborted) busy.value = false; }
}
</script>

<style scoped lang="scss">
.scriptImport {
  display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; min-width: 0; overflow-wrap: anywhere;
  label { display: grid; grid-template-columns: minmax(0,1fr); gap: 5px; }
  select,textarea { max-width: 100%; box-sizing: border-box; }
  .sourceTabs, .commands { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  button, select, textarea { background: var(--el-bg-color); color: inherit; font: inherit; border-radius: 5px; border: 1px solid var(--el-border-color); padding: 7px 10px; min-width: 0; }
  button { cursor: pointer; }
  button[aria-pressed="true"] { color: var(--el-color-primary); border-color: var(--el-color-primary); }
  textarea { resize: vertical; }
  [role="alert"] { color: var(--el-color-danger); margin: 0; }
  .preview { max-height: 34vh; overflow: auto; h3 { font-size: 14px; margin: 0 0 8px; } }
  .conflicts { margin: 0 0 12px; min-width: 0; border: 1px solid var(--el-border-color); border-radius: 6px; }
  .conflictRow { margin: 8px 0; } .conflictRow p { white-space: pre-wrap; overflow-wrap: anywhere; }
  .conflicts label { display: flex; align-items: baseline; gap: 6px; }
  .assetSummary { margin: 0 0 8px; color: var(--lum-muted); }
  article { padding: 8px 12px; details { margin-top: 5px; } p { white-space: pre-wrap; margin: 4px 0; } }
}
</style>
