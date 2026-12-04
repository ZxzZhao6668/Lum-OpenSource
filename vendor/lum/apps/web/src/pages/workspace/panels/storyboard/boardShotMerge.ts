import { createBoardShot, type BoardShot } from "./boardProject";

export function boardMergeDuration(shots: BoardShot[]) {
  return Number(shots.reduce((total, shot) => total + shot.duration, 0).toFixed(6));
}

export function boardMergeSources(shots: BoardShot[]) {
  return shots.map(({ name, duration, prompt, segments }) => ({
    name, duration, prompt,
    segments: segments.map(({ from, to, scene, shotSize, camera, dialogue, cut, note }) =>
      ({ from, to, scene, shotSize, camera, dialogue, cut, note })),
  }));
}

export function hasPendingShotMedia(shot: BoardShot) {
  return shot.video?.versions.some(version => version.state === "pending") ||
    shot.segments.some(frame => frame.imageResult?.state === "pending" || frame.imageHistory?.some(item => item.state === "pending"));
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
  result.frames = { first: shots[0]!.frames.first, last: shots.at(-1)!.frames.last };
  const edgeIds = new Set([result.frames.first, result.frames.last, ""]);
  result.refs = [...new Set(shots.flatMap(shot => [...shot.refs, shot.frames.first, shot.frames.last]))].filter(id => !edgeIds.has(id));
  if (result.refs.length > 64) throw new Error("合并后超过 64 个引用素材，请缩小合并范围");
  let offset = 0, end = 0;
  for (const [index, shot] of shots.entries()) {
    end = Number((offset + shot.duration).toFixed(6));
    const frames = shot.segments.length ? shot.segments : [{
      from: 0, to: shot.duration, scene: shot.prompt, camera: "", dialogue: "", cut: "",
      shotSize: undefined, note: undefined, imagePath: undefined,
    }];
    const sourceEnd = frames.at(-1)!.to;
    for (const [frameIndex, frame] of frames.entries()) {
      const { scene, camera, dialogue, cut, shotSize, note, imagePath } = frame;
      const from = result.segments.at(-1)?.to ?? 0;
      const to = frameIndex === frames.length - 1 ? end : offset + frame.to * (end - offset) / sourceEnd;
      result.segments.push({
        id: crypto.randomUUID(), from, to, scene, camera, dialogue, shotSize, note, imagePath,
        cut: frameIndex ? cut : index ? (cut && !/起始|开场/.test(cut) ? cut : "切换") : "起始",
      });
    }
    offset = end;
  }
  result.segments.at(-1)!.to = duration;
  if (result.segments.length > 120 || result.segments.some(frame => frame.to <= frame.from))
    throw new Error("合并后的时间段过多或过短，请缩小合并范围");
  result.mergedFrom = JSON.parse(JSON.stringify(shots)) as BoardShot[];
  return result;
}
