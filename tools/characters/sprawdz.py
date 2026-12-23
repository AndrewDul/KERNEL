"""Liczbowa kontrola ruchu bez renderowania: zasięg, ślizganie stóp, wejście w ziemię, skoki między klatkami.
blender -b -P sprawdz.py -- echo [część nazwy klipu]"""
import importlib
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from motion import FPS, quat

args = sys.argv[sys.argv.index('--') + 1:]
module = importlib.import_module(args[0])
body = module.build()
reel = importlib.import_module('clips_' + args[0]).reel
soles = {k: np.array([[body.bones[f'Ankle_{k}'].at[0], 0, body.sole[0]], [body.bones[f'Ankle_{k}'].at[0], 0, body.sole[1]]]) for k in 'LR'}
print('klip                              s   zasięg nogi/ręki   ślizg  ziemia  skok°  pętla°')
for name, (length, loop, meta, _) in reel.clips.items():
    if len(args) > 1 and args[1] not in name:
        continue
    rig, meta = reel.sample(body, name)
    slip, floor = 0, 1
    for k in 'LR':
        pts = np.stack([rig.world(f'Foot_{k}', p) for p in soles[k]], 1)
        floor = min(floor, pts[..., 1].min())
        speed = np.array([0, 0, -meta.get('speed', 0)])
        if 'turn' in meta:
            continue
        for q in range(2):
            down = pts[:, q, 1] < .0008
            both = down[1:] & down[:-1]
            step = pts[1:, q] - pts[:-1, q] - speed / FPS
            if both.any():
                slip = max(slip, np.abs(step[both][:, [0, 2]]).max())
    jump, where, seam = 0, '', 0
    for bone, m in rig.local.items():
        q = quat(m)
        d = np.degrees(2 * np.arccos(np.clip(np.abs(np.sum(q[1:] * q[:-1], 1)), 0, 1)))
        if d.max() > jump:
            jump, where = d.max(), f'{bone} {d.argmax() / FPS:.2f}s'
        if loop:
            seam = max(seam, np.degrees(2 * np.arccos(np.clip(abs(q[0] @ q[-1]), 0, 1))))
    low = min(rig.P[b][:, 1].min() for b in rig.P)
    flag = ' !' if max(getattr(rig, 'stretch', 0), getattr(rig, 'miss', 0)) > .002 or slip > .002 or floor < -.002 or jump > 45 or seam > .5 else ''
    print(f'{name:32s} {length:4.1f} {getattr(rig, "stretch", 0):7.3f} {getattr(rig, "miss", 0):7.3f} {slip:9.4f} {floor:7.4f} {jump:5.0f} {seam:5.1f}  {where} {getattr(rig, 'missed', '')} min {low:.3f}{flag}', flush=True)
