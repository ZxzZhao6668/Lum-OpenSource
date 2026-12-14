import type { WorkspaceFiles } from "@lum/nodes-scaffold/runtime";
import type { StageCharacter } from "@lum/node-shared/stageCharacters";
import type { ShotCastMember } from "./exportRender";
import type { SceneObject } from "./sceneDocument";
import { actorBindingSchema } from "./sceneValidation";
import { encodeCanvas } from "./exportBundle";

type CastMember = ShotCastMember & { reference: StageCharacter };
export type ShotCast = {
  number: number;
  duration: number;
  ratio: string;
  people: CastMember[];
  sheet?: File;
};

function truncate(context: CanvasRenderingContext2D, text: string, width: number) {
  if (context.measureText(text).width <= width) return text;
  const parts = Array.from(text);
  while (parts.length && context.measureText(parts.join("") + "…").width > width) parts.pop();
  return parts.join("") + "…";
}

function marker(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, number: number) {
  ctx.beginPath();
  ctx.arc(x, y, 21, 0, Math.PI * 2);
  ctx.fillStyle = "#10161c";
  ctx.fill();
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = color;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.font = "bold 19px sans-serif";
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.fillText(String(number), x, y + 7);
  ctx.textAlign = "left";
}

// 对照图单独放入画布。第一帧没有出现的人物只列时间和参考图，避免把标记贴在其他人身上。
async function drawCastSheet(firstFrame: HTMLCanvasElement, shot: ShotCast, thumbnail: (person: CastMember) => Promise<HTMLCanvasElement>) {
  const board = document.createElement("canvas");
  const columns = Math.max(1, Math.ceil(shot.people.length / 10));
  const rows = Math.ceil(shot.people.length / columns);
  const frameWidth = firstFrame.width < firstFrame.height ? 590 : 1056;
  const frameHeight = Math.max(580, Math.round(frameWidth * firstFrame.height / firstFrame.width), 116 * rows);
  board.width = frameWidth + 456 * columns + 80;
  board.height = frameHeight + 126;
  const ctx = board.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("无法绘制角色对照图，请减少同镜人数后重试");
  ctx.fillStyle = "#14191e";
  ctx.fillRect(0, 0, board.width, board.height);
  ctx.fillStyle = "#f4f6fa";
  ctx.font = "bold 30px sans-serif";
  ctx.fillText("第 " + shot.number + " 镜    /    角色对照", 32, 50);
  ctx.font = "21px sans-serif";
  ctx.fillStyle = "#b8c4cf";
  ctx.fillText("首帧定位    ·    " + shot.ratio + "    ·    " + Number(shot.duration.toFixed(2)) + " 秒", 32, 85);
  ctx.fillText("角色图与出镜时段    /    颜色仅供定位", frameWidth + 56, 85);
  const scale = Math.min(frameWidth / firstFrame.width, frameHeight / firstFrame.height);
  const w = firstFrame.width * scale, h = firstFrame.height * scale;
  const left = 32 + (frameWidth - w) / 2, top = 101 + (frameHeight - h) / 2;
  ctx.drawImage(firstFrame, left, top, w, h);
  const marks: { x: number; y: number }[] = [];
  for (const [i, person] of shot.people.entries()) {
    const x = frameWidth + 56 + 456 * Math.floor(i / rows), y = 101 + 116 * (i % rows);
    ctx.fillStyle = "#232b33";
    ctx.fillRect(x, y, 448, 108);
    ctx.fillStyle = person.color;
    ctx.fillRect(x, y, 8, 108);
    marker(ctx, x + 44, y + 54, person.color, i + 1);
    ctx.drawImage(await thumbnail(person), x + 78, y + 6, 96, 96);
    ctx.font = "bold 22px sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(truncate(ctx, person.reference.name, 247), x + 187, y + 31);
    ctx.font = "18px sans-serif";
    ctx.fillStyle = "#ccd5de";
    ctx.fillText(truncate(ctx, person.name + "  ·  " + person.color, 247), x + 187, y + 60);
    ctx.fillText(Number(person.start.toFixed(2)) + " – " + Number(person.end.toFixed(2)) + " 秒" + (person.start ? "  ·  后入镜" : ""), x + 187, y + 89);
    if (person.start > 0) continue;
    const anchorX = left + person.x * w, anchorY = top + person.y * h;
    const mx = Math.max(left + 26, Math.min(left + w - 26, anchorX));
    const my = Math.max(top + 26, Math.min(top + h - 26, anchorY - 52));
    const mark = [0, 55, -55, 110, -110].map(dx => ({ x: mx + dx, y: my })).find(p =>
      p.x >= left + 25 && p.x <= left + w - 25 && marks.every(m => Math.hypot(p.x - m.x, p.y - m.y) > 50)) ?? { x: mx, y: my };
    marks.push(mark);
    ctx.beginPath();
    ctx.moveTo(mark.x, mark.y);
    ctx.lineTo(anchorX, anchorY);
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 4;
    ctx.stroke();
    marker(ctx, mark.x, mark.y, person.color, i + 1);
  }
  const blob = encodeCanvas(board, "image/jpeg", .94);
  board.width = 0;
  return new File([blob], "第" + shot.number + "镜-角色对照.jpg", { type: "image/jpeg" });
}

export function prepareShotCast(objects: SceneObject[], readCatalog: () => Promise<StageCharacter[]>, files: WorkspaceFiles, signal: AbortSignal) {
  const bindings = new Map(objects.map(item => [item.id, item.actorBinding]));
  const thumbs = new Map<string, HTMLCanvasElement>();
  let catalog: Map<string, StageCharacter> | undefined;
  async function thumbnail(person: CastMember) {
    signal.throwIfAborted();
    const reference = person.reference;
    const saved = thumbs.get(reference.path);
    if (saved) return saved;
    const bytes = await files.read(reference.path);
    signal.throwIfAborted();
    const bitmap = await createImageBitmap(new Blob([bytes], { type: reference.mimeType }));
    try {
      const tile = document.createElement("canvas");
      tile.width = tile.height = 128;
      const context = tile.getContext("2d");
      if (!context) throw new Error("无法读取角色图");
      const scale = 128 / Math.max(bitmap.width, bitmap.height);
      const w = scale * bitmap.width, h = scale * bitmap.height;
      context.drawImage(bitmap, (128 - w) / 2, (128 - h) / 2, w, h);
      thumbs.set(reference.path, tile);
      return tile;
    } finally { bitmap.close(); }
  }
  return async (index: number, frame: HTMLCanvasElement, seen: ShotCastMember[], duration: number, ratio: string) => {
    const number = index + 1;
    const people: CastMember[] = [];
    const shot: ShotCast = { number, duration, ratio, people };
    if (!seen.length) return shot;
    if (!catalog) catalog = new Map((await readCatalog()).map(item => [item.id, item]));
    signal.throwIfAborted();
    const errors: string[] = [];
    const colors = new Map<string, string>(), paths = new Map<string, string>();
    for (const person of seen) {
      const color = person.color.toLowerCase();
      if (colors.has(color)) errors.push("「" + person.name + "」与「" + colors.get(color) + "」定位色相同");
      colors.set(color, person.name);
      const binding = bindings.get(person.id);
      if (!binding) { errors.push("「" + person.name + "」未绑定"); continue; }
      // 不信任场景内的图片路径。只能从当前项目已采用的角色清单中取图。
      const reference = actorBindingSchema.safeParse(catalog.get(binding.id)).data;
      if (!reference || reference.path !== binding.path || reference.mimeType !== binding.mimeType) {
        errors.push("「" + person.name + "」的角色图已变更，请重新绑定");
        continue;
      }
      if (paths.has(reference.path)) errors.push("「" + person.name + "」与「" + paths.get(reference.path) + "」共用角色图");
      paths.set(reference.path, person.name);
      people.push({ ...person, reference });
    }
    if (errors.length) throw new Error("第 " + number + " 镜 " + errors.join("，") + "。请在导出菜单的「角色绑定」中调整，或关闭「按角色创建视频节点」后普通导出。");
    people.sort((a, b) => a.start - b.start || a.x - b.x);
    shot.sheet = await drawCastSheet(frame, shot, async person => {
      try { return await thumbnail(person); }
      catch (cause) {
        signal.throwIfAborted();
        throw new Error("第 " + number + " 镜无法读取「" + person.reference.name + "」的角色图，请检查资产并重新绑定。", { cause });
      }
    });
    return shot;
  };
}
