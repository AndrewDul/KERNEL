"""Builds KERNEL's Chapter 1 world textures from Andrew's world asset pack.

The pack's walls are painted iso panels two tiles wide. This script unwarps them
into flat textures and maps them back onto the game's own block shapes (same
canvas size and anchor as the textures the game draws in code), so collision,
depth and occlusion stay exactly as they were.

Usage: python3 -I world_pack.py <pack_root> <out_dir> [<dump_of_current_textures>]
(The optional dump - every in-game texture as PNG plus origins.json - is only used to
calibrate where the drop-in art sits; the results are kept in src/art/worldPack.ts.)
Writes <out_dir>/*.png and <out_dir>/pack.json  ({key: [file, ox, oy]}).
"""
import json
import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

PACK, OUT = sys.argv[1], sys.argv[2]
A = os.path.join(PACK, "assets")
os.makedirs(OUT, exist_ok=True)
MAN = {a["textureKey"]: a for a in json.load(open(os.path.join(PACK, "ASSET_MANIFEST.json")))["assets"]}
RESULT = {}

HW, HH = 44, 22


# ------------------------------------------------------------------ helpers
def load(key):
    return Image.open(os.path.join(PACK, MAN[key]["file"])).convert("RGBA")


def clean(img, keep_ratio=0.12, thr=24):
    """Drop small detached bits (stray fragments) and faint smoke."""
    import cv2

    a = np.asarray(img).copy()
    m = (a[..., 3] > thr).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, connectivity=8)
    if n <= 1:
        return img
    big = stats[1:, cv2.CC_STAT_AREA].max()
    keep = np.zeros(n, bool)
    for k in range(1, n):
        keep[k] = stats[k, cv2.CC_STAT_AREA] >= big * keep_ratio
    km = keep[lab]
    a[..., 3] = np.where(km, a[..., 3], 0)
    a[..., 3] = np.where(a[..., 3] <= thr, 0, a[..., 3])
    return Image.fromarray(a, "RGBA")


def unwarp(src, P0, P1, P3, tw, th):
    P0, P1, P3 = map(np.array, (P0, P1, P3))
    ex = (P1 - P0) / tw
    ey = (P3 - P0) / th
    return src.transform((tw, th), Image.AFFINE, (ex[0], ey[0], P0[0], ex[1], ey[1], P0[1]), resample=Image.BICUBIC)


def warp_onto(canvas, tex, P0, P1, P3):
    tw, th = tex.size
    P0, P1, P3 = (np.array(p, float) for p in (P0, P1, P3))
    M = np.array([[(P1 - P0)[0] / tw, (P3 - P0)[0] / th], [(P1 - P0)[1] / tw, (P3 - P0)[1] / th]])
    Mi = np.linalg.inv(M)
    c = -Mi @ P0
    layer = tex.transform(canvas.size, Image.AFFINE, (Mi[0, 0], Mi[0, 1], c[0], Mi[1, 0], Mi[1, 1], c[1]), resample=Image.BICUBIC)
    m = Image.new("L", canvas.size, 0)
    P2 = P1 + (P3 - P0)
    ImageDraw.Draw(m).polygon([tuple(P0), tuple(P1), tuple(P2), tuple(P3)], fill=255)
    al = np.minimum(np.asarray(layer.split()[3], np.float32), np.asarray(m, np.float32))
    layer.putalpha(Image.fromarray(al.astype(np.uint8)))
    canvas.alpha_composite(layer)


def shade(img, k, add=(0, 0, 0)):
    a = np.asarray(img).astype(np.float32)
    a[..., :3] = a[..., :3] * k + np.array(add, np.float32)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def vgrad(img, top, bottom):
    """Multiply by a vertical light gradient (top -> bottom)."""
    a = np.asarray(img).astype(np.float32)
    g = np.linspace(top, bottom, a.shape[0])[:, None, None]
    a[..., :3] *= g
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def auto_quad(img, inset=3, thr=250):
    a = np.asarray(img)
    al = a[..., 3] > thr
    xs = np.where(al.any(0))[0]
    x0, x1 = xs.min() + inset, xs.max() - inset

    def tb(x):
        ys = np.where(al[:, x])[0]
        return ys.min(), ys.max()

    t0, b0 = tb(x0)
    t1, _ = tb(x1)
    return (x0, t0), (x1, t1), (x0, b0)


def face_tex(key, quad=None, W=96):
    im = clean(load(key))
    P0, P1, P3 = quad or auto_quad(im)
    h = int(round((P3[1] - P0[1]) * W / (P1[0] - P0[0])))
    return unwarp(im, P0, P1, P3, W, h)


def save(key, img, ox, oy):
    fn = key.replace("@", "_") + ".png"
    img.save(os.path.join(OUT, fn), optimize=True)
    RESULT[key] = [fn, round(ox, 2), round(oy, 2)]


def vstack(parts, W=96):
    H = sum(p.height for p in parts)
    o = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    y = 0
    for p in parts:
        o.alpha_composite(p.resize((W, p.height)) if p.width != W else p, (0, y))
        y += p.height
    return o


def rs(img, h):
    return img.resize((img.width, max(1, int(round(h)))), Image.LANCZOS)


# ------------------------------------------------------------------ block geometry (same as boxCanvas/drawBox)
def block_canvas(h, pad=14):
    W = 2 * HW + pad * 2
    H = 2 * HH + h + pad * 2
    T = (HW + pad, h + pad)
    return Image.new("RGBA", (W, H), (0, 0, 0, 0)), T


def corners(T, h):
    tx, ty = T
    Tg = (tx, ty)
    R = (tx + HW, ty + HH)
    B = (tx, ty + 2 * HH)
    L = (tx - HW, ty + HH)
    up = lambda p: (p[0], p[1] - h)
    return Tg, R, B, L, up


def half(tex, k):
    """Half k (0 = left, 1 = right) of a two-tile-wide face texture."""
    w = tex.width // 2
    return tex.crop((k * w, 0, k * w + w, tex.height))


def build_block(h, right_tex, left_tex, top_tex, pi, pj, edge=(255, 255, 255, 46)):
    """right_tex / left_tex: full two-tile textures (96 x h). pi, pj: tile parity."""
    cv, T = block_canvas(h)
    Tg, R, B, L, up = corners(T, h)
    # Left face (L -> B, along i): screen-left half belongs to the even i tile.
    lt = half(left_tex, 0 if pi == 0 else 1)
    warp_onto(cv, lt, up(L), up(B), L)
    # Right face (B -> R, along j): screen-left half belongs to the odd j tile.
    rt = half(right_tex, 0 if pj == 1 else 1)
    warp_onto(cv, rt, up(B), up(R), B)
    if top_tex is not None:
        warp_onto(cv, top_tex, up(Tg), up(R), up(L))
    d = ImageDraw.Draw(cv)
    # Thin highlights on the top edges and the front corner sell the volume.
    d.line([up(L), up(B), up(R)], fill=edge, width=1)
    d.line([up(B), B], fill=(255, 255, 255, 28), width=1)
    return cv, T


# ------------------------------------------------------------------ source textures
SLAB_Q = ((32, 172), (110, 140), (32, 215))
TOP_Q = ((12, 158), (92, 124), (32, 171))


def slab_rows(key):
    f = unwarp(clean(load(key)), *SLAB_Q, 96, 48)
    return f.crop((10, 1, 92, 39)).resize((96, 38), Image.LANCZOS), f.crop((10, 38, 92, 48)).resize((96, 10), Image.LANCZOS)


def top_tex(key, dark=1.0):
    t = unwarp(clean(load(key)), *TOP_Q, 96, 30).crop((4, 2, 92, 28)).resize((48, 48), Image.LANCZOS)
    t = shade(t, 0.92 * dark)
    # Darker rim so neighbouring tops read as separate stones.
    a = np.asarray(t).astype(np.float32)
    yy, xx = np.mgrid[0:48, 0:48]
    rim = np.minimum(np.minimum(xx, 47 - xx), np.minimum(yy, 47 - yy))
    k = np.clip(0.72 + rim / 10, 0.72, 1.0)
    a[..., :3] *= k[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


ROWS = {k: slab_rows(k) for k in ("wall_0", "wall_1", "wall_2", "wall_crack")}


def wall_face(v, h=150, crack=False):
    order = ["wall_0"] * 3
    rows = []
    for n, k in enumerate(order):
        r = ROWS["wall_crack" if crack and n == 1 else k][0]
        r = Image.fromarray(np.roll(np.asarray(r), (n * 37 + v * 29) % 96, axis=1), "RGBA")
        if (n + v) % 2:
            r = ImageOps.mirror(r)
        rows.append(rs(r, 44))
    base = rs(ROWS[order[0]][1], h - 132)
    f = vstack(rows + [base])
    return vgrad(f, 0.96, 0.78)


def door_overlay(cv, key, face, s=1.0):
    """Paste the pack's tunnel arch so its opening sits on the bottom of a face."""
    im = clean(load(key))
    src = (32, 201) if face == "left" else (81, 199)
    _, R, B, L, _ = corners(T_WALL, 150)
    dst = ((L[0] + B[0]) / 2, (L[1] + B[1]) / 2) if face == "left" else ((B[0] + R[0]) / 2, (B[1] + R[1]) / 2)
    sm = im.resize((int(im.width * s), int(im.height * s)), Image.LANCZOS)
    cv.alpha_composite(sm, (int(round(dst[0] - src[0] * s)), int(round(dst[1] + 2 - src[1] * s))))


_, T_WALL = block_canvas(150)

# ------------------------------------------------------------------ Bin walls
TOPS = {k: top_tex("wall_0") for k in ("wall_0", "wall_1", "wall_2")}
for v in range(3):
    face = wall_face(v)
    for pi in (0, 1):
        for pj in (0, 1):
            cv, T = build_block(150, face, shade(ImageOps.mirror(face), 0.74), TOPS[f"wall_{v}"], pi, pj)
            save(f"wall_{v}@{pi}{pj}", cv, *T)
    cv, T = build_block(150, face, shade(ImageOps.mirror(face), 0.74), TOPS[f"wall_{v}"], 0, 1)
    save(f"wall_{v}", cv, *T)

crack = wall_face(1, crack=True)
cv, T = build_block(150, crack, shade(ImageOps.mirror(crack), 0.74), TOPS["wall_1"], 0, 1)
save("wall_crack", cv, *T)

# Roof: only the top face, at wall height.
cv, T = block_canvas(150)
Tg, R, B, L, up = corners(T, 150)
warp_onto(cv, TOPS["wall_0"], up(Tg), up(R), up(L))
save("roof", cv, *T)

# Doorways: plain block + the pack's arch on the open face.
face = wall_face(0)
cv, T = build_block(150, face, shade(ImageOps.mirror(face), 0.74), TOPS["wall_0"], 0, 1)
door_overlay(cv, "wall_door", "left")
save("wall_door", cv, *T)
cv, T = build_block(150, face, shade(ImageOps.mirror(face), 0.74), TOPS["wall_0"], 0, 1)
door_overlay(cv, "wall_door_r", "right")
save("wall_door_r", cv, *T)

# ------------------------------------------------------------------ Old Office (outside)
BUILDING_H = 210
fac = face_tex("bwall_0")  # 96 x ~124, three window rows
band = fac.crop((0, 57, 96, 94))
building = vstack([fac.crop((0, 0, 96, 57)), band, fac.crop((0, 57, 96, fac.height))])
building = rs(building, BUILDING_H)
roof_top = shade(TOPS["wall_0"], 0.62, (6, 4, 18))
for pi in (0, 1):
    for pj in (0, 1):
        for v in range(3):
            cv, T = build_block(BUILDING_H, building, shade(ImageOps.mirror(building), 0.72), roof_top, pi, pj)
            save(f"bwall_{v}@{pi}{pj}", cv, *T)
for v in range(3):
    cv, T = build_block(BUILDING_H, building, shade(ImageOps.mirror(building), 0.72), roof_top, 0, 1)
    save(f"bwall_{v}", cv, *T)
door = face_tex("bwall_door")  # 96 x ~74, door right of centre
dcrop = door.crop((33, 0, 81, door.height))
door_face = building.copy()
door_face.paste(Image.new("RGBA", (96, door.height), (0, 0, 0, 0)), (0, BUILDING_H - door.height))
door_face.alpha_composite(dcrop.resize((48, door.height)), (0, BUILDING_H - door.height))
door_face.alpha_composite(dcrop.resize((48, door.height)), (48, BUILDING_H - door.height))
cv, T = build_block(BUILDING_H, door_face, shade(ImageOps.mirror(building), 0.72), roof_top, 0, 1)
save("bwall_door", cv, *T)

# ------------------------------------------------------------------ Old Office (rooms)
upper = vstack([rs(ROWS["wall_0"][0], 37), rs(ImageOps.mirror(ROWS["wall_0"][0]), 37)])
upper = shade(upper, 0.9)


def interior(key):
    p = face_tex(key)
    f = vstack([upper, p])
    return rs(f, 150)


for v, key in enumerate(("iwall_0", "iwall_1")):
    f = interior(key)
    for pi in (0, 1):
        for pj in (0, 1):
            cv, T = build_block(150, f, shade(ImageOps.mirror(f), 0.8), TOPS["wall_0"], pi, pj)
            save(f"iwall_{v}@{pi}{pj}", cv, *T)
    cv, T = build_block(150, f, shade(ImageOps.mirror(f), 0.8), TOPS["wall_0"], 0, 1)
    save(f"iwall_{v}", cv, *T)

plain = interior("iwall_0")
LIFT_Q = ((9, 144), (94, 116), (9, 210))
for key, cx in (("iwall_exit", 57), ("iwall_lift", 50)):
    f = rs(vstack([upper, face_tex(key, LIFT_Q if key == "iwall_lift" else None)]), 150)
    c = f.crop((cx - 24, 0, cx + 24, 150))
    both = Image.new("RGBA", (96, 150))
    both.alpha_composite(c, (0, 0))
    both.alpha_composite(c, (48, 0))
    cv, T = build_block(150, both, shade(ImageOps.mirror(plain), 0.8), TOPS["wall_0"], 0, 1)
    save(key, cv, *T)

# Hand-tuned scale / grounding for a few pieces whose old shape was very different.
SCALE = {"panel": 1.45, "panel_on": 1.45, "container": 1.0, "container_open": 1.0, "bed": 0.95, "desk": 1.0,
         "rack_0": 1.0, "rack_1": 1.0, "chest": 0.85, "chest_open": 0.85, "warden": 1.0, "warden_on": 1.0,
         "scanner": 0.9, "scanner_alert": 0.9, "brokenbot": 0.95, "heap_0": 1.0, "heap_1": 1.0, "heap_2": 1.0,
         "heap_3": 1.0, "heap_4": 1.0, "heap_5": 1.0, "tall_0": 1.0, "tall_1": 1.0, "tall_2": 1.0}
LIFT = {}
# ------------------------------------------------------------------ floors and drop-in art
CUR = sys.argv[3] if len(sys.argv) > 3 else None  # dump of the current in-game textures (for calibration)
for k in ("floor_0", "floor_1", "floor_2", "floor_3", "floor_cave", "floor_server", "floor_office"):
    save(k, load(k).resize((90, 46), Image.LANCZOS), 45, 23)

FLAT = {"puddle", "shards", "plate", "cable", "dust_0", "dust_1", "dust_2", "ripple", "move_marker", "select_ring",
        "cave_glow", "server_glow", "mote", "raindrop", "laser", "shadow", "select_arrow", "beam"}
SKIP = set(RESULT) | {"stairs_up", "stairs_down", "mol_0", "mol_1", "cat", "cat_glitch", "cliff"}
if CUR:
    ORG = json.load(open(os.path.join(CUR, "origins.json")))["o"]
    for k, a in MAN.items():
        if k in SKIP or a["category"] == "structures" or k.startswith("pix"):
            continue
        im = clean(load(k), keep_ratio=0.08)
        cpath = os.path.join(CUR, k + ".png")
        if not os.path.exists(cpath) or k not in ORG:
            # New key: use the manifest origin.
            save(k, im, a["origin"]["x"] * im.width, a["origin"]["y"] * im.height)
            continue
        cur = Image.open(cpath).convert("RGBA")
        cox, coy = ORG[k][0] * cur.width, ORG[k][1] * cur.height
        if k in FLAT:
            if im.size != cur.size:
                im = im.resize(cur.size, Image.LANCZOS)
            save(k, im, cox, coy)
            continue
        cb = cur.getbbox(); pb = im.getbbox()
        ch, cw = cb[3] - cb[1], cb[2] - cb[0]
        ph, pw = pb[3] - pb[1], pb[2] - pb[0]
        s = SCALE.get(k) or min(ch / ph, cw * 1.35 / pw)
        s = max(s, 0.5)
        if abs(s - 1) > 0.02:
            im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
            pb = im.getbbox()
        # Bottom-centre of the new art sits where the old art's bottom-centre was.
        dx = (cb[0] + cb[2]) / 2 - cox
        dy = cb[3] - coy
        ox = (pb[0] + pb[2]) / 2 - dx
        oy = pb[3] - dy - LIFT.get(k, 0)
        save(k, im, ox, oy)

json.dump(RESULT, open(os.path.join(OUT, "pack.json"), "w"), indent=0)
print(len(RESULT), "textures")
