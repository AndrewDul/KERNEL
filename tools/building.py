"""The Old Office building and the office furniture, painted for KERNEL: Restore.

Usage: python3 -I building.py <out_dir>

Building = 7 x 7 tiles, HB px tall. Its two front faces are painted flat and sheared like the walls
(the game crops one tile column each, so Pix sorts correctly in front of them); the roof is one image.
"""
import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from walls import (AMBER, CYAN, GREEN, PINK, RED, VIOLET, Canvas, cable, fan, mix, mul, pipe, shear, vent, status_panel)  # noqa: E402
from PIL import Image, ImageDraw, ImageFilter  # noqa: E402

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
META = {}
N = 7
HB = 250
TW = 44


def save(img, name, meta):
    img.save(os.path.join(OUT, name + '.png'), optimize=True)
    META[name] = meta


def facade(seed, door_col=None):
    """One face, flat: 7 tiles wide. Floors with ribbon windows, neon trims, details."""
    w = TW * N
    c = Canvas(w, HB, seed)
    concrete = (78, 76, 90)
    c.rect(0, 0, w, HB, concrete)
    # Plinth.
    c.rect(0, 0, w, 26, (46, 44, 56))
    c.rect(0, 24, w, 28, (110, 108, 124))
    floors = [(32, 76), (86, 130), (140, 184), (194, 238)]
    for fi, (a, b) in enumerate(floors):
        # Floor band (slab edge) under the windows.
        c.rect(0, a - 6, w, a, (100, 98, 114))
        c.rect(0, a - 6, w, a - 5, (60, 58, 70))
        # Ribbon window: dark glass split by mullions.
        c.rect(3, a + 2, w - 3, b - 2, (22, 26, 38))
        u = 3
        k = 0
        while u < w - 3:
            pw = 22
            if door_col is not None and fi == 0 and abs((u + pw / 2) - door_col) < 46:
                u += pw
                k += 1
                continue
            r = c.r.random()
            if r < 0.1:
                glass = mix((22, 26, 38), (255, 190, 110), 0.55)  # lit, warm
            elif r < 0.17:
                glass = mix((22, 26, 38), (90, 220, 255), 0.45)  # lit, screen glow
            elif r < 0.5:
                glass = (40, 44, 58)
            else:
                glass = (26, 30, 44)
            c.rect(u + 1, a + 3, u + pw - 1, b - 3, glass)
            # Sky reflection streak.
            c.poly([(u + 3, b - 4), (u + 8, b - 4), (u + 3, b - 14)], mix(glass, (180, 200, 230), 0.25))
            if c.r.random() < 0.15:  # blinds
                for bl in range(int(a + 6), int(b - 4), 4):
                    c.rect(u + 2, bl, u + pw - 2, bl + 1.4, mix(glass, (200, 200, 210), 0.35))
            if c.r.random() < 0.12:  # broken pane
                cu, cv = u + pw / 2, (a + b) / 2
                for t in range(5):
                    ang = t * 1.3
                    c.line([(cu, cv), (cu + math.cos(ang) * 9, cv + math.sin(ang) * 14)], (200, 210, 230), 0.6)
            c.rect(u, a + 2, u + 1.6, b - 2, (120, 118, 134))  # mullion
            u += pw
            k += 1
        c.rect(0, b - 2, w, b + 1, (96, 94, 110))
    # Pilasters every two tiles with a vertical neon trim on the corners.
    for k in range(0, N + 1, 2):
        u = min(w - 6, max(0, k * TW - 3))
        c.rect(u, 26, u + 6, HB, (92, 90, 106))
        c.rect(u, 26, u + 1.2, HB, (130, 128, 146))
    c.neon([(1.5, 28), (1.5, HB - 2)], CYAN, 1.3)
    c.neon([(w - 1.5, 28), (w - 1.5, HB - 2)], CYAN, 1.3)
    # Cornice with a violet neon band.
    c.rect(0, HB - 14, w, HB, (104, 102, 118))
    c.rect(0, HB - 14, w, HB - 12, (58, 56, 70))
    c.neon([(0, HB - 17), (w, HB - 17)], VIOLET, 1.3)
    # Dirt streaks and cables.
    for _ in range(14):
        u = c.r.uniform(0, w)
        v = c.r.uniform(40, HB - 20)
        c.line([(u, v), (u, v - c.r.uniform(10, 40))], mul(concrete, 0.72), 1)
    return c


def entrance(c, cu):
    """Glass double door with canopy, steps and a neon sign."""
    ow, oh = 64, 52
    u0 = cu - ow / 2
    c.rect(u0 - 10, 0, u0 + ow + 10, oh + 10, (58, 56, 70))
    c.rect(u0, 4, u0 + ow, oh, (20, 30, 40))
    for half in (0, 1):
        a = u0 + half * ow / 2
        c.rect(a + 2, 6, a + ow / 2 - 2, oh - 2, (60, 120, 150))
        c.rect(a + 4, 8, a + ow / 2 - 4, oh - 4, (30, 70, 96))
        c.poly([(a + 6, oh - 6), (a + 12, oh - 6), (a + 6, oh - 22)], (120, 180, 210))
        c.rect(a + (ow / 2 - 7 if half == 0 else 5), 22, a + (ow / 2 - 5 if half == 0 else 7), 34, (210, 210, 220))
    # Warm light spilling from inside.
    c.rect(u0 + 6, 6, u0 + ow - 6, 18, mix((30, 70, 96), (255, 200, 130), 0.35))
    c.neon([(u0 - 2, 3), (u0 - 2, oh + 2), (u0 + ow + 2, oh + 2), (u0 + ow + 2, 3)], CYAN, 1.8)
    # Steps.
    c.rect(u0 - 14, 0, u0 + ow + 14, 3, (120, 118, 134))
    c.rect(u0 - 10, 3, u0 + ow + 10, 5, (100, 98, 112))
    # Canopy.
    c.rect(u0 - 18, oh + 10, u0 + ow + 18, oh + 18, (40, 40, 52), outline=(130, 130, 150))
    c.neon([(u0 - 18, oh + 9), (u0 + ow + 18, oh + 9)], AMBER, 1.3)
    # Sign.
    c.rect(cu - 50, oh + 22, cu + 50, oh + 40, (16, 16, 26), outline=(90, 94, 120))
    c.text(cu, oh + 31, 'OLD OFFICE', 10, CYAN)
    # Wall lamps.
    for du in (-ow / 2 - 16, ow / 2 + 16):
        c.rect(cu + du - 3, 34, cu + du + 3, 42, (60, 60, 74))
        c.ellipse(cu + du, 38, 3, 3, fill=AMBER, glow=True)


def side_details(c, door=False):
    w = c.w
    # Fire escape ladder on one end.
    lu = c.r.uniform(w * 0.6, w * 0.8) if not door else 24
    c.rect(lu, 40, lu + 2, HB - 30, (40, 40, 50))
    c.rect(lu + 14, 40, lu + 16, HB - 30, (40, 40, 50))
    for v in range(44, HB - 30, 8):
        c.rect(lu, v, lu + 16, v + 1.5, (60, 60, 72))
    for fv in (80, 134, 188):
        c.rect(lu - 10, fv, lu + 26, fv + 3, (50, 50, 62))
        c.line([(lu - 10, fv + 3), (lu - 10, fv + 18), (lu + 26, fv + 18), (lu + 26, fv + 3)], (70, 70, 86), 1)
    # AC units hanging under windows.
    for _ in range(3):
        u = c.r.uniform(30, w - 60)
        if abs(u - lu) < 40:
            continue
        v = c.r.choice((80, 134, 188)) - 2
        c.rect(u, v - 18, u + 30, v - 2, (150, 150, 162), outline=(80, 80, 96))
        fan(c, u + 22, v - 10, 6, ring=(120, 120, 130), frame=(120, 120, 134))
        vent(c, u + 2, v - 16, 12, 12)
    # A pipe and a cable drooping between floors.
    pipe(c, c.r.uniform(w * 0.1, w * 0.3), 26, HB - 14, w=4, col=(70, 70, 84))
    cable(c, (c.r.uniform(0, w * 0.4), HB - 30), (c.r.uniform(w * 0.5, w), HB - 26), 24)


def roof(seed):
    """Roof diamond 7 x 7 tiles (616 x 308) with parapet and rooftop gear; origin = top corner."""
    S = 2
    W, H = 88 * N, 44 * N
    pad = 140
    img = Image.new('RGBA', ((W + 40) * S, (H + pad + 40) * S), (0, 0, 0, 0))
    gl = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    g = ImageDraw.Draw(gl)
    r = random.Random(seed)
    ox, oy = (W / 2 + 20), pad

    def P(i, j, h=0):
        return ((ox + (i - j) * 44) * S, (oy + (i + j) * 22 - h) * S)

    def box(i0, j0, i1, j1, h, top, left, right, h0=0):
        d.polygon([P(i0, j1, h0), P(i1, j1, h0), P(i1, j1, h), P(i0, j1, h)], fill=left)
        d.polygon([P(i1, j1, h0), P(i1, j0, h0), P(i1, j0, h), P(i1, j1, h)], fill=right)
        d.polygon([P(i0, j0, h), P(i1, j0, h), P(i1, j1, h), P(i0, j1, h)], fill=top)

    # Roof surface with gravel speckle.
    d.polygon([P(0, 0), P(N, 0), P(N, N), P(0, N)], fill=(44, 42, 54, 255))
    for _ in range(2200):
        i, j = r.uniform(0.2, N - 0.2), r.uniform(0.2, N - 0.2)
        x, y = P(i, j)
        c = r.randint(34, 70)
        d.ellipse([x - 1.2, y - 0.8, x + 1.2, y + 0.8], fill=(c, c, c + 10, 255))
    # Tar seams.
    for k in range(1, N):
        d.line([P(k, 0.3), P(k, N - 0.3)], fill=(34, 32, 42, 255), width=2)
    # Parapet: low wall along the edges.
    t, hp = 0.22, 12
    pc = ((116, 114, 130, 255), (92, 90, 106, 255), (70, 68, 82, 255))
    box(0, 0, N, t, hp, *pc)
    box(0, 0, t, N, hp, *pc)
    # Rooftop gear.
    box(1.0, 1.2, 2.6, 2.4, 26, (150, 150, 162, 255), (120, 120, 132, 255), (96, 96, 108, 255))  # AC unit
    cx, cy = P(1.8, 1.8, 26)
    d.ellipse([cx - 16 * S, cy - 8 * S, cx + 16 * S, cy + 8 * S], fill=(40, 40, 50, 255), outline=(90, 90, 100, 255), width=S)
    for k in range(6):
        a = k * math.pi / 3
        d.line([cx, cy, cx + math.cos(a) * 14 * S, cy + math.sin(a) * 7 * S], fill=(110, 110, 120, 255), width=2 * S)
    box(4.2, 1.0, 5.6, 2.0, 22, (140, 140, 152, 255), (112, 112, 124, 255), (90, 90, 102, 255))  # 2nd AC
    cx, cy = P(4.9, 1.5, 22)
    d.ellipse([cx - 13 * S, cy - 6.5 * S, cx + 13 * S, cy + 6.5 * S], fill=(40, 40, 50, 255), outline=(90, 90, 100, 255), width=S)
    # Water tank (cylinder).
    tx, ty = P(2.2, 4.6)
    for k in range(40):
        yy = ty - k * S * 1.4
        d.ellipse([tx - 26 * S, yy - 12 * S, tx + 26 * S, yy + 12 * S], fill=(96 + k // 2, 84 + k // 2, 80 + k // 2, 255))
    d.ellipse([tx - 26 * S, ty - 56 * S - 12 * S, tx + 26 * S, ty - 56 * S + 12 * S], fill=(150, 136, 128, 255), outline=(90, 80, 76, 255), width=S)
    for k in range(4):
        x = tx + (-20 + k * 13) * S
        d.line([x, ty, x, ty + 10 * S], fill=(60, 60, 70, 255), width=2 * S)
    # Vent pipes.
    for (i, j) in ((5.6, 4.0), (4.8, 5.4), (3.4, 3.0)):
        x, y = P(i, j)
        d.rectangle([x - 4 * S, y - 22 * S, x + 4 * S, y], fill=(120, 120, 134, 255))
        d.ellipse([x - 6 * S, y - 25 * S, x + 6 * S, y - 19 * S], fill=(80, 80, 92, 255))
    # Antenna mast.
    x, y = P(5.8, 5.8)
    d.line([x, y, x, y - 110 * S], fill=(140, 140, 156, 255), width=2 * S)
    for k in range(4):
        yy = y - (30 + k * 20) * S
        d.line([x - (14 - k * 3) * S, yy, x + (14 - k * 3) * S, yy - 6 * S], fill=(120, 120, 136, 255), width=S)
    META['antenna'] = [(x / S), (y / S - 110)]
    # Satellite dish.
    x, y = P(3.6, 6.0)
    d.ellipse([x - 18 * S, y - 34 * S, x + 14 * S, y - 6 * S], fill=(170, 170, 182, 255), outline=(100, 100, 114, 255), width=S)
    d.line([x - 2 * S, y - 20 * S, x + 8 * S, y], fill=(90, 90, 104, 255), width=2 * S)
    # Cables over the roof.
    # Neon edge along the roof front edges.
    g.line([P(N, 0), P(N, N), P(0, N)], fill=(155, 123, 255, 255), width=3 * S)
    out = img.resize((W + 40, H + pad + 40), Image.LANCZOS)
    glow = gl.resize(out.size, Image.LANCZOS)
    out = Image.alpha_composite(out, glow.filter(ImageFilter.GaussianBlur(4)))
    out = Image.alpha_composite(out, glow)
    save(out, 'b_roof', {'ox': ox, 'oy': oy})


def iso_prop(name, w_i, w_j, h, top, left, right, extra=None, pad=60):
    """A simple box prop standing on the floor; origin = centre of its footprint."""
    S = 2
    W = int((w_i + w_j) * 44 + 20)
    H = int((w_i + w_j) * 22 + h + pad)
    img = Image.new('RGBA', (W * S, H * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ox = 10 + w_j * 44
    oy = H - (w_i + w_j) * 22 - 6

    def P(i, j, hh=0):
        return ((ox + (i - j) * 44) * S, (oy + (i + j) * 22 - hh) * S)

    d.polygon([P(0, w_j), P(w_i, w_j), P(w_i, w_j, h), P(0, w_j, h)], fill=left)
    d.polygon([P(w_i, w_j), P(w_i, 0), P(w_i, 0, h), P(w_i, w_j, h)], fill=right)
    d.polygon([P(0, 0, h), P(w_i, 0, h), P(w_i, w_j, h), P(0, w_j, h)], fill=top)
    if extra:
        extra(d, P, S)
    out = img.resize((W, H), Image.LANCZOS)
    cx, cy = (ox + (w_i - w_j) * 22), (oy + (w_i + w_j) * 11)
    save(out, name, {'ox': cx, 'oy': cy})


def furniture():
    # Low cubicle partition along j (thin in i) and along i.
    def stripe(d, P, S, a, b, hh, col):
        d.line([P(*a, hh), P(*b, hh)], fill=col, width=2 * S)

    iso_prop('part_j', 0.18, 1.0, 34, (150, 148, 170, 255), (84, 88, 110, 255), (70, 72, 92, 255),
             lambda d, P, S: stripe(d, P, S, (0.18, 0), (0.18, 1.0), 30, (120, 100, 255, 255)))
    iso_prop('part_i', 1.0, 0.18, 34, (150, 148, 170, 255), (84, 88, 110, 255), (70, 72, 92, 255),
             lambda d, P, S: stripe(d, P, S, (0, 0.18), (1.0, 0.18), 30, (120, 100, 255, 255)))

    def cab(d, P, S):
        for k in range(3):
            hh = 12 + k * 18
            d.line([P(0.62, 0.05, hh), P(0.62, 0.55, hh)], fill=(60, 60, 74, 255), width=S)
            d.line([P(0.62, 0.22, hh + 8), P(0.62, 0.38, hh + 8)], fill=(200, 200, 210, 255), width=2 * S)

    iso_prop('cabinet', 0.6, 0.6, 62, (130, 132, 146, 255), (100, 102, 118, 255), (82, 84, 98, 255), cab)

    def plant(d, P, S):
        x, y = P(0.25, 0.25, 26)
        for k in range(7):
            a = -math.pi / 2 + (k - 3) * 0.35
            d.line([x, y, x + math.cos(a) * 26 * S, y + math.sin(a) * 30 * S], fill=(110, 96, 70, 255), width=2 * S)
            d.ellipse([x + math.cos(a) * 26 * S - 4 * S, y + math.sin(a) * 30 * S - 2 * S, x + math.cos(a) * 26 * S + 4 * S, y + math.sin(a) * 30 * S + 2 * S], fill=(120, 100, 64, 255))

    iso_prop('plant', 0.5, 0.5, 26, (70, 60, 56, 255), (110, 80, 70, 255), (90, 64, 56, 255), plant)

    def chair(d, P, S):
        # Office chair facing its desk (towards -j): star base, stem, seat, backrest towards the camera.
        c = (0.275, 0.275)
        for a in range(5):
            ang = a * 2 * math.pi / 5 + 0.3
            e = (c[0] + math.cos(ang) * 0.28, c[1] + math.sin(ang) * 0.28)
            d.line([P(*c, 4), P(*e, 2)], fill=(30, 30, 40, 255), width=3 * S)
            x, y = P(*e, 0)
            d.ellipse([x - 2 * S, y - 2 * S, x + 2 * S, y + 2 * S], fill=(20, 20, 26, 255))
        d.line([P(*c, 4), P(*c, 20)], fill=(110, 110, 124, 255), width=3 * S)
        d.polygon([P(0.02, 0.02, 20), P(0.53, 0.02, 20), P(0.53, 0.53, 20), P(0.02, 0.53, 20)], fill=(66, 64, 86, 255))
        d.polygon([P(0.02, 0.53, 20), P(0.53, 0.53, 20), P(0.53, 0.53, 15), P(0.02, 0.53, 15)], fill=(44, 42, 60, 255))
        d.polygon([P(0.53, 0.02, 20), P(0.53, 0.53, 20), P(0.53, 0.53, 15), P(0.53, 0.02, 15)], fill=(36, 34, 50, 255))
        d.polygon([P(0.04, 0.5, 22), P(0.51, 0.5, 22), P(0.51, 0.5, 56), P(0.04, 0.5, 56)], fill=(52, 50, 72, 255))
        d.line([P(0.04, 0.5, 56), P(0.51, 0.5, 56)], fill=(120, 100, 255, 255), width=S)

    iso_prop('chair', 0.55, 0.55, 0, (0, 0, 0, 0), (0, 0, 0, 0), (0, 0, 0, 0), chair, pad=80)
    office_extras()


def office_extras():
    """Coffee machine, reception counter, workstation desk and water cooler for the open-plan office."""
    def coffee(d, P, S):
        # Front (+j face): screen, buttons, a dark nook with a cup.
        d.polygon([P(0.12, 0.8, 100), P(0.68, 0.8, 100), P(0.68, 0.8, 78), P(0.12, 0.8, 78)], fill=(20, 26, 36, 255))
        d.polygon([P(0.18, 0.8, 96), P(0.5, 0.8, 96), P(0.5, 0.8, 84), P(0.18, 0.8, 84)], fill=(255, 179, 71, 255))
        for k in range(3):
            x, y = P(0.56 + k * 0.04, 0.8, 90)
            d.ellipse([x - 2 * S, y - 2 * S, x + 2 * S, y + 2 * S], fill=[(125, 255, 107, 255), (255, 61, 242, 255), (0, 240, 255, 255)][k])
        d.polygon([P(0.2, 0.8, 62), P(0.6, 0.8, 62), P(0.6, 0.8, 24), P(0.2, 0.8, 24)], fill=(14, 14, 20, 255))
        d.polygon([P(0.32, 0.8, 38), P(0.46, 0.8, 38), P(0.46, 0.8, 26), P(0.32, 0.8, 26)], fill=(236, 230, 220, 255))
        d.line([P(0.39, 0.8, 60), P(0.39, 0.8, 44)], fill=(90, 60, 40, 255), width=2 * S)
        d.polygon([P(0.1, 0.8, 18), P(0.7, 0.8, 18), P(0.7, 0.8, 14), P(0.1, 0.8, 14)], fill=(60, 64, 78, 255))
        # Side vents.
        for k in range(4):
            d.line([P(0.8, 0.15, 30 + k * 10), P(0.8, 0.55, 30 + k * 10)], fill=(40, 42, 54, 255), width=S)
        d.line([P(0, 0.8, 110), P(0.8, 0.8, 110)], fill=(255, 179, 71, 200), width=S)

    iso_prop('coffee', 0.8, 0.8, 110, (96, 98, 112, 255), (70, 72, 86, 255), (56, 58, 70, 255), coffee)

    def reception(d, P, S):
        # Neon stripe and a glowing sign along the front, a terminal on the top.
        d.line([P(0, 1.0, 30), P(3.0, 1.0, 30)], fill=(0, 240, 255, 255), width=2 * S)
        d.line([P(0, 1.0, 8), P(3.0, 1.0, 8)], fill=(255, 61, 242, 200), width=S)
        for k in range(9):
            a = 0.25 + k * 0.3
            d.line([P(a, 1.0, 16), P(a + 0.18, 1.0, 16)], fill=(0, 240, 255, 160), width=S)
        d.polygon([P(1.2, 0.25, 50), P(1.8, 0.25, 50), P(1.8, 0.25, 76), P(1.2, 0.25, 76)], fill=(30, 34, 46, 255))
        d.polygon([P(1.25, 0.3, 52), P(1.75, 0.3, 52), P(1.75, 0.3, 73), P(1.25, 0.3, 73)], fill=(70, 200, 255, 255))
        d.polygon([P(1.1, 0.55, 50), P(1.9, 0.55, 50), P(1.9, 0.8, 50), P(1.1, 0.8, 50)], fill=(46, 48, 60, 255))
        d.polygon([P(2.3, 0.4, 50), P(2.6, 0.4, 50), P(2.6, 0.6, 50), P(2.3, 0.6, 50)], fill=(230, 226, 214, 255))

    iso_prop('reception', 3.0, 1.0, 46, (150, 138, 124, 255), (92, 86, 98, 255), (74, 70, 82, 255), reception)

    def workdesk(d, P, S):
        # Monitor at the back edge with a lit screen facing +j, keyboard and a mug on the top.
        d.polygon([P(0.5, 0.15, 36), P(1.5, 0.15, 36), P(1.5, 0.15, 74), P(0.5, 0.15, 74)], fill=(26, 28, 38, 255))
        d.polygon([P(0.56, 0.17, 40), P(1.44, 0.17, 40), P(1.44, 0.17, 70), P(0.56, 0.17, 70)], fill=(40, 120, 170, 255))
        for k in range(4):
            d.line([P(0.62, 0.17, 64 - k * 6), P(0.62 + 0.15 + (k * 37 % 5) * 0.1, 0.17, 64 - k * 6)], fill=(150, 240, 255, 255), width=S)
        d.line([P(1.0, 0.15, 36), P(1.0, 0.3, 36)], fill=(26, 28, 38, 255), width=3 * S)
        d.polygon([P(0.7, 0.5, 34), P(1.3, 0.5, 34), P(1.3, 0.7, 34), P(0.7, 0.7, 34)], fill=(40, 42, 54, 255))
        x, y = P(1.65, 0.6, 34)
        d.ellipse([x - 4 * S, y - 7 * S, x + 4 * S, y], fill=(220, 214, 200, 255))
        # Legs.
        for (a, b) in ((0.05, 0.95), (1.95, 0.95), (1.95, 0.05)):
            d.line([P(a, b, 0), P(a, b, 30)], fill=(50, 52, 64, 255), width=3 * S)

    iso_prop('workdesk', 2.0, 1.0, 34, (168, 150, 128, 255), (60, 58, 70, 0), (60, 58, 70, 0), workdesk)

    def cooler(d, P, S):
        x, y = P(0.25, 0.25, 70)
        d.ellipse([x - 12 * S, y - 30 * S, x + 12 * S, y - 2 * S], fill=(90, 170, 255, 210))
        d.ellipse([x - 8 * S, y - 26 * S, x - 2 * S, y - 12 * S], fill=(200, 235, 255, 200))
        d.polygon([P(0.15, 0.5, 44), P(0.35, 0.5, 44), P(0.35, 0.5, 34), P(0.15, 0.5, 34)], fill=(30, 30, 40, 255))
        xx, yy = P(0.22, 0.5, 42)
        d.ellipse([xx - 2 * S, yy - 2 * S, xx + 2 * S, yy + 2 * S], fill=(255, 60, 70, 255))

    iso_prop('cooler', 0.5, 0.5, 70, (210, 212, 222, 255), (170, 172, 186, 255), (140, 142, 156, 255), cooler, pad=90)


if __name__ == '__main__':
    # Left face (+j side, along i) and right face (+i side, along j, with the entrance).
    left = facade(31)
    side_details(left)
    save(shear(left.render(1.0), 'L', N), 'b_face_L', {'h': HB})
    door_u = (68 - 65 + 0.5) * TW  # R face: leftmost column is j = 68
    right = facade(37, door_col=door_u)
    side_details(right, door=True)
    entrance(right, door_u)
    save(shear(right.render(0.82), 'R', N), 'b_face_R', {'h': HB, 'door_u': door_u})
    roof(41)
    furniture()
    json.dump(META, open(os.path.join(OUT, 'building.json'), 'w'), indent=1)
    print('building ok', len(META))
