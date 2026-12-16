export type SplitUnit = "集" | "章";
export type SplitPoint = { start: number; title: string };
export type SplitDraft = { text: string; title: string };
type Paragraph = { offset: number; before: number; priority: number };
export type SplitSource = {
  text: string;
  paragraphs: Paragraph[];
  headings: Record<SplitUnit, (SplitPoint & { code: string })[]>;
  catalog: Record<SplitUnit, boolean>;
  size: number;
};

export const maxParts = 300;

function heading(line: string) {
  if (line.length > 160) return;
  const title = line.trim().replace(/^#{1,6}\s*/, "").replace(/\s*#+$/, "").replace(/^\*\*(.+?)\*\*/, "$1").trim();
  if (title.length > 120) return;
  const normalized = title.normalize("NFKC");
  const match = /^(?:【|\[|\()? *(?:第\s*[0-9零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾]{1,10}\s*([集章回话])|(ep(?:isode)?|chapter|ch)\.?\s*\d{1,5})(.*)$/i.exec(normalized);
  if (!match) return;
  const suffix = match[3]!;
  // 接受「第一章雨夜」，忽略正文中的「第一章提到……」等叙述。
  if (suffix && !/^[\s:、·.\-—|】\])《(【]/.test(suffix)
    && (!match[1] || suffix.length > 14 || /[。，!?;“”]|^(?:的|里|中|是|说|将|要|提到|讲|有|从|在|时|和|与)/.test(suffix))) return;
  const code = normalized.slice(0, normalized.length - suffix.length).replace(/[\s【\[(]/g, "").toLowerCase();
  const unit: SplitUnit = /[章回]/.test(match[1] || "") || /^ch/i.test(match[2] || "") ? "章" : "集";
  return { title, unit, code };
}

export function hasSplitHeadings(text: string) {
  const counts = { 集: 0, 章: 0 };
  for (const [line] of text.matchAll(/[^\r\n]+/g)) {
    const label = heading(line);
    if (label && ++counts[label.unit] === 2) return true;
  }
  return false;
}

export function splitSource(text: string): SplitSource {
  const paragraphs: Paragraph[] = [];
  const headings: SplitSource["headings"] = { 集: [], 章: [] };
  let size = 0;
  function add(offset: number, value: string, priority: number) {
    const weight = value.replace(/\s/g, "").length;
    if (!weight) return;
    paragraphs.push({ offset: paragraphs.length ? offset : 0, before: size, priority });
    size += weight;
  }
  const singleLine = !/[\r\n]/.test(text.trim());
  let gap = 0;
  for (const match of text.matchAll(/[^\r\n]+/g)) {
    const line = match[0], offset = match.index!;
    if (!line.trim()) continue;
    const label = heading(line);
    if (label) headings[label.unit].push({ start: paragraphs.length, title: label.title, code: label.code });
    const scene = /^\s*(?:#{1,6}\s*|[【\[]?(?:场景|场次|第\s*[\d一二三四五六七八九十百]+\s*场|(?:INT|EXT)\.|CLIP[-\s]*\d|内景|外景|\d+-\d+\s))/i.test(line);
    const priority = label || scene ? 3 : offset - gap > (text[gap] === "\r" ? 2 : 1) ? 2 : 1;
    gap = offset + line.length;
    if ((!singleLine && line.length < 500) || label) {
      add(offset, line, priority);
      continue;
    }
    // 对粘成一行的长稿，优先在完整句末（含引号）增加可用断点。
    let start = 0;
    for (const end of line.matchAll(/(?:[。！？!?]+|…{2,}|[.](?=\s))[”’」』）"']*/g)) {
      const next = end.index! + end[0].length;
      add(offset + start, line.slice(start, next), start ? 0 : priority);
      start = next;
    }
    add(offset + start, line.slice(start), start ? 0 : priority);
  }
  const catalog = { 集: false, 章: false };
  for (const unit of ["集", "章"] as const) {
    const group = headings[unit];
    if (!group.length) continue;
    // 连续列出的目录与随后正文的整组编号相同，只按正文标题分段。
    const first = group[0]!;
    const repeat = group.findIndex((item, i) => i > 0 && item.code === first.code);
    if (repeat >= 2 && group.length >= repeat * 2 && group.slice(0, repeat).every((item, i) =>
      item.start === first.start + i && item.code === group[i + repeat]!.code)) {
      group.splice(0, repeat);
      catalog[unit] = true;
    }
    // 扉页、目录、序言跟随第一章，保留原始空白和每一处换行。
    group[0]!.start = 0;
  }
  return { text, paragraphs, headings, catalog, size };
}

export function balancedPoints(source: SplitSource, count: number, unit: SplitUnit, first: number): SplitPoint[] {
  const { paragraphs, size } = source;
  if (!Number.isInteger(count) || count < 2 || count > Math.min(maxParts, paragraphs.length)) return [];
  const points = [{ start: 0, title: "第 " + first + " " + unit }];
  const average = size / count;
  for (let i = 1; i < count; i++) {
    const low = points[i - 1]!.start + 1;
    const high = paragraphs.length - (count - i);
    const target = average * i;
    let best = low, cost = Infinity;
    for (let j = low; j <= high; j++) {
      const { before, priority } = paragraphs[j]!;
      // 在篇幅相近的情况下，优先换场、空行，再考虑普通换行和句末。
      const distance = Math.abs(before - target) + (3 - priority) * average * .07;
      if (distance < cost) { best = j; cost = distance; }
      if (before > target + cost) break;
    }
    points.push({ start: best, title: "第 " + (first + i) + " " + unit });
  }
  return points;
}

export function splitDrafts(source: SplitSource, points: SplitPoint[]): SplitDraft[] {
  const { paragraphs, text } = source;
  if (points.length < 2 || points.length > maxParts || points[0]?.start !== 0) throw Error("请检查拆分数量和第一段起点。");
  return points.map(({ start, title }, i) => {
    if (!Number.isInteger(start) || !paragraphs[start] || (i && points[i - 1]!.start >= start)) throw Error("起始段号需要在原稿范围内，且按顺序递增。");
    if (typeof title !== "string" || !title.trim() || title.length > 120 || /[\n\r]/.test(title)) throw Error("请填写 1 到 120 字的单行标题。");
    return { title: title.trim(), text: text.slice(paragraphs[start]!.offset, paragraphs[points[i + 1]?.start ?? paragraphs.length]?.offset) };
  });
}

export function numberedSource({ text, paragraphs }: SplitSource) {
  return paragraphs.map(({ offset }, i) => "[" + (i + 1) + "] " + text.slice(offset, paragraphs[i + 1]?.offset).trim()).join("\n");
}

export function suggestedPoints(data: unknown, source: SplitSource) {
  const parts = (data as { parts?: unknown })?.parts;
  if (!Array.isArray(parts) || parts.length < 2 || parts.length > maxParts) throw Error("未取得有效分集方案，请说明期望数量后重试。");
  const points = parts.map(p => ({ start: Number.isInteger(p?.start) ? p.start - 1 : NaN, title: p?.title }));
  splitDrafts(source, points);
  return points as SplitPoint[];
}
