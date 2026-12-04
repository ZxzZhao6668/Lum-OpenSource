type PromptLine = { label?: string; text: string };
type PromptSection = { heading?: string; lines: PromptLine[] };

const timeHeading = /(?:^|[。；;！？!?\r\n])[ \t]*((?:\d+(?:\.\d+)?[ \t]*(?:秒|s)?[ \t]*[-－–—~～至到][ \t]*\d+(?:\.\d+)?[ \t]*(?:秒|s)|\d{1,2}:[0-5]\d[ \t]*[-－–—~～至到][ \t]*\d{1,2}:[0-5]\d)(?:[ \t]*[（(][^）)\r\n]*[）)])?[ \t]*[：:]?)/gmu;
const fieldLabel = /(?:^|[。；;\r\n])[ \t]*((?:整体风格与规则|整体风格|风格与规则|背景场景|场景|画面|出场角色|人物|角色|道具|动作|镜头|景别|机位|运镜|光影氛围|光线|音效|音乐|旁白|台词|对白|衔接|转场|备注)[ \t]*[：:])/gmu;

function readPromptLines(text: string): PromptLine[] {
  const lines: PromptLine[] = [];
  let label: string | undefined;
  let start = 0;
  for (const match of text.matchAll(fieldLabel)) {
    const next = match[1]!;
    const end = match.index + match[0].length;
    const body = text.slice(start, end - next.length).trim();
    if (label || body) lines.push({ label, text: body });
    start = end;
    label = next;
  }
  const remaining = text.slice(start).trim();
  if (label || remaining) lines.push({ label, text: remaining });
  return lines;
}

export function readBoardPrompt(prompt: string): PromptSection[] {
  const sections: PromptSection[] = [];
  let heading: string | undefined;
  let start = 0;
  // ACT: 只按明确的时间段和已知字段拆分展示，正文按原顺序保留。
  for (const match of prompt.matchAll(timeHeading)) {
    const next = match[1]!;
    const end = match.index + match[0].length;
    const lines = readPromptLines(prompt.slice(start, end - next.length));
    if (heading || lines.length) sections.push({ heading, lines });
    start = end;
    heading = next.trim();
  }
  const lines = readPromptLines(prompt.slice(start));
  if (heading || lines.length) sections.push({ heading, lines });
  return sections;
}
