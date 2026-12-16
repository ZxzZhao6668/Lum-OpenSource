import { catalogAssets } from "./assetCatalog";
import { createSceneCamera, filmFormats, getCameraFocalLength, minFilmSeconds } from "./cameraDocument";
import { streetModels } from "./masterArchitecture/ancientStreet";
import { chineseStreetHeroBatchOneDesigns } from "./masterArchitecture/chineseStreetHeroBatchOne";
import { getPerformanceTracks } from "./performanceDocument";
import type { SceneDocument, SceneObject, Vector3Value } from "./sceneDocument";
import type { SceneViewport } from "./sceneViewport";
import type { SetTemplate } from "./setTemplates";
import { createOccupancy, createPlacer, measureAssetFootprint, rectFor, seededRandom } from "./setDressing";
import { getTerrainHeight } from "./terrainModel";

const pine = "masterNatureCliffPine", crags = "masterNatureCloudCrags", verge = "masterNatureMossVerge";
const jar = "easternCnWaterJar", basket = "easternCnBambooBasket", bucket = "easternCnWoodBucket";

const buildingsByName = {
  ...streetModels,
  narrow: chineseStreetHeroBatchOneDesigns[1]!.name,
  tower: chineseStreetHeroBatchOneDesigns[4]!.name,
  gate: chineseStreetHeroBatchOneDesigns[5]!.name,
  lamp: chineseStreetHeroBatchOneDesigns[6]!.name,
};
function streetModel(key: keyof typeof buildingsByName) {
  const name = buildingsByName[key], model = catalogAssets.find(asset => asset.name === name && asset.blueprint?.pack === "masterArchitecture");
  if (!model) throw new Error("素材库中找不到" + name);
  return model.id;
}

type Placement = {
  name: string; assetId: string; position: Vector3Value; rotation: Vector3Value; scale: Vector3Value; gravityEnabled: boolean;
};

function streetLayout(mountain: boolean, ground: (x: number, z: number) => number) {
  const random = seededRandom(mountain ? 471 : 132);
  const shop = streetModel("shop"), wall = streetModel("wall"), paving = streetModel("paving");
  const items: Placement[] = [];
  function put(assetId: string, name: string, x: number, z: number, yaw = 0, width = 1, height = width, depth = width, lift = 0) {
    items.push({ assetId, name, position: { x, y: ground(x, z) + lift, z }, rotation: { x: 0, y: yaw, z: 0 },
      scale: { x: width, y: height, z: depth }, gravityEnabled: false });
  }
  for (let i = -2; i <= 2; i++) put(paving, "错缝青石街面", 0, i * 8, i % 2 ? 180 : 0);
  if (!mountain) {
    // 低机位沿 -Z 推进。檐口和院墙交错，牌坊后还隔一段路才到街塔。
    const narrow = streetModel("narrow");
    put(shop, "西街灯铺", -9.15, 9.25, -90);
    put(wall, "西街藤墙", -4.69, .46, -90);
    put(narrow, "西街窄楼", -8.42, -7.19, -90);
    put(wall, "东街藤墙", 4.54, 13.58, 90);
    put(shop, "东街茶楼", 8.93, 4.68, 90, 1, 1.09, 1);
    put(narrow, "东街绸庄", 8.26, -5.75, 90, 1, .96, 1);
    put(streetModel("gate"), "三间四柱坊门", 0, -13.56, 180, 1, 1, 1, .06);
    put(streetModel("tower"), "街尾望楼", -1.7, -24.86, 180);
    put(shop, "坊后东楼", 10.85, -21.12, 95);
    put(narrow, "坊后西楼", -13.8, -20.88, -90);
    for (const s of [-1, 1]) {
      put(wall, "坊门夹墙", s * 8.27, -13.63, 180);
      put(pine, "坊门古松", s * 6.84, -15.9, 122 * s, s < 0 ? 1.52 : 1.24);
      put(crags, "远岫", s * 10.8, -30.84, 0, 1.58, s < 0 ? 1.38 : 1.14, 1.18);
    }
    put(pine, "越墙老松", -6.22, .6, -43, 1.23);
    put(pine, "院内松影", 6.13, 13.23, 35, 1.64);
    put(streetModel("lamp"), "街角双灯", 3.53, -1.11, 90, .82, .82, .82, .06);
    put(streetModel("rack"), "西铺斜竹竿", -3.45, 11.48, -82, .94, .94, .94, .06);
    put(jar, "西铺水缸", -2.93, 12.42, -16, 1, 1, 1, .06);
    put(basket, "前景竹篓", -2.15, 13.25, -22, 1.23, 1.23, 1.23, .06);
    put(bucket, "临街汲水桶", -2.08, 12.51, 23, .84, .84, .84, .06);
    put(basket, "墙边竹筐", 3.05, 11.56, 42, 1.12, 1.12, 1.12, .06);
    put(jar, "院墙陶瓮", 3.28, 10.55, 3, .9, .9, .9, .06);
  } else {
    // 正面石阶接悬楼挑廊，左右街楼随坡渐高。近松、山脚、屋后群峰分三层。
    const gallery = streetModel("gallery");
    put(gallery, "石阶尽头悬楼", 0, -15.88, 180, 1, 1, 1, .06);
    put(streetModel("stairs"), "二十四级上山道", 0, -5.88, 180, 1, 1, 1, .06);
    put(gallery, "西侧临街吊脚楼", -10.28, 5.59, -90);
    put(gallery, "西侧高挑廊", -10.94, -6.55, -90, 1.03, 1.21, 1);
    put(shop, "东侧临街铺楼", 9.7, 4.19, 90);
    put(gallery, "东侧木悬楼", 10.47, -7.82, 90, 1, 1.13, 1);
    put(streetModel("tower"), "山顶叠檐望楼", -2.45, -27.87, 180, .93, 1.53, .93);
    for (const s of [-1, 1]) {
      put(gallery, "山腰远楼", s * 12.81, -20.66, 177 + s * 8, 1.06, s < 0 ? 1.42 : 1.28, 1.06);
      put(crags, "屋后山峰", s * 12.6, -31.04, s * 12, 1.9, s < 0 ? 2.11 : 1.78, 1.33);
      put(crags, "镇外峭壁", s * 24.25, -7.2, 90, 2.21, s < 0 ? 1.83 : 1.39, 1.19);
      put(crags, "山脚岩台", s * 5.39, -8.16, 2, .52, .31, .6);
      put(pine, "阶旁斜松", s * 3.95, -5.41, s * 52, s < 0 ? 1.37 : 1.07);
      put(pine, "巷口老松", s * 6.62, 12.07, -s * 110, s < 0 ? 1.25 : 1.76);
      put(pine, "屋后苍松", s * 17.26, .14, s * 21, 2.42);
      put(pine, "崖侧古松", s * 16.62, -12.74, -39, 2.15);
      put(wall, "巷口藤墙", s * 4.99, 14.54, s * 90);
    }
  }
  const strips = mountain ? [-9, -4.01, -1.86, 2.3, 8.82, 11.61, 14.24] : [-11.61, -9.86, -4.29, -2.87, 1.26, 2.92, 6.9, 8.65, 14.65, 16.25];
  for (const side of [-1, 1]) for (const z of strips) {
    if (random() < .2) continue;
    put(verge, "沿街碎石苔草", side * (3.24 + random() * .52), z + random() * .51, side * (85 + random() * 10),
      .61 + random() * .35, .55 + random() * .88, .8 + random() * .39, .053);
  }
  return items;
}

export type OpeningShot = { name: string; end: Vector3Value; aim: Vector3Value; air: NonNullable<SceneDocument["atmosphere"]> };

export const ancientSets: SetTemplate[] = [
  {
    id: "stoneLane", name: "石板古街", genre: "古装", half: [21, 36],
    view: { position: { x: -.56, y: .93, z: 16.56 }, target: { x: .34, y: 2.96, z: -3.52 }, fov: 47 },
    shot: {
      name: "古街低机位推进", end: { x: .42, y: 1.43, z: 6.8 }, aim: { x: -.61, y: 3.36, z: -9.7 },
      air: { enabled: true, intensity: .72, start: 12, distance: 51, color: "#e0dfd7", weatherInfluence: .32 },
    },
    async build(run, ground = () => 0) { await run("addAsset", { items: streetLayout(false, ground) }); },
  },
  {
    id: "mistTown", name: "云雾悬楼", genre: "古装", half: [32, 38],
    view: { position: { x: 3.17, y: 4.64, z: 16.4 }, target: { x: -3.04, y: 7.78, z: -4.36 }, fov: 48 },
    shot: {
      name: "古镇挑廊横移抬升", end: { x: -2.75, y: 7.48, z: 10.42 }, aim: { x: 1.25, y: 8.94, z: -12.45 },
      air: { enabled: true, intensity: 1, start: 7, distance: 59, color: "#ccd6d8", weatherInfluence: .2 },
    },
    async build(run, ground = () => 0) { await run("addAsset", { items: streetLayout(true, ground) }); },
  },
];

export function addOpeningShot(document: SceneDocument, template: SetTemplate, view: SceneDocument["view"]) {
  const shot = template.shot;
  if (!shot) return document;
  const offset = (v: Vector3Value) => ({
    x: v.x + view.position.x - template.view.position.x, y: v.y + view.position.y - template.view.position.y,
    z: v.z + view.position.z - template.view.position.z,
  });
  const focalLength = getCameraFocalLength(view.fov ?? 50, filmFormats[document.film?.format ?? "16:9"]);
  const frame = { position: view.position, target: view.target, focalLength };
  const camera = createSceneCamera(crypto.randomUUID(), shot.name, frame);
  camera.shots = [{ id: crypto.randomUUID(), start: 0, end: minFilmSeconds, frame, path: [frame.position, offset(shot.end)], aimEnd: offset(shot.aim), easing: "smooth" }];
  return { ...document, cameras: [camera], atmosphere: document.atmosphere ?? { ...shot.air } };
}

/** 只往建筑外沿的空位加物件。密度逐档增加候选点，已有占位和手动移动的物件都保留。 */
export function dressBuildingEdges(document: SceneDocument, selectedIds: string[], density: 1 | 2 | 3, viewport: SceneViewport) {
  const selected = new Set(selectedIds);
  const walls = (o: SceneObject) => o.asset.id.startsWith("brushWall") || o.asset.name === streetModels.wall;
  const buildings = document.objects.filter(o => o.visible && (!selected.size || selected.has(o.id))
    && (walls(o) || o.asset.itemType === "建筑" || o.asset.category === "建筑" && !o.asset.itemType)
    && !/内景|铺装|地板|桥梁|牌坊|三壁|街灯|门楼/.test(o.asset.name));
  if (!buildings.length) throw new Error(selected.size ? "请选中要补景的建筑或院墙，或取消选择后给全场补景" : "先在场景里放置建筑或院墙");
  const occupancy = createOccupancy(document), added: SceneObject[] = [];
  const placer = createPlacer(document, occupancy, added);
  // 与普通布景的地毯、画笔墙例外不同，这里短草和墙也要占位，避免重复补景。
  for (const o of document.objects) {
    if (!o.visible || o.asset.id.startsWith("brushPaving")) continue;
    if (o.asset.path || o.asset.url) {
      const { center, size } = viewport.getBounds(o.id);
      if (size.y > .12) occupancy.add({ x: center.x, z: center.z, hw: size.x / 2, hd: size.z / 2, angle: 0 });
    } else if (walls(o) || o.asset.id === verge) {
      const fp = measureAssetFootprint(o.asset);
      if (fp) occupancy.add(rectFor(fp, o.position.x, o.position.z, o.rotation.y, o.scale.x, o.scale.z));
    }
  }
  function reserve(a: Pick<Vector3Value, "x" | "z">, b = a) {
    const dx = b.x - a.x, dz = b.z - a.z;
    occupancy.add({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, hw: Math.hypot(dx, dz) / 2 + .6, hd: .6, angle: Math.atan2(-dz, dx) });
  }
  for (const track of getPerformanceTracks(document.life, document.objects, document.objectGroups)) {
    if (track.enabled === false) continue;
    track.points.forEach(([x, , z], i) => {
      const [px, , pz] = track.points[Math.max(0, i - 1)]!;
      reserve({ x: px, z: pz }, { x, z });
    });
  }
  for (const camera of document.cameras ?? []) {
    reserve(camera.frame.position);
    for (const shot of camera.shots ?? []) {
      reserve(shot.frame.position);
      shot.path?.forEach((p, i, path) => reserve(path[i - 1] ?? p, p));
    }
  }
  const props = [verge, basket, jar, bucket, streetModel("rack")].map(id => catalogAssets.find(asset => asset.id === id)!);
  for (const o of buildings) {
    const fp = measureAssetFootprint(o.asset);
    const rect = fp ? rectFor(fp, o.position.x, o.position.z, o.rotation.y, o.scale.x, o.scale.z) : undefined;
    const bounds = rect ? undefined : viewport.getBounds(o.id);
    const { x, z, hw, hd, angle } = rect ?? { ...bounds!.center, hw: bounds!.size.x / 2, hd: bounds!.size.z / 2, angle: 0 };
    const long = Math.max(hw, hd), short = Math.min(hw, hd);
    if (long < 1.5) continue;
    const yaw = angle + (hw < hd ? Math.PI / 2 : 0), cos = Math.cos(yaw), sin = Math.sin(yaw);
    const random = seededRandom(Math.round(x * 151 + z * 109 + long * 83));
    for (let i = 0; i < density * 2; i++) {
      if (added.length >= density * 12) return added;
      const side = i % 2 ? 1 : -1, end = i < 2 ? side : -side;
      const eastern = o.asset.theme === "中式" || /古街|古镇|庭院|古建|古装|青瓦/.test(o.name);
      const asset = props[eastern && i % 3 === 2 ? 1 + Math.floor(random() * 4) : 0]!;
      const print = measureAssetFootprint(asset);
      if (!print) continue;
      const along = end * (long * (i >= 4 ? .42 : .8) + random() * .1);
      if (Math.abs(along) < .95 + print.width / 2) continue;
      const outward = side * (short + print.depth / 2 + .12);
      const px = x + cos * along + sin * outward, pz = z - sin * along + cos * outward;
      const rotation = yaw * 180 / Math.PI + (side > 0 ? 180 : 0) + random() * 8 - 4;
      const result = placer.place(asset, print, px, pz, rotation, "补景·" + asset.name);
      if (!result) continue;
      const ground = getTerrainHeight(document.terrain, px, pz);
      const hit = viewport.sightBlocked({ x: px, y: ground + .29, z: pz }, { x: px, y: ground, z: pz }, []);
      if (hit !== undefined) result.position.y = result.height = ground + .29 - hit;
    }
  }
  return added;
}
