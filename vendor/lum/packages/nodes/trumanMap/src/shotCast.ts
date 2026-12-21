import { BackSide, Color, DoubleSide, FrontSide, Line, Mesh, MeshBasicMaterial, MeshStandardMaterial, Points, SphereGeometry, Vector3, WebGLRenderTarget } from "three";
import type { Material, Object3D, PerspectiveCamera, Scene, WebGLRenderer } from "three";
import { getFilmSize } from "./cameraDocument";
import { isCastAsset, type SceneObject } from "./sceneDocument";

type CastPoint = Pick<SceneObject, "id" | "name" | "color"> & { x: number; y: number };
export type ShotCastMember = CastPoint & { start: number; end: number };

// 在白模帧的机位和演绎姿态还原前画一张编号图。每个人偶一个编号，布景写黑色并参与深度测试。
// ACT: 长边 384 像素，至少露出 3 个采样像素才计入，极远的群演和只露一丝的边缘会略过。
export function createShotCastSampler(renderer: WebGLRenderer, scene: Scene, records: Iterable<{ object: SceneObject; group: Object3D }>, aspect: number) {
  const people = Array.from(records).filter(({ object }) => object.visible && isCastAsset(object.asset));
  if (!people.length) return;
  const { width, height } = getFilmSize(384, aspect);
  const target = new WebGLRenderTarget(width, height);
  const pixels = new Uint8Array(width * height * 4);
  const black = new Color(0);
  const blockers = ([FrontSide, BackSide, DoubleSide] as const).map(side => new MeshBasicMaterial({ color: black, side, fog: false }));
  const cutouts = new Map<Material, MeshBasicMaterial>();
  const hidden = new MeshBasicMaterial({ visible: false });
  const actors = people.map(({ object: { id, name, color }, group }, index) => {
    const code = index + 1;
    const material = new MeshBasicMaterial({ fog: false, toneMapped: false });
    material.color.setRGB((code & 255) / 255, (code >> 8 & 255) / 255, (code >> 16 & 255) / 255);
    return { id, name, color, group, material, head: new Vector3(), count: 0, distance: Infinity, x: 0, y: 0 };
  });
  type Actor = typeof actors[number];
  const byGroup = new Map(actors.map(actor => [actor.group, actor]));
  const originals = new Map<Mesh | Line | Points, Material | Material[]>();
  function mask(material: Material, actor?: Actor) {
    // 没有深度写入的天空、雨雾和透明玻璃不挡人。镂空的树叶、窗格保留纹理透明度。
    if (!material.visible || !material.depthWrite || material.transparent && material.opacity < 0.5) return hidden;
    if (actor) return actor.material;
    if (material.alphaTest > 0 && (material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial)) {
      if (!cutouts.has(material)) {
        const { map, alphaMap, alphaTest, side, opacity } = material;
        cutouts.set(material, new MeshBasicMaterial({ color: black, fog: false, map, alphaMap, alphaTest, side, opacity }));
      }
      return cutouts.get(material)!;
    }
    return blockers[material.side]!;
  }
  function paint(node: Object3D, actor?: Actor) {
    if (!node.visible) return;
    if (node.userData.sceneObjectId) actor = byGroup.get(node);
    // 胶囊人（含坐、跪）用球头中心，骨骼人物用随动作变化的头骨。
    if (actor && (node.name === "head" || node instanceof Mesh && node.geometry instanceof SphereGeometry)) actor.head.setFromMatrixPosition(node.matrixWorld);
    if (node instanceof Mesh || node instanceof Line || node instanceof Points) {
      const original = node.material;
      originals.set(node, original);
      node.material = Array.isArray(original) ? original.map(item => mask(item, actor)) : mask(original, actor);
    }
    for (const child of node.children) paint(child, actor);
  }

  function sample(camera: PerspectiveCamera): CastPoint[] {
    const previous = renderer.getRenderTarget(), background = scene.background;
    try {
      for (const actor of actors) actor.head.setFromMatrixPosition(actor.group.matrixWorld);
      paint(scene);
      scene.background = black;
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    } finally {
      scene.background = background;
      for (const [node, material] of originals) node.material = material;
      originals.clear();
      renderer.setRenderTarget(previous);
    }
    for (const actor of actors) {
      actor.count = 0;
      actor.distance = Infinity;
      actor.head.project(camera);
      if (!Number.isFinite(actor.head.x + actor.head.y) || actor.head.z > 1) actor.head.set(0, 0, 0);
      actor.head.x = (1 + actor.head.x) * width / 2;
      actor.head.y = (1 + actor.head.y) * height / 2;
    }
    // 头在画外或被挡住时，标记落在离头最近的可见身体上。WebGL 像素从左下角开始。
    for (let i = 0; i < pixels.length; i += 4) {
      const code = pixels[i]! | pixels[i + 1]! << 8 | pixels[i + 2]! << 16;
      if (!code) continue;
      const actor = actors[code - 1];
      if (!actor) continue;
      actor.count++;
      const x = i / 4 % width + 0.5, y = Math.floor(i / 4 / width) + 0.5;
      const distance = (x - actor.head.x) ** 2 + (y - actor.head.y) ** 2;
      if (distance >= actor.distance) continue;
      actor.distance = distance;
      actor.x = x / width;
      actor.y = 1 - y / height;
    }
    return actors.filter(actor => actor.count >= 3).map(({ id, name, color, x, y }) => ({ id, name, color, x, y }));
  }
  return { sample, dispose() {
    target.dispose();
    hidden.dispose();
    for (const blocker of blockers) blocker.dispose();
    for (const material of cutouts.values()) material.dispose();
    for (const actor of actors) actor.material.dispose();
  } };
}
