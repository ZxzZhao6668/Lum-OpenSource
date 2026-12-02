import { analysisPath, type AnalysisResult, type AnalysisScene } from "./videoAnalysis";

export const shortDramaLimits = { scenes: 100, shots: 300, shotMs: 120000, subtitleBytes: 2 * 1024 ** 2, artifactBytes: 8 * 1024 ** 2 };

export type SubtitleFormat = "srt" | "vtt";
export type SubtitleSource = { path: string; name: string; format: SubtitleFormat };
export type SubtitleCue = {
  id: number;
  startMs: number;
  endMs: number;
  text: string;
  speaker: string;
  timecodes?: [start: string, end: string];
  voiceKind?: "OS" | "VO";
};
type ParsedCue = SubtitleCue & { displayText: string };
export type ShortDramaShot = {
  name: string;
  startMs: number;
  endMs: number;
  prompt: string;
  dialogue: string;
  imagePath?: string;
  subtitleIds: number[];
};
export type ShortDramaDraft = {
  version: 1;
  title: string;
  sourcePath: string;
  subtitlePath: string;
  subtitles: SubtitleCue[];
  scenes: { name: string; shots: ShortDramaShot[] }[];
};

export function shortDramaArtifactPath(id: string) {
  if (/^[a-zA-Z0-9_-]{1,160}$/.test(id)) return `assets/${id}/shortDrama.json`;
}

export function subtitleFormat(name: string): SubtitleFormat | undefined {
  const extension = name.split(".").at(-1)?.toLowerCase();
  if (extension === "srt" || extension === "vtt") return extension;
}

function decodeSubtitles(buffer: ArrayBuffer) {
  if (!buffer.byteLength || buffer.byteLength > shortDramaLimits.subtitleBytes) throw new Error("字幕文件须大于 0 字节，且不能超过 2 MB");
  const bytes = new Uint8Array(buffer);
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
    : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  try {
    return new TextDecoder(encoding, { fatal: true }).decode(bytes);
  } catch {
    if (encoding === "utf-8") {
      try { return new TextDecoder("gb18030", { fatal: true }).decode(bytes); } catch { /* Invalid text. */ }
    }
    throw new Error("无法识别字幕编码，请另存为 UTF-8 后重新选择");
  }
}

function parseTimestamp(value: string, format: SubtitleFormat) {
  const match = /^(?:(\d{2,}):)?([0-5]\d):([0-5]\d)([.,])(\d{1,3})$/.exec(value);
  if (!match || (format === "srt" && !match[1]) || (format === "vtt" && (match[4] !== "." || match[5].length !== 3))) return Number.NaN;
  return ((Number(match[1] || 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 + Number(match[5].padEnd(3, "0"));
}

function cleanCueText(value: string) {
  const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", nbsp: "\u00a0", lrm: "\u200e", rlm: "\u200f" };
  return value
    .replace(/<\/?(?:b|i|u|s|font|c|v|lang|ruby|rt)(?:[. \t][^<>]*)?>|<(?:(?:\d{2,}:)?\d{2}:\d{2}\.\d{3})>/gi, "")
    .replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_token, name: string) => entities[name])
    .trim();
}

function readVoiceLabel(label: string): Pick<SubtitleCue, "speaker" | "voiceKind"> {
  const annotation = /^(.*?)[ \t]*(?:\(([^()]+)\)|（([^（）]+)）|\[([^\[\]]+)\]|【([^【】]+)】)$/.exec(label);
  const marker = (annotation?.[2] ?? annotation?.[3] ?? annotation?.[4] ?? annotation?.[5] ?? label).trim();
  const voiceKind = /^O\.?S\.?$/i.test(marker) ? "OS" : /^V\.?O\.?$/i.test(marker) ? "VO" : undefined;
  if (voiceKind) return { speaker: annotation?.[1].trim() || "待核对", voiceKind };
  return { speaker: label };
}

function readCueEvidence(text: string, voice: string) {
  if (voice) return { ...readVoiceLabel(voice), displayText: text };
  // ACT: 仅采用单行字幕中的显式标签，普通冒号和类似 [门响] 的音效不当作说话人证据。
  const bracketed = /^(?:\[([^\]\r\n]{1,80})\]|【([^】\r\n]{1,80})】|\(([^()\r\n]{1,80})\)|（([^（）\r\n]{1,80})）)[ \t]*([:：])?[ \t]*([^\s:：][^\r\n]*)$/.exec(text);
  if (bracketed) {
    const label = (bracketed[1] ?? bracketed[2] ?? bracketed[3] ?? bracketed[4]).trim();
    const evidence = readVoiceLabel(label);
    if (label && (evidence.voiceKind || (bracketed[5] && (bracketed[1] || bracketed[2])))) {
      return { ...evidence, displayText: bracketed[6] };
    }
  }
  const labelled = /^([^\r\n:：]{1,80})[:：][ \t]*(\S[^\r\n]*)$/.exec(text);
  if (labelled) {
    const evidence = readVoiceLabel(labelled[1].trim());
    if (evidence.voiceKind) return { ...evidence, displayText: labelled[2] };
  }
  return { speaker: "待核对", displayText: text };
}

export function subtitleSpeaker(cue: Pick<SubtitleCue, "speaker" | "voiceKind">) {
  return cue.voiceKind ? `${cue.speaker}（${cue.voiceKind}）` : cue.speaker;
}

export function parseSubtitles(buffer: ArrayBuffer, format: SubtitleFormat): ParsedCue[] {
  const lines = decodeSubtitles(buffer).replace(/^\ufeff/, "").split(/\r\n?|\n/);
  let line = 0;
  if (format === "vtt") {
    if (!/^WEBVTT(?:[ \t].*)?$/.test(lines[0]?.trim() ?? "")) throw new Error("VTT 字幕缺少 WEBVTT 文件头");
    line++;
    while (line < lines.length && lines[line].trim() && !lines[line].includes("-->")) line++;
  }
  const subtitles: ParsedCue[] = [];
  while (line < lines.length) {
    if (!lines[line].trim()) { line++; continue; }
    const first = line;
    while (line < lines.length && lines[line].trim()) line++;
    const block = lines.slice(first, line);
    if (format === "vtt" && /^(?:NOTE(?:[ \t]|$)|(?:STYLE|REGION)[ \t]*$)/.test(block[0])) continue;
    const timingIndex = block[0].includes("-->") ? 0 : 1;
    const timing = /^(\S+)[ \t]*-->[ \t]*(\S+)(?:[ \t]+.*)?$/.exec(block[timingIndex]?.trim() ?? "");
    const startMs = parseTimestamp(timing?.[1] ?? "", format);
    const endMs = parseTimestamp(timing?.[2] ?? "", format);
    const text = block.slice(timingIndex + 1).join("\n");
    if (!timing || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || endMs <= startMs || !text.trim()) {
      throw new Error(`字幕第 ${first + 1} 行的时间码或正文无效`);
    }
    const voices = format === "vtt" ? [...text.matchAll(/<v(?:\.[^<>\s]+)*[ \t]+([^<>]+)>/g)] : [];
    const tag = voices[0];
    const closeVoice = tag ? text.indexOf("</v>", tag.index + tag[0].length) : -1;
    const voice = tag && voices.length === 1 && !cleanCueText(text.slice(0, tag.index))
      && (closeVoice < 0 || !cleanCueText(text.slice(closeVoice + 4))) ? cleanCueText(tag[1]) : "";
    const displayText = cleanCueText(text) || text;
    const evidence = voices.length && !voice ? { speaker: "待核对", displayText } : readCueEvidence(displayText, voice);
    subtitles.push({ id: subtitles.length + 1, startMs, endMs, timecodes: [timing[1], timing[2]], text, ...evidence });
  }
  if (!subtitles.length) throw new Error("字幕中没有带时间码的正文");
  return subtitles;
}

function shotTime(scene: AnalysisScene, offsetMs: number) {
  return { startMs: Math.round(scene.start * 1000) + offsetMs, endMs: Math.round(scene.end * 1000) + offsetMs };
}

export function makeShortDramaDraft(
  result: AnalysisResult, source: string, title: string, subtitle: SubtitleSource, cues: ParsedCue[], visualNotes?: AnalysisResult,
): ShortDramaDraft {
  const offset = Math.round((result.sourceVideoOffset ?? 0) * 1000);
  const originalOffset = Math.round((visualNotes?.sourceVideoOffset ?? 0) * 1000);
  const annotations = new Map(visualNotes?.scenes.map(scene => {
    const { startMs, endMs } = shotTime(scene, originalOffset);
    return [`${startMs}:${endMs}`, scene.annotation];
  }));
  const sorted = [...cues].sort((a, b) => a.startMs - b.startMs || a.id - b.id);
  const dialogueOwners = new Set<number>();
  let dialogueSize = 0;
  const shots = result.scenes.map((scene, index): ShortDramaShot => {
    const { startMs, endMs } = shotTime(scene, offset);
    const annotation = annotations.get(`${startMs}:${endMs}`);
    const matched = sorted.filter(cue => cue.startMs < endMs && cue.endMs > startMs);
    const dialogue = matched.flatMap(cue => {
      // ACT: 同一句原字幕关联所有相交镜头，仅在第一个镜头填写草稿对白，避免导入后重复配音。
      if (dialogueOwners.has(cue.id)) return [];
      dialogueOwners.add(cue.id);
      return [`${subtitleSpeaker(cue)}：${cue.displayText}`];
    }).join("\n");
    dialogueSize += dialogue.length;
    if (dialogueSize > 2 * 1024 ** 2) throw new Error("字幕重复覆盖了过多镜头，请检查字幕时间范围或将视频分段");
    return {
      name: `镜头 ${index + 1}`, startMs, endMs,
      prompt: annotation
        ? [annotation.description, annotation.shotSize && `景别：${annotation.shotSize}`,
          annotation.cameraAngle && `视角：${annotation.cameraAngle}`, annotation.movement && `运镜：${annotation.movement}`].filter(Boolean).join("\n")
        : "",
      dialogue, imagePath: scene.image, subtitleIds: matched.map(cue => cue.id),
    };
  });
  return {
    version: 1, title, sourcePath: analysisPath(source), subtitlePath: analysisPath(subtitle.path),
    subtitles: cues.map(({ displayText, ...cue }) => cue),
    scenes: [{ name: "场次 1", shots }],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isWorkspacePath(value: unknown): value is string {
  return typeof value === "string" && !/[:\\\x00-\x1f]/.test(value)
    && value.split("/").every(part => part && part !== "." && part !== "..");
}

function isTimeRange(value: Record<string, unknown>): value is { startMs: number; endMs: number } & Record<string, unknown> {
  return typeof value.startMs === "number" && Number.isSafeInteger(value.startMs) && value.startMs >= 0
    && typeof value.endMs === "number" && Number.isSafeInteger(value.endMs) && value.endMs > value.startMs;
}

function matchesTimecode(value: unknown, milliseconds: number) {
  return typeof value === "string" && (parseTimestamp(value, "srt") === milliseconds || parseTimestamp(value, "vtt") === milliseconds);
}

export function validateShortDramaDraft(value: unknown): asserts value is ShortDramaDraft {
  if (!isRecord(value) || value.version !== 1 || typeof value.title !== "string" || !value.title.trim()
    || !isWorkspacePath(value.sourcePath) || !isWorkspacePath(value.subtitlePath) || !Array.isArray(value.subtitles)
    || !Array.isArray(value.scenes) || !value.scenes.length || value.scenes.length > shortDramaLimits.scenes) {
    throw new Error("请填写剧名并保留有效的视频、字幕和场次");
  }
  const ids = new Set<number>();
  for (const cue of value.subtitles) {
    if (!isRecord(cue) || typeof cue.id !== "number" || !Number.isSafeInteger(cue.id) || cue.id < 1 || ids.has(cue.id)
      || !isTimeRange(cue) || typeof cue.text !== "string" || !cue.text.trim() || typeof cue.speaker !== "string"
      || (cue.voiceKind !== undefined && cue.voiceKind !== "OS" && cue.voiceKind !== "VO")
      || (cue.timecodes !== undefined && (!Array.isArray(cue.timecodes) || cue.timecodes.length !== 2
        || !matchesTimecode(cue.timecodes[0], cue.startMs) || !matchesTimecode(cue.timecodes[1], cue.endMs)))) {
      throw new Error("拆解草稿的原字幕无效");
    }
    ids.add(cue.id);
  }
  let previousEnd = 0;
  let total = 0;
  for (const scene of value.scenes) {
    if (!isRecord(scene) || typeof scene.name !== "string" || !scene.name.trim() || !Array.isArray(scene.shots)
      || !scene.shots.length || (total += scene.shots.length) > shortDramaLimits.shots) throw new Error("请填写场次名称并保留每场镜头");
    for (const shot of scene.shots) {
      if (!isRecord(shot) || typeof shot.name !== "string" || !shot.name.trim() || typeof shot.prompt !== "string"
        || typeof shot.dialogue !== "string" || !isTimeRange(shot) || shot.startMs < previousEnd || shot.endMs - shot.startMs > shortDramaLimits.shotMs
        || (shot.imagePath !== undefined && !isWorkspacePath(shot.imagePath))
        || !Array.isArray(shot.subtitleIds) || shot.subtitleIds.some(id => !ids.has(id))) {
        throw new Error("请检查镜头名称、时间范围和字幕引用");
      }
      previousEnd = shot.endMs;
    }
  }
}
