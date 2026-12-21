import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { actorAt, directionPrompt, retimeDirecting } from "@lum/node-shared/sceneDirector";
import { directedScenes, type AssetEntry } from "./boardAssetCatalog";
import { supportsImageInputs } from "./boardAssetRequest";
import type { BoardAsset, BoardShot } from "./boardProject";
import { mentionedBoardAssetIds } from "./boardScriptSources";
import type { BoardFrame } from "./boardTimelineModel";
import { filterBoardReferenceLists } from "./boardAutoReferences";

function withoutReferenceLists(text: string) {
  return text.split("\n").filter(line => !/^\s*参考资产\s*[:：]/.test(line)).join("\n").trim();
}

export function formatFrameImagePrompt(text: string, assets: BoardAsset[], references: BoardAsset[]) {
  const names = [...new Set(assets.map(asset => asset.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  return withoutReferenceLists(text).split("@").map((part, index) => {
    if (!index) return part;
    const name = names.find(value => part.startsWith(value));
    if (!name) return "@" + part;
    const position = references.findIndex(asset => asset.name === name);
    return position < 0 ? part : "参考图 " + (position + 1) + "（" + name + "）" + part.slice(name.length);
  }).join("");
}

// 兼容取景机位的 00:07-00:18、对应7-18秒和原稿的 [07s - 18s | …]。
const timeHeading = /^\s*[\[【(（]?\s*(?:对应\s*)?(?:(\d+:[0-5]\d(?:\.\d+)?)\s*[-－–—~～至到]\s*(\d+:[0-5]\d(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:s|秒)?\s*[-－–—~～至到]\s*(\d+(?:\.\d+)?)\s*(?:s|秒))/i;
function timeRange(line: string) {
  const hit = timeHeading.exec(line);
  if (!hit) return;
  const seconds = (value: string) => value.split(":").reduce((total, part) => total * 60 + Number(part), 0);
  const from = seconds((hit[1] ?? hit[3])!), to = seconds((hit[2] ?? hit[4])!);
  if (to > from) return { from, to };
}

function frameContext(text: string, frame: BoardFrame) {
  const common: string[] = [], local: string[] = [];
  let destination: string[] | undefined = common;
  for (const line of withoutReferenceLists(text).split(/\r?\n|(?<=[。；;])(?=\s*[\[【（(]?\s*\d)/u)) {
    const range = timeRange(line);
    if (range) destination = range.from < frame.to && range.to > frame.from ? local : undefined;
    destination?.push(line);
  }
  return { common: common.join("\n").trim(), local: local.join("\n").trim() };
}

function matchFrameReferences(shot: BoardShot, frame: BoardFrame, assets: BoardAsset[], catalog: AssetEntry[]) {
  const scope = frameContext((shot.imagePrompt ?? shot.prompt).trim(), frame);
  const visualNote = frame.note?.split("\n").filter(line => !/^\s*(?:声音设计|音效|对白|旁白)\s*[:：]/.test(line)).join("\n");
  const description = withoutReferenceLists([frame.scene, frame.shotSize, frame.camera, visualNote, frame.directing?.image, frame.directing?.environment].filter(Boolean).join("\n"));
  const frameText = [description, scope.local, shot.segments.length === 1 ? scope.common : ""].filter(Boolean).join("\n");
  const bound = new Set(shot.refs);
  const images = assets.filter(asset => asset.mimeType.startsWith("image/"));
  const pool = images.filter(asset => bound.has(asset.id));
  // 同名的历史版本以镜头已绑定的那张为准。
  const boundNames = new Set(pool.map(asset => asset.name));
  const choices = [...pool, ...images.filter(asset => !boundNames.has(asset.name))];
  const byId = new Map(choices.map(asset => [asset.id, asset]));
  const manual = mentionedBoardAssetIds(description, choices);
  const selectedIds = manual.length ? manual : mentionedBoardAssetIds(frameText, choices);
  let candidates = selectedIds.map(id => byId.get(id)!);
  if (!selectedIds.length) {
    const entries = new Map(catalog.map(entry => [entry.id, entry]));
    const owners = new Map(catalog.flatMap(entry => entry.records.flatMap(record =>
      record.ids.filter(id => bound.has(id)).map(id => [id, { entry, record }] as const))));
    const ranked: { asset: BoardAsset; rank: number; position: number; characterId?: string }[] = [];
    const namedSubjects = [...frameText.matchAll(/【([\p{Script=Han}]{3,16})】/gu)];
    let camera: { asset: BoardAsset; score: number; parentId?: string } | undefined;
    for (const asset of pool) {
      const owner = owners.get(asset.id);
      const name = asset.name.trim();
      if (!name) continue;
      if (owner?.entry.kind === "camera") {
        const leaf = owner.entry.name.split(" · ").at(-1)?.trim() ?? "";
        const generic = /^(?:默认机位|远景|全景|中景|近景|特写|仰拍|俯拍|平视|正面|侧面|背面)$/u.test(leaf);
        const named = frameText.includes(name) || (leaf.length >= 2 && !generic && frameText.includes(leaf));
        const brief = [owner.entry.prompt, owner.record.prompt].join("\n");
        const range = brief.split("\n").map(timeRange).find(Boolean);
        const overlap = range ? Math.max(0, Math.min(range.to, frame.to) - Math.max(range.from, frame.from)) : 0;
        if (!named && !overlap) continue;
        const parent = entries.get(owner.entry.parentId ?? "");
        const score = (named ? 4 : 0) + overlap / (frame.to - frame.from) + (parent?.name && frameText.includes(parent.name) ? 1 : 0);
        if (!camera || score > camera.score) camera = { asset, score, parentId: owner.entry.parentId };
        continue;
      }
      let position = frameText.indexOf(name);
      let rank = frameText.includes("【" + name + "】") ? 0 : 1;
      // 原稿常在【】中写全称，例如资产“凤翅冠”在画面描述中写作“凤翅紫金冠”。
      if (position < 0 && /^\p{Script=Han}{3,}$/u.test(name)) {
        const subject = namedSubjects.find(([, full]) => full!.length <= name.length + 3 &&
          full!.startsWith(name.slice(0, -1)) && full!.endsWith(name.slice(-1)));
        if (subject) position = subject.index;
      }
      const characterId = owner?.entry.kind === "look" ? owner.entry.parentId : owner?.entry.kind === "character" ? owner.entry.id : undefined;
      if (position < 0 && owner?.entry.kind === "look") {
        const parentName = entries.get(owner.entry.parentId ?? "")?.name;
        position = parentName ? frameText.indexOf(parentName) : -1;
        rank = 2;
      }
      if (position >= 0) ranked.push({ asset, rank, position, characterId });
    }
    ranked.sort((left, right) => left.rank - right.rank || left.position - right.position);
    const characters = new Set<string>();
    candidates = ranked.filter(item => {
      if (camera?.parentId && owners.get(item.asset.id)?.entry.id === camera.parentId) return false;
      if (item.characterId && characters.has(item.characterId)) return false;
      if (item.characterId) characters.add(item.characterId);
      return true;
    }).map(item => item.asset);
    if (camera) candidates.unshift(camera.asset);
  }
  const seen = new Set<string>();
  const unique = candidates.filter(asset => {
    if (seen.has(asset.path)) return false;
    seen.add(asset.path);
    return true;
  });
  return { unique, scope, choices, byId, selectedIds };
}

export function frameImageReferenceLimit(model?: NodeMediaModel) {
  return model ? Array.from({ length: 11 }, (_, index) => 10 - index).find(count => supportsImageInputs(model, count)) ?? 0 : 10;
}

// 角色图只随所选图版的调度提交，不写回项目素材和用户的 @ 引用清单。
function shotDirecting(shot: BoardShot, assets: BoardAsset[], catalog: AssetEntry[], time?: number) {
  if (!shot.directedAsset) return;
  const selected = directedScenes(shot, catalog).find(item => item.id === shot.directedAsset);
  const plate = selected && assets.find(item => item.id === selected.id && item.path === selected.plan.image.path);
  if (!selected || !plate) return;
  const plan = retimeDirecting(selected.plan, shot.duration);
  const roles: BoardAsset[] = [];
  for (const [index, actor] of plan.actors.entries()) {
    if (!actor.image || (time === undefined ? actor.keys.every(key => key.hidden) : actorAt(actor, time).hidden)) continue;
    const name = "调度角色 " + (index + 1) + " · " + actor.name.replace(/[@＠]/g, "");
    roles.push({ ...actor.image, id: "directing:" + actor.id, name, kind: "character" });
  }
  return { plate, roles, prompt: directionPrompt(plan, time) };
}

export function prepareShotVideoReferences(shot: BoardShot, assets: BoardAsset[], catalog: AssetEntry[], frameLimit = 10) {
  const byFrame = new Map<string, BoardAsset[]>();
  const directing = shot.segments.length && shot.segments.every(frame => frame.directing || frame.direction)
    ? undefined : shotDirecting(shot, assets, catalog);
  const original = { refs: shot.refs, prompt: shot.prompt, imagePrompt: shot.imagePrompt, override: shot.video?.promptOverride, byFrame, directing };
  if (!shot.segments.some(frame => frame.imageReferenceIds || frame.directing || frame.scene.trim() || frame.camera.trim() || frame.shotSize?.trim())) return original;
  const bound = new Set(shot.refs);
  const boundNames = new Set(assets.filter(asset => bound.has(asset.id)).map(asset => asset.name));
  const choices = assets.filter(asset => bound.has(asset.id) || !boundNames.has(asset.name));
  const names = [...new Set(assets.map(asset => asset.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  const noNames = new Set<string>();
  const inline = [shot.prompt, original.override ?? ""].map(text => filterBoardReferenceLists(text, names, noNames)).join("\n");
  const needed = new Set(mentionedBoardAssetIds(inline, choices));
  if (directing) needed.add(directing.plate.id);
  const byId = new Map(choices.map(asset => [asset.id, asset]));
  for (const frame of shot.segments) {
    // 已采用画面只取实际随图提交的素材。用户移除或替换绑定后，不再从旧记录带回。
    const snapshot = frame.imagePath ? frame.imageReferenceIds : frame.imageTaskId ? frame.imageResult?.referenceIds : undefined;
    const explicitIds = snapshot?.some(id => !bound.has(id)) ? matchFrameReferences(shot, frame, assets, catalog).selectedIds : [];
    // 旧图没有素材记录，按本格内容匹配最多 10 张，不受当前生图模型影响。
    const references = snapshot?.flatMap(id => {
      const asset = byId.get(id);
      return asset?.mimeType.startsWith("image/") && (bound.has(id) || explicitIds.includes(id)) ? [asset] : [];
    }) ?? matchFrameReferences(shot, frame, assets, catalog).unique.slice(0, frame.imagePath ? 10 : frameLimit);
    if (frame.directing) {
      // 运动中途才入画的已绑定资产只交给视频，不挤占起幅参考图。
      const motion = frame.directing.video + "\n" + frame.directing.performance;
      const explicit = new Set(mentionedBoardAssetIds(motion, choices));
      const extras = choices.filter(asset => asset.mimeType.startsWith("image/") &&
        (explicit.has(asset.id) || bound.has(asset.id) && asset.name.trim().length >= 2 && motion.includes(asset.name)));
      for (const item of extras) {
        if (!references.some(ref => ref.path === item.path || ref.name === item.name)) references.push(item);
      }
    }
    byFrame.set(frame.id, references);
    for (const asset of references) needed.add(asset.id);
  }
  // 本地上传、上镜衔接和声音参考是专门选入的素材，没有可供匹配的角色或机位描述。
  for (const asset of assets) {
    if (bound.has(asset.id) && (asset.kind === "reference" || !asset.kind || !asset.mimeType.startsWith("image/"))) needed.add(asset.id);
  }
  needed.delete(shot.frames.first);
  needed.delete(shot.frames.last);
  const refs = [...new Set([...shot.refs.filter(id => needed.has(id)), ...needed])];
  const usedNames = new Set(assets.filter(asset => needed.has(asset.id)).map(asset => asset.name));
  const filter = (value: string) => filterBoardReferenceLists(value, names, usedNames);
  return { refs, prompt: filterBoardReferenceLists(shot.prompt, names, noNames), imagePrompt: shot.imagePrompt === undefined ? undefined : filter(shot.imagePrompt),
    override: original.override === undefined ? undefined : filter(original.override), byFrame, directing };
}

export function prepareFrameReferences(shot: BoardShot, frame: BoardFrame, assets: BoardAsset[], catalog: AssetEntry[], model: NodeMediaModel) {
  const { unique, scope, choices, byId } = matchFrameReferences(shot, frame, assets, catalog);
  // 已确认的逐格导演设计、手动构图或本格另选的机位优先。
  const directing = frame.direction || frame.directing || unique.some(asset => asset.kind === "scene" && asset.id !== shot.directedAsset)
    ? undefined : shotDirecting(shot, assets, catalog, frame.from);
  const directed = directing ? [directing.plate, ...directing.roles.map(role => unique.find(asset => asset.path === role.path) ?? role)] : [];
  const paths = new Set<string>();
  const combined = [...directed, ...unique].filter(asset => {
    if (paths.has(asset.path)) return false;
    paths.add(asset.path);
    return true;
  });
  const limit = frameImageReferenceLimit(model);
  const references = combined.slice(0, limit);
  const usedNames = new Set(references.map(asset => asset.name));
  // 多格镜头的运动剧本可能揉在一段里；只有独立的生图要求或按时间拆出的正文能安全复用。
  const shared = shot.imagePrompt !== undefined || shot.segments.length === 1 || scope.local ? scope.common : "";
  const common = shared.split("\n").filter(line => shot.segments.length === 1 || !line.includes("@") ||
    !mentionedBoardAssetIds(line, choices).some(id => !usedNames.has(byId.get(id)!.name))).join("\n").trim();
  return { references, limit, omitted: combined.length - references.length,
    directingOverflow: new Set(directed.map(asset => asset.path)).size > limit,
    context: [common, scope.local, directing && "参考图 1 为调度原图。", directing?.prompt].filter(Boolean).join("\n") };
}
