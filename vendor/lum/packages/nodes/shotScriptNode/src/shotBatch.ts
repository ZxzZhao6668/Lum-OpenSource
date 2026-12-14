import type { NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { referencePromptModel } from "@lum/node-shared/promptText";
import { maxImageReferences } from "@lum/node-shared/useMediaModels";
import { mentionedAssets, type Shot, type ShotAsset } from "./shotData";
import type { GridFrame } from "./storyboardGrid";

export interface BatchReference {
  source: string;
  handle: string;
  path?: string;
  label: string;
  text: string;
  asset?: boolean;
}

const priority = { character: 0, scene: 1, prop: 2 };

export function shotAssets(shot: Shot, assets: ShotAsset[], frames: GridFrame[] = []) {
  const text = [shot.description, shot.imagePrompt, shot.videoPrompt].join("\n");
  const named = new Set<ShotAsset>();
  for (const frame of frames) for (const asset of frameAssets(shot, assets, frame)) named.add(asset);
  for (const asset of mentionedAssets(text, assets, shot.originalAssets)) named.add(asset);
  return [...named].sort((a, b) => priority[a.kind] - priority[b.kind]);
}

export function frameAssets(shot: Shot, assets: ShotAsset[], frame: GridFrame) {
  const action = frame.action.trim();
  const base = mentionedAssets([shot.description, shot.imagePrompt, shot.videoPrompt].join("\n"), assets, shot.originalAssets);
  if (!action) return base.sort((a, b) => priority[a.kind] - priority[b.kind]);
  // 本格有明确画面时只取本格出现的主体。分镜模型可能省略 @，先匹配长名，避免把「林安」误认成「林」。
  let rest = action;
  const used = assets.toSorted((a, b) => b.name.length - a.name.length).filter(asset => {
    if (!rest.includes(asset.name)) return false;
    rest = rest.replaceAll(asset.name, " ");
    return true;
  });
  const scenes = base.filter(asset => asset.kind === "scene");
  if (scenes.length === 1 && !used.some(asset => asset.kind === "scene")) used.push(scenes[0]!);
  return used.sort((a, b) => priority[a.kind] - priority[b.kind]);
}

export function pictureLimit(model?: NodeMediaModel) {
  if (!model?.mode?.length) return 10;
  return Math.min(10, maxImageReferences(model) || (model.mode.includes("singleImage") ? 1 : 0));
}

export function batchSeconds(requested: number, model?: NodeMediaModel) {
  const durations = [...new Set(model?.durationResolutionMap?.flatMap(item => item.duration))].sort((a, b) => a - b);
  return durations.find(value => value >= requested) ?? durations.at(-1) ?? requested;
}

export function batchRatio(requested: string, model?: NodeMediaModel) {
  if (!model) return requested;
  if (model.mcpImageInputs?.aspectRatio === false) return "";
  const options = model.type === "video" ? ["16:9", "9:16", "1:1", "4:3", "3:4"] : undefined;
  const ratios = model.imageRatios?.length
    ? model.imageRatios.filter(value => !options || options.includes(value))
    : options ?? (model.mcpImageInputs ? [requested] : ["16:9"]);
  if (!ratios.length) throw Error(`「${model.label}」与视频节点没有共用画幅，请更换模型。`);
  if (ratios.includes(requested)) return requested;
  const value = (ratio: string) => {
    const [w, h] = ratio.split(":").map(Number);
    return w / h;
  };
  const distance = (ratio: string) => Number.isFinite(value(ratio)) ? Math.abs(Math.log(value(ratio) / value(requested))) : Infinity;
  return ratios.toSorted((a, b) => distance(a) - distance(b))[0]!;
}

export function batchPrompt(text: string, references: BatchReference[], assets: ShotAsset[]) {
  const mentions = references.map(({ source, handle, label }, index) => ({
    id: encodeURIComponent(JSON.stringify([source, handle])), value: `{{ref ${index + 1}}}`, label,
  }));
  const used = new Map(mentions.flatMap((item, index) => references[index].asset ? [[item.label, item.value] as const] : []));
  let body = text.replace(/\{\{\s*ref\s+\d+\s*\}\}/gi, "参考图");
  // 被截掉的长名也要先匹配，不能让它误绑到同前缀的短名角色。
  for (const { name } of assets.toSorted((a, b) => b.name.length - a.name.length)) {
    body = body.replaceAll("@" + name, () => used.has(name) ? `${name} ${used.get(name)}` : name);
  }
  const mapping = references.map((ref, index) => `${mentions[index].value} ${ref.text}`);
  const prompt = [body, mapping.length ? `参考图要求：${mapping.join("；")}。` : ""].filter(Boolean).join("\n\n");
  return {
    prompt, promptModel: referencePromptModel(prompt, mentions), promptReferenceSelection: true,
    identityReferences: mentions.filter((_, index) => references[index].asset).map(item => item.id),
    referenceOrder: { in: mentions.map(item => item.id) },
    shotBatchReferences: references.map(({ source, handle, path, label }) => ({ source, handle, path, label })),
  };
}
