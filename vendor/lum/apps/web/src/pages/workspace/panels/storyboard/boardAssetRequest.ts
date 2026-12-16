import type { NodeImageRequest, NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { referenceUsePrompt, type ReferenceSource } from "@lum/node-shared/referenceUse";
import type { useFilmMemory } from "@lum/node-shared/useFilmMemory";
import { cameraDirectionText, cameraGuideText, type CameraDirection } from "./boardCameraDirection";
import { adoptedRecord, assetReferences, belongsToCharacterSheet, type AssetEntry, type AssetMedia, type AssetRecord, type AssetReference, type CameraCapture } from "./boardAssetCatalog";
import type { ArtStyleId } from "@lum/node-shared/artStyle";
import { isSceneImage } from "@lum/node-shared/sceneStage";
import { boardArt, type BoardProject } from "./boardProject";

function isStudioAsset(entry: AssetEntry) {
  return entry.kind === "character" || entry.kind === "look";
}

const studioRequirements = [
  "每个画格都使用均匀的纯白色（#FFFFFF）无缝影棚背景与白色地面，四周留明显白边。禁止黑底、灰底、渐变、纹理、场景、边框和文字。",
  "在均匀柔光下清楚展示设定中的肤色、五官和服装材质。全身图只保留极浅的脚底接触阴影，保留角色本身的描边与明暗分色。避免暗角、逆光和彩色灯光。",
  "白底、柔光、画格数量和人物一致性是固定要求，优先于造型描述和参考图的背景光线。"
];

export function characterSheetGuidance(entry: AssetEntry) {
  if (entry.sheetOrientation !== "portrait") return "输出一张 16:9 横向角色定妆表，正好四个等宽画格。由左到右依次为：正面头肩肖像、正面全身、90°纯侧面全身、180°背面全身。";
  return [
    "输出一张 9:16 竖版角色定妆表，正好两列两行，等宽等高。细浅色分隔线位于画幅正中，画格铺满画布。",
    "左上 FACE FRONT：正脸头肩近景，直视镜头。右上 FACE SIDE：90°纯侧脸头肩近景，面朝左。两格脸部等大，清楚展示五官、发际和轮廓。",
    "左下 BODY FRONT：正面全身。右下 BACK：180°背面全身。两格自然站立，头到脚完整可见、大小相同，脚底对齐。",
    "四格统一中性灰无缝影棚背景、柔和均匀的光线，在各格左上角用小号白字标出对应英文视角。保留同一角色的相貌、身形、发型、服装及用户指定的画风。",
    "以本竖版四格构图和布光为准。忽略参考资料中的其他排版，不添加其他人物、标题、侧栏、水印或界面元素。"
  ].join("\n");
}

export const sceneOverviewGuidance = [
  "按作品美术设定交付一张横版、单画面、全幅连续的大场景鸟瞰图，供在总览图上选择摄影机位置和朝向。整个画面采用同一个斜上方视点、同一种透视和连续的空间比例。",
  "外景用斜上方鸟瞰。完整呈现建筑、街路、河道、院落与出入口的相对位置。外景以及室内外混合场景中的建筑必须完整保留屋顶、屋檐和外墙。依据场景设定保留露天院落、天窗和明确存在的屋顶破损。",
  "仅当场景明确以室内空间为主体时，可在总览中揭开妨碍观察室内布局的顶部和近侧墙，露出连续的地面、门窗、家具、通道和相邻房间。其他建筑保持完整。无法判断室内外时，默认保留屋顶。用与画风相符的材质、光照和层次交代空间深度。",
  "让可站立和走动的区域、建筑连接和通往下一空间的路线清晰。主体空间占据大部分画幅，边缘可留少量空位；室外自然地形和室内外轮廓都保持连贯。",
  "场景出现巨型主体时，在同一空间中保留能辨认大小的既有人物、建筑或地形。用真实遮挡、接触位置和远近透视交代体量。",
  "成图只包含这个地点的一张总览。禁止设定板、展示页、拼贴、多宫格、分栏、副图、平面图、立面图、示意图、标题栏、图例、注释、标签、箭头、角标、页框和水印。参考图只用于环境、结构、材质与风格；不得沿用参考图的版式或说明文字。",
].join("\n");

export const cameraViewGuidance = [
  "从保存的摄影机位置生成一张符合成片美术设定的满幅画面。第一张参考图是片场定位图，橙点是摄影机所在的位置，箭头尖端是它看向的位置，绿框标出要拍摄的区域。",
  "把镜头放在橙点所代表的现场位置，沿箭头建立新的视线。按照本镜要求的机位高度、俯仰角、画面左右关系和焦段，重新安排近处遮挡、地平线与远景，呈现指定主体和动作。箭头在参考图上的上下方向只表示图中位置。",
  "依据参考图识别地标、材质和光线。只画从新机位确实可见的部分，室内恢复实际可见的天花板和墙面。成图是一张完整的新视角画面，不要裁切绿框、描摹参考图的透视或画出辅助标记。",
].join("\n");

export function cameraSetupDescription(capture: CameraCapture) {
  const percent = (value: number) => Math.round(value * 1000) / 10 + "%";
  const location = ([x, y]: CameraCapture["point"]) => `距左 ${percent(x)}、距顶 ${percent(y)}`;
  const [left, top, width, height] = capture.box;
  const setup = capture.direction ? cameraDirectionText(capture.direction) + "\n" : `镜头焦段 ${capture.lens} mm。`;
  return setup + `按总览定位：摄影机在${location(capture.point)}，拍向${location(capture.target)}。取景区域从${location([left, top])}到${location([left + width, top + height])}。`;
}

// 名称和实际提交顺序一致，首张始终是自动附带的机位定位图。
export function cameraReferenceNames(references: AssetReference[]) {
  const names = ["机位定位图"];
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
  const anchors = sceneScale.anchors.trim();
  return [
    "以场景中的人物、门洞、桥梁或山脊等可辨认物体交代主体大小。沿用已有地标的名称和相对位置，尊重剧本与参考图中的比例。只有资料明确给出尺寸时才使用具体数值。",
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

export function assetReferenceSources(project: BoardProject, entry: AssetEntry, model?: NodeMediaModel): ReferenceSource[] {
  const look = entry.kind === "look" ? lookReferences(project, entry) : undefined;
  const camera = entry.kind === "camera";
  const offset = camera || look ? 2 : 1;
  const sources: ReferenceSource[] = assetReferences(entry).map((image, index) => ({
    id: image.path, image, number: index + offset, label: image.label,
  }));
  const first = camera ? entry.capture?.marked : look?.first;
  if (first) sources.unshift({ id: first.path, image: first, label: camera ? "机位定位图" : "原角色参考", number: 1 });
  const portrait = look?.portrait;
  if (portrait && (!model || supportsImageInputs(model, sources.length + 1))) {
    sources.push({ id: portrait.path, label: "原角色头像", image: portrait });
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
  const refs: AssetMedia[] = [];
  const lines: string[] = [];
  if (entry.kind !== "camera") {
    if (!usesStudio) lines.push(art.prompt);
    else if (art.prompt) lines.push("角色美术设定（只应用于角色造型和绘制方式，背景与布局遵循定妆表要求）：" + art.prompt);
    lines.push(entry.name, entry.prompt);
  }
  let portrait: AssetMedia | undefined;
  if (entry.kind === "camera") {
    const capture = entry.capture;
    if (!parent || !base || !capture || capture.source !== adoptedParent.id) throw new Error("请在已采用的片场总览上重新取景");
    refs.push(capture.marked);
    const names = cameraReferenceNames(assetReferences(entry));
    const shotPrompt = purpose === "image"
      ? replaceCameraMentions(entry.prompt, names, (name, index) => `第${index + 1}张参考图「${name}」`)
      : entry.prompt;
    // 总览提示词包含原摄影机的构图指令；同一地点由标记图定位。
    lines.push("片场：" + parent.name + "。本镜拍摄要求：", entry.name, shotPrompt, cameraSetupDescription(capture), cameraViewGuidance);
    if (names.length > 1) {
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
    lines.push(
      views && viewRecord?.sheetOrientation === "portrait" ? "第一张图为原角色正面和背面全身参考。沿用这两个角度的衣着结构和身体比例，补出一致的90°侧面全身，按下面的三视图布局制作换装。" :
      views ? "这是同一角色的换装任务。以第一张原角色三视图为底稿，逐格保留原图的机位、轮廓、比例、朝向、站姿、取景和人物大小。若有原角色头像，用它锁定面部特征。" :
        "以第一张角色头像锁定身份，生成这个角色的第一套妆造三视图。",
      "锁定原角色的脸型、五官、肤色、年龄、身高、体型、骨架比例和辨识特征。只按本次妆造描述更换服装、配饰、妆容和发型。有额外服装参考时，只提取穿着，不使用其中的模特身份。",
      "输出一张 16:9 横向三视图。必须正好三个等宽画格，从左到右固定为正面全身、90°纯侧面全身、180°背面全身。三格为同一人物穿同一套衣服，平视、自然站立、头脚完整、同一地平线、同一尺寸。不要追加头像、斜侧角度、拼入局部或合并画格。"
    );
  } else if (entry.kind === "character") lines.push(
    characterSheetGuidance(entry),
    "四格是同一人物和同一套默认妆造，锁定五官、肤色、年龄、身高、体型与服装细节。全身图统一平视、自然站立、头脚完整、同一地平线、同一尺寸。",
    entry.voice ? [entry.voice.sex, entry.voice.age].join("，") : ""
  );
  else if (entry.kind === "scene") lines.unshift(sceneOverviewGuidance);
  else lines.push("制作单件影视道具定型参考图，清楚展示材质、结构与轮廓，纯净背景。");
  if (art.follow) lines.push("保留资产的身份、形状和空间关系。原描述或参考图的表现技法与当前美术设定冲突时，按当前设定呈现。");
  if (usesStudio && !(entry.kind === "character" && entry.sheetOrientation === "portrait")) lines.push(...studioRequirements);
  if (entry.kind === "scene" || entry.kind === "camera") {
    lines.push(assetScaleGuidance(project, entry));
    if (entry.kind === "scene") lines.push("剧本、参考图和风格描述用于还原实际地点、建筑、时代、材质与光照。屋顶、墙体与取景方式遵循开头对应的总览规则。全幅只输出一张连续空间画面。");
  }
  for (const { path, mimeType } of assetReferences(entry)) refs.push({ path, mimeType });
  const guide = stageGuide(project, entry);
  if (guide) {
    let position = refs.findIndex(image => guide.path === image.path) + 1;
    if (!position) position = refs.push({ path: guide.path, mimeType: guide.mimeType });
    lines.push("第 " + position + " 张是本机位的白模构图参考。保持其地平线、透视、主体比例、遮挡和前中后景位置。仅使用空间关系，材质、建筑细节和光线依据图 1 与本镜要求还原，移除白模质感、辅助线及界面标记。");
  }
  const uses = referenceUsePrompt(assetReferenceSources(project, entry, model), entry.referenceUses);
  if (uses) {
    lines.push(uses);
    if (entry.kind === "camera") lines.push("图 1 的机位与朝向标记仍用于定位。图像外观按指定用途取舍。");
    if (usesStudio) lines.push("按指定用途取舍参考图的外观，保留本任务规定的影棚背景、版式、视角和站姿。");
  }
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

export function prepareDirectedImage(request: NodeImageRequest, model: NodeMediaModel, direction: CameraDirection | undefined,
  append: ReturnType<typeof useFilmMemory>["append"], match: string, target: string, skipArt = false) {
  const count = request.images?.length ?? 0;
  const guide = direction?.guide && supportsCameraGuide(model, count) ? direction : undefined;
  const prompt = guide ? request.prompt + "\n" + cameraGuideText(count + 1) : request.prompt;
  request.prompt = append(prompt, "media", match, model.modelId, target, skipArt);
  return { request, guide };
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
  if (!entry.name.trim() || (entry.kind !== "camera" && !entry.prompt.trim())) throw new Error(entry.kind==="camera" ? "请填写机位名称" : "请填写名称和提示词");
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
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    state: "pending",
    prompt,
    ids: [],
    ...(entry.kind === "character" ? { layout: "characterSheet" as const, sheetOrientation: entry.sheetOrientation ?? "landscape" } : {}),
    ...(isStudioAsset(entry) && !(entry.kind === "character" && entry.sheetOrientation === "portrait") ? { standard: "whiteStudio" as const } : {}),
    ...(entry.kind === "camera" && entry.capture ? { capture: JSON.parse(JSON.stringify(entry.capture)) } : {}),
    ...(entry.kind === "scene" && entry.sceneScale ? { sceneScale: { ...entry.sceneScale } } : {}),
  };
}
