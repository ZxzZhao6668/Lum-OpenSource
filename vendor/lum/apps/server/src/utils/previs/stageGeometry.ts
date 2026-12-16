// The browser and server have validated both stored data and the expanded instance counts.
export default String.raw`
import hashlib
_stage_meshes = {}
_stage_materials = {}
_stage_links = 0

def clay_color(value):
    if profile == 'detail' and value.get('stageRole') != 'character':
        return '#e4e1da' if value.get('stageRole') == 'prop' else '#e9e7e1'
    if studio.get('clayEnvironment') and value.get('stageRole') == 'environment':
        return '#e5e3dd'

def stage_material(value, color, baked):
    finish = material_finish(value)
    opacity = value['material'].get('opacity',1)
    key = (color, finish, opacity, baked)
    if key in _stage_materials:
        return _stage_materials[key]
    mat = configure_material(bpy.data.materials.new('Stage surface'), color, opacity, *finish)
    if baked:
        tree = mat.node_tree
        shader = tree.nodes.get('Principled BSDF')
        node = tree.nodes.new('ShaderNodeVertexColor')
        node.layer_name = 'bakedAo'
        multiply = tree.nodes.new('ShaderNodeMixRGB')
        multiply.blend_type = 'MULTIPLY'
        multiply.inputs[0].default_value = 1
        multiply.inputs[1].default_value = (*color, 1)
        tree.links.new(node.outputs['Color'], multiply.inputs[2])
        tree.links.new(multiply.outputs[0], shader.inputs['Base Color'])
    _stage_materials[key] = mat
    return mat

def stage_matrices(part):
    matrices = part.get('instances')
    if not matrices:
        yield Matrix.Identity(4)
        return
    for i in range(0,len(matrices),12):
        yield Matrix((matrices[i:i+4],matrices[i+4:i+8],matrices[i+8:i+12],(0,0,0,1)))

def stage_geometry(value, parts):
    # A repeated house or lantern can have independent animation but one mesh datablock.
    clay = clay_color(value)
    digest = hashlib.sha256(json.dumps(parts,separators=(',',':')).encode('utf8')).digest()
    key = (digest, clay or value['material']['color'], value['material'].get('opacity',1), material_finish(value))
    if key in _stage_meshes:
        return _stage_meshes[key]
    vertices, faces, assignments, smoothing, materials, ao = [], [], [], [], [], []
    tint = rgb(value['material']['color'])
    baked = any('ao' in part for part in parts)
    slots = {}
    for part in parts:
        color = rgb(clay) if clay else tuple(x*y for x,y in zip(rgb(part['color']),tint))
        # AO baking looks up the original colour by face.material_index.
        slot = len(materials) if job.get('bake') else slots.setdefault(color,len(materials))
        if slot == len(materials):
            materials.append(stage_material(value,color,baked))
        pts, idx = part['positions'], part['indices']
        for transform in stage_matrices(part):
            offset = len(vertices)
            vertices.extend(transform @ Vector(pts[i:i+3]) for i in range(0,len(pts),3))
            mirrored = transform.to_3x3().determinant() < 0
            a,b = (2,1) if mirrored else (1,2)
            faces.extend((offset+idx[i],offset+idx[i+a],offset+idx[i+b]) for i in range(0,len(idx),3))
            assignments.extend([slot]*(len(idx)//3))
            smoothing.extend([part.get('smooth',False)]*(len(idx)//3))
            if baked:
                ao.extend(part['ao'] if 'ao' in part else [1]*(len(pts)//3))
    data = bpy.data.meshes.new(value.get('name','Stage mesh'))
    data.from_pydata(vertices, [], faces)
    for material in materials:
        data.materials.append(material)
    data.polygons.foreach_set('material_index',assignments)
    data.polygons.foreach_set('use_smooth',smoothing)
    if baked:
        attribute = data.color_attributes.new(name='bakedAo',type='FLOAT_COLOR',domain='POINT')
        for entry,factor in zip(attribute.data,ao):
            entry.color = (factor,factor,factor,1)
    data.update()
    _stage_meshes[key] = data
    return data

def stage_mesh(root, value, parts):
    global _stage_links
    def link(data, transform):
        obj = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(obj)
        obj.parent = root
        # Preserve shear from rotated children under non-uniformly scaled parents.
        obj.matrix_parent_inverse = transform

    merged = []
    for part in parts:
        count = len(part.get('instances',[])) // 12
        # ACT: cap individual Blender objects. Larger batches keep every copy in a
        # single mesh. Baking also needs one material slot per original part.
        if not job.get('bake') and count >= 3 and _stage_links + count <= 2048:
            transforms = list(stage_matrices(part))
            if all(matrix.to_3x3().determinant() > 0 for matrix in transforms):
                source = {k:v for k,v in part.items() if k!='instances'}
                data = stage_geometry(value,[source])
                for transform in transforms:
                    link(data, transform)
                _stage_links += count
                continue
        merged.append(part)
    if merged:
        link(stage_geometry(value,merged), Matrix.Identity(4))
`;
