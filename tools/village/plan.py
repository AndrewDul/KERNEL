"""Plan wsi w metrach świata gry: x = u − 96 na wschód, z = v − 96 na południe."""
import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
PLAN = json.loads((HERE / 'plan.json').read_text('utf8'))
HALF = 96
SECTOR = 64
WATER = -0.6
#: Granice świata razem z pasem krajobrazu, po którym Pix nie chodzi.
WORLD = 160
BUILDINGS = {b['id']: b for b in PLAN['budynki']}


#: Budynki dobudowane po rozplanowaniu wsi. Dodaje je expand.py, dlatego nie przesuwają losowanych roślin.
EXTRA = {'W': dict(id='W', nazwa='Pracownia', srodek=[62.6, 60], rozmiar=[13, 11], front='S', furtka=None)}


def world(p):
    return np.asarray(p, float) - HALF


def chaikin(points, rounds=3, cut=.25):
    p = np.asarray(points, float)
    for _ in range(rounds):
        a, b = p[:-1] * (1 - cut) + p[1:] * cut, p[:-1] * cut + p[1:] * (1 - cut)
        p = np.vstack([p[:1], np.stack([a, b], 1).reshape(-1, 2), p[-1:]])
    return p


def extend(points, north, south):
    """Przedłuża linię biegnącą z północy na południe poza plan."""
    return np.vstack([north, np.asarray(points, float), south])


STREAM = chaikin(world(extend(PLAN['strumien'], [[126, -66], [119, -30]], [[118, 222], [112, 258]])))
SHORE = chaikin(world(extend(PLAN['brzeg'], [[158, -66], [170, -28]], [[176, 222], [186, 258]])))
STREAM_HALF = 4.6
PATHS = [world(p) for p in PLAN['trasy'].values()] + [world(p) for p in PLAN['inne_sciezki']]
#: Ścieżki wychodzą poza plan, żeby świat się nie urywał.
PATHS += [world(p) for p in ([[65, 192], [62, 222], [66, 256]], [[0, 145], [-30, 152], [-64, 148]],
                             [[130, 0], [132, -30], [126, -64]])]
BRIDGE = world(PLAN['most'])
PIER = world(PLAN['molo'])
LINDEN = world(PLAN['lipa'])
WELL = world(PLAN['studnia'])
CABINET = world(PLAN['szafa'])
CELLAR = world([135, 50])
FRONT_YAW = {'S': 0, 'E': 90, 'N': 180, 'W': 270}


def lot(b):
    """Prostokąt posesji: obrys domu i 3 m z każdej strony."""
    if b['furtka'] is None:
        return None
    c = world(b['srodek'])
    w, h = np.array(b['rozmiar']) / 2 + 3
    return c[0] - w, c[1] - h, c[0] + w, c[1] + h


def segment_distance(points, line):
    """Odległość punktów (…, 2) od łamanej."""
    best = np.full(points.shape[:-1], 1e9)
    for a, b in zip(line[:-1], line[1:]):
        d = b - a
        n = max(1e-9, d @ d)
        t = np.clip(((points - a) @ d) / n, 0, 1)
        best = np.minimum(best, np.linalg.norm(points - a - t[..., None] * d, axis=-1))
    return best


def x_at(line, z):
    return np.interp(z, line[:, 1], line[:, 0])
