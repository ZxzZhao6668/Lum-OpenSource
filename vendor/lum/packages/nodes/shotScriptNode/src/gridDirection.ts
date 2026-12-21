import { seconds } from "./originalLayout";
import { assetCodePattern, originalAssetRefs } from "./originalAssetCatalog";
import type { Shot } from "./shotData";
import { frameTime, gridViewLabel, type GridFrame } from "./storyboardGrid";

function directorBeat(shot: Shot, frame: GridFrame) {
  return shot.direction?.beats.find(beat => beat.from <= frame.from && frame.from < beat.to);
}

// 取样点落在边界时采用后一段。支持视频提示词的「0–2秒」以及原稿中的「[00s - 02s | …]」。
function timedPart(text: string, at: number) {
  const ranges = [...text.matchAll(/(\d{1,4}(?:\.\d+)?)\s*(?:s|秒)?\s*[-–—~～至到]\s*(\d{1,4}(?:\.\d+)?)\s*(?:s|秒)/gi)];
  if (!ranges.length) return;
  const index = ranges.findIndex(match => Number(match[1]) <= at && at < Number(match[2]));
  if (index < 0) return "";
  const range = ranges[index]!;
  return text.slice(range.index + range[0].length, ranges[index + 1]?.index)
    .replace(/^\s*[|｜][^\n\]】]*[\]】]/, "").replace(/^[\s,，:：·]+|[\s→;；\[【]+$/g, "");
}

function visualPart(text: string, shot: Shot, frame: GridFrame) {
  const field = /(?:画面(?:描述|（[^）]+）)?|动作(?:描述)?|ACTION_PHYSICS)\s*[:：]/i;
  const visual = text.split(field, 2)[1] ?? text;
  const body = visual.split(/(?:剧情意图|人物表演|动作设计|摄影参数|机位运镜|环境物理|连戏检查|运镜|对白|台词|旁白|音效|声音设计|参考图使用规则|AUDIO_DIALOGUE)[】\]]?\s*[:：]/i, 1)[0]!.trim();
  const timed = timedPart(body, frame.from);
  if (timed !== undefined) return timed.trim();
  if (/^(?:出场角色|背景场景|ASSETS|CUT_TIMECODES|\[CLIP|GENRE_TONE|STYLE_ANCHOR)/i.test(body)) return "";
  const parts = body.split(/\s*(?:→|->)\s*/);
  return parts[Math.floor(frame.from / shot.duration * parts.length)]?.trim() ?? "";
}

// importOriginalScript 用 originalAssetNames 按 ASSETS 顺序保存名称。智能合成后还要核对提示词中明确的编号配对。
function assetCodes(shot: Shot) {
  const names = shot.originalAssets;
  const codes = new Map<string, string>();
  if (!names?.length) return codes;
  const ids = shot.description.split("\n").flatMap(line => originalAssetRefs(line).match(assetCodePattern) ?? []);
  if (ids.length !== names.length || new Set(ids).size !== names.length) return codes;
  const source = shot.promptMode === "smart" ? (shot.videoPrompt + "\n" + shot.imagePrompt).replace(/\s/g, "") : "";
  ids.forEach((code, i) => {
    const label = "@" + names[i]!.replace(/\s/g, "");
    if (!source || source.includes(code + label) || source.includes(label + code)) codes.set(code, names[i]!);
  });
  return codes;
}

function assetNames(codes: Map<string, string>, text: string) {
  return text.replace(assetCodePattern, (code, at) => {
    const name = codes.get(code);
    if (!name) return code;
    const rest = text.slice(at + code.length).trimStart();
    if (rest.startsWith("@" + name)) return "";
    return rest.startsWith(name) ? "@" : "@" + name;
  });
}

// 一镜跨多个场景时，按最近一次明确标出的机位或场景时段沿用布景。
// 例如寝室门缝透出走廊灯光，不代表摄影机已切到走廊。
function sceneAt(shot: Shot, frame: GridFrame, codes: Map<string, string>) {
  const scenes = [...codes].filter(([code]) => /^\[?SCN/i.test(code));
  if (scenes.length < 2) return "";
  const scene = (text: string) => {
    const code = text.match(/\[?SCN[-_]\d+\]?/i)?.[0];
    return code && codes.get(code) || scenes.find(([, name]) => text.includes("@" + name))?.[1];
  };
  const explicit = scene(frame.action) || scene(frame.camera);
  if (explicit) return explicit;
  const background = /^背景场景\s*[:：](.*)$/m.exec(shot.videoPrompt)?.[1] ?? "";
  const current = timedPart(background, frame.from);
  const setup = shot.direction?.beats.findLast(beat => beat.from <= frame.from && scene(beat.camera));
  return (current && scene(current)) || (setup && scene(setup.camera)) || scene(background) || scene(shot.direction?.environment ?? "") || "";
}

export function gridAction(shot: Shot, frame: GridFrame): string {
  const codes = assetCodes(shot);
  const action = frameAction(shot, frame, codes);
  const scene = sceneAt(shot, frame, codes);
  return scene && ![...codes].some(([code, name]) => /^\[?SCN/i.test(code) && action.includes(name))
    ? "@" + scene + "，" + action : action;
}

function frameAction(shot: Shot, frame: GridFrame, codes: Map<string, string>) {
  if (frame.action.trim()) return assetNames(codes, frame.action.trim());
  const beat = directorBeat(shot, frame);
  const acting = beat?.acting.trim();
  const video = visualPart(shot.videoPrompt, shot, frame);
  if (!acting) {
    const description = visualPart(shot.description, shot, frame);
    return assetNames(codes, shot.promptMode === "concat" ? description || video : video || description).slice(0, 1000);
  }
  if (beat && /人物不入画|人物不出镜|无人入画/.test(beat.camera)) return assetNames(codes, beat.camera);
  const action = assetNames(codes, acting);
  // 导演时段常会省略主体，只补同一时段明确点名的资产。
  const source = [video, assetNames(codes, beat?.camera ?? ""), frame.from === 0 && shot.promptMode === "smart" ? shot.imagePrompt : ""].join("\n");
  const named = shot.originalAssets?.filter(name => source.includes("@" + name) && !action.includes(name)) ?? [];
  const people = [...codes].filter(([code]) => /^\[?CHR?[-_]/i.test(code));
  if (people.length === 1 && !/(主观|空镜|画外|无人|不入画|轮廓|暗影|直影|几人|几名)/.test(acting)
    && /手(?!机|表|套)|指(?!示)|臂|腕|肩|眼|眨|唇|眉|下颌|呼吸|重心|腿|脚|膝|踝|上身|胸口|头颈|腰|背影|后跟/.test(acting)) {
    const [, person] = people[0]!;
    if (!named.includes(person) && !action.includes(person)) named.push(person);
  }
  return named?.length ? named.map(name => "@" + name).join("、") + "，" + action : action;
}

function cameraAt(shot: Shot, frame: GridFrame) {
  const custom = frame.movement && frame.movement !== shot.camera;
  if (custom) return frame.movement;
  const beat = directorBeat(shot, frame);
  if (beat?.camera && /^(?:切镜时码|CUT_TIMECODES)\s*[:：]/im.test(shot.description)) return beat.camera;
  const movement = shot.direction?.movement || frame.movement;
  const clocks = [...movement.matchAll(/\d{1,2}:\d\d:\d\d/g)];
  const origin = /CUT_TIMECODES\s*[:：]\s*(\d{1,2}:\d\d:\d\d)/i.exec(shot.description)?.[1];
  if (origin && clocks.length) {
    const at = seconds(origin) + frame.from;
    const current = clocks.findLast(clock => seconds(clock[0]) <= at);
    const next = clocks.find(clock => seconds(clock[0]) > at);
    const start = current ? current.index + current[0].length : 0;
    const part = movement.slice(start, next?.index).replace(/\d{1,2}:\d\d:\d\d/g, "").trim();
    if (part) return part;
  }
  return timedPart(movement, frame.from) ?? movement;
}

const moving = /[平横侧左右上下]移|跟拍|跟随|[跟上下俯左右]摇|推近|推进|前推|推镜|慢推|缓推|拉镜|摇镜|环绕|手持|移动机位|跟进|跟移|侧跟|起推|推拉|变焦|裁切|甩镜|升降|跟速|渐裁|慢退|轻跟|跟住|dolly|tracking|zoom|pan\b/i;
const startsCut = /^(?:[\d:]+\s*)?(?:硬切|回切|切(?!出))/;
function movingCamera(text: string) {
  return moving.test(text.replace(/(?:不|无|禁止|避免)[^，。；、\n]*/g, ""));
}

export function isFixedCamera(shot: Shot, frame: GridFrame): boolean {
  const movement = cameraAt(shot, frame);
  const custom = frame.movement !== shot.camera ? frame.movement : "";
  for (const text of [custom, frame.camera, directorBeat(shot, frame)?.camera, movement]) {
    if (!text) continue;
    const positive = text.replace(/(?:不|无|禁止|避免)[^，。；、\n]*/g, "");
    if (movingCamera(text)) return false;
    if (/(?:机位|画框|镜头)(?:保持)?不动/.test(text) || /固定(?!焦点|曝光|光圈)|锁机|定机|锁定(?:机位|构图)|纹丝不动|locked[- ]?off|static camera/i.test(positive)) return true;
  }
  return false;
}

function cameraText(text: string, fixed: boolean) {
  return text.split(/[，。；\n]/).filter(part => !/切至\s*(?:CLIP|下一镜)|切出|硬切\s*$/i.test(part) && !(fixed && (movingCamera(part) || /微颤|晃动|微动|轨迹|速度|减速|加速/.test(part))))
    .map(part => part.replace(/\d{1,2}:\d\d:\d\d\s*/g, "").trim()).filter(Boolean).join("，");
}

export function gridCamera(shot: Shot, frame: GridFrame, fixed = false) {
  const beat = directorBeat(shot, frame);
  const camera = cameraText(frame.camera || beat?.camera || "", fixed);
  const lens = shot.direction?.lens || shot.lens || "";
  const currentLens = timedPart(lens, frame.from) ?? lens;
  // 本段沿用切入时的景别，避免把「近景物体移出画面」等描述当成改景别。
  const setup = shot.direction?.beats.findLast(item => item.from <= frame.from && (item.from === 0 || startsCut.test(item.camera)));
  const optics = [frame.camera, setup?.camera, currentLens, frame.shotSize].filter(Boolean).join(" ");
  const shotSize = frame.shotSize !== shot.shotSize ? frame.shotSize
    : /空镜|微距特写|微距|大特写|特写|中近景|近景|中远景|大远景|远景|大全景|中全景|全景|中景/.exec(optics)?.[0] ?? "";
  const focalSource = fixed ? optics : camera + " " + optics;
  const focalLength = frame.focalLength || /\d+(?:\.\d+)?\s*(?:mm|毫米)/i.exec(focalSource)?.[0] || "";
  const aperture = frame.aperture || /[TF]\s*\/?\d+(?:\.\d+)?/i.exec(camera + " " + currentLens + " " + lens)?.[0] || "";
  return { camera, movement: cameraText(cameraAt(shot, frame), fixed), shotSize, focalLength, aperture };
}

export function gridDirectionPrompt(shot: Shot, frame: GridFrame, style: string, fixed: boolean, hasAnchor: boolean): string {
  const { camera, movement, shotSize, focalLength, aperture } = gridCamera(shot, frame, fixed);
  const cut = frame.transition === "cut" || frame.transition === "dissolve" || (directorBeat(shot, frame)?.from === frame.from && startsCut.test(camera));
  const light = timedPart(shot.lighting, frame.from) ?? shot.lighting;
  const look = /STYLE_ANCHOR\s*[:：](.*)/i.exec(style)?.[1]?.trim() || style.split(/AI_GENERATION_RULES/i, 1)[0]!.trim();
  const action = gridAction(shot, frame);
  return [
    "只画一张无边框、无标注、无字幕的静帧，取本镜 " + frameTime(frame.from, frame.to) + "起点的瞬间。",
    action && "本格画面｜" + action,
    "锁定场景。严格保留原景建筑、门窗、路灯与固定道具的相对位置、数量、材质和尺度。保留既有光源的位置、颜色与照明范围，不增删布景。",
    hasAnchor && "同场景承接上一格的人物身份、衣着、位置和动作状态，只改变本格明确指定的动态元素。若指定转场，以本格场景原图为准，不带入上一场景的无关人物和布景。",
    [gridViewLabel(frame.view), shotSize, focalLength, aperture].filter(Boolean).join(" · "),
    cut && hasAnchor ? "本格按指定切镜重新取景，保持空间方位与视线轴线。" :
      fixed && hasAnchor ? "固定机位。构图与上一格严格对齐，地平线、消失点、景物轮廓、焦距和视角不变，禁止推拉、横移、旋转和裁切。" :
      fixed ? "固定机位，建立本段唯一构图。" : "",
    (!camera || !hasAnchor || frame.movement !== shot.camera) && movement && "机位｜" + movement.slice(0, 180),
    camera && "本格摄影｜" + camera,
    light && "光影｜" + light.slice(0, 160),
    look && "画风｜" + look.slice(0, 220),
  ].filter(Boolean).join("\n");
}
