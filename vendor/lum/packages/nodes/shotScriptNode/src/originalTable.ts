import { originalField } from "./originalField";
import { originalShotHeading, timeValue } from "./originalLayout";

const metadata = ["number", "duration", "range", "start", "end"];

function columnKind(name: string) {
  const key = name.replace(/\s*[（(](?:秒|s|seconds?)[）)]$/i, "").trim();
  if (/^(?:#|序号|编号|镜号|镜次|镜头(?:号|编号|序号)?|分镜(?:号|编号|序号)|shot(?:\s*(?:no\.?|number|id|#))?|clip|no\.?|num(?:ber)?|id)$/i.test(key)) return "number";
  if (/^(?:(?:单镜|镜头|分镜|持续)?时长|持续时间|duration|length)$/i.test(key)) return "duration";
  if (/^(?:时间(?:码|轴|范围|段|区间)?|起止时间(?:码)?|时段|time(?:code| range)?|timing)$/i.test(key)) return "range";
  if (/^(?:起始|开始|入点)(?:时间(?:码)?)?$|^(?:start(?: time)?|in)$/i.test(key)) return "start";
  if (/^(?:结束|终止|出点)(?:时间(?:码)?)?$|^(?:end(?: time)?|out)$/i.test(key)) return "end";
  if (/^(?:台词|对白|旁白|对话)(?:[·/／、与和](?:旁白|对白|台词|对话))+$/.test(key)) return "对白";
  if (/^(?:shot description|visual description|action description|画面(?:内容描述|说明)|分镜描述|镜头(?:内容|描述|画面))$/i.test(key)) return "画面";
  if (/^(?:dialog|lines?)$/i.test(key)) return "对白";
  return originalField(key + "：")?.label;
}

function pipeCells(line: string, delimiter: string) {
  const text = line.trim();
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\\" && (text[i + 1] === delimiter || text[i + 1] === "\\")) cell += text[++i];
    else if (char === delimiter) { cells.push(cell.trim()); cell = ""; }
    else cell += char;
  }
  cells.push(cell.trim());
  if (cells[0] === "") cells.shift();
  if (cells.at(-1) === "") cells.pop();
  return cells;
}

// Excel 复制为 TSV 时，含换行、制表符或引号的单元格可能带双引号。
function tabRow(lines: string[], at: number) {
  const cells: string[] = [];
  let cell = "", quoted = false;
  for (let end = at; end < lines.length; end++) {
    const line = lines[end]!;
    for (let i = 0; i < line.length; i++) {
      const char = line[i]!;
      if (quoted && char === '"') {
        if (line[i + 1] === '"') { cell += '"'; i++; }
        else if (i + 1 === line.length || line[i + 1] === "\t") quoted = false;
        else throw Error("分镜表第 " + (at + 1) + " 行的引号格式有误。");
      } else if (!quoted && char === "\t") { cells.push(cell.trim()); cell = ""; }
      else if (!quoted && !cell && char === '"') quoted = true;
      else cell += char;
    }
    if (!quoted) return { cells: [...cells, cell.trim()], end };
    cell += "\n";
  }
  throw Error("分镜表第 " + (at + 1) + " 行的单元格引号未闭合。");
}

function tableTime(value: string, row: number) {
  const seconds = timeValue(value);
  if (!Number.isFinite(seconds)) throw Error("分镜表第 " + row + " 行的时间值有误：" + value);
  return seconds;
}

function clockTime(value: string, row: number) {
  const ticks = Math.round(tableTime(value, row) * 10);
  return Math.floor(ticks / 600) + ":" + String(Math.floor(ticks / 10) % 60).padStart(2, "0") + (ticks % 10 ? "." + ticks % 10 : "");
}

function tableShot(cells: string[], names: string[], kinds: (string | undefined)[], index: number, row: number, scene: string) {
  const value = (kind: string) => cells[kinds.indexOf(kind)] ?? "";
  const number = value("number");
  const heading = originalShotHeading(number) ?? originalShotHeading("CLIP " + number);
  if (kinds.includes("number") && (!heading || heading.tail.trim())) throw Error("分镜表第 " + row + " 行缺少有效镜号。");
  const title = ["CLIP " + (heading?.number ?? index)];
  let start = value("start"), end = value("end");
  const range = value("range");
  if (range) {
    const pair = range.split(/\s*(?:--?>|[-–—~～至到])\s*/);
    if (start || end || pair.length !== 2 || !pair[0] || !pair[1]) throw Error("分镜表第 " + row + " 行的起止时间不明确：" + range);
    [start, end] = [pair[0], pair[1]];
  }
  if (start || end) {
    if (!start || !end) throw Error("分镜表第 " + row + " 行缺少起始或结束时间。");
    title.push(clockTime(start, row) + "-" + clockTime(end, row));
  }
  if (value("duration")) title.push(tableTime(value("duration"), row) + "s");
  const body: string[] = [];
  for (const [i, cell] of cells.entries()) {
    const kind = kinds[i];
    if (kind && metadata.includes(kind)) continue;
    if (!cell || /^[-—–]$/.test(cell)) continue;
    const field = kind || names[i]!;
    for (const line of cell.split(/<br\s*\/?>|\n/gi).map(text => text.trim()).filter(Boolean)) {
      if (field === "对白" || field === "旁白") {
        const explicit = originalField(line);
        if (explicit?.label === "旁白" || explicit?.label === "对白") body.push("【" + explicit.label + "】" + explicit.content);
        else body.push("【" + field + "】" + line);
      } else {
        // 保留原列名，让角色、道具、转场等即使共用显示栏目也能按原意阅读。
        const label = originalField(names[i] + "：")?.label === kind ? names[i]! : field;
        body.push("【" + label + "】" + line);
      }
    }
  }
  if (!body.length) throw Error("分镜表第 " + row + " 行没有镜头正文。");
  return [title.join(" | "), ...(scene ? ["【场次】" + scene] : []), ...body].join("\n");
}

function cleanName(name: string) {
  return name.trim().replace(/^\*\*(.+)\*\*$/, "$1");
}

function tableHeader(line: string, row: number) {
  const delimiter = ["\t", "|", "｜"].find(char => line.includes(char));
  if (!delimiter) return;
  const names = (delimiter === "\t" ? line.split("\t") : pipeCells(line, delimiter)).map(cleanName);
  const kinds = names.map(columnKind);
  const shotColumn = names.some(name => /^(?:镜号|镜次|(?:分镜|镜头)(?:号|编号|序号))$/.test(name));
  const contentColumn = kinds.some(kind => kind && !metadata.includes(kind));
  if (names.length < 2 || !(shotColumn || (kinds.filter(Boolean).length >= 2 && contentColumn))) return;
  if (names.some(name => !name || /[【】\[\]]/.test(name) || name.length > 64)) throw Error("分镜表第 " + row + " 行存在空白或无效的列名。");
  for (const kind of metadata) {
    if (kinds.indexOf(kind) !== kinds.lastIndexOf(kind)) throw Error("分镜表的镜号或时间栏目重复，请检查表头。");
  }
  return { delimiter, names, kinds };
}

function sceneHeading(line: string) {
  const text = cleanName(line.trim().replace(/^#{1,6}\s+/, ""));
  return /^(?:第\s*[\d零〇一二两三四五六七八九十百]+\s*[场幕]|场(?:次|景)\s*[:：\d零〇一二两三四五六七八九十百]|(?:INT|EXT)\.|SCENE\s+\d)/i.test(text) ? text : "";
}

/** 仅在发现明确的分镜表头时转换。导入器仍保存用户的原始文稿。 */
export function originalTable(source: string): string | undefined {
  const lines = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  for (const [at, line] of lines.entries()) {
    if (originalShotHeading(line)) return;
    let header = tableHeader(line, at + 1);
    if (!header) continue;
    const blocks = lines.slice(0, at);
    while (blocks.length && !blocks.at(-1)!.trim()) blocks.pop();
    // 模型常把整张表置于 Markdown 代码围栏内。
    const fence = /^\s*(`{3,}|~{3,})(?:markdown|md|tsv|text)?\s*$/i.exec(blocks.at(-1) ?? "")?.[1];
    if (fence) blocks.pop();
    while (blocks.length && !blocks.at(-1)!.trim()) blocks.pop();
    let scene = sceneHeading(blocks.at(-1) ?? "");
    if (scene) blocks.pop();
    let count = 0;
    let emptyTable = true;
    for (let i = at + 1; i < lines.length; i++) {
      const line = lines[i]!;
      if (!line.trim()) continue;
      if (fence && line.trim() === fence && lines.slice(i + 1).every(line => !line.trim())) break;
      const row = i + 1;
      const nextScene = !/[\t|｜]/.test(line) && sceneHeading(line);
      if (nextScene) {
        if (emptyTable) throw Error("分镜表第 " + row + " 行之前的场次没有镜头。");
        scene = nextScene;
        while (i + 1 < lines.length && !lines[i + 1]!.trim()) i++;
        const next = tableHeader(lines[++i] ?? "", i + 1);
        if (!next) throw Error("场次「" + scene + "」缺少分镜表头。");
        header = next;
        emptyTable = true;
        continue;
      }
      const { names, kinds, delimiter } = header;
      const parsed = delimiter === "\t" ? tabRow(lines, i) : { cells: pipeCells(line, delimiter), end: i };
      const { cells } = parsed;
      i = parsed.end;
      if (cells.length !== names.length) throw Error("分镜表第 " + row + " 行有 " + cells.length + " 列，与表头的 " + names.length + " 列不符。");
      if (delimiter !== "\t" && cells.every(cell => /^:?-+:?$/.test(cell))) continue;
      if (cells.every((cell, j) => cleanName(cell) === names[j])) {
        if (emptyTable) throw Error("分镜表第 " + row + " 行之前只有表头，没有镜头行。");
        emptyTable = true;
        continue;
      }
      if (++count > 300) throw Error("一张镜头表最多容纳 300 镜。");
      blocks.push(tableShot(cells, names, kinds, count, row, scene));
      emptyTable = false;
    }
    if (emptyTable) throw Error("分镜表只有表头，请添加镜头行。");
    return blocks.join("\n");
  }
}
