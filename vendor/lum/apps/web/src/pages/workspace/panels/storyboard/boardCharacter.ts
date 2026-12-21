import type { AssetEntry, CharacterForm } from "./boardAssetCatalog";

export const characterForms = [
  { value: "auto", label: "自动", hint: "按提示词和参考图保留原型。只描写局部时，画面也只展示该局部。" },
  { value: "human", label: "人形", hint: "适合人物及明确采用人形骨架的角色。外观由描述决定，音色不参与生图。" },
  { value: "nonhuman", label: "非人形", hint: "适合动物、神兽、昆虫或机械。请写明物种、身体结构和自然姿态。" },
] as const;

export function characterFormOf(entry: AssetEntry, parent?: AssetEntry): CharacterForm {
  return (entry.kind === "look" ? parent : entry)?.characterForm ?? "auto";
}

export function formGuidance(form: CharacterForm) {
  if (form === "human") return "保留指定的人形骨架、身份和身体比例，其余外观按角色设定。";
  if (form === "nonhuman") return "非人形原型优先。严格沿用物种或物件本身的结构、附肢数量、支撑方式和姿态。禁止拟人化、兽首人身或擅自添加人的面孔、肢体、衣装。";
  return "仅按本角色描述与参考图确定形态。非人形主体保持原型，不拟人化。未指定的部位不补造。";
}

// 角色和妆造的版式用于后续切图。造型文字单独保留，用户可按资产改写。
export function defaultAppearancePrompt(entry: AssetEntry, parent?: AssetEntry) {
  const form = characterFormOf(entry, parent);
  const identity = form === "human" ? "保留同一角色的脸型、五官、肤色、年龄感和身形。按设定展示发型与服装。"
    : "锁定主体的轮廓、比例、结构、材质与标志性细节。按原型自然呈现，保留原有纹样和色彩。";
  return entry.kind === "look" ? identity + "只改变本次指定的造型细节，额外参考图不改变原角色身份。" : identity;
}

export function characterSheetGuidance(entry: AssetEntry, parent?: AssetEntry) {
  if (entry.kind !== "character" && entry.kind !== "look") return;
  const form = characterFormOf(entry, parent);
  const views = form === "human" ? "正面全身、90°纯侧面全身、180°背面全身" : "正面全貌、90°纯侧面全貌、180°背面全貌";
  const detail = form === "human" ? "正面头肩肖像" : "正面辨识特征近景";
  const layout = entry.kind === "look"
    ? "输出一张 16:9 横向妆造三视图，正好三个等宽画格，从左到右依次为" + views + "。不加局部特写。"
    : entry.sheetOrientation === "portrait" ? [
        "输出一张 9:16 竖版角色定妆表，正好两列两行等宽等高，细分隔线位于画幅正中。",
        form === "human" ? "上排依次为正脸、90°纯侧脸头肩近景。下排依次为正面、180°背面全身。"
          : "上排依次为正面、90°纯侧面辨识特征近景。下排依次为正面、180°背面全貌。",
        "四格使用中性灰无缝影棚背景、柔和均匀的光线，忽略参考资料中的其他排版。不添加其他主体、标题、水印或界面。",
      ].join("\n")
      : "输出一张 16:9 横向角色定妆表，正好四个等宽画格，从左到右依次为" + detail + "、" + views + "。";
  return [
    layout,
    "每格只展示同一主体的一个角度，整体视图等大，轮廓完整。局部设定只展示指定部分，不延伸成完整角色。",
    formGuidance(form),
    entry.appearancePrompt?.trim() ?? defaultAppearancePrompt(entry, parent),
  ].filter(Boolean).join("\n");
}
