// Runs inside the Blender job after the scene and camera have been built.
export default String.raw`
import random

_cine = {}

def _cine_lights(rig, radius, back, right, indoor):
    lights = doc['sceneConfig']['lights']
    active = [item for item in lights if item['intensity'] > 0 and item['color'] != '#000000']
    if lights and not active:
        return
    direct = [item for item in active if item['type'] not in ('ambient','hemisphere')]
    main = max(direct or active, key=lambda item: item['intensity'], default=None)
    evening = studio.get('lighting') == 'evening'
    soft = studio.get('lighting') == 'soft' or profile == 'detail'
    key = Vector(rgb(main['color'] if main else '#fff1d8'))
    level = min(1.0, main['intensity'] if main else 1.0) / (1 + .45 * max(0,len(direct)-1))
    side = -1
    if main and 'position' in main:
        origin = vec(main['position'])
        target = vec(main['target']) if 'target' in main else rig.location
        side = 1 if (origin-target).dot(right) >= 0 else -1
    up = Vector((0,1,0))
    reach = radius * (.58 if indoor else 1)

    def area(name, offset, tint, width, strength):
        data = bpy.data.lights.new(name, 'AREA')
        data.shape = 'DISK'
        soft_shadow(data)
        data.size = reach * width * (1.25 if soft else 1)
        data.energy = level * strength * reach**2
        data.color = tint
        lamp = bpy.data.objects.new(name, data)
        scene.collection.objects.link(lamp)
        lamp.parent = rig
        lamp.location = offset * reach
        lamp.rotation_euler = (-offset).to_track_quat('-Z','Y').to_euler()

    # Keep the key on the user's side. A second softbox separates the far contour.
    area('Lum bounce', right * side * .84 + back * .85 + up * .65,
         key.lerp(Vector(rgb('#ffdeb7' if evening else '#fff4e5')), .25), 1.36, 5 if indoor or not direct else 2.4)
    area('Lum rim', -right * side * .62 - back * .98 + up * .77,
         key.lerp(Vector(rgb('#ffbd84' if evening else '#c5defd')), .70), .86, 5.8 if soft else 8.5)

def _cine_mist(radius, distance, indoor):
    # One camera-only shader shared by opaque surfaces. No volume grid or extra
    # light bounces. Surface distance preserves foreground contrast and the sky.
    group = bpy.data.node_groups.new('Lum distance mist', 'ShaderNodeTree')
    group.interface.new_socket(name='Surface', in_out='INPUT', socket_type='NodeSocketShader')
    group.interface.new_socket(name='Result', in_out='OUTPUT', socket_type='NodeSocketShader')
    node, link = group.nodes.new, group.links.new
    offset = node('ShaderNodeVectorMath')
    offset.operation = 'ADD'
    position = node('ShaderNodeNewGeometry').outputs['Position']
    link(position, offset.inputs[0])
    _cine['mistOffset'] = offset.inputs[1]
    noise = node('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 1.25 / max(2,radius)
    noise.inputs['Detail'].default_value = 2
    link(offset.outputs[0], noise.inputs['Vector'])
    depth = node('ShaderNodeMapRange')
    depth.clamp = True
    depth.interpolation_type = 'SMOOTHSTEP'
    depth.inputs['From Min'].default_value = max(1.5, .28 * distance)
    depth.inputs['From Max'].default_value = max(8 if indoor else 18, 2.65 * distance)
    depth.inputs['To Max'].default_value = .16 if indoor else .36
    link(node('ShaderNodeCameraData').outputs['View Distance'], depth.inputs['Value'])
    # A low-lying veil follows world height. High balconies keep more contrast.
    xyz = node('ShaderNodeSeparateXYZ')
    link(position, xyz.inputs[0])
    height = node('ShaderNodeMapRange')
    height.clamp = True
    height.inputs['From Min'].default_value = .2
    height.inputs['From Max'].default_value = max(4, radius * 1.6)
    height.inputs['To Min'].default_value = 1
    height.inputs['To Max'].default_value = .56
    link(xyz.outputs['Z'], height.inputs['Value'])
    variation = node('ShaderNodeMapRange')
    variation.inputs['To Min'].default_value = .68
    link(noise.outputs['Fac'], variation.inputs['Value'])
    density = depth.outputs[0]
    for factor in (height.outputs[0], variation.outputs[0], node('ShaderNodeLightPath').outputs['Is Camera Ray']):
        multiply = node('ShaderNodeMath')
        multiply.operation = 'MULTIPLY'
        link(density, multiply.inputs[0])
        link(factor, multiply.inputs[1])
        density = multiply.outputs[0]
    air = node('ShaderNodeEmission')
    sky = Vector(rgb(doc['sceneConfig']['scene']['background']))
    tint = Vector(rgb('#f6d3b6' if studio.get('lighting') == 'evening' else '#c7d9eb'))
    air.inputs['Color'].default_value = (*sky.lerp(tint, .24), 1)
    mix = node('ShaderNodeMixShader')
    link(density, mix.inputs[0])
    link(node('NodeGroupInput').outputs[0], mix.inputs[1])
    link(air.outputs[0], mix.inputs[2])
    link(mix.outputs[0], node('NodeGroupOutput').inputs[0])
    for material in bpy.data.materials:
        tree = material.node_tree
        if not tree or not material.users or material.diffuse_color[3] < .999:
            continue
        output = next((n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output), None)
        if not output or not output.inputs['Surface'].is_linked:
            continue
        surface = output.inputs['Surface']
        source = surface.links[0].from_socket
        haze = tree.nodes.new('ShaderNodeGroup')
        haze.node_tree = group
        haze.location = (output.location.x, output.location.y)
        output.location.x += 200
        tree.links.new(source, haze.inputs[0])
        tree.links.new(haze.outputs[0], surface)

def _cine_dust(rig, radius, distance, back, right):
    # Fixed seeds and three mesh batches keep dust in scene space during a dolly.
    rng = random.Random(8291)
    material = configure_material(bpy.data.materials.new('Lum pollen'), rgb('#f3dfbc'), 1, .8, 0)
    facets = [(0,2,4),(2,1,4),(1,3,4),(3,0,4),(2,0,5),(1,2,5),(3,1,5),(0,3,5)]
    up = back.cross(right).normalized()
    aspect = scene.render.resolution_x / scene.render.resolution_y
    for layer in range(3):
        vertices, faces = [], []
        for i in range(40 if profile == 'cinema' else 24):
            center = back * (distance * rng.uniform(-.55,.58))
            center += right * (radius * rng.uniform(-1.32,1.32) * aspect)
            center += up * (radius * rng.uniform(-1.3,1.3))
            r = radius * rng.uniform(.00055,.002)
            start = len(vertices)
            vertices.extend(center + Vector(delta) for delta in ((r,0,0),(-r,0,0),(0,r,0),(0,-r,0),(0,0,r),(0,0,-r)))
            faces.extend(tuple(start + j for j in face) for face in facets)
        dust = mesh('Lum suspended dust', vertices, faces, rig, material)
        dust.visible_shadow = False
        _cine['dust'].append(dust)

def setup_cinema():
    if profile not in ('detail', 'cinema'):
        return
    view = plan['cameraFrames'][0]['view']
    target = vec(view['controls']['target'])
    back = vec(view['camera']['position']) - target
    distance = max(.1, back.length)
    back = back.normalized() if back.length > .001 else Vector((0,0,1))
    right = Vector((0,1,0)).cross(back)
    right = right.normalized() if right.length > .001 else Vector((1,0,0))
    radius = min(60, max(.08, distance * math.tan(math.radians(view['camera']['fov']) / 2)))
    # Stage transforms are Y-up under axis. Only the ray cast and shader
    # coordinates use Blender's Z-up world space.
    bpy.context.view_layer.update()
    start = axis.matrix_world @ (target + back * (.18 * distance))
    indoor = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), start, Vector((0,0,1)), distance=radius * 1.8)[0]
    rig = empty('Lum cinema', axis, target)
    _cine.update(rig=rig, radius=radius, dust=[])
    _cine_lights(rig, radius, back, right, indoor)
    if atmosphere in ('mist', 'both'):
        _cine_mist(radius, distance, indoor)
    if atmosphere in ('dust', 'both'):
        _cine_dust(rig, radius, distance, back, right)
    dof = cam.data.dof
    dof.use_dof = aperture > 0
    if dof.use_dof:
        dof.aperture_fstop = max(1.4, min(16, aperture))
        dof.aperture_blades = 8

def update_cinema(seconds, frame, focusDistance, isCut):
    if not _cine:
        return
    if cam.data.dof.use_dof:
        cam.data.dof.focus_distance = max(cam.data.clip_start, min(cam.data.clip_end, focusDistance))
        cam.data.keyframe_insert(data_path='dof.focus_distance', frame=frame)
    radius = _cine['radius']
    if isCut or frame == 1:
        rig = _cine['rig']
        target = cam.location + cam.rotation_quaternion @ Vector((0,0,-focusDistance))
        if (target - rig.location).length > radius * 1.5:
            if frame > 1:
                rig.keyframe_insert('location', frame=frame-1)
            rig.location = target
        rig.keyframe_insert('location', frame=frame)
    if wind <= 0:
        return
    drift = seconds * wind
    if 'mistOffset' in _cine:
        offset = _cine['mistOffset']
        offset.default_value = (-.085 * radius * drift, .025 * radius * drift, 0)
        offset.keyframe_insert(data_path='default_value', frame=frame)
    for i, dust in enumerate(_cine['dust']):
        phase = drift * (.24 + .073*i) + 2*pi*i/3
        dust.location = radius * Vector((.44*sin(phase), .08*sin(1.63*phase), .13*cos(phase)))
        dust.keyframe_insert('location', frame=frame)
`;
