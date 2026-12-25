"""Sowa i EMP: tekstury, modele do gry i podgląd. blender -b -P make.py -- <owl|emp> <polecenie> [opcje]

polecenia: podglad [views= pose= lod= size= off=], bake, glb
Używa zatwierdzonych narzędzi z tools/characters, ale niczego w nich nie zmienia i pisze do własnych folderów.
"""
import importlib
import json
import os
import struct
import sys
import time
here = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [here, os.path.join(here, '..', 'characters')]
import numpy as np
import paint
import stage
from body import Glb, skin, unit
from shapes import V, rot
from views import LENS, frame

args = sys.argv[sys.argv.index('--') + 1:]
name, command = args[0], args[1]
options = dict(a.split('=') for a in args[2:] if '=' in a)
SOURCE = r'D:\Code\Games\KERNEL_3D_zrodla\odzysk'
OUT = os.path.join(stage.GAME, 'salvage')
module = importlib.import_module(name)
body = module.build()
folder = os.path.join(SOURCE, 'tekstury', body.name)
began = time.time()


def clock(text):
    print(f'{time.time() - began:6.1f} s  {text}', flush=True)


def glow(files, size):
    """Mapa świecenia z barwy części z listy GLOW. Zgaszone oczy i paski są ciemnym szkłem."""
    import bpy
    image = bpy.data.images.load(files['color', size])
    image.colorspace_settings.name = 'Non-Color'
    data = np.zeros(size * size * 4, 'f4')
    image.pixels.foreach_get(data)
    color = data.reshape(size, size, 4)[::-1, :, :3].copy()
    mask = np.zeros((size, size, 1), 'f4')
    for part, x, y, w, h, turned in body.charts.values():
        if part.material in module.GLOW:
            w, h = (h, w) if turned else (w, h)
            # Układ liczy się dla atlasu źródłowego, a mapa gry jest mniejsza.
            x, y, w, h = (v * size / body.size for v in (x, y, w, h))
            mask[max(0, int(y) - 4):int(y + h) + 5, max(0, int(x) - 4):int(x + w) + 5] = 1
    path = files['color', size]
    paint.write_image(path.replace('_color_', '_glow_'), color * mask)
    paint.write_image(path, color * (1 - mask * .88))


def textures(size, samples):
    body.pack(size, max(5, size // 400))
    where = folder if size == 4096 else folder + '_szkic'
    os.makedirs(where, exist_ok=True)
    cache = os.path.join(where, f'ao_{size}.npy')
    if options.get('ao') == 'keep' and os.path.exists(cache):
        ao = np.load(cache)
    else:
        quick = os.environ.pop('SZYBKO', None)      # okluzję liczy tylko Cycles
        # Okluzja potrzebuje jednej bryły bez grupy, więc na ten czas rdzeń udaje korpus.
        main = [part for part in body.parts if part.group and part.group == getattr(module, 'MAIN', None)]
        for part in main:
            part.group = None
        ao = stage.bake_ao(body, min(size, 2048), samples)
        for part in main:
            part.group = module.MAIN
        if quick:
            os.environ['SZYBKO'] = quick
        np.save(cache, ao)
    clock('okluzja')
    files = paint.bake(body, ao, where, size, tuple(r for r in (2048, 1024) if r < size))
    clock('tekstury')
    return files


def primitives(lod, parts, matrix):
    """Jedna siatka z części spełniających warunek, w układzie `matrix` (obrót, przesunięcie, skala)."""
    turn, move, scale = matrix
    pose = module.POSE()
    out = []
    for (_, key), m in body.mesh(lod, parts).items():
        p, n = skin(body, m, pose)
        t = tangents(m, pose)
        out.append({**m, 'p': (p - move) @ turn * scale, 'n': n @ turn, 't': np.concatenate([t @ turn, m['t'][:, 3:]], 1)})
    return out


def tangents(m, pose):
    from body import world_matrices
    world = world_matrices(body, pose)
    ms = np.array([world[bone][:3, :3] for bone in body.bones])
    return unit(np.einsum('vij,vj->vi', ms[m['j'][:, 0]], m['t'][:, :3]))


def quat(m):
    w = np.sqrt(max(0, 1 + m[0, 0] + m[1, 1] + m[2, 2])) / 2
    if w > 1e-3:
        return [(m[2, 1] - m[1, 2]) / (4 * w), (m[0, 2] - m[2, 0]) / (4 * w), (m[1, 0] - m[0, 1]) / (4 * w), w]
    i = int(np.argmax(np.diag(m)))
    q = np.sqrt((m[:, i] + np.eye(3)[i]) / 2)
    return [*q, 0.0]


def static(lod, name=name, nodes=None):
    """Model na stół i do świata: każda czynność z grafu ma własny węzeł, jak w tools/salvage."""
    bench = module.BENCH if hasattr(module, 'BENCH') else rot('x', -90)
    scale = module.SCALE
    nodes = module.NODES if nodes is None else nodes
    groups = getattr(module, 'GROUPS', {}) if nodes is module.NODES else {}
    used = {g for key in nodes for g in groups.get(key, (key,))} | ({''} if nodes is module.NODES else set())
    points = np.concatenate([p['p'] for p in primitives(lod, lambda q: (q.group or '') in used, (np.eye(3), np.zeros(3), 1))]) @ bench.T
    lowest = V(0, points[:, 1].min(), (points[:, 2].min() + points[:, 2].max()) / 2)
    if getattr(module, 'KEEP_ORIGIN', False):
        lowest = V(0, 0, 0)
    g = Glb()
    g.doc['nodes'].append({'name': name, 'children': []})
    g.doc['scenes'][0]['nodes'] = [0]
    count = 0

    def add(node, meshes):
        nonlocal count
        items = []
        for m in meshes:
            q = lambda x: np.clip(np.round(x * 127), -127, 127).astype('i1')
            small = len(m['p']) < 65535
            count += len(m['f'])
            items.append({'attributes': {'POSITION': g.accessor(m['p'].astype('f4'), 'VEC3', 34962, bounds=True), 'NORMAL': g.accessor(q(m['n']), 'VEC3', 34962, True, stride=4),
                                         'TANGENT': g.accessor(q(m['t']), 'VEC4', 34962, True), 'TEXCOORD_0': g.accessor(np.round(np.clip(m['uv'], 0, 1) * 65535).astype('u2'), 'VEC2', 34962, True)},
                          'indices': g.accessor(m['f'].reshape(-1).astype('u2' if small else 'u4'), 'SCALAR', 34963)})
        g.doc['meshes'].append({'name': node.get('name', name), 'primitives': items})
        node['mesh'] = len(g.doc['meshes']) - 1
    if any(not q.group for q in body.parts) and nodes is module.NODES:
        add(g.doc['nodes'][0], primitives(lod, lambda q: not q.group, (bench.T, bench.T @ lowest, scale)))
    for key, (at, z, y, extras) in nodes.items():
        z = unit(z)
        y = unit(y - z * np.dot(y, z))
        local = np.stack([np.cross(y, z), y, z], 1)
        node = {'name': key, 'translation': ((bench @ at - lowest) * scale).round(6).tolist(), 'rotation': [round(float(v), 6) for v in quat(bench @ local)]}
        if extras:
            node['extras'] = extras
        g.doc['nodes'][0]['children'].append(len(g.doc['nodes']))
        g.doc['nodes'].append(node)
        add(node, primitives(lod, lambda q: q.group in groups.get(key, (key,)), (local, at, scale)))
    path = os.path.join(OUT, f'{name}_LOD{lod}.glb')
    g.save(path)
    return path, count


def rig(lod):
    """Żywy model: jedna siatka na szkielecie, który porusza kod gry."""
    g = Glb()
    for bone in body.bones.values():
        bone.at = bone.at * module.SCALE
    g.skeleton(body)
    merged = {}
    k = 0
    for m in body.mesh(lod).values():
        for key, value in m.items():
            merged.setdefault(key, []).append(value + k if key == 'f' else value)
        k += len(m['p'])
    m = {key: np.concatenate(v) for key, v in merged.items()}
    m['p'] = m['p'] * module.SCALE
    g.doc['materials'].append({'name': 'Hero'})
    g.mesh(body.name, [(m, 0)])
    path = os.path.join(OUT, f'{name}Rig_LOD{lod}.glb')
    g.save(path)
    for bone in body.bones.values():
        bone.at = bone.at / module.SCALE
    return path, len(m['f'])


def sizes(paths):
    file = os.path.join(here, '..', '..', 'src', 'game', 'salvage', 'files.json')
    known = json.loads(open(file, encoding='utf8').read())
    for path in paths:
        known['salvage/' + os.path.basename(path)] = max(.01, round(os.path.getsize(path) / 1e6, 2))
    with open(file, 'w', encoding='utf8', newline='\n') as f:
        f.write(json.dumps(dict(sorted(known.items())), indent=2) + '\n')


if command == 'podglad':
    size = int(options.get('size', 2048))
    if options.get('tex') == 'keep':
        body.pack(size, max(5, size // 400))
        files = {(k, size): os.path.join(folder + '_szkic', f'{body.name}_{k}_{size}.png') for k in ('color', 'orm', 'normal')}
    else:
        files = textures(size, int(options.get('ao_samples', 8)))
        glow(files, size)
    for lod in range(3):
        print('LOD', lod, sum(len(m['f']) for m in body.mesh(lod).values()), 'trójkątów', len(body.bones), 'kości')
    heavy = sorted(((len(q._shape[1][4]), len(q._shape[0][4]) if 0 in q._shape else 0, q.name) for q in body.parts if 1 in q._shape), reverse=True)
    print('najcięższe w LOD1:', heavy[:24]) if 'waga' in options else None
    off = [x for x in options.get('off', '').split(',') if x]
    for pose in options.get('pose', 'POSE').split(','):
        stage.reset()
        stage.lights(options.get('light', 'studio'), module.H)
        stage.place(body, files, size, getattr(module, pose)(), int(options.get('lod', 0)), (0, getattr(module, 'LIFT', 0), 0), lambda q: q.group not in off)
        clock('scena')
        for shot in options.get('views', '34').split(','):
            target, at, _ = frame(module, shot)
            stage.camera(stage.zup(at), stage.zup(target), lens=LENS)
            px = int(options.get('px', 800))
            os.makedirs(os.path.join(SOURCE, 'podglad'), exist_ok=True)
            stage.shoot(os.path.join(SOURCE, 'podglad', f'{name}_{pose}_{shot.replace(":", "_")}{options.get("tag", "")}.jpg'), (px, px), int(options.get('spp', 16)))
            clock(shot)

if command == 'bake':
    files = textures(4096, int(options.get('ao_samples', 24)))
    glow(files, 2048)
    glow(files, 1024)
    import shutil
    made = []
    for size, tag in ((2048, ''), (1024, '_1K')):
        for kind in ('color', 'orm', 'normal', 'glow'):
            target = os.path.join(OUT, f'{name}_{kind}{tag}.webp')
            shutil.copyfile(os.path.join(folder, f'{body.name}_{kind}_{size}.webp'), target)
            made.append(target)
    sizes(made)
    clock('zapis')

if command == 'glb':
    body.pack(4096, 10)
    made = []
    for lod in (0, 1):
        for extra, nodes in {name: None, **getattr(module, 'EXTRA', {})}.items():
            path, count = static(lod, extra, nodes)
            made.append(path)
            print(os.path.basename(path), count, 'trójkątów', os.path.getsize(path) // 1024, 'KB')
    if getattr(module, 'RIG', False):
        for lod in (0, 1, 2):
            path, count = rig(lod)
            made.append(path)
            print(os.path.basename(path), count, 'trójkątów', os.path.getsize(path) // 1024, 'KB')
    sizes(made)
_ = struct
