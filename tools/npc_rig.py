"""Mól (recoloured yellow) and cat animations from single painted frames.

Usage: python3 -I npc_rig.py <pack_root> <out_dir>
Adds sheets and textures to <out_dir> and merges them into <out_dir>/pack.json.
"""
import colorsys
import json
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw

PACK, OUT = sys.argv[1], sys.argv[2]
CH = os.path.join(PACK, "assets", "characters")


def load(name):
    return Image.open(os.path.join(CH, name + ".png")).convert("RGBA")


def clean(img, keep_ratio=0.1):
    a = np.asarray(img).copy()
    m = (a[..., 3] > 24).astype(np.uint8)
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n > 1:
        big = st[1:, cv2.CC_STAT_AREA].max()
        keep = np.array([False] + [st[k, cv2.CC_STAT_AREA] >= big * keep_ratio for k in range(1, n)])
        a[..., 3] = np.where(keep[lab], a[..., 3], 0)
    return Image.fromarray(a, "RGBA")


def yellow(img):
    """Turn the off-white plating into a warm, worn yellow; keep scarf, bags, lights and dark parts."""
    a = np.asarray(img).astype(np.float32) / 255
    rgb = a[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    v = mx
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    # Plating: bright and fairly grey (beige). Purple patches have b > g, skip them.
    plating = np.clip((v - 0.38) / 0.25, 0, 1) * np.clip((0.32 - s) / 0.14, 0, 1) * (b <= g + 0.04)
    hue, sat = 0.118, 0.62
    out = np.zeros_like(rgb)
    flat_v = v.reshape(-1)
    flat_s = (sat * (0.75 + 0.25 * np.clip(s / 0.3, 0, 1))).reshape(-1)
    conv = np.array([colorsys.hsv_to_rgb(hue, ss, vv * 0.98) for ss, vv in zip(flat_s, flat_v)]).reshape(rgb.shape)
    out = rgb * (1 - plating[..., None]) + conv * plating[..., None]
    a[..., :3] = out
    return Image.fromarray(np.clip(a * 255, 0, 255).astype(np.uint8), "RGBA")


def take(base, mask):
    p = base.copy()
    p[..., 3] *= mask
    return p


def to_img(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def comp(mask, seed):
    n, lab = cv2.connectedComponents(mask.astype(np.uint8), connectivity=8)
    v = lab[seed[1], seed[0]]
    return lab == v if v else mask


def rect(shape, x0, y0, x1, y1):
    m = np.zeros(shape, bool)
    m[y0:y1, x0:x1] = True
    return m


def poly(shape, pts):
    m = Image.new("L", (shape[1], shape[0]), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m) > 0


def inpaint(layer, hole, fill_alpha):
    rgb = np.clip(layer[..., :3], 0, 255).astype(np.uint8)
    out = layer.copy()
    if hole.any():
        r2 = cv2.inpaint(np.ascontiguousarray(rgb[..., ::-1]), hole.astype(np.uint8) * 255, 4, cv2.INPAINT_TELEA)[..., ::-1]
        out[..., :3] = np.where(hole[..., None], r2, out[..., :3])
        out[..., 3] = np.where(hole & fill_alpha, 255, np.where(hole, 0, out[..., 3]))
    return out


def place(canvas, layer, pivot, angle=0.0, dx=0.0, dy=0.0, sx=1.0, sy=1.0, off=(0, 0)):
    img = to_img(layer) if isinstance(layer, np.ndarray) else layer
    px, py = pivot
    a = math.radians(angle)
    c, s = math.cos(a), math.sin(a)
    tx, ty = px + dx + off[0], py + dy + off[1]
    ia, ib = c / sx, s / sx
    ic, id_ = -s / sy, c / sy
    coeffs = (ia, ib, px - ia * tx - ib * ty, ic, id_, py - ic * tx - id_ * ty)
    canvas.alpha_composite(img.transform(canvas.size, Image.AFFINE, coeffs, resample=Image.BICUBIC))


def sheet(frames):
    w, h = frames[0].size
    o = Image.new("RGBA", (w * len(frames), h))
    for k, f in enumerate(frames):
        o.paste(f, (k * w, 0))
    return o


RESULT = json.load(open(os.path.join(OUT, "pack.json")))


def save(key, img, ox, oy):
    fn = key + ".png"
    img.save(os.path.join(OUT, fn), optimize=True)
    RESULT[key] = [fn, round(ox, 2), round(oy, 2)]


# ------------------------------------------------------------------ Mól
mol_img = yellow(clean(load("mol_0")))
base = np.asarray(mol_img).astype(np.float32)
H, W = base.shape[:2]
al = base[..., 3] > 10
yy = np.arange(H)[:, None]
legL = comp(rect(base.shape[:2], 34, 101, 65, 128) & al, (48, 118))
legR = comp(rect(base.shape[:2], 65, 101, 95, 128) & al, (80, 108))
armL = poly(base.shape[:2], [(13, 60), (40, 58), (49, 70), (50, 112), (24, 116), (12, 100)]) & al
armR = poly(base.shape[:2], [(88, 62), (103, 62), (106, 100), (90, 102)]) & al
body = take(base, ~(legL | legR | armL | armR))
hole = (armL | armR) & poly(base.shape[:2], [(30, 40), (95, 40), (95, 108), (30, 108)])
body = inpaint(body, hole, hole)
L = [take(base, legL), take(base, legR)]
for k in range(2):
    # Hidden stretch upwards so the body bob never opens a gap above the feet.
    m = (legL, legR)[k]
    top = np.where(m.any(1))[0].min()
    row = L[k][top + 2].copy()
    for d in range(1, 7):
        L[k][top - d] = np.where(row[..., 3:4] > 0, row, L[k][top - d])
A = [take(base, armL), take(base, armR)]
SH = [(34, 66), (95, 68)]
HIP = [(48, 104), (79, 104)]
CW, CHH = 130, 140
OFF = (10, 6)
FEET = (55 + OFF[0], 120 + OFF[1])


def mol_frame(ph, walk):
    cv = Image.new("RGBA", (CW, CHH))
    s, c = math.sin(ph), math.cos(ph)
    if walk:
        bob = -2.2 * abs(c)
        tilt = 2.6 * s
        for k, sign in ((0, 1), (1, -1)):
            lift = 5.5 * max(0.0, sign * c)
            place(cv, L[k], HIP[k], dx=2.6 * sign * s, dy=1.2 * sign * s - lift, off=OFF)
        place(cv, body, FEET, angle=tilt, dy=bob, off=(OFF[0], OFF[1]))
        for k, sign in ((0, 1), (1, -1)):
            place(cv, A[k], SH[k], angle=-9 * sign * s + tilt, dy=bob, off=OFF)
    else:
        bob = -1.2 * (0.5 - 0.5 * math.cos(ph))
        for k in range(2):
            place(cv, L[k], HIP[k], off=OFF)
        place(cv, body, FEET, dy=bob, sy=1 + 0.012 * math.sin(ph), off=OFF)
        for k, sign in ((0, 1), (1, -1)):
            place(cv, A[k], SH[k], angle=1.5 * sign * math.sin(ph), dy=bob, off=OFF)
    return cv


walk = [mol_frame(2 * math.pi * k / 8, True) for k in range(8)]
idle = [mol_frame(2 * math.pi * k / 4, False) for k in range(4)]
sheet(walk).save(os.path.join(OUT, "mol_walk.png"), optimize=True)
sheet(idle).save(os.path.join(OUT, "mol_idle.png"), optimize=True)
save("mol_0", idle[0], *FEET)
from PIL import ImageOps
save("mol_1", ImageOps.mirror(idle[0]), CW - FEET[0], FEET[1])

# ------------------------------------------------------------------ cat
cat = clean(load("cat"), keep_ratio=0.25)
cb = np.asarray(cat).astype(np.float32)
ca = cb[..., 3] > 10
tail = poly(cb.shape[:2], [(4, 18), (30, 18), (34, 40), (30, 52), (4, 52)]) & ca
paws_f = rect(cb.shape[:2], 34, 46, 50, 56) & ca
paws_b = rect(cb.shape[:2], 50, 46, 68, 56) & ca
cbody = take(cb, ~(tail | paws_f | paws_b))
T = take(cb, tail)
PF, PB = take(cb, paws_f), take(cb, paws_b)
TB = (31, 44)  # tail base
CF = (35, 52)  # feet centre
COFF = (5, 4)
CCW, CCH = 80, 76


def cat_frame(ph, walk):
    cv = Image.new("RGBA", (CCW, CCH))
    s, c = math.sin(ph), math.cos(ph)
    if walk:
        hop = -2.4 * abs(s)
        place(cv, T, TB, angle=14 * s, dy=hop, off=COFF)
        place(cv, PB, (58, 50), dx=1.5 * c, dy=-2.2 * max(0.0, -s), off=COFF)
        place(cv, cbody, CF, angle=-2.5 * c, dy=hop, sx=1 + 0.03 * abs(s), sy=1 - 0.03 * abs(s), off=COFF)
        place(cv, PF, (42, 50), dx=-1.5 * c, dy=-2.2 * max(0.0, s), off=COFF)
    else:
        place(cv, T, TB, angle=7 * math.sin(ph), off=COFF)
        place(cv, PB, (58, 50), off=COFF)
        place(cv, cbody, CF, sy=1 + 0.015 * math.sin(ph), off=COFF)
        place(cv, PF, (42, 50), off=COFF)
    return cv


cwalk = [cat_frame(2 * math.pi * k / 6, True) for k in range(6)]
cidle = [cat_frame(2 * math.pi * k / 6, False) for k in range(6)]
sheet(cwalk).save(os.path.join(OUT, "cat_walk.png"), optimize=True)
sheet(cidle).save(os.path.join(OUT, "cat_idle.png"), optimize=True)
CFEET = (CF[0] + COFF[0], CF[1] + COFF[1] + 1)
save("cat", cidle[0], *CFEET)
g = clean(load("cat_glitch"), keep_ratio=0.25)
gc = Image.new("RGBA", (CCW, CCH))
gc.alpha_composite(g, COFF)
save("cat_glitch", gc, *CFEET)

json.dump(RESULT, open(os.path.join(OUT, "pack.json"), "w"), indent=0)
json.dump({"mol": [CW, CHH, FEET[0], FEET[1]], "cat": [CCW, CCH, CFEET[0], CFEET[1]]}, open(os.path.join(OUT, "npc.json"), "w"))
print("ok")
