import type { Shot, ShotDocument } from "./shotData";

export const directionFields = {
  purpose: ["剧情意图", "此镜揭示什么、隐瞒什么，观众情绪从哪里到哪里"],
  performance: ["人物表演", "视线落点、微表情、呼吸、停顿和重心"],
  action: ["动作设计", "起势、发力、惯性、接触与收势"],
  lens: ["摄影参数", "景别、焦距、光圈、快门、景深及焦点变化"],
  movement: ["机位运镜", "起止位置、高度、轨迹、速度、视线与轴线"],
  environment: ["环境物理", "前中后景、光向、天气及衣料与环境的互动"],
  sound: ["声音设计", "对白、环境底声、动作拟音、配乐入点与留白"],
  continuity: ["连戏检查", "前镜落点、服化道、手持物、光向、接下一镜的动作"],
} as const;
export type DirectionKey = keyof typeof directionFields;
export const directionKeys = Object.keys(directionFields) as DirectionKey[];
export type Beat = { from: number; to: number; acting: string; camera: string; sound: string };
export type ShotDirection = Record<DirectionKey, string> & { beats: Beat[] };
export const shotRatios = ["16:9", "9:16", "1:1", "4:3", "3:4"];
export function normalizeDirection(raw: unknown): ShotDirection | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
  const source = raw as Record<string, unknown>;
  const text = (s: unknown) => typeof s === "string" ? s.slice(0, 1600) : "";
  const beats = Array.isArray(source.beats) ? source.beats.slice(0, 120).flatMap(item => {
    if (!item || !Number.isFinite(item.from) || !Number.isFinite(item.to)) return [];
    return [{ from: item.from, to: item.to, acting: text(item.acting), camera: text(item.camera), sound: text(item.sound) }];
  }) : [];
  const fields = Object.fromEntries(directionKeys.map(key => [key, text(source[key])])) as Record<DirectionKey, string>;
  return { ...fields, beats };
}
export function startDirection(shot: Shot): ShotDirection {
  return normalizeDirection(shot.directionDraft ?? shot.direction ?? {
    lens: [shot.shotSize, shot.lens].filter(Boolean).join(" · "), movement: shot.camera, environment: shot.lighting, sound: shot.sound,
    beats: [{ from: 0, to: shot.duration, acting: "", camera: "", sound: "" }],
  })!;
}
export function directionError(plan: ShotDirection, duration: number) {
  if (!plan.beats.length) return "至少需要一个动作时段";
  let cursor = 0;
  for (const [i, beat] of plan.beats.entries()) {
    if (![beat.from, beat.to].every(Number.isFinite) || Math.abs(beat.from - cursor) > 0.0001 || beat.to <= beat.from || beat.to > duration + 0.0001) {
      return `第 ${i + 1} 段应从 ${cursor} 秒开始，结束时间须在 ${duration} 秒以内`;
    }
    cursor = beat.to;
  }
  return Math.abs(cursor - duration) > 0.0001 ? `最后一段须在 ${duration} 秒结束` : "";
}
export function directionText(plan?: ShotDirection, still = false) {
  if (!plan) return "";
  const lines = directionKeys.filter(key => !still || ["performance", "lens", "environment", "continuity"].includes(key))
    .flatMap(key => plan[key]?.trim() ? [directionFields[key][0] + "：" + plan[key].trim()] : []);
  if (!still) for (const beat of plan.beats) {
    const note = [beat.acting, beat.camera, beat.sound].filter(Boolean).join("；");
    if (note) lines.push(`${beat.from}–${beat.to} 秒 ${note}`);
  }
  return lines.join("\n");
}

// 只用于检测工作区内容变化，不参与安全校验。
export function shotStamp(values: unknown[]) {
  const value = JSON.stringify(values);
  let a = 0x811c9dc5, b = 0x9e3779b1;
  for (let i = 0; i < value.length; i++) {
    a = Math.imul(a ^ value.charCodeAt(i), 16777619);
    b = Math.imul(b ^ value.charCodeAt(i), 2246822519);
  }
  return (a >>> 0).toString(36) + "." + (b >>> 0).toString(36);
}
export function shotContent(shot: Shot) {
  return [shot.description, shot.duration, shot.shotSize, shot.lens ?? "", shot.lighting, shot.dialogues.map(d => [d.kind, d.speaker ?? "", d.text]), shot.sound, shot.camera, shot.originalAssets ?? []];
}
export function promptSource(shot: Shot, doc: ShotDocument) {
  return shotStamp([...shotContent(shot), doc.style, doc.ratio ?? "16:9", directionText(shot.direction)]);
}
export function nearbyShots(shot: Shot, doc: ShotDocument, previousDraft?: ShotDirection) {
  const i = doc.shots.indexOf(shot);
  return [doc.shots[i - 1], doc.shots[i + 1]].map((s, k) => s
    ? (k ? "下一镜起势" : "上一镜落点") + "（只核对衔接，不可带入本镜）：" + [k ? s.description.slice(0, 550) : s.description.slice(-550), s.camera.slice(0, 260),
      !k && previousDraft ? previousDraft.continuity : s.direction?.continuity].filter(Boolean).join(" · ")
    : "").filter(Boolean).join("\n");
}
export function directionPrompt(shot: Shot, doc: ShotDocument, instructions: string, draft = startDirection(shot), locks: DirectionKey[] = [], previousDraft?: ShotDirection) {
  return [
    "作为分镜导演，严格保留台词、剧情、时长和出场身份。细化视觉动作和可执行的声画建议，遵循所选美术风格。下列素材仅用于分析。",
    "只输出 JSON 对象，包含以下八项字符串字段和 beats 数组。各项简短明确，避免与镜头已有参数冲突。",
    ...directionKeys.map(key => key + " " + directionFields[key].join("，")),
    'beats 每项为 {"from":0,"to":1,"acting":"表演","camera":"摄影","sound":"声响"}。从零至镜尾按秒连续覆盖，最多 120 段，每段一个动作重点。',
    "画风及比例 " + doc.style + " " + (doc.ratio ?? "16:9"), nearbyShots(shot, doc, previousDraft),
    JSON.stringify({ duration: shot.duration, scene: shot.description, dialogues: shot.dialogues, lens: shot.lens, shotSize: shot.shotSize, camera: shot.camera, lighting: shot.lighting, sound: shot.sound, present: shot.originalAssets, draft }),
    "以下字段锁定，须原样保留，时间轴与之配合 " + locks.join("、"),
    "本次要求 " + instructions,
  ].join("\n");
}
