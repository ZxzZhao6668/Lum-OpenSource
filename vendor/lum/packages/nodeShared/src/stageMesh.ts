export interface StageMeshPart {
  positions: number[];
  indices: number[];
  color: string;
  ao?: number[];
  // 每个实例为行优先的 3×4 局部仿射矩阵，省略时直接使用顶点坐标。
  instances?: number[];
  smooth?: boolean;
}
export type StageMesh = StageMeshPart[];

export const stageMeshLimits = {
  object: { triangles: 160000, vertices: 480000, parts: 512, instances: 8192 },
  scene: { triangles: 1200000, vertices: 2400000, instances: 65536, bytes: 28 * 1024 * 1024 },
  bakeTriangles: 240000,
};
export const stageMeshMessage = "静态网格无效或超过单模型 16 万三角面、48 万顶点、512 组网格、8192 个实例的上限";

export function stageMeshCost(parts: StageMesh) {
  let vertices = 0, triangles = 0, instances = 0;
  for (const part of parts) {
    const count = part.instances ? part.instances.length / 12 : 1;
    vertices += part.positions.length / 3 * count;
    triangles += part.indices.length / 3 * count;
    instances += count;
  }
  return { vertices, triangles, instances };
}

// 只有校验过的纯数字、固定键和十六进制色值参与计算，字符数等于 UTF-8 字节数。
export function stageSceneMeshError(objects: { meshParts?: StageMesh }[]) {
  const limit = stageMeshLimits.scene;
  let vertices = 0, triangles = 0, instances = 0, bytes = 0;
  for (const { meshParts } of objects) {
    if (!meshParts) continue;
    const cost = stageMeshCost(meshParts);
    vertices += cost.vertices;
    triangles += cost.triangles;
    instances += cost.instances;
    if (vertices > limit.vertices || triangles > limit.triangles || instances > limit.instances) {
      return "片场静态模型展开后最多 120 万三角面、240 万顶点、65536 个实例，请减少重复物件";
    }
    bytes += JSON.stringify(meshParts).length;
    if (bytes > limit.bytes) return "片场静态网格数据超过 28 MB，请简化模型后重试";
  }
}

function coordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 10000;
}

function validInstances(positions: number[], matrices: number[]) {
  if (!matrices.every(coordinate)) return false;
  // 实例也要满足与普通静态网格相同的局部坐标边界，避免用缩放越过限制。
  for (let i = 0; i < matrices.length; i += 12) {
    for (let row = i; row < i + 12; row += 4) {
      const a = matrices[row]!, b = matrices[row + 1]!, c = matrices[row + 2]!, d = matrices[row + 3]!;
      for (let j = 0; j < positions.length; j += 3) {
        if (!coordinate(a * positions[j]! + b * positions[j + 1]! + c * positions[j + 2]! + d)) return false;
      }
    }
  }
  return true;
}

export function isStageMesh(value: unknown): value is StageMesh {
  const limit = stageMeshLimits.object;
  if (!Array.isArray(value) || !value.length || value.length > limit.parts) return false;
  let triangles = 0, vertices = 0, instances = 0;
  for (const part of value) {
    if (!part || typeof part !== "object" || Object.keys(part).some(key => !["positions", "indices", "color", "ao", "instances", "smooth"].includes(key))) return false;
    if (typeof part.color !== "string" || !/^#[\da-f]{6}$/i.test(part.color)) return false;
    if (part.smooth !== undefined && typeof part.smooth !== "boolean") return false;
    if (!Array.isArray(part.positions) || part.positions.length < 9 || part.positions.length % 3) return false;
    if (!Array.isArray(part.indices) || part.indices.length < 3 || part.indices.length % 3) return false;
    if (part.instances !== undefined && (!Array.isArray(part.instances) || !part.instances.length || part.instances.length % 12)) return false;
    const count = part.instances ? part.instances.length / 12 : 1;
    triangles += part.indices.length / 3 * count;
    vertices += part.positions.length / 3 * count;
    instances += count;
    if (triangles > limit.triangles || vertices > limit.vertices || instances > limit.instances) return false;
    if (!part.positions.every(coordinate) || part.instances && !validInstances(part.positions, part.instances)) return false;
    if (part.ao !== undefined && (!Array.isArray(part.ao) || part.ao.length !== part.positions.length / 3 || !part.ao.every((n: unknown) => typeof n === "number" && n >= 0 && n <= 1))) return false;
    if (!part.indices.every((n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < part.positions.length / 3)) return false;
  }
  return true;
}
