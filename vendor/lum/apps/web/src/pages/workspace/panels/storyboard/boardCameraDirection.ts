export const framingScales = { 大远景: 9, 远景: 22, 全景: 72, 中景: 78, 中近景: 80, 近景: 86, 特写: 88 };
export const cameraLenses = [18, 24, 28, 35, 50, 65, 85, 100, 135, 200];
export const depthOptions = ["浅景深", "适中景深", "深景深"];
export type ScreenPoint = { x: number; y: number };
type Subject = ScreenPoint & { name: string; scale: number; shape: "人物" | "物体" };
export type CameraDirection = {
  framing: keyof typeof framingScales;
  lens: number;
  height: number;
  azimuth: number;
  pitch: number;
  focus: ScreenPoint & { name: string };
  depth: string;
  subjects: Subject[];
  path: ScreenPoint[];
  motion: string;
  guide: boolean;
};

export function newCameraDirection(lens = 35, size = ""): CameraDirection {
  const framing = Object.hasOwn(framingScales, size) ? size as CameraDirection["framing"] : "中景";
  return {
    framing, lens, height: 150, azimuth: 0, pitch: 0, depth: "适中景深",
    focus: { x: 50, y: 32, name: "" },
    subjects: [{ name: "", shape: "人物", x: 50, y: 50, scale: framingScales[framing] }],
    path: [], motion: "", guide: true,
  };
}

function within(n: number, min: number, max: number) {
  return Number.isFinite(n) && n >= min && n <= max;
}
function screenPoint(value: ScreenPoint & { name: string }) {
  return !!value && within(value.x, 0, 100) && within(value.y, 0, 100) &&
    typeof value.name === "string" && value.name.length <= 60;
}
export function validCameraDirection(value: unknown) {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  const d = value as CameraDirection;
  return typeof d.framing === "string" && Object.hasOwn(framingScales, d.framing) && cameraLenses.includes(d.lens) &&
    within(d.height, 0, 2000) && within(d.azimuth, -180, 180) && within(d.pitch, -90, 90) &&
    depthOptions.includes(d.depth) && screenPoint(d.focus) && typeof d.guide === "boolean" &&
    typeof d.motion === "string" && d.motion.length <= 120 &&
    Array.isArray(d.subjects) && d.subjects.length <= 8 && d.subjects.every(s => screenPoint(s) &&
      within(s.scale, 3, 100) && (s.shape === "人物" || s.shape === "物体")) &&
    Array.isArray(d.path) && d.path.length <= 10 && d.path.every(p => p && within(p.x, -10, 10) && within(p.y, -10, 10));
}

function coordinates(p: ScreenPoint) {
  return `距左 ${p.x}%、距顶 ${p.y}%`;
}
export function cameraMotionText(d?: CameraDirection) {
  if (!d) return "";
  const path = d.path.map(p => `(${p.x}, ${p.y})`).join(" → ");
  return [
    path && "摄影机地面路径（米，起始画面向右、镜头向前为正）(0, 0) → " + path + "。",
    d.motion.trim() && "运镜要求：" + d.motion.trim(),
  ].filter(Boolean).join("\n");
}
export function cameraDirectionText(d?: CameraDirection, includeMotion = true) {
  if (!d) return "";
  const pitch = d.pitch ? (d.pitch > 0 ? "仰拍" : "俯拍") + Math.abs(d.pitch) + "°" : "平视";
  const angle = d.azimuth ? (d.azimuth > 0 ? "右侧" : "左侧") + Math.abs(d.azimuth) + "°" : "正面";
  return [
    `按导演指定的画面拍摄。起幅${d.framing}，${d.lens} mm，机位离地 ${d.height} cm，相对主体${angle}，${pitch}，${d.depth}。`,
    `焦点${d.focus.name.trim()}在${coordinates(d.focus)}。`,
    ...d.subjects.map((s, i) => `${s.name.trim() || s.shape + (i + 1)}的入画部分中心在${coordinates(s)}，占画高 ${s.scale}%。`),
    includeMotion && cameraMotionText(d),
  ].filter(Boolean).join("\n");
}

export function cameraGuideText(number: number) {
  return `参考图 ${number} 是起幅构图示意。仅取景别、主体位置与比例，十字标记表示焦点。忽略轮廓的造型和配色，不要绘制辅助线、符号或文字。`;
}

export function cameraAspect(ratio: string) {
  const [width, height] = ratio.split(":").map(Number);
  return width && height && Number.isFinite(width / height) && width > 0 && height > 0 ? width / height : 16 / 9;
}

// 预览和提交共用同一取景平面。主体坐标是起幅上的显式约束，调焦段时保留站位。
export function drawCameraGuide(canvas: HTMLCanvasElement, d: CameraDirection, ratio: string) {
  const aspect = cameraAspect(ratio);
  const w = canvas.width = Math.round(1152 * Math.min(1, aspect));
  const h = canvas.height = Math.round(1152 / Math.max(1, aspect));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法绘制构图参考图");
  const horizon = h / 2 + Math.tan(d.pitch * Math.PI / 180) * Math.max(w, h) * d.lens / 36;
  const ground = Math.max(0, Math.min(h, horizon));
  ctx.fillStyle = "#24303c";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#3c4d5a";
  ctx.fillRect(0, ground, w, h - ground);
  ctx.strokeStyle = "#cddfe744";
  ctx.lineWidth = 1.5;
  for (const n of [1, 2]) {
    ctx.beginPath();
    ctx.moveTo(n * w / 3, 0); ctx.lineTo(n * w / 3, h);
    ctx.moveTo(0, n * h / 3); ctx.lineTo(w, n * h / 3);
    ctx.stroke();
  }
  const crop = { 大远景: 1, 远景: 1, 全景: 1, 中景: .58, 中近景: .38, 近景: .24, 特写: .14 }[d.framing];
  for (const [index, subject] of d.subjects.entries()) {
    ctx.save();
    const size = h * subject.scale / 100;
    ctx.translate(w * subject.x / 100, h * subject.y / 100 - size / 2);
    ctx.fillStyle = index ? "#a3b2bb" : "#e8e5db";
    if (subject.shape === "物体") {
      ctx.fillRect(-size * .32, 0, size * .64, size);
    } else {
      const unit = size / crop;
      ctx.scale(unit, unit);
      ctx.beginPath();
      ctx.rect(-.25, 0, .5, crop);
      ctx.clip();
      ctx.beginPath();
      ctx.ellipse(0, .066, .051, .066, 0, 0, 2 * Math.PI);
      ctx.fill();
      const body = new Path2D("M-.029 .12L-.03 .145Q-.12 .16 -.13 .19L-.165 .5L-.13 .5L-.09 .258L-.075 .378L-.1 .52L-.087 .98L-.106 1H-.033L-.014 .544H.014L.033 1H.106L.087 .98L.1 .52L.075 .378L.09 .258L.13 .5L.165 .5L.13 .19Q.12 .16 .03 .145L.029 .12Z");
      ctx.fill(body);
    }
    ctx.restore();
  }
  const x = w * d.focus.x / 100, y = h * d.focus.y / 100;
  ctx.strokeStyle = "#ffb347";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(x - 17, y); ctx.lineTo(x + 17, y);
  ctx.moveTo(x, y - 17); ctx.lineTo(x, y + 17);
  ctx.stroke();
}
