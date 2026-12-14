import type { NodeMediaModel, NodeVideoRequest } from "@lum/nodes-scaffold/nodeAi";
import type { ArtStyleId } from "./artStyle";
import { filmPromptLimit } from "./useFilmMemory";

export const stateLabels = {
  facing: "人物朝向", gaze: "视线", costume: "服装", face: "面部 / 妆发", hand: "持物手", wind: "风向", weather: "天气", emotion: "情绪", light: "主光方向",
};
export const stateKeys = Object.keys(stateLabels) as (keyof typeof stateLabels)[];
export const transitions = ["连续", "跳切", "闪回", "时间跳跃", "换装", "转场"] as const;
export const beatLabels = {
  actor: "人物", dialogue: "对白", action: "起势", reaction: "反应", landing: "落点", style: "表演方式", emotion: "情绪",
  gaze: "眼神", breath: "呼吸", rhythm: "节奏",
};
export const animationFields = {
  prepare: { label: "预备", hint: "重心下沉，视线先转" },
  accent: { label: "发力", hint: "蹬地，肩带动手臂" },
  settle: { label: "收势", hint: "重心落稳，肩回正" },
  pose: { label: "关键姿势", hint: "侧身定住，手停在胸前" },
  follow: { label: "发丝、衣物与跟随动作", hint: "发梢晚于头部转动，衣摆沿弧线回落" },
};
type AnimationBeat = Partial<Record<keyof typeof animationFields, string>> & {
  exaggeration: number; expression: number; delay: number; hold: number;
};
type StateKey = keyof typeof stateLabels;
type ShotState = Partial<Record<StateKey, string>>;
export type ActingBeat = Partial<Record<keyof typeof beatLabels, string>> & {
  from: number; to: number; pause: number; intensity: number; amplitude: number; timed?: boolean;
  animation?: AnimationBeat;
};
export type PerformanceDirection = {
  acting: boolean;
  animation?: boolean;
  beats: ActingBeat[];
  continuity: boolean;
  transition: typeof transitions[number];
  source?: string;
  before: ShotState;
  start: ShotState;
  end: ShotState;
  changes: StateKey[];
  locked: string;
};
export type PreviousPerformance = { id?: string; label: string; text: string; direction?: PerformanceDirection; cut?: boolean };
export type PerformanceInput = Omit<NodeVideoRequest, "directory" | "outputDirectory">;

export function newPerformance(): PerformanceDirection {
  return { acting: false, beats: [], continuity: false, transition: "连续", before: {}, start: {}, end: {}, changes: [], locked: "" };
}
export function newBeat(from: number, to: number): ActingBeat {
  return { from, to, pause: 0, intensity: 3, amplitude: 2 };
}
export function newAnimation(beat: ActingBeat, artId?: ArtStyleId): AnimationBeat {
  const lively = artId === "cartoon3d" || artId === "western";
  const span = Math.max(0, beat.to - beat.from);
  return {
    exaggeration: lively ? 4 : 2, expression: lively ? 4 : 3,
    delay: Number(Math.min(span / 8, 0.1).toFixed(2)), hold: Number(Math.min(span / 5, 0.2).toFixed(2)),
  };
}

const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const text = (value: unknown) => typeof value === "string" && value.length <= 4000 && !value.includes("\0");
const level = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 5;
function validAnimation(value: unknown): value is AnimationBeat {
  if (!record(value)) return false;
  const { exaggeration, expression, delay, hold, ...fields } = value;
  return level(exaggeration) && level(expression)
    && [delay, hold].every(n => typeof n === "number" && Number.isFinite(n) && n >= 0)
    && Object.entries(fields).every(([key, item]) => Object.hasOwn(animationFields, key) && text(item));
}
export function validState(value: unknown): value is ShotState {
  return record(value) && Object.entries(value).every(([key, item]) => Object.hasOwn(stateLabels, key) && text(item));
}
export function validBeat(value: unknown): value is ActingBeat {
  if (!record(value)) return false;
  const { from, to, pause, intensity, amplitude, timed, animation, ...fields } = value;
  return [from, to, pause].every(Number.isFinite)
    && (timed === undefined || typeof timed === "boolean")
    && level(intensity) && level(amplitude) && (animation === undefined || validAnimation(animation))
    && Object.entries(fields).every(([key, item]) => Object.hasOwn(beatLabels, key) && text(item));
}
const directionKeys = new Set([...Object.keys(newPerformance()), "source", "animation"]);
export function normalizePerformance(value: unknown): PerformanceDirection | undefined {
  if (!record(value) || typeof value.acting !== "boolean" || typeof value.continuity !== "boolean"
    || !Array.isArray(value.beats) || value.beats.length > 120 || !value.beats.every(validBeat)
    || !(value.animation === undefined || typeof value.animation === "boolean")
    || (value.animation && value.beats.some(beat => !beat.animation))
    || !transitions.some(item => item === value.transition) || !text(value.locked)
    || !(value.source === undefined || text(value.source)) || Object.keys(value).some(key => !directionKeys.has(key))
    || !validState(value.before) || !validState(value.start) || !validState(value.end)
    || !Array.isArray(value.changes) || !value.changes.every(key => typeof key === "string" && Object.hasOwn(stateLabels, key))) return;
  return value as PerformanceDirection;
}

export function previousStates(previous?: PreviousPerformance) {
  const source = normalizePerformance(previous?.direction);
  return source?.continuity ? { ...source.start, ...source.end } : {};
}
export function previousIdentity(previous?: PreviousPerformance) {
  return previous?.id ?? previous?.label;
}
export function stateMismatch(plan: PerformanceDirection, key: StateKey) {
  const a = plan.before[key]?.trim(), b = plan.start[key]?.trim();
  if (!a || !b || a === b || plan.changes.includes(key)) return false;
  return plan.transition === "连续" || plan.transition === "换装" && key !== "costume" && key !== "face";
}
export function timingProblem(plan: PerformanceDirection, duration?: number) {
  if (!plan.acting) return "";
  if (!plan.beats.length) return "请添加表演段落，或关闭表演导演。";
  for (const [index, beat] of plan.beats.entries()) {
    const label = "第 " + (index + 1) + " 段";
    if (plan.animation && !validAnimation(beat.animation)) return label + "的动画参数有误，请核对幅度、延迟和停姿时间。";
    if (!validBeat(beat) || beat.from < 0 || beat.to <= beat.from || beat.pause < 0 || beat.pause > beat.to - beat.from + 1e-6) {
      return label + "的起止时间或句后停顿不在段内。";
    }
    if (beat.dialogue?.trim() && beat.to - beat.from <= beat.pause + 1e-6) return label + "的停顿占满整段，未给对白留出时间。";
    if (plan.animation && beat.animation) {
      if (beat.animation.delay >= beat.to - beat.from) return label + "的跟随延迟须短于本段。";
      if (beat.animation.hold > beat.to - beat.from + 1e-6) return label + "的关键姿势停留超过本段时长。";
    }
    if (duration && beat.to > duration + 1e-6) return label + "超出本镜 " + duration + " 秒，请调整落点。";
    if (index && beat.from < plan.beats[index - 1].from) return label + "的起点早于前一段，请按时间排列。";
  }
  return "";
}
export function performanceText(plan?: PerformanceDirection) {
  if (!plan) return "";
  const lines: string[] = [];
  if (plan.acting) {
    lines.push("【表演调度】依原稿逐段演绎，相同台词只说一次。停顿计入本段时长。");
    if (plan.animation) lines.push("【动画表演】保持角色比例与造型，用清晰的关键姿势表现重心变化。跟随动作可与停姿重叠，均在段内完成，不延长对白或镜头。");
    for (const beat of plan.beats) {
      const fields = (Object.keys(beatLabels) as (keyof typeof beatLabels)[]).map(key =>
        beat[key]?.trim() && beatLabels[key] + "：" + beat[key]!.trim());
      const end = Number((beat.to - beat.pause).toFixed(3));
      lines.push([beat.from + "–" + beat.to + " 秒", ...fields, "情绪强度 " + beat.intensity + "/5", "动作幅度 " + beat.amplitude + "/5",
        beat.pause > 0 && (beat.dialogue?.trim() ? "于 " + end + " 秒收声，" : "") + "段末留停 " + beat.pause + " 秒"].filter(Boolean).join(" · "));
      const motion = beat.animation;
      if (plan.animation && motion) {
        const notes = (Object.keys(animationFields) as (keyof typeof animationFields)[]).map(key =>
          motion[key]?.trim() && animationFields[key].label + " " + motion[key]!.trim());
        lines.push(["夸张程度 " + motion.exaggeration + "/5", "表情幅度 " + motion.expression + "/5", ...notes,
          motion.delay ? "次级动作落后主动作 " + motion.delay + " 秒" : "次级动作同步",
          motion.hold ? "关键姿势保持 " + motion.hold + " 秒" : "姿势连续过渡"].filter(Boolean).join(" · "));
      }
    }
  }
  if (plan.continuity) {
    lines.push("【连戏场记】" + plan.transition + "，按本镜起势和落点衔接。");
    for (const key of stateKeys) {
      const start = plan.start[key]?.trim(), end = plan.end[key]?.trim();
      if (!start && !end) continue;
      lines.push(stateLabels[key] + (plan.changes.includes(key) ? "（剧情变化）" : "") + "：" +
        [start && "起势 " + start, end && "落点 " + end].filter(Boolean).join(" → "));
    }
  }
  if (plan.locked.trim()) lines.push("【锁定要求】\n" + plan.locked.trim());
  return lines.join("\n");
}
export function appendPerformance(prompt: string, value?: PerformanceDirection) {
  const addition = performanceText(normalizePerformance(value));
  return addition && prompt.trim() ? prompt + "\n\n" + addition : prompt;
}

export function performanceProblem(input: PerformanceInput, value?: PerformanceDirection, model?: NodeMediaModel,
  context?: { previous?: PreviousPerformance }): string {
  const plan = value === undefined ? newPerformance() : normalizePerformance(value);
  if (!plan) return "表演或连戏记录格式无效，请重新设定。";
  const timing = timingProblem(plan, input.duration);
  if (timing) return timing;
  if (context && plan.continuity && plan.source !== previousIdentity(context.previous)) return "上一镜或已采用版本有变，请在连戏场记中重读前镜记录。";
  // 构图和确认窗口的手动修改也会改变请求，即使没有附加表演要求也要核对最终文本。
  const prompt = input.prompt.trim();
  if (!prompt) return "请填写本次提交提示词。";
  const limit = filmPromptLimit(input.modelId);
  if (prompt.length > limit) return "本模型的提示词最多 " + limit + " 个字符，请先精简原稿或调度。";
  if (plan.locked.trim() && !prompt.includes(plan.locked.trim())) return "最终文本缺少锁定要求，请复原或返回导演面板解锁。";
  const ratios = model?.imageRatios?.filter(ratio => /^\d+:\d+$/.test(ratio));
  if (ratios?.length && input.ratio && /^\d+:\d+$/.test(input.ratio) && !ratios.includes(input.ratio)) {
    return "当前模型不支持 " + input.ratio + " 画幅，可选画幅为 " + ratios.join("、") + "。";
  }
  const sizes = model?.durationResolutionMap;
  if (sizes?.length && input.duration !== undefined) {
    const matches = sizes.filter(row => row.duration.includes(input.duration!));
    if (!matches.length) return "当前模型不支持所选时长。";
    const available = matches.flatMap(row => row.resolution);
    if (available.length && input.resolution && !available.includes(input.resolution)) return "当前模型在所选时长下不支持此分辨率。";
  }
  if (model?.mode?.length && input.mode && !model.mode.some(mode => JSON.stringify(mode) === JSON.stringify(input.mode))) return "模型不支持当前参考模式。";
  const media = { image: input.images, video: input.videos, audio: input.audios };
  if (Object.values(media).some(items => items && items.length > 64) || (input.referenceOrder?.length ?? 0) > 256) {
    return "单次请求最多引用 256 项，图片、视频和音频各不超过 64 项。";
  }
  if (Array.isArray(input.mode)) {
    for (const type of ["image", "video", "audio"] as const) {
      const limit = Number(input.mode.find(rule => rule.startsWith(type + "Reference:"))?.split(":")[1] ?? 0);
      if ((media[type]?.length ?? 0) > limit) return "参考素材超出当前模式的数量上限。";
    }
  }
  const order = input.referenceOrder ?? [];
  for (const [index, item] of order.entries()) {
    if (item.type === "firstFrame" && !input.firstFrame || item.type === "lastFrame" && !input.lastFrame
      || "index" in item && !media[item.type]?.[item.index]) return "引用 " + (index + 1) + " 未对应本次提交的素材，请核对编号。";
  }
  const tokens = /\{\{\s*ref\s+(\d+)\s*\}\}/giu;
  if (/\{\{\s*ref\b/iu.test(prompt.replace(tokens, ""))) return "参考标记格式有误，请重新选择素材。";
  for (const match of prompt.matchAll(tokens)) {
    const item = order[Number(match[1]) - 1];
    if (!item || item.type === "text" && !prompt.includes("参考 " + match[1] + "：")) {
      return "引用 " + match[1] + " 未对应本次提交的素材，请核对编号。";
    }
  }
  return "";
}

// ACT: 本地只提示文字中的矛盾信号，允许创作者保留有意的运镜与剧情变化。
export function performanceWarnings(input: Pick<PerformanceInput, "prompt" | "duration" | "generateAudio">,
  plan?: PerformanceDirection, previous?: PreviousPerformance) {
  const issues: string[] = [];
  const { prompt, duration } = input;
  if (plan?.continuity) {
    const conflicts = stateKeys.filter(key => stateMismatch(plan, key));
    if (conflicts.length) issues.push("前镜落点与本镜起势不同：" + conflicts.map(key => stateLabels[key]).join("、") + "。可沿用前镜或标记剧情变化。");
    const states = previousStates(previous);
    const changed = stateKeys.filter(key => states[key] && states[key] !== plan.before[key]);
    if (changed.length) issues.push("前镜记录与本镜保存的校对值不同：" + changed.map(key => stateLabels[key]).join("、") + "。请核对是否保留校正。");
    if (stateKeys.some(key => plan.before[key]) && !stateKeys.some(key => plan.start[key] || plan.end[key])) {
      issues.push("只录入了前镜落点，需要沿用的项目请在本镜起势中确认。");
    }
  }
  if (plan?.acting) {
    plan.beats.forEach((beat, index) => {
      const n = index + 1, length = beat.to - beat.from - beat.pause;
      if (index && beat.from < plan.beats[index - 1].to) issues.push("第 " + n + " 段与前段重叠，请核对是否为同时反应。");
      if ((beat.dialogue?.replace(/[\s，。！？、“”]/gu, "").length ?? 0) > Math.max(0, length) * 6) issues.push("第 " + n + " 段对白可能过快，建议缩短台词或延长时段。");
      if (length < 1 && beat.amplitude >= 4) issues.push("第 " + n + " 段大幅动作不足一秒，建议降低幅度。");
    });
  }
  if (input.generateAudio === false && /台词[：:]|对白[：:]|说[：:]|[「“]/u.test(prompt)) issues.push("本次不生成声音，台词只作表演与口型提示。");
  if (duration && [...prompt.matchAll(/(\d+(?:\.\d+)?)\s*[-–—至]\s*(\d+(?:\.\d+)?)\s*秒/gu)].some(match =>
    Number(match[2]) > duration + 1e-6 || Number(match[2]) <= Number(match[1]))) issues.push("文本中的时间段与本镜时长不符，请核对起止秒数。");
  const moves = prompt.match(/推近|推进|拉远|环绕|摇镜|跟拍|横移|升镜|降镜/gu) ?? [];
  if (duration && (moves.length > Math.max(2, duration / 2) || (plan?.acting && plan.beats.length > duration)
    || (prompt.match(/随即|接着|然后|转身|起身|坐下|冲出|回头|抬手|转头/gu) ?? []).length > duration)) {
    issues.push("动作或运镜安排偏密，建议每段保留一个主要动作，把次要反应放到下一镜。");
  }
  if (moves.length && /固定机位|镜头静止|固定镜头/u.test(prompt)) issues.push("固定机位与运动镜头同时出现，请分段指定。");
  if (/俯拍|俯视/u.test(prompt) && /仰拍|仰视/u.test(prompt)) issues.push("俯拍与仰拍同时出现，请确认机位转换时刻。");
  if (/顺光/u.test(prompt) && /逆光/u.test(prompt) || /左.{0,4}主光|主光.{0,4}左/u.test(prompt) && /右.{0,4}主光|主光.{0,4}右/u.test(prompt)) {
    issues.push("主光方向可能冲突，请核对光源位置和转场。");
  }
  if (/黑夜|深夜|夜景/u.test(prompt) && /白昼|白天|正午/u.test(prompt)) issues.push("昼夜光线并存，请明确是否有时间跳跃。");
  if (/@[^\s@，。；、]+/u.test(prompt)) issues.push("仍有 @ 名称，请核对对应素材是否在本次引用中。");
  return issues;
}
