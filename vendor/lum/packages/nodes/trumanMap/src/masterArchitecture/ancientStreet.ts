import type { Triple } from "../assetModelParts";
import { palette, postAt, railRect, railRun, roofAt, standardGroups } from "./chineseArchKit";
import { shopHouse } from "./chineseStreetHeroBatchOne";
import { Rng, RuinBuilder } from "./ruinKit";
import { design, type ArchitecturePrototype } from "./structures";

// 沿用古街铺楼的三开间和歇山屋面。近景另起蓝图，旧场景中的铺楼保持原来的外形和占地。
function gallery(stilt: boolean) {
  const parts = shopHouse({ W: 9, D: 8, bays: 3, upperW: 5.6, upperD: 4.6, upperStyle: "xieshan" });
  const b = new RuinBuilder();
  standardGroups(b);
  b.group("paper", "窗纸", "#dccbad").group("lattice", "格扇及裙板", "#76553b").group("beam", "檐下挑梁与雀替", "#574032");
  function screen(x: number, y: number, z: number, w: number, h: number, bars: number) {
    b.box("paper", x, y, z, w, h, .03);
    for (let i = 0; i <= bars; i++) b.box("lattice", x + w * (i / bars - .5), y, z - .035, i % 4 ? .036 : .07, h, .052);
    for (const offset of [-.5, -.35, .35, .5]) b.box("lattice", x, y + h * offset, z - .054, w + .052, .052, .06);
  }
  for (const x of [-3, 0, 3]) {
    screen(x, 2.17, -4.09, 2, 1.76, 12);
    for (const side of [-1, 1]) {
      b.box("lattice", x + side * .51, .8, -4.08, .94, .82, .06);
      b.box("door", x + side * .51, .8, -4.12, .78, .65, .05);
      b.sphere("trim", [x + .15 * side, 1.04, -4.17], .055);
    }
    // 给原有圆灯补吊架、经线与穗子。
    b.box("beam", x, 3.63, -4.68, .12, .13, 1.47);
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 4;
      const rib: Triple[] = Array.from({ length: 7 }, (_, j) => {
        const t = (j - 3) * .4, r = .203 * Math.cos(t);
        return [x + r * Math.sin(a), 3.05 + .2 * Math.sin(t), -5.1 + r * Math.cos(a)];
      });
      b.sweep("lattice", rib, rib.map(() => .008));
    }
    b.sweep("lattice", [[x, 2.86, -5.1], [x, 2.77, -5.1], [x, 2.65, -5.1]], [.018, .014, .04]);
  }
  for (const x of [-1.792, 1.792]) screen(x, 6.2, -2.39, 1.02, 1.22, 6);
  for (const x of [-4.5, -1.5, 1.5, 4.5]) {
    b.beam("beam", [x, 2.81, -4.25], [x, 3.76, -5.14], .15);
    for (const side of [-1, 1]) b.beam("beam", [x, 2.96, -4.3], [x + side * .66, 3.52, -4.3], .14);
    b.box("beam", x, 3.77, -4.68, .29, .15, 1.36);
  }
  for (let i = -15; i <= 15; i++) b.box("lattice", i * .31, 3.84, -4.77, .088, .12, 1.17);
  if (stilt) {
    // 楼面在 4.2 米，后半筑石台，前半挑空。桩、斜撑与出挑的廊板均有实际厚度。
    for (const part of parts) part.position.y += 4.2;
    for (const part of b.parts()) parts.push({ ...part, position: { ...part.position, y: part.position.y + 4.2 } });
    const deck = new RuinBuilder();
    standardGroups(deck);
    deck.group("frame", "穿枋与斜撑", "#664c39").group("base", "错缝石砌台基", "#918d81");
    for (let row = 0; row < 8; row++) {
      const count = 7 + row % 2;
      for (let i = 0; i < count; i++) deck.box("base", ((i + .5) / count - .5) * 9.8, (row + .5) * .525, 1.88, 9.8 / count - .018, .511, 5.28);
    }
    for (const x of [-4.5, -1.5, 1.5, 4.5]) {
      deck.box("stone", x, .33, -3.64, .78, .66, .78);
      deck.box("frame", x, 2.29, -3.64, .4, 3.68, .4);
      deck.box("frame", x, 3.94, -3.3, .32, .36, 6.36);
      deck.beam("frame", [x, 1.13, -3.64], [x, 3.91, -6.17], .25);
      deck.beam("frame", [x, .65, -3.64], [x, 3.9, -.69], .24);
      for (const s of [-1, 1]) deck.beam("frame", [x, 2.23, -3.64], [x + s * 1.23, 3.76, -3.64], .19);
    }
    deck.box("frame", 0, 3.72, -3.64, 10.6, .31, .32);
    deck.box("frame", 0, 3.91, -6.29, 10.6, .39, .25);
    for (let i = 0; i < 20; i++) deck.box("trim", 0, 4.14, -6.32 + i * .292, 10.5, .12, .284);
    railRect(deck, -5.15, 5.15, -6.34, -4.38, 4.2, ["front", "back"]);
    for (const side of [-1, 1]) {
      railRun(deck, "x", -6.34, side < 0 ? -5.15 : 2.2, side < 0 ? -2.2 : 5.15, 4.2);
      postAt(deck, side * 2.2, -6.34, 4.2);
    }
    return [...parts, ...deck.parts()];
  }
  return [...parts, ...b.parts()];
}

function creeperWall() {
  const b = new RuinBuilder(), rng = new Rng(271);
  standardGroups(b);
  b.group("plinth", "错缝勒脚", "#939289").group("stem", "爬藤枝条", "#695338")
    .group("young", "藤梢嫩叶", "#849056").group("leaf", "下垂藤叶", "#536441");
  b.box("wall", 0, 1.46, 0, 6, 2.92, .35);
  for (let row = 0; row < 3; row++) {
    const count = 9 + row % 2;
    for (let i = 0; i < count; i++) b.box("plinth", ((i + .5) / count - .5) * 6, .1 + row * .2, 0, 6 / count - .014, .192, rng.range(.42, .48));
  }
  for (const x of [-2.83, 2.83]) b.box("stone", x, 1.43, 0, .34, 2.86, .54);
  b.box("plinth", 0, 2.83, 0, 6.02, .16, .66);
  b.add(...roofAt({ width: .4, depth: 6, style: "gable", rise: .27, lift: .09, overhang: [.28, .16], color: palette.tile }, [0, 3.1, 0], true));
  for (let i = 0; i < 29; i++) {
    const x = (i - 14) * .195, length = rng.range(.52, 1.08) * (1.34 + .74 * Math.sin(2.2 * x));
    const points: Triple[] = [[x, 3.36, 0], [x + .025, 3.16, -.48]];
    for (let j = 0; j <= 10; j++) points.push([x + .095 * Math.sin(i + j * .78), 3.04 - j * length / 10, -.59 + .27 * Math.min(1, j * length / 6)]);
    b.sweep("stem", points, points.map((_, j) => .023 - j * .001));
    for (const [j, [u, y, z]] of points.entries()) {
      const s = j % 2 ? 1 : -1, r = rng.range(.095, .19) * (1 - .32 * j / points.length);
      b.plate(rng.chance(.32) ? "young" : "leaf", [u, y, z], [u + r * s, y + .21 * r, z - .045],
        [u + r * s * 1.38, y - r, z - .118], [u + r * s * .25, y - r * .94, z - .03], .004);
    }
  }
  return b.parts();
}

// 街面按 9×8 米分段复用。砖边下切留灰缝，顶面起伏控制在 6 毫米内。
function stoneLane() {
  const rng = new Rng(407), b = new RuinBuilder();
  b.group("bed", "街面嵌缝灰土", "#716e63");
  ["#aaa99f", "#b2afa4", "#a2a198", "#bcb9ae"].forEach((color, i) => b.group(String(i), "磨边青石板", color));
  b.box("bed", 0, .018, 0, 9, .036, 8);
  for (let row = 0; row < 16; row++) {
    const z = -.5 * (7.5 - row), count = 8 + rng.int(4);
    let left = -4.5;
    for (let i = 1; i <= count; i++) {
      const right = i === count ? 4.5 : -4.5 + 9 * i / count + rng.range(-.19, .19);
      const key = String(rng.int(4)), y = rng.range(.057, .063);
      const corners: Triple[] = [[left + .014, y, z - .234], [right - .014, y, z - .234], [right - .014, y, z + .234], [left + .014, y, z + .234]];
      const rim: Triple[] = [];
      for (const [j, [x, h, v]] of corners.entries()) {
        const dx = (j === 0 || j === 3) ? 1 : -1, dz = j < 2 ? 1 : -1;
        rim.push([x, h, v + dz * rng.range(.02, .085)], [x + dx * rng.range(.025, .12), h, v]);
      }
      // 各角依同一绕向连接，短斜面接到灰缝。
      for (const j of [2, 6]) [rim[j], rim[j + 1]] = [rim[j + 1]!, rim[j]!];
      const center: Triple = [(left + right) / 2, y, z];
      const edge = ([x, , v]: Triple): Triple => [x + Math.sign(x - center[0]) * .009, .033, v + Math.sign(v - z) * .009];
      for (let j = 0; j < rim.length; j++) {
        const a = rim[j]!, c = rim[(j + 1) % rim.length]!;
        b.tri(key, center, a, c, [0, 1, 0]);
        b.quad(key, a, c, edge(c), edge(a), [0, 1, 0]);
      }
      left = right;
    }
  }
  return b.parts();
}

function stoneSteps() {
  const b = new RuinBuilder();
  standardGroups(b);
  for (let i = 0; i < 24; i++) {
    const h = (i + 1) * .175, z = (i - 11.5) * .34;
    b.box("stone", 0, h / 2, z, 4.46, h, .338);
    for (const side of [-1, 1]) b.box("wall", side * 2.16, h / 2 + .11, z, .28, h + .22, .34);
  }
  return b.parts();
}

function bambooRack() {
  const b = new RuinBuilder(), rng = new Rng(337);
  b.group("pole", "斜倚竹竿", "#a29460").group("node", "凸起竹节", "#796b45").group("rope", "麻绳与横架", "#675437");
  for (const x of [-.51, .51]) {
    b.beam("rope", [x, .02, -.28], [x, 1.26, .18], .054);
    b.beam("rope", [x, .02, .48], [x, 1.26, .18], .054);
  }
  b.box("rope", 0, 1.17, .13, 1.18, .06, .07);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * .105, h = rng.range(2.2, 3.08), r = rng.range(.028, .046);
    const at = (y: number): Triple => [x * (.82 + y * .22), y, .05 + (y - 1.17) * .37];
    b.sweep("pole", [at(0), at(h)], [r, r * .87]);
    for (let y = .14 + rng.range(0, .19); y < h; y += rng.range(.27, .39)) b.sweep("node", [at(y), at(y + .023)], [r * 1.14, r * 1.14]);
  }
  for (const y of [1.12, 1.17, 1.22]) b.sweep("rope", [[-.46, y, .1], [-.4, y, -.015], [.4, y, -.015], [.46, y, .1]], [.017, .017, .017, .017]);
  return b.parts();
}

export const streetModels = {
  rack: "街边竹竿晾架",
  shop: "挑梁格扇二层灯市铺楼",
  gallery: "山镇吊脚斜撑悬楼",
  wall: "瓦头垂藤粉墙",
  paving: "古街磨边错缝青石板路",
  stairs: "山镇石阶与垂带",
};
export const ancientStreetDesigns: ArchitecturePrototype[] = [
  design(streetModels.shop, "三开间临街铺面，糊纸格栅、吊灯穗子、雀替挑梁与二层歇山回廊", () => gallery(false), "建筑", "中式"),
  design(streetModels.gallery, "石台和吊脚撑起二层铺楼，悬空挑廊下见穿枋与斜撑，廊面高4.2米", () => gallery(true), "建筑", "中式"),
  design(streetModels.wall, "六米院墙，瓦脊、砖石勒脚与墙头藤蔓，垂藤面朝局部负Z", creeperWall, "构件", "中式"),
  design(streetModels.paving, "9×8米近景铺装，错缝切角石板，长向沿Z拼接", stoneLane, "构件", "中式"),
  design(streetModels.stairs, "高4.2米的24级石阶，可接吊脚楼挑廊，局部负Z为下端", stoneSteps, "构件", "中式"),
  design(streetModels.rack, "八支斜倚木架的竹竿，带竹节、麻绳和交叉支腿", bambooRack, "构件", "中式"),
].map(item => ({ ...item, raw: true }));
