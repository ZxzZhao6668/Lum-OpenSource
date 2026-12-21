<template>
  <el-button text :icon="IconMovie" :disabled="unavailable" :title="saved ? '继续编辑原图站位与动作' : '在原图上安排角色站位与动作'"
    @click.stop="open">场景调度</el-button>
  <el-dropdown v-if="saved" trigger="click" placement="bottom-end" :disabled="unavailable" @command="create">
    <el-button text :icon="IconChevronDown" :disabled="unavailable" title="按已保存调度新建生成节点" aria-label="按已保存调度新建生成节点" @click.stop />
    <template #dropdown>
      <el-dropdown-menu>
        <el-dropdown-item command="image" :icon="IconPhoto">新建首帧图片节点</el-dropdown-item>
        <el-dropdown-item command="video" :icon="IconVideo">新建整镜视频节点</el-dropdown-item>
      </el-dropdown-menu>
    </template>
  </el-dropdown>
  <sceneDirector v-if="session" :initial="session.initial" :src="session.src" :assets="assets" :title="node.data.label || '图片'"
    :busy="busy" :analyze="analyze" @save="save" @close="session = undefined">
    <template #thumbnail="{ asset }">
      <promptReferenceThumbnail dataType="IMAGE" :media="flow.findNode(asset.id)?.data.outputs?.image?.value" />
    </template>
  </sceneDirector>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef } from "vue";
import { useNode, useVueFlow, type GraphNode } from "@vue-flow/core";
import { ElButton, ElDropdown, ElDropdownItem, ElDropdownMenu, ElMessage } from "element-plus";
import { IconChevronDown, IconMovie, IconPhoto, IconVideo } from "@tabler/icons-vue";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { addGroupedNodes } from "../canvasBatch";
import { referencePromptModel } from "../promptText";
import { isSceneImage } from "../sceneStage";
import { actorAt, directionPrompt, newDirecting, normalizeDirecting, type DirectorAsset, type SceneDirecting } from "../sceneDirector";
import { useSceneDirector } from "../useSceneDirector";
import { showNodeError } from "../showNodeError";
import sceneDirector from "./sceneDirector.vue";
import promptReferenceThumbnail from "./promptReferenceThumbnail.vue";

const props = defineProps<{ src: string; aspect: number; disabled?: boolean }>();
const { node } = useNode();
const flow = useVueFlow(), persistence = useNodePersistence();
const busy = ref(false);
const session = shallowRef<{ initial: SceneDirecting; src: string; directory: string; canvasPath: string; revision: string }>();

function imageOf(item: GraphNode) {
  const output = item.data.outputs?.image;
  if (output?.dataType !== "IMAGE" || !output.value) return;
  const image = { path: output.value.url, mimeType: output.value.mimeType };
  if (isSceneImage(image)) return image;
}
const source = computed(() => imageOf(node));
const unavailable = computed(() => props.disabled || !props.src || !source.value || busy.value);
const saved = computed(() => {
  const plan = normalizeDirecting(node.data.sceneDirecting);
  if (plan && plan.image.path === source.value?.path && plan.image.mimeType === source.value.mimeType) return plan;
});
const assets = computed<DirectorAsset[]>(() => {
  const seen = new Set([source.value?.path]);
  const characters: DirectorAsset[] = [], others: DirectorAsset[] = [];
  for (const item of flow.getNodes.value) {
    if (item === node || !["remote-imageNode", "remote-imageGenerationNode"].includes(item.type ?? "")) continue;
    const image = imageOf(item);
    if (!image || seen.has(image.path)) continue;
    seen.add(image.path);
    const name = String(item.data.label || image.path.split("/").at(-1)).trim().replace(/^角色\s*·\s*/, "").slice(0, 60) || "角色";
    const group = item.data.shotAsset?.kind === "character" ? characters : others;
    group.push({ id: item.id, name, image });
  }
  return [...characters, ...others];
});

function current() {
  const active = persistence?.(), edit = session.value;
  if (!active || flow.findNode(node.id) !== node || !source.value || props.disabled || edit && (
    active.directory !== edit.directory || active.canvasPath !== edit.canvasPath || edit.initial.image.path !== source.value.path ||
    edit.initial.image.mimeType !== source.value.mimeType || edit.revision !== JSON.stringify(node.data.sceneDirecting))) {
    throw Error("画布、来源图片或调度已变化，请返回原节点重新打开。");
  }
  return active;
}
const { analyze } = useSceneDirector(() => assets.value, () => String(node.data.label || "场景图片"), () => current().directory);

function open() {
  if (unavailable.value || session.value) return;
  try {
    const { directory, canvasPath } = current();
    if (node.data.sceneDirecting && !saved.value) ElMessage.warning("原图已更换或旧调度失效。保存新调度会替换此节点的旧调度。");
    session.value = { directory, canvasPath, initial: saved.value ?? newDirecting(source.value!), src: props.src, revision: JSON.stringify(node.data.sceneDirecting) };
  } catch (error) { showNodeError(error, "无法打开场景调度台"); }
}
async function save(value: SceneDirecting) {
  if (busy.value || !session.value) return;
  busy.value = true;
  try {
    const context = current(), plan = normalizeDirecting(value);
    if (!plan || plan.image.path !== source.value?.path || plan.image.mimeType !== source.value.mimeType) throw Error("调度参数无效或原图已更换，未保存。");
    node.data.sceneDirecting = plan;
    session.value.revision = JSON.stringify(plan);
    await context.save();
    current();
    session.value = undefined;
    ElMessage.success("调度已保存，可用「场景调度」右侧菜单新建首帧图片或整镜视频节点。");
  } catch (error) { showNodeError(error, "调度保存失败"); }
  finally { busy.value = false; }
}

function generationData(plan: SceneDirecting, video: boolean) {
  const refs = new Map([[node.id, "原场景图，保持原有布局、透视和光向"]]);
  const missing: string[] = [];
  for (const actor of plan.actors) {
    const visible = video ? actor.keys.some(key => !key.hidden) : !actorAt(actor, 0).hidden;
    if (!visible || !actor.image && !actor.assetId) continue;
    const asset = assets.value.find(item => item.id === actor.assetId && item.image?.path === actor.image?.path)
      ?? assets.value.find(item => item.image?.path === actor.image?.path);
    if (!asset) { missing.push(actor.name); continue; }
    const role = actor.name.replace(/\{\{\s*ref\s+\d+\s*\}\}/gi, "参考图");
    refs.set(asset.id, refs.has(asset.id) ? refs.get(asset.id) + "、" + role : "角色造型 · " + role);
  }
  if (missing.length) throw Error("角色图已更换或移除，请在调度台重新绑定或解除绑定：" + missing.join("、"));
  const body = directionPrompt(plan, video ? undefined : 0).replace(/\{\{\s*ref\s+\d+\s*\}\}/gi, "参考图");
  if (!body) throw Error("请先在调度台添加角色、取景中心或本镜说明。");
  const mentions = [...refs].map(([source, label], i) => ({
    id: encodeURIComponent(JSON.stringify([source, "image"])), label, value: `{{ref ${i + 1}}}`,
  }));
  const prompt = [body, ...mentions.map(item => item.value + " " + item.label)].join("\n");
  const order = mentions.map(item => item.id);
  const referenceUses = {
    [JSON.stringify([node.id, "image", plan.image.path])]: { roles: ["构图", "背景", "光影", "色彩", "材质"], priority: "强" },
  };
  const distance = (ratio: string) => {
    const [w, h] = ratio.split(":").map(Number);
    return Math.abs(Math.log(w! / h! / (props.aspect || 16 / 9)));
  };
  const ratio = ["16:9", "9:16", "4:3", "3:4", "1:1"].sort((a, b) => distance(a) - distance(b))[0];
  return { sources: [...refs.keys()], data: {
    prompt, promptModel: referencePromptModel(prompt, mentions), promptReferenceSelection: true, referenceOrder: { in: order }, referenceUses, ratio,
    ...(video ? { duration: plan.duration, identityReferences: order.slice(1) } : {}),
  } };
}
async function create(kind: string) {
  if (unavailable.value || session.value || kind !== "image" && kind !== "video") return;
  busy.value = true;
  try {
    const context = current(), plan = saved.value;
    if (!plan) throw Error("来源图已变化，请先在当前图片上保存调度。");
    const video = kind === "video", label = video ? "场景调度 · 整镜视频" : "场景调度 · 首帧图片";
    const { sources, data } = generationData(plan, video);
    const type = video ? "remote-videoGenerationNode" : "remote-imageGenerationNode";
    const { ids } = addGroupedNodes(flow, node, label, [{ type, label, data }]);
    flow.addEdges(sources.map(source => ({ id: crypto.randomUUID(), source, sourceHandle: "image", target: ids[0]!, targetHandle: "in" })));
    await context.save();
    ElMessage.success("已新建「" + label + "」节点。请核对参考图和模型参数后再生成。");
  } catch (error) { showNodeError(error, "创建或保存生成节点失败"); }
  finally { busy.value = false; }
}
</script>
