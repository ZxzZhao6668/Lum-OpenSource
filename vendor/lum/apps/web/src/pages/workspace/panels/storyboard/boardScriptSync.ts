import { shotStamp } from "@lum/node-shot-script/shotDirection";
import type { AssetEntry, AssetRecord } from "./boardAssetCatalog";
import { snapshotTimeline, type BoardEpisode, type BoardScene, type BoardShot } from "./boardProject";
import { videoModelSettings } from "./boardVideoModel";
import { frameFields, hasFrameDirection, hasFrameTask, suspendForPromptChange, suspendDirecting, type BoardFrame } from "./boardTimelineModel";

const frameLabels = { scene: "画面", shotSize: "景别", camera: "运镜", dialogue: "对白", cut: "衔接", note: "备注" };

function frameBaseline(frame: BoardFrame) {
  return { from: frame.from, to: frame.to, scene: frame.scene, shotSize: frame.shotSize ?? "",
    camera: frame.camera, dialogue: frame.dialogue, cut: frame.cut, note: frame.note ?? "" };
}

function shotBaseline(shot: BoardShot) {
  return {
    name: shot.name, prompt: shot.prompt, imagePrompt: shot.imagePrompt ?? "",
    duration: shot.duration, frames: { first: shot.frames.first, last: shot.frames.last },
    directedAsset: shot.directedAsset,
    refs: [...shot.refs], scriptAssets: [...(shot.scriptAssets ?? [])], segments: shot.segments.map(frameBaseline),
  };
}

type Baseline = ReturnType<typeof shotBaseline>;
type Origin = { canvasPath: string; nodeId: string };
export type ScriptSource = Origin & {
  shotKey: string;
  baseline: Baseline;
  scene?: { name: string; openingBlocking: string };
};

export function makeScriptSource(origin: Origin, shotKey: string, shot: BoardShot): ScriptSource {
  return { canvasPath: origin.canvasPath, nodeId: origin.nodeId, shotKey, baseline: shotBaseline(shot) };
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isScriptSource(value: unknown): value is ScriptSource {
  if (!record(value) || !["canvasPath", "nodeId", "shotKey"].every(key => typeof value[key] === "string" && value[key])
    || !record(value.baseline)) return false;
  const { baseline: b, scene } = value;
  return typeof value.canvasPath === "string" && !/[:\\\u0000-\u001f]/.test(value.canvasPath)
    && value.canvasPath.split("/").every(part => part && part !== "." && part !== "..")
    && (scene === undefined || record(scene) && typeof scene.name === "string" && typeof scene.openingBlocking === "string")
    && ["name", "prompt", "imagePrompt"].every(key => typeof b[key] === "string")
    && typeof b.duration === "number" && Number.isFinite(b.duration) && b.duration > 0
    && record(b.frames) && typeof b.frames.first === "string" && typeof b.frames.last === "string"
    && (b.directedAsset === undefined || typeof b.directedAsset === "string")
    && [b.refs, b.scriptAssets].every(list => Array.isArray(list) && list.every(item => typeof item === "string"))
    && Array.isArray(b.segments) && b.segments.every((f, i, rows) => record(f) && typeof f.from === "number"
      && f.from === (rows[i - 1]?.to ?? 0) && typeof f.to === "number" && Number.isFinite(f.to) && f.to > f.from
      && frameFields.every(key => typeof f[key] === "string"));
}

export type ScriptConflict = { key: string; label: string; local: string; source: string; locked?: boolean };
type Choices = { conflicts: ScriptConflict[]; takeSource: ReadonlySet<string>; imported: Map<string, AssetRecord> };

function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function display(value: unknown): string {
  return (Array.isArray(value) ? value.join("、") : String(value ?? "")) || "（空）";
}

function sourceKey(source: ScriptSource) {
  return JSON.stringify([source.canvasPath, source.nodeId, source.shotKey]);
}

function fieldMerger(choices: Choices, prefix: string, title: string) {
  return function merge<T>(field: string, label: string, base: T | undefined, local: T, incoming: T,
    forceConflict = false, locked = false) {
    if (same(local, incoming) || same(base, incoming)) return local;
    if (!forceConflict && same(base, local)) return incoming;
    const key = JSON.stringify([prefix, field]);
    choices.conflicts.push({ key, label: title + " · " + label, local: display(local), source: display(incoming), locked });
    return !locked && choices.takeSource.has(key) ? incoming : local;
  };
}

function timeLayout(shot: Pick<Baseline, "duration"> & { segments: Pick<BoardFrame, "to">[] }) {
  return shot.duration + " 秒 · " + shot.segments.length + " 格" +
    (shot.segments.length ? "（分界 " + shot.segments.map(f => f.to).join(" / ") + " 秒）" : "");
}

function mergeTimeline(local: BoardShot, incoming: BoardShot, base: Baseline, merge: ReturnType<typeof fieldMerger>) {
  const before = new Map(base.segments.map(frame => [frame.from, frame]));
  const current = new Map(local.segments.map(frame => [frame.from, frame]));
  const next = new Map(incoming.segments.map(frame => [frame.from, frame]));
  const removed = local.segments.filter(frame => !next.has(frame.from));
  const pendingBackup = removed.some(hasFrameDirection) && local.segments.some(hasFrameTask);
  const locked = pendingBackup || removed.some(f => f.imagePath || f.imageTaskId || f.imageResult || f.imageHistory?.length);
  const directed = removed.some(hasFrameDirection) || local.segments.some(frame => frame.directing && next.get(frame.from)?.to !== frame.to);
  const edited = removed.some(f => !same(frameBaseline(f), before.get(f.from)));
  const sourceLayout = timeLayout(incoming);
  const label = pendingBackup ? "时间轴（请等分镜图任务结束或取回后再同步分段）" : locked ? "时间轴（保留含图片或任务的格子）" : directed ? "时长与分格（改时的设计退回草稿，移除含设计的格子会替换上次分段备份）" : "时长与分格";
  const layout = merge("timeline", label, timeLayout(base), timeLayout(local), sourceLayout, locked || edited || directed, locked);
  const chosen = layout === sourceLayout ? incoming : local;
  const segments = chosen.segments.map(row => {
    const a = current.get(row.from), b = next.get(row.from);
    if (!a || !b) return row;
    // 网格来源按起始时间标识节拍。保留格 ID、生成结果和任务记录。
    const result = { ...a, to: row.to };
    for (const field of frameFields) {
      const value = merge("frame/" + row.from + "/" + field, row.from + " 秒 · " + frameLabels[field],
        before.get(row.from)?.[field], a[field] ?? "", b[field] ?? "");
      if (value !== (a[field] ?? "")) result[field] = value;
    }
    if (result.directing && !same(frameBaseline(a), frameBaseline(result))) suspendDirecting(result);
    return result;
  });
  const keepBackup = chosen === incoming && removed.some(hasFrameDirection);
  return { deferLayout: pendingBackup && chosen === local, duration: chosen.duration, segments,
    ...(keepBackup && { previousTimeline: snapshotTimeline(local) }) };
}

function mergeShot(local: BoardShot, incoming: BoardShot, choices: Choices) {
  const source = incoming.scriptSource!, base = local.scriptSource!.baseline;
  const merge = fieldMerger(choices, sourceKey(source), local.name);
  const imagePrompt = merge("imagePrompt", "图片提示词", base.imagePrompt, local.imagePrompt ?? "", incoming.imagePrompt ?? "");
  const scriptAssets = merge("scriptAssets", "剧本资产", base.scriptAssets, local.scriptAssets ?? [], incoming.scriptAssets ?? []);
  const { deferLayout, ...timeline } = mergeTimeline(local, incoming, base, merge);
  // 不能保存含待取回任务的快照。只推迟时间边界，避免下次同步误判为已处理。
  const scriptSource = deferLayout ? { ...source, baseline: {
    ...source.baseline, duration: base.duration, segments: base.segments.map(previous => {
      const row = source.baseline.segments.find(item => item.from === previous.from);
      return row ? { ...row, to: previous.to } : previous;
    }),
  } } : source;
  const prompt = merge("prompt", "视频提示词", base.prompt, local.prompt, incoming.prompt);
  let refs: string[], directedAsset = local.directedAsset;
  if (base.directedAsset !== incoming.directedAsset && local.directedAsset !== incoming.directedAsset) {
    // 本地可能在原图上重排过角色，素材 ID 不会随之改变。调度与底图必须一起选择。
    const record = local.directedAsset && choices.imported.get(local.directedAsset);
    const modified = record && record.scriptDirecting && record.scriptDirecting.stamp !== shotStamp([record.directing]);
    const conflict = modified || local.directedAsset !== base.directedAsset || !same(local.refs, base.refs);
    const current = local.directedAsset ? "故事板调度和引用素材" : "故事板引用素材，未启用调度";
    const next = incoming.directedAsset ? "脚本调度和引用素材" : "脚本引用素材，未启用调度";
    const chosen = conflict && merge("directedAsset", "场景调度和引用素材", undefined, current, next) === current ? local : incoming;
    refs = chosen.refs;
    directedAsset = chosen.directedAsset;
  } else {
    refs = merge("refs", "引用素材", base.refs, local.refs, incoming.refs);
    if (directedAsset && !refs.includes(directedAsset)) directedAsset = undefined;
  }
  const merged = {
    ...local, ...timeline, scriptSource,
    name: merge("name", "镜头名", base.name, local.name, incoming.name),
    prompt,
    imagePrompt: imagePrompt || (local.imagePrompt === undefined && incoming.imagePrompt === undefined ? undefined : ""),
    scriptAssets: local.scriptAssets || incoming.scriptAssets || scriptAssets.length ? scriptAssets : undefined,
    refs, directedAsset,
    frames: {
      first: merge("first", "首帧", base.frames.first, local.frames.first, incoming.frames.first),
      last: merge("last", "尾帧", base.frames.last, local.frames.last, incoming.frames.last),
    },
  } satisfies BoardShot;
  suspendForPromptChange(local, merged);
  return merged;
}

type Location = { scene: BoardScene; topId: string; shot: BoardShot };

export function linkedEpisode(episode: BoardEpisode, origin: Origin) {
  function matches(shot: BoardShot): boolean {
    return shot.scriptSource?.canvasPath === origin.canvasPath && shot.scriptSource.nodeId === origin.nodeId
      || !!shot.mergedFrom?.some(matches);
  }
  return episode.scenes.some(scene => scene.shots.some(matches));
}

export function initialPlaceholder(episode: BoardEpisode) {
  const scene = episode.scenes[0], shot = scene?.shots[0];
  if (!scene || !shot || episode.scenes.length !== 1 || scene.shots.length !== 1 ||
    scene.name !== "场景 1" || scene.openingBlocking || scene.transition ||
    shot.name !== "镜头 1" || shot.duration !== 5 || shot.prompt || shot.imagePrompt || shot.frames.first || shot.frames.last ||
    shot.refs.length || shot.segments.length || shot.scriptSource || shot.scriptAssets?.length || shot.mergedFrom ||
    shot.canvasLink || shot.pace || shot.previewImageStyle || shot.directorStories || shot.previousTimeline) return;
  // 视频面板首次打开就会初始化状态；没有任何配置或生成记录时仍然是空镜。
  const video = shot.video;
  if (video && (video.promptOverride !== undefined || video.performance || Object.keys(video.referenceUses ?? {}).length ||
    (video.automaticModelSettings !== videoModelSettings(video) &&
      (video.model || video.mode || video.resolution || Object.keys(video.other).length)) || !video.generateAudio ||
    video.versions.length || video.adoptedId || video.workflow && video.workflow !== "multi" ||
    video.cardRefs?.length || video.cardFirst || video.cardLast || video.cardFirstPath || video.cardLastPath)) return;
  return { scene, shot };
}

export function planScriptUpdate(episode: BoardEpisode, incoming: BoardScene[], takeSource: ReadonlySet<string> = new Set(), catalog: AssetEntry[] = []) {
  const imported = new Map<string, AssetRecord>();
  for (const entry of catalog) for (const record of entry.records) {
    if (record.scriptDirecting) for (const id of record.ids) imported.set(id, record);
  }
  const choices: Choices = { conflicts: [], takeSource, imported };
  const placeholder = incoming[0]?.shots[0]?.scriptSource && initialPlaceholder(episode);
  const scenes = placeholder ? [] : episode.scenes.map(scene => ({ ...scene, shots: [...scene.shots] }));
  const locations = new Map<string, Location>();
  const replacements = new Map<string, BoardShot>();
  function indexShot(scene: BoardScene, shot: BoardShot, topId: string) {
    if (shot.scriptSource) locations.set(sourceKey(shot.scriptSource), { scene, shot, topId });
    shot.mergedFrom?.forEach(child => indexShot(scene, child, topId));
  }
  for (const scene of scenes) for (const shot of scene.shots) indexShot(scene, shot, shot.id);

  const targets = incoming.map(group => group.shots.map(shot =>
    shot.scriptSource ? locations.get(sourceKey(shot.scriptSource)) : undefined));
  const sceneAnchors = targets.map(group => group.find(Boolean)?.scene);
  const seen = new Set<string>();
  let added = 0, updated = 0, firstShotId = "";
  let previousScene: BoardScene | undefined;
  for (const [groupIndex, group] of incoming.entries()) {
    let target = sceneAnchors[groupIndex];
    if (!target) {
      target = { ...group, id: (groupIndex === 0 && placeholder?.scene.id) || group.id, shots: [] };
      const after = previousScene ? scenes.indexOf(previousScene) + 1 : -1;
      const following = sceneAnchors.slice(groupIndex + 1).find(Boolean);
      scenes.splice(after >= 0 ? after : following ? scenes.indexOf(following) : scenes.length, 0, target);
    }
    const anchors = targets[groupIndex]!;
    const sceneValues = { name: group.name, openingBlocking: group.openingBlocking ?? "" };
    const prior = anchors.find(item => item?.scene === target && item.shot.scriptSource?.scene)?.shot.scriptSource;
    // 同一旧场被拆成多组，或镜头被手工移动过时，不自动改动其他场的场名。
    if (prior?.scene && sceneAnchors.filter(item => item === target).length === 1 &&
      anchors.every(item => !item || item.scene === target)) {
      const merge = fieldMerger(choices, target.id, target.name);
      target.name = merge("sceneName", "场景名", prior.scene.name, target.name, group.name);
      const opening = merge("opening", "开场走位", prior.scene.openingBlocking, target.openingBlocking ?? "", sceneValues.openingBlocking);
      if (opening || target.openingBlocking !== undefined) target.openingBlocking = opening;
    }
    let previousShot: { scene: BoardScene; topId: string } | undefined;
    for (const [index, row] of group.shots.entries()) {
      const source = row.scriptSource;
      if (source) {
        const key = sourceKey(source);
        if (seen.has(key)) throw new Error("来源中存在重复的镜头标识：" + source.shotKey);
        seen.add(key);
      }
      const slot = groupIndex === 0 && index === 0 && placeholder?.shot;
      const shot = source ? { ...row, ...(slot && { id: slot.id, video: slot.video }), scriptSource: { ...source, scene: sceneValues } } : row;
      const existing = anchors[index];
      if (existing) {
        const merged = mergeShot(existing.shot, shot, choices);
        if (!same(shotBaseline(existing.shot), shotBaseline(merged))) updated++;
        replacements.set(existing.shot.id, merged);
        previousShot = existing;
      } else {
        const next = anchors.slice(index + 1).find(Boolean);
        const scene: BoardScene = previousShot?.scene ?? next?.scene ?? target;
        const after = previousShot ? scene.shots.findIndex(item => item.id === previousShot!.topId) + 1 :
          next ? scene.shots.findIndex(item => item.id === next.topId) : scene.shots.length;
        scene.shots.splice(after, 0, shot);
        previousShot = { scene, topId: shot.id };
        added++;
      }
      firstShotId ||= previousShot.topId;
    }
    previousScene = previousShot?.scene ?? target;
  }

  function replaceShot(shot: BoardShot): BoardShot {
    const result = replacements.get(shot.id) ?? shot;
    return shot.mergedFrom ? { ...result, mergedFrom: shot.mergedFrom.map(replaceShot) } : result;
  }
  for (const scene of scenes) scene.shots = scene.shots.map(replaceShot);
  return { scenes, conflicts: choices.conflicts, added, updated, firstShotId };
}

// 在途任务持有 Vue 中的镜头和格子。将计划写回这些实例，后续回调仍可找到同一对象。
export function applyScriptScenes(episode: BoardEpisode, scenes: BoardScene[]): void {
  const current = new Map(episode.scenes.map(scene => [scene.id, scene]));
  function applyShots(local: BoardShot[], incoming: BoardShot[]): BoardShot[] {
    const shots = new Map(local.map(shot => [shot.id, shot]));
    return incoming.map(shot => {
      const prior = shots.get(shot.id);
      if (!prior || prior === shot) return shot;
      const frames = new Map(prior.segments.map(frame => [frame.id, frame]));
      const segments = shot.segments.map(frame => {
        const existing = frames.get(frame.id);
        if (!existing || existing === frame) return frame;
        // 计划中的撤回是删除属性，单独清理旧对象后再合入新稿，保留任务持有的对象。
        if (existing.directing && !frame.directing) suspendDirecting(existing);
        return Object.assign(existing, frame);
      });
      const mergedFrom = shot.mergedFrom && applyShots(prior.mergedFrom ?? [], shot.mergedFrom);
      return Object.assign(prior, shot, { segments }, mergedFrom && { mergedFrom });
    });
  }
  episode.scenes = scenes.map(scene => {
    const prior = current.get(scene.id);
    return prior ? Object.assign(prior, scene, { shots: applyShots(prior.shots, scene.shots) }) : scene;
  });
}
