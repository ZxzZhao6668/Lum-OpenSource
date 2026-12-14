import { referencePromptModel } from "./promptText";

export type TrumanCastActor = {
  id: string;
  name: string;
  color: string;
  start: number;
  end: number;
  x: number;
  y: number;
  imageNodeId: string;
  imagePath: string;
  characterName: string;
};

export type TrumanCast = { videoNodeId: string; videoPath: string; actors: TrumanCastActor[]; duration?: number; ratio?: string };

function colorName(color: string) {
  const rgb = Number.parseInt(color.slice(1), 16);
  const r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
  const max = Math.max(r, g, b), range = max - Math.min(r, g, b);
  if (max < 28) return "黑色";
  if (range < 24) return max > 225 ? "白色" : "灰色";
  const hue = ((max === r ? (g - b) / range : max === g ? (b - r) / range + 2 : (r - g) / range + 4) + 6) % 6 * 60;
  if (hue >= 36 && hue < 50) return "金黄色";
  if (hue >= 210 && hue < 255) return "蓝色";
  return ["红色", "橙色", "黄色", "黄绿色", "绿色", "青绿色", "青色", "天蓝色", "蓝色", "紫色", "品红色", "玫红色"][Math.round(hue / 30) % 12];
}

function plainName(value: string) {
  return value.replace(/[{}@]/g, token => token === "{" ? "｛" : token === "}" ? "｝" : "＠").replace(/\s+/g, " ").trim();
}

/** 生成节点按来源端口识别素材，序号只表示当前排列位置。 */
export function trumanCastBindings(cast: TrumanCast) {
  if (!cast.videoNodeId?.trim() || !cast.videoPath?.trim() || !Array.isArray(cast.actors)) throw Error("白模视频信息不完整，请重新导出本镜。");
  const actors = new Set<string>(), colors = new Set<string>(), images = new Set<string>(), paths = new Set<string>();
  const bindings = [{
    id: encodeURIComponent(JSON.stringify([cast.videoNodeId, "video"])),
    path: cast.videoPath, label: "白模视频", cue: "跟随白模视频",
    detail: "仅参考机位、运镜、构图、走位和动作节奏。成片去掉白模材质和定位色。",
  }];
  for (const actor of cast.actors) {
    if (!actor?.id?.trim() || !actor.name?.trim() || !/^#[0-9a-f]{6}$/i.test(actor.color)
      || ![actor.start, actor.end, actor.x, actor.y].every(Number.isFinite) || actor.start < 0 || actor.end < actor.start
      || actor.x < 0 || actor.x > 1 || actor.y < 0 || actor.y > 1) {
      throw Error("白模人物信息不完整，请重新导出本镜。");
    }
    const name = plainName(actor.name);
    if (!actor.imageNodeId?.trim() || !actor.imagePath?.trim() || !actor.characterName?.trim()) throw Error(`「${name}」缺少角色图，请在白模中绑定后重新导出。`);
    const color = actor.color.toLowerCase(), path = actor.imagePath.replaceAll("\\", "/");
    if (actors.has(actor.id) || colors.has(color)) throw Error(`「${name}」的人物或定位色重复，请在白模中调整后重新导出。`);
    if (images.has(actor.imageNodeId) || paths.has(path)) throw Error(`「${name}」与其他人物共用角色图，请分开绑定后重新导出。`);
    actors.add(actor.id);
    colors.add(color);
    images.add(actor.imageNodeId);
    paths.add(path);
    const label = plainName(actor.characterName);
    bindings.push({
      id: encodeURIComponent(JSON.stringify([actor.imageNodeId, "image"])),
      path: actor.imagePath, label, cue: `${colorName(color)}人偶 ${color}${name === label ? "" : `「${name}」`}饰演「${label}」，外观参考`,
      detail: `${Number(actor.start.toFixed(2))}–${Number(actor.end.toFixed(2))} 秒出镜，初现位置距左 ${Math.round(actor.x * 100)}%、距顶 ${Math.round(actor.y * 100)}%。`,
    });
  }
  return bindings;
}

export function createTrumanCastData({ prompt: description, ...cast }: TrumanCast & { prompt?: string }) {
  const bindings = trumanCastBindings(cast);
  const references = bindings.map(({ id, label }, index) => ({ id, label, value: `{{ref ${index + 1}}}` }));
  const prompt = [
    ...bindings.map(({ cue, detail }, index) => `${cue} ${references[index].value}，${detail}`),
    cast.actors.length ? "定位色只用于跟踪人物。面孔、发型和服装以各自的角色图为准，勿将定位色用于服装。人物交叉、转身、遮挡后再出现时保持各自身份，禁止互换。"
      : "保持空镜，不添加人物。",
    description?.replaceAll("{", "｛").replaceAll("}", "｝").trim(),
  ].filter(Boolean).join("\n");
  const order = references.map(item => item.id);
  return {
    trumanCast: cast,
    prompt,
    promptModel: referencePromptModel(prompt, references),
    promptReferenceSelection: true,
    identityReferences: order.slice(1),
    referenceOrder: { in: order },
  };
}
