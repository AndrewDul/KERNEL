"""Teren wsi: wysokości, mieszanka materiałów i woda.

    py -3.11 tools/village/terrain.py <katalog roboczy>

Zapisuje teren.npz, z którego korzystają pozostałe skrypty. Jedna funkcja wysokości obejmuje cały
świat, dlatego sąsiednie sektory zawsze mają na granicy te same wartości.
"""
import sys
from pathlib import Path

import cv2
import numpy as np
from scipy.ndimage import gaussian_filter

from plan import (BRIDGE, BUILDINGS, CABINET, CELLAR, LINDEN, PATHS, PIER, SHORE, STREAM, STREAM_HALF, WATER, WELL,
                  WORLD, chaikin, lot, segment_distance, world, x_at)

CELL = .5
FINE = .25
LAYERS = ['grass', 'meadow', 'path', 'mud', 'sand', 'litter', 'soil', 'cobble']


def axis(step):
    return np.arange(-WORLD, WORLD + step / 2, step)


def field(step):
    a = axis(step)
    x, z = np.meshgrid(a, a)
    return x, z


def noise(shape, step, wave, seed, slope=1.4):
    """Szum o fali `wave` metrów, od −1 do 1."""
    n = 2048
    f = np.hypot(np.fft.rfftfreq(n, step), np.fft.fftfreq(n, step)[:, None])
    low = 1 / wave
    amp = np.where(f < 1e-9, 0, np.maximum(f, low) ** -(slope + 1)) * np.exp(-(low / np.maximum(f, 1e-9)) ** 2 * .5)
    a = np.fft.irfft2(np.fft.rfft2(np.random.default_rng(seed).standard_normal((n, n))) * amp, s=(n, n))[:shape[0], :shape[1]]
    return np.clip(a / (2.2 * a.std()), -1, 1)


def smooth(t, lo=0., hi=1.):
    t = np.clip((t - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def path_distance(step):
    """Odległość do środka najbliższej ścieżki."""
    size = len(axis(step))
    img = np.full((size, size), 255, 'u1')
    r = np.random.default_rng(5)
    for p in PATHS:
        q = chaikin(p, 3, .14)
        # Lekkie wężykowanie, bo wydeptana ścieżka nie jest prosta. Końce i drzwi zostają na miejscu.
        t = np.linspace(0, 1, len(q))
        length = np.linalg.norm(np.diff(q, axis=0), axis=1).sum()
        sway = np.sin(t * length / 5.5 + r.random() * 6) * .28 * np.sin(np.pi * t) ** .5
        n = np.gradient(q, axis=0)
        n = np.stack([-n[:, 1], n[:, 0]], 1) / np.maximum(1e-9, np.linalg.norm(n, axis=1))[:, None]
        q = q + n * sway[:, None]
        cv2.polylines(img, [((q + WORLD) / step * 16 + 0).round().astype(np.int32)], False, 0, 1, cv2.LINE_8, 4)
    return cv2.distanceTransform(img, cv2.DIST_L2, 5) * step


def box_distance(x, z, x0, z0, x1, z1):
    dx = np.maximum(np.maximum(x0 - x, x - x1), 0)
    dz = np.maximum(np.maximum(z0 - z, z - z1), 0)
    return np.hypot(dx, dz)


def footprint(b):
    c, s = world(b['srodek']), np.array(b['rozmiar']) / 2
    # Obrys w planie podaje szerokość i głębokość już w osiach mapy.
    return c[0] - s[0], c[1] - s[1], c[0] + s[0], c[1] + s[1]


def build():
    x, z = field(CELL)
    shape = x.shape
    big = noise(shape, CELL, 62, 1, 1.8)
    mid = noise(shape, CELL, 21, 2, 1.6)
    small = noise(shape, CELL, 5, 3, 1.2)
    h = .55 + .75 * big + .28 * mid
    # Skraj wsi łagodnie się podnosi: pola na zachodzie, las na północy i pagórek na południu.
    h += 2.6 * smooth(-x, 78, 150) + 2.2 * smooth(-z, 82, 150) * (x < 90) + 1.1 * smooth(z, 60, 150)
    h += 1.5 * np.exp(-(((x - 6) / 17) ** 2 + ((z - 74) / 13) ** 2)) + 1.2 * np.exp(-(((x + 34) / 14) ** 2 + ((z - 70) / 12) ** 2))
    h += 1.3 * np.exp(-(((x - 46) / 9) ** 2 + ((z - 44) / 16) ** 2)) + .9 * np.exp(-(((x + 80) / 10) ** 2 + ((z + 6) / 20) ** 2))
    h = np.maximum(h, .12 + .1 * mid)
    points = np.stack([x, z], -1)

    ds = segment_distance(points, STREAM) + .35 * mid + .25 * small
    lake = x - x_at(SHORE, z) + .9 * mid + .5 * small
    pads = {}
    # Plac i podwórka są prawie płaskie.
    dp = path_distance(CELL)
    calm = np.exp(-(((x + 30) / 26) ** 2 + ((z + 2) / 20) ** 2))
    h = h * (1 - .75 * calm) + .42 * .75 * calm
    soft = gaussian_filter(h, 3 / CELL)
    h += (soft - h) * smooth(-dp, -4, -1)
    for key, b in BUILDINGS.items():
        r = footprint(b)
        inside = (x > r[0]) & (x < r[2]) & (z > r[1]) & (z < r[3])
        pads[key] = float(np.clip(np.median(h[inside]), .3, 3))
        w = 1 - smooth(box_distance(x, z, *r), .9, 5.5 if key != 'M' else 4)
        h += (pads[key] - h) * w
    for p, r in ((WELL, 3.2), (CABINET, 1.6), (LINDEN, 4.5)):
        d = np.hypot(x - p[0], z - p[1])
        level = float(h[np.unravel_index(d.argmin(), d.shape)])
        h += (level - h) * (1 - smooth(d, r, r + 2.5)) * .85
    # Ziemianka: zbocze na północ od młyna.
    h += 1.9 * np.exp(-(((x - CELLAR[0]) / 3.4) ** 2 + ((z - CELLAR[1] + 2.2) / 2.6) ** 2)) * smooth(ds, 6, 8.5)

    # Koryto strumienia i misa jeziora.
    bed = WATER - 1.05 - .18 * small
    bank = smooth(ds, STREAM_HALF - 2.1, STREAM_HALF + 2.0)
    h = np.where(ds < STREAM_HALF + 2.0, bed + (h - bed) * bank, h)
    shore = -lake
    sandy = WATER + .13 * shore
    under = WATER - np.minimum(3.4, .17 * -shore + .006 * shore ** 2)
    h = np.where(shore < 0, under, np.minimum(h, sandy + (h - sandy) * smooth(shore, 2.2, 7.5)))
    # Dojścia do mostu i mola: brzeg podnosi się do poziomu desek.
    for p, reach in ((BRIDGE[0], 2.2), (BRIDGE[1], 2.2), (PIER[0], 1.8)):
        d = np.hypot((x - p[0]) * .8, z - p[1])
        w = 1 - smooth(d, reach, reach + 2.6)
        h = np.maximum(h, h + (.34 - h) * w)
    h -= .06 * (1 - smooth(dp, .4, 1.7)) * (ds > STREAM_HALF + 1)
    h += .035 * small * smooth(dp, .8, 2.5) * (h > WATER)
    return x, z, h.astype('f4'), ds, lake, pads


def materials(h):
    """Udziały ośmiu materiałów na siatce 25 cm."""
    x, z = field(FINE)
    shape = x.shape
    points = np.stack([x, z], -1)
    n1, n2, n3 = noise(shape, FINE, 9, 11, 1.2), noise(shape, FINE, 2.2, 12, 1), noise(shape, FINE, 34, 13, 1.5)
    hh = cv2.resize(h, (shape[1] * 2 - 1, shape[0] * 2 - 1))[:shape[0], :shape[1]] if h.shape == shape else \
        cv2.remap(h, ((x + WORLD) / CELL).astype('f4'), ((z + WORLD) / CELL).astype('f4'), cv2.INTER_LINEAR)
    dp = path_distance(FINE)
    ds = segment_distance(points[::2, ::2], STREAM)
    ds = cv2.resize(ds.astype('f4'), shape[::-1])
    lake = x - x_at(SHORE, z)
    w = {k: np.zeros(shape, 'f4') for k in LAYERS}
    w['path'] = 1 - smooth(dp + .30 * n2 + .22 * n1, .25, 1.1)
    # Bliżej wsi trawa jest krótka, dalej rosną łąki.
    centre = np.exp(-(((x + 24) / 40) ** 2 + ((z + 2) / 34) ** 2) ** 2)
    w['meadow'] = smooth(.62 - 1.1 * centre + .55 * n3 + .3 * n1, .1, .75)
    forest = np.maximum(smooth(-z + 9 * n3 + 4 * n1, 77, 84),
                        smooth(x, 22, 27) * smooth(-x_at(SHORE, z) + 1 + x < 0, 0, 1) * smooth(-z + 4 * n3 + 2 * n1, 68, 74))
    w['litter'] = forest * smooth(.72 + .5 * n1, .2, .8)
    wet = hh - WATER
    w['mud'] = (1 - smooth(wet + .12 * n2, .16, .5)) * (1 - smooth(lake, -14, -9))
    w['sand'] = (1 - smooth(wet + .1 * n2, .3, .75)) * smooth(lake, -14, -9)
    wheat = box_distance(x, z, -94, 3, -83.4, 31) <= 0
    fields = (x < -100) & (x > -156) & (np.abs(z - 10) < 62)
    w['soil'] = ((wheat | fields) * .9).astype('f4')
    beds = garden_beds()
    for r in beds:
        w['soil'] = np.maximum(w['soil'], 1 - smooth(box_distance(x, z, *r) + .1 * n2, 0, .3))
    d = np.hypot(x - WELL[0], z - WELL[1])
    w['cobble'] = 1 - smooth(d + .35 * n2, 3.0, 3.7)
    door = np.zeros(shape, 'f4')
    for key, b in BUILDINGS.items():
        r = footprint(b)
        # Wydeptana ziemia przy ścianach.
        door = np.maximum(door, .75 * (1 - smooth(box_distance(x, z, *r) + .3 * n2 + .2 * n1, .15, .9)))
    w['path'] = np.maximum(w['path'], door)
    bare = np.hypot(x - LINDEN[0], z - LINDEN[1])
    w['path'] = np.maximum(w['path'], .55 * (1 - smooth(bare + .8 * n1, 2.2, 4)))
    left = np.ones(shape, 'f4')
    out = np.zeros(shape + (8,), 'f4')
    for k in ('cobble', 'mud', 'sand', 'path', 'soil', 'litter', 'meadow'):
        out[..., LAYERS.index(k)] = np.clip(w[k], 0, 1) * left
        left *= 1 - np.clip(w[k], 0, 1)
    out[..., 0] = left
    return out, dp.astype('f4'), forest.astype('f4'), ds, lake.astype('f4')


def garden_beds():
    """Grządki na posesjach. Prostokąty w metrach świata."""
    b = BUILDINGS['05']
    x0, z0, x1, z1 = lot(b)
    rows = [(x0 + .5, z0 + .45, x1 - 2.2, z0 + 1.25), (x0 + .5, z0 + 1.65, x1 - 2.2, z0 + 2.45),
            (x0 + .5, z1 - 1.25, x1 - 2.2, z1 - .45), (x0 + .5, z1 - 2.45, x1 - 2.2, z1 - 1.65)]
    b = BUILDINGS['09']
    x0, z0, x1, z1 = lot(b)
    rows += [(x1 - 2.3, z0 + 1, x1 - .5, z1 - 1)]
    return rows


if __name__ == '__main__':
    work = Path(sys.argv[1])
    work.mkdir(parents=True, exist_ok=True)
    x, z, h, ds, lake, pads = build()
    splat, dp, forest, stream, lakef = materials(h)
    # Płaskie place pod rozbudowanymi domami dokłada expand.py i on zapisuje teren.npz.
    np.savez(work / 'teren_baza.npz', height=h, splat=(splat * 255 + .5).astype('u1'), path=dp, forest=forest,
             stream=stream.astype('f4'), lake=lakef, pads=np.array([pads[k] for k in BUILDINGS], 'f4'), keys=np.array(list(BUILDINGS)))
    print({k: round(v, 2) for k, v in pads.items()}, h.min(), h.max())
    tones = np.array([[96, 130, 44], [140, 150, 70], [170, 135, 95], [80, 62, 44], [215, 190, 150], [110, 76, 46], [90, 66, 46], [180, 172, 155]])
    img = (splat @ tones)
    hh = cv2.resize(h, (img.shape[1], img.shape[0]))
    gx, gz = np.gradient(hh, FINE)[::-1]
    img *= np.clip(1 - .9 * gx - .5 * gz, .4, 1.5)[..., None]
    img[hh < WATER] = img[hh < WATER] * .4 + np.array([60, 110, 140]) * .6
    cv2.imwrite(str(work / 'teren.png'), img[..., ::-1].clip(0, 255).astype('u1'))
