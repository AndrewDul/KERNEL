"""Ikony rzeczy ze wsi, zrobione z ich prawdziwych modeli prostym rysowaniem trójkątów.

    py -3.11 tools/village/icons.py <public/assets/icons/village>
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

import gear
from mesh import *

#: Części modelu, obrót kamery i ewentualne pominięte fragmenty.
ICONS = dict(
    beer=(['kufel', 'piwo'], 30, 32), coffee=(['filizanka', 'kawa'], 30, 38), food=(['talerz', 'widelec', *[f'pierog_{k}' for k in range(5)]], 25, 50),
    rodBasic=(['wedka_0'], 60, 10), rodFast=(['wedka_1'], 60, 10), rodStrong=(['wedka_2'], 60, 10), baitWorm=(['splawik'], 30, 15), baitSpoon=(['przyneta_1'], 30, 15), baitGlow=(['przyneta_2'], 30, 15),
    sunkenEngine=(['lodz_silnik'], 200, 30), bodyHeadScout=(['cialo_glowa'], 28, 18), bodyTorsoCargo=(['cialo_tulow'], 30, 18), bodyArmGrip=(['cialo_ramie_L', 'cialo_przedramie_R'], 30, 20),
    bodyLegTrail=(['cialo_udo_L', 'cialo_lydka_R'], 30, 20), printResin=(['modul_kable'], 30, 40), boatMotor=(['lodz_silnik', 'lodz_sruba'], 40, 18), boatBattery=(['lodz_akumulator'], 32, 28),
    boatLight=(['lodz_reflektor'], 40, 15), boatSonar=(['lodz_sonar'], 30, 20), boatChest=(['lodz_skrzynia'], 32, 28), boatWinch=(['lodz_wciagarka'], 40, 20), boatHull=(['lodz_kadlub'], 50, 30),
    **{n: ([f'ryba_{k}', f'ryba_{k}_ogon'], 80, t) for k, (n, t) in enumerate((('fishRoach', 20), ('fishCarp', 20), ('fishPike', 20), ('fishEel', 40)))})
SHIFT = dict(cialo_przedramie_R=(.09, -.02, 0), cialo_lydka_R=(.1, -.02, 0))
#: Średnia barwa tekstury, metaliczność i szorstkość warstw.
BASE = {WOOD: ((.42, .3, .2), 0), METAL: ((.62, .6, .58), .9), CHROME: ((.9, .9, .9), 1), PLASTIC: ((1, 1, 1), 0), LIME: ((.8, .78, .74), 0), CLAY: ((.75, .6, .5), 0), FABRIC: ((.7, .68, .64), 0),
        ROPE: ((.6, .48, .34), 0), PCB: ((1, 1, 1), 0), PARTS_LAYER: ((.12, .13, .15), 0), GLOW: ((1, 1, 1), 0)}


def render(model, parts, yaw, tilt, size=192, ss=3, roll=0):
    n = size * ss
    P, N, C, G, M, I, k = [], [], [], [], [], [], 0
    for part, mat, d in model.arrays():
        if part not in parts:
            continue
        # Wędka na ikonie jest skrócona, żeby kołowrotek i rękojeść były czytelne.
        shape = np.array([1, .42 if part.startswith('wedka') else 1, 1])
        P.append(d['p'] * shape + np.array(SHIFT.get(part, (0, 0, 0)))), N.append(d['n']), I.append(d['idx'] + k)
        base = np.array([BASE.get(int(l), ((.6, .6, .6), 0))[0] for l in d['layer']])
        C.append(base * np.asarray(d['tint']) ** 2), G.append(d['layer'] == GLOW), M.append(np.array([BASE.get(int(l), (0, 0))[1] for l in d['layer']]))
        k += len(d['p'])
    P, N, C, G, M, I = map(np.concatenate, (P, N, C, G, M, I))
    R = rot(0, 0, roll) @ rot(tilt, 0, 0) @ rot(0, -yaw, 0)
    p, nn = P @ R.T, unit(N @ R.T)
    lo, hi = p.min(0), p.max(0)
    s = n * .86 / max(hi[0] - lo[0], hi[1] - lo[1])
    x = (p[:, 0] - (lo[0] + hi[0]) / 2) * s + n / 2
    y = n / 2 - (p[:, 1] - (lo[1] + hi[1]) / 2) * s
    light = unit(np.array([.5, .75, .7]))
    half = unit(light + np.array([0, 0, 1]))
    lit = np.clip(nn @ light, 0, 1)[:, None]
    sky = (.5 + .5 * nn[:, 1])[:, None]
    spec = np.clip(nn @ half, 0, 1)[:, None] ** 40
    rim = np.clip(1 - np.abs(nn[:, 2]), 0, 1)[:, None] ** 3
    col = C * (lit * 1.9 + sky * .75 + .25) * (1 - .35 * M[:, None]) + spec * (.35 + .9 * M[:, None] * C) + rim * .12 * np.array([.5, .8, 1.]) + M[:, None] * C * sky * .5
    col = np.where(G[:, None], C * 1.5 + .1, col)
    img, z = np.zeros((n, n, 4)), np.full((n, n), -1e9)
    for a, b, c in I:
        xs, ys = x[[a, b, c]], y[[a, b, c]]
        x0, x1, y0, y1 = max(0, int(xs.min())), min(n - 1, int(xs.max()) + 1), max(0, int(ys.min())), min(n - 1, int(ys.max()) + 1)
        det = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
        if abs(det) < 1e-9 or x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5)
        u = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / det
        v = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / det
        w = 1 - u - v
        depth = u * p[a, 2] + v * p[b, 2] + w * p[c, 2]
        q = (u >= -1e-6) & (v >= -1e-6) & (w >= -1e-6) & (depth > z[y0:y1 + 1, x0:x1 + 1])
        if q.any():
            z[y0:y1 + 1, x0:x1 + 1][q] = depth[q]
            img[y0:y1 + 1, x0:x1 + 1][q] = np.c_[u[q, None] * col[a] + v[q, None] * col[b] + w[q, None] * col[c], np.ones(q.sum())]
    img = img.reshape(size, ss, size, ss, 4).mean((1, 3))
    rgb = np.clip(img[..., :3] / np.maximum(1e-6, img[..., 3:]), 0, 4)
    rgb = np.clip(rgb * (1 + rgb / 6) / (1 + rgb), 0, 1) ** (1 / 2.2)
    return Image.fromarray((np.dstack([rgb, img[..., 3]]) * 255 + .5).clip(0, 255).astype('u1'), 'RGBA')


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    m = gear.props(0)
    have = {p for p, _ in m.parts}
    for name, (parts, yaw, tilt) in ICONS.items():
        if not set(parts) <= have:
            print('brak modelu', name)
            continue
        render(m, parts, yaw, tilt, roll=-45 if name.startswith('rod') else 0).save(out / f'{name}.webp', quality=90, method=6)
    print(len(list(out.glob('*.webp'))), 'ikon')
