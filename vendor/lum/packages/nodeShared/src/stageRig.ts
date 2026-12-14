type Entry = Record<string, unknown>;

function requireRig(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}

function isEntry(value: unknown): value is Entry {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function list(value: unknown, limit: number, label: string, min = 1): unknown[] {
  requireRig(Array.isArray(value) && value.length >= min && value.length <= limit, `GLB ${label}列表无效或超出限制`);
  return value;
}

function entries(value: unknown, limit: number, label: string, min = 1) {
  const items = list(value === undefined && !min ? [] : value, limit, label, min);
  requireRig(items.every(isEntry), `GLB ${label}格式无效`);
  return items;
}

function index(value: unknown, length: number, label: string) {
  requireRig(typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value < length, `GLB ${label}超出范围`);
  return value;
}

function inspectJson(value: unknown, depth = 0) {
  requireRig(depth <= 48, "GLB 数据嵌套过深");
  if (Array.isArray(value)) {
    for (const item of value) inspectJson(item, depth + 1);
  } else if (isEntry(value)) {
    for (const [key, item] of Object.entries(value)) {
      requireRig(key !== "uri", "角色模型和贴图必须全部内嵌，不能引用外部文件或 URI");
      if (key === "extensions" || key === "extensionsUsed" || key === "extensionsRequired") {
        if (key === "extensions") requireRig(isEntry(item), "GLB 扩展格式无效");
        const names = key === "extensions" && isEntry(item) ? Object.keys(item) : item;
        requireRig(Array.isArray(names) && names.every(name => typeof name === "string" &&
          /^(KHR_materials_(unlit|ior|specular|emissive_strength)|KHR_texture_transform)$/.test(name)),
        "请导出普通 GLB，去除网格压缩和不受支持的扩展");
      }
      inspectJson(item, depth + 1);
    }
  } else if (typeof value === "number") requireRig(Number.isFinite(value), "GLB 数值无效");
}

function imageSize(data: DataView, mime: unknown) {
  const length = data.byteLength;
  requireRig(length >= 24, "GLB 内嵌贴图不完整");
  if (mime === "image/png") {
    requireRig(length >= 57 && data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a &&
      data.getUint32(8) === 13 && data.getUint32(12) === 0x49484452 && data.getUint32(length - 8) === 0x49454e44,
    "GLB 内嵌 PNG 无效");
    return [data.getUint32(16), data.getUint32(20)];
  }
  requireRig(mime === "image/jpeg" && data.getUint16(0) === 0xffd8 && data.getUint16(length - 2) === 0xffd9,
    "角色贴图仅支持内嵌 PNG 或 JPEG");
  let offset = 2;
  while (offset + 4 <= length && data.getUint8(offset++) === 0xff) {
    while (offset < length && data.getUint8(offset) === 0xff) offset++;
    if (offset + 3 > length) break;
    const marker = data.getUint8(offset++);
    const size = data.getUint16(offset);
    if (size < 2 || offset + size > length || marker === 0xda) break;
    if (marker >= 0xc0 && marker <= 0xc2 && size >= 11) return [data.getUint16(offset + 5), data.getUint16(offset + 3)];
    offset += size;
  }
  throw new Error("无法读取内嵌 JPEG 的尺寸");
}

function mapBones(nodes: Entry[], joints: number[], ancestors: Set<number>[]) {
  const names = new Map<string, number>();
  for (const id of joints) {
    const name = nodes[id].name;
    if (typeof name !== "string" || !name.trim()) continue;
    const key = name.toLowerCase().split(/[:|]/).pop()!.replace(/[^a-z0-9]/g, "")
      .replace(/^\d+/, "").replace(/^(mixamorig\d*|jbip|bip0*1)/, "");
    names.set(key, names.has(key) ? -1 : id);
  }
  const bones: Record<string, string> = {};
  const ids = new Map<string, number>();
  const missing: string[] = [];
  function pick(key: string, label: string, parent: string, aliases: string[]) {
    const id = aliases.map(alias => names.get(alias)).find(item => item !== undefined);
    if (id === undefined) { missing.push(label); return; }
    requireRig(id !== -1, `角色的${label}有重名骨骼，请在导出前改成唯一名称`);
    const parentId = ids.get(parent);
    requireRig(parentId === undefined || ancestors[id].has(parentId), `角色的${label}骨骼层级不正确`);
    const name = nodes[id].name;
    requireRig(typeof name === "string" && !name.includes("\0"), `${label}的骨骼名称无效`);
    bones[key] = name;
    ids.set(key, id);
  }
  pick("hips", "骨盆", "", ["hips", "pelvis", "chips", "cpelvis", "defspine", "skeletontorsojoint1"]);
  pick("spine", "脊柱", "hips", ["spine", "cspine", "spine01", "spine1", "defspine001", "skeletontorsojoint2"]);
  pick("neck", "颈部", "spine", ["neck", "cneck", "neck01", "neck1", "defneck", "defspine004", "skeletonneckjoint1"]);
  pick("head", "头部", "neck", ["head", "chead", "defhead", "defspine006", "skeletonneckjoint2"]);
  for (const side of ["left", "right"]) {
    const left = side === "left", label = left ? "左" : "右", letter = side[0];
    const arm = "skeletonarmjoint" + letter;
    const leg = "legjoint" + letter;
    function limb(key: string, joint: string, parent: string, variants: string[], cesium: string) {
      const aliases = variants.flatMap(name => [side + name, letter + name, name + letter, "def" + name + letter, name + side]);
      pick(side + key, label + joint, parent, [...aliases, cesium]);
    }
    // The shoulder rotation drives the upper arm, not the clavicle. CesiumMan numbers its left arm backwards.
    limb("Shoulder", "上臂", "spine", ["upperarm", "arm", "shoulder"], arm + (left ? "4" : ""));
    limb("Elbow", "前臂", side + "Shoulder", ["forearm", "lowerarm", "elbow"], arm + (left ? "3" : "2"));
    limb("Wrist", "手腕", side + "Elbow", ["hand", "wrist"], arm + (left ? "2" : "3"));
    limb("Hip", "大腿", "hips", ["upleg", "upperleg", "thigh", "hip"], leg + "1");
    limb("Knee", "小腿", side + "Hip", ["lowerleg", "shin", "calf", "knee", "leg"], leg + "2");
    limb("Ankle", "脚踝", side + "Knee", ["foot", "ankle"], leg + "3");
  }
  requireRig(!missing.length, `无法识别人形骨架，缺少${missing.join("、")}。请使用标准人形骨骼名称导出 GLB。`);
  return bones;
}

export function readStageRig(bytes: Uint8Array): Record<string, string> {
  requireRig(bytes.byteLength >= 32 && bytes.byteLength <= 48 * 1024 * 1024, "请选择完整且不超过 48 MiB 的角色 GLB");
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (offset: number) => data.getUint32(offset, true);
  requireRig(word(0) === 0x46546c67 && word(4) === 2 && word(8) === bytes.length && word(16) === 0x4e4f534a,
    "角色文件必须是 GLB 2.0");
  const binary = 28 + word(12);
  requireRig(word(12) <= 8 * 1024 * 1024 && binary % 4 === 0 && binary <= bytes.length && word(binary - 4) === 0x004e4942 &&
    word(binary - 8) % 4 === 0 && binary + word(binary - 8) === bytes.length, "GLB 描述过大或内嵌数据块不完整");
  let doc: unknown;
  try { doc = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, binary - 8))); }
  catch { throw new Error("GLB 的 JSON 描述无法解析"); }
  requireRig(isEntry(doc) && isEntry(doc.asset) && doc.asset.version === "2.0", "GLB 版本或描述无效");
  inspectJson(doc);
  const length = index(entries(doc.buffers, 1, "缓冲区")[0].byteLength, bytes.length - binary + 1, "缓冲区长度");
  requireRig(length > 0 && bytes.length - binary - length <= 3, "GLB 缓冲区长度不一致");
  const views = entries(doc.bufferViews, 8192, "缓冲视图").map(view => {
    const offset = index(view.byteOffset ?? 0, length, "缓冲偏移");
    const size = index(view.byteLength, length - offset + 1, "缓冲长度");
    const stride = view.byteStride === undefined ? 0 : index(view.byteStride, 253, "网格步长");
    requireRig(view.buffer === 0 && size && stride % 4 === 0 && (view.byteStride === undefined || stride >= 4), "GLB 缓冲视图无效");
    return { offset: binary + offset, size, stride };
  });
  let pixels = 0;
  const images = entries(doc.images, 64, "贴图", 0);
  for (const image of images) {
    const view = views[index(image.bufferView, views.length, "贴图数据")];
    const [width, height] = imageSize(new DataView(bytes.buffer, bytes.byteOffset + view.offset, view.size), image.mimeType);
    pixels += width * height;
    requireRig(!view.stride && width && height && width <= 8192 && height <= 8192 && pixels <= 64 * 1024 * 1024,
      "单张贴图边长不能超过 8192，贴图总像素不能超过 67108864");
  }
  const textures = entries(doc.textures, 128, "纹理", 0);
  const samplers = entries(doc.samplers, 128, "纹理采样器", 0);
  for (const texture of textures) {
    index(texture.source, images.length, "纹理来源");
    if (texture.sampler !== undefined) index(texture.sampler, samplers.length, "纹理采样器");
  }
  const materials = entries(doc.materials, 256, "材质", 0);
  for (const material of materials) {
    for (const group of [material, material.pbrMetallicRoughness]) {
      if (group === undefined) continue;
      requireRig(isEntry(group), "GLB 材质格式无效");
      for (const [key, texture] of Object.entries(group)) if (key.endsWith("Texture")) {
        requireRig(isEntry(texture), "GLB 材质贴图无效");
        index(texture.index, textures.length, "材质贴图");
      }
    }
  }

  const widths = new Map([["SCALAR", 1], ["VEC2", 2], ["VEC3", 3], ["VEC4", 4], ["MAT4", 16]]);
  const sizes = new Map([[5120, 1], [5121, 1], [5122, 2], [5123, 2], [5125, 4], [5126, 4]]);
  let components = 0;
  const accessors = entries(doc.accessors, 8192, "访问器").map(accessor => {
    const view = views[index(accessor.bufferView, views.length, "访问器视图")];
    const type = accessor.componentType;
    const width = typeof accessor.type === "string" && widths.get(accessor.type);
    const size = typeof type === "number" && sizes.get(type);
    const count = index(accessor.count, 900001, "访问器元素数量");
    const start = index(accessor.byteOffset ?? 0, view.size, "访问器偏移");
    requireRig(size && width && count && accessor.sparse === undefined && typeof type === "number", "GLB 属性格式无效，暂不支持稀疏网格");
    const stride = view.stride || width * size;
    components += width * count;
    requireRig(components <= 24000000 && stride >= width * size && (view.offset + start) % size === 0 &&
      start + (count - 1) * stride + width * size <= view.size, "GLB 属性数据过大或越界");
    const read = (row: number, column = 0) => {
      const offset = view.offset + start + row * stride + column * size;
      if (type === 5126) return data.getFloat32(offset, true);
      return size === 4 ? word(offset) : size === 2 ? data.getUint16(offset, true) : data.getUint8(offset);
    };
    if (type === 5126) {
      for (let i = 0; i < count; i++) for (let j = 0; j < width; j++) {
        requireRig(Number.isFinite(read(i, j)), "角色文件含有非有限数值");
      }
    }
    return { width, type, count, read, normalized: accessor.normalized === true };
  });
  function attribute(id: unknown, width?: number, types?: number[]) {
    const item = accessors[index(id, accessors.length, "访问器编号")];
    requireRig((!width || item.width === width) && (!types || types.includes(item.type)), "GLB 属性类型不匹配");
    return item;
  }

  const nodes = entries(doc.nodes, 2048, "节点");
  const nodeId = (id: unknown) => index(id, nodes.length, "节点编号");
  const parents = new Map<number, number>();
  nodes.forEach((node, id) => {
    for (const [key, count] of Object.entries({ translation: 3, rotation: 4, scale: 3, matrix: 16 })) {
      if (node[key] !== undefined) {
        requireRig(list(node[key], count, "节点变换", count).every(Number.isFinite), "GLB 节点变换无效");
      }
    }
    for (const child of list(node.children ?? [], nodes.length, "子节点", 0).map(nodeId)) {
      requireRig(!parents.has(child), "GLB 存在重复的子节点");
      parents.set(child, id);
    }
  });
  const scenes = entries(doc.scenes, 32, "场景");
  const scene = scenes[index(doc.scene ?? 0, scenes.length, "当前场景")];
  const roots = new Set(list(scene.nodes, nodes.length, "场景根节点").map(nodeId));
  for (const root of roots) requireRig(!parents.has(root), "GLB 场景的根节点无效");
  const ancestors = nodes.map((node, id) => {
    const chain = new Set<number>();
    while (parents.has(id)) {
      id = parents.get(id)!;
      requireRig(!chain.has(id) && chain.size < 96, "GLB 骨架循环或层级过深");
      chain.add(id);
    }
    if (node.mesh !== undefined || node.skin !== undefined) requireRig(roots.has(id), "角色网格不在当前场景中");
    return chain;
  });
  const skin = entries(doc.skins, 1, "角色骨架（仅支持一个）")[0];
  const joints = list(skin.joints, 512, "骨骼").map(nodeId);
  requireRig(new Set(joints).size === joints.length, "GLB 骨架中有重复关节");
  const skeleton = skin.skeleton === undefined
    ? [...ancestors[joints[0]]].at(-1) ?? joints[0]
    : nodeId(skin.skeleton);
  for (const id of joints) {
    requireRig((roots.has(id) || [...ancestors[id]].some(parent => roots.has(parent))) &&
      (skeleton === id || ancestors[id].has(skeleton)), "骨骼不在所属骨架或场景中");
  }
  if (skin.inverseBindMatrices !== undefined) {
    requireRig(attribute(skin.inverseBindMatrices, 16, [5126]).count >= joints.length, "骨骼绑定矩阵数量不足");
  }

  let triangles = 0, vertices = 0, attributeValues = 0;
  const meshes = entries(doc.meshes, 256, "网格").map(mesh => {
    let count = 0, rigged = true, morphs: number | undefined;
    for (const primitive of entries(mesh.primitives, 256, "网格部件")) {
      requireRig(primitive.mode === undefined || primitive.mode === 4, "请将角色模型转换为三角形网格");
      if (primitive.material !== undefined) index(primitive.material, materials.length, "材质编号");
      const attrs = primitive.attributes;
      requireRig(isEntry(attrs), "GLB 缺少网格属性");
      const position = attribute(attrs.POSITION, 3, [5126]);
      vertices += position.count;
      requireRig(vertices <= 900000, "角色顶点总数超过 90 万");
      const indices = primitive.indices === undefined ? undefined : attribute(primitive.indices, 1, [5121, 5123, 5125]);
      const size = indices?.count ?? position.count;
      count += size / 3;
      triangles += size / 3;
      requireRig(size % 3 === 0 && triangles <= 300000, "角色必须使用三角面且合计不超过 30 万面");
      if (indices) for (let i = 0; i < indices.count; i++) {
        requireRig(indices.read(i) < position.count, "角色网格索引越界");
      }
      rigged &&= attrs.JOINTS_0 !== undefined && attrs.WEIGHTS_0 !== undefined;
      for (const [name, id] of Object.entries(attrs)) {
        attributeValues += position.count;
        requireRig(attributeValues <= 12000000, "角色网格属性总量过大");
        requireRig(attribute(id).count === position.count, "网格属性与顶点数量不符");
        if (name.startsWith("JOINTS_")) {
          const group = attribute(id, 4, [5121, 5123]);
          const weights = attribute(attrs[name.replace("JOINTS_", "WEIGHTS_")], 4, [5121, 5123, 5126]);
          requireRig(!group.normalized && weights.normalized === (weights.type !== 5126), "骨骼索引或蒙皮权重的归一化设置错误");
          for (let i = 0; i < group.count; i++) for (let j = 0; j < 4; j++) {
            requireRig(group.read(i, j) < joints.length, "网格引用了无效的骨骼");
            if (weights.type === 5126) {
              const weight = weights.read(i, j);
              requireRig(weight >= 0 && weight <= 1.00001, "角色的骨骼权重超出范围");
            }
          }
        }
      }
      const targets = entries(primitive.targets, 64, "形态键", 0);
      morphs ??= targets.length;
      requireRig(targets.length === morphs, "网格形态键数量不一致");
      for (const target of targets) for (const id of Object.values(target)) {
        attributeValues += position.count;
        requireRig(attributeValues <= 12000000, "角色形态键总量过大");
        requireRig(attribute(id, 3, [5126]).count === position.count, "形态键与顶点数量不符");
      }
    }
    return { count, rigged, morphs: morphs ?? 0 };
  });
  let bound = false, instances = 0;
  for (const node of nodes) {
    if (node.mesh === undefined && node.skin === undefined) continue;
    const mesh = meshes[index(node.mesh, meshes.length, "节点网格")];
    instances += mesh.count;
    requireRig(instances <= 300000, "角色网格实例合计不能超过 30 万三角面");
    if (node.skin !== undefined) {
      requireRig(node.skin === 0 && mesh.rigged, "角色缺少有效的骨骼或蒙皮权重");
      bound = true;
    }
  }
  requireRig(bound, "请导入已绑定人形骨架的角色 GLB");
  let samples = 0, keys = 0;
  for (const animation of entries(doc.animations, 128, "动画", 0)) {
    const tracks = entries(animation.samplers, 4096, "动画采样器").map(track => {
      const input = attribute(track.input, 1, [5126]);
      const output = attribute(track.output, undefined, [5126]);
      samples += input.count;
      requireRig(samples <= 3000000, "角色内嵌动画采样过多");
      const interpolation = track.interpolation ?? "LINEAR";
      requireRig(interpolation === "STEP" || interpolation === "LINEAR" || interpolation === "CUBICSPLINE", "角色动画插值方式无效");
      let time = -1;
      for (let i = 0; i < input.count; i++) {
        const next = input.read(i);
        requireRig(next >= 0 && next > time, "角色动画时间必须递增");
        time = next;
      }
      return { count: input.count * (interpolation === "CUBICSPLINE" ? 3 : 1), output };
    });
    for (const channel of entries(animation.channels, 4096, "动画通道")) {
      const { count, output } = tracks[index(channel.sampler, tracks.length, "动画采样器")];
      keys += output.count;
      requireRig(keys <= 3000000, "角色内嵌动画关键帧过多");
      requireRig(isEntry(channel.target), "角色动画缺少目标");
      const node = nodes[nodeId(channel.target.node)];
      const path = channel.target.path;
      const width = path === "rotation" ? 4 : path === "translation" || path === "scale" ? 3 : path === "weights" ? 1 : 0;
      const factor = path === "weights" ? meshes[index(node.mesh, meshes.length, "动画网格")].morphs : 1;
      requireRig(output.width === width && output.count === count * factor, "角色动画轨道与关键帧不匹配");
    }
  }
  return mapBones(nodes, joints, ancestors);
}
