import { Box3, Mesh, Vector3, type Group, type Object3D } from "three";
import { getFilmFrameHeight, getPathCurve, type CameraFraming, type CameraTake } from "./cameraDocument";
import { isDetailAsset, trimLevel } from "./detailCatalog";
import { sourceAssetsById } from "./assetCatalogSources";
import type { ModelDetail, SceneAsset, Vector3Value } from "./sceneDocument";

type View = { position: Vector3Value; fov: number };
type Detail = 0 | 1 | 2;
type Layers = { middle: Object3D[]; close: Object3D[] };
type Path = { bounds: Box3; focalLength: number }[];
type Member = {
  source: Group; center: Vector3; diameter: number; layers: Layers; editor?: Detail; rendered?: Detail;
  locked?: { path: Path; center: Vector3; diameter: number; aspect: number; level: Detail };
};

// 仅由已经登记的模型标记部件，导入 GLB 的自定义 extras 不参与分层。
const tiers = new WeakMap<Object3D, Detail>();
export function partDetail(node: Object3D): Detail { return tiers.get(node) ?? 0; }
export function tagDetail(node: Object3D, tier: Detail) { if (tier) tiers.set(node, tier); }

function collectLayers(root: Object3D, classify: (node: Object3D) => Detail) {
  const layers: Layers = { middle: [], close: [] };
  root.traverse(node => {
    const tier = classify(node);
    if (!tier) return;
    tagDetail(node, tier);
    (tier === 1 ? layers.middle : layers.close).push(node);
  });
  return layers;
}

function classifyTrim(node: Object3D): Detail {
  if (!(node instanceof Mesh)) return 0;
  const names = node.userData.lumPartNames;
  if (!Array.isArray(names) || !names.length) return trimLevel(node.name);
  return names.reduce<Detail>((level, name) => Math.min(level, trimLevel(name)) as Detail, 2);
}

function samplePath(take: CameraTake): Path {
  // 按实际轨迹分段，每段保留全部位置的包围盒和最长焦段。相邻段共用端点，
  // 这样长录制里短暂靠近或拉长焦也不会被跳过，每个物件最多查 96 段。
  const curve = take.path?.length ? getPathCurve(take.path) : undefined;
  const count = curve?.length ?? take.samples?.length ?? 1;
  const stride = Math.max(1, Math.ceil((count - 1) / 96));
  let peak = take.frame.focalLength;
  if (take.keys?.length) {
    for (const key of take.keys) peak = Math.max(peak, key.focal);
  } else if (curve && take.samples) {
    for (const sample of take.samples) peak = Math.max(peak, sample.frame.focalLength);
  }
  const path: Path = [];
  const point = new Vector3();
  for (let start = 0; start < Math.max(1, count - 1); start += stride) {
    const bounds = new Box3();
    let focalLength = 0;
    for (let i = start; i <= Math.min(start + stride, count - 1); i++) {
      const frame = take.samples?.[i]?.frame ?? take.frame;
      const p = curve?.[i] ?? frame.position;
      bounds.expandByPoint(point.set(p.x, p.y, p.z));
      focalLength = Math.max(focalLength, curve || take.keys?.length ? peak : frame.focalLength);
    }
    path.push({ bounds, focalLength });
  }
  return path;
}

function levelFor(size: number, previous?: Detail): Detail {
  // 编辑镜头在阈值附近来回移动时留出回差，成片按镜头锁定，无播放历史依赖。
  if (size >= (previous === 2 ? .26 : .32)) return 2;
  return size >= (previous ? .07 : .09) ? 1 : 0;
}

function shotLevel(item: Member, path: Path, center: Vector3, diameter: number, aspect: number) {
  const prior = item.locked;
  if (prior?.path === path && prior.diameter === diameter && prior.aspect === aspect && prior.center.equals(center)) return prior.level;
  const span = diameter / getFilmFrameHeight(aspect);
  let level: Detail = 0;
  for (const sample of path) {
    const distance = sample.bounds.distanceToPoint(center);
    const needed = levelFor(span * sample.focalLength / Math.max(.001, distance));
    if (needed > level) level = needed;
    if (level === 2) break;
  }
  item.locked = { path, center: center.clone(), diameter, aspect, level };
  return level;
}

export function createModelDetail() {
  const members = new Map<Group, Member>();
  const proxies = new WeakMap<Group, Layers>();
  let paths = new WeakMap<CameraTake, Path>();
  const poses = new WeakMap<CameraFraming, CameraTake | "follow">();
  const center = new Vector3();
  const hidden: Object3D[] = [];

  function register(source: Group, asset: SceneAsset, bounds: Box3) {
    members.delete(source);
    const explicit = isDetailAsset(asset);
    if (!explicit && (!(asset.blueprint || asset.recipe || sourceAssetsById.has(asset.id))
      || !["建筑", "道具"].includes(asset.category))) return false;
    const layers = collectLayers(source, node => {
      if (!explicit) return classifyTrim(node);
      const level = node.userData.lumDetailTier;
      return level === 1 || level === 2 ? level : 0;
    });
    if (!layers.middle.length && !layers.close.length) return false;
    members.set(source, { source, layers, center: bounds.getCenter(new Vector3()), diameter: bounds.getSize(new Vector3()).length() });
    return true;
  }

  function hide(nodes: Object3D[]) {
    for (const node of nodes) if (node.visible) { node.visible = false; hidden.push(node); }
  }

  function draw<T>(mode: ModelDetail | undefined, view: View, aspect: number, pose: CameraFraming | undefined,
    moving: ReadonlySet<string>, render: (layersChanged: boolean) => T, proxyOf?: (source: Group) => Group | undefined): T {
    if (!members.size) return render(false);
    const take = pose && poses.get(pose);
    let path: Path | undefined;
    if ((!mode || mode === "自动") && take && take !== "follow") {
      path = paths.get(take);
      if (!path) { path = samplePath(take); paths.set(take, path); }
    }
    let layersChanged = false;
    const ratio = 1 / (2 * Math.tan(view.fov * Math.PI / 360));
    try {
      for (const item of members.values()) {
        const { source } = item;
        if (!source.visible) continue;
        let level: Detail;
        if (mode === "远景" || mode === "中景") level = mode === "远景" ? 0 : 1;
        // 跟拍机位由目标实时驱动，原始运镜曲线不包含这段平移，保留近景避免突然缺件。
        else if (mode === "近景" || take === "follow" || (path && moving.has(source.userData.sceneObjectId))) level = 2;
        else {
          source.updateWorldMatrix(true, false);
          center.copy(item.center).applyMatrix4(source.matrixWorld);
          const diameter = item.diameter * source.matrixWorld.getMaxScaleOnAxis();
          if (path) level = shotLevel(item, path, center, diameter, aspect);
          else {
            const d = Math.hypot(center.x - view.position.x, center.y - view.position.y, center.z - view.position.z);
            level = levelFor(diameter * ratio / Math.max(.001, d), pose ? undefined : item.editor);
            if (!pose) item.editor = level;
          }
        }
        // 取景器和主视口共用阴影贴图。复制到 Blender 不参与屏幕渲染缓存。
        if (proxyOf && item.rendered !== level) { item.rendered = level; layersChanged = true; }
        if (level === 2) continue;
        const proxy = proxyOf?.(source);
        let layers = item.layers;
        if (proxy) {
          layers = proxies.get(proxy) ?? collectLayers(proxy, partDetail);
          proxies.set(proxy, layers);
        }
        hide(layers.close);
        if (level === 0) hide(layers.middle);
      }
      return render(layersChanged);
    } finally {
      for (const part of hidden) part.visible = true;
      hidden.length = 0;
    }
  }

  return {
    register, draw,
    bind(pose: CameraFraming, take?: CameraTake, follow = take?.track?.mode === "follow") {
      if (follow) poses.set(pose, "follow");
      else if (take) poses.set(pose, take);
      else poses.delete(pose);
      return pose;
    },
    invalidatePaths() { paths = new WeakMap(); },
    remove(root: Group) { members.delete(root); },
    dispose() { members.clear(); },
  };
}
