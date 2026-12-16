import { importOriginalScript, originalClockHeading, originalShotHeading, originalTimecodeHeading } from "./importOriginalScript";
import { originalClip, originalDirection, technicalColumns } from "./originalAnalysis";
import { originalField } from "./originalField";
import { assetKindLabels, createShotDocument, shotCountLimit, type Shot, type ShotDocument, type WritingScriptContext } from "./shotData";
import { directionKeys, promptSource, shotStamp, type ShotDirection } from "./shotDirection";

export interface WritingSyncInput {
  sourceId: string;
  textNodeId?: string;
  title: string;
  text: string;
  assets?: WritingScriptContext["assets"];
}
export interface WritingSyncSummary {
  added: number;
  updated: number;
  retained: number;
  conflicts: number;
  assetsAdded: number;
  total: number;
  changed: boolean;
}
export type WritingSyncResult = { document: ShotDocument; summary: WritingSyncSummary };
export type WritingSyncHandler = (input: WritingSyncInput, signal?: AbortSignal) => Promise<WritingSyncResult>;

function same(a: unknown, b: unknown) {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

function parse(text: string, title: string) {
  const doc = importOriginalScript(text, title, {
    onDefaultDuration(number) { throw Error("第 " + number + " 镜缺少起止时间码或单镜时长"); },
  });
  for (const [i, shot] of doc.shots.entries()) {
    if (shot.lens !== undefined) continue;
    const clip = originalClip(shot, doc.style, i + 1);
    Object.assign(shot, technicalColumns(clip));
    if (clip.sections.length > 1 && clip.sections.length <= 120) shot.direction = originalDirection(clip);
  }
  return doc;
}

// 旧版按原稿导入时只保存了原文，先从镜号或全片时码找回本地 ID，不能依赖当前的表格行号。
function legacyLinks(local: Shot[], before: Shot[]) {
  function key(line: string) {
    const number = originalShotHeading(line)?.number;
    if (number) return "clip:" + String(number).padStart(2, "0");
    const clock = originalClockHeading(line) ?? originalTimecodeHeading(line);
    if (clock) return "time:" + clock.from + "-" + clock.to;
  }
  const ids = new Map<string, string>();
  for (const shot of local) {
    const mark = key(shot.description.split("\n", 1)[0]!) || shot.videoPrompt.split("\n").map(key).find(Boolean);
    if (!mark) continue;
    if (ids.has(mark)) throw Error("脚本中存在重复原稿镜号，无法确认对应镜头，已保留原稿");
    ids.set(mark, shot.id);
  }
  const links = before.map(shot => {
    const mark = key(shot.description.split("\n", 1)[0]!);
    const id = mark && ids.get(mark);
    if (!id) throw Error("旧版脚本中有镜头已删除或原镜号已修改，无法安全关联，已保留现有脚本");
    return [id, mark] as const;
  });
  return { shotIds: links.map(([id]) => id), legacyKeys: Object.fromEntries(links) };
}

// 镜号和全片时码会随插镜、重排变化。先匹配唯一的画面、对白，再尝试剩余的单处修改。
function anchors(shot: Shot) {
  const clean = (text: string) => text.replace(/\d{1,3}[:：]\d\d[:：]\d\d(?:\.\d+)?/g, "").replace(/\s/g, "");
  const visual = shot.description.split("\n").slice(1).filter(line => {
    const field = originalField(line);
    return field?.label === "画面" || !field && !/^(?:起止时间码|单镜时长)/.test(line);
  });
  const words = JSON.stringify(shot.dialogues);
  const scene = clean(visual.join("\n"));
  const full = [scene, words, shot.lens, shot.camera, shot.lighting, shot.sound, shot.originalAssets];
  return [clean(JSON.stringify(full)), scene && scene + words, scene, clean(shot.direction?.purpose ?? ""), shot.dialogues.length ? words : "", clean(shot.direction?.action ?? "")];
}

function matchShots(before: Shot[], after: Shot[], activeCount: number) {
  const prior = before.map(anchors), next = after.map(anchors);
  const matches = new Map<number, number>(), used = new Set<number>();
  function link(index: number, previous: number) {
    matches.set(index, previous);
    used.add(previous);
  }
  for (const key of prior[0]?.keys() ?? []) {
    const unique = new Map<string, number>();
    prior.forEach((values, i) => {
      const value = values[key];
      if (value && !used.has(i)) unique.set(value, unique.has(value) ? -1 : i);
    });
    const incoming = next.map(values => values[key]);
    incoming.forEach((value, i) => {
      const previous = value && unique.get(value);
      if (typeof previous === "number" && previous >= 0 && !matches.has(i) && incoming.indexOf(value) === incoming.lastIndexOf(value)) link(i, previous);
    });
  }
  next.forEach((values, i) => {
    if (i < activeCount && !matches.has(i) && !used.has(i) && same(prior[i], values)) link(i, i);
  });
  if (activeCount === next.length && [...matches].every(([i, j]) => i === j)) {
    if (matches.size === next.length - 1) {
      const last = next.findIndex((_, i) => !matches.has(i));
      link(last, last);
    }
  }
  return matches;
}

function mergeShot(base: Shot, current: Shot, incoming: Shot, doc: ShotDocument, summary: WritingSyncSummary, stale: boolean) {
  function merge<T>(before: T, local: T, next: T, locked = false): T {
    if (same(local, next) || same(before, next)) return local;
    if (!locked && same(before, local)) return next;
    summary.conflicts++;
    return local;
  }
  const shot = { ...current };
  const grid = doc.grid?.shots[shot.id];
  const keepTime = !!current.directionDraft || !!current.direction && !same(base.direction?.beats, current.direction.beats)
    || current.description !== base.description && /切镜时码|CUT_TIMECODES/i.test(current.description)
    || !!grid?.beats.some(beat => beat.time >= incoming.duration);
  shot.duration = merge(base.duration, current.duration, incoming.duration, keepTime);
  const timeConflict = shot.duration !== incoming.duration;
  for (const key of ["description", "shotSize", "lens", "lighting", "camera", "dialogues", "sound", "originalAssets", "originalScene", "imagePrompt", "videoPrompt"] as const) {
    const keep = (stale && (key === "imagePrompt" || key === "videoPrompt")) || (timeConflict && key !== "originalAssets" && key !== "originalScene");
    Object.assign(shot, { [key]: merge(base[key], current[key], incoming[key], keep) });
  }
  const locked = current.directionLocks ?? [];
  if (base.direction && current.direction && incoming.direction) {
    const plan: ShotDirection = { ...current.direction };
    for (const key of directionKeys) plan[key] = merge(base.direction[key], plan[key], incoming.direction[key], locked.includes(key));
    if (plan.beats.length === base.direction.beats.length && plan.beats.length === incoming.direction.beats.length
      && plan.beats.every((beat, i) => [base.direction!, incoming.direction!].every(source =>
        source.beats[i]!.from === beat.from && source.beats[i]!.to === beat.to))) {
      plan.beats = plan.beats.map((beat, i) => {
        const result = { ...beat };
        for (const key of ["acting", "camera", "sound"] as const) result[key] = merge(base.direction!.beats[i]![key], beat[key], incoming.direction!.beats[i]![key]);
        return result;
      });
    } else plan.beats = merge(base.direction.beats, plan.beats, incoming.direction.beats, timeConflict);
    shot.direction = plan;
  } else {
    shot.direction = merge(base.direction, current.direction, incoming.direction, timeConflict || !!locked.length);
  }
  // 本地改过的提示词沿用既有确认指纹。内容已变时，继续由脚本节点要求核对。
  if (!stale && shot.imagePrompt === incoming.imagePrompt && shot.videoPrompt === incoming.videoPrompt
    && promptSource(shot, doc) === promptSource(incoming, doc)) shot.promptSource = promptSource(shot, doc);
  if (!same(current, shot)) summary.updated++;
  return shot;
}

/** 只生成待保存的快照。磁盘修订号、进行中任务和持久化仍由节点负责。 */
export function syncWritingScript(previous: ShotDocument | undefined, input: WritingSyncInput): WritingSyncResult {
  if (!input.sourceId.trim() || input.sourceId.length > 200 || input.title.length > 200 || input.text.length > 100000
    || input.textNodeId !== undefined && (!input.textNodeId || input.textNodeId.length > 64)) throw Error("拍摄稿来源、标题或正文长度无效");
  const local = previous ?? createShotDocument();
  const link = local.writingSync;
  if (link && link.sourceId !== input.sourceId || local.sourceNodeId && input.textNodeId && local.sourceNodeId !== input.textNodeId) {
    throw Error("脚本节点已关联另一份稿件，已保留原有镜头");
  }
  if ((link || local.shots.length) && (local.mode !== "original" || !local.originalScript
    || !link && local.sourceNodeId !== input.textNodeId && local.originalScript !== input.text)) {
    throw Error("脚本中已有镜头，但无法核实对应的拍摄原稿，已保留原有脚本");
  }
  const incoming = parse(input.text, input.title);
  const before = !local.originalScript ? createShotDocument() : local.originalScript === input.text && link?.title === input.title
    ? incoming : parse(local.originalScript, link?.title ?? local.episodeTitle);
  const { shotIds: priorIds, legacyKeys } = link ?? legacyLinks(local.shots, before.shots);
  const byId = new Map(local.shots.map(shot => [shot.id, shot]));
  if (priorIds.length !== before.shots.length || byId.size !== local.shots.length) throw Error("脚本镜头关联记录不完整，已停止同步");
  const summary: WritingSyncSummary = { added: 0, updated: 0, retained: 0, conflicts: 0, assetsAdded: 0, total: 0, changed: false };
  const document: ShotDocument = {
    ...local, mode: "original", originalScript: input.text, sourceNodeId: input.textNodeId ?? local.sourceNodeId,
    episodeTitle: local.episodeTitle === before.episodeTitle ? incoming.episodeTitle : local.episodeTitle,
    style: local.style === before.style ? incoming.style : local.style,
    assets: [...local.assets], shots: [],
  };
  const originals = new Map(before.assets.map(asset => [asset.name, asset]));
  const labels = new Set(incoming.assets.map(asset => asset.name));
  const assets = [...incoming.assets, ...(input.assets ?? []).filter(asset => !labels.has(asset.name))];
  // 设定不一定写进了原稿字典。记录上次实际导入的说明，保护本地改词和已经绑定的图片。
  const assetStamps = new Map(Object.entries(link?.assetStamps ?? {}).filter(([id]) => local.assets.some(item => item.id === id)));
  const stamp = (asset: WritingScriptContext["assets"][number]) => shotStamp([asset.kind, asset.name, asset.description]);
  for (const [i, asset] of assets.entries()) {
    if (!asset.name.trim() || asset.name.length > 80 || asset.description.length > 2000 || !Object.hasOwn(assetKindLabels, asset.kind)) {
      throw Error("写作关联的资产缺少名称、类型或超过长度限制");
    }
    const index = document.assets.findIndex(item => item.name === asset.name);
    const existing = document.assets[index];
    if (existing) {
      if (existing.kind !== asset.kind) throw Error("脚本中「" + asset.name + "」的资产类型不一致，请先核对");
      const base = originals.get(asset.name);
      const prior = assetStamps.get(existing.id) ?? (i < incoming.assets.length && base ? stamp(base) : undefined);
      if (prior && prior !== stamp(asset) && existing.description !== asset.description) {
        if (stamp(existing) === prior) document.assets[index] = { ...existing, description: asset.description };
        else summary.conflicts++;
      }
      if (prior || existing.description === asset.description) assetStamps.set(existing.id, stamp(asset));
      continue;
    }
    const id = crypto.randomUUID();
    assetStamps.set(id, stamp(asset));
    document.assets.push({ id, name: asset.name, kind: asset.kind, description: asset.description, image: null, nodeId: null });
    summary.assetsAdded++;
  }
  if (document.assets.length > 200) throw Error("合并后超过 200 项资产，请减少写作关联的资产");
  const baseline = before.shots.map((shot, i) => ({ ...shot, id: priorIds[i]! }));
  // 只为仍在本地的已移除镜头保留旧稿，重新插回时沿用其 ID 和手改比对依据。
  baseline.push(...(link?.removed ?? []).filter(shot => byId.has(shot.id)));
  const matches = local.originalScript === input.text ? new Map(priorIds.map((_, i) => [i, i]))
    : matchShots(baseline, incoming.shots, priorIds.length);
  const shotIds = incoming.shots.map((shot, i) => {
    const index = matches.get(i);
    if (index === undefined) {
      shot.promptSource = promptSource(shot, document);
      document.shots.push(shot);
      summary.added++;
      return shot.id;
    }
    const base = baseline[index]!, id = base.id, current = byId.get(id);
    if (!current) { summary.conflicts++; return id; }
    const stale = !!current.promptSource && current.promptSource !== promptSource(current, local);
    document.shots.push(mergeShot(base, current, shot, document, summary, stale));
    return id;
  });
  const active = new Set(shotIds);
  const removed = baseline.filter(shot => !active.has(shot.id) && byId.has(shot.id));
  document.writingSync = { sourceId: input.sourceId, title: input.title, shotIds,
    ...(assetStamps.size && { assetStamps: Object.fromEntries(assetStamps) }),
    ...(legacyKeys && Object.keys(legacyKeys).length && { legacyKeys }), ...(removed.length && { removed }) };
  const localOrder = local.shots.map(shot => shot.id).filter(id => priorIds.includes(id) && active.has(id));
  const oldOrder = priorIds.filter(id => byId.has(id) && active.has(id));
  if (!same(localOrder, oldOrder)) {
    if (!same(localOrder, shotIds.filter(id => oldOrder.includes(id)))) summary.conflicts++;
    const rank = new Map(local.shots.map((shot, i) => [shot.id, i]));
    document.shots.sort((a, b) => (rank.get(a.id) ?? shotCountLimit) - (rank.get(b.id) ?? shotCountLimit));
  }
  for (const [index, shot] of local.shots.entries()) {
    if (active.has(shot.id)) continue;
    // 本地插入的镜头保留原位；写作移除的镜头也保留其走位、宫格和任务关联。
    document.shots.splice(index, 0, shot);
    summary.retained++;
  }
  if (document.shots.length > shotCountLimit) throw Error("保留已有镜头后超过 300 镜，已停止同步，请分卷导入");
  summary.total = document.shots.length;
  summary.changed = !same(local, document);
  return { document, summary };
}
