import { z } from "@lum/nodes-scaffold/runtime";
import { normalizeDirecting } from "@lum/node-shared/sceneDirector";
import { Euler, MathUtils, Quaternion, Vector3 } from "three";
import { builtinAssets } from "./assetLibrary";
import { createSceneDocument, createSceneObject, isCastAsset, isPerson, nextActorColor, type SceneDocument, type SceneObject, type Vector3Value } from "./sceneDocument";
import { actorBindingSchema, parseSceneDocument } from "./sceneValidation";
import { buildSetTemplate, matchSetTemplate } from "./setTemplates";
import { applyTakeAngle, applyTakeMove, describeCameraAngle, filmFormatKeys, filmFormats, getFilmFrameHeight, getProgramSegments, sampleCameraTake, sampleSceneCamera, toFraming, type CameraTake, type SceneCamera } from "./cameraDocument";
import { createTerrain } from "./terrainModel";
import { getSceneTime } from "./worldTime";
import { describeMovement } from "./shotList";
import { getSceneLife } from "./lifeDocument";
import { capsuleGesture, capsuleTransition, type CapsuleGesture, type CapsuleState } from "./capsulePoses";
import type { PerformanceTrack, PerformancePoint } from "./performanceDocument";
import { getPerformanceClipSourceTime, transformTimes, type PerformanceClip } from "./performanceClips";
import { faceRotation, measureAssetFootprint } from "./setDressing";
import { findMotionPreset } from "./motionPresets";
import { getCharacterAnimation } from "./characterAnimations";
import { natureAssets } from "./natureCatalog";
import type { SkeletalMotion } from "./skeletalMotion";

const identifier = z.string().trim().min(1).max(160);
const fileId = identifier.regex(/^[a-zA-Z0-9_-]+$/);
export const scriptSourceSchema = z.strictObject({
  id: fileId, nodeId: fileId, canvasPath: z.string().min(1), shotIds: z.array(identifier).min(1).max(120),
});
type Link = z.infer<typeof scriptSourceSchema>;
const point = z.strictObject({ x: z.number().min(0).max(100), y: z.number().min(0).max(100) });
const personSchema = z.strictObject({
  id: identifier, name: identifier, assetId: identifier.optional(), points: z.array(point).min(2).max(64),
  facing: z.string(), look: point.optional(),
});
const timedPoint = point.extend({ time: z.number().min(0).max(86400) });
const directorPoint = timedPoint.extend({
  scale: z.number().min(3).max(100), depth: z.number().min(0).max(100), facing: z.number().min(-360).max(360),
  pose: z.string().max(160), action: z.string().max(2000), hidden: z.boolean(), joints: z.array(point).length(13).optional(),
});
const directorPerson = personSchema.extend({
  form: z.enum(["human", "nonhuman"]), points: z.array(directorPoint).min(1).max(64),
});
type DirectorPerson = z.infer<typeof directorPerson>;
const shotSchema = z.strictObject({
  shotId: identifier, duration: z.number().min(.2).max(86400), size: z.string(), lens: z.string(), camera: z.string(),
  side: z.enum(["north", "south", "east", "west"]), focus: z.string(), sceneId: identifier, scene: z.string(),
  environment: z.string(), description: z.string(), action: z.string(), note: z.string(),
  beats: z.array(z.strictObject({ from: z.number(), to: z.number(), acting: z.string(), camera: z.string() })).max(120),
  centers: z.array(timedPoint).max(64).optional(),
  people: z.array(z.union([directorPerson, personSchema])).max(240),
}).superRefine((shot, context) => {
  const ordered = (keys: { time: number }[]) => keys.every(({ time }, i) => time <= shot.duration && (!i || time > keys[i - 1]!.time));
  if (shot.centers && !ordered(shot.centers) || shot.people.some(person => "form" in person ? !shot.centers || !ordered(person.points) : !!shot.centers)) {
    context.addIssue({ code: "custom", message: "原图调度关键帧须按时间递增且在本镜时长内" });
  }
});
const planSchema = z.strictObject({ ratio: z.string(), shots: z.array(shotSchema).min(1).max(120) });
type Shot = z.infer<typeof shotSchema>;
type Person = Shot["people"][number];
type Stage = { x: number; z: number; width: number; depth: number };
const scriptSchema = z.object({
  lumShots: z.literal(1), previsNodeId: z.string().optional(),
  shots: z.array(z.object({ id: identifier, duration: z.number() })),
  blocking: z.object({ shots: z.record(z.string(), z.object({ directing: z.unknown().optional() })) }).optional(),
  assets: z.array(z.object({ id: identifier, kind: z.string(), name: z.string(), image: z.object({ path: z.string(), mimeType: z.string() }).nullable() })),
});
const bindingId = (link: Link, id: string) => "script:" + link.id + ":" + id;
const directedBindingId = (link: Link, shotId: string, actorId: string) => "directing:" + link.id + ":" + shotId + ":" + actorId;

// 脚本里实际采用的工作区图片才可用作绑定，计划和场景文件均不能自行指定图片路径。
export function scriptCharacters(value: unknown, link: Link) {
  const script = scriptSchema.parse(value);
  if (new Set(script.assets.map(a => a.id)).size !== script.assets.length) throw new Error("脚本资产 ID 重复，请检查角色表");
  const catalog = script.assets.flatMap(asset => {
    if (asset.kind !== "character" || !asset.image) return [];
    const parsed = actorBindingSchema.safeParse({ id: bindingId(link, asset.id), name: asset.name, ...asset.image });
    return parsed.success ? [parsed.data] : [];
  });
  // 角色表后来换图时，只认脚本走位记录里明确保存的原版本。跨节点计划不能指定文件。
  const paths = new Set(catalog.map(item => item.path));
  for (const shotId of link.shotIds) {
    const plan = normalizeDirecting(script.blocking?.shots[shotId]?.directing);
    for (const actor of plan?.actors ?? []) {
      if (!actor.image || paths.has(actor.image.path)) continue;
      const parsed = actorBindingSchema.safeParse({ id: directedBindingId(link, shotId, actor.id), name: actor.name, ...actor.image });
      if (parsed.success) catalog.push(parsed.data);
    }
  }
  return catalog;
}

function position(stage: Stage, p: z.infer<typeof point>): Vector3Value {
  return { x: stage.x + (p.x - 50) * stage.width / 100, y: .04, z: stage.z + (p.y - 50) * stage.depth / 100 };
}
const sides = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] } as const;
function movement(text: string): Parameters<typeof applyTakeMove>[1] | undefined {
  return /环绕|环拍/.test(text) ? "orbitRight" : /左移|向左平移/.test(text) ? "truckLeft" : /右移|横移|平移/.test(text) ? "truckRight" :
    /摇左|左摇/.test(text) ? "panLeft" : /摇右|右摇|摇镜/.test(text) ? "panRight" : /升起|上升/.test(text) ? "craneUp" :
    /下降/.test(text) ? "craneDown" : /变焦/.test(text) ? "zoomIn" : /拉远|后拉|拉镜/.test(text) ? "pull" : /推/.test(text) ? "push" : undefined;
}
function animateCamera(take: CameraTake, shot: Shot, text: string): CameraTake {
  if (shot.beats.length < 2 || !shot.beats.some(beat => movement(beat.camera))) {
    const move = movement(text);
    return move ? applyTakeMove(take, move, () => crypto.randomUUID()) : take;
  }
  // 每段从上一段的实际落幅继续。没有运镜要求的区间停在原位，保留脚本切点。
  const samples = [{ at: 0, frame: take.frame }];
  for (const beat of shot.beats) {
    const last = samples.at(-1)!;
    const from = Math.max(last.at, beat.from / shot.duration), to = Math.min(1, beat.to / shot.duration);
    if (to <= from + .000001) continue;
    if (from > last.at) samples.push({ at: from, frame: last.frame });
    const move = movement(beat.camera);
    if (!move) { samples.push({ at: to, frame: last.frame }); continue; }
    const part = applyTakeMove({ frame: last.frame }, move, () => crypto.randomUUID());
    for (let step = 1; step <= 8; step++) {
      const at = step === 8 ? to : from + (to - from) * step / 8;
      const frame = toFraming(sampleCameraTake(part, step / 8));
      samples.push({ at, frame });
    }
  }
  if (samples.at(-1)!.at < 1) samples.push({ at: 1, frame: samples.at(-1)!.frame });
  return { ...take, samples };
}
function framing(shot: Shot, stage: Stage, aspect: number, actors: Map<string, SceneObject>) {
  const focus = shot.people.find(p => p.id === shot.focus) ?? shot.people[0];
  const targets = (focus && (shot.focus || /近景|特写/.test(shot.size)) ? [focus] : shot.people).map(p => position(stage, p.points[0]!));
  if (!targets.length) targets.push(position(stage, { x: 50, y: 50 }));
  const mean = (axis: "x" | "z") => targets.reduce((sum, p) => sum + p[axis], 0) / targets.length;
  const [dx, dz] = sides[shot.side];
  const height = /大特写/.test(shot.size) ? .32 : /特写/.test(shot.size) ? .52 : /中近景/.test(shot.size) ? 1 :
    /近景/.test(shot.size) ? .78 : /远景/.test(shot.size) ? 4.6 : /全景/.test(shot.size) ? 2.35 : 1.48;
  const focalLength = Math.min(200, Math.max(12, Number(shot.lens.match(/(\d{1,3})\s*(?:mm|毫米|$)/i)?.[1]) || (height < 1 ? 65 : height > 2 ? 28 : 40)));
  const target = { x: mean("x"), y: height < 1 ? 1.5 : height < 2 ? 1.25 : .96, z: mean("z") };
  const span = Math.max(...targets.map(p => Math.abs((p.x - target.x) * dz - (p.z - target.z) * dx)));
  const distance = Math.max(height, (2 * span + .46) / aspect) * focalLength / getFilmFrameHeight(aspect);
  let take: CameraTake = { frame: { target, position: { x: target.x + dx * distance, y: target.y + .08, z: target.z + dz * distance }, focalLength } };
  const text = [shot.camera, shot.lens, ...shot.beats.map(b => b.camera)].join(" ");
  const angle = /顶拍|鸟瞰/.test(text) ? "overhead" : /俯/.test(text) ? "high" : /仰/.test(text) ? "low" : /荷兰|倾斜/.test(text) ? "dutch" : undefined;
  if (angle) take = applyTakeAngle(take, angle);
  take = animateCamera(take, shot, text);
  if (/手持/.test(text)) take.shake = .15;
  if (focus && /跟随|跟拍|跟移/.test(text)) take.track = { mode: "follow", objectId: actors.get(focus.assetId || focus.id)!.id, point: { x: 0, y: target.y, z: 0 } };
  return take;
}

function performance(text: string, duration: number) {
  const state: CapsuleState = /坐下|坐着|落座/.test(text) ? "sit" : /蹲/.test(text) ? "crouch" : /跪/.test(text) ? "kneel" : /躺|倒地/.test(text) ? "lie" : undefined;
  if (state) return capsuleTransition(undefined, state, duration);
  const gesture: CapsuleGesture | undefined = /点头|颔首/.test(text) ? "nod" : /摇头/.test(text) ? "shake" : /鞠躬|行礼/.test(text) ? "bow" :
    /跳起|跃起/.test(text) ? "jump" : /前倾|探身|伸手|指向/.test(text) ? "lean" : /说|问|答|喊|开口/.test(text) ? "talk" : undefined;
  return gesture && capsuleGesture(undefined, gesture, duration);
}
const clipFields = (start: number, duration: number, name: string) => ({
  id: crypto.randomUUID(), name, start, sourceDuration: duration, sourceIn: 0, sourceOut: duration, rate: 1,
});
// ACT: 单张图片没有真实相机外参。假设平地、画面下方 3/4 处可容纳约 4 米画高，
// 按焦距和画幅将脚底射线投到地面，手工远近值只微调落点，避免脚底悬空。
function imageProjection(shot: Shot, stage: Stage, aspect: number) {
  const focalLength = MathUtils.clamp(Number(shot.lens.match(/(\d{1,3})\s*(?:mm|毫米|$)/i)?.[1]) || 35, 12, 200);
  const tangent = getFilmFrameHeight(aspect) / focalLength;
  const pitch = Math.atan(.8 * tangent), up = Math.cos(pitch), down = Math.sin(pitch);
  const distance = 4 / tangent;
  const eye = { x: stage.x, y: .04 + down * distance + up, z: stage.z + up * distance - down };
  function ray(x: number, y: number) {
    const offset = (.5 - y / 100) * tangent;
    return new Vector3((x / 100 - .5) * tangent * aspect, offset * up - down, -up - offset * down);
  }
  function project(key: z.infer<typeof directorPoint>) {
    const direction = ray(key.x, key.y + (100 - key.y - key.depth) * .12);
    const depth = (eye.y - .04) / -direction.y;
    const at = direction.multiplyScalar(depth).add(eye);
    const height = key.scale / 100 * tangent * depth;
    return { at, height };
  }
  function frame(x: number, y: number) {
    const { x: tx, y: ty, z: tz } = ray(x, y).multiplyScalar(distance).add(eye);
    return { position: eye, target: { x: tx, y: ty, z: tz }, focalLength };
  }
  const samples = shot.centers!.map(key => ({ at: key.time / shot.duration, frame: frame(key.x, key.y) }));
  const initial = samples[0]?.frame ?? frame(50, 50);
  const take: CameraTake = { frame: initial };
  if (!samples.length) return { project, take: animateCamera(take, shot, shot.camera) };
  if (samples[0]!.at > 0) samples.unshift({ at: 0, frame: initial });
  if (samples.at(-1)!.at < 1) samples.push({ at: 1, frame: samples.at(-1)!.frame });
  take.samples = samples;
  return { project, take };
}

// ACT: 自定义人体以图中骨段的相对角度驱动正面平面上的关节。保留内置骨长，不反推不可见的关节纵深。
function poseFrame(joints: z.infer<typeof point>[], time: number): SkeletalMotion["keyframes"][number] {
  const angle = (a: number, b: number) => MathUtils.radToDeg(Math.atan2(joints[a]!.x - joints[b]!.x, joints[b]!.y - joints[a]!.y));
  const turn = (degrees: number): PerformancePoint => [0, 0, MathUtils.euclideanModulo(degrees + 180, 360) - 180];
  const spine = angle(1, 8);
  return { time, hipsOffset: [0, MathUtils.clamp((53 - joints[8]!.y) * .0175, -.7, .8), 0], rotations: {
    spine: turn(spine), head: turn(angle(0, 1) - spine),
    leftUpperArm: turn(angle(2, 3) - spine), leftForeArm: turn(angle(3, 4) - angle(2, 3)),
    rightUpperArm: turn(angle(5, 6) - spine), rightForeArm: turn(angle(6, 7) - angle(5, 6)),
    leftThigh: turn(angle(8, 9)), leftShin: turn(angle(9, 10) - angle(8, 9)),
    rightThigh: turn(angle(8, 11)), rightShin: turn(angle(11, 12) - angle(8, 11)),
  } };
}
function directedPose(text: string, duration: number, key: z.infer<typeof directorPoint>, next: z.infer<typeof directorPoint>) {
  if ((key.pose === "自定义" || next.pose === "自定义") && key.joints && next.joints) {
    return { motion: { keyframes: [poseFrame(key.joints, 0), poseFrame(next.joints, Math.min(duration, 300))] } };
  }
  const preset = findMotionPreset(/挥击/.test(text) ? "出拳" : text);
  if (preset) return { motion: preset.build(Math.min(duration, 299)) };
  const id = /奔跑|跑动|冲刺/.test(text) ? "cc0Run" : /走路|行走|步行/.test(text) ? "cc0Walk" :
    /蹲/.test(text) ? "cc0CrouchIdle" : /坐/.test(text) ? "cc0SitIdle" : /说话|交谈/.test(text) ? "cc0Talk" : "";
  const animation = id && getCharacterAnimation(id);
  if (!animation) return /跳|跃/.test(text) ? { motion: capsuleGesture(undefined, "jump", Math.min(duration, 299)) } : {};
  const rate = MathUtils.clamp(animation.duration / duration, .1, 8);
  return { animation: id, sourceDuration: animation.duration, sourceOut: Math.min(animation.duration, duration * rate), rate };
}

function directedClips(person: DirectorPerson, actor: SceneObject, projection: ReturnType<typeof imageProjection>, start: number, duration: number) {
  const footprint = measureAssetFootprint(actor.asset);
  if (!footprint) throw new Error("无法测量调度替身：" + person.name);
  const keys = [...person.points];
  if (keys[0]!.time > 0) keys.unshift({ ...keys[0]!, hidden: true, time: 0 });
  if (keys.at(-1)!.time < duration) keys.push({ ...keys.at(-1)!, time: duration });
  const clips: PerformanceClip[] = [];
  const frames: Extract<PerformanceClip, { kind: "transform" }>["keyframes"] = [];
  for (const [index, key] of keys.entries()) {
    const { at, height } = projection.project(key), angle = MathUtils.degToRad(key.facing);
    const yaw = faceRotation(footprint, { x: Math.cos(angle), z: Math.sin(angle) });
    const scale = height / footprint.height;
    const low = person.form === "nonhuman" && /伏地|倒地|趴/.test(key.pose);
    const delta: PerformancePoint = [at.x - actor.position.x, at.y - actor.position.y, at.z - actor.position.z];
    if (person.form === "nonhuman" && key.pose === "飞扑") delta[1] += height * .35;
    const previous = keys[index - 1];
    // 画外沿用旧走位表的地下隐藏约定。切换前保持原状态，避免在整个片段中缓慢沉入地面。
    if (previous && previous.hidden !== key.hidden) {
      frames.push({ time: key.time - Math.min(.001, (key.time - previous.time) / 2),
        position: [delta[0], previous.hidden ? -60 : delta[1], delta[2]], rotation: [0, yaw, 0], scale: [scale, low ? scale / 2 : scale, scale] });
    }
    frames.push({ time: key.time, position: [delta[0], key.hidden ? -60 : delta[1], delta[2]],
      rotation: [0, yaw, 0], scale: [scale, low ? scale / 2 : scale, scale] });
    const next = keys[index + 1];
    if (!next || key.hidden || next.time - key.time < .001) continue;
    const action = [key.pose, key.action].filter(Boolean).join(" ").trim() || "站立";
    const span = next.time - key.time;
    const pose = person.form === "human" ? directedPose(action, span, key, next) : {};
    clips.push({ ...clipFields(start + key.time, span, action.slice(0, 160)), kind: "pose", ...pose });
  }
  // 补首尾和出入画后可能超过单片段 64 个点，接缝共用同一个位置。
  for (let i = 0; i < frames.length - 1; i += 63) {
    const from = frames[i]!.time;
    const keyframes = frames.slice(i, i + 64).map(key => ({ ...key, time: key.time - from }));
    clips.push({ ...clipFields(start + from, keyframes.at(-1)!.time, (person.name + "走位").slice(0, 160)), kind: "transform", keyframes });
  }
  return clips;
}
// 俯视走位表的东、南分别对应场景 +X、+Z，演员零度面向 +Z。
const compassYaw = new Map([["东", 90], ["南", 0], ["西", -90], ["北", 180]]);
function routePoint(path: Vector3Value[], fraction: number) {
  const index = fraction * (path.length - 1);
  const i = Math.min(Math.floor(index), path.length - 2);
  return new Vector3().lerpVectors(path[i]!, path[i + 1]!, index - i);
}
function route(person: Person | undefined, actor: SceneObject, stage: Stage, shot: Shot, start: number): PerformanceClip {
  const path = person?.points.map(p => position(stage, p)) ?? [actor.position, actor.position];
  const look = person?.look && position(stage, person.look);
  const facing = person?.facing.trim() ?? "";
  const partner = shot.people.find(other => other !== person && other.id === facing)?.points.map(p => position(stage, p));
  const times = new Set(path.map((_, i) => i / (path.length - 1)));
  // 对手走动时看向其当时的位置。优先保留自己的全部走位点，再补对手的转折点。
  if (partner) for (let i = 1; i < partner.length - 1 && times.size < 64; i++) times.add(i / (partner.length - 1));
  const [dx, dz] = sides[shot.side];
  let yaw = compassYaw.get(facing) ?? MathUtils.radToDeg(Math.atan2(dx, dz));
  const keyframes = [...times].sort((a, b) => a - b).map((fraction, i) => {
    const p = partner ? routePoint(path, fraction) : path[i]!;
    const next = partner ? routePoint(partner, fraction) : look ?? (compassYaw.has(facing) ? undefined : path[i + 1]);
    // 抵达终点、连续停留或与目标重合时保持上一朝向，不在最后一段转向镜头。
    if (next && Math.hypot(next.x - p.x, next.z - p.z) > 1e-6) yaw = MathUtils.radToDeg(Math.atan2(next.x - p.x, next.z - p.z));
    const delta: PerformancePoint = [p.x - actor.position.x, person ? p.y - actor.position.y : -60, p.z - actor.position.z];
    return { time: shot.duration * fraction, position: delta, rotation: [0, yaw, 0] as PerformancePoint };
  });
  return { ...clipFields(start, shot.duration, person ? (person.name + "走位").slice(0, 160) : "画外"), kind: "transform", keyframes };
}

export async function buildScriptPrevis(plan: unknown, link: Link, script: unknown, signal: AbortSignal) {
  const source = scriptSchema.parse(script), { shots, ratio } = planSchema.parse(plan);
  const durations = new Map(source.shots.map(shot => [shot.id, shot.duration]));
  if (durations.size !== source.shots.length || shots.length !== link.shotIds.length || new Set(link.shotIds).size !== shots.length ||
    shots.some((shot, i) => shot.shotId !== link.shotIds[i] || shot.duration !== durations.get(shot.shotId))) throw new Error("镜头或时长已变化，请重新生成白模预演");
  const catalog = scriptCharacters(source, link);
  const scene = createSceneDocument();
  const format = filmFormatKeys.find(key => key === ratio) ?? "16:9";
  scene.film = { format };
  const stages = new Map<string, Stage>(), actors = new Map<string, SceneObject>();
  const projections = new Map<string, ReturnType<typeof imageProjection>>();
  // 同一资产跨镜复用。一个镜头内重复选用同一张角色图时，分别保留每个实例的动线。
  const identities = new Map<Person, string>(), rigged = new Set<string>();
  for (const shot of shots) {
    const used = new Set<string>();
    for (const person of shot.people) {
      const animal = "form" in person && person.form === "nonhuman";
      const key = (animal ? "nonhuman:" : "") + (person.assetId || person.id);
      const instance = used.has(key) && "form" in person ? JSON.stringify([key, person.id]) : key;
      used.add(key);
      identities.set(person, instance);
      if ("form" in person && !animal) rigged.add(instance);
    }
  }
  const stageCount = new Set(shots.map(shot => shot.sceneId)).size;
  const columns = Math.ceil(Math.sqrt(stageCount)), rows = Math.ceil(stageCount / columns);
  if (columns > 1) scene.terrain = { ...createTerrain(), size: 84 * columns };
  for (const shot of shots) {
    signal.throwIfAborted();
    if (!stages.has(shot.sceneId)) {
      const template = matchSetTemplate([shot.scene, shot.environment, shot.description].join("\n"));
      const stage = { x: (stages.size % columns - (columns - 1) / 2) * 84,
        z: (Math.floor(stages.size / columns) - (rows - 1) / 2) * 84, width: 8, depth: 6 };
      if (template) {
        const set = await buildSetTemplate({ ...template, walkers: undefined, milling: undefined, drivers: undefined }, createSceneDocument(), signal);
        stage.width = Math.min(8, template.half[0] * 1.35);
        stage.depth = Math.min(6, template.half[1] * 1.35);
        if (!stages.size) scene.time = set.time;
        const props = set.objects.filter(obj => !isPerson(obj.asset));
        for (const prop of props) { prop.position.x += stage.x; prop.position.z += stage.z; }
        scene.objects.push(...props);
        if (props.length > 1) (scene.objectGroups ??= []).push({ id: crypto.randomUUID(), name: template.name, objectIds: props.map(p => p.id) });
      }
      stages.set(shot.sceneId, stage);
    }
    const stage = stages.get(shot.sceneId)!;
    const projection = shot.centers && imageProjection(shot, stage, filmFormats[format]);
    if (projection) projections.set(shot.shotId, projection);
    for (const person of shot.people) {
      const key = identities.get(person)!;
      if (actors.has(key)) continue;
      const animal = "form" in person && person.form === "nonhuman";
      const asset = animal ? natureAssets.find(a => a.id === "nature3880") : builtinAssets.find(a => a.shape === (rigged.has(key) ? "riggedPerson" : "person"));
      if (!asset) throw new Error("缺少调度预演所需的内置角色模型");
      const at = "form" in person ? projection!.project(person.points[0]!).at : position(stage, person.points[0]!);
      const actor = createSceneObject(asset, at);
      if (animal) actor.asset.tags = [...(asset.tags ?? []), "非人替身"];
      actor.gravityEnabled = false;
      actor.name = person.name;
      actor.color = nextActorColor(scene.objects);
      const binding = person.assetId ? bindingId(link, person.assetId) : "form" in person ? directedBindingId(link, shot.shotId, person.id) : undefined;
      if (binding) actor.actorBinding = catalog.find(item => item.id === binding);
      scene.objects.push(actor);
      actors.set(key, actor);
    }
  }
  const tracks = new Map<string, PerformanceTrack>();
  for (const [key, actor] of actors) tracks.set(key, { id: crypto.randomUUID(), objectId: actor.id, name: actor.name,
    points: [[actor.position.x, actor.position.y, actor.position.z]], controller: "object", clips: [] });
  const cameras: SceneCamera[] = [];
  let start = 0;
  for (const [i, shot] of shots.entries()) {
    const stage = stages.get(shot.sceneId)!;
    const projection = projections.get(shot.shotId);
    const take = projection?.take ?? framing(shot, stage, filmFormats[format], actors);
    // 相邻镜头交替上两路机位，使成片切点与逐镜导出一致。
    const camera = cameras[i % 2] ??= { id: crypto.randomUUID(), name: "脚本机位 " + (i % 2 + 1), frame: take.frame, shots: [] };
    camera.shots!.push({ id: shot.shotId, start, end: start + shot.duration, ...take, ...(projection ? { imageEstimate: true } : {}),
      note: (shot.note || shot.description).slice(0, 500).trim() || undefined });
    for (const [key, actor] of actors) {
      const person = shot.people.find(p => identities.get(p) === key);
      const clips = tracks.get(key)!.clips!;
      if (person && "form" in person) {
        clips.push(...directedClips(person, actor, projection!, start, shot.duration));
        if (clips.length > 128) throw new Error(actor.name + "的动作片段超过 128 个，请分批选择镜头");
        continue;
      }
      const previous = clips.at(-1);
      if (!person && previous?.kind === "transform" && previous.name === "画外") {
        previous.sourceDuration = previous.sourceOut = previous.keyframes[1]!.time = start + shot.duration - previous.start;
        continue;
      }
      clips.push(route(person, actor, stage, shot, start));
      if (!person) continue;
      for (const beat of shot.beats.some(b => b.acting.trim()) ? shot.beats : [{ from: 0, to: shot.duration, acting: shot.action }]) {
        const from = Math.max(0, beat.from), duration = Math.min(shot.duration, beat.to) - from;
        if (duration < .05 || shot.people.some(other => other.id !== person.id && beat.acting.includes(other.name)) && !beat.acting.includes(person.name)) continue;
        const clauses = beat.acting.split(/[，。；、\n]+/);
        const acting = clauses.filter(text => text.includes(person.name)).join(" ") || beat.acting;
        const motion = performance(acting, Math.min(duration, 300));
        if (motion) clips.push({ ...clipFields(start + from, duration, beat.acting.trim().slice(0, 160)), kind: "pose", motion });
      }
      if (clips.length > 128) throw new Error(actor.name + "的动作片段超过 128 个，请分批选择镜头");
    }
    start += shot.duration;
  }
  scene.life = { ...getSceneLife(), enabled: true, running: true, tracks: [...tracks.values()] };
  scene.time = { ...getSceneTime(scene), paused: true };
  scene.cameras = cameras;
  const target = cameras[0]!.frame.target;
  scene.view = { target, position: { x: target.x + 5, y: 5, z: target.z + 7 } };
  return parseSceneDocument(scene);
}

function rotation([x, y, z]: PerformancePoint) {
  return new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z), "XYZ"));
}

function atTime(actor: SceneObject, track: PerformanceTrack | undefined, time: number, localPoint?: Vector3Value) {
  // 与 worldObjectAnimation.transform 一致。先在模型局部空间绕枢轴变换，再应用场景物体的缩放、旋转和位移。
  const point = localPoint ? new Vector3().copy(localPoint) : new Vector3();
  const clip = (track?.enabled === false ? [] : track?.clips ?? []).filter(c => c.enabled !== false && c.kind === "transform" && c.start <= time)
    .sort((a, b) => a.start - b.start).at(-1);
  if (clip?.kind === "transform") {
    const t = getPerformanceClipSourceTime(clip, time - clip.start);
    const keys = clip.keyframes;
    let i = 1;
    while (i < keys.length - 1 && keys[i]!.time < t) i++;
    const a = keys[i - 1]!, b = keys[i]!;
    const alpha = MathUtils.clamp((t - a.time) / (b.time - a.time), 0, 1);
    const before = (field: "position" | "scale" | "rotation", fallback: PerformancePoint): PerformancePoint => {
      for (let j = i - 1; j >= 0; j--) if (keys[j]![field]) return keys[j]![field]!;
      return fallback;
    };
    const offset = before("position", [0, 0, 0]);
    if (localPoint || clip.pivot) {
      const pivot = new Vector3(...(clip.pivot ?? [0, 0, 0]));
      const scale = before("scale", [1, 1, 1]), angles = before("rotation", [0, 0, 0]);
      point.sub(pivot).multiply(new Vector3(...scale).lerp(new Vector3(...(b.scale ?? scale)), alpha))
        .applyQuaternion(rotation(angles).slerp(rotation(b.rotation ?? angles), alpha)).add(pivot);
    }
    point.add(new Vector3(...offset).lerp(new Vector3(...(b.position ?? offset)), alpha));
  }
  return point.multiply(actor.scale).applyQuaternion(rotation([actor.rotation.x, actor.rotation.y, actor.rotation.z])).add(actor.position);
}

const coords = (v: Vector3Value) => [v.x, v.y, v.z].map(n => Number(n.toFixed(2))).join(", ");
export function readScriptPrevis(scene: SceneDocument, link: Link, value: unknown) {
  const source = scriptSchema.parse(value);
  if (source.previsNodeId !== link.nodeId) throw new Error("该预演已不再关联当前脚本");
  const shots = scene.cameras?.flatMap(camera => (camera.shots ?? []).map(shot => ({ camera, shot }))) ?? [];
  const segments = getProgramSegments(scene.cameras ?? [], Math.max(0, ...shots.map(item => item.shot.end)));
  const people = scene.objects.filter(actor => actor.visible && isCastAsset(actor.asset));
  const tracks = new Map(scene.life?.enabled === false ? [] : scene.life?.tracks?.map(track => [track.objectId, track]));
  const aspect = filmFormats[scene.film?.format ?? "16:9"];
  return link.shotIds.map(shotId => {
    const matches = shots.filter(item => item.shot.id === shotId);
    if (matches.length !== 1 || matches[0]!.camera.enabled === false || !source.shots.some(s => s.id === shotId)) throw new Error("预演中的镜头已删除、重复或停用，请先核对脚本对应关系");
    const { shot, camera } = matches[0]!;
    if (segments.some(s => s.start < shot.end && s.end > shot.start && s.cameraId !== camera.id)) throw new Error("脚本镜头被其他机位覆盖，请确认成片行的机位后再回传");
    const sample = (time: number) => sampleSceneCamera(camera, time, track => {
      if (!track.objectId) return track.point;
      const actor = people.find(p => p.id === track.objectId);
      if (!actor) return;
      const p = atTime(actor, tracks.get(actor.id), time, track.point);
      if (!track.point) p.y += 1.25;
      return p;
    });
    const frame = sample(shot.start), end = sample(shot.end - .00001);
    const height = new Vector3().copy(frame.position).distanceTo(frame.target) * getFilmFrameHeight(aspect) / frame.focalLength;
    const shotSize = height < .42 ? "大特写" : height < .65 ? "特写" : height < .9 ? "近景" : height < 1.2 ? "中近景" : height < 1.9 ? "中景" : height < 3.5 ? "全景" : "远景";
    const path = (a: Vector3Value, b: Vector3Value) => coords(a) + (coords(a) === coords(b) ? "" : " → " + coords(b));
    const lens = Math.round(frame.focalLength) + (Math.round(end.focalLength) === Math.round(frame.focalLength) ? "" : " → " + Math.round(end.focalLength)) + "mm";
    const estimated = shot.imageEstimate;
    const blocking = people.flatMap(actor => {
      const track = tracks.get(actor.id);
      const keys = estimated && track ? transformTimes(track, shot.start, shot.end - shot.start).map(t => shot.start + t) : [];
      const times = [shot.start, ...(keys.length ? keys : [(shot.start + shot.end) / 2]), shot.end - .00001].sort((a, b) => a - b);
      const locations = times.map(t => atTime(actor, track, t)).filter(v => v.y > -40).map(coords);
      return locations.length ? [actor.name + "（" + locations.filter((s, i) => i === 0 || s !== locations[i - 1]).join(" → ") + "）"] : [];
    }).join("，");
    const rhythm = shot.samples?.length ? "分段运镜" : describeMovement(camera, shot);
    return { shotId, lens, shotSize, camera: describeCameraAngle(frame) + "，" + rhythm +
      "，机位 XYZ 米（" + path(frame.position, end.position) + "），朝向（" + path(frame.target, end.target) + "）",
      blocking: (estimated ? "单图空间估算，" : "") + (blocking ? "走位 XYZ 米 " + blocking : "无人物走位") };
  });
}
