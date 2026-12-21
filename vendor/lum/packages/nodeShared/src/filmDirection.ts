import { artPrompt, assetStyleText, isArtStyle, type ArtStyleId } from "./artStyle";

// 项目只保存采用的文字。参考图片、模型凭据和个人评价不随工作区文件流转。
export const directionPath = "filmDirection.json";
export const directionMaxBytes = 2 * 1024 * 1024;
export const visualFields = [
  ["composition", "构图", "主体位置、留白、前后景关系"],
  ["lens", "镜头", "景别、透视、景深，焦段仅作估计"],
  ["light", "光影", "主光来源、方向、软硬与遮挡"],
  ["color", "色彩", "环境和人物的主色、明暗与饱和度"],
  ["shape", "造型比例", "头身比、面部比例、轮廓与体块"],
  ["line", "线条", "描边粗细、笔触、线条收尾或无描边"],
  ["shading", "着色与渲染", "分色层次、明暗边界、表面质感"],
  ["skin", "人物", "面部、眼神、发束与表情处理"],
  ["fabric", "服化道", "面料、结构、磨损和反光"],
  ["air", "环境", "天气、空气透视、地面接触"],
  ["finish", "后期", "高光过渡、锐度、颗粒与反差"],
] as const;
export const textureControls = [
  ["person", "真人肤质", "人物入镜时，保留年龄相符的肤理、眼睑湿润与细微不对称，汗水灰尘依剧情变化，避免蜡面磨皮。"],
  ["material", "服装材质", "按材质区分金属反光、皮革压痕和织物重量，褶皱随受力点变化，磨损沿用定妆状态。"],
  ["lighting", "自然布光", "光来自场景中合理的光源，阴影方向、眼神光和环境反射彼此一致，保留亮部层次。"],
  ["physics", "环境物理", "遵循重力与接触关系，风雨方向统一，发丝、布料与树枝随重量产生不同延迟，远景随空气透视衰减。"],
] as const;
export type VisualField = typeof visualFields[number][0];
export type TextureControl = typeof textureControls[number][0];
export type Look = { name: string; artId?: ArtStyleId; customStyle?: string; fields: Partial<Record<VisualField, string>>; texture: TextureControl[] };

export function artControls(id?: ArtStyleId): readonly (readonly [TextureControl, string, string])[] {
  if (!id || id === "live") return textureControls;
  const flat = id === "anime" || id === "guofengErwei" || id === "shuimoXieyi" || id === "western" || id === "toon3d";
  return [
    ["person", "造型稳定", "转面、俯仰和表情变化中维持人物头身比例、五官间距、发型剪影和服饰分区。"],
    ["material", flat ? "笔触与描边" : "材质统一", flat ? "轮廓线粗细、笔触方向、填色边界遵循同一套规则，避免线条爬动。" : "同类表面的纹理尺度、粗糙度和高光形状一致，避免材质漂移。"],
    ["lighting", flat ? "明暗分层" : "光影层次", flat ? "遵循画风的明暗分层与留白，保持光源方向和投影关系。" : "用主光和反弹光交代体块，接触阴影贴合支撑面，保持色板稳定。"],
    ["physics", "动态连贯", "保持重心和支撑点稳定，动作按预备、发力、缓冲分拍，衣摆和发束延迟跟随并收稳。"],
  ];
}
export type Taste = { enabled: boolean; like: string[]; avoid: string[]; note: string };
export type Direction = { version: 1; looks: Look[]; scopes: Record<string, Look>; taste: Taste };
export type DirectionImage = { path: string; mimeType: string };

export function emptyTaste(): Taste {
  return { enabled: false, like: [], avoid: [], note: "" };
}
export function emptyDirection(): Direction {
  return { version: 1, looks: [], scopes: {}, taste: emptyTaste() };
}
function invalid(): never {
  throw new Error("视觉设定格式不正确，原数据未覆盖");
}
function object(value: unknown): Record<string,unknown> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string,unknown>;
}
function string(value: unknown, max: number) {
  if (typeof value !== "string" || value.length > max) invalid();
  return value.trim();
}
function tags(value: unknown) {
  if (!Array.isArray(value) || value.length > 30) invalid();
  return [...new Set(value.map(item => string(item, 48)).filter(Boolean))];
}
export function readTaste(input: unknown): Taste {
  const item = object(input);
  if (typeof item.enabled !== "boolean") invalid();
  return { enabled: item.enabled, like: tags(item.like), avoid: tags(item.avoid), note: string(item.note, 500) };
}
function readLook(value: unknown): Look {
  const item = object(value);
  const fields = object(item.fields);
  const result: Look = { name: string(item.name, 60), fields: {}, texture: [] };
  if (item.artId !== undefined) {
    if (!isArtStyle(item.artId)) invalid();
    result.artId = item.artId;
    if (item.artId === "custom" && item.customStyle !== undefined) result.customStyle = string(item.customStyle, 400);
  }
  for (const [key] of visualFields) {
    if (fields[key] === undefined) continue;
    const text = string(fields[key], 240);
    if (text) result.fields[key] = text;
  }
  const chosen = tags(item.texture);
  for (const [key] of textureControls) if (chosen.includes(key)) result.texture.push(key);
  return result;
}
export function readDirection(text: string): Direction {
  const data = object(JSON.parse(text));
  if (data.version !== 1 || !Array.isArray(data.looks) || data.looks.length > 80) invalid();
  const result = emptyDirection();
  result.looks = data.looks.map(readLook);
  result.taste = readTaste(data.taste);
  for (const [key, look] of Object.entries(object(data.scopes))) {
    if (!/^(?:project|shots|(?:asset|shot|node):[^\x00-\x1f]{1,256})$/.test(key)) invalid();
    result.scopes[key] = readLook(look);
  }
  return result;
}
function clean(text: string) {
  return text.replace(/[\x00-\x1f]+/g, " ").replace(/[@{}<>]/g, ch =>
    ({ "@":"＠", "{":"｛", "}":"｝", "<":"＜", ">":"＞" })[ch] ?? ch);
}
export function tasteText(taste: Taste) {
  return [taste.like.length ? "偏好" + taste.like.join("、") : "", taste.avoid.length ? "避免" + taste.avoid.join("、") : "", taste.note.trim()].filter(Boolean).join("。");
}

// 局部设定逐项覆盖项目设定。选中「只取光色」时不带入参考片的演员或机位。
function scopedLooks(data: Direction, target: string) {
  return [...new Set(["project", ...(target.startsWith("shot:") ? ["shots"] : []), target])]
    .map(scope => data.scopes[scope]).filter((look): look is Look => !!look);
}

export function directionArt(data: Direction, target = "project") {
  return scopedLooks(data, target).reverse().find(look => look.artId)?.artId;
}

export function directionText(data: Direction, target = "project", personal?: Taste, limit=1600, skipArt=false, assetOnly?: "scene" | "character") {
  const fields: Look["fields"] = {};
  const texture = new Set<TextureControl>();
  let art: Look | undefined;
  for (const look of scopedLooks(data, target)) {
    if (look.artId) {
      if (look.artId !== art?.artId || look.artId === "custom") {
        for (const [key] of visualFields) if (key !== "composition" && key !== "lens") delete fields[key];
        texture.clear();
      }
      art = look;
    }
    Object.assign(fields, look.fields);
    for (const key of look.texture) texture.add(key);
  }
  if (assetOnly) {
    const style = assetStyleText([artPrompt(art?.artId), art?.customStyle].filter(Boolean).join("，"));
    // 定妆表使用独立的影棚背景和布光，不叠加实景地貌、时间、天气与镜头画面。
    const grade = assetOnly === "character" ? [] : visualFields.flatMap(([key, label]) => {
      if (!["light", "color", "line", "shading", "air", "finish"].includes(key)) return [];
      const value = assetStyleText(fields[key] ?? "");
      return value ? [label + " · " + value] : [];
    });
    const text = [style, ...grade].filter(Boolean).join("\n");
    return text && limit >= 60 ? ("资产色光与画风\n" + text).slice(0, limit).replace(/[\uD800-\uDBFF]$/, "") : "";
  }
  const notes = [
    ...visualFields.map(([key, label]) => fields[key] && (!skipArt || key === "composition" || key === "lens") ? label + " · " + fields[key] : ""),
    ...artControls(art?.artId).map(([key,, text]) => !skipArt && texture.has(key) ? text : ""),
    !skipArt && data.taste.enabled && tasteText(data.taste) ? "项目偏好 · " + tasteText(data.taste) : "",
    !skipArt && personal?.enabled && tasteText(personal) ? "个人偏好 · " + tasteText(personal) : "",
  ].filter(Boolean).map(clean);
  const style = !skipArt && art?.artId ? artPrompt(art.artId) + (art.customStyle ? " " + clean(art.customStyle) : "") : "";
  if ((!notes.length && !style) || limit < 60) return "";
  const heading = style ? "本镜美术（画风冲突时优先） · " + style : "视觉参考（镜头明确要求优先，项目偏好优先于个人偏好）";
  if (heading.length >= limit) return heading.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "") + "…";
  let remaining = limit - heading.length;
  const lines: string[] = [];
  for (const [index, line] of notes.entries()) {
    const max = Math.max(12, Math.floor(remaining / (notes.length - index)) - 1);
    const part = line.length > max ? line.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, "") + "…" : line;
    if (remaining <= part.length) break;
    lines.push(part);
    remaining -= part.length + 1;
  }
  return [heading, ...lines].join("\n");
}
