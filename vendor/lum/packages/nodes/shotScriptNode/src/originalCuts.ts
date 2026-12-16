import { originalField } from "./originalField";
import { bodyTiming, originalTimecodeHeading, timeValue } from "./originalLayout";

// 只识别引语外的全片时码。对白中读出的时间仍是台词。
function clocks(text: string) {
  return [...text.matchAll(/“[^”]*”|「[^」]*」|"[^"]*"|(?<!\d)(\d{1,3}[:：]\d\d[:：]\d\d(?:\.\d+)?)(?!\d)/g)]
    .filter(match => match[1]).map(match => ({ at: match.index, end: match.index + match[0].length, time: timeValue(match[0]) }));
}

function parts(text: string) {
  const marks = clocks(text);
  const pieces: { start?: number; end?: number; text: string }[] = [];
  const lead = text.slice(0, marks[0]?.at).replace(/[\s【[(（]+$/g, "");
  if (lead) pieces.push({ text: lead });
  for (let i = 0; i < marks.length; i++) {
    const first = marks[i]!, next = marks[i + 1];
    const range = next && /^\s*(?:--?>|[-–—~～至到→])\s*$/.test(text.slice(first.end, next.at));
    const last = range ? marks[++i]! : first;
    const value = text.slice(last.end, marks[i + 1]?.at).replace(/^[\s：:】\])）]+|[\s；;【[(（]+$/g, "");
    if (value) pieces.push({ start: first.time, end: range ? last.time : undefined, text: value });
  }
  return pieces;
}

// 只拆明确写出切换顺序且能逐段对齐的焦段。光圈、帧率、摄影机等公用参数随每段保留。
function lensesByCut(text: string, count: number) {
  if (count < 2 || clocks(text).length) return;
  const chunks = text.split(/([，,；;。])/);
  const lens = /\d+(?:\.\d+)?\s*(?:mm|毫米)/i;
  const index = chunks.findIndex(chunk => lens.test(chunk));
  if (index < 0 || chunks.slice(index + 1).some(chunk => lens.test(chunk))) return;
  const parts = chunks[index]!.split(/\s*(?:硬切|切换|切|转)(?:到|为|至)?\s*(?=\d+(?:\.\d+)?\s*(?:mm|毫米))/i);
  if (parts.length !== count || !parts.every(part => lens.test(part))) return;
  return parts.map(part => chunks.slice(0, index).join("") + part + chunks.slice(index + 1).join(""));
}

/** 把按栏目书写的绝对时码转为原稿解析器已有的镜内时段，保留原稿和视频提示词原文。 */
export function originalCutLines(lines: string[], header: string, duration: number) {
  const fields = lines.map(line => originalField(line));
  const cut = fields.find(field => field && /^(?:切镜时码|CUT_TIMECODES)$/i.test(field.name));
  if (!cut) return;
  const marks = clocks(cut.content);
  if (!marks.length) return;
  const range = lines.map(bodyTiming).find(match => match && clocks(match[2]!).length >= 2);
  const origin = originalTimecodeHeading(header)?.from ?? (range ? clocks(range[2]!)[0]!.time : marks[0]!.time);
  const offset = (time: number) => Math.round((time - origin) * 10) / 10;
  const boundaries = [0];
  for (const { time } of marks) {
    const at = offset(time);
    if (!Number.isFinite(at) || at < boundaries.at(-1)! || at > duration) throw Error(header + " 的切镜时码须在本镜范围内依次排列");
    if (at !== boundaries.at(-1)) boundaries.push(at);
  }
  if (boundaries.at(-1) !== duration) boundaries.push(duration);
  if (boundaries.length > 121) throw Error(header + " 的切镜时码超过 120 段，请拆分镜头");
  const cuts = parts(cut.content);
  const rows = boundaries.slice(0, -1).map((from, i) => {
    const to = boundaries[i + 1]!;
    const note = cuts.find(piece => piece.start !== undefined && offset(piece.start) === from)?.text;
    return { from, to, lines: ["[" + from + "s - " + to + "s | " + (note || header) + "]"] };
  });
  for (const [i, line] of lines.entries()) {
    const field = fields[i];
    if (!line.trim() || field === cut || bodyTiming(line)) continue;
    if (!field) { rows[0]!.lines.push(line); continue; }
    if (field.label === "镜头参数") {
      const lenses = lensesByCut(field.content, rows.length);
      if (lenses) {
        rows.forEach((row, index) => row.lines.push(field.name + "：" + lenses[index]));
        continue;
      }
    }
    const voice = /混合音轨|对白|旁白/.test(field.label);
    for (const piece of parts(field.content)) {
      const from = piece.start === undefined ? undefined : offset(piece.start);
      const to = piece.end === undefined ? undefined : offset(piece.end);
      if (from !== undefined && (!Number.isFinite(from) || from < 0 || from > duration
        || to !== undefined && (!Number.isFinite(to) || to <= from || to > duration))) {
        throw Error(header + " 的「" + field.name + "」时码超出本镜或起止时间无效");
      }
      // 单时点归入所在格。跨格的持续动作和摄影参数延续到终点，台词只在开口时出现一次。
      for (const row of rows) {
        if (from === undefined && voice && row.from > 0) continue;
        if (from !== undefined && from >= row.to && row.to !== duration) continue;
        if (from !== undefined && (to !== undefined && !voice ? to <= row.from : from < row.from)) continue;
        row.lines.push(field.name + "：" + piece.text);
      }
    }
  }
  return rows.flatMap(row => row.lines);
}
