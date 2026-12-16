import { Box3, MathUtils, Vector3 } from "three";
import type { SceneObject } from "./sceneDocument";

type Point = { x: number; z: number };
type Footprint = { minX: number; maxX: number; minZ: number; maxZ: number };

// 自动添加与整组复制共用俯视占地。手动拖放仍由视口按真实三维表面吸附。
export function findAssetPosition(bounds: Box3, at: Point, occupied: ReadonlyMap<string, Box3>, halfSize: number) {
  const center = bounds.getCenter(new Vector3());
  const size = bounds.getSize(new Vector3());
  const halfX = Math.max(.05, size.x / 2), halfZ = Math.max(.05, size.z / 2);
  const limitX = halfSize - halfX, limitZ = halfSize - halfZ;
  if (limitX < 0 || limitZ < 0) throw new Error("素材超出场地大小，请扩大世界边长或手动拖放");
  const x = MathUtils.clamp(at.x + center.x, -limitX, limitX);
  const z = MathUtils.clamp(at.z + center.z, -limitZ, limitZ);
  const gap = .12;
  const obstacles: Footprint[] = [];
  const rows = new Set([z, -limitZ, limitZ]);
  for (const box of occupied.values()) {
    const minZ = box.min.z - halfZ - gap, maxZ = box.max.z + halfZ + gap;
    const minX = box.min.x - halfX - gap, maxX = box.max.x + halfX + gap;
    if (minZ >= limitZ || maxZ <= -limitZ || minX >= limitX || maxX <= -limitX) continue;
    obstacles.push({ minX, maxX, minZ, maxZ });
    if (minZ >= -limitZ) rows.add(minZ);
    if (maxZ <= limitZ) rows.add(maxZ);
  }
  // 只查原点和障碍边缘所在行。按距目标由近到远扫描空隙，已超过最佳距离就停止。
  obstacles.sort((a, b) => a.minX - b.minX);
  let best: Point | undefined, distance = Infinity;
  for (const row of [...rows].sort((a, b) => Math.abs(a - z) - Math.abs(b - z))) {
    const dz = (row - z) ** 2;
    if (dz >= distance) break;
    let left = -limitX;
    const consider = (right: number) => {
      if (right < left) return;
      const column = MathUtils.clamp(x, left, right);
      const d = (column - x) ** 2 + dz;
      if (d <= distance) {
        distance = d;
        best = { x: column - center.x, z: row - center.z };
      }
    };
    for (const obstacle of obstacles) {
      if (row <= obstacle.minZ || row >= obstacle.maxZ || obstacle.maxX <= left) continue;
      consider(obstacle.minX);
      left = Math.max(left, obstacle.maxX);
      if (left > limitX || left > x && (left - x) ** 2 + dz > distance) break;
    }
    if (left <= limitX) consider(limitX);
  }
  if (!best) throw new Error("附近没有足够的空地，请整理布景、扩大场地或手动拖放");
  return best;
}

export function copyAssetGroup(sources: SceneObject[], occupied: ReadonlyMap<string, Box3>, halfSize: number) {
  const bounds = new Box3();
  const taken = new Map(occupied);
  for (const object of sources) {
    const box = occupied.get(object.id) ?? new Box3().setFromCenterAndSize(
      new Vector3().copy(object.position), new Vector3().copy(object.scale));
    taken.set(object.id, box);
    bounds.union(box);
  }
  // 优先并排，让宽而薄的墙面、门楼不会在正面镜头里互相挡住。
  const width = bounds.max.x - bounds.min.x + .12;
  const dx = bounds.max.x + width <= halfSize ? width : bounds.min.x - width >= -halfSize ? -width : 0;
  const offset = findAssetPosition(bounds, { x: dx, z: 0 }, taken, halfSize);
  return sources.map(object => ({
    ...object, id: crypto.randomUUID(), name: object.name.slice(0, 156) + " 副本",
    position: { ...object.position, x: object.position.x + offset.x, z: object.position.z + offset.z },
  }));
}
