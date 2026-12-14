import { cameraDirectionText } from "./boardCameraDirection";
import { storyLabels, type StoryDirecting } from "./boardDirecting";
import { createBoardShot, type BoardShot } from "./boardProject";
import { frameFields, hasFrameTask, suspendDirecting, type BoardFrame } from "./boardTimelineModel";

export function boardMergeDuration(shots: BoardShot[]) {
  return Number(shots.reduce((total, shot) => total + shot.duration, 0).toFixed(6));
}

export function boardMergeSources(shots: BoardShot[]) {
  const groups = mergedFrameGroups(shots);
  return shots.map(({ name, duration, prompt }, index) => ({
    name, duration, prompt,
    segments: groups[index]!.map(({ from, to, scene, shotSize, camera, direction, dialogue, cut, note, directing }) =>
      ({ from, to, scene, shotSize: direction?.framing ?? shotSize, camera: cameraDirectionText(direction) || camera, dialogue, cut, note, directing })),
  }));
}

export function boardMergeStories(shots: BoardShot[]) {
  const stories: NonNullable<BoardShot["directorStories"]> = {};
  let limited = false;
  for (const mode of ["locked", "creative"] as const) {
    const parts = shots.flatMap(shot => shot.directorStories?.[mode] ?? []);
    if (!parts.length) continue;
    const story = { ...parts[0]! };
    for (const key of Object.keys(storyLabels) as (keyof StoryDirecting)[]) {
      const lines = [...new Set(parts.map(item => item[key]).filter(Boolean))];
      const text = lines.join("\n");
      if (text.length > 500) limited = true;
      story[key] = text.length > 500 ? lines[0]! : text;
    }
    stories[mode] = story;
  }
  return { stories: Object.keys(stories).length ? stories : undefined, limited };
}

function mergedAssets(shots: BoardShot[]) {
  const frames = { first: shots[0]!.frames.first, last: shots.at(-1)!.frames.last };
  const edgeIds = new Set([frames.first, frames.last, ""]);
  const refs = [...new Set(shots.flatMap(shot => [...shot.refs, shot.frames.first, shot.frames.last]))].filter(id => !edgeIds.has(id));
  return { frames, refs };
}

// 合并文案、成稿和拆回比对使用同一时间轴。平移不改变格内声音入点，缩放则需重新核对。
function mergedFrameGroups(shots: BoardShot[]) {
  let from = 0, total = 0;
  return shots.map((shot, index) => {
    const offset = from;
    total += shot.duration;
    const end = Number(total.toFixed(6));
    const frames: BoardFrame[] = shot.segments.length ? shot.segments : [{
      id: "", from: 0, to: shot.duration, scene: shot.prompt, camera: "", dialogue: "", cut: "",
    }];
    const sourceEnd = frames.at(-1)!.to;
    return frames.map((frame, frameIndex) => {
      // 任务记录归原镜快照所有，避免拆回后同一任务在两条镜头上出现。
      const { imageTaskId, imageResult, imageHistory, ...fields } = frame;
      const to = frameIndex === frames.length - 1 ? end : offset + frame.to * (end - offset) / sourceEnd;
      const cut = frameIndex ? frame.cut : index ? (frame.cut && !/起始|开场/.test(frame.cut) ? frame.cut : "切换") : "起始";
      const merged = { ...fields, from, to, cut };
      if (sourceEnd !== shot.duration || Math.abs(to - from - (frame.to - frame.from)) > 1e-9) suspendDirecting(merged);
      from = to;
      return merged;
    });
  });
}

export function hasPendingShotMedia(shot: BoardShot) {
  return shot.video?.versions.some(version => version.state === "pending") ||
    shot.segments.some(hasFrameTask);
}

export function createMergedBoardShot(shots: BoardShot[], prompt: string, name?: string) {
  const duration = boardMergeDuration(shots);
  if (shots.length < 2 || shots.length > 24 || duration > 120) throw new Error("请选择 2 到 24 个连续镜头，总时长最多 120 秒");
  if (shots.some(hasPendingShotMedia)) throw new Error("所选镜头有生成任务正在运行，请等任务结束再合并");
  if (!prompt.trim() || prompt.length > 18000) throw new Error("优化后的提示词为空或过长");
  const result = createBoardShot(name || shots[0]!.name.slice(0, 100) + " · 合并");
  result.duration = duration;
  result.prompt = prompt.trim();
  result.pace = "ai";
  const { frames, refs } = mergedAssets(shots);
  result.frames = frames;
  result.refs = refs;
  if (result.refs.length > 64) throw new Error("合并后超过 64 个引用素材，请缩小合并范围");
  result.directorStories = boardMergeStories(shots).stories;
  result.segments = mergedFrameGroups(shots).flat().map(frame => ({ ...frame, id: crypto.randomUUID() }));
  if (result.segments.length > 120 || result.segments.some(frame => frame.to <= frame.from))
    throw new Error("合并后的时间段过多或过短，请缩小合并范围");
  result.mergedFrom = JSON.parse(JSON.stringify(shots)) as BoardShot[];
  return result;
}

function frameDesign({ direction, referenceUses, directing, directingMode, directingDrafts, directingPrevious }: BoardFrame) {
  return { direction, referenceUses, directing, directingMode, directingDrafts, directingPrevious };
}

// 只有原稿和时间段仍一一对应时才将设计带回原格。其余情况交给用户决定是否同时保留合并镜。
export function planShotRestore(current: BoardShot) {
  const originals = current.mergedFrom;
  if (!originals || hasPendingShotMedia(current)) return;
  const keep = (reason: string) => ({ shots: originals, reason });
  const video = current.video;
  if (current.previousTimeline || video?.versions.length || current.canvasLink ||
    current.segments.some(frame => frame.imageTaskId || frame.imageResult || frame.imageHistory?.length))
    return keep("合并镜已有分格备份、生成记录或画布关联");
  const { frames, refs } = mergedAssets(originals);
  if (current.frames.first !== frames.first || current.frames.last !== frames.last || JSON.stringify(current.refs) !== JSON.stringify(refs)
    || current.imagePrompt !== undefined || video?.promptOverride !== undefined || video?.performance || Object.keys(video?.referenceUses ?? {}).length
    || video?.cardFirst || video?.cardLast || video?.cardRefs?.length || video?.cardFirstPath || video?.cardLastPath)
    return keep("合并镜的素材引用或独立生成要求有改动");
  if (current.directorStories && JSON.stringify(current.directorStories) !== JSON.stringify(boardMergeStories(originals).stories))
    return keep("合并后编辑的整镜剧情构思无法自动分配到各原镜");
  const groups = mergedFrameGroups(originals);
  const mismatch = "合并镜与原镜的时间段、原文或预览图已无法一一对应";
  if (current.duration !== boardMergeDuration(originals) || groups.flat().length !== current.segments.length) return keep(mismatch);
  const shots = originals.map(shot => ({ ...shot, segments: [...shot.segments] }));
  let position = 0;
  for (const [index, group] of groups.entries()) {
    const shot = shots[index]!;
    for (const [i, expected] of group.entries()) {
      const actual = current.segments[position++]!;
      if (actual.from !== expected.from || actual.to !== expected.to || actual.imagePath !== expected.imagePath ||
        frameFields.some(key => (actual[key] ?? "") !== (expected[key] ?? ""))) return keep(mismatch);
      if (JSON.stringify(frameDesign(actual)) === JSON.stringify(frameDesign(expected))) continue;
      const source = shot.segments[i];
      if (!source) {
        // 原镜未分格，合并时补出的一格现在有了设计。
        const single = { ...actual, from: 0, to: shot.duration, cut: "起始" };
        if (Math.abs(actual.to - actual.from - shot.duration) > 1e-9) suspendDirecting(single);
        shot.segments.push(single);
        continue;
      }
      if (Math.abs(actual.to - actual.from - (source.to - source.from)) > 1e-9) return keep(mismatch);
      const restored = { ...source, direction: actual.direction, referenceUses: actual.referenceUses };
      // 旧项目的合并镜可能完全没有复制导演稿，不能用空字段清掉原镜设计。
      if (actual.directing || actual.directingDrafts || actual.directingPrevious) {
        if (actual.directingDrafts) restored.directingDrafts = { ...source.directingDrafts, ...actual.directingDrafts };
        if (source.directingMode !== actual.directingMode || JSON.stringify(source.directing) !== JSON.stringify(actual.directing))
          suspendDirecting(restored);
        restored.directing = actual.directing;
        restored.directingMode = actual.directingMode;
        if (actual.directingPrevious) restored.directingPrevious = { ...restored.directingPrevious, ...actual.directingPrevious };
      }
      shot.segments[i] = restored;
    }
  }
  return { shots, reason: "" };
}
