/** 剧本节点与脚本节点共用的剧本数据格式；格式说明见实施记录 dataFormat.md。 */
export type ScriptSectionKey = "outline" | "characters" | "scenes" | "props";
export type ScriptPartKey = ScriptSectionKey | "episodes";

export interface ScriptSetup {
  genres: string[];
  audience: string[];
  roles: string[];
  era: string[];
  highlights: string[];
  style: { label: string; prompt: string };
  episodes: number;
  episodeMinutes: number;
  structure: string;
  extra?: string;
}

export interface EpisodeDesign {
  mode: "protect" | "polish" | "adapt";
  summary: string;
  relationships: { from: string; to: string; relation: string }[];
  beats: { label: string; emotion: string; intensity: number }[];
  foreshadowing: string[];
  logic: string[];
  dialogue: string[];
  visual: string[];
  assets: { name: string; kind: ScriptEntity["kind"]; description: string }[];
}

export interface EpisodeDraft {
  id: string;
  savedAt: string;
  source: string;
  content: string;
  design: EpisodeDesign;
}

export interface EpisodeVersion {
  id: string;
  savedAt: string;
  title: string;
  content: string;
  durationSeconds?: number;
  design?: EpisodeDesign;
  designSource?: string;
}

export interface ScriptEpisode {
  id: string;
  title: string;
  content: string;
  durationSeconds?: number;
  design?: EpisodeDesign;
  designSource?: string;
  draft?: EpisodeDraft;
  versions?: EpisodeVersion[];
}

export function episodeSeconds(document: ScriptDocument, episode?: ScriptEpisode) {
  return episode?.durationSeconds ?? Math.max(1, Math.round((document.setup?.episodeMinutes ?? 3) * 60));
}

/** 正文变化时保留旧设计供对照，避免把失效设计送进拆镜。 */
export function episodeSource(episode: Pick<ScriptEpisode, "title" | "content" | "durationSeconds">) {
  const value = JSON.stringify([episode.title, episode.durationSeconds, episode.content]);
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return value.length + "-" + (hash >>> 0).toString(36);
}

export function episodeDesignPrompt(episode?: ScriptEpisode) {
  const design = episode?.design;
  if (!episode || !design || episode.designSource !== episodeSource(episode)) return "";
  return [
    "本集已采用的编剧设计（以剧本原文为准）",
    design.summary,
    ...design.relationships.map(item => "人物关系：" + item.from + " → " + item.to + " · " + item.relation),
    ...design.beats.map((item, i) => "节拍 " + (i + 1) + "：" + item.label + " · " + item.emotion + " " + item.intensity + "/10"),
    ...design.foreshadowing.map(item => "伏笔：" + item),
    ...design.visual.map(item => "视觉化：" + item),
    ...design.assets.map(item => "资产：" + item.name + " · " + item.description),
  ].join("\n");
}

export interface ScriptDocument {
  lumScript: 1;
  toonflowScript?: 1;
  title: string;
  kind: "script" | "novel";
  createdAt: string;
  updatedAt: string;
  setup: ScriptSetup | null;
  sections: Record<ScriptSectionKey, string>;
  episodes: ScriptEpisode[];
}

export interface ScriptEntity { name: string; kind: "character" | "scene" | "prop"; fields: Record<string, string>; description: string }

export const scriptSections: { key: ScriptSectionKey; label: string; heading: string }[] = [
  { key: "outline", label: "故事大纲", heading: "故事大纲" },
  { key: "characters", label: "人物小传", heading: "人物清单" },
  { key: "scenes", label: "场景设计", heading: "场景清单" },
  { key: "props", label: "道具设计", heading: "道具清单" },
];

export function episodeLabel(kind: ScriptDocument["kind"]) {
  return kind === "novel" ? "章节" : "分集剧本";
}

export function createScriptDocument(title = "未命名剧本", kind: ScriptDocument["kind"] = "script"): ScriptDocument {
  const now = new Date().toISOString();
  return {
    lumScript: 1, toonflowScript: 1, title, kind, createdAt: now, updatedAt: now, setup: null,
    sections: { outline: "", characters: "", scenes: "", props: "" },
    episodes: [],
  };
}

const text = (value: unknown, max = 2_000_000) => typeof value === "string" ? value.slice(0, max) : "";
const strings = (value: unknown) => Array.isArray(value) ? value.filter(item => typeof item === "string").slice(0, 20) as string[] : [];

export const episodeHistoryLimit = 12;

function readDesign(input?: EpisodeDesign): EpisodeDesign | undefined {
  if (!input || !["protect", "polish", "adapt"].includes(input.mode) || !text(input.summary).trim()) return;
  const list = <T>(value: T[]) => Array.isArray(value) ? value.slice(0, 100) : [];
  const notes = (value: string[]) => list(value).map(item => text(item, 4000)).filter(Boolean);
  return {
    mode: input.mode, summary: text(input.summary, 4000),
    relationships: list(input.relationships).flatMap(item => item?.from && item.to && item.relation
      ? [{ from: text(item.from, 120), to: text(item.to, 120), relation: text(item.relation, 4000) }] : []),
    beats: list(input.beats).flatMap(item => item?.label && item.emotion && Number.isFinite(item.intensity)
      ? [{ label: text(item.label, 4000), emotion: text(item.emotion, 120), intensity: Math.min(10, Math.max(0, item.intensity)) }] : []),
    foreshadowing: notes(input.foreshadowing), logic: notes(input.logic), dialogue: notes(input.dialogue), visual: notes(input.visual),
    assets: list(input.assets).flatMap(item => item?.name && ["character", "scene", "prop"].includes(item.kind)
      ? [{ name: text(item.name, 120), kind: item.kind, description: text(item.description, 4000) }] : []),
  };
}

function readStudio(episode: Partial<ScriptEpisode>) {
  function readFields(value: Partial<ScriptEpisode>) {
    const design = readDesign(value.design);
    const seconds = value.durationSeconds;
    return {
      ...(seconds && Number.isFinite(seconds) ? { durationSeconds: Math.min(3600, Math.max(1, Math.round(seconds))) } : {}),
      ...(design ? { design, designSource: text(value.designSource, 64) } : {}),
    };
  }
  const draft = episode.draft;
  const design = readDesign(draft?.design);
  const versions = (Array.isArray(episode.versions) ? episode.versions : []).slice(0, episodeHistoryLimit).flatMap(item =>
    text(item?.id) && typeof item.content === "string" ? [{
      id: text(item.id, 64), savedAt: text(item.savedAt, 40), title: text(item.title, 200), content: text(item.content), ...readFields(item),
    }] : []);
  return {
    ...readFields(episode),
    ...(draft && design && text(draft.id) && text(draft.source) ? { draft: {
      id: text(draft.id, 64), source: text(draft.source, 100), savedAt: text(draft.savedAt, 40), content: text(draft.content), design,
    } } : {}),
    ...(versions.length ? { versions } : {}),
  };
}

/** 读入时宽松修正：缺字段补默认值，不认识的字段丢弃。 */
export function normalizeScriptDocument(value: unknown): ScriptDocument {
  if (!value || typeof value !== "object") throw new Error("剧本文件格式无效");
  const raw = value as Partial<ScriptDocument> & Record<string, unknown>;
  if (raw.lumScript !== 1 && raw.toonflowScript !== 1) throw new Error("不是剧本节点文件");
  const base = createScriptDocument(text(raw.title, 200) || "未命名剧本", raw.kind === "novel" ? "novel" : "script");
  const sections = (raw.sections ?? {}) as Partial<Record<ScriptSectionKey, unknown>>;
  const setup = raw.setup && typeof raw.setup === "object" ? raw.setup as Partial<ScriptSetup> : null;
  return {
    ...base,
    createdAt: text(raw.createdAt, 40) || base.createdAt,
    updatedAt: text(raw.updatedAt, 40) || base.updatedAt,
    setup: setup ? {
      genres: strings(setup.genres), audience: strings(setup.audience), roles: strings(setup.roles), era: strings(setup.era),
      highlights: strings(setup.highlights),
      style: { label: text(setup.style?.label, 100), prompt: text(setup.style?.prompt, 2000) },
      episodes: Number.isFinite(setup.episodes) ? Math.min(100, Math.max(1, Math.round(setup.episodes!))) : 5,
      episodeMinutes: Number.isFinite(setup.episodeMinutes) ? Math.min(60, Math.max(1, setup.episodeMinutes!)) : 3,
      structure: text(setup.structure, 100),
      ...(text(setup.extra, 4000) ? { extra: text(setup.extra, 4000) } : {}),
    } : null,
    sections: { outline: text(sections.outline), characters: text(sections.characters), scenes: text(sections.scenes), props: text(sections.props) },
    episodes: (Array.isArray(raw.episodes) ? raw.episodes : []).slice(0, 200).flatMap((item, index) => {
      if (!item || typeof item !== "object") return [];
      const episode = item as Partial<ScriptEpisode>;
      return [{ id: text(episode.id, 64) || crypto.randomUUID(), title: text(episode.title, 200) || `第${index + 1}集`, content: text(episode.content), ...readStudio(episode) }];
    }),
  };
}

/** 全部分区拼成一份 Markdown，作为节点的文本输出。 */
export function composeScriptMarkdown(document: ScriptDocument) {
  const parts = [`# 《${document.title}》`];
  for (const section of scriptSections) {
    const body = document.sections[section.key].trim();
    if (body) parts.push(`<!-- ${section.label} -->\n${body}`);
  }
  for (const episode of document.episodes) if (episode.content.trim()) parts.push(`<!-- ${episode.title} -->\n${episode.content.trim()}`);
  return parts.join("\n\n---\n\n");
}

export function headingsOf(markdown: string, levels = [2, 3]) {
  const result: { level: number; text: string; line: number }[] = [];
  let fenced = false;
  markdown.split(/\r?\n/).forEach((line, index) => {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const match = !fenced && /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (match && levels.includes(match[1]!.length)) result.push({ level: match[1]!.length, text: match[2]!.replace(/[*_`]/g, ""), line: index });
  });
  return result;
}

/** 按 `## 名字` 切分人物、场景、道具清单，读取 `- **字段**：值`。 */
export function parseEntities(markdown: string, kind: ScriptEntity["kind"]): ScriptEntity[] {
  const blocks = markdown.split(/\r?\n(?=##\s+)/);
  return blocks.flatMap(block => {
    const match = /^##\s+(.+?)\s*$/m.exec(block);
    if (!match || /^#{3,}/.test(block.trimStart())) return [];
    const name = match[1]!.replace(/[*_`]/g, "").trim();
    if (!name || /清单|小传|设计$/.test(name) && block.trim().split(/\r?\n/).length < 2) return [];
    const fields: Record<string, string> = {};
    for (const line of block.split(/\r?\n/)) {
      const field = /^\s*[-*]\s*\*\*(.+?)\*\*\s*[:：]\s*(.+)$/.exec(line);
      if (field) fields[field[1]!.trim()] = field[2]!.trim();
    }
    const description = block.slice(match.index + match[0].length).trim();
    return [{ name, kind, fields, description }];
  });
}

export function scriptEntities(document: ScriptDocument) {
  return [
    ...parseEntities(document.sections.characters, "character"),
    ...parseEntities(document.sections.scenes, "scene"),
    ...parseEntities(document.sections.props, "prop"),
  ];
}

/** 给图片模型的一段简短描述：优先取外形、设定类字段。 */
export function entityBrief(entity: ScriptEntity, limit = 400) {
  const preferred = ["视觉要点", "外形", "外观", "形象", "造型", "人物设定", "类型", "空间对行动的限制", "可复用动作位置", "戏剧作用", "使用边界", "材质"];
  const picked = preferred.flatMap(key => entity.fields[key] ? [`${key}：${entity.fields[key]}`] : []);
  const value = (picked.length ? picked.join("；") : entity.description.replace(/[*#>-]/g, " ")).replace(/\s+/g, " ").trim();
  return value.length > limit ? value.slice(0, limit) + "…" : value;
}

export function setupSummary(setup: ScriptSetup | null) {
  if (!setup) return "";
  const join = (items: string[]) => items.filter(Boolean).join("、");
  return [
    setup.genres.length && `题材：${setup.genres.join(" + ")}`,
    setup.audience.length && `目标受众：${join(setup.audience)}`,
    setup.roles.length && `角色设定：${join(setup.roles)}`,
    setup.era.length && `时代背景：${join(setup.era)}`,
    setup.highlights.length && `核心看点：${join(setup.highlights)}`,
    setup.style.label && `画风：${setup.style.label}${setup.style.prompt ? `（${setup.style.prompt}）` : ""}`,
    `剧本结构：${setup.episodes} 集 × 每集 ${setup.episodeMinutes} 分钟${setup.structure ? ` · ${setup.structure}` : ""}`,
    setup.extra && `补充：${setup.extra}`,
  ].filter(Boolean).join("\n");
}
