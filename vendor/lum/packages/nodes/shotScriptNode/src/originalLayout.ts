import { originalShotMaxDuration } from "./shotData";

// 保留旧标题格式的捕获项，供已有调用方读取。
export const clipHeader = /^(?:CLIP|镜头|分镜)\s*(\d+)\s*[|｜]\s*(\d+:[0-5]\d)\s*[-–—]\s*(\d+:[0-5]\d)\s*[|｜]\s*单镜时长\s*[:：]\s*(\d+)\s*(?:s|秒)\s*[|｜]\s*(.+)$/i;
export const sectionHeader = /^[\[【]\s*(\d+(?:\.\d+)?)\s*(?:s|秒)\s*[-–—~～至]\s*(\d+(?:\.\d+)?)\s*(?:s|秒)\s*[|｜]\s*(?:(\d+(?::[0-5]\d){1,2}(?:\.\d+)?)\s*[-–—~～至]\s*(\d+(?::[0-5]\d){1,2}(?:\.\d+)?)\s*[|｜]\s*)?(.+?)[\]】]$/i;
const sceneClockRange = "\\d+(?:[:：][0-5]\\d){1,2}(?:\\.\\d+)?\\s*[-–—~～至]\\s*\\d+(?:[:：][0-5]\\d){1,2}(?:\\.\\d+)?";
const sceneNumber = "场次\\s*[零〇一二三四五六七八九十百\\d]+";
export const originalSceneBlock = new RegExp("^(?:\\[\\s*SCENE[_ -]BLOCKS?(?:[_ -]\\d+)?\\s*\\]\\s*$|" +
  "(?:SCENE[_ -]BLOCK[_ -]\\d+|" + sceneNumber + ")\\s*[:：]\\s*" + sceneClockRange + "\\s*[|｜]\\s*(.+)$|" +
  "【\\s*" + sceneClockRange + "\\s*】\\s*" + sceneNumber + "\\s*[:：]\\s*(.+)$)", "i");

export function originalSceneTitle(line: string) {
  const match = originalSceneBlock.exec(headingText(line));
  return (match?.[1] ?? match?.[2])?.trim();
}

export function headingText(line: string) {
  return line.trim().replace(/^#{1,6}\s+/, "").replace(/^\*\*(.+)\*\*$/, "$1").trim();
}

const numeral = "[0-9零〇一二两三四五六七八九十百]+";
const shotPrefix = new RegExp(
  "^(?:(?:CLIP|SHOT|分镜头?|镜头|镜号|S)\\s*[:：#_\\-]?\\s*(" + numeral + ")|第\\s*(" + numeral + ")\\s*(?:个?镜头|镜))(?=$|[\\s:：|｜（(【\\[\\])）】.、,，~～\\-–—])", "i",
);

function shotNumber(value: string) {
  if (/^\d+$/.test(value)) return Number(value);
  const digits = "零一二三四五六七八九";
  const normalized = value.replace(/两/g, "二").replace(/〇/g, "零");
  if (!/[十百]/.test(normalized)) return Number([...normalized].map(digit => digits.indexOf(digit)).join(""));
  let total = 0, digit = 0;
  for (const character of normalized) {
    if (character === "十" || character === "百") {
      total += (digit || 1) * (character === "十" ? 10 : 100);
      digit = 0;
    } else digit = digits.indexOf(character);
  }
  return total + digit;
}

export function originalShotHeading(line: string) {
  const text = headingText(line).replace(/^[-*•]\s+/, "").replace(/\*\*/g, "").replace(/^[【\[]/, "")
    .replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10));
  const match = shotPrefix.exec(text);
  if (match) return { number: shotNumber((match[1] ?? match[2])!), tail: text.slice(match[0].length) };
}

export function seconds(time: string) {
  return time.split(":").reduce((value, part) => value * 60 + Number(part), 0);
}

export function timeValue(text: string) {
  const token = text.trim().replace(/：/g, ":").replace(/\s*(?:s(?:ec(?:ond)?s?)?|秒钟?)$/i, "");
  if (!/^\d+(?::[0-5]\d){0,2}(?:\.\d0*)?$/.test(token)) return NaN;
  const ticks = Math.round(seconds(token) * 10);
  return Number.isSafeInteger(ticks) ? ticks / 10 : NaN;
}

// 无镜号的导演时码稿以全片时码和标题为每镜的稳定标识。
export function originalClockHeading(line: string) {
  const match = /^[\[【]\s*(\d+(?:[:：]\d+){1,2}(?:\.\d+)?)\s*[-–—~～至]\s*(\d+(?:[:：]\d+){1,2}(?:\.\d+)?)\s*[|｜]\s*(.+?)[\]】]$/i.exec(headingText(line));
  if (match) return { range: match[1] + "-" + match[2], from: timeValue(match[1]!), to: timeValue(match[2]!) };
}

const timingLabel = /^(单镜时长|镜头时长|时长|持续时间|duration|时间码|时间段|起止时间(?:码)?|时间范围|时间轴|时间|timecode|time[_ -]*range|time)(?:\s*[:：]\s*|\s+|(?=[+\-]?\d))(.*)$/i;
const rangeSeparator = /\s*(?:--?>|[-–—~～至到→])\s*/;
const durationUnit = /^[+\-]?\d+(?:\.\d+)?\s*(?:s(?:ec(?:ond)?s?)?|秒钟?|minutes?|min|分钟|hours?|小时)$/i;

function timingText(line: string) {
  return headingText(line).replace(/^[-*•]\s+/, "").replace(/\*\*/g, "")
    .replace(/^[【\[]([^】\]]+)[】\]]\s*[:：]?\s*/, "$1：").trim();
}

export function bodyTiming(line: string) {
  const match = timingLabel.exec(timingText(line));
  // 「时间：黄昏」描述剧情发生时间，只有数字才构成时长或时间范围。
  if (match && !(/^(?:时间|time)$/i.test(match[1]!) && !/^\d/.test(match[2]!))) return match;
}

/** 仅在整份稿件没有镜号、也没有「[时码 | 标题]」时，把独立的起止时间码栏作为镜头开头。 */
export function originalTimecodeHeading(line: string) {
  const label = bodyTiming(line);
  if (label?.[1] !== "起止时间码") return;
  const pair = label[2]!.trim().replace(/[。；;]$/, "").split(rangeSeparator);
  if (pair.length !== 2 || pair.some(value => !/^\d+(?:[:：]\d\d){1,2}(?:\.\d+)?$/.test(value))) return;
  const from = timeValue(pair[0]!), to = timeValue(pair[1]!);
  if (Number.isFinite(from) && Number.isFinite(to) && to > from) return { range: pair.join("-"), from, to };
}

export function shotTiming(tail: string, body: string[], sectionEnd: number | undefined, start: number, fallback: number, tag: string) {
  let duration: number | undefined;
  let rangeEnd: number | undefined;
  function read(value: string, label = "") {
    const text = value.trim().replace(/：/g, ":");
    const parts = text.split(rangeSeparator);
    if (parts.length === 2 && parts[0] && parts[1]) {
      const from = timeValue(parts[0]), to = timeValue(parts[1]);
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw Error(tag + " 的时间范围无效：" + value);
      if (from !== start) throw Error(tag + " 的开始时间应为 " + start + " 秒，原稿为 " + from + " 秒");
      if (rangeEnd !== undefined && rangeEnd !== to) throw Error(tag + " 的两处结束时间不一致");
      rangeEnd = to;
      return;
    }
    if (/时间码|时间段|起止时间|时间范围|时间轴|timecode|time[_ -]*range/i.test(label) || (!label && /^\d+:/.test(text))) {
      throw Error(tag + " 缺少有效的起止时间：" + value);
    }
    const length = timeValue(text);
    if (!Number.isFinite(length) || length < 1 || length > originalShotMaxDuration) throw Error(tag + " 的时长无效，每镜支持 1–" + originalShotMaxDuration + " 秒，精确到 0.1 秒：" + value);
    if (duration !== undefined && duration !== length) throw Error(tag + " 的两处时长不一致");
    duration = length;
  }
  // 将参数限定在标题的独立栏目及正文的时间标签，避免将对白或拍摄说明中的秒数当成镜长。
  for (const part of tail.split(/[|｜（()）【】\[\]，,；;]/)) {
    const text = part.trim().replace(/^[:：、]\s*/, "").replace(/^[-–—]\s+/, "").trim();
    const label = bodyTiming(text);
    if (label) read(label[2]!, label[1]);
    else if (durationUnit.test(text) || /^\d+(?:\.\d+)?\s*(?:s|秒)?\s*(?:--?>|[-–—~～至到→])\s*\d/i.test(text) || /^\d+[:：]\d/.test(text)) read(text);
  }
  for (const line of body) {
    const label = bodyTiming(line);
    if (label) read(label[2]!, label[1]);
  }
  const rangeLength = rangeEnd === undefined ? undefined : Math.round((rangeEnd - start) * 10) / 10;
  if (rangeLength !== undefined && duration !== undefined && duration !== rangeLength) throw Error(tag + " 的时间范围与单镜时长不一致");
  const length = duration ?? rangeLength ?? sectionEnd ?? fallback;
  if (length < 1 || length > originalShotMaxDuration || !Number.isSafeInteger(length * 10)) throw Error(tag + " 的时长须为 1–" + originalShotMaxDuration + " 秒，精确到 0.1 秒");
  return { duration: length, defaulted: duration === undefined && rangeLength === undefined && sectionEnd === undefined };
}
