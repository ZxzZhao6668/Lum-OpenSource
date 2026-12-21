import type { NodeImageRequest, NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { assetStyleText, emptyPlateRule, type ArtStyleId } from "@lum/node-shared/artStyle";
import { referenceUsePrompt, type ReferenceSource } from "@lum/node-shared/referenceUse";
import { actorAt, directionPrompt, type SceneDirecting } from "@lum/node-shared/sceneDirector";
import type { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { cameraDirectionText, cameraGuideText, type CameraDirection } from "./boardCameraDirection";
import { cameraBoxContains, usableCameraAim } from "./boardCameraFraming";
import { adoptedRecord, assetReferences, belongsToCharacterSheet, recordDirecting, type AssetEntry, type AssetMedia, type AssetRecord, type AssetReference, type CameraCapture } from "./boardAssetCatalog";
import { characterFormOf, characterSheetGuidance } from "./boardCharacter";
import { isSceneImage } from "@lum/node-shared/sceneStage";
import { boardArt, type BoardProject } from "./boardProject";

function isStudioAsset(entry: AssetEntry) {
  return entry.kind === "character" || entry.kind === "look";
}

const studioRequirements = [
  "每个画格都使用均匀的纯白色（#FFFFFF）无缝影棚背景与白色地面，四周留明显白边。禁止黑底、灰底、渐变、纹理、场景、边框和文字。",
  "在均匀柔光下清楚展示结构和材质，只保留极浅的接触阴影，保留角色本身的描边与明暗分色。避免暗角、逆光和彩色灯光。",
  "白底、柔光、画格数量和主体一致性是固定要求，优先于参考图的背景光线。"
];

export const sceneOverviewGuidance = [
  "按作品美术设定交付一张横版、单画面、全幅连续的大场景鸟瞰图，供在总览图上选择摄影机位置和朝向。整个画面采用同一个斜上方视点、同一种透视和连续的空间比例。",
  "外景用斜上方鸟瞰。完整呈现建筑、街路、河道、院落与出入口的相对位置。外景以及室内外混合场景中的建筑必须完整保留屋顶、屋檐和外墙。依据场景设定保留露天院落、天窗和明确存在的屋顶破损。",
  "仅当场景明确以室内空间为主体时，可在总览中揭开妨碍观察室内布局的顶部和近侧墙，露出连续的地面、门窗、家具、通道和相邻房间。其他建筑保持完整。无法判断室内外时，默认保留屋顶。用与画风相符的材质、光照和层次交代空间深度。",
  "让可站立和走动的区域、建筑连接和通往下一空间的路线清晰。主体空间占据大部分画幅，边缘可留少量空位；室外自然地形和室内外轮廓都保持连贯。",
  "用原有建筑、树木、地形的相对大小、遮挡与透视交代场景尺度。",
  "成图只包含这个地点的一张总览。禁止设定板、展示页、拼贴、多宫格、分栏、副图、平面图、立面图、示意图、标题栏、图例、注释、标签、箭头、角标、页框和水印。参考图只用于环境、结构、材质与风格；不得沿用参考图的版式或说明文字。",
].join("\n");

export const cameraViewGuidance = [
  "图 1 是片场定位图。把摄影机放到橙点所在的现场，镜头沿橙色箭头看向尖端，绿框内的场地是拍摄主体。图中上下仅表示位置，俯仰按机位参数执行。",
  "从这个新视点重建透视、近处遮挡和地平线，沿箭头依次呈现可见的近景、中景与目标。保留原地标、材质和光线，室内补全墙面和天花板。",
  "只交付一张满幅镜头画面。不能照搬定位图的俯视构图、直接放大原图、转向总览中心或画出边框、箭头、标点和文字。",
].join("\n");

export function isEmptyScene(entry: AssetEntry) {
  return (entry.kind === "scene" || entry.kind === "camera") && entry.sceneMode !== "cast";
}

export function castPlan(entry: AssetEntry) {
  if (entry.sceneMode === "cast" && (entry.kind === "scene" || entry.kind === "camera")) return recordDirecting(adoptedRecord(entry));
}

export function appendCastReferences(refs: AssetMedia[], plan: SceneDirecting) {
  const position = (media: AssetMedia) => refs.findIndex(item => item.path === media.path) + 1 || refs.push(media);
  const lines = ["第 " + position(plan.image) + " 张是调度原图。保持其场地、机位、透视和光影，根据下方调度安排角色，画外角色不入镜。"];
  for (const actor of plan.actors) {
    if (!actor.image || actorAt(actor, 0).hidden) continue;
    lines.push("第 " + position(actor.image) + " 张仅参考「" + actor.name + "」的身份和造型，不沿用背景、姿势或版式。");
  }
  return lines;
}

export function sceneGuidance(entry: AssetEntry) {
  if (entry.kind !== "scene" && entry.kind !== "camera") return "";
  return isEmptyScene(entry) ? emptyPlateRule : "允许按本镜描述呈现指定角色与动作，保持环境和机位一致。";
}

export function isolateAssetStyle(project: BoardProject, entry: AssetEntry) {
  return isEmptyScene(entry) || ((entry.kind === "character" || entry.kind === "look") &&
    characterFormOf(entry, project.assetCatalog?.find(item => item.id === entry.parentId)) !== "human");
}

// 只清理用于出图的副本，保留原始站位及运动，切回带角色模式后可继续使用。
export function assetDirection(entry: AssetEntry) {
  if (entry.kind !== "camera") return;
  const direction = entry.capture?.direction;
  if (!direction || !isEmptyScene(entry)) return direction;
  return withoutCast(direction);
}

export function withoutCast(direction: CameraDirection): CameraDirection {
  return { ...direction, subjects: direction.subjects.filter(s => s.shape === "物体"),
    focus: { ...direction.focus, name: "" }, motion: "" };
}

type CameraView = Pick<CameraCapture, "point" | "target" | "box" | "lens" | "direction" | "overviewAspect">;

function cameraHeading({ point, target, overviewAspect }: CameraView) {
  if (!overviewAspect) {
    // 旧机位缺少总览宽高比，只说明相对方位，不根据归一化坐标推断夹角。
    const horizontal = target[0] > point[0] ? "从左向右" : "从右向左";
    const vertical = target[1] > point[1] ? "从上向下" : "从下向上";
    const dx = Math.abs(target[0] - point[0]), dy = Math.abs(target[1] - point[1]);
    const aim = dx < dy * .1 ? vertical : dy < dx * .1 ? horizontal : horizontal + (target[1] > point[1] ? "下方" : "上方");
    return { aim, sides: "画面左右以沿箭头前看的方向为准。" };
  }
  const dx = (target[0] - point[0]) * overviewAspect;
  const dy = target[1] - point[1];
  const index = (Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 8) % 8;
  const side = ["右", "右下", "下", "左下", "左", "左上", "上", "右上"];
  return {
    aim: `从${side[(index + 4) % 8]}向${side[index]}`,
    sides: `沿视线看，画面左侧对应图中箭头的${side[(index + 6) % 8]}方，右侧对应${side[(index + 2) % 8]}方。`,
  };
}

export function cameraViewSummary(view: CameraView) {
  const d = view.direction;
  const pitch = !d?.pitch ? "平视" : (d.pitch > 0 ? "仰拍" : "俯拍") + Math.abs(d.pitch) + "°";
  const position = d ? `离地 ${d.height / 100} m ${pitch}` : "默认离地 1.5 m 平视";
  return `${cameraHeading(view).aim} · ${position} · ${d?.lens ?? view.lens} mm`;
}

export function cameraSetupDescription(capture: CameraCapture, direction = capture.direction) {
  const heading = cameraHeading(capture);
  const lens = direction?.lens ?? capture.lens;
  const view = lens >= 85 ? "长焦，收窄视野，压缩前后景距离，只取目标方向的局部。" :
    lens <= 28 ? "广角，强调近景纵深，保留目标方向的空间关系。" : "保持自然的透视和主体比例。";
  return [
    `沿定位图中${heading.aim}的方向取景。${heading.sides}`,
    direction ? cameraDirectionText(direction) : `镜头焦段 ${lens} mm。若本镜未另指定高度或俯仰，机位在当地地面上方 1.5 m，水平平视。`,
    view,
  ].join("\n");
}

// 保留旧版首图的 @ 名称。使用调度原图生成时单独替换该标记。
export function cameraReferenceNames(references: AssetReference[]) {
  return referenceNames(references, "机位定位图");
}

export function characterReferenceNames(entry: AssetEntry, references = assetReferences(entry)) {
  return referenceNames(references, entry.kind === "look" ? "原角色参考" : undefined);
}

// 角色和妆造的图片序号独立。复用描述时将原角色的图片标记还原成文字。
export function characterDescription(entry: AssetEntry) {
  return replaceCameraMentions(entry.prompt, characterReferenceNames(entry), name => name);
}

function referenceNames(references: AssetReference[], first?: string) {
  const names = first ? [first] : [];
  for (const reference of references) {
    const base = reference.label?.replace(/[@＠]/gu, "").replace(/\s+/gu, " ").trim() || "参考图";
    let name = base;
    for (let suffix = 2; names.includes(name); suffix++) name = `${base}（${suffix}）`;
    names.push(name);
  }
  return names;
}

export function replaceCameraMentions(prompt: string, names: string[], replace: (name: string, index: number) => string | undefined) {
  const choices = names.map((name, index) => ({ name, index })).sort((a, b) => b.name.length - a.name.length);
  return prompt.replace(/[@＠]([^@＠]*)/gu, (original, after: string) => {
    const choice = choices.find(item => after.startsWith(item.name));
    if (!choice) return original;
    const replacement = replace(choice.name, choice.index);
    return replacement === undefined ? original : replacement + after.slice(choice.name.length);
  });
}

export function assetScaleGuidance(project: BoardProject, entry: AssetEntry) {
  const isOverview = entry.kind === "scene";
  const sceneScale = isOverview ? entry.sceneScale : entry.kind === "camera"
    ? adoptedRecord(project.assetCatalog?.find(item => item.id === entry.parentId))?.sceneScale
    : undefined;
  if (!sceneScale) return "";
  const anchors = isEmptyScene(entry) ? assetStyleText(sceneScale.anchors) : sceneScale.anchors.trim();
  return [
    "以门洞、桥梁或山脊等可辨认地标交代主体大小。沿用已有地标的名称和相对位置，尊重剧本与参考图中的比例。只有资料明确给出尺寸时才使用具体数值。",
    isOverview
      ? "鸟瞰总览中用近、中、远的层次串联主体与尺度参照，让熟悉尺度的物体和宏大主体处于同一连续空间。用落地位置、跨越的地标或现有物体投下的阴影帮助读出大小。"
      : "根据采用的总览和机位朝向，在可以自然入画的位置保留相同的地标和尺度参照。近景可用一个自然入画的参照交代局部大小，沿用总览中参照物的大小和相对位置。保持屋顶、檐口或天花板的真实结构。",
    anchors ? "该总览的命名尺度参照（场景资料）：" + JSON.stringify(anchors) : "",
  ].filter(Boolean).join("\n");
}

function lookReferences(project: BoardProject, entry: AssetEntry) {
  const parent = project.assetCatalog?.find(item => item.id === entry.parentId);
  const original = adoptedRecord(parent);
  const defaultLook = project.assetCatalog?.find(item => item.id === parent?.defaultChildId);
  const originalViews = original && defaultLook?.records.find(record => belongsToCharacterSheet(record, original));
  const viewRecord = originalViews ?? adoptedRecord(defaultLook);
  return { viewRecord, first: viewRecord?.image ?? original?.image, portrait: viewRecord?.image && original?.image };
}

export function assetReferenceSources(project: BoardProject, entry: AssetEntry, model?: NodeMediaModel, usePlan = true): ReferenceSource[] {
  const look = entry.kind === "look" ? lookReferences(project, entry) : undefined;
  const camera = entry.kind === "camera";
  const offset = camera || look ? 2 : 1;
  const sources: ReferenceSource[] = assetReferences(entry).map((image, index) => ({
    id: image.path, image, number: index + offset, label: image.label,
  }));
  const plan = usePlan ? castPlan(entry) : undefined;
  const first = camera ? plan?.image ?? entry.capture?.marked : look?.first;
  if (first) sources.unshift({ id: first.path, image: first, label: camera ? plan ? "调度原图" : "机位定位图" : "原角色参考", number: 1 });
  const portrait = look?.portrait;
  if (portrait && (!model || supportsImageInputs(model, sources.length + 1))) {
    sources.push({ id: portrait.path, label: "原角色近景", image: portrait });
  }
  return sources;
}

export function stageGuide(project: BoardProject, entry: AssetEntry) {
  if (entry.kind !== "camera" || project.canvasStage?.mode !== "precise") return;
  const guide = project.canvasStage.guides?.[entry.id];
  if (guide && !isSceneImage(guide)) throw Error("机位的白模构图图像已失效，请重新选择。");
  return guide;
}

export function assetGenerationInput(project: BoardProject, entry: AssetEntry, purpose: "draft" | "image" = "draft", model?: NodeMediaModel, override?: ArtStyleId) {
  const parent = project.assetCatalog?.find(item => item.id === entry.parentId);
  const adoptedParent = adoptedRecord(parent);
  const base = adoptedParent?.image;
  const usesStudio = isStudioAsset(entry);
  const art = boardArt(project, override);
  const empty = isEmptyScene(entry);
  const plan = purpose === "image" ? castPlan(entry) : undefined;
  if (empty) {
    art.prompt = assetStyleText(art.prompt);
    const extra = assetReferences(entry);
    if (extra.length) {
      const portraits = new Set((project.assetCatalog ?? []).filter(item => item.kind === "character" || item.kind === "look")
        .flatMap(item => item.records.flatMap(record => [record.image?.path, record.sheet?.path])).filter(Boolean));
      for (const actor of recordDirecting(adoptedRecord(entry))?.actors ?? []) {
        if (actor.image) portraits.add(actor.image.path);
      }
      const conflict = extra.findIndex(ref => portraits.has(ref.path) || (!!ref.sourceKey && portraits.has(ref.sourceKey)));
      if (conflict !== -1) throw new Error(`第 ${conflict + 1} 张补充参考图来自角色或妆造。请移除该图，或将画面内容切换为「带角色」。`);
    }
  }
  const refs: AssetMedia[] = [];
  const lines: string[] = [];
  if (entry.kind !== "camera") {
    if (!usesStudio) lines.push(art.prompt);
    else {
      const style = characterFormOf(entry, parent) === "human" ? art.prompt : assetStyleText(art.prompt);
      if (style) lines.push("角色美术设定（只应用于材质和绘制方式，形态以本角色设定为准）：" + style);
    }
    const description = usesStudio && purpose === "image"
      ? replaceCameraMentions(entry.prompt, characterReferenceNames(entry), (name, index) => `第${index + 1}张参考图「${name}」`)
      : entry.prompt;
    lines.push(entry.name, description);
  }
  let portrait: AssetMedia | undefined;
  if (entry.kind === "camera" && plan) {
    // 调度坐标属于机位成图。用它替换图 1，后续手动参考图保留原来的序号。
    refs.push(plan.image);
    const prompt = replaceCameraMentions(entry.prompt, cameraReferenceNames(assetReferences(entry)),
      (name, i) => i ? "第" + (i + 1) + "张参考图「" + name + "」" : "第1张调度原图");
    lines.push(parent?.name ?? "", entry.name, prompt, art.prompt);
  } else if (entry.kind === "camera") {
    const capture = entry.capture;
    if (!parent || !base || !capture || capture.source !== adoptedParent.id) throw new Error("请在已采用的片场总览上重新取景");
    if (!usableCameraAim(capture.point, capture.target) || !cameraBoxContains(capture.box, capture.target)) {
      throw new Error("请调整取景，让箭头尖端落在绿框内，并与机位拉开距离。");
    }
    refs.push(capture.marked);
    const names = cameraReferenceNames(assetReferences(entry));
    const shotPrompt = purpose === "image"
      ? replaceCameraMentions(entry.prompt, names, (name, index) => `第${index + 1}张参考图「${name}」`)
      : entry.prompt;
    // 总览提示词包含原摄影机的构图指令；同一地点由标记图定位。
    lines.push("片场：" + parent.name, empty ? "" : entry.name, shotPrompt.trim() && "本镜拍摄要求：" + shotPrompt,
      cameraSetupDescription(capture, assetDirection(entry)), cameraViewGuidance);
    if (empty && names.length > 1) {
      lines.push("补充参考图只提取场地、材质和光照，按图 1 的定位生成空景。");
    } else if (names.length > 1) {
      lines.push("补充参考：" + names.slice(1).map((name, i) => `第${i + 2}张「${name}」`).join("、") +
        "。按本镜要求使用对应素材的外观与细节，拍摄位置、朝向和焦段仍以机位定位图和本镜描述为准。");
    }
    if (art.prompt) lines.push("作品美术设定（机位与构图以本镜为准）：", art.prompt);
  } else if (entry.kind === "look") {
    if (!parent || !base) throw new Error("请先为角色生成或导入定妆照");
    const { viewRecord } = lookReferences(project, entry);
    const views = viewRecord?.image;
    if (!views && parent.defaultChildId !== entry.id) throw new Error("请先为原角色生成或导入默认妆造参考图");
    refs.push(views ?? base);
    if (views) portrait = base;
    const original = characterDescription(parent).trim();
    lines.push(
      "原角色：" + parent.name + "。借鉴图 1 中符合指定形态的辨识特征，形态冲突时以本次文字为准。",
      original && !entry.prompt.includes(original) ? "按以下原型描述保留主体身份和结构，具体造型以本次要求为准：" + original : "",
      views && viewRecord?.sheetOrientation === "portrait" ? "第一张图是正面和背面参考，补出相同结构的90°侧面。" :
      views ? "沿用第一张图的正侧背视角，保持各视角的轮廓、比例和取景一致。" : "",
    );
  } else if (entry.kind === "scene" && !plan) lines.unshift(sceneOverviewGuidance);
  else if (entry.kind === "prop") lines.push("制作单件影视道具定型参考图，清楚展示材质、结构与轮廓，纯净背景。");
  if (art.follow) lines.push("保留资产的身份、形状和空间关系。原描述或参考图的表现技法与当前美术设定冲突时，按当前设定呈现。");
  if (usesStudio && !(entry.kind === "character" && entry.sheetOrientation === "portrait")) lines.push(...studioRequirements);
  if (entry.kind === "scene" || entry.kind === "camera") {
    lines.push(assetScaleGuidance(project, entry));
    if (entry.kind === "scene" && !plan) lines.push("剧本、参考图和风格描述用于还原实际地点、建筑、时代、材质与光照。屋顶、墙体与取景方式遵循开头对应的总览规则。全幅只输出一张连续空间画面。");
  }
  for (const { path, mimeType } of assetReferences(entry)) refs.push({ path, mimeType });
  const guide = stageGuide(project, entry);
  if (guide) {
    let position = refs.findIndex(image => guide.path === image.path) + 1;
    if (!position) position = refs.push({ path: guide.path, mimeType: guide.mimeType });
    lines.push("第 " + position + " 张是本机位的白模构图参考。" + (empty || plan ? "只采用地平线、透视和场地布局，去除所有站位人偶。" : "保持其地平线、透视、主体比例、遮挡和前中后景位置。") +
      "仅使用空间关系，材质、建筑细节和光线依据图 1 与本镜要求还原，移除白模质感、辅助线及界面标记。");
  }
  const uses = empty ? "" : referenceUsePrompt(assetReferenceSources(project, entry, model, !!plan), entry.referenceUses);
  if (uses) {
    lines.push(uses);
    if (entry.kind === "camera" && !plan) lines.push("图 1 的机位与朝向标记仍用于定位。图像外观按指定用途取舍。");
    if (usesStudio) lines.push("按指定用途取舍参考图的外观，保留本任务规定的形态、影棚背景、版式和视角。");
  }
  if (plan) lines.push(...appendCastReferences(refs, plan), directionPrompt(plan, 0));
  const sheet = characterSheetGuidance(entry, parent);
  if (sheet) lines.push(sheet);
  const rule = sceneGuidance(entry);
  if (rule) lines.unshift(rule);
  return { prompt: lines.filter(Boolean).join("\n"), refs, portrait };
}

export function supportsImageInputs(model: NodeMediaModel, count: number) {
  return !model.mode?.length || model.mode.some(rule => (Array.isArray(rule) ? rule : [rule]).some(mode =>
    (mode === "text" && count === 0) || (mode === "singleImage" && count === 1) || (mode === "multiReference" && count > 0) ||
    (/^imageReference:\d+$/.test(mode) && count > 0 && count <= Number(mode.split(":")[1]))
  ));
}

export function supportsCameraGuide(model: NodeMediaModel | undefined, count: number) {
  return !!model?.mode?.length && supportsImageInputs(model, count + 1);
}

export function cameraReferencePlan(model: NodeMediaModel | undefined, count: number, direction?: CameraDirection) {
  const guide = direction?.guide && supportsCameraGuide(model, count) ? direction : undefined;
  const detail = supportsCameraGuide(model, count + Number(!!guide));
  return { guide, detail };
}

export function prepareDirectedImage(request: NodeImageRequest, model: NodeMediaModel, direction: CameraDirection | undefined,
  append: ReturnType<typeof useFilmMemory>["append"], match: string, target: string, skipArt = false, camera?: CameraCapture) {
  const count = request.images?.length ?? 0;
  const plan = cameraReferencePlan(model, count, direction);
  const guide = plan.guide;
  // 手动参考、白模和导演构图优先，追加局部图不改变已有引用的图号。
  const detail = !!camera && plan.detail;
  const prompt = [
    request.prompt,
    guide && cameraGuideText(count + 1),
    detail && `参考图 ${count + Number(!!guide) + 1} 是图 1 绿框内的无标记局部。用它辨认目标区域的建筑结构、地面和材质，忽略留边，透视按新机位重建。`,
  ].filter(Boolean).join("\n");
  request.prompt = append(prompt, "media", match, model.modelId, target, skipArt);
  return { request, guide, detail };
}

export type AssetImageSettings = { ratio?: string; size?: string; count?: number };
export function characterSheetRatio(entry: AssetEntry) {
  return entry.kind === "character" && entry.sheetOrientation === "portrait" ? "9:16" : "16:9";
}

function isLandscapeRatio(value: string) {
  const [width = 0, height = 0] = value.split(":").map(Number);
  return Number.isFinite(width) && height > 0 && width > height;
}

const pixelDimensions = /^(\d+)\s*[x×*]\s*(\d+)$/i;
export function fitsBoardImageRatio(value: string, ratio: string) {
  const dimensions = pixelDimensions.exec(value.trim());
  if (!dimensions) return true;
  const width = Number(dimensions[1]), height = Number(dimensions[2]);
  // 一些模型的固定分辨率会按像素对齐，实际比例略有偏差。
  const parts = /^(\d+):(\d+)$/.exec(ratio);
  if (!parts) return true;
  const target = Number(parts[1]) / Number(parts[2]);
  return height > 0 && Math.abs(width / height / target - 1) <= 0.02;
}

export function assetImageOptions(entry: AssetEntry, model: NodeMediaModel, stageRatio?: string): { ratios: string[]; sizes: string[]; defaultRatio?: string } {
  const sizes = [...new Set(model.imageSizes)];
  if (isStudioAsset(entry)) {
    const ratio = characterSheetRatio(entry);
    const compatibleSizes = sizes.filter(value => fitsBoardImageRatio(value, ratio));
    const supported = model.imageRatios?.length ? model.imageRatios.includes(ratio) : !sizes.length || compatibleSizes.length > 0;
    return { ratios: supported ? [ratio] : [], sizes: compatibleSizes, defaultRatio: supported ? ratio : undefined };
  }
  const sceneCamera = entry.kind === "camera" && stageRatio;
  const preferred = sceneCamera ? [sceneCamera, "16:9", "3:2", "4:3"] : ["16:9", "3:2", "4:3"];
  const available = model.imageRatios?.length ? model.imageRatios : preferred;
  const useLandscape = entry.kind !== "prop" && !sceneCamera;
  const ratios = [...new Set(useLandscape ? available.filter(value => isLandscapeRatio(value) || value.toLowerCase() === "auto") : available)];
  const defaultRatio = preferred.find(value => ratios.includes(value)) ??
    (useLandscape ? ratios.find(isLandscapeRatio) : undefined) ?? ratios[0];
  return { ratios, sizes, defaultRatio };
}

export function createAssetImageRequest(project: BoardProject, entry: AssetEntry, model: NodeMediaModel, directory: string, settings: AssetImageSettings = {}, override?: ArtStyleId): NodeImageRequest {
  if (!entry.name.trim() || (entry.kind !== "camera" && !entry.prompt.trim() && !castPlan(entry))) throw new Error(entry.kind==="camera" ? "请填写机位名称" : "请填写名称和提示词");
  const { prompt, refs, portrait } = assetGenerationInput(project, entry, "image", model, override);
  if (portrait && supportsImageInputs(model, refs.length + 1)) refs.push(portrait);
  if (!supportsImageInputs(model, refs.length)) throw new Error(`所选模型不支持本次的 ${refs.length} 张参考图，请减少参考图或更换模型`);

  const { ratios, sizes, defaultRatio } = assetImageOptions(entry, model, project.canvasStage ? project.ratio : undefined);
  const ratio = settings.ratio || defaultRatio;
  const fixedSizesOnly = isStudioAsset(entry) && !model.imageRatios?.length && sizes.every(value => pixelDimensions.test(value.trim()));
  const size = settings.size || (fixedSizesOnly ? sizes[0] : undefined);
  if (isStudioAsset(entry) && (!defaultRatio || ratio !== defaultRatio)) {
    throw new Error(`请为当前版式选择支持 ${characterSheetRatio(entry)} 的图片模型`);
  }
  if (!ratio) {
    throw new Error("片场生图需要支持横幅的图片模型");
  }
  if (!ratios.includes(ratio)) throw new Error("所选模型不支持当前画面比例");
  if (project.canvasStage && entry.kind === "camera" && size && !fitsBoardImageRatio(size, ratio)) throw new Error("所选分辨率与机位画幅不符，请调整分辨率或画幅。");
  if (size && !sizes.includes(size)) throw new Error("所选模型不支持当前图片分辨率");
  return { directory, providerId: model.providerId, modelId: model.modelId, outputDirectory: "assets/storyboardRefs",
    prompt, images: refs, ratio, ...(size ? { size } : {}) };
}

export function newAssetGenerationRecord(entry: AssetEntry, prompt: string): AssetRecord {
  const capture = castPlan(entry) ? adoptedRecord(entry)?.capture : entry.capture;
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    state: "pending",
    prompt,
    ids: [],
    ...(entry.kind === "character" ? { layout: "characterSheet" as const, sheetOrientation: entry.sheetOrientation ?? "landscape" } : {}),
    ...(isStudioAsset(entry) && !(entry.kind === "character" && entry.sheetOrientation === "portrait") ? { standard: "whiteStudio" as const } : {}),
    ...(entry.kind === "camera" && capture ? { capture: JSON.parse(JSON.stringify(capture)) } : {}),
    ...(entry.kind === "scene" && entry.sceneScale ? { sceneScale: { ...entry.sceneScale } } : {}),
  };
}
