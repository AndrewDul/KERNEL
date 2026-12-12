"""More junk heaps for the Bin, built from the world pack's own heaps so the style matches:
pieces are scaled, mirrored, re-tinted and piled into new shapes, then get the neon rim.
Each heap also gets LED points on solid junk (the game puts blinking lights there).

Usage: python3 -I heaps.py <raw_pack_dir> <out_dir>
  raw_pack_dir = output of world_pack.py *before* neon_pass.py (needs heap_*.png, tall_0.png, pack.json)
Writes jheap_0..N, jtall_0..M and heaps.json: key -> {"o": [ox, oy], "leds": [[x, y, "#rrggbb"], ...]}.
"""
import json
import os
import random
import sys

import numpy as np
from PIL import Image, ImageChops, ImageFilter, ImageOps

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
P = json.load(open(os.path.join(SRC, 'pack.json')))
CYAN, PINK, GREEN, AMBER, VIOLET = (0, 240, 255), (255, 61, 242), (125, 255, 107), (255, 179, 71), (170, 110, 255)
LED_COLS = ['#00f0ff', '#ff3df2', '#7dff6b', '#ffb347', '#aa6eff']


def load(k):
    im = Image.open(os.path.join(SRC, P[k][0])).convert('RGBA')
    return im, P[k][1], P[k][2]


def dim(img, k, keep=0.95):
    a = np.asarray(img).astype(np.float32)
    rgb = a[..., :3] / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    glow = np.clip((s - 0.42) / 0.2, 0, 1) * np.clip((mx - 0.55) / 0.2, 0, 1)
    f = k * (1 - glow) + keep * glow
    a[..., :3] *= f[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')


def tint(img, col, amt):
    """Shift the grey junk towards a material colour, leaving the glowing screens alone."""
    a = np.asarray(img).astype(np.float32)
    rgb = a[..., :3] / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    m = (1 - np.clip((s - 0.35) / 0.2, 0, 1))[..., None] * amt
    lum = a[..., :3].mean(-1, keepdims=True) / 255
    a[..., :3] = a[..., :3] * (1 - m) + np.array(col, np.float32) * (lum * 1.25) * m
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), 'RGBA')


def outline_glow(img, col, a=0.5, grow=3, blur=3):
    al = img.split()[3]
    big = al.filter(ImageFilter.MaxFilter(grow * 2 + 1))
    ring = ImageChops.subtract(big, al)
    halo = Image.new('RGBA', img.size, col + (0,))
    halo.putalpha(ring.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(min(255, v * 1.6 * a))))
    out = Image.new('RGBA', img.size, (0, 0, 0, 0))
    out.alpha_composite(halo)
    out.alpha_composite(img)
    return out


def piece(key, scale, mirror=False, material=None):
    im, ox, oy = load(key)
    if mirror:
        im = ImageOps.mirror(im)
        ox = im.width - ox
    if material:
        im = tint(im, *material)
    w, h = int(im.width * scale), int(im.height * scale)
    return im.resize((w, h), Image.LANCZOS), ox * scale, oy * scale


MATERIALS = [None, ((150, 170, 200), 0.25), ((190, 150, 120), 0.22), ((160, 130, 200), 0.28), ((140, 160, 150), 0.2)]


def compose(recipe, size, origin, rnd):
    """recipe: list of (key, scale, mirror, dx, dy) drawn back to front, placed by each piece's foot point."""
    W, H = size
    canvas = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    mat = rnd.choice(MATERIALS)
    for key, scale, mirror, dx, dy in recipe:
        im, ox, oy = piece(key, scale, mirror, mat if rnd.random() < 0.8 else rnd.choice(MATERIALS))
        canvas.alpha_composite(im, (int(origin[0] + dx - ox), int(origin[1] + dy - oy)))
    return canvas


def led_points(img, rnd, n):
    a = np.asarray(img)
    al = a[..., 3]
    solid = al > 250
    # Keep away from the silhouette edge.
    er = np.array(Image.fromarray((solid * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(9))) > 0
    lum = a[..., :3].mean(-1)
    ys, xs = np.where(er & (lum > 50))
    pts = []
    for _ in range(200):
        if len(pts) >= n or len(xs) == 0:
            break
        k = rnd.randrange(len(xs))
        x, y = int(xs[k]), int(ys[k])
        if all(abs(x - p[0]) + abs(y - p[1]) > 22 for p in pts):
            pts.append([x, y, rnd.choice(LED_COLS)])
    return pts


A, B, C, D = 'heap_0', 'heap_1', 'heap_2', 'heap_3'
HEAPS = [
    [(B, 0.62, False, -34, -16), (D, 0.62, True, 36, -14), (A, 0.72, False, 0, 0)],
    [(B, 0.6, True, 30, -18), (C, 0.82, False, -6, 0)],
    [(D, 0.74, False, -30, -4), (C, 0.68, True, 34, 2)],
    [(B, 0.52, False, 10, -30), (A, 0.8, True, 0, 0)],
    [(A, 0.6, False, -36, -14), (D, 0.82, True, 8, 0)],
    [(D, 0.58, False, 0, -26), (C, 0.82, True, 0, 0)],
    [(C, 0.62, False, 34, 0), (B, 0.76, True, -14, -4)],
    [(B, 0.46, True, 0, -38), (A, 0.64, False, -34, 0), (D, 0.64, False, 36, 2)],
    [(C, 0.6, True, -30, -16), (B, 0.6, False, 32, -12), (D, 0.66, True, 0, 4)],
    [(A, 0.58, True, 30, -22), (C, 0.6, False, -32, -10), (B, 0.62, True, 2, 2)],
    [(D, 0.86, False, 0, 0), (C, 0.4, False, -40, 6)],
    [(A, 0.86, False, 0, 0), (B, 0.42, True, 46, 4)],
]
TALLS = [
    [('tall_0', 0.86, False, 0, 0), (C, 0.6, False, -24, 8)],
    [('tall_0', 0.86, True, 0, 0), (B, 0.56, False, 30, 6)],
    [('tall_0', 0.7, False, -24, -10), (D, 0.7, True, 26, 0), (A, 0.5, False, -10, 10)],
    [(B, 0.6, False, 0, -56), (D, 0.72, False, -24, -6), (A, 0.72, True, 26, 0)],
    [('tall_0', 0.9, True, 0, 0), (D, 0.46, False, -36, 8)],
]
RIMS = [PINK, CYAN, GREEN, AMBER, VIOLET]

if __name__ == '__main__':
    meta = {}
    rnd = random.Random(2027)
    for name, recipes, size, origin, d in (('jheap', HEAPS, (220, 170), (110, 136), 0.78), ('jtall', TALLS, (220, 240), (110, 206), 0.74)):
        for i, rec in enumerate(recipes):
            img = compose(rec, size, origin, rnd)
            img = dim(img, d)
            pts = led_points(img, rnd, rnd.randint(3, 6))
            img = outline_glow(img, rnd.choice(RIMS), a=0.3)
            key = f'{name}_{i}'
            img.save(os.path.join(OUT, key + '.png'), optimize=True)
            meta[key] = {'o': list(origin), 'leds': pts}
    json.dump(meta, open(os.path.join(OUT, 'heaps.json'), 'w'), indent=1)
    print('heaps ok', len(meta))
