import { isStageMesh, stageMeshLimits, type StageMesh, type StageMeshPart } from "@lum/node-shared/stageMesh";
import { Box3, Color, Euler, InstancedMesh, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { getAssetItemType } from "./assetMetadata";
import { isCastAsset, type EditorView, type SceneObject, type Vector3Value } from "./sceneDocument";
import { isPersonShape } from "./stageDirector";

function vector({ x, y, z }: Vector3Value) {
  if (![x, y, z].every(value => Number.isFinite(value) && Math.abs(value) <= 10000)) {
    throw new Error("场景坐标或尺寸超出 Blender 预演范围，请缩小场景后重试");
  }
  return { x, y, z };
}

// 两套人偶都朝 +Z。将胸骨、锁骨合到目标骨架相邻关节，仅复制当前局部姿态。
function actorPose(group: Object3D, position: Vector3, shape: SceneObject["asset"]["shape"]) {
  const pose: Record<string, Vector3Value> = {};
  function joint(name: string, ...bones: string[]) {
    const rotation = new Quaternion();
    for (const bone of bones) {
      const part = group.getObjectByName(bone);
      if (!part) return;
      rotation.multiply(part.quaternion);
    }
    pose[name] = vector(new Euler().setFromQuaternion(rotation));
  }
  const seated = shape === "seatedPerson", kneeling = shape === "kneelingPerson";
  const capsule = shape === "person" ? group.getObjectByName("capsuleHips") : undefined;
  if (seated || kneeling || capsule) {
    // 普通胶囊只有一段腿。用当前髋高和摆角区分走动、坐、蹲、跪，保留头和躯干的实时动作。
    const rad = Math.PI / 180;
    const leg = capsule?.getObjectByName("capsuleLeg")?.rotation;
    const swing = leg?.x ?? 0;
    const drop = capsule ? .6 - capsule.position.y : 0;
    const kneel = kneeling || swing > 0;
    const bend = capsule ? Math.min(1, Math.max(0, drop / .14), Math.abs(swing) / ((kneel ? 74 : 55) * rad)) : 1;
    const crouch = kneel ? 0 : Math.min(bend, Math.max(0, (drop - .14 * bend) / .12));
    const thigh = (kneel ? -60 * bend : -90 * bend + 20 * crouch) * rad;
    const shin = (kneel ? 90 * bend : 48 * crouch) * rad;
    if (capsule) {
      joint("hips", "capsuleHips");
      joint("spine", "capsuleTorso");
      joint("neck", "capsuleHead");
    }
    for (const side of ["left", "right"]) {
      const sign = side === "left" ? 1 : -1;
      pose[side + "Hip"] = vector({ x: bend > 0 ? thigh : swing * sign, y: leg?.y ?? 0, z: leg?.z ?? 0 });
      pose[side + "Knee"] = { x: shin - thigh, y: 0, z: 0 };
      pose[side + "Ankle"] = { x: kneel ? 54 * rad * bend : -shin, y: 0, z: 0 };
      pose[side + "Shoulder"] = { x: 0, y: 0, z: -sign * .16 * bend };
      pose[side + "Elbow"] = { x: -1.45 * bend, y: 0, z: 0 };
    }
    // 按目标人偶的腿长反推髋高，使坐姿脚底、跪姿膝盖贴地。偏移随原物体旋转、缩放。
    const height = .04 + .41 * Math.cos(thigh) + .4 * Math.cos(shin) + .1 - (kneel ? .025 * bend : 0);
    const offset = new Vector3(0, height - .95, seated ? -.06 : kneeling ? -.1 : 0);
    if (capsule) {
      // 躺倒时两种髋部转轴的高度差也要随髋旋转，起跳时保留离地高度。
      const free = new Vector3(0, .95 - .6, 0).applyQuaternion(capsule.quaternion).add(capsule.position);
      offset.x = free.x;
      offset.z = free.z;
      if (!bend) offset.y = free.y - .95;
    }
    position.copy(offset.applyMatrix4(group.matrixWorld));
    return pose;
  }
  const hips = group.getObjectByName("hips");
  if (!hips || !("isBone" in hips)) return;
  joint("hips", "hips");
  joint("spine", "spine", "chest");
  joint("neck", "neck");
  joint("head", "head");
  for (const side of ["left", "right"]) {
    joint(side + "Shoulder", side + "Clavicle", side + "UpperArm");
    joint(side + "Elbow", side + "ForeArm");
    joint(side + "Wrist", side + "Hand");
    joint(side + "Hip", side + "Thigh");
    joint(side + "Knee", side + "Shin");
    joint(side + "Ankle", side + "Foot");
  }
  const rest = new Vector3(0, .9, 0).applyMatrix4(group.matrixWorld);
  position.add(hips.getWorldPosition(new Vector3()).sub(rest));
  return pose;
}

// 只读视口中已加载的网格和底色。按实际绘制范围重排索引，不传路径、脚本、贴图或未引用顶点。
const compactNumber = (value: number) => Math.round(value * 1e6) / 1e6;

function copyPart(child: Mesh, start: number, count: number, color: string, smooth: boolean) {
  const geometry = child.geometry, source = geometry.getAttribute("position");
  const positions: number[] = [], indices: number[] = [], remap = new Map<number, number>();
  const point = new Vector3();
  for (let i = start; i < start + count; i++) {
    const index = geometry.index?.getX(i) ?? i;
    if (!Number.isInteger(index) || index < 0 || index >= source.count) return;
    let target = remap.get(index);
    if (target === undefined) {
      target = positions.length / 3;
      remap.set(index, target);
      child.getVertexPosition(index, point);
      positions.push(compactNumber(point.x), compactNumber(point.y), compactNumber(point.z));
    }
    indices.push(target);
  }
  return { positions, indices, color, smooth, instances: [] as number[] };
}

function copyMesh(group: Object3D, remaining: typeof stageMeshLimits.scene, fallback: string) {
  const parts: StageMesh = [], reasons = new Set<string>();
  const inverse = group.matrixWorld.clone().invert(), instance = new Matrix4(), tint = new Color();
  const limit = stageMeshLimits.object, shared = new Map<string, StageMeshPart>();
  let triangles = 0, vertices = 0, instances = 0, bytes = 2;
  group.traverseVisible(child => {
    if (!(child instanceof Mesh)) return;
    const geometry = child.geometry, source = geometry.getAttribute("position");
    const length = geometry.index?.count ?? source?.count;
    if (!source || source.itemSize < 3 || !length) { reasons.add("网格为空"); return; }
    const local = new Matrix4().multiplyMatrices(inverse, child.matrixWorld);
    const batch = child instanceof InstancedMesh ? child : undefined;
    const materials = Array.isArray(child.material) ? child.material : undefined;
    const ranges = materials && geometry.groups.length ? geometry.groups : [{ start: 0, count: length, materialIndex: 0 }];
    const draw = geometry.drawRange;
    const deformed = child instanceof SkinnedMesh || child.morphTargetInfluences?.some((value: number) => value !== 0);
    if (deformed) reasons.add("形变固定为首帧");
    if (batch?.morphTexture) reasons.add("实例形变使用基础形状");
    for (const range of ranges) {
      const material = materials ? materials[range.materialIndex ?? 0] : child.material;
      if (material && (!material.visible || material.transparent && material.opacity === 0)) continue;
      const start = Math.max(range.start, draw.start);
      const count = Math.min(length, range.start + range.count, draw.start + draw.count) - start;
      if (count <= 0) continue;
      if (!Number.isInteger(start) || start < 0 || !Number.isInteger(count) || count % 3) { reasons.add("绘制范围无效"); continue; }
      const smooth = !!geometry.index && !material?.flatShading;
      const base = material?.color ?? new Color(fallback);
      for (let i = 0; i < (batch?.count ?? 1); i++) {
        if (instances >= Math.min(limit.instances, remaining.instances) || triangles + count / 3 > Math.min(limit.triangles, remaining.triangles)) {
          reasons.add("三角面或实例超限");
          break;
        }
        if (batch) { batch.getMatrixAt(i, instance); instance.premultiply(local); }
        else instance.copy(local);
        if (instance.determinant() === 0) continue;
        if (batch?.instanceColor) { batch.getColorAt(i, tint); tint.multiply(base); }
        else tint.copy(base);
        const color = "#" + tint.getHexString();
        const key = [deformed ? child.uuid : geometry.uuid, start, count, color, smooth].join("/");
        const cached = shared.get(key);
        if (!cached && parts.length >= limit.parts) { reasons.add("网格组超限"); break; }
        const part = cached ?? copyPart(child, start, count, color, smooth);
        if (!part) { reasons.add("索引无效"); break; }
        if (vertices + part.positions.length / 3 > Math.min(limit.vertices, remaining.vertices)) { reasons.add("顶点超限"); break; }
        const m = instance.elements;
        const row = [m[0],m[4],m[8],m[12], m[1],m[5],m[9],m[13], m[2],m[6],m[10],m[14]].map(compactNumber);
        part.instances!.push(...row);
        const extra = cached ? JSON.stringify(row).length - 1 : JSON.stringify(part).length + Number(parts.length > 0);
        if (bytes + extra > remaining.bytes) {
          part.instances!.length -= 12;
          reasons.add("网格数据超过 28 MB");
          break;
        }
        if (!cached) { shared.set(key, part); parts.push(part); }
        instances++;
        vertices += part.positions.length / 3;
        triangles += count / 3;
        bytes += extra;
      }
    }
  });
  if (parts.length && !isStageMesh(parts)) return { parts: [], reason: "网格坐标无效或超限" };
  if (parts.length) {
    remaining.triangles -= triangles;
    remaining.vertices -= vertices;
    remaining.instances -= instances;
    remaining.bytes -= bytes;
  }
  return { parts, reason: [...reasons].join("、") || (parts.length ? "" : "没有可用网格") };
}

type TransferKey = { time: number; rotation: Vector3Value; position?: Vector3Value; scale?: Vector3Value };
type TransferTrack = { objectId: string; joint?: string; frames: TransferKey[] };

function cameraView(view: EditorView) {
  const fov = view.fov ?? 45;
  if (!Number.isFinite(fov) || fov < 10 || fov > 120) throw new Error("请选择视角在 10° 至 120° 之间的机位");
  return { camera: { position: vector(view.position), fov, near: .05, far: 10000 }, controls: { target: vector(view.target) } };
}

export function createBlenderFrame(objects: SceneObject[], getGroup: (id: string) => Object3D | undefined, view: EditorView, cameraName: string, ground = false) {
  const visible = objects.filter(object => object.visible);
  if (!visible.length) throw new Error("请先添加或显示要复制的人物和布景");
  if (visible.length > 200) throw new Error("Blender 预演最多容纳 200 个物体，请先隐藏不需要的物体");
  const remaining = { ...stageMeshLimits.scene }, warnings: string[] = [];
  let boxes = 0, actors = 0;
  // 优先保留机位前方、距离近的布景。复制后恢复文档顺序，动画和人物绑定仍与原对象一一对应。
  const eye = new Vector3().copy(view.position), forward = new Vector3().copy(view.target).sub(eye).normalize();
  const ordered = visible.map((object, index) => {
    const group = getGroup(object.id);
    if (!group?.children.length) throw new Error(`「${object.name}」尚未载入，暂时无法复制`);
    group.updateWorldMatrix(true, true);
    const offset = new Vector3().setFromMatrixPosition(group.matrixWorld).sub(eye);
    return { object, group, index, priority: offset.length() * (offset.dot(forward) < 0 ? 10 : 1) };
  }).sort((a, b) => a.priority - b.priority);
  const transferred = ordered.map(({ object, group }) => {
    const position = new Vector3(), scale = new Vector3(), q = new Quaternion();
    group.matrixWorld.decompose(position, q, scale);
    const { x, y, z } = vector(new Euler().setFromQuaternion(q));
    const size = vector(scale);
    const transform = { rotation: { rotationX: x, rotationY: y, rotationZ: z }, scale: { scaleX: size.x, scaleY: size.y, scaleZ: size.z } };
    const material = { type: "standard", color: object.color, roughness: .8 };
    const common = { threeJsonId: object.id.length <= 100 ? object.id : crypto.randomUUID(), name: object.name.slice(0, 100), material };
    const kind = getAssetItemType(object.asset);
    if (isPersonShape(object) || kind === "人物") {
      actors++;
      const pose = actorPose(group, position, object.asset.shape);
      return { ...common, ...transform, stageRole: "character", objType: "mannequin", geometry: {}, position: vector(position), pose };
    }
    const stageRole = isCastAsset(object.asset) ? "character" : ["建筑", "构件", "植物", "岩石"].includes(kind) ? "environment" : "prop";
    if (stageRole === "character") actors++;
    const mesh = copyMesh(group, remaining, object.color);
    if (mesh.parts.length) {
      if (mesh.reason) warnings.push(`「${common.name}」部分细节已简化（${mesh.reason}）`);
      return { ...common, ...transform, stageRole, objType: "mesh", geometry: {}, position: vector(position),
        meshParts: mesh.parts, material: { ...material, color: "#ffffff" } };
    }
    const bounds = new Box3().setFromObject(group);
    if (bounds.isEmpty()) throw new Error(`无法确定「${object.name}」的尺寸，请先隐藏该物体`);
    const extent = vector(bounds.getSize(new Vector3()));
    boxes++;
    warnings.push(`「${common.name}」已简化为静态方盒（${mesh.reason}）`);
    return { ...common, stageRole, objType: "box", position: vector(bounds.getCenter(position)),
      geometry: { width: Math.max(.001, extent.x), height: Math.max(.001, extent.y), depth: Math.max(.001, extent.z) } };
  });
  const objectList = Array<typeof transferred[number]>(ordered.length);
  ordered.forEach(({ index }, i) => { objectList[index] = transferred[i]!; });
  const { camera, controls } = cameraView(view);
  const cast = visible.flatMap((source, index) => {
    const target = objectList[index]!;
    return target.stageRole === "character" && source.actorBinding
      ? [{ id: target.threeJsonId, reference: { ...source.actorBinding } }] : [];
  });
  const sceneConfig = { scene: { background: "#e8edef" }, camera, controls, lights: [
    { type: "ambient", color: "#ffffff", intensity: 1.2 },
    { type: "directional", color: "#ffffff", intensity: 2, position: { x: 5, y: 8, z: 4 } },
  ] };
  const plan = { id: crypto.randomUUID(), name: cameraName.slice(0, 80) || "当前取景", duration: 3, tracks: [] as TransferTrack[],
    cameraFrames: [{ time: 0, view: { camera, controls }, easing: "linear" }] };
  const studio = { ground, clayEnvironment: true, lighting: "soft", renderer: "eevee" };
  const modelSnapshot = { version: 2, revision: 0, scene: { version: "next", sceneConfig, studio, objectList }, plans: [plan] };
  return { modelSnapshot, selectedPlanId: plan.id, actors, boxes, cast, wholeShot: false,
    triangles: stageMeshLimits.scene.triangles - remaining.triangles, warnings };
}

export type BlenderFrame = ReturnType<typeof createBlenderFrame> & { width: number; height: number; mist: boolean; cameraTimes?: number[] };

// 在容量内保留手动标记时刻，其余样本仍按原采样率补齐。
function sampleTimes(times: number[], anchors: number[], limit: number) {
  if (!anchors.length) return times.length <= limit ? times : Array.from({ length: limit }, (_, i) => times[Math.round(i * (times.length - 1) / (limit - 1))]!);
  const required = [...new Set([times[0]!, ...anchors, times.at(-1)!])].sort((a, b) => a - b);
  const pool = required.length >= limit ? required : times.filter(time => !required.includes(time));
  const count = Math.min(pool.length, required.length >= limit ? limit : limit - required.length);
  const selected = Array.from({ length: count }, (_, i) => pool[count === 1 ? Math.floor(pool.length / 2) : Math.round(i * (pool.length - 1) / (count - 1))]!);
  return required.length >= limit ? selected : [...required, ...selected].sort((a, b) => a - b);
}

// 一条连续运镜对应一个机位和一个剪辑段，避免旧版导入逻辑把每个取样点当作独立机位。
export function blenderSnapshot(frame: BlenderFrame) {
  const snapshot = frame.modelSnapshot;
  if (!frame.wholeShot) return snapshot;
  const plan = snapshot.plans[0]!, frames = plan.cameraFrames;
  const times = new Set(sampleTimes(frames.map(key => key.time), frame.cameraTimes ?? [], 60));
  const keyframes = frames.filter(key => times.has(key.time));
  const cameraId = crypto.randomUUID();
  const state = {
    version: 1, cameras: [{ id: cameraId, name: plan.name, view: frames[0]!.view, keyframes }],
    shots: [{ id: crypto.randomUUID(), cameraId, start: 0 }], paths: [], actions: [], cameraEdited: true,
  };
  return { ...snapshot, previsByPlan: { [plan.id]: state } };
}

// 只在首帧复制网格。后续取样使用实际演绎人偶，动画与手工编辑共用同一套 Blender 预演轨道。
export async function animateBlenderFrame(
  frame: BlenderFrame, objects: SceneObject[], getGroup: (id: string) => Object3D | undefined,
  duration: number, sample: (seconds: number) => EditorView, anchors: number[] = [],
) {
  const plan = frame.modelSnapshot.plans[0]!;
  const visible = objects.filter(object => object.visible);
  const tracks = new Map<string, TransferTrack>();
  const keys = Math.min(119, Math.ceil(duration * 12));
  function append(id: string, key: TransferKey, joint?: string) {
    const name = JSON.stringify([id, joint]);
    let track = tracks.get(name);
    if (!track) { track = { objectId: id, joint, frames: [] }; tracks.set(name, track); }
    track.frames.push(key);
  }
  plan.duration = duration;
  plan.cameraFrames = [];
  const regular = Array.from({ length: keys + 1 }, (_, i) => i === keys ? duration : duration * i / keys);
  const marked = [...anchors, ...(frame.cameraTimes ?? [])];
  const times = sampleTimes(regular, marked, 120);
  if (marked.some(time => !times.includes(time))) frame.warnings.push("走位和取景时刻超过 120 帧，已按时间抽样");
  frame.cameraTimes = frame.cameraTimes?.filter(time => times.includes(time));
  if ((frame.cameraTimes?.length ?? 0) > 60) frame.warnings.push("取景中心超过 60 帧，机位编辑器将按时间抽样");
  for (const [i, time] of times.entries()) {
    if (i && i % 8 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    const view = cameraView(sample(time));
    plan.cameraFrames.push({ time, view, easing: "linear" });
    frame.modelSnapshot.scene.objectList.forEach((target, index) => {
      // 包围盒已烘焙到世界空间，不能再套用原模型的缩放和旋转。
      if (target.objType === "box") return;
      const source = visible[index]!, group = getGroup(source.id);
      if (!group) throw new Error("场景模型已变化，请重新复制");
      group.updateWorldMatrix(true, false);
      const position = new Vector3(), scale = new Vector3(), q = new Quaternion();
      group.matrixWorld.decompose(position, q, scale);
      if (target.objType === "mannequin") {
        const pose = actorPose(group, position, source.asset.shape);
        for (const [joint, rotation] of Object.entries(pose ?? {})) append(target.threeJsonId, { time, rotation }, joint);
      }
      append(target.threeJsonId, { time, position: vector(position), rotation: vector(new Euler().setFromQuaternion(q)), scale: vector(scale) });
    });
  }
  const changed = (a?: Vector3Value, b?: Vector3Value) => a && b && Math.max(Math.abs(a.x-b.x), Math.abs(a.y-b.y), Math.abs(a.z-b.z)) > .00001;
  for (const track of tracks.values()) {
    const first = track.frames[0]!;
    if (track.frames.length !== times.length) throw new Error("人物骨架在镜头中发生变化，请分段复制");
    if (track.frames.some(key => changed(first.position, key.position) || changed(first.rotation, key.rotation) || changed(first.scale, key.scale))) plan.tracks.push(track);
  }
  if (plan.tracks.length > 200) throw new Error("动作轨道超过 200 条，请隐藏次要演员后重试");
  const limit = Math.floor(12000 / plan.tracks.length);
  if (times.length > limit) {
    const keep = new Set(sampleTimes(times, anchors.filter(time => times.includes(time)), limit));
    if (anchors.some(time => !keep.has(time))) frame.warnings.push("整镜动作超过总帧数限制，已减少走位采样");
    for (const track of plan.tracks) track.frames = track.frames.filter(key => keep.has(key.time));
  }
  frame.wholeShot = true;
  return frame;
}
