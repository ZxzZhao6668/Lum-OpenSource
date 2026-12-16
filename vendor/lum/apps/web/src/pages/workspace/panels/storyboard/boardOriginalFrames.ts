import { headingText, importOriginalScript, originalClockHeading, originalTimecodeHeading, originalSceneBlock, originalShotHeading, sectionHeader } from "@lum/node-shot-script/importOriginalScript";
import { originalClip, originalSections, type OriginalSection } from "@lum/node-shot-script/originalAnalysis";
import { dialogueText, type Shot, type ShotDocument } from "@lum/node-shot-script/shotData";
import type { BoardFrame } from "./boardTimelineModel";

function clipIdentity(line: string, timecode = false) {
  const header = headingText(line);
  const match = originalShotHeading(header);
  if (match) return { key: "clip:" + String(match.number).padStart(2, "0"), header };
  const clock = originalClockHeading(header) ?? (timecode ? originalTimecodeHeading(header) : undefined);
  if (clock) return { key: `time:${clock.from}-${clock.to}`, header };
}

export function originalClipIdentity(shot: Shot) {
  const identity = clipIdentity(shot.description.split("\n", 1)[0]!, true);
  if (identity) return identity;
  for (const line of shot.videoPrompt.split("\n")) {
    const fromPrompt = clipIdentity(line);
    if (fromPrompt) return fromPrompt;
  }
}

export function originalClipTexts(text: string) {
  const clips = new Map<string, string>();
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const timecode = !lines.some(line => originalShotHeading(line) || originalClockHeading(line));
  let start = 0;
  let key = "";
  for (let i = 0; i <= lines.length; i++) {
    const line = lines[i];
    const next = line === undefined ? undefined : clipIdentity(line, timecode);
    const ended = line === undefined || originalSceneBlock.test(line.trim()) || /^(?:导演级实拍)?分镜脚本结束|^脚本结束/.test(line.trim());
    if (!next && !ended) continue;
    if (key) {
      let end = i;
      while (end > start + 1 && /^(?:={3,})?$/.test(lines[end - 1]!.trim())) end--;
      clips.set(key, lines.slice(start, end).join("\n"));
    }
    key = next?.key ?? "";
    start = i;
  }
  return clips;
}

export function originalShotTemplates(doc: ShotDocument) {
  const templates = new Map<string, Shot>();
  if (doc.mode !== "original" || !doc.originalScript) return templates;
  // 仅用节点自己的解析器重建原始模板作精确比对，旧文件也可直接读取保存的镜头表。
  try {
    const baseline = importOriginalScript(doc.originalScript, doc.episodeTitle);
    for (const [index, shot] of baseline.shots.entries()) {
      const id = doc.writingSync?.shotIds[index];
      if (id) templates.set(id, shot);
      const identity = originalClipIdentity(shot);
      if (identity) templates.set(identity.key, shot);
    }
  } catch {
    // 旧版原稿未满足当前完整文档校验时，保留原有提示词。
  }
  return templates;
}

function sectionDialogues(shot: Shot, sections: OriginalSection[]) {
  const slots = sections.flatMap((section, i) => section.dialogues.map(line => ({ ...line, section: i })));
  const result = sections.map(() => [] as string[]);
  const reserved = new Set<number>();
  const matches = shot.dialogues.map(line => {
    const index = slots.findIndex((slot, i) => !reserved.has(i) && slot.value.kind === line.kind
      && slot.value.speaker === line.speaker && slot.value.text === line.text);
    if (index >= 0) reserved.add(index);
    return index;
  });
  for (const [i, line] of shot.dialogues.entries()) {
    const matched = slots[matches[i]!];
    if (matched) {
      result[matched.section]!.push(matched.text);
      continue;
    }
    const slot = slots.findIndex((_, j) => !reserved.has(j));
    if (slot >= 0) reserved.add(slot);
    const section = slots[slot]?.section ?? slots.at(-1)?.section ?? 0;
    result[section]!.push(dialogueText({ ...shot, dialogues: [line] }));
  }
  return result;
}

export function originalBoardFrames(shot: Shot, template: Shot | undefined, rewrite: (text: string) => string, style = ""): BoardFrame[] | undefined {
  const [header, ...body] = shot.description.split("\n");
  const visuals = header && clipIdentity(header, true)
    ? originalSections(body.join("\n"), { header, duration: shot.duration }) : originalSections(shot.description);
  const sections = [originalClip(template ?? shot, style, 1).sections, visuals].find(rows =>
    rows.at(-1)?.to === shot.duration && rows.every((s, i) => s.from === (rows[i - 1]?.to ?? 0) && s.to > s.from));
  if (!sections) return;
  if (sections.length > 120) throw Error("单镜原稿超过 120 个时段");
  const dialogues = sectionDialogues(shot, sections);
  return sections.map((section, index) => {
    const visual = visuals.find(item => item.from === section.from && item.to === section.to);
    const unsectioned = !visuals.length && index === 0 ? shot.description.trim() : "";
    function field(key: keyof OriginalSection["details"]) {
      const value = shot[key]?.trim() ?? "";
      const fallback = section.details[key].join("；");
      // 镜头表生成分段参数后总有 lens 字段，空单元格也可能是用户主动清空。
      if (!value && shot.lens !== undefined) return "";
      if (value === template?.[key] || !value || value === "见原稿" || value === "原稿未注明") return fallback;
      const rows = value.split("\n");
      if (rows.some(row => /^\d+(?:\.\d+)?s\s*[-–—]\s*\d+(?:\.\d+)?s\s*·/i.test(row))) {
        return rows.flatMap(row => {
          const match = /^(\d+(?:\.\d+)?)s\s*[-–—]\s*(\d+(?:\.\d+)?)s\s*·\s*(.*)$/i.exec(row);
          return match && Number(match[1]) === section.from && Number(match[2]) === section.to ? [match[3]!] : [];
        }).join("\n");
      }
      if (rows.some(row => sectionHeader.test(headingText(row)))) return fallback;
      return value;
    }
    const lens = field("lens"), lighting = field("lighting"), sound = field("sound");
    const transition = sectionHeader.exec(headingText(section.lines[0]!))?.[5];
    const cut = transition && /^(?:切|硬切|回切|叠化)/.test(transition) ? transition : "";
    return {
      id: crypto.randomUUID(), from: section.from, to: section.to,
      scene: rewrite([visual?.lines[0] ?? section.lines[0], ...(unsectioned ? [unsectioned] : (visual ?? section).visuals)].join("\n")),
      shotSize: rewrite(field("shotSize")), camera: rewrite(field("camera")), dialogue: rewrite(dialogues[index]!.join("\n")),
      cut: cut || (index ? "" : "起始"),
      note: rewrite([lens && "镜头参数：" + lens, lighting && "光影：" + lighting, sound && "声音设计：" + sound].filter(Boolean).join("\n")),
    };
  });
}
