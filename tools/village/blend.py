"""Edytowalne pliki .blend z gotowych modeli: budynki, przyroda i przedmioty, każdy model w swojej kolekcji.

    blender -b --factory-startup -P tools/village/blend.py -- <katalog modeli> <katalog tekstur z podkatalogami 2048 i liscie> <katalog wynikowy> [grupa]

Tekstury są podłączone z katalogu źródeł i nie kopiują się do pliku. Model po zmianach można
wyeksportować do GLB, ale gra czyta własny układ danych z mesh.py, więc trwałe zmiany
kształtu robi się w skryptach kit.py, houses.py, trees.py, props.py i structures.py.
"""
import sys
from pathlib import Path

import bpy
import mathutils
import numpy as np

UV_SPAN = 32
SOLID = ['plaster', 'brick', 'fieldstone', 'old_wood', 'painted_wood', 'clay', 'moss', 'metal', 'fabric',
         'limestone', 'rope', 'oak_bark', 'birch_bark', 'pine_bark', 'rock', 'end_grain']
NATURE = ('bez', 'brzoza', 'dab', 'glaz', 'grusza', 'grzyby', 'jablon', 'kamyki', 'klody', 'leszczyna', 'lipa', 'malina', 'olcha', 'paproc', 'pnacze',
          'pniak', 'pokrzywa', 'sosna', 'swierk', 'wierzba')


def group_of(name):
    return 'budynki' if name.startswith('dom_') else 'przyroda' if name.startswith(NATURE) else 'przedmioty'


def image(path, colour):
    im = bpy.data.images.load(str(path), check_existing=True)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    return im


def material(key, textures):
    """`key`: (warstwa, warstwa nałożona) albo nazwa materiału specjalnego."""
    name = key if isinstance(key, str) else 'świecące' if key[0] > 15 else SOLID[key[0]] + (f'+{SOLID[key[1]]}' if key[1] is not None else '')
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    out = nodes['Principled BSDF']
    tint = nodes.new('ShaderNodeVertexColor')
    tint.layer_name = 'Barwa'
    if name == 'szkło':
        out.inputs['Base Color'].default_value = (.03, .05, .06, 1)
        out.inputs['Roughness'].default_value = .08
        out.inputs['Alpha'].default_value = .55
        return m
    if name == 'świecące':
        links.new(tint.outputs['Color'], out.inputs['Base Color'])
        links.new(tint.outputs['Color'], out.inputs['Emission Color'])
        out.inputs['Emission Strength'].default_value = 3
        return m

    def picture(path, colour):
        n = nodes.new('ShaderNodeTexImage')
        n.image = image(path, colour)
        return n
    if name == 'liście':
        a = picture(textures / 'liscie/kolor_4096.webp', True)
        colour, alpha = a.outputs['Color'], a.outputs['Alpha']
        links.new(alpha, out.inputs['Alpha'])
        relief = picture(textures / 'liscie/relief_4096.webp', False).outputs['Color']
    else:
        def layer(i):
            return [picture(textures / f'2048/bryly_{SOLID[i]}_{k}.webp', k == 'barwa').outputs['Color'] for k in ('barwa', 'relief')]
        colour, relief = layer(key[0])
        if key[1] is not None:
            share = nodes.new('ShaderNodeAttribute')
            share.attribute_name = 'Udział'
            upper = layer(key[1])
            mixed = []
            for a, b in zip((colour, relief), upper):
                n = nodes.new('ShaderNodeMix')
                n.data_type = 'RGBA'
                links.new(share.outputs['Fac'], n.inputs[0])
                links.new(a, n.inputs[6]), links.new(b, n.inputs[7])
                mixed.append(n.outputs[2])
            colour, relief = mixed
    # Barwa wierzchołka: kwadrat podwojonej wartości, tak jak w shaderze gry.
    n = nodes.new('ShaderNodeMix')
    n.data_type, n.blend_type = 'RGBA', 'MULTIPLY'
    n.clamp_result = False
    n.inputs[0].default_value = 1
    links.new(colour, n.inputs[6]), links.new(tint.outputs['Color'], n.inputs[7])
    links.new(n.outputs[2], out.inputs['Base Color'])
    # Relief: nachylenie w R i G, chropowatość w B.
    split = nodes.new('ShaderNodeSeparateColor')
    links.new(relief, split.inputs[0])
    links.new(split.outputs[2], out.inputs['Roughness'])
    flat = nodes.new('ShaderNodeCombineColor')
    links.new(split.outputs[0], flat.inputs[0]), links.new(split.outputs[1], flat.inputs[1])
    flat.inputs[2].default_value = 1
    normal = nodes.new('ShaderNodeNormalMap')
    links.new(flat.outputs[0], normal.inputs['Color']), links.new(normal.outputs[0], out.inputs['Normal'])
    if key == (7, None):
        out.inputs['Metallic'].default_value = .55
    return m


def dress(o, textures):
    """Zamienia dane w układzie gry na zwykłe UV, barwy i materiały Blendera."""
    me = o.data
    kind = me.materials[0].name.split('.')[0] if me.materials else 'Solid'
    loops = len(me.loops)
    source = me.color_attributes[0]
    raw = np.empty(len(source.data) * 4, 'f4')
    source.data.foreach_get('color', raw)
    raw = raw.reshape(-1, 4)
    if source.domain == 'POINT':
        at = np.empty(loops, 'i4')
        me.loops.foreach_get('vertex_index', at)
        raw = raw[at]
    tint = me.color_attributes.new('Barwa', 'FLOAT_COLOR', 'CORNER')
    full = np.ones((loops, 4), 'f4')
    full[:, :3] = (raw[:, :3] * 2) ** 2
    tint.data.foreach_set('color', full.ravel())
    me.materials.clear()
    if kind != 'Solid':
        me.materials.append(material('liście' if kind == 'Leaf' else 'szkło', textures))
        return
    uv = np.empty(loops * 2, 'f4')
    me.uv_layers[0].data.foreach_get('uv', uv)
    me.uv_layers[0].data.foreach_set('uv', uv * UV_SPAN)
    code = np.empty(loops * 2, 'f4')
    me.uv_layers[1].data.foreach_get('uv', code)
    code = code.reshape(-1, 2)
    packed = np.round(code[:, 0] * 65535).astype(int)
    share = me.attributes.new('Udział', 'FLOAT', 'CORNER')
    amount = 1 - code[:, 1]
    share.data.foreach_set('value', np.clip((amount - .44) / .12, 0, 1).astype('f4'))
    start, count = np.empty(len(me.polygons), 'i4'), np.empty(len(me.polygons), 'i4')
    me.polygons.foreach_get('loop_start', start), me.polygons.foreach_get('loop_total', count)
    base, over = packed[start] % 256, packed[start] // 256
    used = np.maximum.reduceat(amount, start) > .02
    keys = np.where(used & (base < 16), base * 256 + over, base * 256 + 255)
    slots, index = np.unique(keys, return_inverse=True)
    for k in slots:
        me.materials.append(material((int(k) // 256, None if k % 256 == 255 else int(k) % 256), textures))
    me.polygons.foreach_set('material_index', index.astype('i4'))
    me.uv_layers.remove(me.uv_layers[1])


def main():
    argv = sys.argv[sys.argv.index('--') + 1:]
    models, textures, out = map(Path, argv[:3])
    for group in argv[3:] or ('budynki', 'przyroda', 'przedmioty'):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        x = 0.
        for file in sorted(models.glob('*_LOD0.glb')):
            name = file.stem.removesuffix('_LOD0')
            if group_of(name) != group:
                continue
            c = bpy.data.collections.new(name)
            bpy.context.scene.collection.children.link(c)
            bpy.ops.import_scene.gltf(filepath=str(file))
            objects = list(bpy.context.selected_objects)
            for o in objects:
                for old in o.users_collection:
                    old.objects.unlink(o)
                c.objects.link(o)
                if o.type == 'MESH':
                    dress(o, textures)
            bpy.context.view_layer.update()
            corners = np.array([o.matrix_world @ mathutils.Vector(v) for o in objects if o.type == 'MESH' for v in o.bound_box])
            shift = x - corners[:, 0].min() + 1
            root = bpy.data.objects.new(name, None)
            c.objects.link(root)
            for o in objects:
                if o.parent is None:
                    o.parent = root
            root.location.x = shift
            x = shift + corners[:, 0].max()
        file = out / f'KERNEL_wies_{group}.blend'
        bpy.ops.wm.save_as_mainfile(filepath=str(file), compress=True)
        bpy.ops.file.make_paths_relative()
        bpy.ops.wm.save_as_mainfile(filepath=str(file), compress=True)
        print('ZAPISANO', file, len(bpy.data.objects), 'obiektów', round(file.stat().st_size / 1e6, 1), 'MB')


main()
