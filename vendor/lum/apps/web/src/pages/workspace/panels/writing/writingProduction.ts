import type { FilmEntry, FilmMemory } from "@lum/node-shared/filmMemory";
import type { WritingScriptContext } from "@lum/node-shot-script/shotData";
import { noteLabels, type StudioNote } from "./writingStudio";

export interface WritingBoardOptions {
  canvasPath: string;
  workId: string;
  title: string;
  series: boolean;
  episodes: { id: string; name: string; linked: boolean; empty: boolean }[];
}

export type WritingBoardTarget = Pick<WritingBoardOptions, "canvasPath" | "workId"> & { episodeId: string };

export interface WritingProduction {
  outline: string;
  episodeOutline?: string;
  board?: WritingBoardTarget;
  notes: StudioNote[];
  assets: boolean;
  handbook: boolean;
}

function noteText(note: StudioNote) {
  const relation = note.kind === "relation" ? [note.from, note.to].filter(Boolean).join(" · ") : "";
  return [relation, note.body.trim()].filter(Boolean).join("｜");
}

export function writingAssets(notes: StudioNote[]): WritingScriptContext["assets"] {
  return notes.flatMap(({ kind, title, body }) => {
    if (kind !== "character" && kind !== "scene" && kind !== "prop") return [];
    const name = title.replaceAll("@", "").trim();
    if (!name || name.length > 80) throw Error("角色、场景和道具需有名称，每项最多 80 字。");
    return [{ kind, name, description: body.trim() }];
  });
}

export function writingScriptContext(data: WritingProduction): Omit<WritingScriptContext, "sourceId"> | undefined {
  const assets = writingAssets(data.notes);
  const names = new Set(assets.map(asset => asset.name));
  if (names.size !== assets.length) throw Error("脚本通过 @名称 区分资产，请先为同名资产改名或仅选择其中一项。");
  if (assets.length > 200 || assets.some(asset => asset.description.length > 2000)) {
    throw Error("脚本最多关联 200 个资产，每个资产的说明最多 2000 字，请精简后送入。");
  }
  const settings: string[] = [], details: string[] = [];
  if (data.outline.trim()) details.push("全剧大纲｜" + data.outline.trim());
  if (data.episodeOutline?.trim()) details.push("分集大纲｜" + data.episodeOutline.trim());
  for (const note of data.notes) {
    if (["character", "scene", "prop"].includes(note.kind)) continue;
    const target = note.kind === "world" || note.kind === "style" ? settings : details;
    target.push([noteLabels[note.kind], note.title.trim(), noteText(note)].filter(Boolean).join("｜"));
  }
  if (!details.length && !settings.length && !assets.length) return;
  return { notes: details.join("\n"), guidance: settings.join("\n"), assets };
}

export function mergeWritingHandbook(saved: FilmMemory, data: WritingProduction) {
  const book = { ...saved, entries: [...saved.entries] };
  let added = 0, skipped = 0, shortened = 0;
  const limit = (value: string, max: number) => {
    if (value.length <= max) return value;
    shortened++;
    return value.slice(0, max - 1) + "…";
  };
  const fill = (key: "world" | "style" | "story", value: string) => {
    if (!value) return;
    if (book[key].trim()) { skipped++; return; }
    book[key] = limit(value, 1200);
    added++;
  };
  fill("story", data.outline.trim());
  for (const key of ["world", "style"] as const) {
    fill(key, data.notes.filter(note => note.kind === key)
      .map(note => [note.title.trim(), note.body.trim()].filter(Boolean).join("｜")).filter(Boolean).join("\n"));
  }
  for (const note of data.notes) {
    if (note.kind === "world" || note.kind === "style") continue;
    const kind: FilmEntry["kind"] = note.kind === "character" ? "角色" : note.kind === "scene" ? "场景" : note.kind === "prop" ? "道具" : "剧情";
    const name = note.title.replaceAll("@", "").trim();
    const text = noteText(note);
    if (!name || name.length > 100 || !text || book.entries.length >= 100
      || book.entries.some(item => item.kind === kind && item.name.trim() === name)) {
      skipped++;
      continue;
    }
    const keywords = [note.from, note.to].filter(Boolean).join("、").slice(0, 250);
    book.entries.push({ id: crypto.randomUUID(), kind, name, keywords, text: limit(text, 1200) });
    added++;
  }
  const report = [
    "导演手册新增 " + added + " 项",
    skipped && "跳过 " + skipped + " 项（已有设定、内容不完整或超出手册容量）",
    shortened && shortened + " 项仅保留前 1200 字",
    !book.enabled && "手册未启用，生成时不会自动附加",
  ].filter(Boolean).join("，");
  return { book, added, report };
}
