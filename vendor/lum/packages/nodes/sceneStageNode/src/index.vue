<template>
  <nodeSkeleton v-bind="nodeProps" class="sceneStage" style="width: 320px">
    <div class="stageCard">
      <div class="overview">
        <stageImage v-if="cover" :image="cover" :alt="stage.name + ' 场景总览'" />
        <div v-else class="empty">
          <icon-camera-pin :size="32" stroke="1.4" aria-hidden="true" />
          <strong>导入或生成鸟瞰图</strong>
          <span>{{ draftText ? '已连接场景文字' : '在总览图上定位摄影机与拍摄区域' }}</span>
        </div>
        <span v-if="cover" class="tag">{{ isSceneImage(stage.overview) ? '鸟瞰总览' : '输入图待采用' }}</span>
        <span v-if="pending" class="tag pending" role="status">待取回 {{ pending }} 张</span>
      </div>
      <div class="toolbar">
        <div class="summary">
          <strong :title="stage.name">{{ stage.name }}</strong>
          <span>{{ stage.mode === 'precise' ? '精细' : '普通' }} · {{ views.length }} 个机位<template v-if="stage.shots.length"> · {{ stage.shots.length }} 镜</template></span>
        </div>
        <button type="button" class="openStage nodrag nopan" @pointerdown.stop @mousedown.stop @keydown.stop @dblclick.stop @click.stop="openEditor">
          打开片场<icon-chevron-right :size="14" aria-hidden="true" />
        </button>
      </div>
      <div v-if="views.length" class="views nodrag nopan nowheel" aria-label="选择机位图输出" @pointerdown.stop @mousedown.stop @keydown.stop @dblclick.stop @wheel.stop>
        <button v-for="view in views" :key="view.id" type="button" :aria-pressed="selected === view" :disabled="saving"
          :title="'输出至下游 · ' + view.name" :aria-label="'输出机位图 ' + view.name" @click.stop="choose(view)">
          <stageImage :image="view.image" :alt="view.name" />
          <span class="caption">{{ view.name }}</span>
          <icon-check v-if="selected === view" class="check" :size="14" aria-hidden="true" />
        </button>
      </div>
      <p v-if="stale" class="warning" role="status">已保留旧版输出，选择新机位图后更新。</p>
      <p v-else-if="views.length" class="hint" :title="selected?.name">
        {{ selected ? '下游输出 · ' + selected.name : '点击机位图，设为下游输出' }}
      </p>
      <p v-if="stage.source?.nodeId === id" class="hint">回到脚本的「AI 片场」确认应用。</p>
      <p v-else-if="hasScript" class="hint">到脚本的「AI 片场」选择场景并关联此节点。</p>
      <p v-if="error" class="warning" role="alert">{{ error }}</p>
    </div>
  </nodeSkeleton>
  <component v-if="editor && mounted && session" :is="editor" :key="revision" :stage="stage" :visible="visible"
    :directory="session.directory" :persist="session.persist" :inputImage="inputImage" @close="visible = false" />
</template>

<script setup lang="ts">
import { computed, inject, ref, watch, type Component } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { IconCameraPin, IconCheck, IconChevronRight } from "@tabler/icons-vue";
import { nodeSkeleton, useNode, useNodeInputs, z, type NodeHandle, type NodeMediaValue } from "@lum/nodes-scaffold/runtime";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { createSceneStage, isSceneImage, type SceneStage, type SceneView } from "@lum/node-shared/sceneStage";
import stageImage from "./stageImage.vue";

defineOptions({
  inheritAttrs: false,
  icon: IconCameraPin,
  handles: [
    { id: "in", type: "target", dataType: "STRING", label: "脚本或场景描述" },
    { id: "overview", type: "target", dataType: "IMAGE", label: "鸟瞰总览参考" },
    { id: "image", type: "source", dataType: "IMAGE", label: "选定的机位图" },
  ] satisfies NodeHandle[],
});

type StageData = {
  stage: SceneStage;
  stageOutput?: Pick<SceneView, "id" | "version" | "overviewId">;
};
const { id, node, nodeProps, nodeEvent, nodeTools, outputs } = useNode<{ image?: { dataType: "IMAGE"; value: NodeMediaValue } }>({ label: "AI 片场" });
const flow = useVueFlow();
const { getTargetValues } = useNodeInputs(flow);
const persistence = useNodePersistence();
const editor = inject<Component | undefined>("lumStageEditor", undefined);
const data = computed(() => node.data as typeof node.data & StageData);
data.value.stage ??= createSceneStage();
const stage = computed(() => data.value.stage);
const visible = ref(false);
const mounted = ref(false);
const revision = ref(0);
const saving = ref(false);
const error = ref("");

nodeEvent.on("canConnect", (connection, context) => connection.targetHandle !== "overview"
  || !context.edges.some(edge => edge.target === id && edge.targetHandle === "overview" &&
    (edge.source !== connection.source || edge.sourceHandle !== connection.sourceHandle)));
const inputImage = computed(() => {
  const values = getTargetValues(id, "overview");
  const input = values.length === 1 && values[0];
  if (!input || input.dataType !== "IMAGE" || !input.value) return;
  const image = { path: input.value.url, mimeType: input.value.mimeType };
  return isSceneImage(image) ? image : undefined;
});
const hasScript = computed(() => flow.getEdges.value.some(edge => edge.target === id && edge.targetHandle === "in"
  && flow.findNode(edge.source)?.type === "remote-shotScriptNode"));
const draftText = computed(() => {
  if (stage.value.source || hasScript.value || stage.value.project || stage.value.description) return "";
  return getTargetValues(id, "in").flatMap(row => row.dataType === "STRING" && row.value ? [row.value.trim()] : []).join("\n\n").slice(0, 4000);
});
const cover = computed(() => isSceneImage(stage.value.overview) ? stage.value.overview : inputImage.value);
const views = computed(() => stage.value.views.filter(view => view.overviewId === stage.value.overviewId && isSceneImage(view.image)));
const selected = computed(() => {
  const output = data.value.stageOutput;
  return output && views.value.find(view => view.id === output.id && view.version === output.version &&
    view.overviewId === output.overviewId && view.image.path === outputs.value.image?.value.url);
});
const stale = computed(() => !!outputs.value.image && !selected.value);
const pending = computed(() => {
  const project = stage.value.project as { assetCatalog?: { records?: { state: string }[] }[] } | undefined;
  if (!Array.isArray(project?.assetCatalog)) return 0;
  return project.assetCatalog.reduce((count, entry) =>
    count + (Array.isArray(entry?.records) ? entry.records.filter(record => record?.state === "pending").length : 0), 0);
});

// 固定本次编辑的节点、画布与片场对象。旧编辑器的异步回调不能保存切换后的工程。
const session = computed(() => {
  const context = persistence?.(), original = stage.value;
  if (!context) return;
  return {
    directory: context.directory,
    async persist() {
      const current = persistence?.();
      if (flow.findNode(id) !== node || stage.value !== original || current?.directory !== context.directory ||
        current.canvasPath !== context.canvasPath) throw Error("画布或片场已切换，请回到原节点核对。");
      await context.save();
    },
  };
});
watch(stage, () => {
  revision.value++;
  visible.value = false;
  mounted.value = pending.value > 0;
  error.value = "";
}, { immediate: true, flush: "sync" });
function openEditor() {
  if (!editor || !session.value) {
    error.value = editor ? "请先打开项目画布。" : "当前工作区不支持片场编辑，请更新 Lum。";
    return false;
  }
  error.value = "";
  if (draftText.value) stage.value.description = draftText.value;
  mounted.value = visible.value = true;
  return true;
}
nodeTools.register({
  name: "openSceneStage",
  description: "打开本节点的 AI 片场编辑器，查看鸟瞰总览和机位。",
  parameters: z.strictObject({}),
  execute() {
    if (!openEditor()) throw Error(error.value);
    return { opened: true };
  },
});
nodeEvent.on("copy", () => {
  if (pending.value) throw Error("片场还有出图任务待取回，完成后再复制。");
  return { stage: { ...stage.value, source: undefined } };
});
nodeEvent.on("delete", () => {
  if (pending.value) throw Error("片场还有出图任务待取回，请先在片场核对任务再删除。");
});

// 普通下游只读取用户点选的这一版图片。逐镜的机位分配由脚本单独确认。
async function choose(view: SceneView) {
  if (saving.value || !views.value.includes(view)) return;
  if (!session.value) { error.value = "请先打开项目画布。"; return; }
  saving.value = true;
  error.value = "";
  try {
    data.value.stageOutput = { id: view.id, version: view.version, overviewId: view.overviewId };
    outputs.value.image = { dataType: "IMAGE", value: { url: view.image.path, mimeType: view.image.mimeType } };
    await session.value.persist();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "机位输出未保存，请再次点击机位图。";
  } finally { saving.value = false; }
}
</script>

<style scoped lang="scss">
.sceneStage {
  .stageCard {
    display: grid;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr);
    font-size: 12px;
    line-height: 1.4;
    color: var(--el-text-color-primary);
    button {
      cursor: pointer;
      font: inherit;
      color: inherit;
      &:focus-visible { outline: 2px solid var(--el-color-primary); outline-offset: -2px; }
    }
    .overview {
      position: relative;
      height: 124px;
      border-radius: 10px;
      overflow: hidden;
      .empty {
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 5px;
        background: radial-gradient(ellipse at top, #5ca79424, transparent 78%), var(--el-fill-color-light);
        color: var(--el-text-color-secondary);
        strong { font-size: 14px; color: var(--el-text-color-primary); }
      }
      .tag {
        position: absolute;
        top: 8px;
        left: 8px;
        color: #fff;
        background: #10191ecd;
        backdrop-filter: blur(10px);
        padding: 3px 7px;
        border-radius: 6px;
        font-size: 11px;
        &.pending { left: auto; right: 8px; }
      }
    }
    .toolbar {
      display: flex;
      gap: 6px;
      align-items: center;
      .summary {
        flex: 1;
        min-width: 0;
        strong { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 13px; }
        span { color: var(--el-text-color-secondary); font-size: 11px; }
      }
      .openStage {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        border: 1px solid var(--el-border-color);
        border-radius: 8px;
        background: var(--el-fill-color-light);
        padding: 6px 8px;
        font-weight: 600;
        &:hover { background: var(--el-fill-color); border-color: var(--el-text-color-secondary); }
      }
    }
    .views {
      display: flex;
      gap: 5px;
      overflow-x: auto;
      scrollbar-width: thin;
      button {
        position: relative;
        flex: 0 0 92px;
        height: 54px;
        padding: 0;
        background: var(--el-fill-color-light);
        border-radius: 7px;
        border: 1px solid var(--el-border-color);
        overflow: hidden;
        &:hover { border-color: var(--el-text-color-secondary); }
        &[aria-pressed="true"] { border-color: #6cd4b8; }
        .caption {
          position: absolute;
          bottom: 0;
          left: 0;
          right: 0;
          color: #fff;
          padding: 8px 5px 3px;
          background: linear-gradient(transparent, #050a0dcf 65%);
          font-size: 11px;
          text-align: left;
          overflow: hidden;
          white-space: nowrap;
          text-overflow: ellipsis;
        }
        .check {
          position: absolute;
          top: 3px;
          right: 3px;
          background: #6cd4b8;
          color: #102622;
          border-radius: 50%;
        }
      }
    }
    .hint, .warning {
      margin: 0;
      color: var(--el-text-color-secondary);
      font-size: 11px;
      overflow-wrap: anywhere;
    }
    .hint { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .warning { color: var(--el-color-warning); }
  }
}
</style>
