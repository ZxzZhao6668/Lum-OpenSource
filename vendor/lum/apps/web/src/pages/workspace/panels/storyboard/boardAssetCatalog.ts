import type { ShotAsset } from "@lum/node-shot-script/shotData";
import { validReferenceUses, type ReferenceUses } from "@lum/node-shared/referenceUse";
import { normalizeDirecting, type SceneDirecting } from "@lum/node-shared/sceneDirector";
import { cameraLenses, validCameraDirection, type CameraDirection } from "./boardCameraDirection";
import { isFrameDirecting } from "./boardDirecting";
import type { BoardAsset, BoardProject, BoardShot } from "./boardProject";
import { isBoardAssetPath } from "./boardProject";

export const assetTabs = [{ kind: "character", label: "角色" }, { kind: "scene", label: "AI 片场" }, { kind: "prop", label: "道具" }] as const;
export const entryLabels = { character: "角色", look: "妆造", scene: "AI 片场", camera: "机位", prop: "道具" };
export const viewLabels = ["正面", "侧面", "背面"] as const;
export type AssetKind = keyof typeof entryLabels;
export type AssetTab = typeof assetTabs[number]["kind"];
export type SheetOrientation = "landscape" | "portrait";
export type CharacterForm = "auto" | "human" | "nonhuman";
export const appearancePromptLimit = 2000;
export type AssetMedia = Pick<BoardAsset, "path" | "mimeType">;
export type AssetReference = AssetMedia & { label?: string; sourceKey?: string };
export const giantScaleLabel = "巨物与宏大场景";
export const sceneScaleAnchorLimit = 600;
export type SceneScale = { anchors: string };

export interface CameraCapture {
  source: string;
  box: [number, number, number, number];
  boxMode?: "auto" | "manual";
  overviewAspect?: number;
  point: [number, number];
  target: [number, number];
  lens: number;
  direction?: CameraDirection;
  marked: AssetMedia;
  crop?: AssetMedia; composite?: AssetMedia;
}
export interface AssetRecord {
  id: string; at: string; state: "pending" | "ready" | "failed"; prompt: string;
  image?: AssetMedia; sheet?: AssetMedia; layout?: "characterSheet"; standard?: "whiteStudio"; ids: string[]; message?: string; capture?: CameraCapture;
  directing?: SceneDirecting;
  scriptDirecting?: { key: string; stamp: string };
  sceneScale?: SceneScale; sheetOrientation?: SheetOrientation;
}
export interface AssetEntry {
  id: string; kind: AssetKind; name: string; prompt: string; records: AssetRecord[];
  sceneMode?: "empty" | "cast";
  characterForm?: CharacterForm;
  appearancePrompt?: string;
  imageModelKey?: string;
  referenceUses?: ReferenceUses;
  parentId?: string; defaultChildId?: string; adopted?: string; reference?: AssetMedia; references?: AssetReference[]; capture?: CameraCapture;
  sceneScale?: SceneScale; sheetOrientation?: SheetOrientation;
  voice?: { sex: string; age: string; tone: string; audio?: AssetMedia };
}

export function assetReferences(entry: AssetEntry): AssetReference[] {
  return entry.references ?? (entry.reference ? [entry.reference] : []);
}

export function newAssetEntry(kind: AssetKind, name: string, parentId?: string): AssetEntry {
  return { id: crypto.randomUUID(), kind, name, parentId, prompt: "", records: [],
    ...(kind === "character" ? { voice: { sex: "男", age: "青年", tone: "自然" } } : {}) };
}
export function adoptedRecord(entry?: AssetEntry) { return entry?.records.find(r => r.id === entry.adopted); }
export function setCameraCapture(entry: AssetEntry, capture: CameraCapture) {
  const previous = entry.capture?.marked.path;
  const uses = entry.referenceUses;
  if (previous && previous !== capture.marked.path && uses?.[previous]) {
    uses[capture.marked.path] = uses[previous];
    delete uses[previous];
  }
  entry.capture = capture;
}
export function recordDirecting(record?: { image?: AssetMedia; directing?: unknown }) {
  if (!record?.image || !record.directing) return;
  const plan = normalizeDirecting(record.directing);
  if (plan && plan.image.path === record.image.path && plan.image.mimeType === record.image.mimeType) return plan;
}
// 镜头绑定的是成图版本。切换资产中心的采用图，已有镜头继续用原版本。
export function directedScenes(shot: BoardShot, catalog: AssetEntry[]) {
  const bound = new Set(shot.refs);
  return catalog.flatMap(entry => {
    if (entry.kind !== "camera" && entry.kind !== "scene") return [];
    return entry.records.flatMap(record => {
      const id = record.directing && record.ids.find(value => bound.has(value));
      const plan = id && recordDirecting(record);
      return id && plan ? [{ id, name: entry.name, plan }] : [];
    });
  });
}
export function belongsToCharacterSheet(look: AssetRecord, character: AssetRecord) {
  return character.layout === "characterSheet" && character.state === "ready" && !!character.sheet &&
    (look.sheet ? look.sheet.path === character.sheet.path : !!look.at && look.at === character.at && look.prompt === character.prompt);
}
export function createAssetFamily(kind: AssetTab, name: string) {
  const root = newAssetEntry(kind, name);
  const child=kind==="character"?newAssetEntry("look","默认",root.id):kind==="scene"?newAssetEntry("camera","默认机位",root.id):undefined;
  if(child) root.defaultChildId=child.id;
  return child?[root,child]:[root];
}

// 旧版分镜的引用继续使用原媒体 ID。新增版本使用独立 ID，切换采用图不会改写其他镜头。
export function importLegacyEntries(project: BoardProject) {
  const entries = project.assetCatalog ??= [];
  const known = new Set(entries.flatMap(e => e.records.flatMap(r => r.ids)));
  for (const media of project.assets) {
    if (!media.kind || media.kind === "reference" || !media.mimeType.startsWith("image/") || known.has(media.id)) continue;
    const family = createAssetFamily(media.kind, media.name);
    const root = family[0]!;
    const rec: AssetRecord = { id: crypto.randomUUID(), at: "", state: "ready", prompt: "", ids: [media.id],
      image: { path: media.path, mimeType: media.mimeType } };
    root.records.push(rec); root.adopted = rec.id;
    entries.push(...family);
  }
}
function characterReferenceMedia(project: BoardProject, entry: AssetEntry, record: AssetRecord): AssetMedia | undefined {
  if (entry.kind === "character") return record.sheet;
  if (entry.kind !== "look") return;
  if (record.sheet) return record.sheet;
  const parent = project.assetCatalog?.find(item => item.id === entry.parentId);
  const original = parent?.defaultChildId === entry.id
    ? parent.records.find(item => belongsToCharacterSheet(record, item))
    : undefined;
  return original?.sheet ?? record.image;
}

export function resolvedBoardAssetReferences(project: BoardProject) {
  const fullImages = new Map<string, AssetMedia>();
  for (const entry of project.assetCatalog ?? []) {
    for (const record of entry.records) {
      if (record.state !== "ready") continue;
      const media = characterReferenceMedia(project, entry, record);
      if (media) for (const id of record.ids) fullImages.set(id, media);
    }
  }
  return project.assets.map(asset => {
    const media = fullImages.get(asset.id);
    return media && (media.path !== asset.path || media.mimeType !== asset.mimeType) ? { ...asset, ...media } : asset;
  });
}

export function characterReferenceAsset(project: BoardProject, entry: AssetEntry): BoardAsset | undefined {
  const record = adoptedRecord(entry);
  const asset = project.assets.find(item => item.id === record?.ids[0]);
  if (!record || !asset) return;
  const media = characterReferenceMedia(project, entry, record);
  if (entry.kind === "look" && media) {
    const parent = project.assetCatalog?.find(item => item.id === entry.parentId);
    const parentRecord = adoptedRecord(parent);
    if (parent?.defaultChildId === entry.id && parentRecord?.sheet?.path === media.path) {
      const parentAsset = project.assets.find(item => item.id === parentRecord.ids[0]);
      if (parentAsset) return { ...parentAsset, ...media };
    }
  }
  return media ? { ...asset, ...media } : asset;
}

export function prepareScriptAssets(project: BoardProject, imported: ShotAsset[]) {
  const assetCatalog = [...(project.assetCatalog ?? [])];
  const assets: BoardAsset[] = [];
  const references = new Map<ShotAsset, BoardAsset>();
  const names = new Map<ShotAsset, string>();
  const knownMedia = new Map(resolvedBoardAssetReferences(project).map(asset => [asset.id, asset]));
  const ownedIds = new Set(assetCatalog.flatMap(entry => entry.records.flatMap(record => record.ids)));
  const usedNames = new Set([...assetCatalog.map(entry => entry.name), ...[...knownMedia.values()].map(asset => asset.name)]);
  let addedCount = 0;

  for (const source of imported) {
    const name = source.name.replaceAll("@", "").trim() || entryLabels[source.kind];
    const image = source.image && isBoardAssetPath(source.image.path) && /^image\/[a-z0-9.+-]+$/i.test(source.image.mimeType)
      ? source.image : undefined;
    const sameMedia = (asset: BoardAsset) => !!image && asset.path === image.path && asset.mimeType === image.mimeType;
    const relatedName = (candidate: string) => candidate === name ||
      (candidate.startsWith(name) && /^（脚本(?: \d+)?）$/.test(candidate.slice(name.length)));
    const entries = assetCatalog.filter(entry => entry.kind === source.kind && relatedName(entry.name));
    const exactEntries = entries.filter(entry => entry.name === name);
    const options = exactEntries.length ? exactEntries : entries;
    const placeholders = options.filter(entry => !adoptedRecord(entry));
    const legacy = [...knownMedia.values()].filter(asset => !ownedIds.has(asset.id) && asset.kind === source.kind &&
      relatedName(asset.name) && /^image\/[a-z0-9.+-]+$/i.test(asset.mimeType));
    const recordMedia = (records: AssetRecord[]) => records.flatMap(record => record.ids.flatMap(id => knownMedia.get(id) ?? []));
    let entry: AssetEntry | undefined;
    let reference: BoardAsset | undefined;

    if (image) {
      for (const candidate of entries) {
        const family = assetCatalog.filter(item => item.id === candidate.id || item.parentId === candidate.id);
        reference = family.flatMap(item => recordMedia(item.records)).find(sameMedia);
        if (reference) {
          entry = candidate;
          break;
        }
      }
      reference ??= legacy.find(sameMedia);
      if (!reference && placeholders.length === 1) entry = placeholders[0];
    } else {
      if (options.length === 1) entry = options[0];
      else if (placeholders.length === 1) entry = placeholders[0];
      if (entry) {
        const childId = entry.kind === "scene" ? entry.defaultChildId : undefined;
        const child = childId ? assetCatalog.find(item => item.id === childId) : undefined;
        const selected = adoptedRecord(child) ?? adoptedRecord(entry);
        if (selected) reference = recordMedia([selected])[0];
      } else if (!options.length && legacy.length === 1) {
        reference = legacy[0];
      }
    }

    if (!entry) {
      let label = reference?.name ?? name;
      if (!reference && usedNames.has(label)) {
        label = name + "（脚本）";
        for (let i = 2; usedNames.has(label); i++) label = name + "（脚本 " + i + "）";
      }
      const family = createAssetFamily(source.kind, label);
      entry = family[0]!;
      if (source.kind === "character" && source.characterForm) entry.characterForm = source.characterForm;
      assetCatalog.push(...family);
      if (!reference) addedCount++;
    }
    if (image && !reference) {
      reference = { ...image, id: crypto.randomUUID(), name: entry.name, kind: source.kind };
      assets.push(reference);
      knownMedia.set(reference.id, reference);
    }

    const prompt = entry.prompt.trim() || !source.description.trim() ? entry.prompt : source.description;
    const mediaToAttach = reference && !ownedIds.has(reference.id) ? reference : undefined;
    if (mediaToAttach) {
      const record: AssetRecord = { id: crypto.randomUUID(), at: "", state: "ready", prompt,
        ids: [mediaToAttach.id], image: { path: mediaToAttach.path, mimeType: mediaToAttach.mimeType } };
      const index = assetCatalog.indexOf(entry);
      assetCatalog[index] = { ...entry, prompt, records: [record, ...entry.records], adopted: entry.adopted ?? record.id };
      ownedIds.add(mediaToAttach.id);
    } else if (prompt !== entry.prompt) {
      assetCatalog[assetCatalog.indexOf(entry)] = { ...entry, prompt };
    }
    usedNames.add(entry.name);
    if (reference) references.set(source, reference);
    names.set(source, reference?.name ?? entry.name);
  }
  return { assets, assetCatalog, references, names, addedCount };
}

export function availableAssets(project: BoardProject, shot?: BoardShot) {
  const catalog = project.assetCatalog ?? [];
  const bound = new Set([...(shot?.refs ?? []), shot?.frames.first, shot?.frames.last]);
  const hidden = new Set<string>();
  for (const entry of catalog) for (const record of entry.records) {
    if (record.id !== entry.adopted) for (const id of record.ids) hidden.add(id);
  }
  return resolvedBoardAssetReferences(project).filter(asset => bound.has(asset.id) || !hidden.has(asset.id));
}

export function shotAssetOptions(project: BoardProject) {
  const entries = project.assetCatalog ?? [];
  const hidden = new Set(entries.filter(entry => entry.kind === "scene")
    .flatMap(entry => entry.records.filter(record => record.at !== "").flatMap(record => record.ids)));
  for (const entry of entries) {
    if (entry.kind !== "look") continue;
    const record = adoptedRecord(entry);
    const reference = characterReferenceAsset(project, entry);
    for (const id of record?.ids ?? []) if (id !== reference?.id) hidden.add(id);
  }
  return availableAssets(project).filter(asset => !hidden.has(asset.id));
}

export function groupBoardAssetReferences(assets: BoardAsset[]) {
  const references: { asset: BoardAsset; names: string[] }[] = [];
  const files = new Map<string, string[]>();
  for (const asset of assets) {
    // 多格可能以不同素材名称引用同一份媒体，保留所有名称用于上游编号。
    const key = JSON.stringify([asset.path, asset.mimeType]);
    const names = files.get(key);
    if (names) {
      if (!names.includes(asset.name)) names.push(asset.name);
      continue;
    }
    const group = { asset, names: [asset.name] };
    references.push(group);
    files.set(key, group.names);
  }
  return references;
}
export function bindShotAssets(project:BoardProject,shot:BoardShot,ids:string[]) {
  const refs=[...shot.refs];
  for(const id of ids) {
    if(refs.includes(id))continue;
    const owner=project.assetCatalog?.find(e=>e.records.some(r=>r.ids.includes(id)));
    const view=owner?.records.find(r=>r.ids.includes(id))?.ids.indexOf(id)??0;
    const siblings=new Set(owner?.records.map(r=>r.ids[view]).filter(Boolean));
    const index=refs.findIndex(old=>siblings.has(old));
    if(index<0)refs.push(id);else refs[index]=id;
  }
  if(refs.length>64)throw Error("每镜最多可引用 64 个素材");
  for(const edge of ["first","last"] as const)if(ids.includes(shot.frames[edge]))shot.frames[edge]="";
  shot.refs=refs;
  if (shot.directedAsset && !refs.includes(shot.directedAsset)) delete shot.directedAsset;
}
export function assetReferenceName(project:BoardProject,entry:AssetEntry,index:number,wholeLook=false) {
  const parent=project.assetCatalog?.find(e=>e.id===entry.parentId);
  return [parent?.name,entry.name,entry.kind==="look" && !wholeLook?viewLabels[index]:undefined].filter(Boolean).join(" · ");
}
export function renameAssetReferences(project:BoardProject,entry:AssetEntry) {
  const names=new Map<string,string>();
  for(const e of project.assetCatalog??[]) if(e.id===entry.id || e.parentId===entry.id)
    for(const r of e.records) r.ids.forEach((id,i)=>names.set(id,assetReferenceName(project,e,i,r.ids.length===1)));
  const oldLabels=Array.from(new Set(project.assets.map(a=>a.name))).filter(Boolean).sort((a,b)=>b.length-a.length);
  const visible = new Set(availableAssets(project).map(asset => asset.id));
  for(const ep of project.episodes) for(const sc of ep.scenes) for(const shot of sc.shots){
    const replaced=new Map<string,string>();
    const bound = new Set([...shot.refs, shot.frames.first, shot.frames.last]);
    const choices = project.assets.filter(asset => visible.has(asset.id) || bound.has(asset.id));
    for (const asset of choices) {
      const next = names.get(asset.id);
      if (!next || next === asset.name) continue;
      // 独立视频提示词可以直接键入 @，同名时只跟随本镜已明确绑定的版本。
      const sameName = choices.filter(item => item.name === asset.name);
      const linked = sameName.filter(item => bound.has(item.id));
      if ((linked.length ? linked : sameName).every(item => names.get(item.id) === next)) replaced.set(asset.name, next);
    }
    if(!replaced.size)continue;
    const update=(s:string)=>s.split("@").map((part,i)=>{
      if(!i)return part;
      const name=oldLabels.find(label=>part.startsWith(label));
      return "@"+(name && replaced.has(name)?replaced.get(name)+part.slice(name.length):part);
    }).join("");
    shot.prompt=update(shot.prompt);
    if (shot.imagePrompt) shot.imagePrompt=update(shot.imagePrompt);
    if (shot.video?.promptOverride !== undefined) shot.video.promptOverride = update(shot.video.promptOverride);
    for (const frame of shot.segments) {
      frame.scene = update(frame.scene);
      frame.camera = update(frame.camera);
      if (frame.shotSize) frame.shotSize = update(frame.shotSize);
      if (frame.note) frame.note = update(frame.note);
      if (frame.directing) {
        const design = { ...frame.directing };
        for (const field of Object.keys(design) as (keyof typeof design)[]) design[field] = update(design[field]);
        if (isFrameDirecting(design)) frame.directing = design;
      }
    }
  }
  for(const a of project.assets)if(names.has(a.id))a.name=names.get(a.id)!;
}
export function validAssetCatalog(value: unknown, assets: Set<string>): boolean {
  if (!Array.isArray(value)) return false;
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
  const media = (m: unknown, prefix = "image/") => obj(m) && isBoardAssetPath(m.path) && typeof m.mimeType === "string" && m.mimeType.startsWith(prefix);
  const sceneScale = (scale: unknown, kind: unknown) => scale === undefined ||
    (kind === "scene" && obj(scale) && typeof scale.anchors === "string" && scale.anchors.length <= sceneScaleAnchorLimit);
  const validOrientation = (value: unknown) => value === "portrait" || value === "landscape";
  const coords = (a: unknown, n: number): a is number[] => Array.isArray(a) && a.length === n && a.every(v => Number.isFinite(v) && v >= 0 && v <= 1);
  const capture = (c: unknown) => obj(c) && typeof c.source === "string" && coords(c.box, 4) && c.box[2]! > 0 && c.box[3]! > 0 &&
    (c.boxMode === undefined || c.boxMode === "auto" || c.boxMode === "manual") &&
    (c.overviewAspect === undefined || (typeof c.overviewAspect === "number" && Number.isFinite(c.overviewAspect) && c.overviewAspect > 0)) &&
    c.box[0]! + c.box[2]! <= 1.00001 && c.box[1]! + c.box[3]! <= 1.00001 && coords(c.point, 2) && coords(c.target, 2) &&
    cameraLenses.includes(Number(c.lens)) && validCameraDirection(c.direction) &&
    media(c.marked) && (c.crop===undefined || media(c.crop)) && (c.composite===undefined || media(c.composite));
  const keys = new Map<string, AssetKind>();
  for (const e of value) {
    if (!obj(e) || typeof e.id !== "string" || !e.id || keys.has(e.id) || typeof e.kind !== "string" || !Object.hasOwn(entryLabels, e.kind) ||
      typeof e.name !== "string" || typeof e.prompt !== "string" || !Array.isArray(e.records) ||
      (e.imageModelKey !== undefined && typeof e.imageModelKey !== "string") ||
      (e.sceneMode !== undefined && (!(e.kind === "scene" || e.kind === "camera") || (e.sceneMode !== "empty" && e.sceneMode !== "cast"))) ||
      (e.characterForm !== undefined && (e.kind !== "character" || (e.characterForm !== "auto" && e.characterForm !== "human" && e.characterForm !== "nonhuman"))) ||
      (e.appearancePrompt !== undefined && ((e.kind !== "character" && e.kind !== "look") || typeof e.appearancePrompt !== "string" || e.appearancePrompt.length > appearancePromptLimit)) ||
      !validReferenceUses(e.referenceUses) ||
      !sceneScale(e.sceneScale, e.kind) || (e.sheetOrientation !== undefined && (e.kind !== "character" || !validOrientation(e.sheetOrientation))) ||
      (e.reference !== undefined && !media(e.reference)) ||
      (e.references !== undefined && (!Array.isArray(e.references) || !e.references.every(ref => obj(ref) && media(ref) &&
        (ref.label === undefined || typeof ref.label === "string") && (ref.sourceKey === undefined || typeof ref.sourceKey === "string")))) ||
      (e.capture !== undefined && !capture(e.capture)) ||
      (e.voice !== undefined && (!obj(e.voice) || [e.voice.sex,e.voice.age,e.voice.tone].some(s => typeof s !== "string") ||
        (e.voice.audio !== undefined && !media(e.voice.audio,"audio/"))))) return false;
    keys.set(e.id, e.kind as AssetKind);
    const ids = new Set<string>();
    for (const r of e.records) {
      if (!obj(r) || typeof r.id !== "string" || ids.has(r.id) || typeof r.at !== "string" || typeof r.prompt !== "string" ||
        !Array.isArray(r.ids) || !r.ids.every(id => typeof id === "string" && assets.has(id)) ||
        !["pending","ready","failed"].includes(String(r.state)) || (r.image !== undefined && !media(r.image)) ||
        (r.directing !== undefined && ((e.kind !== "camera" && e.kind !== "scene") || r.state !== "ready" ||
          !recordDirecting({ image: r.image as AssetMedia, directing: r.directing }))) ||
        (r.scriptDirecting !== undefined && (!obj(r.scriptDirecting) || typeof r.scriptDirecting.key !== "string" ||
          typeof r.scriptDirecting.stamp !== "string")) ||
        (r.sheet !== undefined && !media(r.sheet)) || (r.layout !== undefined && r.layout !== "characterSheet") ||
        (r.sheetOrientation !== undefined && (!validOrientation(r.sheetOrientation) || (e.kind !== "character" && e.kind !== "look"))) ||
        (r.standard !== undefined && r.standard !== "whiteStudio") || (r.state === "ready" && (!r.ids.length || !r.image)) ||
        (r.capture !== undefined && !capture(r.capture)) || !sceneScale(r.sceneScale, e.kind)) return false;
      ids.add(r.id);
    }
    if (e.adopted !== undefined && !e.records.some(r => r.id === e.adopted && r.state === "ready")) return false;
  }
  return value.every(e => e.kind === "look" ? keys.get(e.parentId) === "character" : e.kind === "camera" ? keys.get(e.parentId) === "scene" : e.parentId === undefined);
}
