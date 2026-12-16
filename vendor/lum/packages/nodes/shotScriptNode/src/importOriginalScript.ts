import { createShot, createShotDocument, normalizeShot, originalShotMaxDuration } from "./shotData";
import { mixedAudio, originalDialogue, originalField } from "./originalField";
import { bodyTiming, headingText, originalClockHeading, originalSceneBlock, originalSceneTitle, originalShotHeading, originalTimecodeHeading, seconds, sectionHeader, shotTiming, timeValue } from "./originalLayout";
import { originalTable } from "./originalTable";
import { originalAssetCatalog, originalAssetNames } from "./originalAssetCatalog";
import { originalClip, originalDirection, technicalColumns } from "./originalAnalysis";

export { originalDialogue } from "./originalField";
export { clipHeader, headingText, originalClockHeading, originalSceneBlock, originalShotHeading, originalTimecodeHeading, sectionHeader } from "./originalLayout";

const divider = /^(?:={3,}|-{3,}|\*{3,})$/;
const isBlank = (line: string) => !line.trim() || divider.test(line.trim());

function readSections(body: string[], tag: string) {
  const rows = body.flatMap((line, row) => {
    const heading = headingText(line);
    if (!/^[\[【]\s*\d+(?:\.\d+)?\s*(?:s\b|秒|[-–—~～至])/i.test(heading)) return [];
    const match = sectionHeader.exec(heading);
    if (!match || /^\d+[:：][^|｜]*[|｜]/.test(match[5]!)) throw Error(tag + " 的镜内时段格式错误：" + line.trim());
    return [{ row, from: Number(match[1]), to: Number(match[2]), clockFrom: match[3], clockTo: match[4] }];
  });
  if (rows.length && body.slice(0, rows[0]!.row).some(line => !isBlank(line) && !bodyTiming(line))) {
    throw Error(tag + " 有正文位于首个镜内时段之前，请将其归入对应时段");
  }
  return rows;
}

export function importOriginalScript(source: string, name: string, options?: { onDefaultDuration?: (shotNumber: number) => void }) {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const lines = (originalTable(text) ?? text).split("\n");
  const numbered = lines.some(line => originalShotHeading(line));
  const timecodeOnly = !numbered && !lines.some(line => originalClockHeading(line));
  let origin = 0;
  const starts: { row: number; number: number; tail: string; scene?: string }[] = [];
  let currentScene: string | undefined;
  for (const [row, line] of lines.entries()) {
    currentScene = originalSceneTitle(line) ?? currentScene;
    if (numbered) {
      const heading = originalShotHeading(line);
      if (heading) starts.push({ row, ...heading, scene: currentScene });
    } else {
      const clock = timecodeOnly ? originalTimecodeHeading(line) : originalClockHeading(line);
      if (clock) {
        if (timecodeOnly && !starts.length) origin = clock.from;
        starts.push({ row, number: starts.length + 1, tail: clock.range, scene: currentScene });
      } else if (/^\[\s*\d+[:：]\d+/.test(headingText(line)) || timecodeOnly && bodyTiming(line)?.[1] === "起止时间码") {
        throw Error("分镜时码标题格式有误：" + line.trim());
      }
    }
  }
  if (!starts.length) throw Error("未找到镜号或起止时间码。请使用「第1镜」「SHOT 1」「CLIP 01」等镜头标题、逐镜起止时间码或含镜号列的分镜表格。");
  if (starts.length > 300) throw Error("一张镜头表最多容纳 300 个镜头");
  const catalog = originalAssetCatalog(lines.slice(0, starts[0]!.row));
  const intro = catalog.intro.filter(line => !divider.test(line.trim()));
  const result = createShotDocument();
  result.mode = "original";
  result.originalScript = source;
  result.assets = [...catalog.assets.values()].map(asset => ({ ...asset, id: crypto.randomUUID(), image: null, nodeId: null }));
  const refsAt = intro.findIndex(line => /^\[(?:ASSET[S_ -]*(?:REF(?:ERENCES?)?|LIBRARY)?|CHARACTERS|SCENES|PROPS|CLIPS)\]$/i.test(line.trim()) || originalSceneBlock.test(headingText(line)));
  const frontMatter = refsAt < 0 ? intro : intro.slice(0, refsAt);
  const episodeHeading = /^第[零〇一二三四五六七八九十百\d]+集\s+(.+?)\s*[·•]\s*.*分镜脚本$/;
  const titleLine = frontMatter.find(line => /^(?:(?:TITLE|剧集名称|片名)\s*[:：]|《|分镜脚本\s*[·•]\s*\S)/i.test(headingText(line)) || episodeHeading.test(headingText(line)));
  result.episodeTitle = (titleLine && headingText(titleLine).replace(episodeHeading, "$1").replace(/^(?:(?:TITLE|剧集名称|片名)\s*[:：]|分镜脚本\s*[·•])\s*/i, "")) || name;
  const rulesAt = frontMatter.findIndex(line => /导演摄影与美术硬性红线|DIRECTOR.S TECHNICAL BIBLE/i.test(line));
  result.style = (rulesAt >= 0 ? frontMatter.slice(rulesAt) : frontMatter.filter(line => line !== titleLine &&
    !/^(?:\[META(?:DATA)?\]|(?:EPISODE|剧集编号|DURATION_TARGET|TOTAL_DURATION|总时长参考|集长参考)\s*[:：])/i.test(line.trim())))
    .map(line => line.replace(/^>\s*全局风格\s*[:：]\s*/, "")).join("\n").trim();
  if (result.style.length > 2000 || result.episodeTitle.length > 200) throw Error("片名或全局设定超过镜头表容量，请分卷导入");

  let previousEnd = origin;
  const defaulted: number[] = [];
  for (const [index, { row, number, tail, scene }] of starts.entries()) {
    const header = lines[row]!.trim();
    const tag = "第 " + number + " 镜";
    if (number !== index + 1) throw Error("镜号须从 1 连续排列，预期第 " + (index + 1) + " 镜，读到：" + header);
    let body = lines.slice(row + 1, starts[index + 1]?.row ?? lines.length);
    const footer = body.findIndex(line => originalSceneBlock.test(headingText(line)) ||
      (index === starts.length - 1 && /^(?:(?:导演级实拍)?分镜脚本结束|脚本结束|\[(?:END|END_OF_SCRIPT)\])/.test(line.trim())));
    if (footer !== -1) body = body.slice(0, footer);
    while (body.length && isBlank(body.at(-1)!)) body.pop();
    const first = body.findIndex(line => !isBlank(line));
    body = first < 0 ? [] : body.slice(first);
    const sections = readSections(body, tag);
    const shot = createShot({ shotSize: "见原稿", promptMode: "concat" });
    const timing = shotTiming(tail, body, sections.at(-1)?.to, previousEnd, shot.duration, tag);
    shot.duration = timing.duration;
    if (timing.defaulted) defaulted.push(number);
    const hasCuts = !sections.length && body.some(line => /^(?:切镜时码|CUT_TIMECODES)$/i.test(originalField(line)?.name ?? ""));
    const visuals = [header], cameras: string[] = [], sounds: string[] = [], lights: string[] = [], firstFrame: string[] = [];
    const blocks = sections.length ? sections : [{ row: -1, from: 0, to: shot.duration, clockFrom: undefined, clockTo: undefined }];
    let last = 0;
    for (const [i, section] of blocks.entries()) {
      const heading = section.row < 0 ? "" : body[section.row]!.trim();
      const { from, to, clockFrom, clockTo } = section;
      if (from !== last || to <= last || to > shot.duration || !Number.isSafeInteger(to * 10) ||
        (clockFrom && (seconds(clockFrom) !== Math.round((previousEnd + from) * 10) / 10 || seconds(clockTo!) !== Math.round((previousEnd + to) * 10) / 10))) {
        throw Error(tag + " 的镜内时段不连续或与全片时间码不符：" + heading);
      }
      last = to;
      if (heading) visuals.push(heading);
      let field = "";
      const labeled = new Set<string[]>();
      const segmentLines = body.slice(section.row + 1, blocks[i + 1]?.row ?? body.length);
      if (!segmentLines.some(line => !isBlank(line) && !bodyTiming(line))) throw Error(tag + " 缺少镜头正文" + (heading && "：" + heading));
      for (const line of segmentLines) {
        if (!line.trim()) continue;
        if (bodyTiming(line)) {
          if (hasCuts) visuals.push(line);
          continue;
        }
        const label = originalField(line);
        if (label) field = label.label;
        const content = label ? label.content : line.trim();
        if (field === "混合音轨") {
          const mixed = mixedAudio(content);
          shot.dialogues.push(...mixed.dialogues.map(item => item.value));
          if (mixed.sound) {
            if (heading && !labeled.has(sounds)) { sounds.push(heading); labeled.add(sounds); }
            sounds.push(mixed.sound);
          }
          continue;
        }
        if (/台词|对白|旁白/.test(field)) {
          if (content) shot.dialogues.push(originalDialogue(content, field));
          continue;
        }
        const target = /镜头参数|运镜|机位/.test(field) ? cameras : /声音|音效/.test(field) ? sounds : /光影|布光/.test(field) ? lights : visuals;
        if (heading && target !== visuals && !labeled.has(target)) { target.push(heading); labeled.add(target); }
        target.push(line);
        if (i === 0 && target !== sounds) firstFrame.push(line);
      }
    }
    if (last !== shot.duration) throw Error(tag + " 的最后一个时段没有覆盖到本镜结束");
    previousEnd = Math.round((previousEnd + shot.duration) * 10) / 10;
    shot.description = visuals.join("\n");
    shot.camera = cameras.join("\n");
    shot.sound = sounds.join("\n");
    shot.lighting = lights.join("\n");
    shot.imagePrompt = [result.style, header, sections.length ? body[sections[0]!.row] : "", ...firstFrame].filter(Boolean).join("\n");
    shot.videoPrompt = [result.style, header, body.join("\n")].filter(Boolean).join("\n\n");
    if (scene) shot.originalScene = scene;
    const assetNames = originalAssetNames(body, catalog.assets, tag);
    if (assetNames.length) shot.originalAssets = assetNames;
    if (hasCuts) {
      // 无镜号的摘录可能不带全稿资产字典。编号留在原稿、镜头表与提示词中，不据此创建或绑定资产。
      if (!timecodeOnly && !catalog.assets.size && body.some(line => /^(?:关联资产|ASSETS)\s*[:：].*(?:CHR|SCN|PRP)[-_]\d+/i.test(headingText(line)))) {
        throw Error(tag + " 引用了资产编号，请在第一镜之前补充 [ASSETS_REF] 资产字典");
      }
      const clip = originalClip(shot, result.style, number);
      Object.assign(shot, technicalColumns(clip));
      shot.direction = originalDirection(clip);
      const first = clip.sections[0]!;
      shot.imagePrompt = [result.style, header, ...first.lines.slice(1).filter(line =>
        !/混合音轨|声音|旁白|对白/.test(originalField(line)?.label ?? ""))].filter(Boolean).join("\n");
      const scenes = result.assets.filter(asset => asset.kind === "scene" && assetNames.includes(asset.name));
      if (!scene && scenes.length === 1) shot.originalScene = scenes[0]!.name;
    }
    const stored = normalizeShot(shot, originalShotMaxDuration);
    if ((Object.keys(shot) as (keyof typeof shot)[]).some(key => JSON.stringify(stored[key]) !== JSON.stringify(shot[key]))) {
      throw Error(tag + " 的内容超过当前镜头表字段容量，导入会丢失原文，已停止");
    }
    result.shots.push(shot);
  }
  const spec = intro.join("\n");
  const elapsed = Math.round((previousEnd - origin) * 10) / 10;
  const count = /共\s*(\d+)\s*镜/.exec(spec), total = /总片长\s*[:：]\s*([\d.:：]+)\s*(分(?:钟)?)?(?:\s*(\d+(?:\.\d+)?)\s*秒)?/.exec(spec);
  if (count && Number(count[1]) !== result.shots.length) throw Error("原稿声明的镜数与实际镜头数量不符");
  if (total) {
    const length = total[2] ? Number(total[1]) * 60 + Number(total[3] ?? 0) : timeValue(total[1]!);
    if (!Number.isFinite(length)) throw Error("原稿声明的总片长格式有误：" + total[0]);
    if (length !== elapsed) throw Error("原稿声明的总片长与实际镜头总时长不符");
  }
  for (const line of frontMatter) {
    const declared = /^(?:TOTAL_DURATION|DURATION_TARGET|总时长参考)\s*[:：]\s*(.*)$/i.exec(line.trim());
    if (!declared) continue;
    const parts = /^([^()（）]+?)(?:\s*[（(]([^()（）]+)[）)])?$/.exec(declared[1]!.trim());
    if (!parts || parts.slice(1).some(part => part !== undefined && !Number.isFinite(timeValue(part)))) throw Error("原稿声明的全片时长格式有误：" + line.trim());
    if (parts.slice(1).some(part => part !== undefined && timeValue(part) !== elapsed)) throw Error("原稿声明的全片时长与实际镜头总时长不符：" + line.trim());
  }
  defaulted.forEach(number => options?.onDefaultDuration?.(number));
  return result;
}
