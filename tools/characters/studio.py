"""Render postaci w Cycles w stałych warunkach studyjnych, prosto z gotowego pliku .blend.

blender -b -P studio.py -- echo widoki=34,34:glowa,tyl do=D:/folder

Plik .blend jest tylko otwierany. Nic nie jest liczone od nowa i nic nie trafia do folderów
z zatwierdzonymi plikami. Światła, kamera i obróbka pochodzą ze stage.py, czyli są te same co
w `make.py podglad`. Opcje: klip=Echo_Walk klatka=12 (bez klipu poza spoczynkowa), px, spp, lod,
swiatlo=studio|referencja, blend=inny plik."""
import importlib
import json
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import numpy as np
import stage
from views import LENS, frame

args = sys.argv[sys.argv.index('--') + 1:]
who = args[0]
options = dict(a.split('=', 1) for a in args[1:] if '=' in a)
module = importlib.import_module(who)
model = who.capitalize()
out = os.path.abspath(options.get('do', os.path.join(stage.ROOT, 'porownanie', 'blender')))
for name in ('rendery', 'kontrola', 'podglad', 'tekstury'):
    folder = os.path.join(stage.ROOT, name)
    if os.path.normcase(out + os.sep).startswith(os.path.normcase(folder + os.sep)):
        raise SystemExit(f'{folder} zawiera gotowe pliki. Podaj inny folder w do=...')
os.makedirs(out, exist_ok=True)

source = options.get('blend', os.path.join(stage.ROOT, f'{model}.blend'))
bpy.ops.wm.open_mainfile(filepath=source, load_ui=False)
scene = bpy.context.scene
stage.engine(scene)
lod = int(options.get('lod', 0))
for layer in bpy.context.view_layer.layer_collection.children:
    layer.exclude = not layer.name.endswith(f'_LOD{lod}')
rig = bpy.data.objects[f'{model}_Rig']
rig.hide_render = True
if 'klip' in options:
    action = bpy.data.actions[options['klip']]
    rig.animation_data.action = action
    rig.animation_data.action_slot = action.slots[0]
    scene.frame_set(int(options.get('klatka', 0)))
else:
    rig.data.pose_position = 'REST'
stage.lights(options.get('swiatlo', 'studio'), module.H)

pixels, samples = int(options.get('px', 900)), int(options.get('spp', 24))
shots = {}
for shot in options.get('widoki', '34').split(','):
    target, at, width = frame(module, shot)
    stage.camera(stage.zup(at), stage.zup(target), lens=LENS)
    path = os.path.join(out, f'{model}_{shot.replace(":", "_")}.png')
    stage.shoot(path, (pixels, pixels), samples)
    shots[shot] = {'plik': os.path.basename(path), 'kamera': stage.zup(at).tolist(), 'cel': stage.zup(target).tolist(), 'szerokosc': width}
view = scene.view_settings
settings = {
    'blender': bpy.app.version_string, 'zrodlo': source, 'silnik': scene.render.engine, 'urzadzenie': scene.cycles.device,
    'probki': scene.cycles.samples, 'odszumianie': [scene.cycles.use_denoising, scene.cycles.denoiser],
    'prog_adaptacyjny': [scene.cycles.use_adaptive_sampling, scene.cycles.adaptive_threshold], 'odbicia_swiatla': scene.cycles.max_bounces,
    'filtr': [scene.cycles.pixel_filter_type, scene.cycles.filter_width],
    'barwy': [scene.display_settings.display_device, view.view_transform, view.look, view.exposure, view.gamma],
    'obraz': [scene.render.resolution_x, scene.render.resolution_y, scene.render.image_settings.file_format, scene.render.image_settings.color_mode, scene.render.image_settings.color_depth],
    'przezroczyste_tlo': scene.render.film_transparent, 'ogniskowa_mm': LENS, 'matryca_mm': scene.camera.data.sensor_width,
    'swiatla': [{'polozenie': list(o.location), 'moc_W': o.data.energy, 'rozmiar': o.data.size, 'ksztalt': o.data.shape, 'kolor': list(o.data.color)}
                for o in scene.objects if o.type == 'LIGHT'],
    'tlo': [list(scene.world.node_tree.nodes['Background'].inputs[i].default_value) if i == 0 else scene.world.node_tree.nodes['Background'].inputs[i].default_value for i in (0, 1)],
    'ujecia': shots}
with open(os.path.join(out, f'{model}_ustawienia.json'), 'w', encoding='utf8') as f:
    json.dump(settings, f, ensure_ascii=False, indent=1, default=lambda x: np.asarray(x).tolist())
print('Zapisano w', out, flush=True)
