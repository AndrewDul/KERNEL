"""Mól walk cycles facing the camera (down-right) and facing away (up-left), from his idle frame.

Usage: python3 -I tools/mol_rig.py public/assets/world
Reads mol_idle.png (frame 0) and writes mol_walk.png (towards the camera) and mol_walkup.png (away).
The away view is the front picture with the face, the front pouch and the side bag painted over,
a backpack on his back, then mirrored (turning round flips the silhouette).
"""
import math
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageOps

DIR = sys.argv[1]
CW, CH = 130, 140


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


def rect(x0, y0, x1, y1):
    m = np.zeros((CH, CW), bool)
    m[y0:y1, x0:x1] = True
    return m


def poly(pts):
    m = Image.new("L", (CW, CH), 0)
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


def place(canvas, layer, pivot, angle=0.0, dx=0.0, dy=0.0, sx=1.0, sy=1.0):
    img = to_img(layer) if isinstance(layer, np.ndarray) else layer
    px, py = pivot
    a = math.radians(angle)
    c, s = math.cos(a), math.sin(a)
    tx, ty = px + dx, py + dy
    ia, ib = c / sx, s / sx
    ic, id_ = -s / sy, c / sy
    coeffs = (ia, ib, px - ia * tx - ib * ty, ic, id_, py - ic * tx - id_ * ty)
    canvas.alpha_composite(img.transform(canvas.size, Image.AFFINE, coeffs, resample=Image.BICUBIC))


def tidy(img):
    """Drop stray specks and hair-thin edges left by the cut-out pieces."""
    a = np.asarray(img).copy()
    m = (a[..., 3] > 60).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    keep = np.zeros(n, bool)
    if n > 1:
        keep[1:] = st[1:, cv2.CC_STAT_AREA] >= 40
    solid = keep[lab]
    near = cv2.dilate(solid.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    a[..., 3] = np.where(near, a[..., 3], 0)
    return Image.fromarray(a, "RGBA")


def sheet(frames):
    o = Image.new("RGBA", (CW * len(frames), CH))
    for k, f in enumerate(frames):
        o.paste(f, (k * CW, 0))
    return o


src = Image.open(os.path.join(DIR, "mol_idle.png")).convert("RGBA").crop((0, 0, CW, CH))
front = np.asarray(src).astype(np.float32)
alpha = front[..., 3] > 10

# Limb masks of the front picture (feet at (65, 126)).
LEG = [comp(rect(44, 107, 75, 134) & alpha, (58, 124)), comp(rect(75, 107, 105, 134) & alpha, (90, 114))]
ARM = [poly([(23, 66), (50, 64), (59, 76), (60, 118), (34, 122), (22, 106)]) & alpha,
       poly([(98, 68), (113, 68), (116, 106), (100, 108)]) & alpha]
SH = [(44, 72), (105, 74)]
HIP = [(58, 110), (89, 110)]
FEET = (65, 126)


def plating_colour(base):
    """Median colour of the yellow plating, and fine grain to paint patches with."""
    r, g, b = base[..., 0], base[..., 1], base[..., 2]
    yel = alpha & (r > 150) & (g > 120) & (b < 110) & (r > b + 60)
    return np.median(base[yel][:, :3], axis=0)


def back_view(base):
    """Paint the front picture into a back view (still facing right; mirrored afterwards)."""
    out = base.copy()
    col = plating_colour(base)
    rng = np.random.default_rng(3)
    grain = rng.normal(0, 7, (CH, CW, 1))
    # Back of the head where the visor and the eyes were.
    face = poly([(40, 36), (60, 31), (94, 34), (98, 44), (96, 56), (70, 58), (46, 57), (38, 50)]) & alpha
    filled = inpaint(out, face, face)
    shade_y = np.clip((np.arange(CH)[:, None] - 30) / 30, 0, 1)[..., None]
    smooth = cv2.GaussianBlur(filled[..., :3], (0, 0), 1.2)
    mixed = 0.55 * smooth + 0.45 * col
    out[..., :3] = np.where(face[..., None], mixed * (1.04 - 0.2 * shade_y) + grain, out[..., :3])
    # Scarf wrapped round the back of the neck.
    scarf = alpha & poly([(36, 54), (64, 58), (100, 54), (102, 64), (66, 70), (34, 64)])
    sc_rgb = np.array([112, 62, 92], np.float32)
    band = np.clip((np.arange(CH)[:, None] - 54) / 14, 0, 1)[..., None]
    out[..., :3] = np.where(scarf[..., None], sc_rgb * (1.1 - 0.35 * band) + grain * 0.6, out[..., :3])
    # A plate seam and two rivets across the back of the head.
    d = Image.new("RGBA", (CW, CH))
    dd = ImageDraw.Draw(d)
    dd.arc([42, 24, 98, 66], 200, 340, fill=(92, 70, 40, 200), width=2)
    for x, y in ((52, 44), (88, 44)):
        dd.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(110, 86, 48, 230))
    # Front pouch and wrench become plain plating.
    pouch = poly([(45, 80), (72, 80), (73, 105), (46, 106)]) & alpha & ~ARM[0]
    out[..., :3] = np.where(pouch[..., None], col * 0.9 + grain, out[..., :3])
    # The side bag moves onto the back: clear it, then strap a pack across the shoulders.
    r, g, b = base[..., 0], base[..., 1], base[..., 2]
    bag = (rect(6, 26, 37, 66) | (rect(6, 66, 24, 84) & ~ARM[0])) & ~rect(37, 0, 60, 46)
    out[..., 3] = np.where(bag, 0, out[..., 3])
    lay = to_img(out)
    lay.alpha_composite(d)
    pd = ImageDraw.Draw(lay)
    pd.rounded_rectangle([47, 62, 88, 100], radius=6, fill=(98, 66, 46, 255), outline=(52, 34, 26, 255), width=2)
    pd.rounded_rectangle([51, 66, 84, 78], radius=4, fill=(122, 84, 58, 255))
    pd.line([(53, 80), (82, 80)], fill=(60, 40, 30, 255), width=2)
    pd.rectangle([64, 82, 71, 88], fill=(170, 150, 90, 255))
    for x in (50, 85):
        pd.line([(x, 60), (x - 1, 70)], fill=(60, 40, 30, 255), width=3)
    out = np.asarray(lay).astype(np.float32)
    packm = poly([(47, 60), (89, 60), (89, 101), (47, 101)])
    py = np.clip((np.arange(CH)[:, None] - 62) / 38, 0, 1)[..., None]
    out[..., :3] = np.where(packm[..., None], out[..., :3] * (1.08 - 0.3 * py) + grain * 0.8, out[..., :3])
    out[..., :3] *= 0.93  # turned away from the light
    return out


def mirror(a):
    return a[:, ::-1].copy()


def rig(base, leg, arm, sh, hip, feet, arms_behind=False):
    body = take(base, ~(leg[0] | leg[1] | arm[0] | arm[1]))
    hole = (arm[0] | arm[1]) & rect(30, 40, 105, 114)
    body = inpaint(body, hole, hole)
    legs = [take(base, m) for m in leg]
    for k in range(2):
        top = np.where(leg[k].any(1))[0].min()
        row = legs[k][top + 2].copy()
        for d in range(1, 8):
            legs[k][top - d] = np.where(row[..., 3:4] > 0, row, legs[k][top - d])
    arms = [take(base, m) for m in arm]

    def frame(ph, toward):
        cv = Image.new("RGBA", (CW, CH))
        s, c = math.sin(ph), math.cos(ph)
        bob = -3.0 * abs(c)
        tilt = 3.0 * s
        # Legs: the swinging foot lifts clearly and moves forward; the far one is drawn first.
        order = (1, 0) if toward else (0, 1)
        for k in order:
            sign = 1 if k == 0 else -1
            lift = 8.0 * max(0.0, sign * c)
            sc = 1 + 0.04 * sign * s * (1 if toward else -1)
            place(cv, legs[k], hip[k], angle=-4 * sign * s, dx=5.0 * sign * s, dy=2.0 * sign * s * (1 if toward else -1) - lift, sx=sc, sy=sc)
        def draw_arms():
            for k in (0, 1):
                sign = 1 if k == 0 else -1
                place(cv, arms[k], sh[k], angle=-18 * sign * s + tilt, dy=bob - 1.2 * abs(s))
        # Seen from behind the arms hang at his sides, under the backpack.
        if arms_behind:
            draw_arms()
        place(cv, body, feet, angle=tilt, dy=bob)
        if not arms_behind:
            draw_arms()
        return tidy(cv)

    return frame


front_frame = rig(front, LEG, ARM, SH, HIP, FEET)
walk = [front_frame(2 * math.pi * k / 8, True) for k in range(8)]
sheet(walk).save(os.path.join(DIR, "mol_walk.png"), optimize=True)

back = mirror(back_view(front))
mx = lambda p: (CW - 1 - p[0], p[1])
# The backpack belongs to the body: cut it out of the arm pieces so it never swings with an arm.
# Only the outer part of each arm swings; the shoulders stay with the torso next to the pack.
back_arms = [mirror(ARM[0] & rect(0, 0, 44, CH)), mirror(ARM[1] & rect(97, 0, CW, CH))]
back_frame = rig(back, [mirror(m) for m in LEG], back_arms, [mx(p) for p in SH], [mx(p) for p in HIP], mx(FEET))
walkup = [back_frame(2 * math.pi * k / 8, False) for k in range(8)]
sheet(walkup).save(os.path.join(DIR, "mol_walkup.png"), optimize=True)
print("ok")
