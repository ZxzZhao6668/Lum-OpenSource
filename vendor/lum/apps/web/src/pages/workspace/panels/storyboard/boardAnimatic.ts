import type { BoardShot } from "./boardProject";
import type { BoardFrame } from "./boardTimelineModel";
import { boardCardNumber } from "./boardCard";
import { parseSoundCue } from "./boardDirecting";

export type ReadingLine = { speaker: string; text: string; seconds: number };
type SoundCue = { from: number; to: number; track: string; text: string; effect: string };
export type AnimaticFrame = {
  key: string; shotName: string; number: string; start: number; end: number;
  imagePath?: string; camera: string; scene: string; placeholder?: string;
  directing?: BoardFrame["directing"]; sounds: SoundCue[];
  lines: ReadingLine[]; readFrom: number; readUntil: number;
};

// 试映时的估算不改变原稿或分镜时间。中文按字、英文按词计，给标点和换人留出停顿。
function dialogueLines(dialogue: string): ReadingLine[] {
  const lines: ReadingLine[] = [];
  for (const raw of dialogue.split(/\r?\n/)) {
    const value = raw.trim();
    const match = /^([^：:\n]{1,40})[：:]\s*(.+)$/.exec(value);
    const speaker = match?.[1]?.replace(/[（(][^）)]*[）)]/g, "").trim() || "";
    const text = (match?.[2] ?? value).replace(/^[“「『]|[”」』]$/g, "").trim();
    if (!text || /^[（(]?(?:[—\-…]+|无|无台词|无对白|无旁白|无对话|无声|静默|none)[）)]?[。.]?$/i.test(text)) continue;
    // 长台词按停顿分页，保持字幕与本地朗读的分句一致。
    const chunks = text.match(/.{1,35}(?:[，、,。！？；;…!?]|\s|$)|.{1,36}/gu) ?? [];
    for (const chunk of chunks) {
      const words = chunk.match(/[a-z]+(?:['’-][a-z]+)*/gi)?.length ?? 0;
      const chars = chunk.replace(/[a-z]/gi, "").match(/[\p{L}\p{N}]/gu)?.length ?? 0;
      if (!words && !chars) continue;
      const pauses = chunk.match(/[，、,:：；;。！!？?…]+/g)?.length ?? 0;
      lines.push({ speaker, text: chunk.trim(), seconds: Math.max(.4, chars / 4 + words / 2.5 + pauses * .2 + .15) });
    }
  }
  return lines;
}

function soundEffect(source: string, track: string, cut = "") {
  if (/对白|旁白|音乐|节奏/.test(track) || /静音|无声|静默|无音效/.test(source)) return "";
  if (track === "拟音" || track === "音效") {
    if (/脚步|足音|落脚/.test(source)) return "脚步";
    if (/敲击|敲门|叩门|门扣|碰撞|关门/.test(source)) return "敲击";
  }
  if (/雷声|雷鸣|雷暴/.test(source)) return "雷声";
  if (/雨声|下雨|大雨|暴雨|细雨|雨滴/.test(source)) return "雨声";
  if (/海浪|潮汐|浪声|浪涛/.test(source)) return "浪声";
  if (/风声|风吹|狂风|强风|大风|寒风|微风|风啸/.test(source)) return "风声";
  return /切|转场|闪白/.test(cut) ? "转场" : "";
}

function soundCues(frame: BoardFrame, start: number, end: number): SoundCue[] {
  const design = frame.directing?.sound.trim();
  if (!design) {
    const text = frame.note?.match(/(?:声音设计|音效)[：:]\s*([^\n]+)/)?.[1] ?? "";
    const effect = soundEffect(text || frame.scene, "声音", frame.cut);
    return text || effect ? [{ from: start, to: end, track: "声音", text, effect }] : [];
  }
  // 设计时间相对本格。转换到试映时间轴后，跳转、字幕和临时声响共用同一时钟。
  const cues = design.split(/[；;\r\n]/).map(row => row.trim()).filter(Boolean).map(text => {
    const cue = parseSoundCue(text);
    const track = cue?.track === "环境声" ? "环境" : cue?.track ?? "声音";
    const from = start + (cue?.from ?? 0);
    const to = cue?.to === undefined ? end : Math.min(end, start + cue.to);
    const effect = soundEffect(cue?.body ?? text, track);
    return { from, to, track, text, effect, explicitEnd: cue?.to !== undefined };
  }).sort((a, b) => a.from - b.from);
  const next = new Map<string, number>();
  for (let i = cues.length - 1; i >= 0; i--) {
    const cue = cues[i]!;
    if (cue.from >= cue.to) continue;
    const stop = next.get(cue.track);
    if (!cue.explicitEnd && stop !== undefined && stop > cue.from) cue.to = stop;
    next.set(cue.track, cue.from);
  }
  return cues;
}

export function timedShot(shot: BoardShot) {
  return shot.segments.length > 0 && shot.segments.at(-1)?.to === shot.duration;
}

export function previewFrames(shots: BoardShot[]): AnimaticFrame[] {
  let offset = 0;
  const frames: AnimaticFrame[] = [];
  for (const shot of shots) {
    if (!timedShot(shot)) {
      // 整场试映不跳过空镜，避免其后的时间码整体前移。
      frames.push({
        key: JSON.stringify([shot.id]), shotName: shot.name, number: "待分格",
        start: offset, end: offset + shot.duration, lines: [], scene: "", camera: "", sounds: [],
        readFrom: offset, readUntil: offset + shot.duration,
        placeholder: shot.segments.length ? "时长已变，请重新拆分时间段" : "本镜尚未拆分时间段",
      });
    } else {
      shot.segments.forEach((frame, index) => {
        const start = offset + frame.from, end = offset + frame.to;
        const sounds = soundCues(frame, start, end);
        const voice = sounds.find(cue => cue.from < cue.to && /对白|旁白/.test(cue.track));
        frames.push({
          key: JSON.stringify([shot.id, frame.id]), shotName: shot.name, number: boardCardNumber(index),
          start, end, imagePath: frame.imagePath, scene: frame.directing?.video || frame.scene, directing: frame.directing, sounds,
          camera: frame.direction?.motion.trim() || frame.directing?.camera.trim() || frame.camera,
          lines: dialogueLines(frame.dialogue), readFrom: voice?.from ?? start, readUntil: voice?.to ?? end,
        });
      });
    }
    offset += shot.duration;
  }
  return frames;
}

export function previewMotion(camera: string, progress: number) {
  const fraction = Math.max(0, Math.min(1, progress));
  const ease = fraction * fraction * (3 - 2 * fraction);
  if (/固定机位|固定镜头|静止|不动|无运镜/.test(camera)) return "none";
  const pan = camera.match(/(左|右|上|下)(?:方|侧)?(?:缓慢|平稳|快速)?(?:移|平移|摇|滑|横移)/)?.[1];
  if (pan) {
    const move = (ease - .5) * (pan === "左" || pan === "上" ? 10 : -10);
    return "translate(" + (pan === "左" || pan === "右" ? move + "%,0" : "0," + move + "%") + ") scale(1.12)";
  }
  if (/^拉$|拉远|后移|后退|后拉|拉出|拉开/.test(camera)) return "scale(" + (1.12 - ease * .12) + ")";
  if (/^推$|推进|推近|前移|向前推|缓推|慢推|微推|推镜|靠近/.test(camera)) return "scale(" + (1 + ease * .12) + ")";
  return "none";
}

export function previewTime(seconds: number) {
  const units = Math.round(seconds * 10);
  return String(Math.floor(units / 600)).padStart(2, "0") + ":" + ((units % 600) / 10).toFixed(1).padStart(4, "0");
}
