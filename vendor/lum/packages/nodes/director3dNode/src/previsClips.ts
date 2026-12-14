import type { PrevisSnapshot, PrevisState } from "./previs";

type Action = PrevisState["actions"][number];
export type TimelineSelection = { kind: "shot"; id: string } | { kind: "action" | "path"; id: string; shotId: string };

function smoothStep(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function actionProgress(action: Action, time: number) {
  const [start,end]=action.sourceRange ?? [0,1];
  const progress=start+(end-start)*Math.max(0,Math.min(1,(time-action.start)/action.duration));
  const turn = action.transition === "smooth" ? smoothStep(progress) - smoothStep(start) : progress - start;
  return {progress,elapsed:progress*action.duration/(end-start),turn,envelope:Math.min(1,progress*8,(1-progress)*8)};
}

export function sampleWalk(cycles: number, weight: number) {
  const phase = cycles * 2 * Math.PI;
  const swing = Math.sin(phase) * weight;
  function leg(side: number) {
    const knee = (.1 + .56 * Math.max(0, -side * Math.cos(phase)) ** 2) * weight;
    const hip = side * swing * .42 - knee / 2;
    // 人偶大腿 0.41 m、小腿 0.40 m。踝关节反向补偿，让支撑脚底保持水平。
    return { hip, knee, ankle: -hip - knee, reach: .41 * Math.cos(hip) + .4 * Math.cos(hip + knee) };
  }
  const left = leg(1), right = leg(-1);
  return { left, right, swing, rootY: Math.max(left.reach, right.reach) - .81 };
}

// 只在编译时合并同源、同速的连续分段。剪开但未移动的片段仍按原时间采样。
export function prepareActionClips(actions: Action[], shots: PrevisState["shots"]) {
  const clips: Action[] = [];
  const isShotStart = (time: number) => shots.some(shot => Math.abs(shot.start - time) < 1e-8);
  for (const action of actions) {
    const previous = clips.at(-1);
    if (action.transition === "smooth" && previous?.transition === "smooth" && previous.kind === action.kind
      && Math.abs(previous.start + previous.duration - action.start) < 1e-8) {
      const left = previous.sourceRange, right = action.sourceRange;
      if (left && right && left[1] === right[0] && Math.abs((left[1] - left[0]) * action.duration - (right[1] - right[0]) * previous.duration) < 1e-8) {
        previous.sourceRange = [left[0], right[1]];
        previous.duration += action.duration;
        continue;
      }
      // 连续步行沿用累计步相，避免每到片段边界就重新迈右脚。
      if (action.kind === "walk" && !left && !right && !isShotStart(action.start)) {
        previous.duration += action.duration;
        continue;
      }
    }
    clips.push({ ...action });
  }

  const extraTimes: number[] = [];
  const segments = clips.map(action => {
    const fade = action.transition === "smooth" ? Math.min(.18, action.duration * .2) : 0;
    return { action, end: action.start + action.duration, fadeIn: fade, fadeOut: fade, overlap: 0, joined: false };
  });
  for (let index = 1; index < segments.length; index++) {
    const left = segments[index - 1]!, right = segments[index]!;
    const seam = right.action.start;
    if (Math.abs(left.end - seam) > 1e-8) continue;
    const cut = left.action.transition === "cut" || right.action.transition === "cut";
    if (!cut && (!left.action.transition || !right.action.transition)) continue;
    left.end = seam;
    left.joined = true;
    left.fadeOut = right.fadeIn = 0;
    if (cut || isShotStart(seam)) continue;
    const width = Math.min(.16, left.action.duration * .2, right.action.duration * .2);
    right.overlap = width;
    extraTimes.push(seam - width, seam - width / 2, seam + width / 2, seam + width);
  }
  for (const segment of segments) {
    if (segment.fadeIn) extraTimes.push(segment.action.start + segment.fadeIn);
    if (segment.fadeOut) extraTimes.push(segment.end - segment.fadeOut);
  }

  function pose(segment: typeof segments[number], time: number) {
    const { action, end, fadeIn, fadeOut } = segment;
    const sample = actionProgress(action, time);
    // 未声明衔接方式的旧稿保留原曲线，硬切直接取源动作。
    if (action.transition) sample.envelope = Math.min(fadeIn ? smoothStep((time - action.start) / fadeIn) : 1,
      fadeOut ? smoothStep((end - time) / fadeOut) : 1);
    return { ...sample, action, time };
  }

  function sample(time: number) {
    const index = segments.findIndex(segment => segment.overlap && Math.abs(time - segment.action.start) <= segment.overlap);
    if (index > 0) {
      const right = segments[index]!, left = segments[index - 1]!;
      const width = right.overlap, u = (time - right.action.start + width) / (2 * width);
      // 两侧时间在各自原片段内减速/加速，避免冻结末帧或跨过接触点跳采样。
      return { first: pose(left, left.end - width * (1 - u) ** 2),
        second: pose(right, right.action.start + width * u ** 2), blend: smoothStep(u) };
    }
    const current = segments.find(segment => time >= segment.action.start && (segment.joined ? time < segment.end : time <= segment.end));
    return current ? { first: pose(current, time), second: undefined, blend: 0 } : undefined;
  }
  return { extraTimes, sample };
}

export function splitAction(actions: Action[], id: string, time: number) {
  const action=actions.find(action=>action.id===id);
  if(!action)throw new Error("请先选择动作片段");
  const end=action.start+action.duration,left=time-action.start,right=end-time;
  if(!Number.isFinite(time)||left<.2-1e-8||right<.2-1e-8)throw new Error("播放头需在动作内部，分割后每段至少0.2秒");
  const [from,to]=action.sourceRange??[0,1],middle=actionProgress(action,time).progress;
  const next={...action,id:crypto.randomUUID(),start:time,duration:Math.max(.2,right),sourceRange:[middle,to] as [number,number]};
  action.duration=Math.max(.2,left);action.sourceRange=[from,middle];actions.push(next);
  return next.id;
}

export function splitShot(snapshot: PrevisSnapshot, id: string, time: number) {
  const shots=[...snapshot.state.shots].sort((a,b)=>a.start-b.start),index=shots.findIndex(shot=>shot.id===id),shot=shots[index];
  if(!shot)throw new Error("请先选择镜头片段");
  const end=shots[index+1]?.start??snapshot.plan.duration;
  if(!Number.isFinite(time)||time-shot.start<.1-1e-8||end-time<.1-1e-8)throw new Error("播放头需在镜头内部，分割后每段至少0.1秒");
  const next={...shot,id:crypto.randomUUID(),start:time};snapshot.state.shots.push(next);
  const overrides=snapshot.state.shotOverrides?.filter(entry=>entry.shotId===id)??[];
  if(overrides.length)snapshot.state.shotOverrides!.push(...structuredClone(overrides).map(entry=>({...entry,shotId:next.id})));
  snapshot.state.cameraEdited=true;
  return next.id;
}

export function deleteShot(snapshot: PrevisSnapshot, id: string) {
  if(!snapshot.state.shots.some(shot=>shot.id===id))throw new Error("所选镜头已不存在");
  if(snapshot.state.shots.length===1)throw new Error("时间线至少保留一个镜头，可先添加另一个镜头");
  snapshot.state.shots=snapshot.state.shots.filter(shot=>shot.id!==id).sort((a,b)=>a.start-b.start);
  snapshot.state.shots[0]!.start=0;
  snapshot.state.shotOverrides=snapshot.state.shotOverrides?.filter(entry=>entry.shotId!==id);
  snapshot.state.cameraEdited=true;
}
