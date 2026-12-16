import { Rng, RuinBuilder } from "../masterArchitecture/ruinKit";
import { design, type MasterNatureDesign, type Triple } from "./shared";

function verge() {
  const b = new RuinBuilder(), rng = new Rng(3203);
  b.group("soil", "苔衣石根", "#797965").group("rock", "碎青石", "#98988b")
    .group("blade", "石隙细草", "#72804a").group("shoot", "新芽", "#99a05c");
  for (let i = -3; i <= 3; i++) {
    const x = i * .26, z = rng.range(-.09, .09);
    b.dune("soil", rng, x, z, .24, .15, rng.range(.036, .09), rng.range(-24, 24));
    for (let j = 0; j < 5; j++) {
      const r = rng.range(.028, .108);
      b.dune("rock", rng, x + rng.range(-.16, .16), z + rng.range(-.18, .18), r, r * .7, r * rng.range(.5, 1.3), rng.range(0, 180), 0, 7);
    }
    b.tuft("blade", rng, x, 0, z, rng.range(.16, .33), 9);
    b.tuft("shoot", rng, x, 0, z, rng.range(.09, .2), 7);
  }
  return b.parts();
}

function cliffPine() {
  const b = new RuinBuilder(), rng = new Rng(411);
  b.group("bark", "盘根曲干", "#685244").group("branch", "斜生枝杈", "#554539")
    .group("green", "云片松冠", "#526953").group("tips", "松针梢", "#7a8b63");
  const trunk: Triple[] = [[0, 0, 0], [.16, .62, .12], [-.23, 1.35, .14], [-.31, 1.95, .05], [.13, 2.46, 0], [.27, 3.02, .12], [.12, 3.39, .04], [.45, 3.88, 0], [.64, 4.4, -.16]];
  b.sweep("bark", trunk, [.23, .2, .16, .155, .124, .115, .085, .048, .022]);
  for (let i = 0; i < 7; i++) {
    const a = i * .898;
    b.sweep("bark", [[.04, .39, .03], [.32 * Math.cos(a), .13, .32 * Math.sin(a)], [.69 * Math.cos(a), .02, .69 * Math.sin(a)]], [.096, .09, .022]);
  }
  for (let i = 0; i < 12; i++) {
    const root = trunk[2 + Math.floor(i * .56)]!, a = i * 2.4, r = rng.range(1.64, 1.96) - .127 * i;
    const at = (k: number, rise: number, side: number): Triple => [root[0] + Math.cos(a) * r * k - Math.sin(a) * side, root[1] + rise, root[2] + Math.sin(a) * r * k + Math.cos(a) * side];
    const joint = at(.68, .34, -.12);
    b.sweep("branch", [root, at(.31, .27, .01), joint, at(1, .62, 0)], [.084, .06, .046, .022]);
    for (let j = 0; j < 5; j++) {
      const crown = at(rng.range(.48, 1.1), rng.range(.58, .89), (j - 2) * .19);
      b.sweep("branch", [joint, crown], [.029, .012]);
      const [x, y, z] = crown;
      for (let k = 0; k < 3; k++) {
        const cx = x + rng.range(-.24, .24), cz = z + rng.range(-.23, .23);
        b.dune(k === 2 ? "tips" : "green", rng, cx, cz, .46, .36, rng.range(.2, .38), i * 43, y - .08, 8);
        for (let n = 0; n < 6; n++) {
          const angle = n * Math.PI / 3;
          b.tri("green", [cx, y + .03, cz], [cx + .27 * Math.cos(angle), y - .08, cz + .27 * Math.sin(angle)],
            [cx + .27 * Math.cos(angle + Math.PI / 3), y - .08, cz + .27 * Math.sin(angle + Math.PI / 3)], [0, -1, 0]);
        }
      }
    }
  }
  return b.parts();
}

// 共用一组带棱线、错台和侧峰的山岩。远山和近处山脚按不同宽高、朝向摆放。
function crags() {
  const b = new RuinBuilder(), rng = new Rng(871);
  b.group("cliff", "岩峰陡壁", "#888d86").group("shelf", "节理折面", "#9d9e92").group("peak", "风化顶面", "#b1ad9f");
  const peaks: Triple[] = [[0, 13, 0], [-2.4, 9.2, .21], [2.55, 7.36, .4], [1.43, 10.9, -1.41], [-1.33, 6.67, 1.83], [1.54, 4.82, 1.69], [-3.75, 4.44, -.38]];
  for (const [x, h, z] of peaks) {
    const r = 1.16 + .094 * h, tilt = rng.range(-.15, .15);
    const radii = Array.from({ length: 12 }, () => rng.range(.76, 1.18));
    let previous: Triple[] = [];
    for (const [fraction, width] of [[0, 1.06], [.26, .92], [.32, .76], [.57, .71], [.62, .58], [.84, .55], [1, .33]] as const) {
      const rim: Triple[] = radii.map((radius, i) => {
        const a = i * Math.PI / 6, d = radius * r * width * rng.range(.88, 1.09);
        return [x + fraction * tilt * h + Math.cos(a) * d, h * (fraction + (fraction ? rng.range(-.024, .024) : 0)), z + Math.sin(a) * d];
      });
      for (let i = 0; i < 12; i++) {
        const j = (i + 1) % 12, a = (i + .5) * Math.PI / 6;
        if (previous.length) b.quad(fraction === .32 || fraction === .62 ? "shelf" : "cliff", previous[i]!, previous[j]!, rim[j]!, rim[i]!, [Math.cos(a), .15, Math.sin(a)]);
        if (fraction === 1) b.tri("peak", rim[i]!, rim[j]!, [x + tilt * h, h * 1.029, z], [0, 1, 0]);
      }
      previous = rim;
    }
  }
  return b.parts();
}

export const ancientLandscapeDesigns: MasterNatureDesign[] = [
  design("mossVerge", "墙根碎石苔草", "植物", verge, ["古街", "石缝草", "路边碎石"]),
  design("cliffPine", "山岩云片古松", "植物", cliffPine, ["古松", "松树", "迎客松"], "中式"),
  design("cloudCrags", "云岭断崖群峰", "岩石", crags, ["古镇", "山岩", "远山", "石峰"], "中式"),
];
