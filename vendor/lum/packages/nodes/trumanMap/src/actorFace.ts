import { BufferAttribute, CapsuleGeometry, Mesh, NumberKeyframeTrack, SphereGeometry } from "three";
import type { Bone, BufferGeometry, MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

// 使用头骨局部米制坐标，视线和口型单独变形，保留旧骨架名称、关节数和绑定姿态。
function skull(y: number) {
  const chin = Math.max(0, -y / .145);
  return { width: .111 * (1 - .17 * chin), forward: .042 * chin * chin };
}

export function skullGeometry() {
  const geometry = new SphereGeometry(1, 32, 24);
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) * .145;
    const { width, forward } = skull(y);
    p.setXYZ(i, p.getX(i) * width, y, forward + p.getZ(i) * .124);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function surface(x: number, y: number) {
  const { width, forward } = skull(y);
  return forward + .124 * Math.sqrt(Math.max(0, 1 - (x / width) ** 2 - (y / .145) ** 2));
}

function merge(pieces: BufferGeometry[]) {
  const geometry = mergeGeometries(pieces);
  pieces.forEach(piece => piece.dispose());
  if (!geometry) throw Error("无法组装骨骼人物面部");
  return geometry;
}

// 相对形变仅发生在眉眼、唇部的少量顶点，避免每次眨眼都更新整个人物的几何。
type Shift = (x: number, y: number) => [number, number];
function conform(geometry: BufferGeometry, shifts: Shift[]) {
  const p = geometry.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + surface(p.getX(i), p.getY(i)) + .001);
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = shifts.map(shift => {
    const attr = new BufferAttribute(new Float32Array(p.count * 3), 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      const [dx, dy] = shift(x, y);
      attr.setXYZ(i, dx, dy, surface(x + dx, y + dy) - surface(x, y));
    }
    return attr;
  });
  geometry.computeVertexNormals();
  return geometry;
}

export function addActorFace(head: Bone, body: MeshStandardMaterial, accent: MeshStandardMaterial) {
  function attach(name: string, geometry: BufferGeometry, material: MeshStandardMaterial, tier: number) {
    const mesh = new Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = tier === 1;
    if (tier) mesh.userData.lumDetailTier = tier;
    head.add(mesh);
  }
  const sides = [-1, 1];
  const eyes = merge(sides.map(side => new SphereGeometry(1, 14, 10).scale(.011, .008, .003).translate(side * .043, .006, 0)));
  attach("actorEyes", conform(eyes, [() => [.011, 0], () => [0, .006], (_, y) => [0, (.006 - y) * .92]]), accent, 0);
  const nose = new SphereGeometry(1, 12, 10).scale(.012, .028, .012).rotateX(-.38).translate(0, -.009, .124);
  const ears = sides.map(side => new SphereGeometry(1, 12, 8).scale(.014, .026, .017).rotateZ(-side * .16).translate(side * .108, -.009, -.006));
  attach("actorProfile", merge([nose, ...ears]), body, 1);

  const brows = sides.map(side => new CapsuleGeometry(.003, .039, 3, 8, 8).rotateZ(Math.PI / 2 - side * .085).translate(side * .043, .028, 0));
  const mouth = new SphereGeometry(1, 16, 8).scale(.026, .0025, .002).translate(0, -.052, 0);
  const expression = merge([...brows, mouth]);
  attach("actorExpression", conform(expression, [
    (x, y) => y > 0 ? [0, .010 - Math.abs(x) * .09] : [0, 0],
    (_, y) => y < 0 ? [0, 1.8 * (y + .052) - .004] : [0, 0],
  ]), accent, 2);
}

export type Expression = { gazeX: number; gazeY: number; blink: number; brow: number; mouth: number };
export function expressionTracks(times: number[], poses: Expression[]) {
  const track = (mesh: string, i: number, key: keyof Expression) =>
    new NumberKeyframeTrack(mesh + ".morphTargetInfluences[" + i + "]", times, poses.map(p => p[key]));
  return [
    track("actorEyes", 0, "gazeX"), track("actorEyes", 1, "gazeY"), track("actorEyes", 2, "blink"),
    track("actorExpression", 0, "brow"), track("actorExpression", 1, "mouth"),
  ];
}
