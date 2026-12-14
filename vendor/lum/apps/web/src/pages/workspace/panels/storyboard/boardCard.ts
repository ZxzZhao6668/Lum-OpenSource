import useWorkspaceFiles from "@/lib/workspaceFiles";
import { cameraMotionText } from "./boardCameraDirection";
import { isBoardAssetPath } from "./boardProject";
import type { BoardFrame } from "./boardTimelineModel";

export function boardCardNumber(index: number) {
  return "S" + String(index + 1).padStart(2, "0");
}

function timecode(seconds: number) {
  const milliseconds = Math.round(seconds * 1000);
  const minutes = String(Math.floor(milliseconds / 60000)).padStart(2, "0");
  const wholeSeconds = String(Math.floor(milliseconds / 1000) % 60).padStart(2, "0");
  const precision = String(milliseconds % 1000).padStart(3, "0").replace(/0+$/, "");
  return minutes + ":" + wholeSeconds + (precision ? "." + precision : "");
}

export function boardCardHeading(frame: BoardFrame, index: number) {
  return [
    boardCardNumber(index),
    "时间 " + timecode(frame.from) + "–" + timecode(frame.to),
    "时长 " + Number((frame.to - frame.from).toFixed(3)) + " 秒",
    "景别 " + (frame.direction?.framing || frame.shotSize?.trim() || "未指定"),
  ];
}

export function boardCardRows(frame: BoardFrame) {
  return [
    { label: "运镜", text: cameraMotionText(frame.direction) || frame.directing?.camera || frame.camera.trim() || "未指定" },
    { label: "镜头描述", text: frame.directing?.video || frame.scene.trim() || "未填写" },
    { label: "台词", text: frame.dialogue.trim() || "无台词" },
    { label: "备注", text: frame.directing?.sound || frame.note?.trim() || "无" },
    ...((frame.directing?.continuity || frame.cut.trim()) ? [{ label: "切换", text: frame.directing?.continuity || frame.cut.trim() }] : []),
  ];
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number) {
  return text.split(/\r?\n/).flatMap(paragraph => {
    const lines: string[] = [];
    let line = "";
    for (const character of paragraph) {
      if (line && ctx.measureText(line + character).width > width) {
        lines.push(line);
        line = "";
      }
      line += character;
    }
    return [...lines, line];
  });
}

export async function createBoardCardPng(directory: string, frame: BoardFrame, index: number, signal: AbortSignal) {
  if (!isBoardAssetPath(frame.imagePath)) throw new Error("本格还没有可用的分镜画面");
  signal.throwIfAborted();
  const source = useWorkspaceFiles(directory).acquireUrl(frame.imagePath, undefined, undefined, 64 * 1024 * 1024);
  try {
    const picture = new Image();
    picture.src = await source.url;
    await picture.decode();
    signal.throwIfAborted();

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("当前环境无法合成分镜卡");

    const width = 1200;
    const margin = 24;
    const pictureTop = 76;
    const pictureWidth = width - 2 * margin;
    const pictureHeight = Math.min(700, Math.round(pictureWidth * picture.naturalHeight / picture.naturalWidth));
    const textLeft = 170;
    const lineHeight = 37;
    const font = '27px "Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC",sans-serif';
    ctx.font = font;
    const rows = boardCardRows(frame).map(({ label, text }) => ({ label, lines: wrapText(ctx, text, width - margin - textLeft) }));
    const heading = boardCardHeading(frame, index).join("  /  ");
    const height = pictureTop + pictureHeight + 18 + rows.reduce((total, row) => total + row.lines.length * lineHeight + 20, 0) + margin;
    if (height > 12000) throw new Error("本格的说明过长，请精简后合成分镜卡");

    canvas.width = width;
    canvas.height = height;
    ctx.fillStyle = "#272c32";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#15191e";
    ctx.fillRect(0, 0, width, pictureTop - 9);
    ctx.fillStyle = "#f6f7f9";
    ctx.textBaseline = "top";
    ctx.font = 'bold 30px "Microsoft YaHei UI","PingFang SC","Noto Sans CJK SC",sans-serif';
    ctx.fillText(heading, margin, 18, pictureWidth);

    const scale = Math.min(pictureWidth / picture.naturalWidth, pictureHeight / picture.naturalHeight);
    const drawWidth = Math.round(picture.naturalWidth * scale);
    const drawHeight = Math.round(picture.naturalHeight * scale);
    ctx.fillStyle = "#171b20";
    ctx.fillRect(margin, pictureTop, pictureWidth, pictureHeight);
    ctx.drawImage(picture, (width - drawWidth) / 2, pictureTop + (pictureHeight - drawHeight) / 2, drawWidth, drawHeight);

    let top = pictureTop + pictureHeight + 18;
    for (const { label, lines } of rows) {
      ctx.fillStyle = "#f6f7f9";
      ctx.font = "bold " + font;
      ctx.fillText(label, margin, top);
      ctx.font = font;
      for (const line of lines) {
        ctx.fillText(line, textLeft, top);
        top += lineHeight;
      }
      ctx.fillStyle = "#424950";
      ctx.fillRect(margin, top + 4, pictureWidth, 1);
      top += 20;
    }
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(data => data ? resolve(data) : reject(new Error("无法导出分镜卡 PNG")), "image/png");
    });
    signal.throwIfAborted();
    return blob;
  } finally {
    source.release();
  }
}
