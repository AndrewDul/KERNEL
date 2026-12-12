"""Walk cycles for the robot cats (side profile; 'down' = face visible, 'up' = seen from behind).
Usage: python3 -I catwalk.py <out_dir>   -> cat_walkdn.png, cat_walkup.png (8 frames of 80x76, beige base)"""
import math, os, sys
from PIL import Image, ImageDraw, ImageFilter
out = sys.argv[1]
S = 4                     # supersampling
FW, FH, NF = 80, 76, 8
OUT = (27, 22, 38, 255)
BEIGE = (232, 200, 158, 255)
BEIGE_L = (247, 224, 190, 255)
BEIGE_D = (176, 140, 104, 255)
JOINT = (70, 62, 82, 255)
JOINT_D = (46, 40, 58, 255)
VISOR = (24, 30, 44, 255)
CYAN = (90, 245, 255, 255)
PINK = (255, 140, 200, 255)

def P(x, y):
    return (x * S, y * S)

def ell(d, cx, cy, rx, ry, fill, ow=1.3):
    d.ellipse([P(cx - rx - ow, cy - ry - ow), P(cx + rx + ow, cy + ry + ow)], fill=OUT)
    d.ellipse([P(cx - rx, cy - ry), P(cx + rx, cy + ry)], fill=fill)

def rrect(d, x0, y0, x1, y1, r, fill, ow=1.3):
    d.rounded_rectangle([P(x0 - ow, y0 - ow), P(x1 + ow, y1 + ow)], radius=(r + ow) * S, fill=OUT)
    d.rounded_rectangle([P(x0, y0), P(x1, y1)], radius=r * S, fill=fill)

def seg(d, a, b, w, fill, ow=1.3):
    d.line([P(*a), P(*b)], fill=OUT, width=int((w + 2 * ow) * S))
    for p in (a, b):
        d.ellipse([P(p[0] - w / 2 - ow, p[1] - w / 2 - ow), P(p[0] + w / 2 + ow, p[1] + w / 2 + ow)], fill=OUT)
    d.line([P(*a), P(*b)], fill=fill, width=int(w * S))
    for p in (a, b):
        d.ellipse([P(p[0] - w / 2, p[1] - w / 2), P(p[0] + w / 2, p[1] + w / 2)], fill=fill)

def poly(d, pts, fill, ow=True):
    d.polygon([P(*p) for p in pts], fill=fill, outline=OUT if ow else None, width=int(1.3 * S) if ow else 0)

def leg(d, hip, ph, far):
    """Two-segment leg: swing forward with the foot lifted, push back on the ground."""
    ground = 57.5
    sw = math.sin(ph)
    lift = max(0.0, math.cos(ph)) * 3.2
    foot = (hip[0] + sw * 5.5, ground - lift)
    knee = ((hip[0] + foot[0]) / 2 + 1.6, (hip[1] + foot[1]) / 2 - 0.5)
    col, colj = (BEIGE_D, JOINT_D) if far else (BEIGE, JOINT)
    seg(d, hip, knee, 5.2, col)
    seg(d, knee, foot, 4.2, colj if far else col)
    ell(d, foot[0] + 1.2, foot[1] - 0.6, 3.0, 1.9, colj if far else BEIGE_L, 1.1)

def tail(d, base, t):
    pts = []
    for k in range(9):
        u = k / 8
        x = base[0] - u * 13 - math.sin(t + u * 2.2) * 2.0 * u
        y = base[1] - u * 15 + math.cos(t * 1 + u * 2.6) * 2.5 * u
        pts.append((x, y))
    for k in range(8):
        seg(d, pts[k], pts[k + 1], 4.2 - k * 0.15, BEIGE if k % 2 == 0 else JOINT)
    tip = pts[-1]
    ell(d, tip[0], tip[1], 2.6, 2.6, PINK, 1.1)

def frame(view, f):
    ph = f / NF * math.pi * 2
    img = Image.new('RGBA', (FW * S, FH * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    bob = -abs(math.sin(ph)) * 1.2
    up = view == 'up'
    by = 41 + bob
    # Far legs first.
    leg(d, (46, by + 4), ph + math.pi, True)
    leg(d, (26, by + 4), ph, True)
    tail(d, (20, by - 3), ph)
    # Body: rounded plate, lighter back, belly seam.
    rrect(d, 18, by - 8, 49, by + 7, 7.5, BEIGE)
    d.rounded_rectangle([P(20, by - 7), P(47, by - 2)], radius=4 * S, fill=BEIGE_L)
    d.line([P(22, by + 3), P(46, by + 3)], fill=BEIGE_D, width=S)
    d.line([P(34, by - 6), P(34, by + 6)], fill=BEIGE_D, width=S)
    # Glowing chest light.
    ell(d, 41, by + 1, 1.6, 1.6, PINK if f % 4 < 2 else (255, 170, 215, 255), 0.6)
    # Near legs.
    leg(d, (45, by + 4), ph, False)
    leg(d, (25, by + 4), ph + math.pi, False)
    # Neck ring.
    ell(d, 51, by - 6, 4.2, 4.6, JOINT)
    # Head.
    hx, hy = (55, by - 16) if not up else (54, by - 18)
    ears_y = hy - 10
    ear_in = PINK if not up else BEIGE_D
    poly(d, [(hx - 12, ears_y + 5), (hx - 9.5, ears_y - 8), (hx - 2, ears_y + 3)], BEIGE)
    poly(d, [(hx - 10, ears_y + 3), (hx - 9, ears_y - 4), (hx - 4.5, ears_y + 2)], ear_in, False)
    poly(d, [(hx + 2, ears_y + 3), (hx + 9.5, ears_y - 8), (hx + 12, ears_y + 5)], BEIGE)
    poly(d, [(hx + 4.5, ears_y + 2), (hx + 9, ears_y - 4), (hx + 10, ears_y + 3)], ear_in, False)
    rrect(d, hx - 13, hy - 10, hx + 13, hy + 10, 8.5, BEIGE)
    d.rounded_rectangle([P(hx - 11.5, hy - 9), P(hx + 11.5, hy - 3)], radius=4 * S, fill=BEIGE_L)
    if not up:
        # Visor with happy eyes, turned towards the viewer.
        rrect(d, hx - 8, hy - 5, hx + 12, hy + 7, 5.5, VISOR, 0.8)
        for ex in (hx - 1.5, hx + 6.5):
            d.arc([P(ex - 2.6, hy - 0.6), P(ex + 2.6, hy + 3.8)], 200, 340, fill=CYAN, width=int(1.4 * S))
        d.line([P(hx - 5.5, hy + 5.4), P(hx + 9.5, hy + 5.4)], fill=(60, 90, 120, 255), width=S)
        ell(d, hx - 11, hy + 1, 2.2, 3.2, JOINT, 0.8)
    else:
        # Back of the head: seam, vent slits and a small status light.
        d.line([P(hx, hy - 9), P(hx, hy + 9)], fill=BEIGE_D, width=S)
        for k in range(3):
            d.line([P(hx - 6, hy + 1 + k * 2.2), P(hx - 2, hy + 1 + k * 2.2)], fill=JOINT, width=S)
        ell(d, hx + 5, hy + 2, 1.5, 1.5, CYAN, 0.7)
        ell(d, hx + 12, hy + 1, 2.2, 3.2, JOINT, 0.8)
    small = img.resize((FW, FH), Image.LANCZOS)
    # Soft cyan rim like the pack art.
    a = small.split()[3].filter(ImageFilter.GaussianBlur(1.6))
    glow = Image.new('RGBA', small.size, (80, 230, 255, 0))
    glow.putalpha(a.point(lambda v: int(v * 0.28)))
    res = Image.new('RGBA', small.size, (0, 0, 0, 0))
    res.alpha_composite(glow)
    res.alpha_composite(small)
    return res

for view, name in (('down', 'cat_walkdn'), ('up', 'cat_walkup')):
    sheet = Image.new('RGBA', (FW * NF, FH), (0, 0, 0, 0))
    for f in range(NF):
        sheet.alpha_composite(frame(view, f), (f * FW, 0))
    sheet.save(os.path.join(out, name + '.png'), optimize=True)
print('catwalk ok')
