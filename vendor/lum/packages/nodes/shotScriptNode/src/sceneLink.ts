import { computed, ref, type Ref } from "vue";
import { useVueFlow } from "@vue-flow/core";
import { useNodePersistence } from "@lum/nodes-scaffold/nodeDocument";
import { addGroupedNodes, useNodeCaller } from "@lum/node-shared/canvasBatch";
import { createSceneStage, isSceneImage, type SceneShot, type SceneStage, type SceneView } from "@lum/node-shared/sceneStage";
import { mentionedAssets, type Shot, type ShotAsset, type ShotDocument } from "./shotData";
import { shotStamp } from "./shotDirection";
import { actorAt, normalizeDirecting, retimeDirecting, type DirectorMedia } from "@lum/node-shared/sceneDirector";
import { staticAssetImages } from "./assetNodes";

const stageType = "remote-sceneStageNode";
type Binding = { stageId: string; plateId: string; viewId: string; stamp: string; shotStamp: string };
type Group = { id: string; name: string; asset?: ShotAsset; shots: SceneShot[] };
type State = { sceneBindings?: Record<string, Binding> };

function sceneGroups(doc: ShotDocument) {
  const byScene = new Map<string, Group>();
  const catalog = doc.assets.filter(item => item.kind === "scene").sort((a, b) => b.name.length - a.name.length);
  const inherited = new Set<string>();
  let previous: Group | undefined;
  for (const [i, shot] of doc.shots.entries()) {
    const block = doc.blocking?.scenes.find(item => item.id === doc.blocking?.shots[shot.id]?.sceneId);
    const scenes = mentionedAssets(shot.description, catalog, shot.originalAssets);
    const asset = catalog.find(item => item.id === block?.id) ?? catalog.find(item => item.name === shot.originalScene)
      ?? scenes[0] ?? (!shot.originalScene && !block ? catalog.find(item => item.name && shot.description.includes(item.name)) : undefined);
    const name = asset?.name || shot.originalScene || block?.name || "主场景";
    const id = asset?.id ?? (shot.originalScene ? "scene:" + shot.originalScene : block?.id || "mainStage");
    // 与走位表的连续场景规则一致。只建议归组，不自动分配或应用机位。
    const follow = !asset && !shot.originalScene && !block && !!shot.description.trim() && previous;
    const group: Group = follow || byScene.get(id) || { id, name, asset, shots: [] };
    if (follow && group.id !== "mainStage") inherited.add(shot.id);
    group.shots.push({
      id: shot.id, number: i + 1, description: shot.description, duration: shot.duration, shotSize: shot.shotSize,
      camera: shot.direction?.movement || shot.camera, lighting: shot.direction?.environment || shot.lighting,
      lens: shot.direction?.lens || shot.lens || "",
    });
    byScene.set(group.id, group);
    previous = group;
  }
  return { scenes: [...byScene.values()], inherited };
}

function viewStamp(stage: SceneStage, view: SceneView) {
  return shotStamp([stage.overviewId, stage.overview?.path, stage.mode, view.id, view.version, view.image.path, view.name, view.instruction, view.capture,
    ...(view.directing ? [view.directing] : [])]);
}

function plateNote(stage: SceneStage, view: SceneView) {
  return [
    "采用机位「" + view.name + "」的定版场景图。保持建筑布局、材质、固定地标、光向和人物相对空间，禁止镜像和擅自移动陈设。",
    "固定机位沿用底图构图，仅改变本镜人物、道具和剧情动作。运镜时保持空间与遮挡连续。",
    String(view.instruction || "").slice(0, 1800),
    stage.mode === "precise" ? "依照定版图的透视与遮挡关系执行脚本走位，保留成片材质。" : "",
  ].filter(Boolean).join(" ").replace(/\{\{\s*ref\s+\d+\s*\}\}/gi, "参考图").replaceAll("@", "");
}

export function useSceneLink(owner: string, doc: Readonly<Ref<ShotDocument>>, save: () => Promise<unknown>) {
  const flow = useVueFlow(), persistence = useNodePersistence(), call = useNodeCaller();
  const busy = ref(false);
  const state = computed(() => flow.findNode(owner)?.data as State | undefined);
  const links = computed(() => state.value?.sceneBindings ?? {});
  const connectedStages = computed(() => flow.getEdges.value.flatMap(edge => {
    if (edge.source !== owner || edge.sourceHandle !== "text" || edge.targetHandle !== "in") return [];
    const node = flow.findNode(edge.target);
    const stage = node?.data.stage as SceneStage | undefined;
    if (node?.type !== stageType || !stage || stage.source) return [];
    return [{ id: node.id, name: stage.name || node.data.label || "片场" }];
  }));
  const groups = computed(() => {
    const stages = flow.getNodes.value.filter(node => node.type === stageType);
    const { scenes, inherited } = sceneGroups(doc.value);
    return scenes.map(group => {
      const target = stages.find(node => {
        const src = (node.data.stage as SceneStage | undefined)?.source;
        return src?.scriptId === owner && src.nodeId === node.id && src.sceneId === group.id;
      });
      const stage = target?.data.stage as SceneStage | undefined;
      const connected = !!target && flow.getEdges.value.some(edge => edge.source === owner && edge.target === target.id && edge.sourceHandle === "text" && edge.targetHandle === "in");
      const shots = new Map(stage?.shots?.map(shot => [shot.id, shot]));
      const rows = group.shots.map(shot => {
        const assigned = stage?.assignments?.[shot.id];
        const view = stage?.views?.find(item => item.id === assigned && item.overviewId && item.overviewId === stage.overviewId
          && item.version && isSceneImage(item.image) && isSceneImage(stage.overview));
        const lock = Object.hasOwn(links.value, shot.id) ? links.value[shot.id] : undefined;
        const plate = lock && flow.findNode(lock.plateId);
        const stamp = stage && view ? viewStamp(stage, view) : "";
        const updated = !!stage && JSON.stringify(shots.get(shot.id)) === JSON.stringify(shot) && stage.ratio === (doc.value.ratio ?? "16:9");
        const active = !!(lock && connected && updated && target && view && lock.stageId === target.id && lock.viewId === view.id &&
          lock.stamp === stamp && lock.shotStamp === shotStamp([shot, stage?.ratio]) && plate?.data.scenePlate?.stageId === target.id && plate.data.scenePlate.stamp === stamp &&
          plate.data.outputs?.image?.value?.url === view.image.path);
        return { shot, view, stamp, lock, active, updated, inherited: inherited.has(shot.id), ready: !!(view && updated && connected) };
      });
      return { ...group, stage, nodeId: target?.id, connected, rows };
    });
  });
  type SceneGroup = typeof groups.value[number];
  const byShot = computed(() => new Map(groups.value.flatMap(group => group.rows.map(row => [row.shot.id, { group, row }] as const))));
  const stale = computed(() => [...byShot.value.values()].filter(({ row }) => row.lock && !row.active).length);
  const count = computed(() => [...byShot.value.values()].filter(({ row }) => row.active).length);

  function stamp(shot: Shot) {
    if (!Object.hasOwn(links.value, shot.id)) return "";
    const row = byShot.value.get(shot.id)?.row;
    return row?.active ? row.stamp + "/" + row.lock!.plateId : "stale";
  }
  function check(shot: Shot) {
    if (stamp(shot) === "stale") throw Error("第 " + (doc.value.shots.indexOf(shot) + 1) + " 镜的片场、机位或连线有变化，请在「AI 片场」重新确认或解除引用。");
    const manual = doc.value.blocking?.shots[shot.id]?.directing, selected = plate(shot);
    if (manual && selected && manual.image.path !== selected.view.image.path)
      throw Error("第 " + (doc.value.shots.indexOf(shot) + 1) + " 镜的原图调度与定版机位底图不同。请在「人物站位与走位」更新本镜调度，或解除机位引用。");
  }
  function plate(shot: Shot) {
    if (!Object.hasOwn(links.value, shot.id)) return;
    const item = byShot.value.get(shot.id);
    if (!item?.row.active) return;
    const { row, group } = item;
    const view = row.view!, stage = group.stage!;
    const asset: ShotAsset = {
      kind: "scene", id: "scenePlate:" + row.lock!.plateId, name: group.name, nodeId: row.lock!.plateId, image: view.image,
      description: plateNote(stage, view), scenePlate: true,
    };
    const directing = normalizeDirecting(view.directing);
    return { asset, overview: stage.overview, view, group, directing: directing?.image.path === view.image.path ? directing : undefined };
  }
  function directing(shot: Shot) {
    const plan = doc.value.blocking?.shots[shot.id]?.directing ?? plate(shot)?.directing;
    return plan && retimeDirecting(plan, shot.duration);
  }
  const pinnedImages = computed(() => staticAssetImages(flow, owner));
  function pinned(image: DirectorMedia, kind: "scene" | "character", name: string, key: string, description: string): ShotAsset {
    const node = pinnedImages.value.get(image.path);
    return { id: "directing:" + key, kind, name, description, image, nodeId: node?.mimeType === image.mimeType ? node.nodeId : null };
  }
  function assets(shot: Shot, original: ShotAsset[], time?: number): ShotAsset[] {
    const selected = plate(shot);
    const layout = directing(shot);
    const rest = original.filter(asset => asset.kind !== "scene");
    if (!layout) return selected ? [selected.asset, ...rest] : original;
    const catalog = doc.value.assets;
    const scene = catalog.find(asset => asset.kind === "scene" && asset.image?.path === layout.image.path);
    const background = selected?.asset ?? {
      ...pinned(layout.image, "scene", scene?.name || "调度底图", shot.id, scene?.description || "保持原场景的透视、地形与光向"),
      scenePlate: true,
    };
    // 人物图按已绑定的版本取用，避免把后续替换的同名素材套到旧调度上。
    const cast = catalog.filter(asset => asset.kind === "character");
    const staged = new Set<string>(), visible: ShotAsset[] = [];
    for (const actor of layout.actors) {
      const named = cast.filter(asset => asset.name === actor.name);
      const role = cast.find(asset => asset.id === actor.assetId)
        ?? named.find(asset => actor.image && asset.image?.path === actor.image.path)
        ?? (named.length === 1 ? named[0] : undefined);
      if (role) staged.add(role.id);
      if (!actor.assetId && !actor.image) continue;
      if (time === undefined ? actor.keys.every(key => key.hidden) : actorAt(actor, time).hidden) continue;
      if (actor.image && (actor.image.path !== role?.image?.path || actor.name !== role.name)) {
        visible.push(pinned(actor.image, "character", actor.name, actor.id, "按调度绑定的角色图保持形象"));
      } else if (role) visible.push(role);
    }
    return [background, ...new Set(visible), ...rest.filter(asset => !staged.has(asset.id))];
  }

  async function change(groupId: string, work: (group: SceneGroup, canvasPath: string) => Promise<void>) {
    if (busy.value) return;
    const context = persistence?.(), source = flow.findNode(owner), document = doc.value;
    if (!source || !context || !state.value) throw Error("请先打开原脚本画布");
    const ensureCurrent = () => {
      const current = persistence?.();
      if (doc.value !== document || flow.findNode(owner) !== source || current?.directory !== context.directory || current.canvasPath !== context.canvasPath)
        throw Error("脚本或画布已切换，请返回原画布核对。");
    };
    busy.value = true;
    try {
      const initial = groups.value.find(item => item.id === groupId);
      if (!initial || new Set(document.shots.map(shot => shot.id)).size !== document.shots.length) throw Error("请确认场景和镜头编号唯一");
      const revision = shotStamp([initial.rows, initial.nodeId, initial.connected]);
      await save();
      ensureCurrent();
      const group = groups.value.find(item => item.id === groupId);
      if (!group || revision !== shotStamp([group.rows, group.nodeId, group.connected])) throw Error("镜头或机位已变更，请重新核对。");
      await work(group, context.canvasPath);
      ensureCurrent();
      await context.save();
      ensureCurrent();
    } finally { busy.value = false; }
  }

  async function open(groupId: string, existingId?: string) {
    let nodeId = "";
    await change(groupId, async (group, canvasPath) => {
      if (existingId && (group.nodeId || !connectedStages.value.some(item => item.id === existingId))) throw Error("所选片场或连线已变化，请重新选择。");
      let stage = group.stage;
      nodeId = existingId || group.nodeId || crypto.randomUUID();
      if (existingId) stage = flow.findNode(existingId)!.data.stage;
      if (!stage) {
        stage = createSceneStage(group.name);
        stage.description = [group.asset?.description, doc.value.style].filter(Boolean).join("\n");
        if (isSceneImage(group.asset?.image)) stage.overview = { ...group.asset.image };
      }
      stage.source = { scriptId: owner, nodeId, canvasPath, sceneId: group.id };
      stage.shots = group.shots;
      stage.cast = doc.value.assets.filter(a => a.kind === "character").map(a => ({
        id: a.id, name: a.name, form: a.characterForm, image: isSceneImage(a.image) ? { ...a.image } : undefined,
      }));
      stage.ratio = doc.value.ratio ?? "16:9";
      if (!group.nodeId && !existingId) {
        const label = "AI 片场 · " + group.name;
        addGroupedNodes(flow, flow.findNode(owner)!, label, [{ id: nodeId, type: stageType, label, width: 350, height: 330, data: { stage } }]);
      }
      if (!group.connected && !existingId) flow.addEdges([{ id: crypto.randomUUID(), source: owner, sourceHandle: "text", target: nodeId, targetHandle: "in" }]);
    });
    if (nodeId) await call(nodeId, "node:openSceneStage", {}, 20000);
  }

  async function apply(groupId: string, removeId?: string) {
    let changed = 0;
    await change(groupId, async group => {
      const next = { ...links.value };
      if (removeId && group.rows.some(row => row.shot.id === removeId && row.lock)) {
        delete next[removeId];
        changed++;
      } else if (!removeId && group.stage && group.nodeId) {
        const rows = group.rows.filter(row => row.ready && !row.active);
        const plates = new Map<string, string>();
        for (const row of rows) {
          const old = flow.getNodes.value.find(node => node.type === "remote-imageNode" && node.data.scenePlate?.stageId === group.nodeId &&
            node.data.scenePlate.stamp === row.stamp && node.data.outputs?.image?.value?.url === row.view!.image.path);
          if (old) plates.set(row.stamp, old.id);
        }
        const unique = [...new Map(rows.filter(row => !plates.has(row.stamp)).map(row => [row.stamp, row.view!]))];
        if (unique.length) {
          const { ids } = addGroupedNodes(flow, flow.findNode(group.nodeId)!, "定版机位 · " + group.name, unique.map(([stamp, view]) => ({
            type: "remote-imageNode", label: group.name + " · " + view.name, width: 568, height: 300,
            data: { scenePlate: { stageId: group.nodeId, stamp }, sceneDirecting: normalizeDirecting(view.directing),
              outputs: { image: { dataType: "IMAGE", value: { url: view.image.path, mimeType: view.image.mimeType } } } },
          })), { columns: 3 });
          unique.forEach(([stamp], index) => plates.set(stamp, ids[index]!));
        }
        for (const row of rows) {
          next[row.shot.id] = { stageId: group.nodeId, viewId: row.view!.id, stamp: row.stamp, plateId: plates.get(row.stamp)!, shotStamp: shotStamp([row.shot, group.stage.ratio]) };
          changed++;
        }
      }
      if (!changed) throw Error("没有可应用的机位，请先完成取景、锁定并分配镜头。");
      state.value!.sceneBindings = next;
    });
    return changed;
  }
  return { groups, connectedStages, busy, count, stale, check, stamp, assets, plate, directing, open, apply };
}
export type SceneLink = ReturnType<typeof useSceneLink>;
