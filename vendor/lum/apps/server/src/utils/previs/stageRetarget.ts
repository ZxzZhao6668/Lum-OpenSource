// The server copies a verified self-contained GLB into the frozen job directory.
export default String.raw`
rig_tracks = []
def stage_rig(root, value, material, digest):
    names = job['rigBones'][digest]
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=os.path.join(out,digest+'.glb'),import_pack_images=True)
    imported = [obj for obj in bpy.data.objects if obj not in old]
    skeletons = [obj for obj in imported if obj.type=='ARMATURE']
    if len(skeletons)!=1 or not any(obj.type=='MESH' for obj in imported):
        raise ValueError('需要一个包含蒙皮网格的完整人形骨架')
    arm = skeletons[0]
    bones = arm.data.bones
    if any(name not in bones for name in names.values()):
        raise ValueError('导入骨骼名称与角色绑定不匹配，请检查 GLB 的骨骼名称')
    # Keep rest transforms, never play the imported animation over the shot.
    for obj in imported:
        obj.animation_data_clear()
        if obj.type == 'MESH':
            if obj.data.shape_keys: obj.data.shape_keys.animation_data_clear()
            if profile=='detail':
                clay=configure_material(bpy.data.materials.new('ActorClay'),rgb('#e4e2dc'),1,.7)
                obj.data.materials.clear()
                obj.data.materials.append(clay)
        if obj.type in ('LIGHT','CAMERA'): obj.hide_render=True
    for pb in arm.pose.bones: pb.matrix_basis=Matrix.Identity(4)
    bpy.context.view_layer.update()
    world=arm.matrix_world.copy()
    def head(j): return world @ bones[names[j]].head_local
    up=(head('head')-head('hips')).normalized()
    left=head('leftHip')-head('rightHip')
    if left.length < 1e-6: left=head('leftShoulder')-head('rightShoulder')
    forward=left.cross(up).normalized()
    left=up.cross(forward).normalized()
    if not forward.length or not left.length: raise ValueError('角色骨架的胯部或脊椎坐标无效')
    basis=Matrix((left,up,forward))
    length=sum((head(side+'Hip')-head(side+'Knee')).length+(head(side+'Knee')-head(side+'Ankle')).length for side in ('left','right'))*.5
    if length<1e-6: raise ValueError('人物腿部骨骼长度无效')
    scale=.81/length
    offset=Vector((0,.95,0))-basis @ head('hips')*scale
    carrier=empty('Character rig',root,offset)
    carrier.rotation_quaternion=basis.to_quaternion()
    carrier.scale=(scale,scale,scale)
    for obj in imported:
        if obj.parent is None:
            obj.parent=carrier
    # The 16 driving joints use Lum's original Y-up space. Compensate arbitrary
    # bone roll, T/A poses and the local axes of each imported skeleton.
    parts={}
    targets=[]
    for joint,name in names.items():
        control=empty('Drive '+joint,root)
        if joint in value.get('pose',{}): control.rotation_quaternion=quat(value['pose'][joint])
        parts[joint]=control
        rotation=(basis.to_quaternion() @ world.to_quaternion() @ bones[name].matrix_local.to_quaternion()).normalized()
        segment=next((item for item in ('Shoulder','Elbow','Wrist','Hip','Knee','Ankle') if joint.endswith(item)),None)
        base=Quaternion()
        aligned=Quaternion()
        if segment:
            side=joint[:-len(segment)]
            upper,lower,end=('Shoulder','Elbow','Wrist') if segment in ('Shoulder','Elbow','Wrist') else ('Hip','Knee','Ankle')
            def neutral(a,b):
                vector=basis @ (head(side+b)-head(side+a))
                if vector.length<1e-6: raise ValueError('手臂或腿部关节重合，请检查绑定')
                return vector.rotation_difference(Vector((0,-1,0)))
            first=neutral(upper,lower)
            second=neutral(lower,end)
            base=Quaternion() if segment==upper else first if segment==lower else second
            aligned=first if segment==upper else second
        pb=arm.pose.bones[name]
        pb.rotation_mode='QUATERNION'
        targets.append((control,pb,(base @ rotation).inverted(),aligned @ rotation))
    for side in ('left','right'):
        parts[side+'WristAnchor']=empty(side+'Grip',root)
    rig_tracks.append((arm,root,parts,names,targets))
    return parts

def update_rigs(frame):
    if not rig_tracks: return
    for arm,root,parts,names,targets in rig_tracks:
        for control,pb,pre,post in targets:
            rotation=pre @ control.rotation_quaternion @ post
            if rotation.dot(pb.rotation_quaternion)<0: rotation.negate()
            pb.rotation_quaternion=rotation
            pb.keyframe_insert('rotation_quaternion',frame=frame)
    bpy.context.view_layer.update()
    for arm,root,parts,names,targets in rig_tracks:
        transform=root.matrix_world.inverted_safe() @ arm.matrix_world
        for side in ('left','right'):
            grip=parts[side+'WristAnchor']
            grip.location=transform @ arm.pose.bones[names[side+'Wrist']].head
            q=Quaternion()
            for part in ('hips','spine',side+'Shoulder',side+'Elbow',side+'Wrist'):
                q=q @ parts[part].rotation_quaternion
            grip.rotation_quaternion=q
            grip.keyframe_insert('location',frame=frame)
            grip.keyframe_insert('rotation_quaternion',frame=frame)
`;
