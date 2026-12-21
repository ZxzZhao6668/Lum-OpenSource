import { actorAt, type DirectorActor, type DirectorPoint } from "./sceneDirector";

// 先保留拐点，再按画面上的路程分配时间。鼠标停顿不影响角色速度。
export function drawActorRoute(actor: DirectorActor, path: DirectorPoint[], aspect: number, start: number, end: number) {
  if (end <= start || !Number.isFinite(end) || !path.length) throw Error("请把播放头移到起点，结束时间要晚于起点。");
  const source = actorAt(actor, start);
  if (source.hidden) throw Error("当前角色在画外，请先让角色入画。");
  const next = actor.keys.find(key => key.time > start);
  if (next && end > next.time) throw Error("请分段绘制，已有关键帧会保留。");
  const pinned = next?.time === end;
  const points = [source, ...path];
  if (pinned) points.push(next);
  const distance = (a: DirectorPoint, b: DirectorPoint) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
  const extraStart = !actor.keys.some(key => key.time === start);
  const slots = 64 - actor.keys.length - Number(extraStart) - Number(!pinned);
  if (slots < 0) throw Error("每个角色最多 64 个关键帧，请先移除多余的关键帧。");
  const indices = [0, points.length - 1];
  // 每笔最多加 10 个转折点，保留继续精调的空间。
  while (indices.length < 2 + Math.min(slots, 10)) {
    let split = -1, at = -1, error = 0.55;
    for (let i = 1; i < indices.length; i++) {
      const left = indices[i-1]!, right = indices[i]!, a = points[left]!, b = points[right]!;
      const x = (b.x - a.x) * aspect, y = b.y - a.y;
      for (let j = left + 1; j < right; j++) {
        const p = points[j]!;
        const projection = ((p.x - a.x) * aspect * x + (p.y - a.y) * y) / (x*x + y*y || 1);
        const f = Math.min(1, Math.max(0, projection));
        const deviation = distance(p, { x: a.x + (b.x - a.x)*f, y: a.y + y*f });
        if (deviation > error) { split = j; at = i; error = deviation; }
      }
    }
    if (split < 0) break;
    indices.splice(at, 0, split);
  }
  const pathPoints = indices.map(i => points[i]!);
  const lengths = pathPoints.map((p,i) => i ? distance(p, pathPoints[i-1]!) : 0);
  const total = lengths.reduce((sum,n) => sum+n, 0);
  if (total < .1) throw Error("请按住拖出路线，或点选新的落脚点。");
  const added = extraStart ? [source] : [];
  let traveled = 0, last = start;
  for (let i = 1; i < pathPoints.length; i++) {
    const final = i === pathPoints.length - 1;
    if (final && pinned) break;
    traveled += lengths[i]!;
    const time = final ? end : Math.round((start + (end - start) * traveled / total) * 100) / 100;
    if (!final && (time <= last || time >= end || time.toFixed(2) === last.toFixed(2) || time.toFixed(2) === end.toFixed(2))) continue;
    const { x, y } = pathPoints[i]!;
    added.push({ ...actorAt(actor, time), x, y });
    last = time;
  }
  if (added.length === Number(extraStart)) throw Error("已保留终点，请画出转折或在更长的时间段内绘制。");
  return [...actor.keys, ...added].sort((a,b) => a.time - b.time);
}
