"""Dzieli teren na sektory 64 × 64 m: wysokości, materiały i woda.

    py -3.11 tools/village/ground.py <katalog roboczy> <public/assets/village>
"""
import sys
from pathlib import Path

import numpy as np

import pack
from plan import SECTOR, STREAM, WATER, WORLD
from terrain import CELL, FINE, axis, noise

FIRST, LAST = -1, 4


def flow_field():
    """Prąd strumienia płynie na południe wzdłuż koryta. Jezioro stoi."""
    a = axis(CELL)
    x, z = np.meshgrid(a, a)
    fx, fz = np.zeros(x.shape, 'f4'), np.zeros(x.shape, 'f4')
    best = np.full(x.shape, 1e9)
    p = STREAM
    for q, r in zip(p[:-1], p[1:]):
        d = r - q
        L = np.hypot(*d)
        t = np.clip(((x - q[0]) * d[0] + (z - q[1]) * d[1]) / L ** 2, 0, 1)
        e = np.hypot(x - q[0] - d[0] * t, z - q[1] - d[1] * t)
        m = e < best
        best[m] = e[m]
        fx[m], fz[m] = d[0] / L, d[1] / L
    speed = np.clip(1 - best / 6.2, 0, 1) ** .6
    return fx * speed, fz * speed, best


def sector_arrays(t, c, r, flow):
    n = int(SECTOR / CELL)
    # Sektory za krawędzią świata powtarzają jego ostatni wiersz: to tylko dalsza woda na horyzoncie.
    f, grow = int(CELL / FINE), n + 1
    t = {k: np.pad(t[k], [(0, grow * q)] * 2 + [(0, 0)] * (t[k].ndim - 2), 'edge') if grow else t[k] for k, q in (('height', 1), ('splat', f))}
    flow = [np.pad(a, (0, grow), 'edge') for a in flow]
    x0, z0 = int((c * SECTOR - 96 + WORLD) / CELL), int((r * SECTOR - 96 + WORLD) / CELL)
    h = np.pad(t['height'], 1, 'edge')[z0:z0 + n + 3, x0:x0 + n + 3]
    s = t['splat'][z0 * f:(z0 + n) * f + 1, x0 * f:(x0 + n) * f + 1][::f, ::f]
    fx, fz, foam = (a[z0:z0 + n + 1, x0:x0 + n + 1] for a in flow)
    w = np.stack([fx * 127 + 128, fz * 127 + 128, foam * 255], -1).clip(0, 255).astype('u1')
    return dict(height=np.round(h * 500).astype('<i2'), splatA=s[..., :4], splatB=s[..., 4:], water=w)


if __name__ == '__main__':
    work, out = Path(sys.argv[1]), Path(sys.argv[2])
    t = np.load(work / 'teren.npz')
    fx, fz, d = flow_field()
    h = t['height']
    # Piana: płycizny strumienia i okolice przeszkód w nurcie.
    a = noise(h.shape, CELL, 7, 41, 1)
    foam = np.clip(1.2 - np.abs(WATER - h - .35) * 3, 0, 1) * np.clip(1.4 - d / 5.5, 0, 1) * np.clip(.4 + a, 0, 1)
    total = 0
    for r in range(FIRST, LAST + 1):
        for c in range(FIRST, LAST + 1):
            total += pack.save(out / 'sektory' / f'teren_{c}_{r}.dat', dict(id=f'{c}_{r}', x=c * 64 - 96, z=r * 64 - 96), sector_arrays(t, c, r, (fx, fz, foam)))
    print('teren', round(total / 1e6, 2), 'MB')
