"""Second pass over the world textures: darker, moodier art with neon accents
(the look of KERNEL's first neon version), clearer office doors, a nicer cave
floor, Mól's panel facing the room and junk towers that wall the Bin in.

Usage: python3 -I neon_pass.py <out_dir>   (run after world_pack.py and npc_rig.py)
"""
import json
import math
import os
import random
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps

OUT = sys.argv[1]
P = json.load(open(os.path.join(OUT, "pack.json")))
HW, HH = 44, 22
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

CYAN = (0, 240, 255)
PINK = (255, 61, 242)
GREEN = (125, 255, 107)
AMBER = (255, 179, 71)
VIOLET = (170, 110, 255)


def path(k):
    return os.path.join(OUT, P[k][0])


def load(k):
    return Image.open(path(k)).convert("RGBA")


def save(k, img, ox=None, oy=None):
    if k not in P:
        P[k] = [k.replace("@", "_") + ".png", ox, oy]
    if ox is not None:
        P[k][1], P[k][2] = round(ox, 2), round(oy, 2)
    img.save(path(k), optimize=True)


def dim(img, k, keep=0.95):
    """Darken, but keep glowing bits (lights, screens) bright."""
    a = np.asarray(img).astype(np.float32)
    rgb = a[..., :3] / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    glow = np.clip((s - 0.42) / 0.2, 0, 1) * np.clip((mx - 0.55) / 0.2, 0, 1)
    f = k * (1 - glow) + keep * glow
    a[..., :3] *= f[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def tint(img, col, amt):
    a = np.asarray(img).astype(np.float32)
    a[..., :3] = a[..., :3] * (1 - amt) + np.array(col, np.float32) * amt * (a[..., :3].mean(-1, keepdims=True) / 255 + 0.3)
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def glow_lines(size, lines, col, width=2, blur=3, strength=1.0, core=True):
    """Neon strokes: a blurred halo plus a bright core."""
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for pts, a in lines:
        d.line(pts, fill=col + (int(255 * a),), width=width + 2)
    halo = layer.filter(ImageFilter.GaussianBlur(blur))
    out = Image.new("RGBA", size, (0, 0, 0, 0))
    for _ in range(2):
        out.alpha_composite(halo)
    if core:
        c = Image.new("RGBA", size, (0, 0, 0, 0))
        dc = ImageDraw.Draw(c)
        for pts, a in lines:
            dc.line(pts, fill=tuple(min(255, int(v * 0.5 + 128)) for v in col) + (int(230 * a * strength),), width=max(1, width - 1))
        out.alpha_composite(c)
    return out


def block_pts(k, h):
    _, ox, oy = P[k]
    T = (ox, oy)
    R = (ox + HW, oy + HH)
    B = (ox, oy + 2 * HH)
    L = (ox - HW, oy + HH)
    up = lambda p: (p[0], p[1] - h)
    return T, R, B, L, up


def neon_block(k, h, top_col, base_col, k_dim, corner=True):
    img = dim(load(k), k_dim)
    T, R, B, L, up = block_pts(k, h)
    lines = [([up(L), up(B), up(R)], 0.9)]
    if corner:
        lines.append(([up(B), B], 0.35))
    img.alpha_composite(glow_lines(img.size, lines, top_col, width=2, blur=2.5))
    img.alpha_composite(glow_lines(img.size, [([L, B, R], 0.55)], base_col, width=2, blur=3, core=False))
    save(k, img)


def outline_glow(img, col, a=0.6, grow=3, blur=3):
    al = img.split()[3]
    big = al.filter(ImageFilter.MaxFilter(grow * 2 + 1))
    ring = ImageChops.subtract(big, al)
    halo = Image.new("RGBA", img.size, col + (0,))
    halo.putalpha(ring.filter(ImageFilter.GaussianBlur(blur)).point(lambda v: int(min(255, v * 1.6 * a))))
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.alpha_composite(halo)
    out.alpha_composite(img)
    return out


def pad(img, ox, oy, m):
    o = Image.new("RGBA", (img.width + 2 * m, img.height + 2 * m), (0, 0, 0, 0))
    o.alpha_composite(img, (m, m))
    return o, ox + m, oy + m


# ------------------------------------------------------------------ walls, building, rooms
for k in list(P):
    base = k.split("@")[0]
    if base.startswith("wall_") or base == "roof":
        if base == "roof":
            img = dim(load(k), 0.55)
            T, R, B, L, up = block_pts(k, 150)
            img.alpha_composite(glow_lines(img.size, [([up(L), up(B), up(R)], 0.6)], CYAN, blur=2.5))
            save(k, img)
        else:
            neon_block(k, 150, CYAN, PINK, 0.58)
    elif base.startswith("bwall_"):
        neon_block(k, 210, CYAN, VIOLET, 0.62)
    elif base in ("iwall_0", "iwall_1"):
        neon_block(k, 150, VIOLET, CYAN, 0.6)


def door_sign(k, col, label, frame_box, sign_y):
    """Bright neon frame around the doorway on the room-facing (right) face, plus a sign."""
    img = load(k)
    T, R, B, L, up = block_pts(k, 150)
    # Right face: u along B->R (0..1), v down from the top (0..150).
    def fp(u, v):
        return (B[0] + (R[0] - B[0]) * u, B[1] - 150 + (R[1] - B[1]) * u + v)
    u0, u1, v0 = frame_box
    frame = [fp(u0, 150), fp(u0, v0), fp(u1, v0), fp(u1, 150)]
    img.alpha_composite(glow_lines(img.size, [(frame, 1.0)], col, width=3, blur=3.5))
    # Light spilling out of the door onto its frame.
    if label:
        f = ImageFont.truetype(FONT, 11)
        tw = 44
        sign = Image.new("RGBA", (tw, 16), (0, 0, 0, 0))
        d = ImageDraw.Draw(sign)
        d.rounded_rectangle([0, 0, tw - 1, 15], 3, fill=(8, 10, 18, 235), outline=col + (255,))
        bb = d.textbbox((0, 0), label, font=f)
        d.text(((tw - (bb[2] - bb[0])) / 2 - bb[0], (16 - (bb[3] - bb[1])) / 2 - bb[1]), label, font=f, fill=col + (255,))
        glow = sign.filter(ImageFilter.GaussianBlur(3))
        # Shear the sign onto the face (slope -0.5).
        sh = sign.transform((tw, 16 + 22), Image.AFFINE, (1, 0, 0, 0.5, 1, -22 + 22 * 0 + 0), resample=Image.BICUBIC)
        sh = sign.transform((tw, 38), Image.AFFINE, (1, 0, 0, 0.5, 1, -22), resample=Image.BICUBIC)
        gl = glow.transform((tw, 38), Image.AFFINE, (1, 0, 0, 0.5, 1, -22), resample=Image.BICUBIC)
        cx, cy = fp((u0 + u1) / 2, sign_y)
        pos = (int(cx - tw / 2), int(cy - 19))
        img.alpha_composite(gl, pos)
        img.alpha_composite(gl, pos)
        img.alpha_composite(sh, pos)
    save(k, img)


for k in ("iwall_exit", "iwall_lift"):
    neon_block(k, 150, VIOLET, CYAN, 0.62)
door_sign("iwall_exit", GREEN, "EXIT", (0.12, 0.9, 92), 74)
door_sign("iwall_lift", CYAN, "LIFT", (0.1, 0.9, 88), 70)

# ------------------------------------------------------------------ floors
for k in ("floor_0", "floor_1", "floor_2", "floor_3"):
    save(k, dim(load(k), 0.62, keep=0.9))
save("floor_server", dim(load("floor_server"), 0.7))
save("floor_office", tint(dim(load("floor_office"), 0.6), (90, 110, 170), 0.18))


def make_cave_floor():
    """Warm, dark riveted metal plates with an amber seam - cosier than bare rock."""
    W, H = 90, 46
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    m = Image.new("L", (W, H), 0)
    dm = ImageDraw.Draw(m)
    dm.polygon([(45, 0), (90, 23), (45, 46), (0, 23)], fill=255)
    base = Image.new("RGBA", (W, H), (58, 44, 40, 255))
    d = ImageDraw.Draw(base)
    rnd = random.Random(7)
    # Four plates (2x2 in iso), each with a slightly different tone.
    def iso(u, v):
        return (45 + (u - v) * 45, (u + v) * 23)
    for pu in range(2):
        for pv in range(2):
            u0, v0 = pu * 0.5, pv * 0.5
            tone = rnd.randint(-6, 6)
            col = (66 + tone, 50 + tone, 44 + tone, 255)
            q = [iso(u0 + 0.02, v0 + 0.02), iso(u0 + 0.48, v0 + 0.02), iso(u0 + 0.48, v0 + 0.48), iso(u0 + 0.02, v0 + 0.48)]
            d.polygon(q, fill=col)
            d.line([q[0], q[1]], fill=(98, 78, 66, 255), width=1)
            d.line([q[0], q[3]], fill=(92, 72, 62, 255), width=1)
            d.line([q[1], q[2]], fill=(34, 26, 24, 255), width=1)
            d.line([q[3], q[2]], fill=(34, 26, 24, 255), width=1)
            for (uu, vv) in ((0.07, 0.07), (0.43, 0.07), (0.43, 0.43), (0.07, 0.43)):
                x, y = iso(u0 + uu, v0 + vv)
                d.ellipse([x - 1, y - 0.6, x + 1, y + 0.6], fill=(120, 98, 80, 255))
    # Grain.
    a = np.asarray(base).astype(np.float32)
    a[..., :3] += np.random.default_rng(3).normal(0, 4, a.shape[:2])[..., None]
    base = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")
    # Amber seam light along one edge.
    seam = glow_lines((W, H), [([iso(0.5, 0.0), iso(0.5, 1.0)], 0.35)], AMBER, width=1, blur=1.5)
    base.alpha_composite(seam)
    base.putalpha(m)
    return base


save("floor_cave", make_cave_floor())

# ------------------------------------------------------------------ heaps and junk with neon rims
HEAP_COLS = [PINK, CYAN, GREEN, AMBER, VIOLET, CYAN]
for n in range(6):
    k = f"heap_{n}"
    img, ox, oy = pad(dim(load(k), 0.78), P[k][1], P[k][2], 6)
    save(k, outline_glow(img, HEAP_COLS[n], a=0.5), ox, oy)
for n in range(3):
    k = f"tall_{n}"
    img, ox, oy = pad(dim(load(k), 0.74), P[k][1], P[k][2], 6)
    save(k, outline_glow(img, HEAP_COLS[(n * 2 + 1) % 6], a=0.5), ox, oy)
for k in ("monitor", "sign", "winicon", "shards", "cable", "wallcable_0", "wallcable_1", "brokenbot"):
    save(k, dim(load(k), 0.82))

# Interactive props: a faint neon rim so they read as "something to poke".
for k, col in (("printer", AMBER), ("vending", PINK), ("speaker", VIOLET), ("hourglass", CYAN), ("recycle", GREEN),
               ("calc", GREEN), ("folder", AMBER), ("shield", CYAN), ("chest", AMBER), ("chest_open", AMBER),
               ("container", PINK), ("container_open", PINK), ("warden", VIOLET), ("warden_on", GREEN)):
    img, ox, oy = pad(dim(load(k), 0.85), P[k][1], P[k][2], 5)
    save(k, outline_glow(img, col, a=0.38, grow=2, blur=2.5), ox, oy)

# ------------------------------------------------------------------ Mól's panel: face the room, plugs to the front
for k in ("panel", "panel_on"):
    img = ImageOps.mirror(load(k))
    _, ox, oy = P[k]
    img, ox, oy = pad(dim(img, 0.88), img.width - ox, oy, 5)
    save(k, outline_glow(img, CYAN if k == "panel_on" else AMBER, a=0.35, grow=2, blur=2.5), ox, oy)


# ------------------------------------------------------------------ the Bin's surroundings: junk towers with old fans
def fan(r, seed):
    rnd = random.Random(seed)
    s = r * 2 + 8
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    c = s / 2
    d.ellipse([4, 4, s - 4, s - 4], fill=(52, 54, 66, 255), outline=(120, 124, 140, 255), width=3)
    d.ellipse([10, 10, s - 10, s - 10], fill=(18, 20, 28, 255))
    blades = rnd.choice([3, 4, 5])
    off = rnd.random() * math.pi
    for b in range(blades):
        a0 = off + b * 2 * math.pi / blades
        pts = [(c, c)]
        for t in np.linspace(0, 0.9, 6):
            rr = (r - 10) * (0.25 + 0.75 * t)
            pts.append((c + math.cos(a0 + t * 0.9) * rr, c + math.sin(a0 + t * 0.9) * rr))
        pts.append((c + math.cos(a0 + 0.6) * (r - 12) * 0.3, c + math.sin(a0 + 0.6) * (r - 12) * 0.3))
        d.polygon(pts, fill=(84, 88, 104, 255))
    d.ellipse([c - 6, c - 6, c + 6, c + 6], fill=(140, 140, 150, 255))
    for g in range(-r + 12, r - 10, 7):
        d.line([(c - r + 10, c + g), (c + r - 10, c + g)], fill=(150, 154, 170, 120), width=1)
    # Squash into iso perspective.
    return img.resize((s, int(s * 0.82)), Image.LANCZOS)


def tower(seed, height=560):
    """A tall stack of junk (heaps, cubes, a fan or two) that hides what is beyond."""
    rnd = random.Random(seed)
    W = 200
    img = Image.new("RGBA", (W, height + 40), (0, 0, 0, 0))
    srcs = [load(f"heap_{n}") for n in range(6)] + [load(f"tall_{n}") for n in range(3)]
    y = height + 10
    while y > 40:
        s = rnd.choice(srcs)
        sc = rnd.uniform(0.85, 1.15)
        s = s.resize((int(s.width * sc), int(s.height * sc)), Image.LANCZOS)
        if rnd.random() < 0.5:
            s = ImageOps.mirror(s)
        x = int(W / 2 - s.width / 2 + rnd.randint(-20, 20))
        img.alpha_composite(s, (x, int(y - s.height)))
        if rnd.random() < 0.35:
            f = fan(rnd.randint(22, 34), rnd.random())
            img.alpha_composite(f, (int(W / 2 - f.width / 2 + rnd.randint(-40, 40)), int(y - s.height * 0.7)))
        y -= int(s.height * rnd.uniform(0.45, 0.6))
    # Higher = further into the dark.
    a = np.asarray(img).astype(np.float32)
    g = np.linspace(0.28, 0.62, a.shape[0])[:, None, None]
    a[..., :3] *= g
    img = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")
    return img


for n in range(4):
    t = tower(100 + n)
    save(f"junktower_{n}", t, t.width / 2, t.height - 30)

json.dump(P, open(os.path.join(OUT, "pack.json"), "w"), indent=0)
print("neon pass ok", len(P))
