import type { NodeImageRequest, NodeMediaModel } from "@lum/nodes-scaffold/nodeAi";
import { adoptedRecord, belongsToCharacterSheet, type AssetEntry, type AssetMedia, type AssetRecord } from "./boardAssetCatalog";
import type { BoardProject } from "./boardProject";

function isStudioAsset(entry: AssetEntry) {
  return entry.kind === "character" || entry.kind === "look";
}

const studioRequirements = [
  "每个画格都使用均匀的纯白色（#FFFFFF）无缝影棚背景与白色地面，四周留明显白边。禁止黑底、灰底、渐变、纹理、场景、边框和文字。",
  "大型漫射面光加柔和补光，光线均匀，肤色自然，低反差，面部五官和服装材质清晰。全身图只保留极浅的脚底接触阴影；禁止硬阴影、暗角、逆光、彩色灯光和电影调色。",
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
  "交付一张横版、单画面、全幅连续的写实三维大场景鸟瞰图，供在总览图上选择摄影机位置和朝向。整个画面采用同一个斜上方视点、同一种透视和连续的空间比例。",
  "外景用斜上方鸟瞰，像从低空航拍一个真实地点。完整呈现建筑、街路、河道、院落与出入口的相对位置。外景以及室内外混合场景中的建筑必须完整保留屋顶、屋檐和外墙。依据场景设定保留露天院落、天窗和明确存在的屋顶破损。",
  "仅当场景明确以室内空间为主体时，可在总览中揭开妨碍观察室内布局的顶部和近侧墙，露出连续的地面、门窗、家具、通道和相邻房间。其他建筑保持完整。无法判断室内外时，默认保留屋顶。保留真实材质、光照和空间深度。",
  "让可站立和走动的区域、建筑连接和通往下一空间的路线清晰。主体空间占据大部分画幅，边缘可留少量空位；室外自然地形和室内外轮廓都保持连贯。",
  "场景出现巨型主体时，在同一空间中保留能辨认大小的既有人物、建筑或地形。用真实遮挡、接触位置和远近透视交代体量。",
  "成图只包含这个地点的一张总览。禁止设定板、展示页、拼贴、多宫格、分栏、副图、平面图、立面图、示意图、标题栏、图例、注释、标签、箭头、角标、页框和水印。参考图只用于环境、结构、材质与风格；不得沿用参考图的版式或说明文字。",
].join("\n");

export const cameraViewGuidance = [
  "交付一张横版、单画面、满幅的写实电影场景图，视线从标记的摄影机位置朝向箭头目标，按给定焦段表现真实透视。",
  "绿色框表示取景区域，橙点表示相机位置，箭头指向拍摄目标。带标记总览用于定位，局部图用于核对结构和材质。保留现场建筑、门窗、家具、光源以及前中后景的相对关系。",
  "按真实建筑还原相机视野，恢复总览中为观察布局而隐藏的屋顶、天花板和墙面。相机从外部看到完整的建筑外观，从室内看到真实的天花板和围护结构；露天和破损结构按场景设定呈现。",
  "巨型主体按焦段和取景范围选择完整轮廓或局部细节。保留自然可见的尺度参照，沿用同一总览的比例与方位。",
  "成图只呈现相机所见。禁止复制总览图、揭顶剖视、版面拼图、取景框、箭头、文字、角标和水印。",
].join("\n");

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

export function assetGenerationInput(project: BoardProject, entry: AssetEntry) {
  const parent = project.assetCatalog?.find(item => item.id === entry.parentId);
  const adoptedParent = adoptedRecord(parent);
  const base = adoptedParent?.image;
  const usesStudio = isStudioAsset(entry);
  const refs: AssetMedia[] = [];
  const lines = usesStudio ? [entry.name, entry.prompt] : [project.stylePrompt, entry.name, entry.prompt];
  let portrait: AssetMedia | undefined;
  if (entry.kind === "camera") {
    const capture = entry.capture;
    if (!base || !capture || capture.source !== adoptedParent.id) throw new Error("请在已采用的片场总览上重新取景");
    refs.push(capture.marked);
    lines.unshift(cameraViewGuidance);
    lines.push("片场："+parent?.name+" "+parent?.prompt,
      "归一化坐标（从左上角起）："+JSON.stringify({范围:capture.box,机位:capture.point,朝向目标:capture.target,焦段:capture.lens+" mm"}));
  } else if (entry.kind === "look") {
    if (!parent || !base) throw new Error("请先为角色生成或导入定妆照");
    const defaultLook = project.assetCatalog?.find(item => item.id === parent.defaultChildId);
    const originalViews = defaultLook?.records.find(record => belongsToCharacterSheet(record, adoptedParent));
    const viewRecord = originalViews ?? adoptedRecord(defaultLook);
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
  if (usesStudio && !(entry.kind === "character" && entry.sheetOrientation === "portrait")) lines.push(...studioRequirements);
  if (entry.kind === "scene" || entry.kind === "camera") {
    lines.push(assetScaleGuidance(project, entry));
    lines.push("剧本、参考图和风格描述用于还原实际地点、建筑、时代、材质与光照。屋顶、墙体与取景方式遵循开头对应的总览或机位规则。全幅只输出一张连续空间画面。");
  }
  if (entry.reference) refs.push(entry.reference);
  return { prompt: lines.filter(Boolean).join("\n"), refs, portrait };
}

function supportsImageInputs(model: NodeMediaModel, count: number) {
  return !model.mode?.length || model.mode.some(rule => (Array.isArray(rule) ? rule : [rule]).some(mode =>
    (mode === "text" && count === 0) || (mode === "singleImage" && count === 1) || (mode === "multiReference" && count > 0) ||
    (/^imageReference:\d+$/.test(mode) && count > 0 && count <= Number(mode.split(":")[1]))
  ));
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
function isCharacterSheetSize(value: string, ratio: string) {
  const dimensions = pixelDimensions.exec(value.trim());
  if (!dimensions) return true;
  const width = Number(dimensions[1]), height = Number(dimensions[2]);
  // 一些模型的固定分辨率会按像素对齐，实际比例略有偏差。
  const target = ratio === "9:16" ? 9 / 16 : 16 / 9;
  return height > 0 && Math.abs(width / height / target - 1) <= 0.02;
}

export function assetImageOptions(entry: AssetEntry, model: NodeMediaModel): { ratios: string[]; sizes: string[]; defaultRatio?: string } {
  const sizes = [...new Set(model.imageSizes)];
  if (isStudioAsset(entry)) {
    const ratio = characterSheetRatio(entry);
    const compatibleSizes = sizes.filter(value => isCharacterSheetSize(value, ratio));
    const supported = model.imageRatios?.length ? model.imageRatios.includes(ratio) : !sizes.length || compatibleSizes.length > 0;
    return { ratios: supported ? [ratio] : [], sizes: compatibleSizes, defaultRatio: supported ? ratio : undefined };
  }
  const preferred = ["16:9", "3:2", "4:3"];
  const available = model.imageRatios?.length ? model.imageRatios : preferred;
  const useLandscape = entry.kind !== "prop";
  const ratios = [...new Set(useLandscape ? available.filter(value => isLandscapeRatio(value) || value.toLowerCase() === "auto") : available)];
  const defaultRatio = preferred.find(value => ratios.includes(value)) ??
    (useLandscape ? ratios.find(isLandscapeRatio) : undefined) ?? ratios[0];
  return { ratios, sizes, defaultRatio };
}

export function createAssetImageRequest(project: BoardProject, entry: AssetEntry, model: NodeMediaModel, directory: string, settings: AssetImageSettings = {}): NodeImageRequest {
  if (!entry.name.trim() || (entry.kind !== "camera" && !entry.prompt.trim())) throw new Error(entry.kind==="camera" ? "请填写机位名称" : "请填写名称和提示词");
  const { prompt, refs, portrait } = assetGenerationInput(project, entry);
  if (entry.kind === "camera" && entry.capture) {
    if (entry.capture.crop && supportsImageInputs(model, refs.length + 1)) refs.splice(1, 0, entry.capture.crop);
    else refs[0] = entry.capture.composite ?? entry.capture.marked;
  }
  if (portrait && supportsImageInputs(model, refs.length + 1)) refs.push(portrait);
  if (!supportsImageInputs(model, refs.length)) throw new Error("所选模型不支持当前参考图数量，请更换图片模型");

  const { ratios, sizes, defaultRatio } = assetImageOptions(entry, model);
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
