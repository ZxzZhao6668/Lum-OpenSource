import { isStageMesh, type StageMesh } from "@lum/node-shared/stageMesh";
import { Box3, Euler, InstancedMesh, Matrix4, Mesh, Quaternion, SkinnedMesh, Vector3, type Object3D } from "three";
import { getAssetItemType } from "./assetMetadata";
import type { EditorView, SceneObject, Vector3Value } from "./sceneDocument";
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

// 只复制画面中已经载入的静态几何和底色，不读取引用路径、纹理或脚本。
function copyMesh(group: Object3D, remaining: number, color: string) {
  const parts: StageMesh = [];
  const inverse = group.matrixWorld.clone().invert(), point = new Vector3();
  let triangles = 0, vertices = 0, unsupported = false;
  group.traverseVisible(child => {
    if (unsupported || !(child instanceof Mesh)) return;
    const geometry = child.geometry;
    const source = geometry.getAttribute("position"), count = geometry.index?.count ?? source?.count;
    if (child instanceof InstancedMesh || child instanceof SkinnedMesh || !source || !count || count % 3
      || (triangles += count / 3) > Math.min(20000, remaining) || (vertices += source.count) > 60000 || parts.length >= 64) {
      unsupported = true;
      return;
    }
    const local = new Matrix4().multiplyMatrices(inverse, child.matrixWorld);
    const positions: number[] = [];
    for (let index = 0; index < source.count; index++) {
      point.fromBufferAttribute(source, index).applyMatrix4(local);
      positions.push(point.x, point.y, point.z);
    }
    const indices = Array.from({ length: count }, (_, index) => geometry.index?.getX(index) ?? index);
    if (local.determinant() < 0) for (let i = 0; i < count; i += 3) [indices[i], indices[i + 1]] = [indices[i + 1]!, indices[i]!];
    const material = Array.isArray(child.material) ? child.material[0] : child.material;
    parts.push({ positions, indices, color: material?.color ? "#" + material.color.getHexString() : color });
  });
  return !unsupported && isStageMesh(parts) ? { parts, triangles, vertices } : undefined;
}

type TransferKey = { time: number; rotation: Vector3Value; position?: Vector3Value; scale?: Vector3Value };
type TransferTrack = { objectId: string; joint?: string; frames: TransferKey[] };

function cameraView(view: EditorView) {
  const fov = view.fov ?? 45;
  if (!Number.isFinite(fov) || fov < 10 || fov > 120) throw new Error("请选择视角在 10° 至 120° 之间的机位");
  return { camera: { position: vector(view.position), fov, near: .05, far: 10000 }, controls: { target: vector(view.target) } };
}

export function createBlenderFrame(objects: SceneObject[], getGroup: (id: string) => Object3D | undefined, view: EditorView, cameraName: string) {
  const visible = objects.filter(object => object.visible);
  if (!visible.length) throw new Error("请先添加或显示要复制的人物和布景");
  if (visible.length > 200) throw new Error("Blender 预演最多容纳 200 个物体，请先隐藏不需要的物体");
  let remaining = 80000, remainingVertices = 240000, boxes = 0, actors = 0;
  const objectList = visible.map(object => {
    const group = getGroup(object.id);
    if (!group?.children.length) throw new Error(`「${object.name}」尚未载入，暂时无法复制`);
    group.updateWorldMatrix(true, true);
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
    const stageRole = ["建筑", "构件", "植物", "岩石"].includes(kind) ? "environment" : "prop";
    const mesh = copyMesh(group, remaining, object.color);
    if (mesh && mesh.vertices <= remainingVertices) {
      remaining -= mesh.triangles;
      remainingVertices -= mesh.vertices;
      return { ...common, ...transform, stageRole, objType: "mesh", geometry: {}, position: vector(position),
        meshParts: mesh.parts, material: { ...material, color: "#ffffff" } };
    }
    const bounds = new Box3().setFromObject(group);
    if (bounds.isEmpty()) throw new Error(`无法确定「${object.name}」的尺寸，请先隐藏该物体`);
    const extent = vector(bounds.getSize(new Vector3()));
    boxes++;
    return { ...common, stageRole, objType: "box", position: vector(bounds.getCenter(position)),
      geometry: { width: Math.max(.001, extent.x), height: Math.max(.001, extent.y), depth: Math.max(.001, extent.z) } };
  });
  const { camera, controls } = cameraView(view);
  const cast = visible.flatMap((source, index) => {
    const target = objectList[index]!;
    return target.objType === "mannequin" && source.actorBinding
      ? [{ id: target.threeJsonId, reference: { ...source.actorBinding } }] : [];
  });
  const sceneConfig = { scene: { background: "#e8edef" }, camera, controls, lights: [
    { type: "ambient", color: "#ffffff", intensity: 1.2 },
    { type: "directional", color: "#ffffff", intensity: 2, position: { x: 5, y: 8, z: 4 } },
  ] };
  const plan = { id: crypto.randomUUID(), name: cameraName.slice(0, 80) || "当前取景", duration: 3, tracks: [] as TransferTrack[],
    cameraFrames: [{ time: 0, view: { camera, controls }, easing: "linear" }] };
  const modelSnapshot = { version: 2, revision: 0, scene: { version: "next", sceneConfig, objectList }, plans: [plan] };
  return { modelSnapshot, selectedPlanId: plan.id, actors, boxes, cast, wholeShot: false };
}

export type BlenderFrame = ReturnType<typeof createBlenderFrame> & { width: number; height: number };

// 一条连续运镜对应一个机位和一个剪辑段，避免旧版导入逻辑把每个取样点当作独立机位。
export function blenderSnapshot(frame: BlenderFrame) {
  const snapshot = frame.modelSnapshot;
  if (!frame.wholeShot) return snapshot;
  const plan = snapshot.plans[0]!, frames = plan.cameraFrames;
  const count = Math.min(60, frames.length);
  const keyframes = Array.from({ length: count }, (_, i) => frames[Math.round(i * (frames.length - 1) / (count - 1))]!);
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
  duration: number, sample: (seconds: number) => EditorView,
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
  for (let i = 0; i <= keys; i++) {
    if (i && i % 8 === 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
    const time = i === keys ? duration : duration * i / keys;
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
    if (track.frames.length !== keys + 1) throw new Error("人物骨架在镜头中发生变化，请分段复制");
    if (track.frames.some(key => changed(first.position, key.position) || changed(first.rotation, key.rotation) || changed(first.scale, key.scale))) plan.tracks.push(track);
  }
  if (plan.tracks.length > 200) throw new Error("动作轨道超过 200 条，请隐藏次要演员后重试");
  const limit = Math.floor(12000 / plan.tracks.length);
  if (keys + 1 > limit) for (const track of plan.tracks) {
    track.frames = Array.from({ length: limit }, (_, index) => track.frames[Math.round(index * keys / (limit - 1))]!);
  }
  frame.wholeShot = true;
  return frame;
}
