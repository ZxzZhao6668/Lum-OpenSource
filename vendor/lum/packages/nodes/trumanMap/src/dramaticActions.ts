import { AnimationClip, Euler, MathUtils, Quaternion, QuaternionKeyframeTrack, VectorKeyframeTrack } from "three";
import { expressionTracks, type Expression } from "./actorFace";

export const dramaticActions = [
  { id: "dramaTurnLeft", name: "向左回眸", aliases: ["左顾", "向左回头", "左侧回望"], duration: 2.6 },
  { id: "dramaTurnRight", name: "向右回眸", aliases: ["右盼", "向右回头", "右侧回望"], duration: 2.6 },
  { id: "dramaListen", name: "侧耳倾听", aliases: ["侧耳听", "侧耳倾听", "凝神倾听"], duration: 3.4 },
  { id: "dramaHesitate", name: "欲言又止", aliases: ["迟疑", "抬手迟疑", "犹豫收手"], duration: 3.6 },
  { id: "dramaAsk", name: "试探发问", aliases: ["试探着问", "低声询问"], duration: 3 },
  { id: "dramaExplain", name: "摊手解释", aliases: ["边说边比划", "耐心解释"], duration: 4.2 },
  { id: "dramaRefuse", name: "抬掌婉拒", aliases: ["摆手婉拒", "抬掌拒绝"], duration: 2.8 },
  { id: "dramaStartle", name: "惊觉后缩", aliases: ["受到惊吓", "受惊后缩", "吓了一跳"], duration: 2.4 },
  { id: "dramaSigh", name: "松肩叹息", aliases: ["叹气", "长舒一口气", "松了口气"], duration: 4.6 },
  { id: "dramaGuilt", name: "垂眸攥手", aliases: ["愧疚低头", "心虚垂眸", "低头攥手"], duration: 3.8 },
] as const;

type ActionId = typeof dramaticActions[number]["id"];
const radian = Math.PI / 180;

// 时间占比上的起势、停顿、收势。眼神先行，头、肩、重心和手腕在不同拍点跟上。
function interval(t: number, start: number, peak: number, hold: number, end: number) {
  return MathUtils.smoothstep(t, start, peak) * (1 - MathUtils.smoothstep(t, hold, end));
}
function blinkAt(seconds: number, center: number) {
  return interval(seconds, center - .064, center, center + .024, center + .119);
}
// ACT: 只标记台词的语气和停顿，不根据音素对口型。
function syllables(seconds: number, start: number, end: number) {
  const t = seconds - start;
  return interval(seconds, start, start + .09, end - .1, end) *
    (.49 - .29 * Math.cos(26 * t) - .16 * Math.cos(15 * t) + .05 * Math.sin(37 * t));
}

export function conversationTracks(duration: number, speaking: boolean) {
  const times: number[] = [], faces: Expression[] = [];
  const count = Math.ceil(duration * 30);
  for (let i = 0; i <= count; i++) {
    const t = i / count, seconds = t * duration;
    times.push(seconds);
    faces.push({
      gazeX: .26 * interval(t, .13, .17, .32, .38) - .14 * interval(t, .61, .65, .84, .88),
      gazeY: -.21 * interval(t, .49, .54, .61, .66),
      brow: speaking ? .6 * interval(t, .13, .19, .25, .42) : 0,
      blink: blinkAt(seconds, duration * .54),
      mouth: speaking ? syllables(seconds, .08, duration * .48) + syllables(seconds, duration * .56, duration - .13) : 0,
    });
  }
  return expressionTracks(times, faces);
}

type Rotate = (name: string, pitch: number, yaw?: number, roll?: number) => void;
function perform(id: ActionId, t: number, seconds: number, duration: number, rotate: Rotate) {
  const beat = (start: number, peak: number, hold: number, end: number) => interval(t, start, peak, hold, end);
  const blink = (at: number) => blinkAt(seconds, at * duration);
  const inhale = Math.sin(2 * Math.PI * t);
  const face: Expression = { gazeX: 0, gazeY: 0, blink: 0, brow: 0, mouth: 0 };
  let x = 0, y = .892 + .002 * inhale, z = 0;
  let lean = -.8 * inhale, twist = 0, sway = 0, nod = .6 * inhale, turn = 0, tilt = 0, lift = .9 * inhale;
  for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
    rotate(side + "UpperArm", 1.5 + sign * .7 * inhale, 0, sign * 2);
    rotate(side + "ForeArm", -8);
    rotate(side + "Hand", 2);
    rotate(side + "Fingers", -12);
  }
  if (id === "dramaTurnLeft" || id === "dramaTurnRight") {
    const side = id === "dramaTurnLeft" ? 1 : -1;
    const follow = beat(.19, .44, .69, .99);
    face.gazeX = side * (beat(.03, .068, .16, .40) + .34 * follow - beat(.61, .65, .71, .91));
    face.blink = blink(.15);
    face.brow = beat(.07, .16, .28, .56);
    turn = side * (61 * beat(.09, .32, .64, .93) + 4 * beat(.21, .30, .31, .42));
    tilt = side * 4 * follow;
    twist = side * 31 * follow;
    x = side * .038 * beat(.23, .49, .72, .99);
    y -= .008 * follow;
    sway = -side * 3 * follow;
    rotate(side > 0 ? "rightUpperArm" : "leftUpperArm", 1.5 - 18 * follow, 0, -side * (2 + 5 * follow));
  } else if (id === "dramaListen") {
    const pause = beat(.17, .40, .68, .96);
    face.gazeX = .77 * beat(.065, .10, .60, .70);
    face.gazeY = -.34 * pause;
    face.blink = blink(.75);
    face.brow = .44 * pause;
    turn = 19 * beat(.10, .26, .66, .88);
    tilt = -14 * beat(.19, .43, .69, .92);
    nod += 5 * pause;
    x = .044 * pause;
    z = .026 * pause;
    lean += 8 * pause;
    sway = -6 * pause;
    lift -= 4 * pause;
  } else if (id === "dramaHesitate") {
    const reach = beat(.09, .32, .40, .75);
    const retreat = beat(.38, .61, .77, .99);
    face.blink = blink(.42);
    face.gazeY = -.94 * beat(.37, .41, .72, .80);
    face.gazeX = -.45 * retreat;
    face.mouth = .46 * beat(.19, .26, .32, .41);
    face.brow = .68 * reach - .47 * retreat;
    z = .034 * reach - .044 * retreat;
    lean += 6 * reach - 3 * retreat;
    nod += 15 * retreat;
    turn = -12 * retreat;
    const hand = beat(.16, .36, .45, .79);
    rotate("rightUpperArm", 1.5 - 37 * reach, 7 * reach, -2 - 6 * reach);
    rotate("rightForeArm", -8 - 49 * hand);
    rotate("rightHand", 2 + 14 * hand, 27 * hand, 4 * retreat);
    rotate("rightFingers", -12 + 11 * reach - 47 * beat(.41, .59, .72, .95));
  } else if (id === "dramaAsk" || id === "dramaExplain") {
    const question = id === "dramaAsk";
    const accent = beat(.16, .30, .34, .51);
    const answer = beat(.48, .62, .69, .86);
    const speak = beat(.08, .26, .70, .94);
    const hand = beat(.12, .32, .66, .93);
    face.blink = blink(.45);
    face.gazeY = -.28 * beat(.38, .43, .48, .56);
    face.brow = .65 * accent + (question ? .94 : .33) * answer;
    face.mouth = syllables(seconds, duration * .14, duration * .40) + syllables(seconds, duration * .49, duration * .78);
    x = -.032 * accent + .032 * answer;
    z = (question ? .036 : .014) * speak;
    lean += (question ? 7 : 3) * speak;
    nod += 5 * accent + (question ? -12 : 6) * answer;
    tilt = (question ? 9 : -4) * speak;
    twist = 7 * (accent - answer);
    rotate("rightUpperArm", 1.5 - 24 * speak - 10 * accent, 5 * hand, -2 - 12 * hand);
    rotate("rightForeArm", -8 - 65 * hand + 11 * accent);
    rotate("rightHand", 2 + 25 * hand, 27 * hand, -13 * hand);
    rotate("rightFingers", -12 + 11 * hand - 13 * beat(.39, .46, .48, .58));
    if (!question) {
      rotate("leftUpperArm", 1.5 - 33 * answer, -8 * answer, 2 + 13 * answer);
      rotate("leftForeArm", -8 - 54 * answer);
      rotate("leftHand", 2 + 22 * answer, -19 * answer);
      rotate("leftFingers", -12 + 10 * answer);
    }
  } else if (id === "dramaRefuse") {
    const brace = beat(.08, .26, .67, .94);
    const palm = beat(.14, .30, .63, .88);
    face.blink = blink(.16);
    face.brow = -.47 * brace;
    turn = 13 * beat(.16, .28, .30, .48) - 10 * beat(.41, .53, .56, .76);
    z = -.051 * brace;
    lean -= 4 * brace;
    rotate("rightUpperArm", 1.5 - 52 * brace, 7 * brace, -2 + 4 * brace);
    rotate("rightForeArm", -8 - 56 * brace);
    rotate("rightHand", 2 - 51 * palm, 8 * palm, 8 * turn / 13);
    rotate("rightFingers", -12 + 11 * palm);
  } else if (id === "dramaStartle") {
    const recoil = beat(.09, .21, .26, .71);
    const brace = beat(.14, .28, .43, .9);
    face.gazeY = .79 * beat(.04, .09, .30, .56);
    face.blink = Math.max(blink(.13), blink(.65));
    face.brow = brace;
    face.mouth = .85 * recoil;
    z = -.072 * recoil;
    y -= .055 * beat(.15, .29, .32, .78);
    lean -= 10 * recoil;
    nod += -8 * recoil + 5 * brace;
    lift += 11 * brace;
    for (const [side, sign] of [["left", 1], ["right", -1]] as const) {
      const arms = side === "left" ? brace : beat(.16, .31, .38, .85);
      rotate(side + "UpperArm", 1.5 - 22 * arms, 0, sign * (2 + 23 * arms));
      rotate(side + "ForeArm", -8 - 66 * arms);
      rotate(side + "Hand", 2 - 21 * arms);
      rotate(side + "Fingers", -12 + 10 * arms);
    }
  } else if (id === "dramaSigh") {
    const draw = beat(.02, .29, .38, .61);
    const drop = beat(.39, .62, .72, .98);
    face.blink = beat(.28, .31, .49, .53);
    face.mouth = .53 * beat(.38, .44, .51, .70);
    face.gazeY = -.62 * drop;
    lift += 10 * draw - 7 * drop;
    y += .004 * draw - .021 * drop;
    nod += -8 * draw + 12 * drop;
    lean += -4 * draw + 6 * drop;
  } else {
    const avoid = beat(.13, .36, .73, .96);
    face.gazeX = .60 * beat(.04, .08, .20, .36);
    face.gazeY = -.78 * beat(.16, .20, .77, .84);
    face.blink = blink(.23);
    face.brow = -.56 * avoid;
    x = -.045 * avoid;
    twist = -8 * avoid;
    nod += 19 * avoid;
    lean += 6 * avoid;
    lift -= 4 * avoid;
    rotate("rightForeArm", -8 - 17 * avoid);
    rotate("rightHand", 2 - 15 * avoid);
    rotate("rightFingers", -12 - 66 * beat(.23, .43, .66, .90));
    rotate("leftFingers", -12 - 52 * beat(.34, .54, .62, .85));
  }
  rotate("spine", lean * .46, twist * .38, sway * .6);
  rotate("chest", lean * .54, twist * .62, sway * .4);
  rotate("neck", nod * .36, turn * .36, tilt * .38);
  rotate("head", nod * .64, turn * .64, tilt * .62);
  rotate("leftClavicle", 0, 0, lift);
  rotate("rightClavicle", 0, 0, -lift);
  return { x, y, z, face };
}

export function createDramaticClips() {
  const q = new Quaternion(), e = new Euler(), upper = new Quaternion(), lower = new Quaternion(), ankle = new Quaternion();
  return dramaticActions.map(({ id, duration }) => {
    const times: number[] = [], faces: Expression[] = [], hips: number[] = [];
    const rotations = new Map<string, number[]>();
    function record(name: string, orientation: Quaternion) {
      if (!rotations.has(name)) rotations.set(name, []);
      orientation.toArray(rotations.get(name)!, times.length * 4);
    }
    const rotate: Rotate = (name, pitch, yaw = 0, roll = 0) => {
      record(name, q.setFromEuler(e.set(pitch * radian, yaw * radian, roll * radian, "XYZ")));
    };
    const frames = Math.ceil(duration * 30);
    for (let i = 0; i <= frames; i++) {
      const t = i / frames;
      const { x, y, z, face } = perform(id, t, t * duration, duration, rotate);
      // 内置腿长 0.41 + 0.375m。重心随台词前后左右移动，髋骨不转，脚踝解回原位。
      const vertical = y - .025 - .09;
      const down = Math.hypot(vertical, x);
      const length = MathUtils.clamp(Math.hypot(down, z), .036, .78499);
      const thigh = Math.atan2(z, down) - Math.acos((.41 ** 2 + length ** 2 - .375 ** 2) / (.82 * length));
      const knee = Math.PI - Math.acos((.41 ** 2 + .375 ** 2 - length ** 2) / (2 * .41 * .375));
      upper.setFromEuler(e.set(thigh, 0, Math.atan2(-x, vertical), "ZXY"));
      lower.setFromEuler(e.set(knee, 0, 0, "XYZ"));
      ankle.multiplyQuaternions(upper, lower).invert();
      for (const side of ["left", "right"]) {
        record(side + "Thigh", upper);
        record(side + "Shin", lower);
        record(side + "Foot", ankle);
      }
      hips.push(x, y, z);
      times.push(t * duration);
      faces.push(face);
    }
    return new AnimationClip(id, duration, [
      new VectorKeyframeTrack("hips.position", times, hips),
      ...Array.from(rotations, ([name, values]) => new QuaternionKeyframeTrack(name + ".quaternion", times, values)),
      ...expressionTracks(times, faces),
    ]);
  });
}
