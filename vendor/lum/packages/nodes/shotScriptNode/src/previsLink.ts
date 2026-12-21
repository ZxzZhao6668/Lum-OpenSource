import { computed, type Ref } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { addGroupedNodes, useNodeCaller } from "@lum/node-shared/canvasBatch";
import { retimeDirecting } from "@lum/node-shared/sceneDirector";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { draftBlocking, resolveTracks } from "./shotBlocking";
import { mentionedAssets, plainDescription, type ShotDocument } from "./shotData";
import type { SceneLink } from "./sceneLink";

export type PrevisShot = { shotId: string; camera: string; shotSize: string; lens: string; blocking: string };
const nodeType = "remote-trumanMap";

function makePlan(doc: ShotDocument, plate: SceneLink["plate"], ids?: string[]) {
  const selection = ids && new Set(ids);
  const shots = doc.shots.filter(shot => !selection || selection.has(shot.id));
  if (!shots.length || selection && selection.size !== shots.length) throw new Error("请先选择脚本中有效的镜头");
  if (shots.length > 120) throw new Error("白模预演一次最多导出 120 镜，请分批选择镜头");
  if (shots.reduce((sum, shot) => sum + shot.duration, 0) > 86400) throw new Error("预演总时长不能超过 24 小时，请分批选择镜头");
  if (new Set(shots.map(shot => shot.id)).size !== shots.length) throw new Error("镜头 ID 重复，无法建立白模对应关系");
  const plan = draftBlocking(doc, doc.blocking);
  return {
    ratio: doc.ratio ?? "16:9",
    shots: shots.map(shot => {
      const stage = plan.shots[shot.id], scene = plan.scenes.find(item => item.id === stage?.sceneId);
      if (!stage || !scene) throw new Error("镜头走位资料不完整，请检查镜头 ID 和场景");
      if (!Number.isFinite(shot.duration) || shot.duration < 0.2) throw new Error("白模预演每镜至少 0.2 秒，请先调整镜头时长");
      const selected = plate(shot), view = selected?.view;
      const original = doc.blocking?.shots[shot.id]?.directing ?? selected?.directing;
      const directing = original && retimeDirecting(original, shot.duration);
      const routes = directing ? [] : resolveTracks(plan, doc.shots, shot.id);
      const marks = new Map(scene.marks.map(mark => [mark.id, mark.at]));
      for (const track of routes) marks.set(track.actor.id, track.points.at(-1)!);
      const people = routes.filter(({ route }) => route.visible).map(({ actor, route, points }) => {
        const asset = doc.assets.find(a => a.kind === "character" && a.id === actor.id) ??
          doc.assets.find(a => a.kind === "character" && a.name === actor.name);
        return { id: actor.id, name: actor.name, assetId: asset?.id, points, facing: route.facing, look: marks.get(route.facing) };
      });
      // 手工走位里的画外人物必须保留画外状态。没有走位时，补入原稿明确列出却没在正文中出现的角色。
      if (!directing && !doc.blocking?.shots[shot.id]) {
        const mentioned = mentionedAssets(shot.description, doc.assets, shot.originalAssets);
        for (const asset of mentioned) {
          if (asset.kind !== "character" || routes.some(track => track.actor.name === asset.name)) continue;
          const home = { x: 24 + people.length % 5 * 13, y: 38 + Math.floor(people.length / 5) % 4 * 12 };
          people.push({ id: asset.id, name: asset.name, assetId: asset.id, points: [home, home], facing: "", look: undefined });
        }
      }
      const direction = shot.direction;
      const description = plainDescription(shot.description);
      const focal = view?.capture?.lens;
      // 原图调度与俯视走位使用不同坐标系。只传角色身份和调度参数，图片由预演端从保存的脚本核对。
      const cast = directing?.actors.map(actor => {
        const custom = actor.form === "human" && actor.keys.some(key => key.pose === "自定义");
        const choices = doc.assets.filter(item => item.kind === "character" && (!actor.image || item.image?.path === actor.image.path));
        const named = choices.filter(item => item.name === actor.name);
        const asset = choices.find(item => item.id === (actor.assetId || actor.id))
          ?? (actor.image ? choices[0] : undefined)
          ?? (actor.assetId && named.length === 1 ? named[0] : undefined);
        return {
          id: actor.id, name: actor.name, assetId: asset?.id, form: actor.form, facing: "",
          points: actor.keys.map(({ x, y, time, scale, depth, facing, action, hidden, pose, joints, gaze, attack, leftHand, rightHand, interaction, expression }) => ({
            x, y, time, scale, depth, facing, hidden, pose, joints: custom ? joints : undefined,
            action: [action, leftHand && "左手" + leftHand, rightHand && "右手" + rightHand, interaction, expression,
              gaze && `看向(${Math.round(gaze.x)}%,${Math.round(gaze.y)}%)`, attack && `攻击目标(${Math.round(attack.x)}%,${Math.round(attack.y)}%)`].filter(Boolean).join("，").slice(0, 2000),
          })),
        };
      });
      return {
        shotId: shot.id, duration: shot.duration, size: shot.shotSize, lens: focal ? focal + "mm" : direction?.lens || shot.lens || "",
        camera: [view?.name, directing?.motion || direction?.movement, shot.camera].filter(Boolean).join(" "), side: stage.camera, focus: stage.focus,
        sceneId: selected?.group.id.slice(0, 160) || (scene.id === "mainStage" && shot.originalScene ? shot.originalScene.trim().slice(0, 160) || scene.id : scene.id),
        scene: selected?.group.name || shot.originalScene || scene.name, environment: [direction?.environment || shot.lighting, view?.instruction].filter(Boolean).join(" "),
        description, action: [direction?.action, direction?.performance, stage.note, description].filter(Boolean).join(" ").slice(0, 8000),
        beats: (direction?.beats ?? []).map(({ from, to, acting, camera }) => ({ from, to, acting, camera })),
        note: [directing?.note, ...shot.dialogues.map(line => [line.speaker, line.text].filter(Boolean).join("："))].filter(Boolean).join(" ").slice(0, 500),
        centers: directing?.camera,
        people: cast ?? people,
      };
    }),
  };
}

export function usePrevisLink(id: string, shots: Readonly<Ref<ShotDocument>>, saveScript: () => Promise<unknown>, plate: SceneLink["plate"]) {
  const flow = useVueFlow(), persistence = useNodePersistence(), callNode = useNodeCaller();
  const linked = computed(() => {
    const target = shots.value.previsNodeId && flow.findNode(shots.value.previsNodeId);
    return !!target && target.type === nodeType && target.data.scriptSource?.id === id && target.data.scriptSource?.nodeId === target.id;
  });
  let pending = false;
  async function run<T>(action: (doc: ShotDocument, guard: () => void, canvasPath: string) => Promise<T>) {
    if (pending) throw new Error("白模预演正在同步，请稍候");
    const context = persistence?.(), source = flow.findNode(id), doc = shots.value;
    if (!context || !source) throw new Error("请先打开脚本所在画布");
    const revision = JSON.stringify(doc);
    const guard = () => {
      const active = persistence?.();
      if (context.directory !== active?.directory || context.canvasPath !== active.canvasPath || source !== flow.findNode(id) ||
        shots.value !== doc || revision !== JSON.stringify(doc)) throw new Error("脚本或画布已变化，请回到原稿重新操作");
    };
    pending = true;
    try {
      await saveScript();
      await context.save();
      guard();
      return await action(doc, guard, context.canvasPath);
    } finally { pending = false; }
  }
  function create(ids?: string[]) {
    return run(async (doc, guard, canvasPath) => {
      const plan = makePlan(doc, plate, ids), nodeId = crypto.randomUUID();
      const scriptSource = { id, nodeId, canvasPath, shotIds: plan.shots.map(item => item.shotId) };
      const label = "白模预演 · " + (doc.episodeTitle || plan.shots.length + " 镜");
      const { groupId } = addGroupedNodes(flow, flow.findNode(id)!, label, [{ id: nodeId, type: nodeType, label, data: { scriptSource } }]);
      const target = flow.findNode(nodeId);
      let result: { actors: number };
      try {
        flow.addEdges([{ id: crypto.randomUUID(), source: id, sourceHandle: "text", target: nodeId, targetHandle: "in" }]);
        result = await callNode(nodeId, "node:buildScriptPrevis", { plan: JSON.stringify(plan) }, 30000) as { actors: number };
      } catch (error) {
        // 仅撤销本次新建且尚未写入场景的空节点，保留已有作品和已编辑的分组。
        if (target && target === flow.findNode(nodeId) && !target.data.trumanMapPath && !target.data.trumanMapSnapshot &&
          target.parentNode === groupId && flow.getNodes.value.every(n => n.parentNode !== groupId || n.id === nodeId)) {
          flow.removeNodes([nodeId, groupId], true, false);
        }
        throw error;
      }
      guard();
      if (flow.findNode(nodeId)?.data.scriptSource?.id !== id || !Number.isInteger(result?.actors)) throw new Error("白模预演节点已变化，请重新生成");
      doc.previsNodeId = nodeId;
      await saveScript();
      const context = persistence?.();
      if (!context || context.canvasPath !== canvasPath || shots.value !== doc || !linked.value) throw new Error("画布已切换，未保存预演关联");
      await context.save();
      return { nodeId, count: plan.shots.length, actors: result.actors };
    });
  }
  function read() {
    return run(async (doc, guard, canvasPath) => {
      const nodeId = doc.previsNodeId;
      if (!nodeId || !linked.value) throw new Error("当前脚本没有关联的白模预演，请先生成");
      const target = flow.findNode(nodeId)!, link = target.data.scriptSource;
      if (link.canvasPath !== canvasPath || !Array.isArray(link.shotIds)) throw new Error("预演不属于当前脚本画布");
      const rows = await callNode(nodeId, "node:readScriptPrevis", { sourceId: id }) as PrevisShot[];
      guard();
      const sourceIds = new Set(doc.shots.map(shot => shot.id));
      if (target !== flow.findNode(nodeId) || !Array.isArray(rows) || !rows.length || sourceIds.size !== doc.shots.length ||
        new Set(rows.map(row => row.shotId)).size !== rows.length || rows.length !== link.shotIds.length ||
        rows.some(row => !sourceIds.has(row.shotId) || !link.shotIds.includes(row.shotId) ||
          [row.camera, row.lens, row.shotSize, row.blocking].some(text => typeof text !== "string"))) {
        throw new Error("预演与脚本的镜头对应已变化，请核对后重新生成");
      }
      return rows;
    });
  }
  return { create, read, linked };
}
