import { asset, beam, part } from "./assetModelParts";
import { Builder, lantern, roofAt, wallRun } from "./masterArchitecture/chineseArchKit";
import type { RoofKitInput } from "./masterArchitecture/chineseRoofKit";
import type { AssetTheme, SceneAsset } from "./sceneDocument";

export const detailBuildings: SceneAsset[] = [];
export const detailBuildingLevels = new Map<string, [number, number]>();

// 米制，+Z 朝向镜头。主体保留可穿过的洞口、台阶、挑檐与支撑，增加细节不改变站位。
function layer() {
  return new Builder()
    .group("wall", "粉墙", "#d7d6d0")
    .group("floor", "台面与地坪", "#bcbdb8")
    .group("stone", "石作与砖面", "#aeafa9")
    .group("wood", "梁柱与板材", "#a69f95")
    .group("door", "门扇与格心", "#837e77")
    .group("trim", "框边线脚", "#e6e4dd")
    .group("rail", "扶手与栏板", "#93928f")
    .group("metal", "金属配件", "#767b7e", { metalness: .28, roughness: .54 })
    .group("glass", "透光窗片", "#b8c9cb", { opacity: .22, roughness: .26 })
    .group("lantern", "灯罩", "#eee8db", { emissive: "#fff7df", emissiveIntensity: .24 });
}

function building(key: string, name: string, theme: AssetTheme, tags: string[], build: (shell: Builder, mid: Builder, fine: Builder) => void, itemType: "建筑" | "构件" = "建筑") {
  const shell = layer(), mid = layer(), fine = layer();
  build(shell, mid, fine);
  const base = shell.parts(), details = mid.parts();
  const value = asset("detailBuilding" + key, name, theme, "建筑", [...base, ...details, ...fine.parts()], { itemType });
  value.tags = ["精细白模", "近景", ...tags];
  detailBuildings.push(value);
  detailBuildingLevels.set(value.id, [base.length, base.length + details.length]);
}

const sides = [-1, 1];

// 门套均在净空之外，窗在墙厚中线。共用镜头正反两面的包边。
function frame(b: Builder, x: number, z: number, bottom: number, width: number, height: number, depth = .24) {
  for (const s of sides) b.box("trim", x + s * (width / 2 + .035), bottom + height / 2, z, .07, height, depth);
  b.box("trim", x, bottom + height + .035, z, width + .14, .07, depth);
}

function windowBay(shell: Builder, mid: Builder, fine: Builder, x: number, z: number, bottom: number, width: number, height: number) {
  const y = bottom + height / 2;
  shell.box("glass", x, y, z, width, height, .012);
  frame(mid, x, z, bottom, width, height);
  shell.box("trim", x, bottom - .036, z, width + .24, .072, .35);
  mid.box("metal", x, bottom + height * .73, z, width, .048, .086);
  const panes = Math.round(width / .6);
  for (let i = 1; i < panes; i++) mid.box("metal", x + width * (i / panes - .5), y, z, .046, height, .08);
  for (const s of sides) {
    fine.box("metal", x + s * (width / 2 - .014), y, z, .028, height, .064);
    fine.box("metal", x, y + s * (height / 2 - .016), z, width - .056, .032, .068);
    fine.box("trim", x, bottom + height * .37, z + s * .038, width - .06, .024, .02);
  }
}

function stripLamp(b: Builder, x: number, ceiling: number, z: number) {
  b.box("metal", x, ceiling - .04, z, 1.3, .08, .23);
  b.box("lantern", x, ceiling - .106, z, 1.23, .052, .18);
}

// 雨棚下可留人，低机位可沿排水沟穿过转角。高窗与侧墙的门洞贯通。
building("Alley", "老街巷尾与街角 · 砖墙雨棚", "现代", ["旧巷", "小巷", "老巷", "雨夜", "胡同", "转角", "铁皮棚", "落水管"], (shell, mid, fine) => {
  shell.box("floor", 0, .055, 0, 6, .11, 4);
  wallRun(shell, "wall", "x", -1.85, -3, 3, .11, 3.43, .2, [{ c: -1.5, w: 1.5, bottom: 1.52, h: .76 }]);
  wallRun(shell, "stone", "z", 2.86, -1.75, 2, .11, 3.43, .2, [{ c: .96, w: 1.12, bottom: 0, h: 2.2 }]);
  shell.box("trim", 0, 3.49, -1.85, 6, .12, .3);
  shell.box("trim", 2.86, 3.49, .15, .28, .12, 3.7);
  shell.add(part("铁皮斜棚", "box", "#858887", [1.1, 2.67, -1.12], [2.7, .055, 1.3], [11, 0, 0]));
  windowBay(shell, mid, fine, -1.5, -1.85, 1.63, 1.5, .76);
  for (const x of [.05, 1.1, 2.15]) {
    mid.add(beam("托架", "#797d7f", [x, 2.15, -1.76], [x, 2.54, -.64], .055));
    mid.add(beam("檩条", "#797d7f", [x, 2.74, -1.76], [x, 2.5, -.51], .06));
    mid.box("metal", x, 2.47, -1.72, .115, .64, .06);
    for (const y of [2.23, 2.65]) fine.sphere("trim", [x, y, -1.69], .022);
  }
  mid.box("metal", 1.1, 2.54, -.468, 2.75, .09, .06);
  for (let i = 0; i <= 20; i++) fine.add(beam("棚面咬口", "#9da1a2", [-.2 + i * .13, 2.826, -1.75], [-.2 + i * .13, 2.582, -.49], .024));
  mid.sweep("metal", [[2.55, 3.43, -1.7], [2.55, .42, -1.7], [2.55, .26, -1.58], [2.55, .23, -1.39]], [.062, .062, .065, .065]);
  for (const y of [.53, 1.6, 2.96]) fine.box("metal", 2.55, y, -1.682, .19, .05, .157);
  for (const z of [.37, 1.55]) mid.box("trim", 2.86, 1.21, z, .26, 2.2, .06);
  mid.box("trim", 2.86, 2.363, .96, .27, .106, 1.25);
  for (let row = 0; row < 6; row++) {
    const start = row % 2 ? -2.81 : -2.64;
    for (let i = 0; i < 16; i++) fine.box((row + i) % 6 ? "stone" : "floor", start + i * .34, .19 + row * .14, -1.744, .33, .131, .024);
  }
  mid.box("metal", 0, .112, -1.203, 6, .004, .24);
  for (let i = 0; i < 72; i++) fine.box("stone", -2.96 + i / 12, .12, -1.203, .048, .015, .234);
  for (let i = 0; i < 3; i++) {
    const y = 3.31 - i * .054;
    fine.sweep("metal", [[-2.98, y, -1.75], [-1.65, y - .115, -1.59], [-.3, y, -1.75], [1.03, y - .16, -1.55], [2.35, y, -1.75]], [.014, .014, .014, .014, .014]);
  }
}, "构件");

// 卷帘停在 1.96 m 的净高，后墙留通道以便跟拍或反打。
building("Shutter", "旧街杂货铺 · 半落卷闸门", "现代", ["老街", "街边小店", "商铺", "便利店", "卷帘门", "货架"], (shell, mid, fine) => {
  shell.box("floor", 0, .075, 0, 4.8, .15, 4.2);
  shell.box("stone", 0, 3.495, 0, 4.8, .19, 4.2);
  for (const s of sides) shell.box("wall", 2.31 * s, 1.775, 0, .18, 3.25, 4.2);
  wallRun(shell, "wall", "x", -2.01, -2.22, 2.22, .15, 3.4, .18, [{ c: .68, w: 1.12, bottom: 0, h: 2.13 }]);
  wallRun(shell, "stone", "x", 2, -2.22, 2.22, .15, 3.4, .2, [{ c: 0, w: 3.42, bottom: 0, h: 2.58 }]);
  shell.box("metal", 0, 2.42, 2, 3.42, .62, .04);
  shell.box("metal", 0, 2.91, 2.17, 3.91, .36, .44);
  shell.box("trim", 0, 3.34, 2.19, 4.72, .5, .18);
  mid.box("floor", 0, 3.34, 2.29, 4.55, .375, .028);
  frame(shell, .68, -2.01, .15, 1.12, 2.13);
  mid.box("metal", 0, 2.13, 2, 3.48, .09, .12);
  for (let i = 0; i < 11; i++) fine.box("rail", 0, 2.2 + i * .05, 2, 3.41, .037, .058);
  for (const s of sides) {
    mid.box("metal", s * 1.724, 1.44, 2, .09, 2.58, .133);
    shell.box("wood", s * 2.181, 1.19, -.18, .077, 2.08, 2.94);
    for (let shelf = 0; shelf < 5; shelf++) {
      const y = .29 + shelf * .45;
      shell.box("floor", s * 1.946, y, -.18, .4, .038, 2.94);
      fine.box("trim", s * 1.73, y, -.18, .032, .063, 2.95);
      for (const z of [-1.54, -.18, 1.18]) {
        fine.add(beam("货架角撑", "#767b7e", [s * 2.145, y - .111, z], [s * 1.84, y - .021, z], .03));
      }
    }
    for (const z of [-1.54, -.18, 1.18]) mid.box("metal", s * 2.14, 1.19, z, .056, 2.08, .05);
    stripLamp(mid, 0, 3.4, .97 * s);
    fine.box("trim", s * 1.56, 2.147, 2.085, .2, .032, .06);
  }
  shell.box("wood", -1.12, .605, 1.488, 1.06, .91, .625);
  shell.box("trim", -1.12, 1.085, 1.488, 1.16, .05, .71);
  for (let i = 0; i < 12; i++) fine.box("door", -1.615 + i * .09, .614, 1.807, .058, .822, .024);
  for (const z of [-1.9, 1.88]) fine.box("metal", 0, .155, z, 3.39, .01, .08);
});

building("Dorm", "大学宿舍外廊 · 双门气窗", "现代", ["校园", "学校", "男寝", "寝室", "宿舍楼", "走廊", "阳台"], (shell, mid, fine) => {
  shell.box("floor", 0, .08, 0, 7.2, .16, 3.2);
  shell.box("wall", 0, 3.22, 0, 7.2, .16, 3.2);
  for (const s of sides) {
    shell.box("stone", 1.73 * s, .435, 1.49, 3.18, .55, .18);
    shell.box("rail", 1.73 * s, 1.235, 1.49, 3.18, .08, .106);
  }
  for (const x of [-3.46, 0, 3.46]) shell.box("wall", x, 1.65, 1.44, .28, 2.98, .32);
  wallRun(shell, "wall", "x", -1.5, -3.6, 3.6, .16, 3.14, .2, sides.flatMap(s => [
    { c: .92 * s, bottom: 0, w: 1.08, h: 2.56 }, { c: 2.48 * s, bottom: .98, w: 1.39, h: 1.58 },
  ]));
  // 左门向内开启，右门关闭，门上方气窗独立透光。
  shell.box("door", .92, 1.228, -1.5, 1.078, 2.134, .066);
  shell.box("door", -.419, 1.228, -2.027, .066, 2.134, 1.078);
  for (const s of sides) {
    const x = .92 * s;
    frame(mid, x, -1.5, .16, 1.08, 2.56);
    mid.box("metal", x, 2.334, -1.5, 1.08, .078, .12);
    mid.box("glass", x, 2.547, -1.5, 1.08, .346, .018);
    mid.box("metal", x, 2.547, -1.5, .045, .346, .067);
    windowBay(shell, mid, fine, 2.48 * s, -1.5, 1.14, 1.39, 1.58);
    mid.box("metal", .177 * s, 1.814, -1.379, .24, .14, .043);
    fine.box("trim", .177 * s, 1.814, -1.355, .207, .103, .012);
    mid.box("trim", 2.53 * s, .24, -1.378, 2.14, .16, .044);
    for (let n = 0; n < 20; n++) mid.box("metal", (.19 + n * .16) * s, .953, 1.49, .025, .49, .025);
    fine.box("metal", 1.73 * s, .764, 1.49, 3.18, .035, .043);
    fine.box("trim", .92 + s * .26, 1.751, -1.465, .464, .887, .02);
    stripLamp(mid, 1.8 * s, 3.14, -.17);
    for (const y of [.37, 1.074, 2.08]) fine.add(part("合页", "cylinder", "#757778", [s < 0 ? -.38 : 1.46, y, s < 0 ? -1.5 : -1.462], [.024, .12, .024]));
  }
  fine.box("metal", .54, 1.139, -1.452, .064, .206, .036);
  fine.sweep("metal", [[.54, 1.18, -1.451], [.54, 1.18, -1.38], [.683, 1.18, -1.38]], [.016, .016, .013]);
  for (let i = 1; i < 12; i++) fine.box("stone", -3.6 + i * .6, .161, 0, .006, .002, 2.8);
  for (let i = 1; i < 5; i++) fine.box("stone", 0, .1605, -1.4 + i * .56, 7.2, .001, .006);
  fine.sweep("metal", [[-3.6, 2.964, -1.375], [3.6, 2.964, -1.375]], [.021, .021]);
  for (const x of [-3, -1.5, 0, 1.5, 3]) fine.box("rail", x, 2.964, -1.366, .046, .072, .07);
});

building("Studio", "校园广播室 · 录音观察窗", "现代", ["学校", "广播站", "录音棚", "隔音室", "调音台", "播音间"], (shell, mid, fine) => {
  // 前室和录音间向两端开敞，镜头能从两侧拍过玻璃。
  shell.box("floor", 0, .075, 0, 5.2, .15, 5);
  shell.box("wall", 0, 3.136, 0, 5.2, .18, 5);
  for (const s of sides) shell.box("wall", 2.515 * s, 1.598, 0, .17, 2.896, 5);
  wallRun(shell, "stone", "x", 0, -2.43, 2.43, .15, 3.046, .24, [
    { c: -1.69, w: 1.05, bottom: 0, h: 2.18 }, { c: .605, w: 2.86, bottom: .91, h: 1.32 },
  ]);
  frame(mid, -1.69, 0, .15, 1.05, 2.18, .29);
  shell.box("door", -2.173, 1.245, .58, .076, 2.15, 1.028);
  shell.box("glass", .605, 1.72, 0, 2.86, 1.32, .024);
  for (const s of sides) {
    mid.box("metal", .605 + 1.43 * s, 1.72, 0, .105, 1.48, .295);
    mid.box("metal", .605, 1.72 + .66 * s, 0, 2.755, .083, .295);
    mid.box("trim", .605, .988, s * .176, 3, .055, .17);
    stripLamp(mid, .46, 3.046, 1.28 * s);
    shell.box("wood", .47, .915, .96 * s, 2.27, .07, .845);
    for (const x of [-.54, 1.48]) shell.box("wood", x, .516, .96 * s, .079, .732, .79);
    for (let i = 0; i < 14; i++) {
      const z = i * .338 - 2.2;
      mid.box("rail", s * 2.391, 1.652, z, .078, 2.386, .315);
      for (const off of [-.087, .087]) fine.box("floor", 2.329 * s, 1.652, z + off, .046, 2.369, .043);
    }
    for (const y of [.392, 2.905]) fine.box("trim", 2.384 * s, y, 0, .094, .114, 5);
    fine.box("metal", -2.173 + s * .06, 1.18, .939, .055, .07, .066);
    fine.box("rail", -2.173 + s * .095, 1.18, .884, .024, .026, .155);
  }
  shell.box("stone", .46, 1.007, .939, 1.62, .114, .65);
  for (let f = 0; f < 12; f++) {
    const x = -.22 + f * .083;
    fine.box("metal", x, 1.068, .982, .012, .008, .313);
    fine.box("trim", x, 1.085, .87 + (f * 7 % 13) * .018, .049, .032, .078);
    fine.sphere("door", [x, 1.064, .721], .025);
  }
  fine.box("metal", 1, 1.068, .966, .36, .014, .485);
  fine.box("glass", 1, 1.08, .966, .32, .012, .439);
  mid.add(part("话筒座", "cylinder", "#777b7e", [.46, .97, -1.01], [.22, .04, .22]));
  mid.sweep("metal", [[.46, .99, -1.01], [.46, 1.19, -1.01], [.46, 1.295, -1.145]], [.016, .015, .015]);
  mid.add(part("播音话筒", "capsule", "#696d6e", [.46, 1.321, -1.182], [.154, .17, .154], [-52, 0, 0]));
});

building("Stairs", "教学楼折返楼梯间 · 转角高窗", "现代", ["学校", "校园", "楼梯井", "安全通道", "休息平台", "上下楼"], (shell, mid, fine) => {
  // 每跑 9 级，步高 17 cm，步深 28 cm。长边留空作上下层接驳。
  shell.box("floor", 0, .09, 0, 3.8, .18, 5.4);
  wallRun(shell, "wall", "x", -2.61, -1.9, 1.9, .18, 5.95, .18, [{ c: 0, w: 2.6, bottom: 2.41, h: 2.51 }]);
  windowBay(shell, mid, fine, 0, -2.61, 2.59, 2.6, 2.51);
  shell.box("floor", 0, 1.61, -1.87, 3.46, .2, 1.3);
  shell.box("floor", 0, 3.14, 2, 3.46, .2, 1.4);
  for (const s of sides) {
    const x = s * .875, y = s < 0 ? .18 : 1.71, start = s < 0 ? 1.3 : -1.22;
    shell.box("wall", s * 1.815, 3.065, .09, .17, 5.77, 5.22);
    // 梯板厚度沿斜面法向，按垂直投影下移半厚，板面留在踏步以下。
    const drop = .075 * Math.hypot(.17, .28) / .28 + .004;
    shell.add(beam("现浇梯板", "#b3b6b4", [x, y - drop, start], [x, y + 1.53 - drop, start + s * 2.52], 1.656, .15));
    for (let i = 0; i < 9; i++) {
      const z = start + s * (.14 + .28 * i), top = y + .17 * (i + 1);
      shell.box("stone", x, top - .09, z, 1.67, .18, .28);
      fine.box("trim", x, top + .003, z - s * .112, 1.592, .006, .032);
      const support = i % 4 ? mid : shell;
      support.box("metal", s * .1, top + .446, z, .042, .899, .042);
      fine.box("rail", s * .1, top + .026, z, .102, .052, .104);
    }
    for (const railX of [s * .1, s * 1.657]) {
      const from = y + .982;
      shell.sweep("rail", [[railX, from, start], [railX, from + 1.53, start + s * 2.52]], [.043, .043]);
      if (Math.abs(railX) > 1) {
        for (const off of [.28, 1.12, 2.24]) shell.box("metal", s * 1.701, from + off * .17 / .28, start + s * off, .088, .039, .033);
      }
    }
    mid.box("stone", 1.674 * s, 1.753, -1.87, .112, .086, 1.3);
    mid.box("stone", 1.674 * s, 3.283, 2, .112, .086, 1.4);
    fine.box("metal", s * 1.72, 2.18, -1.95, .027, .416, .62);
  }
  shell.box("rail", -.89, 4.212, 1.376, 1.62, .08, .07);
  for (let i = 0; i <= 12; i++) {
    const support = i % 6 ? mid : shell;
    support.box("metal", -1.67 + i * .13, 3.706, 1.376, .036, .932, .036);
  }
  stripLamp(mid, 0, 3.04, 2.074);
  fine.box("metal", 0, 2.932, -2.406, 3.454, .064, .066);
  for (let i = 0; i < 22; i++) fine.box("metal", (i - 10.5) * .148, 2.35, -2.406, .022, 1.28, .022);
});

// 中式屋面保留曲面、檐口和正脊，瓦垄进入近景层。
function tiledRoof(shell: Builder, fine: Builder, input: Omit<RoofKitInput, "color">, y: number) {
  const tiles = roofAt({ ...input, color: "#888e8e", trimColor: "#9c9e98", lanterns: false }, [0, y, 0], true);
  for (const value of tiles) {
    if (value.name === "瓦垄") fine.add(value);
    else shell.add(value);
  }
}

function courtyardPost(shell: Builder, mid: Builder, fine: Builder, x: number, z: number, foot: number, top: number) {
  shell.add(part("檐柱", "cylinder", "#999085", [x, (foot + top) / 2, z], [.267, top - foot, .267]));
  mid.box("stone", x, foot + .071, z, .48, .142, .48);
  mid.box("wood", x, top - .28, z, .396, .14, .393);
  mid.box("wood", x, top - .155, z, .735, .109, .229);
  mid.box("wood", x, top - .058, z, .254, .096, .746);
  fine.add(part("鼓形柱础", "lathe", "#c4c0b6", [x, foot + .142, z], [1, 1, 1], [0, 0, 0], {
    profile: [{ x: .211, y: 0 }, { x: .211, y: .034 }, { x: .183, y: .049 }, { x: .208, y: .078 },
      { x: .197, y: .124 }, { x: .165, y: .155 }, { x: .165, y: .193 }, { x: .13, y: .193 }],
  }));
  for (const s of sides) {
    fine.box("door", x + s * .269, top - .211, z, .115, .074, .176);
    fine.box("door", x, top - .131, z + s * .27, .182, .082, .112);
  }
}

building("MoonGate", "园林月洞门 · 双面漏窗花墙", "中式", ["江南", "月亮门", "庭院", "照壁", "古风", "门洞", "镂空窗", "园墙"], (shell, mid, fine) => {
  // 圆洞与地面相交，净高 2.6 m。用左右两片实心异形墙保留圆弧内壁。
  const angle = -Math.asin(1.2 / 1.4);
  const arc = (i: number) => angle + i * (Math.PI / 2 - angle) / 24;
  for (const s of sides) {
    const profile = Array.from({ length: 25 }, (_, i) => ({ x: s * 1.4 * Math.cos(arc(i)), y: i ? 1.2 + 1.4 * Math.sin(arc(i)) : 0 }));
    profile.push({ x: 0, y: 3.06 }, { x: s * 1.63, y: 3.06 }, { x: s * 1.63, y: 0 });
    shell.add(part("圆拱粉墙", "extrude", "#d7d6d0", [0, 0, 0], [1, 1, 1], [0, 0, 0], { profile, depth: .28 }));
    const x = s * 2.57;
    wallRun(shell, "wall", "x", 0, x - .94, x + .94, 0, 3.06, .28, [{ c: x, w: 1.07, bottom: 1.03, h: 1.1 }]);
    shell.box("stone", s * 3.54, 1.53, 0, .3, 3.06, .45);
    mid.box("stone", s * 2.28, .13, 0, 2.26, .26, .35);
    mid.box("trim", s * 2.28, .281, 0, 2.26, .042, .372);
    frame(mid, x, 0, 1.03, 1.07, 1.1, .36);
    mid.box("trim", x, .995, 0, 1.21, .07, .36);
    mid.box("wood", x, 1.58, 0, 1.07, .035, .086);
    mid.box("wood", x, 1.58, 0, .035, 1.1, .086);
    for (const dx of [-.27, .27]) for (const dy of [-.27, .27]) {
      fine.add(part("菱形漏窗", "box", "#827e76", [x + dx, 1.58 + dy, 0], [.376, .026, .048], [0, 0, 45]));
      for (const side of sides) {
        fine.box("door", x + dx + side * .154, 1.58 + dy, 0, .031, .54, .052);
        fine.box("door", x + dx, 1.58 + dy + side * .154, 0, .544, .031, .055);
      }
    }
    for (let end = 2; end <= 24; end++) {
      // 起拱石底边齐地，合并第一、第二跨避免外弧落到地面以下。
      const i = end === 2 ? 0 : end - 1;
      const a = arc(i), b = arc(end);
      const point = (rad: number, t: number) => ({ x: s * rad * Math.cos(t), y: 1.2 + rad * Math.sin(t) });
      const outer = i ? point(1.547, a + .002) : { x: s * Math.sqrt(1.547 ** 2 - 1.2 ** 2), y: 0 };
      const face = [point(1.398, a + .002), outer, point(1.547, b - .002), point(1.398, b - .002)];
      if (!i) face.push(point(1.398, arc(1)));
      mid.add(part("拱券石", "extrude", i % 3 ? "#abadab" : "#9e9f9d", [0, 0, 0], [1, 1, 1], [0, 0, 0], { profile: face, depth: .383 }));
    }
  }
  shell.box("trim", 0, 3.094, 0, 7.41, .07, .513);
  shell.add(part("折坡墙帽", "extrude", "#909596", [0, 3.129, 0], [1, 1, 1], [0, 90, 0], {
    depth: 7.56, profile: [{ x: -.5, y: 0 }, { x: -.5, y: .08 }, { x: 0, y: .277 }, { x: .5, y: .08 }, { x: .5, y: 0 }],
  }));
  shell.box("rail", 0, 3.403, 0, 7.62, .102, .113);
  for (let i = 0; i < 46; i++) for (const s of sides) {
    const x = (i - 22.5) * .163;
    fine.sweep("stone", [[x, 3.22, s * .479], [x, 3.41, 0]], [.033, .033]);
  }
}, "构件");

building("Temple", "古寺山门 · 歇山檐下双扇", "中式", ["寺庙", "庙门", "山寺", "佛寺", "古风", "门楼", "台阶", "宫灯"], (shell, mid, fine) => {
  // 两侧敞门，前后各三级踏步，允许从寺内向外反拍。
  shell.box("stone", 0, .32, 0, 6.36, .64, 3.84);
  tiledRoof(shell, fine, { width: 3.08, depth: 5.62, style: "xieshan", rise: 1.05, overhang: [.82, .76] }, 4.63);
  for (const s of sides) {
    const x = s * 2.02;
    shell.box("wall", x, 2.376, 0, 1.72, 3.472, .34);
    shell.box("stone", x, .82, 0, 1.74, .36, .42);
    const leaf = s * 1.085;
    shell.box("door", leaf, 2.012, .642, .098, 2.666, 1.125);
    shell.add(part("门轴", "cylinder", "#767b7e", [s * 1.147, 2.012, .147], [.053, 2.62, .053]));
    mid.box("wood", s * 1.238, 2.04, 0, .156, 2.8, .524);
    for (let i = 0; i < 3; i++) {
      const y = (3 - i) * .16, z = s * (2.08 + i * .32);
      shell.box("floor", 0, y / 2, z, 3.05, y, .32);
      fine.box("trim", 0, y - .023, z + s * .142, 3.07, .046, .035);
    }
    shell.box("wood", 0, 4.129, 1.53 * s, 6.37, .296, .281);
    mid.box("wood", 0, 3.897, 1.53 * s, 5.9, .145, .238);
    mid.box("wood", s * 2.77, 4.22, 0, .229, .246, 3.89);
    mid.box("door", 0, 3.964, 1.718 * s, 2.024, .637, .108);
    fine.box("wood", 0, 3.964, 1.784 * s, 1.909, .531, .029);
    for (const side of sides) {
      courtyardPost(shell, mid, fine, side * 2.77, s * 1.53, .64, 4.25);
      lantern(mid, 2.094 * side, 3.242, s * 1.53, .221, .364);
      for (const dz of [.305, .484, .663, .842, 1.021]) for (let j = 0; j < 7; j++) {
        fine.sphere("metal", [leaf + side * .05, 1.034 + j * .33, dz], .032);
      }
    }
    for (const y of [.821, 2.061, 3.222]) fine.box("wood", leaf, y, .642, .145, .097, 1.137);
    for (let i = 0; i < 9; i++) fine.box("trim", x, 1.176 + i * .318, 0, 1.432, .017, .363);
  }
  shell.box("wood", 0, 3.79, 0, 2.32, .668, .34);
  shell.box("wood", 0, 4.269, 0, .251, .33, 3.246);
  mid.box("wood", 0, 3.412, 0, 3.18, .12, .45);
  for (let i = 0; i < 27; i++) fine.box("wood", (i - 13) * .239, 4.329, 0, .084, .135, 4.069);
});

building("WaterHall", "江南水榭 · 临水美人靠", "中式", ["亭台", "亭子", "湖心亭", "庭院", "廊桥", "湖边", "河岸", "古风"], (shell, mid, fine) => {
  // 石墩之间留出水面，正面中央是栈道接驳口。
  shell.box("wood", 0, .589, 0, 5.48, .218, 4.2);
  shell.box("wood", 0, 3.875, 0, .194, .207, 3.672);
  tiledRoof(shell, fine, { width: 3.5, depth: 4.76, style: "hip", rise: 1.17, lift: .59, overhang: [.78, .88] }, 4.19);
  for (const s of sides) {
    const x = 2.38 * s;
    shell.box("wood", 0, 3.738, 1.75 * s, 5.48, .25, .236);
    shell.box("wood", x, 3.736, 0, .241, .256, 4.2);
    for (const z of [-1.75, 1.75]) {
      shell.box("stone", x, .245, z, .624, .49, .615);
      courtyardPost(shell, mid, fine, x, z, .698, 3.91);
      mid.add(beam("斜撑", "#a69f95", [x, 3.124, z], [x - s * .612, 3.643, z], .111));
    }
    shell.box("wood", 2.07 * s, 1.134, 0, .55, .074, 3.117);
    shell.box("wood", x, 1.704, 0, .125, .1, 3.3);
    mid.box("rail", x, 1.352, 0, .071, .069, 3.258);
    for (const z of [-1.369, 0, 1.369]) {
      shell.box("wood", 2.058 * s, .893, z, .387, .413, .085);
      mid.add(beam("靠背扶木", "#999288", [s * 2.226, 1.16, z], [x, 1.69, z], .066, .083));
    }
    for (let n = 0; n < 19; n++) fine.box("wood", x, 1.52, (n - 9) * .158, .031, .288, .043);
    for (let n = 0; n < 3; n++) fine.box("floor", s * (1.879 + n * .183), 1.178, 0, .177, .014, 3.112);
    shell.box("wood", 1.65 * s, 1.664, 1.75, 1.337, .081, .101);
    shell.box("wood", 1.649 * s, .878, 1.75, 1.338, .067, .082);
    shell.box("wood", .998 * s, 1.215, 1.75, .091, 1.035, .097);
    for (let j = 0; j < 7; j++) fine.box("rail", s * (1.151 + j * .167), 1.27, 1.75, .05, .723, .05);
  }
  for (const y of [.877, 1.669]) shell.box("wood", 0, y, -1.75, 4.595, .092, .096);
  for (let n = 0; n < 25; n++) {
    fine.box("rail", (n - 12) * .175, 1.271, -1.75, .046, .722, .046);
    fine.box("floor", (n - 12) * .218, .707, 0, .212, .018, 4.188);
    fine.box("wood", (n - 12) * .222, 3.889, 0, .077, .137, 4.196);
  }
});

building("Pharmacy", "古街药铺 · 支摘窗与百眼柜", "中式", ["医馆", "中药房", "药柜", "古装", "市井", "老街", "商铺", "木格窗"], (shell, mid, fine) => {
  shell.box("floor", 0, .076, 0, 5.6, .152, 4.5);
  shell.box("wood", 0, 3.245, 0, 5.413, .27, .24);
  tiledRoof(shell, fine, { width: 4.22, depth: 5.42, style: "gable", rise: 1.06, overhang: [.795, .43] }, 3.56);
  for (const s of sides) {
    const x = s * 1.755;
    // 山墙止于窗前沿，檐柱与柱础独立落在外廊。
    shell.box("wall", s * 2.71, 1.727, -.42925, .18, 3.15, 3.6415);
    shell.box("wood", x, .64, 1.324, 1.73, .976, .135);
    shell.box("wood", x, 2.985, 1.324, 1.73, .663, .135);
    shell.box("wood", x, 1.137, 1.324, 1.78, .097, .496);
    shell.box("door", .832 * s, 1.408, 1.324, .161, 2.512, .163);
    // 窗扇沿上梃向街上掀起，两端撑杆从窗台承托。
    const sash = 1.659 * s;
    shell.add(part("外挑支摘窗", "box", "#99948b", [sash, 2.483, 1.785], [1.48, .078, .927], [22, 0, 0]));
    for (const dx of [-.638, .638]) {
      mid.add(beam("窗扇撑杆", "#a69f95", [sash + dx, 1.16, 1.474], [sash + dx, 2.301, 2.18], .047));
    }
    for (let i = 0; i < 10; i++) {
      const u = x + (i - 4.5) * .164;
      fine.box("door", u, .631, 1.324, .028, .849, .173);
      fine.box("door", u, 2.964, 1.324, .036, .526, .169);
      const rib = sash + (i - 4.5) * .144;
      fine.add(beam("窗扇格条", "#807c74", [rib, 2.613, 1.35], [rib, 2.269, 2.196], .031));
    }
    for (const y of [.226, 1.033, 2.703, 3.182]) mid.box("door", x, y, 1.324, 1.721, .072, .191);
    courtyardPost(shell, mid, fine, 2.56 * s, 1.995, .152, 3.29);
    lantern(mid, 1.012 * s, 2.64, 2.362, .174, .303);
  }
  shell.box("wood", 0, 3.19, 2.17, 5.575, .173, .461);
  shell.box("door", 0, 2.833, 1.324, 1.772, .542, .176);
  mid.box("wood", 0, 2.82, 1.42, 1.594, .439, .03);
  wallRun(shell, "wall", "x", -2.164, -2.62, 2.62, .152, 3.302, .172, [{ c: 1.847, w: 1.056, bottom: 0, h: 2.143 }]);
  frame(mid, 1.847, -2.164, .152, 1.056, 2.143, .205);
  shell.box("wood", -.658, 1.385, -1.841, 3.492, 2.466, .474);
  mid.box("door", -.658, 2.634, -1.798, 3.61, .112, .601);
  mid.box("door", -.658, .285, -1.801, 3.55, .247, .575);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 8; j++) {
    const x = -.658 + (i - 4.5) * .338, y = .577 + j * .261;
    mid.box("door", x, y, -1.583, .322, .245, .047);
    fine.box("floor", x, y + .037, -1.554, .137, .074, .017);
    fine.sphere("metal", [x, y - .054, -1.535], .029);
  }
  shell.box("wood", -.782, .598, -.14, 2.896, .892, .538);
  mid.box("door", -.782, 1.088, -.14, 3.013, .088, .64);
  for (let i = 0; i < 5; i++) fine.box("door", -.782 + (i - 2) * .54, .606, .138, .496, .741, .031);
});
