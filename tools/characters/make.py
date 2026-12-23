"""blender -b -P make.py -- <postać> <polecenie> [opcje]
polecenia: podglad [widoki] [--size 2048], bake, glb, blend"""
import importlib
import os
import sys
import time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import bpy
import paint
import stage
from export import export
from shapes import rot

args = sys.argv[sys.argv.index('--') + 1:]
name, command = args[0], args[1]
options = dict(a.split('=') for a in args[2:] if '=' in a)
size = int(options.get('size', 2048))
module = importlib.import_module(name)
began = time.time()
body = module.build()
print('budowa', round(time.time() - began, 1), flush=True)
folder = os.path.join(stage.ROOT, 'tekstury', body.name)


def textures(size, ao_samples):
    body.pack(size, max(5, size // 400))
    cache = os.path.join(stage.ROOT, 'robocze', f'{body.name}_ao_{size}.npy')
    os.makedirs(os.path.dirname(cache), exist_ok=True)
    t = time.time()
    if options.get('ao') == 'keep' and os.path.exists(cache):
        ao = np.load(cache)
    else:
        ao = stage.bake_ao(body, min(size, 2048), ao_samples)
        np.save(cache, ao)
    print('okluzja', round(time.time() - t), flush=True)
    t = time.time()
    if hasattr(module, 'pictures'):
        module.pictures(body, folder)
    files = paint.bake(body, ao, folder if size == 4096 else folder + '_szkic', size, tuple(r for r in (2048, 1024) if r < size))
    print('tekstury', round(time.time() - t), flush=True)
    return files


VIEWS = {   # kąt w stopniach od przodu, wysokość, cel, odległość kadru
    'przod': (0, .12), '34': (-28, .30), 'tyl': (180, .15), 'lewy': (90, .1), 'prawy': (-90, .1), 'gra': (45, .615), 'gora': (0, 1.5)}

if command == 'podglad':
    files = textures(size, int(options.get('ao_samples', 12)))
    for lod in range(3):
        n = sum(len(m['f']) for m in body.mesh(lod).values())
        print('LOD', lod, n, 'trójkątów', len(body.bones), 'kości')
    stage.reset()
    stage.lights(options.get('light', 'studio'), getattr(module, 'H', 1))
    pose = getattr(module, options.get('pose', 'POSE'), {})
    pose = pose() if callable(pose) else pose
    stage.place(body, files, size, pose, int(options.get('lod', 0)))
    for shot in options.get('views', '34').split(','):
        view, _, close = shot.partition(':')
        angle, high = VIEWS[view]
        tall = getattr(module, 'VIEW', module.H)
        target, width = (0, tall * .5, 0), tall * 1.22
        if close:
            target, width = module.CLOSE[close]
        a = np.radians(angle)
        d = np.array([np.sin(a) * np.cos(high), np.sin(high), np.cos(a) * np.cos(high)]) * width * 3.0
        at = np.array(target) + d
        stage.camera(stage.zup(at), stage.zup(np.array(target)), lens=108)
        px = int(options.get('px', 900))
        stage.shoot(os.path.join(stage.ROOT, 'podglad', f'{body.name}_{shot.replace(":", "_")}{options.get("tag", "")}.png'), (px, px), int(options.get('spp', 24)))

if command == 'arkusz':
    began = time.time()
    # Kilka chwil wielu klipów na jednym obrazie: arkusz clips=A,B klatek=6 kąt=-30
    from acting import pose_at
    reel = importlib.import_module('clips_' + name).reel
    wanted = [n for n in reel.clips if options['clips'] == '*' or any(n.endswith('_' + w) for w in options['clips'].split(','))]
    frames = int(options.get('klatek', 6))
    size = 1024
    body.pack(size, 5)
    if hasattr(module, 'pictures'):
        module.pictures(body, folder)
    base = folder + '_szkic'
    files = {(k, size): os.path.join(base, f'{body.name}_{k}_{size}.png') for k in ('color', 'orm', 'normal')}
    stage.reset()
    stage.lights('studio', 6)
    tall = getattr(module, 'VIEW', module.H)
    gap = float(options.get('gap', .78)) * tall
    angle, high = float(options.get('kat', -30)), float(options.get('wys', .35))
    a = np.radians(angle)
    right = np.array([np.cos(a), 0, -np.sin(a)])
    toward = np.array([np.sin(a) * np.cos(high), np.sin(high), np.cos(a) * np.cos(high)])
    up = np.cross(toward, right)
    row_step = tall * 1.12
    materials = {}
    whole = {}
    make_mesh = body.mesh
    for row, clip in enumerate(wanted):
        rig, meta = reel.sample(body, clip)
        n = rig.n
        print(clip, n, 'klatek', 'noga za krótka o %.4f' % max(0, getattr(rig, 'stretch', 0)), 'ręka %.4f' % max(0, getattr(rig, 'miss', 0)), flush=True)
        shows = {'', *getattr(module, 'ALWAYS', ()), *meta.get('shows', ())}
        which = tuple(sorted(shows))
        if which not in whole:
            whole[which] = make_mesh(int(options.get('lod', 1)), lambda q: q.group in shows)
        body.mesh = lambda lod, only=None: whole[which]
        for i in range(frames):
            f = int(round(i * (n - 1) / frames)) if reel.clips[clip][1] else int(round(i * (n - 1) / (frames - 1)))
            if 'od' in options:
                f = int((float(options['od']) + i * (float(options['do']) - float(options['od'])) / (frames - 1)) * 30)
            at = right * (i - (frames - 1) / 2) * gap - up * (row - (len(wanted) - 1) / 2) * row_step
            stage.place(body, files, size, pose_at(rig, min(f, n - 1)), int(options.get('lod', 1)), at, lambda q: q.group in shows, cache=materials)
    for o in bpy.data.objects:
        if o.name.startswith('Plane'):
            o.hide_render = True
    target = np.array([0, tall * .5, 0])
    if options.get('cel'):
        target = np.array([float(x) for x in options['cel'].split('/')])
    width, height = frames * gap, len(wanted) * row_step
    zoom = float(options.get('zoom', 1))
    stage.camera(stage.zup(target + toward * 12), stage.zup(target), ortho=max(width, height) / zoom)
    px = int(options.get('px', 260))
    print('scena', round(time.time() - began, 1), flush=True)
    stage.shoot(os.path.join(stage.ROOT, 'podglad', f'arkusz_{body.name}{options.get("tag", "")}.png'), (int(px * frames * gap / row_step), px * len(wanted)), int(options.get('spp', 10)))
if command == 'bake':
    # Źródło 4096 do archiwum i mapy gry 2048 oraz 1024.
    size = 4096
    textures(size, int(options.get('ao_samples', 32)))

if command == 'glb':
    export(body, module, importlib.import_module('clips_' + name).reel, folder, os.path.join(stage.GAME, 'characters'), 'klipy' in options)

if command == 'blend':
    from blend import write_blend
    write_blend(body, module, importlib.import_module('clips_' + name).reel, folder)
_ = (rot, bpy)
