"""Blender: okluzja, materiały, światła i rendery kontrolne."""
import math
import os
import bpy
import numpy as np
from mathutils import Vector
from body import skin

ROOT = r'D:\Code\Games\KERNEL_3D_zrodla\postacie'
GAME = r'D:\Code\Games\KERNEL_3D\public\assets\models'


def zup(p):
    return np.stack([p[..., 0], -p[..., 2], p[..., 1]], -1)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return engine(bpy.context.scene)


def engine(s):
    """Silnik rysujący. Domyślnie Cycles na procesorze, tak jak powstały gotowe postacie."""
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    if os.environ.get('SZYBKO') == '1':
        # Podgląd ruchu: silnik rysujący jak gra, kilka sekund na arkusz.
        s.render.engine = 'BLENDER_EEVEE'
    elif os.environ.get('KARTA') == '1':
        # Karta graficzna liczy podglądy wielokrotnie szybciej, ale ma tylko 4 GB pamięci.
        p = bpy.context.preferences.addons['cycles'].preferences
        p.compute_device_type = 'OPTIX'
        p.get_devices()
        for d in p.devices:
            d.use = d.type == 'OPTIX'
        s.cycles.device = 'GPU'
    s.render.threads_mode = 'FIXED'
    s.render.threads = 12
    return s


def blender_mesh(name, m, p=None, n=None):
    p = m['p'] if p is None else p
    n = m['n'] if n is None else n
    mesh = bpy.data.meshes.new(name)
    faces = m['f']
    mesh.vertices.add(len(p))
    mesh.vertices.foreach_set('co', zup(p).astype('f4').reshape(-1))
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index', faces.reshape(-1).astype('i4'))
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start', np.arange(0, faces.size, 3, dtype='i4'))
    uv = mesh.uv_layers.new(name='UVMap')
    coords = m['uv'][faces.reshape(-1)].copy()
    coords[:, 1] = 1 - coords[:, 1]
    uv.data.foreach_set('uv', coords.astype('f4').reshape(-1))
    mesh.update(calc_edges=True)
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), bool))
    mesh.normals_split_custom_set_from_vertices(zup(n).astype('f4').tolist())
    mesh.update()
    item = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(item)
    return item


def bake_ao(body, size=2048, samples=48, distance=.07):
    s = reset()
    seen = set()
    first = set()
    for part in body.parts:
        if part.chart not in seen and part.material not in body.extra and 0 in part.lods:
            seen.add(part.chart)
            first.add(part.name)
    image = bpy.data.images.new('ao', size, size, float_buffer=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(np.ones(size * size * 4, 'f4'))
    mat = bpy.data.materials.new('ao')
    mat.use_nodes = True
    node = mat.node_tree.nodes.new('ShaderNodeTexImage')
    node.image = image
    mat.node_tree.nodes.active = node
    target = None
    for wanted in (True, False):
        for key, m in body.mesh(0, lambda q: (q.name in first) == wanted and not q.group).items():
            p, n = skin(body, m, body.ao_pose)
            o = blender_mesh('ao' + str(wanted), m, p, n)
            o.data.materials.append(mat)
            if wanted:
                target = o
    # Rekwizyty mają własną okluzję, więc stoją daleko od siebie i od postaci.
    objects = [target]
    for i, group in enumerate(sorted({q.group for q in body.parts if q.group})):
        for wanted in (True, False):
            for key, m in body.mesh(0, lambda q: q.group == group and (q.name in first) == wanted).items():
                p, n = skin(body, m, body.ao_pose)
                o = blender_mesh('ao', m, p + np.array([5. + 3 * i, 0, 0]), n)
                o.data.materials.append(mat)
                if key[1] == 'Body' and wanted:
                    objects.append(o)
    s.cycles.samples = samples
    w = bpy.data.worlds.new('w')
    s.world = w
    w.light_settings.distance = distance
    s.render.bake.margin = 8
    s.render.bake.use_clear = False
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.bake(type='AO')
    data = np.zeros(size * size * 4, 'f4')
    image.pixels.foreach_get(data)
    return data.reshape(size, size, 4)[::-1, :, 0].copy()


def texture_node(tree, path, data=False):
    node = tree.nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(path, check_existing=True)
    if data:
        node.image.colorspace_settings.name = 'Non-Color'
    return node


def body_material(files, size):
    m = bpy.data.materials.new('Body')
    m.use_nodes = True
    t = m.node_tree
    b = t.nodes['Principled BSDF']
    color = texture_node(t, files['color', size])
    orm = texture_node(t, files['orm', size], True)
    normal = texture_node(t, files['normal', size], True)
    split = t.nodes.new('ShaderNodeSeparateColor')
    t.links.new(orm.outputs[0], split.inputs[0])
    # Okluzja przyciemnia tylko światło rozproszone; w Cycles wystarczy lekka domieszka.
    t.links.new(color.outputs[0], b.inputs['Base Color'])
    t.links.new(split.outputs['Green'], b.inputs['Roughness'])
    t.links.new(split.outputs['Blue'], b.inputs['Metallic'])
    bump = t.nodes.new('ShaderNodeNormalMap')
    t.links.new(normal.outputs[0], bump.inputs['Color'])
    t.links.new(bump.outputs[0], b.inputs['Normal'])
    return m


def extra_material(name, g, folder=''):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    b = t.nodes['Principled BSDF']
    pbr = g.get('pbrMetallicRoughness', {})
    c = pbr.get('baseColorFactor', [1, 1, 1, 1])
    b.inputs['Base Color'].default_value = c
    b.inputs['Metallic'].default_value = pbr.get('metallicFactor', 1)
    b.inputs['Roughness'].default_value = pbr.get('roughnessFactor', 1)
    e = g.get('emissiveFactor', [0, 0, 0])
    power = g.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1)
    b.inputs['Emission Color'].default_value = (*e, 1)
    b.inputs['Emission Strength'].default_value = power if max(e) > 0 else 0
    if '_emission' in g:
        tex = texture_node(t, g['_emission'])
        t.links.new(tex.outputs[0], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = power * max(e)
    if g.get('alphaMode') == 'BLEND':
        # Szkło: odbicia zostają, a środek jest prawie przezroczysty.
        b.inputs['Transmission Weight'].default_value = 0
        clear = t.nodes.new('ShaderNodeBsdfTransparent')
        gloss = t.nodes.new('ShaderNodeBsdfGlossy')
        gloss.inputs['Roughness'].default_value = pbr.get('roughnessFactor', .05)
        fresnel = t.nodes.new('ShaderNodeFresnel')
        fresnel.inputs[0].default_value = 1.5
        mix = t.nodes.new('ShaderNodeMixShader')
        t.links.new(fresnel.outputs[0], mix.inputs[0])
        t.links.new(clear.outputs[0], mix.inputs[1])
        t.links.new(gloss.outputs[0], mix.inputs[2])
        t.links.new(mix.outputs[0], t.nodes['Material Output'].inputs[0])
    return m


def lights(kind='studio', scale=1.0):
    s = bpy.context.scene
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    back = w.node_tree.nodes['Background']

    def area(at, energy, size, color, aim=(0, 0, .5)):
        light = bpy.data.lights.new('światło', 'AREA')
        light.energy, light.size, light.color = energy * scale ** 2, size * scale, color
        o = bpy.data.objects.new('światło', light)
        s.collection.objects.link(o)
        o.location = Vector(at) * scale
        o.rotation_euler = (Vector(aim) * scale - o.location).to_track_quat('-Z', 'Y').to_euler()
    if kind == 'studio':
        back.inputs[0].default_value, back.inputs[1].default_value = (.35, .4, .5, 1), .5
        area((-1.5, -2, 2.2), 62, 1.2, (1, .95, .88))
        area((2, -.5, 1.2), 26, 1, (.7, .8, 1))
        area((.5, 2, 2), 52, 1, (.8, .85, 1))
        floor = (.12, .13, .17, 1)
    else:       # jak na grafikach referencyjnych: niebieska głębia, fiolet z lewej, ciepło z przodu
        back.inputs[0].default_value, back.inputs[1].default_value = (.02, .05, .3, 1), .55
        area((-1.2, -2.2, 1.9), 48, .9, (1, .86, .72))
        area((-2.2, .2, .9), 60, .8, (.55, .25, 1))
        area((1.8, 1.4, 1.6), 55, .8, (.2, .55, 1))
        floor = (.02, .035, .16, 1)
    bpy.ops.mesh.primitive_plane_add(size=60)
    m = bpy.data.materials.new('podłoga')
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value, b.inputs['Roughness'].default_value = floor, .3
    bpy.context.object.data.materials.append(m)


def camera(at, target, lens=85, ortho=None):
    s = bpy.context.scene
    c = bpy.data.cameras.new('kamera')
    o = bpy.data.objects.new('kamera', c)
    s.collection.objects.link(o)
    s.camera = o
    c.lens = lens
    c.clip_start = .01
    if ortho:
        c.type, c.ortho_scale = 'ORTHO', ortho
    o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat('-Z', 'Y').to_euler()
    return o


def shoot(path, size=(900, 900), samples=32):
    s = bpy.context.scene
    s.cycles.samples = s.eevee.taa_render_samples = samples
    s.cycles.use_denoising = True
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.render.image_settings.file_format = 'JPEG' if path.endswith('jpg') else 'PNG'
    s.render.image_settings.quality = 92
    s.render.filepath = os.path.abspath(path)
    bpy.ops.render.render(write_still=True)


def place(body, files, size, pose=None, lod=0, offset=(0, 0, 0), only=None, turn=0.0, cache=None):
    """Stawia pozowaną postać jako zwykłe siatki. `offset` w układzie gry."""
    made = []
    materials = {} if cache is None else cache
    if not materials:
        materials['Body'] = body_material(files, size)
        for name, g in body.extra.items():
            materials[name] = extra_material(name, g)
    a = math.radians(turn)
    m3 = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    for (group, key), m in body.mesh(lod, only).items():
        p, n = skin(body, m, pose or {})
        o = blender_mesh(f'{body.name}_{group}_{key}', m, p @ m3.T + np.array(offset), n @ m3.T)
        o.data.materials.append(materials[key])
        made.append(o)
    return made
