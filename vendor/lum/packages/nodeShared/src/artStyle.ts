export const artStyles = [
  { id: "live", name: "真人电影", animated: false, prompt: "真实摄影，人物保留自然肤理与细微表情，材质受光可信，镜头透视、重心与接触阴影协调。" },
  { id: "guomanSanwei", name: "3D 国漫", animated: true, prompt: "东方三维动画，五官和发束按设定雕塑，丝绸与金属分层着色，体积光清晰，衣袂随身法收势。保留造型美感，避免真人化。" },
  { id: "cartoon3d", name: "3D 卡通动画", animated: true, prompt: "立体卡通造型，夸张比例和圆润体块，柔和反弹光，简洁材质和清晰眼神。挤压拉伸保持体积，表情易读。" },
  { id: "anime", name: "日系二次元", animated: true, prompt: "二维手绘动画，利落线稿，稳定脸型、眼型与发束分组，赛璐璐平涂分色，明确硬边阴影，关键姿势干净。避免写实皮肤和三维塑料感。" },
  { id: "guofengErwei", name: "2D 国风动画", animated: true, prompt: "二维国风手绘，线条疏密与提按有变化，衣纹有节奏，分层平涂结合设色背景，以虚实留白组织景深。保留平面笔触。" },
  { id: "western", name: "美式动画", animated: true, prompt: "图形化轮廓与鲜明色块，线条粗细有节奏，五官表情和肢体剪影清晰，动作有预备、夸张对比与停顿，保持角色辨识点。" },
  { id: "shuimoXieyi", name: "水墨写意", animated: true, prompt: "以浓淡干湿和飞白塑形，留白传达空间，墨色层次随景深递减。保持笔势连贯，晕染有节制，主体轮廓稳定。" },
  { id: "toon3d", name: "3D 转 2D", animated: true, prompt: "三维结构配合二维卡通渲染，透视体积稳定，描边连贯，色阶分明，硬边阴影随形体转折，避免高光闪烁和线条爬动。" },
  { id: "clay", name: "黏土动画", animated: true, prompt: "手工黏土定格动画，保留指印和塑形接缝，小型布景柔光，接触阴影明确。逐格位移有节奏，局部形变保持体积。" },
  { id: "custom", name: "自定义风格", animated: false, prompt: "沿用指定的造型比例、线条、色板、材质与运动规律，保持各镜一致。" },
] as const;

export type ArtStyleId = typeof artStyles[number]["id"];

export function isArtStyle(value: unknown): value is ArtStyleId {
  return artStyles.some(style => style.id === value);
}

export function artPrompt(id?: string) {
  const style = artStyles.find(item => item.id === id);
  return style ? style.name + " · " + style.prompt : "";
}

// 资产制作只借用色光、材质等风格。场面调度、演员与服化道留给正式分镜。
export function assetStyleText(text: string) {
  return text.split(/[，,。；;\n]+/u).map(part => part.trim()).filter(part => part &&
    !/人物|角色|主角|男女|人群|人像|演员|人影|群演|军阵|军队|士兵|将士|天兵|官兵|人形|脸|眼神|五官|肤|衣|发丝|发束|甲胄|盔甲|金甲|服装|动作|站姿|表情|肢体|面部|长翎|飘带|披风|[＠@]|\b(?:humans?|people|persons?|actors?|army|soldiers?|portraits?|costumes?)\b/iu.test(part)
  ).join("，");
}

export const emptyPlateRule = "纯环境空镜，仅绘制场地与固定陈设。前中远景均无人，移除角色、群像、动物及其倒影并补全遮挡处的背景。忽略其他描述与参考图中的表演和站位。不添加文字或标记。";

export function characterViews(form?: "auto" | "human" | "nonhuman") {
  const shape = form === "human" ? "保持人形比例，正面、侧面、背面全身站姿加面部特写" :
    form === "nonhuman" ? "非人形，保持原物种或机械结构、肢体数量和自然姿态，禁止拟人化或套用人体骨架。正侧背完整形态加标志性局部特写" :
      "依据描述保留原物种、结构和自然姿态，非人角色不拟人化。正侧背完整形态加标志性局部特写";
  return shape + "，同一主体，纯白背景，无文字。";
}
