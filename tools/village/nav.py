"""Mapa ruchu: wysokość podłogi i odległość od przeszkód co 10 cm, w plikach po jednym sektorze.

    py -3.11 tools/village/nav.py <katalog roboczy> <public/assets/village>

Bryły kolizji i podłogi budynków pochodzą z kolizje.json, który zapisuje world.py.
"""
import json
import sys
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import distance_transform_edt

import pack
from plan import HALF, SECTOR, WATER, WORLD
import island
from terrain import CELL

STEP = .1
#: Cztery sektory na bok: wieś 3 × 3 i jezioro z wyspą dalej na wschód i południe.
SECTORS = 4
SIZE = int(SECTORS * SECTOR / STEP)
#: Wysokość ciała, z którą zderzają się bryły nad podłogą.
BODY = (.28, 2.05)


def cell_range(lo, hi):
    a = min(SIZE, max(0, int(np.floor((lo + HALF) / STEP))))
    return a, max(a, min(SIZE, int(np.ceil((hi + HALF) / STEP))))


def local(box, margin=0.):
    """Komórki pod obróconym prostokątem i ich współrzędne w jego układzie."""
    a = np.radians(box['yaw'])
    r = abs(np.cos(a)) * box['hx'] + abs(np.sin(a)) * box['hz'] + margin, abs(np.sin(a)) * box['hx'] + abs(np.cos(a)) * box['hz'] + margin
    x0, x1 = cell_range(box['x'] - r[0], box['x'] + r[0])
    z0, z1 = cell_range(box['z'] - r[1], box['z'] + r[1])
    x = (np.arange(x0, x1) + .5) * STEP - HALF - box['x']
    z = (np.arange(z0, z1) + .5) * STEP - HALF - box['z']
    dx, dz = np.meshgrid(x, z)
    u, v = dx * np.cos(a) - dz * np.sin(a), dx * np.sin(a) + dz * np.cos(a)
    return (slice(z0, z1), slice(x0, x1)), u, v


def build(work):
    t = np.load(work / 'teren.npz')
    a = ((np.arange(SIZE) + .5) * STEP - HALF + WORLD) / CELL
    gx, gz = np.meshgrid(a.astype('f4'), a.astype('f4'))
    ground = cv2.remap(t['height'], gx, gz, cv2.INTER_LINEAR)
    floor = ground.copy()
    solid = np.zeros((SIZE, SIZE), bool)
    built = np.zeros((SIZE, SIZE), bool)
    file = work / 'kolizje.json'
    data = json.loads(file.read_text('utf8')) if file.exists() else dict(floors=[], solids=[], circles=[])
    for f in data['floors']:
        where, u, v = local(f)
        inside = (np.abs(u) <= f['hx']) & (np.abs(v) <= f['hz'])
        y = f['y'] + f.get('rise', 0) * v / max(.01, 2 * f['hz']) + f.get('arch', 0) * (1 - (v / f['hz']) ** 2)
        part = floor[where]
        raised = inside & (y > part - .25)
        part[raised] = np.maximum(part, y)[raised] if f.get('max') else y[raised]
        built[where] |= inside
    wet = (ground < WATER - .12) & ~built
    # Strome ściany skarp i nagłe progi też zatrzymują.
    solid |= wet
    for b in data['solids']:
        where, u, v = local(b)
        base = floor[where]
        solid[where] |= (np.abs(u) <= b['hx']) & (np.abs(v) <= b['hz']) & (b['y1'] > base + BODY[0]) & (b['y0'] < base + BODY[1])
    for c in data['circles']:
        x0, x1 = cell_range(c['x'] - c['r'], c['x'] + c['r'])
        z0, z1 = cell_range(c['z'] - c['r'], c['z'] + c['r'])
        x, z = np.meshgrid((np.arange(x0, x1) + .5) * STEP - HALF - c['x'], (np.arange(z0, z1) + .5) * STEP - HALF - c['z'])
        # Kamień pod mostem nie zagradza przejścia po deskach.
        solid[z0:z1, x0:x1] |= (x * x + z * z <= c['r'] ** 2) & (floor[z0:z1, x0:x1] < c['top'])
    # Poza dawnym planem wsi chodzi się tylko po wyspie. Reszta lądu to krajobraz.
    a = (np.arange(SIZE) + .5) * STEP - HALF
    x, z = np.meshgrid(a, a)
    solid |= ((x > HALF - .8) | (z > HALF - .8)) & (island.inside(x, z) < -.2)
    m = 8
    solid[:m] = solid[-m:] = True
    solid[:, :m] = solid[:, -m:] = True
    # Uskoki wyższe niż próg i dwa stopnie, czyli 46 cm, między sąsiednimi polami.
    for ax in (0, 1):
        jump = np.abs(np.diff(floor, axis=ax)) > .46
        lo = tuple(slice(0, -1) if k == ax else slice(None) for k in (0, 1))
        hi = tuple(slice(1, None) if k == ax else slice(None) for k in (0, 1))
        solid[lo] |= jump
        solid[hi] |= jump
    clear = distance_transform_edt(~solid) * STEP
    clear = np.where(solid, 0, np.maximum(0, clear - STEP / 2))
    return floor, clear, solid


if __name__ == '__main__':
    work, out = Path(sys.argv[1]), Path(sys.argv[2])
    floor, clear, solid = build(work)
    n = SIZE // SECTORS
    total = 0
    for r in range(SECTORS):
        for c in range(SECTORS):
            s = slice(r * n, (r + 1) * n), slice(c * n, (c + 1) * n)
            total += pack.save(out / 'sektory' / f'ruch_{c}_{r}.dat', dict(id=f'{c}_{r}', x=c * 64 - 96, z=r * 64 - 96, step=STEP), dict(
                floor=np.round(floor[s] * 500).astype('<i2'), clearance=np.round(np.minimum(clear[s], 2.55) * 100).astype('u1')))
    np.savez_compressed(work / 'ruch.npz', floor=floor.astype('f4'), clear=clear.astype('f4'))
    print('ruch', round(total / 1e6, 2), 'MB, wolne', round(float((clear > .84).mean()), 3))
