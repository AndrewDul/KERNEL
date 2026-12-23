"""Edytowalny plik .blend: siatki trzech wariantów, szkielet z kontrolkami IK/FK i wszystkie ruchy jako akcje."""
import math
import os
import bpy
import numpy as np
from mathutils import Matrix, Quaternion, Vector
import stage
from acting import FPS, tracks
from motion import matrix

Z = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)      # układ gry -> Blender
CHAINS = {'Hand': ('UpperArm', 'Wrist', (0, .35, 0)), 'Foot': ('Thigh', 'Ankle', (0, -.35, 0))}


def write_blend(body, module, reel, folder):
    size = 4096
    body.pack(size, 10)
    if hasattr(module, 'pictures'):
        module.pictures(body, folder)
    files = {(k, size): os.path.join(folder, f'{body.name}_{k}_{size}.png') for k in ('color', 'orm', 'normal')}
    stage.reset()
    s = bpy.context.scene
    s.render.fps = FPS
    rig = _armature(body)
    materials = {'Body': stage.body_material(files, size)}
    for name, g in body.extra.items():
        materials[name] = stage.extra_material(name, g)
    order = list(body.bones)
    for lod in range(3):
        box = bpy.data.collections.new(f'{body.name}_LOD{lod}')
        s.collection.children.link(box)
        for (group, key), m in body.mesh(lod).items():
            o = stage.blender_mesh(f'{body.name}_{group or "Body"}_{key}_LOD{lod}', m)
            o.data.materials.append(materials[key])
            s.collection.objects.unlink(o)
            box.objects.link(o)
            groups = [o.vertex_groups.new(name=b) for b in order]
            for corner in range(4):
                for j in np.unique(m['j'][:, corner]):
                    mine = (m['j'][:, corner] == j) & (m['w'][:, corner] > 0)
                    for w in np.unique(np.round(m['w'][mine, corner], 2)):
                        pick = np.nonzero(mine & (np.round(m['w'][:, corner], 2) == w))[0]
                        groups[j].add(pick.tolist(), float(w), 'ADD')
            o.parent = rig
            o.modifiers.new('Rig', 'ARMATURE').object = rig
        if lod:
            bpy.context.view_layer.layer_collection.children[box.name].exclude = True
    _actions(body, reel, rig)
    path = os.path.join(stage.ROOT, f'{body.name}.blend')
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, relative_remap=True)
    print(path, round(os.path.getsize(path) / 1e6, 1), 'MB', len(bpy.data.actions), 'akcji', flush=True)


def _armature(body):
    data = bpy.data.armatures.new(f'{body.name}_Rig')
    rig = bpy.data.objects.new(f'{body.name}_Rig', data)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    children = {}
    for name, bone in body.bones.items():
        children.setdefault(bone.parent, []).append(name)
    for name, bone in body.bones.items():
        e = data.edit_bones.new(name)
        head = Z @ bone.at
        reach = [Z @ body.bones[c].at for c in children.get(name, []) if np.linalg.norm(body.bones[c].at - bone.at) > .008]
        tail = max(reach, key=lambda p: np.linalg.norm(p - head)) if len(reach) == 1 or (reach and name in ('COG', 'Pelvis', 'Spine', 'Torso', 'Neck')) else head + Z @ np.array([0, .03, 0])
        e.head, e.tail = Vector(head), Vector(tail)
        if bone.parent:
            e.parent = data.edit_bones[bone.parent]
        e.use_deform = 'Socket' not in name
    for end, (first, last, pole) in CHAINS.items():
        for k in 'LR':
            at = Z @ body.bones[f'{last}_{k}'].at
            c = data.edit_bones.new(f'CTRL_{end}_{k}')
            c.head, c.tail, c.use_deform = Vector(at), Vector(at + [0, 0, .06]), False
            mid = Z @ body.bones[('Elbow_' if end == 'Hand' else 'Knee_') + k].at + np.array(pole)
            p = data.edit_bones.new(f'CTRL_Pole_{end}_{k}')
            p.head, p.tail, p.use_deform = Vector(mid), Vector(mid + [0, 0, .04]), False
            c.parent = p.parent = data.edit_bones['Root']
    bpy.ops.object.mode_set(mode='POSE')
    group = data.collections.new('Kontrolki IK')
    sockets = data.collections.new('Punkty mocowania')
    for name in data.bones.keys():
        if name.startswith('CTRL'):
            group.assign(data.bones[name])
        if 'Socket' in name:
            sockets.assign(data.bones[name])
    for end, (first, last, _) in CHAINS.items():
        for k in 'LR':
            # Suwak 0 = FK (gotowe akcje), 1 = IK (nowe ujęcia). Przed eksportem ruch się wypieka.
            key = f'IK_{end}_{k}'
            rig[key] = 0.0
            rig.id_properties_ui(key).update(min=0.0, max=1.0, description='0 = FK, 1 = IK')
            holder = rig.pose.bones[('Forearm_' if end == 'Hand' else 'LowerLeg_') + k]
            ik = holder.constraints.new('IK')
            ik.target = ik.pole_target = rig
            ik.subtarget, ik.pole_subtarget = f'CTRL_{end}_{k}', f'CTRL_Pole_{end}_{k}'
            ik.chain_count = 3
            ik.influence = 0
            curve = ik.driver_add('influence').driver
            v = curve.variables.new()
            v.name = 'x'
            v.targets[0].id = rig
            v.targets[0].data_path = f'["{key}"]'
            curve.expression = 'x'
    data.display_type = 'STICK'
    rig.show_in_front = True
    bpy.ops.object.mode_set(mode='OBJECT')
    _ = (Matrix, math)
    return rig


def _actions(body, reel, rig):
    rest = {b.name: np.array(b.matrix_local.to_3x3()) for b in rig.data.bones}
    rig.animation_data_create()
    for p in rig.pose.bones:
        p.rotation_mode = 'QUATERNION'
    slot_owner = rig
    for name, (_, loop, _, _) in reel.clips.items():
        sampled, meta = reel.sample(body, name)
        action = bpy.data.actions.new(name)
        action.use_fake_user = True
        action.use_cyclic = loop
        rig.animation_data.action = action
        slot = action.slots.new(slot_owner.id_type, 'Rig')
        rig.animation_data.action_slot = slot
        strip = action.layers.new('Ruch').strips.new(type='KEYFRAME')
        bag = strip.channelbag(slot, ensure=True)
        n = sampled.n
        frames = np.arange(n, dtype=float)
        for (bone, path), values in tracks(sampled).items():
            B = rest[bone]
            if path == 'rotation':
                m = np.einsum('ij,njk,kl->nil', B.T @ Z, matrix(values), Z.T @ B)
                values = np.array([tuple(Matrix(x.tolist()).to_quaternion()) for x in m])
                for i in range(1, n):
                    if values[i] @ values[i - 1] < 0:
                        values[i] *= -1
                channel = 'rotation_quaternion'
            elif path == 'translation':
                parent = sampled.parent[bone]
                delta = values - (sampled.rest[bone] - (sampled.rest[parent] if parent else 0))
                values, channel = delta @ (B.T @ Z).T, 'location'
            else:
                axes = np.abs(B.T @ Z)
                values, channel = values @ axes.T, 'scale'
            for i in range(values.shape[1]):
                curve = bag.fcurves.new(f'pose.bones["{bone}"].{channel}', index=i)
                curve.keyframe_points.add(n)
                curve.keyframe_points.foreach_set('co', np.stack([frames, values[:, i]], 1).reshape(-1))
                curve.update()
        for t, marker in meta.get('markers', ()):
            action.pose_markers.new(marker).frame = int(round(t * FPS))
    first = next(iter(reel.clips))
    rig.animation_data.action = bpy.data.actions[first]
    rig.animation_data.action_slot = bpy.data.actions[first].slots[0]
    _ = Quaternion
