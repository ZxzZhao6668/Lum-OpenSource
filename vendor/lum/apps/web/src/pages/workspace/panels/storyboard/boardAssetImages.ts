import useWorkspaceFiles from "@/lib/workspaceFiles";
import type { NodeImageRequest } from "@lum/nodes-scaffold/nodeAi";
import { drawCameraGuide, type CameraDirection } from "./boardCameraDirection";
import type { AssetMedia, AssetRecord, CameraCapture } from "./boardAssetCatalog";

export type PickedReference = { label: string; sourceKey: string; image: AssetMedia | File };

type Files = ReturnType<typeof useWorkspaceFiles>;
export type CameraDraft = Omit<CameraCapture, "source" | "marked" | "crop" | "composite">;
async function newAssetPath(files: Files, extension: string) {
  for (const folder of ["assets", "assets/storyboardRefs"]) {
    await files.mkdir(folder).catch(cause => { if (cause.response?.data?.data?.code !== "EEXIST") throw cause; });
  }
  return "assets/storyboardRefs/" + crypto.randomUUID() + "." + extension;
}
export async function copyAssetImage(files: Files, media: AssetMedia) {
  const extension = /\.([a-z0-9]{1,10})$/i.exec(media.path)?.[1];
  if (!extension) throw new Error("所选图片缺少文件扩展名");
  const path = await newAssetPath(files, extension);
  await files.copy(media.path, path);
  return { path, mimeType: media.mimeType };
}
export async function storeAssetBlob(files: Files, blob: Blob, extension: string) {
  const path = await newAssetPath(files, extension);
  await files.write(path, blob, true);
  return { path, mimeType: blob.type };
}
async function renderImage<T>(files: Files, media: AssetMedia, render: (image: ImageBitmap) => Promise<T>) {
  const source = await createImageBitmap(new Blob([await files.read(media.path)], { type: media.mimeType }));
  try { return await render(source); } finally { source.close(); }
}
function surface(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建图像画布");
  return { canvas, ctx };
}
function saveCanvas(files: Files, canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("无法保存图片")), "image/png"))
    .then(blob => storeAssetBlob(files, blob, "png"));
}
export async function attachCameraGuide(request: NodeImageRequest, direction: CameraDirection) {
  const canvas = document.createElement("canvas");
  drawCameraGuide(canvas, direction, request.ratio ?? "16:9");
  const guide = await saveCanvas(useWorkspaceFiles(request.directory), canvas);
  request.images = [...request.images ?? [], guide];
}
function validateStudioSheet(image: ImageBitmap, count: number) {
  const size = 96;
  const { ctx } = surface(size, size);
  for (let panel = 0; panel < count; panel++) {
    const x = Math.round(panel * image.width / count);
    const width = Math.round((panel + 1) * image.width / count) - x;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(image, x, 0, width, image.height, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    let margin = 0, whiteMargin = 0, subject = 0;
    for (let row = 2; row < size - 8; row++) {
      for (let col = 2; col < size - 2; col++) {
        const offset = (row * size + col) * 4;
        const r = data[offset]!, g = data[offset + 1]!, b = data[offset + 2]!, alpha = data[offset + 3]!;
        const low = Math.min(r, g, b);
        const white = alpha >= 245 && low >= 240 && Math.max(r, g, b) - low <= 12;
        // 头像两肩可贴边，全身图则需在两侧留白，防止把一张大图切成几张假视图。
        if (row < 9 || (count !== 4 || panel !== 0 || row < size * .55) && (col < 6 || col >= size - 6)) {
          margin++;
          if (white) whiteMargin++;
        }
        if (alpha >= 245 && low < 215 && col >= 20 && col < size - 20 && row >= 10) subject++;
      }
    }
    if (whiteMargin < margin * .76) throw new Error("生成图的背景或画格不合格：每格需要纯白底，人物四周需留白。请再次生成或更换模型。");
    if (subject < 70) throw new Error("生成图缺少人物画格，请重新生成完整的角色定妆表。");
  }
}
export function validateLookSheet(files: Files, sheet: AssetMedia, checkStudio = false) {
  return renderImage(files, sheet, async image => {
    if (image.width <= image.height) throw new Error("妆造需要横排的正面、侧面、背面三视图。请使用横幅图片。");
    if (checkStudio) validateStudioSheet(image, 3);
  });
}
function validatePortraitPanels(image: ImageBitmap) {
  const cellSize = 48;
  const size = cellSize * 2;
  const { ctx } = surface(size, size);
  ctx.fillStyle = "#ccc";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(image, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const labels = ["左上正脸", "右上侧脸", "左下正面全身", "右下背面全身"];
  for (const [index, label] of labels.entries()) {
    const left = (index % 2) * cellSize;
    const top = Math.floor(index / 2) * cellSize;
    const tones: number[] = [];
    // 只检查格内是否近似空白，略过边线及顶端角标，允许不同棚拍底色。
    for (let y = 6; y < cellSize - 4; y++) {
      for (let x = 4; x < cellSize - 4; x++) {
        const offset = ((top + y) * size + left + x) * 4;
        tones.push(.299 * data[offset]! + .587 * data[offset + 1]! + .114 * data[offset + 2]!);
      }
    }
    tones.sort((a, b) => a - b);
    if (tones[Math.floor(tones.length * .98)]! - tones[Math.floor(tones.length * .02)]! < 6) {
      throw new Error(`竖版角色资产图的「${label}」画格为空或缺少可辨细节，请检查四格后重新生成或导入。`);
    }
  }
}
export function splitCharacterSheet(files: Files, sheet: AssetMedia, checkStudio = false, orientation: AssetRecord["sheetOrientation"] = "landscape") {
  return renderImage(files, sheet, async image => {
    const { width, height } = image;
    const crop = (x: number, y: number, w: number, h: number) => {
      const { canvas, ctx } = surface(w, h);
      ctx.drawImage(image, x, y, w, h, 0, 0, w, h);
      return saveCanvas(files, canvas);
    };
    if (orientation === "portrait") {
      if (width >= height || width < 2) throw new Error("竖版角色资产图需要纵向四格图片，请核对图片方向与所选版式。");
      validatePortraitPanels(image);
      const faceHeight = Math.round(height / 2);
      const portrait = await crop(0, 0, Math.round(width / 2), faceHeight);
      const look = await crop(0, faceHeight, width, height - faceHeight);
      return { portrait, look };
    }
    if (width <= height) throw new Error("模型返回的定妆表不是横幅，请核对生成的图片或更换图片模型。");
    if (checkStudio) validateStudioSheet(image, 4);
    const faceWidth = Math.round(width / 4);
    const portrait = await crop(0, 0, faceWidth, height);
    const look = await crop(faceWidth, 0, width - faceWidth, height);
    return { portrait, look };
  });
}
export function markCameraImage(files: Files, media: AssetMedia, view: CameraDraft) {
  return renderImage(files, media, async image => {
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    const { canvas, ctx } = surface(image.width * scale, image.height * scale);
    const w = canvas.width, h = canvas.height;
    ctx.drawImage(image, 0, 0, w, h);
    const [x,y,bw,bh] = view.box;
    ctx.strokeStyle = "#b7f45a"; ctx.lineWidth = Math.max(3, w / 350);
    ctx.strokeRect(x*w, y*h, bw*w, bh*h);
    const [px,py] = view.point, [tx,ty] = view.target;
    const angle = Math.atan2((ty-py)*h,(tx-px)*w), head = Math.max(10, w/70);
    ctx.strokeStyle = "#ffaf40"; ctx.fillStyle = "#ffaf40"; ctx.beginPath();
    ctx.moveTo(px*w,py*h); ctx.lineTo(tx*w,ty*h); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(tx*w,ty*h); ctx.lineTo(tx*w-head*Math.cos(angle-.5),ty*h-head*Math.sin(angle-.5));
    ctx.lineTo(tx*w-head*Math.cos(angle+.5),ty*h-head*Math.sin(angle+.5)); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.arc(px*w,py*h,head*.55,0,2*Math.PI); ctx.fill();
    return { marked: await saveCanvas(files, canvas) };
  });
}
