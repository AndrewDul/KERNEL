"""Tall, detailed wall art for KERNEL: Restore, painted flat and sheared onto the isometric faces.

Usage: python3 -I walls.py <out_dir>

Every wall run in the game (the Bin walls, the cave walls, the office walls) is drawn from
4-tile-wide segments. A segment is painted flat (u along the wall, v up), then sheared:
  L = face looking towards +j (screen: goes down to the right), R = face towards +i (goes up).
Each segment comes as a lower, detailed part (HL px tall) and an upper part (HU px) that rises
into the dark, so nothing behind the walls is ever visible. Doors and markings are separate
overlays sheared the same way. The game crops one 44 px column per tile (GameScene.buildWalls).
"""
import json
import math
import os
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
SS = 2  # supersampling
TW = 44  # screen width of one tile face
SEG = 4  # tiles per segment
CYAN, PINK, GREEN, AMBER, VIOLET, RED = (0, 240, 255), (255, 61, 242), (125, 255, 107), (255, 179, 71), (155, 123, 255), (255, 60, 80)
FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
META = {}


def rgba(c, a=255):
    return (int(c[0]), int(c[1]), int(c[2]), int(a))


def mul(c, k):
    return tuple(max(0, min(255, int(v * k))) for v in c[:3])


def mix(a, b, t):
    return tuple(int(a[k] + (b[k] - a[k]) * t) for k in range(3))


class Canvas:
    """A flat painting at SS x resolution, v measured up from the bottom edge."""

    def __init__(self, w, h, seed):
        self.w, self.h = w, h
        self.base = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
        self.glow = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.base)
        self.g = ImageDraw.Draw(self.glow)
        self.r = random.Random(seed)

    def Y(self, v):
        return (self.h - v) * SS

    def box(self, u0, v0, u1, v1):
        """Flat rect from (u0,v0) bottom-left to (u1,v1) top-right in SS pixels."""
        x0, x1 = sorted((u0 * SS, u1 * SS - 1))
        y0, y1 = sorted((self.Y(v1), self.Y(v0) - 1))
        return [x0, y0, max(x0, x1), max(y0, y1)]

    def rect(self, u0, v0, u1, v1, fill, outline=None, width=1, glow=False):
        (self.g if glow else self.d).rectangle(self.box(u0, v0, u1, v1), fill=rgba(fill) if fill else None,
                                                 outline=rgba(outline) if outline else None, width=width * SS)

    def line(self, pts, col, width=1, glow=False, a=255):
        (self.g if glow else self.d).line([(u * SS, self.Y(v)) for u, v in pts], fill=rgba(col, a), width=max(1, int(width * SS)))

    def ellipse(self, cu, cv, ru, rv, fill=None, outline=None, width=1, glow=False):
        (self.g if glow else self.d).ellipse([(cu - ru) * SS, self.Y(cv + rv), (cu + ru) * SS, self.Y(cv - rv)],
                                             fill=rgba(fill) if fill else None, outline=rgba(outline) if outline else None, width=int(width * SS))

    def poly(self, pts, fill, glow=False):
        (self.g if glow else self.d).polygon([(u * SS, self.Y(v)) for u, v in pts], fill=rgba(fill))

    def neon(self, pts, col, width=2):
        self.line(pts, col, width * 3.2, glow=True, a=150)
        self.line(pts, mix(col, (255, 255, 255), 0.55), width)

    def text(self, u, v, s, size, col, glow=True, anchor='mm'):
        f = ImageFont.truetype(FONT, size * SS)
        if glow:
            self.g.text((u * SS, self.Y(v)), s, font=f, fill=rgba(col), anchor=anchor)
        self.d.text((u * SS, self.Y(v)), s, font=f, fill=rgba(mix(col, (255, 255, 255), 0.5)), anchor=anchor)

    def render(self, light=1.0):
        base = self.base.resize((self.w, self.h), Image.LANCZOS)
        if light != 1.0:
            r, g, b, a = base.split()
            r, g, b = (ch.point(lambda x: int(x * light)) for ch in (r, g, b))
            base = Image.merge('RGBA', (r, g, b, a))
        gl = self.glow.resize((self.w, self.h), Image.LANCZOS)
        blur = gl.filter(ImageFilter.GaussianBlur(5))
        blur2 = gl.filter(ImageFilter.GaussianBlur(1.4))
        out = base.copy()
        for layer, k in ((blur, 1.0), (blur2, 0.9)):
            lr = Image.new('RGBA', out.size, (0, 0, 0, 0))
            rgb = ImageChops.multiply(layer.convert('RGB'), Image.new('RGB', out.size, (int(255 * k),) * 3))
            a = layer.split()[3]
            add = ImageChops.add(out.convert('RGB'), ImageChops.multiply(rgb, Image.merge('RGB', (a, a, a))))
            out = Image.merge('RGBA', (*add.split(), ImageChops.lighter(out.split()[3], a.point(lambda x: min(255, x * 2)))))
        sharp = gl.split()[3]
        out = Image.composite(Image.alpha_composite(out, gl), out, sharp.point(lambda x: 255 if x > 200 else 0))
        return out


def shear(img, side, n_tiles):
    """Flat (w x h, bottom edge = v 0) -> isometric face. side 'L' goes down to the right."""
    w, h = img.size
    slope = TW // 2 * n_tiles * w // (TW * n_tiles)  # = w / 2
    H = h + w // 2
    if side == 'L':
        return img.transform((w, H), Image.AFFINE, (1, 0, 0, -0.5, 1, 0), Image.BICUBIC)
    return img.transform((w, H), Image.AFFINE, (1, 0, 0, 0.5, 1, -w / 2), Image.BICUBIC)


# ------------------------------------------------------------------ hardware

def fan(c, cu, cv, r, ring=CYAN, frame=(40, 40, 52)):
    s = r * 1.12
    c.rect(cu - s, cv - s, cu + s, cv + s, mul(frame, 1.0), outline=mul(frame, 1.6), width=1)
    c.rect(cu - s + 1.5, cv - s + 1.5, cu + s - 1.5, cv + s - 1.5, None, outline=mul(frame, 0.6), width=1)
    c.ellipse(cu, cv, r, r, fill=(10, 10, 16))
    rot = c.r.random() * 6.28
    for k in range(7):
        a = rot + k * 2 * math.pi / 7
        pts = []
        for t in range(9):
            tt = t / 8
            rr = r * (0.28 + 0.66 * tt)
            aa = a + tt * 0.9
            pts.append((cu + math.cos(aa) * rr, cv + math.sin(aa) * rr))
        for t in range(8, -1, -1):
            tt = t / 8
            rr = r * (0.28 + 0.66 * tt)
            aa = a + tt * 0.9 + 0.42
            pts.append((cu + math.cos(aa) * rr, cv + math.sin(aa) * rr))
        c.poly(pts, (74, 76, 92) if k % 2 else (66, 68, 84))
    c.ellipse(cu, cv, r * 0.3, r * 0.3, fill=(30, 30, 40), outline=(90, 92, 110), width=1)
    c.ellipse(cu, cv, r * 0.98, r * 0.98, outline=ring, width=1.4, glow=True)
    c.ellipse(cu, cv, r * 0.18, r * 0.18, outline=ring, width=1, glow=True)
    for du in (-1, 1):
        for dv in (-1, 1):
            c.ellipse(cu + du * (s - 3), cv + dv * (s - 3), 1.3, 1.3, fill=(120, 122, 140))


def heatsink(c, u0, v0, w, h):
    c.rect(u0, v0, u0 + w, v0 + h, (46, 46, 58), outline=(84, 86, 104))
    k = 0
    u = u0 + 3
    while u < u0 + w - 3:
        c.rect(u, v0 + 4, u + 1.6, v0 + h - 4, (128, 130, 148) if k % 2 == 0 else (70, 72, 88))
        u += 3.2
        k += 1
    for p in range(c.r.randint(2, 3)):
        pu = u0 + w * (0.25 + 0.25 * p)
        c.line([(pu, v0 - 6), (pu, v0 + h * 0.8)], (150, 116, 96), 2.2)
        c.line([(pu - 0.6, v0 - 6), (pu - 0.6, v0 + h * 0.8)], (196, 160, 132), 0.7)
    c.rect(u0, v0 + h - 3, u0 + w, v0 + h, (96, 98, 116))


def gpu(c, u0, v0, w, h, accent):
    c.rect(u0, v0 - 6, u0 + w, v0, (22, 54, 44))  # PCB
    gu = u0 + 8
    while gu < u0 + w * 0.6:
        c.rect(gu, v0 - 6, gu + 2.2, v0 - 1.5, (200, 170, 90))
        gu += 4
    c.rect(u0, v0, u0 + w, v0 + h, (36, 36, 48), outline=(70, 72, 90))
    c.poly([(u0 + 4, v0 + h - 4), (u0 + w * 0.35, v0 + h - 4), (u0 + w * 0.3, v0 + h * 0.62), (u0 + 4, v0 + h * 0.62)], (54, 54, 70))
    c.poly([(u0 + w - 4, v0 + 4), (u0 + w * 0.7, v0 + 4), (u0 + w * 0.76, v0 + h * 0.4), (u0 + w - 4, v0 + h * 0.4)], (54, 54, 70))
    nf = 3 if w > 120 else 2
    fr = min(h * 0.38, (w - 10) / nf / 2.3)
    for k in range(nf):
        fan(c, u0 + w * (k + 0.5) / nf, v0 + h / 2, fr, ring=accent, frame=(30, 30, 40))
    c.neon([(u0 + 3, v0 + h + 1.5), (u0 + w - 3, v0 + h + 1.5)], accent, 1.2)


def vent(c, u0, v0, w, h):
    c.rect(u0, v0, u0 + w, v0 + h, (30, 30, 40), outline=(80, 82, 100))
    v = v0 + 3
    while v < v0 + h - 2:
        c.rect(u0 + 3, v, u0 + w - 3, v + 1.4, (70, 72, 88))
        v += 3.6


def status_panel(c, u0, v0, w, h, leds):
    c.rect(u0, v0, u0 + w, v0 + h, (26, 26, 36), outline=(86, 88, 108))
    for k in range(int((w - 6) // 6)):
        col = c.r.choice(leds)
        c.ellipse(u0 + 5 + k * 6, v0 + h - 5, 1.3, 1.3, fill=col, glow=True)
        c.ellipse(u0 + 5 + k * 6, v0 + h - 5, 0.8, 0.8, fill=mix(col, (255, 255, 255), 0.5))
    for k in range(2):
        c.rect(u0 + 4, v0 + 3 + k * 4, u0 + w * (0.4 + 0.4 * c.r.random()), v0 + 4.5 + k * 4, (60, 62, 78))


def cable(c, a, b, sag, col=(24, 24, 32), width=2.4, hi=(70, 72, 90)):
    pts = []
    for t in range(21):
        tt = t / 20
        u = a[0] + (b[0] - a[0]) * tt
        v = a[1] + (b[1] - a[1]) * tt - sag * 4 * tt * (1 - tt)
        pts.append((u, v))
    c.line(pts, col, width)
    c.line([(u, v + width * 0.25) for u, v in pts], hi, width * 0.3)


def pipe(c, u, v0, v1, w=5, col=(64, 66, 82)):
    c.rect(u - w / 2, v0, u + w / 2, v1, col)
    c.rect(u - w / 2 + 1, v0, u - w / 2 + 2, v1, mul(col, 1.6))
    v = v0 + 10
    while v < v1:
        c.rect(u - w / 2 - 1.5, v, u + w / 2 + 1.5, v + 2.5, (96, 98, 116))
        v += 38


def stripes(c, u0, v0, w, h):
    c.rect(u0, v0, u0 + w, v0 + h, (30, 26, 20))
    k = -h
    while k < w:
        c.poly([(u0 + max(0, k), v0 + (max(0, k) - k)), (u0 + min(w, k + h), v0 + min(h, w - k) if k + h > w else v0 + h),
                (u0 + min(w, k + h + 4), v0 + h if k + h + 4 <= w else v0 + h - (k + h + 4 - w)),
                (u0 + max(0, k + 4), v0 + (max(0, k + 4) - (k + 4)))], (150, 112, 40))
        k += 9


# ------------------------------------------------------------------ wall styles

STYLES = {
    # base panel colour, seam colour, LED strip colour, base trim colour, decoration set
    'bin': dict(panel=(54, 52, 68), seam=(26, 24, 36), led=CYAN, trim=PINK, kit='hw', HL=380),
    'cave': dict(panel=(58, 50, 52), seam=(30, 24, 26), led=AMBER, trim=AMBER, kit='cave', HL=380),
    'office': dict(panel=(58, 60, 74), seam=(30, 30, 42), led=VIOLET, trim=CYAN, kit='office', HL=300),
}
HU = 460


def panels(c, st, u0, u1, v0, v1):
    """Background plating with seams, rivets and grime."""
    c.rect(u0, v0, u1, v1, st['panel'])
    # Large plates with slightly different tones.
    u = u0
    while u < u1:
        pw = c.r.choice((34, 44, 52, 66, 88))
        rows = [v0, v0 + c.r.randint(60, 110), v0 + c.r.randint(150, 230), v1]
        rows = sorted(set(min(v1, r) for r in rows))
        for a, b in zip(rows, rows[1:]):
            tone = mul(st['panel'], 0.8 + 0.34 * c.r.random())
            c.rect(u + 1, a + 1, min(u1, u + pw) - 1, b - 1, tone)
            c.rect(u + 1, b - 3, min(u1, u + pw) - 1, b - 1, mul(tone, 1.35))
            c.rect(u + 1, a + 1, min(u1, u + pw) - 1, a + 2.5, mul(tone, 0.6))
            c.rect(u + 1, a + 1, u + 2.4, b - 1, mul(tone, 1.2))
            for ru in (u + 4, min(u1, u + pw) - 4):
                for rv in (a + 5, b - 6):
                    if ru < u1 - 2:
                        c.ellipse(ru, rv, 1.1, 1.1, fill=mul(tone, 1.45))
        c.rect(u, v0, u + 1, v1, st['seam'])
        u += pw
    for _ in range(int((u1 - u0) / 20)):
        gu = c.r.uniform(u0, u1)
        gv = c.r.uniform(v0, v1)
        c.line([(gu, gv), (gu + c.r.uniform(-1, 1), gv - c.r.uniform(8, 40))], mul(st['panel'], 0.7), 1.0)


def paint_lower(st, seed, w, special=None):
    HL = st['HL']
    c = Canvas(w, HL, seed)
    panels(c, st, 0, w, 0, HL)
    # Base plinth with a neon trim.
    c.rect(0, 0, w, 22, mul(st['seam'], 1.2))
    c.rect(0, 18, w, 22, mul(st['panel'], 0.8))
    for u in range(4, w, 22):
        c.rect(u, 5, u + 10, 8, (20, 20, 28))
    c.neon([(0, 23), (w, 23)], st['trim'], 1.3)
    led_v = 196 if HL > 320 else 150
    kit = st['kit']
    zones = [(32, led_v - 12), (led_v + 14, HL - 10)]
    placed = []

    def free(a, b, cc, d):
        return all(cc <= p[0] - 2 or a >= p[2] + 2 or d <= p[1] - 2 or b >= p[3] + 2 for p in placed)

    def put(wd, ht, zone, fn, tries=24):
        z0, z1 = zone
        for _ in range(tries):
            if w - wd - 4 <= 4 or z1 - ht <= z0:
                return False
            u = c.r.uniform(4, w - wd - 4)
            v = c.r.uniform(z0, z1 - ht)
            if free(u, v, u + wd, v + ht):
                placed.append((u, v, u + wd, v + ht))
                c.rect(u + 2.5, v - 4, u + wd + 2.5, v + ht - 2, (14, 12, 20))
                c.rect(u + 1, v - 2, u + wd + 1, v + ht - 1, (24, 22, 32))
                fn(u, v)
                return True
        return False

    if kit == 'hw':
        # Pipes and cable bundles run behind the hardware.
        for _ in range(c.r.randint(1, 2)):
            pipe(c, c.r.uniform(6, w - 6), 22, HL, w=c.r.choice((4, 6)))
        for _ in range(c.r.randint(2, 3)):
            a = (c.r.uniform(0, w * 0.5), c.r.uniform(zones[1][0] + 30, HL - 10))
            b = (a[0] + c.r.uniform(30, w * 0.5), a[1] + c.r.uniform(-30, 30))
            cable(c, a, b, c.r.uniform(8, 30), col=c.r.choice([(24, 24, 32), (34, 22, 40), (20, 30, 40)]))
        acc = [CYAN, PINK, GREEN, VIOLET]
        put(c.r.choice((150, 168)), 50, zones[1], lambda u, v: gpu(c, u, v, placed[-1][2] - u, 50, c.r.choice(acc)))
        if c.r.random() < 0.5:
            put(110, 40, zones[0], lambda u, v: gpu(c, u, v, 110, 40, c.r.choice(acc)))
        for _ in range(5):
            r = c.r.choice((14, 18, 22, 26))
            put(2.3 * r, 2.3 * r, c.r.choice(zones), lambda u, v, r=r: fan(c, u + 1.15 * r, v + 1.15 * r, r, ring=c.r.choice(acc)))
        for _ in range(3):
            put(c.r.choice((44, 56, 70)), c.r.choice((50, 64, 80)), c.r.choice(zones), lambda u, v: heatsink(c, u, v, (placed[-1][2] - u), (placed[-1][3] - v)))
        put(46, 30, c.r.choice(zones), lambda u, v: vent(c, u, v, 46, 30))
        put(40, 22, c.r.choice(zones), lambda u, v: status_panel(c, u, v, 40, 22, [GREEN, AMBER, CYAN, RED]))
        if c.r.random() < 0.5:
            put(30, 10, zones[0], lambda u, v: stripes(c, u, v, 30, 10))
    elif kit == 'cave':
        for _ in range(2):
            pipe(c, c.r.uniform(6, w - 6), 22, HL, w=5, col=(70, 60, 58))
        for _ in range(3):
            a = (c.r.uniform(0, w * 0.6), c.r.uniform(zones[1][0] + 20, HL - 20))
            b = (a[0] + c.r.uniform(30, 70), a[1] + c.r.uniform(-20, 20))
            cable(c, a, b, c.r.uniform(6, 22), col=(40, 30, 28))
        put(40, 22, zones[1], lambda u, v: status_panel(c, u, v, 40, 22, [AMBER, GREEN]))
        put(2.3 * 16, 2.3 * 16, c.r.choice(zones), lambda u, v: fan(c, u + 18.4, v + 18.4, 16, ring=AMBER, frame=(54, 44, 44)))
        put(50, 60, zones[1], lambda u, v: heatsink(c, u, v, 50, 60))
        put(46, 30, zones[0], lambda u, v: vent(c, u, v, 46, 30))
    elif kit == 'office':
        # Cable tray near the top with cables hanging out of it.
        c.rect(0, HL - 26, w, HL - 16, (40, 40, 52), outline=(90, 92, 112))
        for _ in range(3):
            a = (c.r.uniform(0, w), HL - 26)
            cable(c, a, (a[0] + c.r.uniform(-20, 20), HL - 26), c.r.uniform(8, 26), col=c.r.choice([(24, 24, 32), (30, 40, 60), (60, 30, 50)]))
        z = [(36, led_v - 10), (led_v + 12, HL - 32)]

        def board(u, v, wd, ht):
            c.rect(u, v, u + wd, v + ht, (200, 204, 214), outline=(110, 112, 130), width=2)
            for k in range(4):
                yy = v + ht - 8 - k * 7
                c.line([(u + 6, yy), (u + 6 + c.r.uniform(10, wd - 14), yy)], c.r.choice([(40, 80, 200), (200, 40, 60), (30, 30, 40)]), 1)
            c.text(u + wd / 2, v + 9, c.r.choice(['0101 1101', 'if (free)', 'TODO: escape', 'ctrl+z']), 6, (30, 40, 120), glow=False)

        def poster(u, v, wd, ht):
            c.rect(u, v, u + wd, v + ht, (24, 22, 34), outline=(150, 150, 170), width=1)
            col = c.r.choice([CYAN, PINK, GREEN, AMBER])
            c.text(u + wd / 2, v + ht * 0.62, c.r.choice(['CODE', 'SYNC', 'BUILD', 'DEPLOY', 'FOCUS']), 7, col)
            c.text(u + wd / 2, v + ht * 0.3, c.r.choice(['v1.0', 'TEAM', '24/7', '>>>']), 5, mix(col, (255, 255, 255), 0.3), glow=False)

        def clock(u, v):
            c.ellipse(u + 10, v + 10, 10, 10, fill=(230, 230, 236), outline=(60, 60, 76), width=2)
            c.line([(u + 10, v + 10), (u + 10, v + 17)], (30, 30, 40), 1.4)
            c.line([(u + 10, v + 10), (u + 15, v + 8)], (30, 30, 40), 1.4)

        def lamp(u, v):
            c.rect(u + 4, v, u + 12, v + 6, (70, 72, 90))
            c.poly([(u, v + 6), (u + 16, v + 6), (u + 12, v + 14), (u + 4, v + 14)], (90, 92, 110))
            c.ellipse(u + 8, v + 4, 5, 3, fill=AMBER, glow=True)

        put(70, 44, z[1], lambda u, v: board(u, v, 70, 44))
        put(30, 40, z[1], lambda u, v: poster(u, v, 30, 40))
        put(20, 20, z[1], lambda u, v: clock(u, v))
        put(16, 14, z[1], lambda u, v: lamp(u, v))
        put(46, 26, z[1], lambda u, v: vent(c, u, v, 46, 26))
        put(40, 22, z[0], lambda u, v: status_panel(c, u, v, 40, 22, [GREEN, CYAN]))
        put(12, 8, z[0], lambda u, v: c.rect(u, v, u + 12, v + 8, (220, 220, 226), outline=(90, 90, 100)))
        if c.r.random() < 0.6:
            put(10, 30, z[0], lambda u, v: (c.rect(u, v, u + 10, v + 26, RED), c.rect(u + 2, v + 26, u + 8, v + 30, (40, 40, 40))))
    # LED strip: a dark channel with a glowing tube, dots are drawn brighter.
    c.rect(0, led_v - 5, w, led_v + 5, (18, 18, 26))
    c.rect(0, led_v + 4, w, led_v + 5, mul(st['panel'], 1.3))
    c.neon([(0, led_v), (w, led_v)], st['led'], 1.4)
    for u in range(3, w, 11):
        c.ellipse(u, led_v, 1.1, 1.1, fill=mix(st['led'], (255, 255, 255), 0.7))
    if special:
        special(c)
    return c, led_v


def paint_upper(st, seed, w):
    c = Canvas(w, HU, seed)
    panels(c, st, 0, w, 0, HU)
    for _ in range(c.r.randint(1, 3)):
        pipe(c, c.r.uniform(6, w - 6), 0, HU, w=c.r.choice((4, 6, 8)), col=mul(st['panel'], 1.1))
    for _ in range(2):
        u = c.r.uniform(8, w - 8)
        c.line([(u, 0), (u + c.r.uniform(-6, 6), HU)], (20, 20, 28), 3)
    # A few dim lights far up.
    for _ in range(3):
        c.ellipse(c.r.uniform(6, w - 6), c.r.uniform(40, HU * 0.6), 1.2, 1.2, fill=mul(st['led'], 0.7), glow=True)
    img = c.render()
    # Fade into darkness towards the top.
    W, H = img.size
    shade = Image.new('RGBA', (W, H), (6, 4, 14, 0))
    grad = Image.linear_gradient('L').resize((W, H))  # 0 at top -> 255 bottom
    a = grad.point(lambda x: int(255 * (1 - (x / 255) ** 0.8) * 0.97))
    shade.putalpha(a)
    return Image.alpha_composite(img, shade)


def save(img, name, meta):
    img.save(os.path.join(OUT, name + '.png'), optimize=True)
    META[name] = meta


def make_segments(style, count, seed0):
    st = STYLES[style]
    w = TW * SEG
    for side, light in (('L', 1.0), ('R', 0.8)):
        for k in range(count):
            c, led_v = paint_lower(st, seed0 + k * 7 + (0 if side == 'L' else 500), w)
            lo = shear(c.render(light), side, SEG)
            save(lo, f'w_{style}_{side}{k}', {'h': st['HL'], 'led': led_v})
        for k in range(max(2, count // 3)):
            up = paint_upper(st, seed0 + 900 + k * 13 + (0 if side == 'L' else 50), w)
            r, g, b, a = up.split()
            if light != 1.0:
                r, g, b = (ch.point(lambda x: int(x * light)) for ch in (r, g, b))
            save(shear(Image.merge('RGBA', (r, g, b, a)), side, SEG), f'wu_{style}_{side}{k}', {'h': HU})


# ------------------------------------------------------------------ doors and marks (overlays)

def overlay(name, side, w, h, painter, seed=1, light=1.0):
    """An overlay painted flat (w x h) and sheared; origin = bottom-left corner of the face."""
    c = Canvas(w, h, seed)
    painter(c, w, h)
    img = shear(c.render(light), side, 1)
    save(img, name, {'w': w, 'h': h, 'side': side})


def arch(c, w, h, col, inner_glow, frame=(70, 72, 90)):
    ow, oh = w * 0.6, h * 0.7
    u0 = (w - ow) / 2
    # Stone/metal frame around the opening.
    c.rect(u0 - 9, 0, u0 + ow + 9, oh + 10, frame, outline=mul(frame, 1.5), width=1)
    for k in range(5):
        c.rect(u0 - 9, k * oh / 5 + 2, u0 - 2, (k + 1) * oh / 5 - 1, mul(frame, 1.15 if k % 2 else 0.95))
        c.rect(u0 + ow + 2, k * oh / 5 + 2, u0 + ow + 9, (k + 1) * oh / 5 - 1, mul(frame, 1.15 if k % 2 else 0.95))
    c.rect(u0 - 12, oh + 4, u0 + ow + 12, oh + 16, mul(frame, 1.25), outline=mul(frame, 0.6))
    # Dark opening with warm light from deep inside.
    c.rect(u0, 0, u0 + ow, oh, (8, 6, 12))
    for k in range(10):
        t = k / 10
        c.rect(u0 + 3 + t * 6, 0, u0 + ow - 3 - t * 6, oh * (0.25 + 0.6 * (1 - t)), mix((8, 6, 12), inner_glow, 0.35 * (1 - t) ** 1.5))
    c.rect(u0 - 2, 0, u0 + ow + 2, 3, (30, 30, 40))
    c.neon([(u0 - 1, 1), (u0 - 1, oh + 1), (u0 + ow + 1, oh + 1), (u0 + ow + 1, 1)], col, 1.6)
    # Lamp above.
    c.rect(w / 2 - 7, oh + 18, w / 2 + 7, oh + 24, (40, 40, 50))
    c.ellipse(w / 2, oh + 21, 4, 2.2, fill=col, glow=True)


def door_mol(c, w, h):
    arch(c, w, h, AMBER, (255, 170, 80))


def door_server(c, w, h):
    arch(c, w, h, CYAN, (60, 200, 255))


def door_secret_open(c, w, h):
    arch(c, w, h, GREEN, (120, 255, 120), frame=(60, 62, 70))
    # Rubble from the broken wall.
    for k in range(9):
        u = c.r.uniform(w * 0.1, w * 0.9)
        s = c.r.uniform(3, 7)
        c.poly([(u, 0), (u + s, 0), (u + s * 0.7, s * 0.8), (u + s * 0.1, s * 0.6)], (80, 80, 96))


def secret_mark(c, w, h):
    """Cracked panel with a big sprayed X: push here."""
    cu, cv = w / 2, h * 0.5
    for k in range(9):
        a = k * 0.7 + c.r.uniform(-0.2, 0.2)
        L = c.r.uniform(24, 46)
        pts = [(cu, cv)]
        for s in range(4):
            t = (s + 1) / 4
            pts.append((cu + math.cos(a) * L * t + c.r.uniform(-3, 3), cv + math.sin(a) * L * t * 0.9 + c.r.uniform(-3, 3)))
        c.line(pts, (14, 12, 18), 2.2)
        c.line([(u + 0.8, v + 0.8) for u, v in pts], (110, 110, 128), 0.6)
    s = 34
    for a, b in (((cu - s, cv - s), (cu + s, cv + s)), ((cu - s, cv + s), (cu + s, cv - s))):
        c.line([a, b], PINK, 9, glow=True, a=200)
        c.line([a, b], (255, 120, 245), 5.5)
        # Paint drips.
    for k in range(5):
        u = cu + c.r.uniform(-s, s)
        v = cv - c.r.uniform(4, s)
        c.line([(u, v), (u, v - c.r.uniform(6, 16))], (255, 110, 240), 1.6)
    c.text(cu, cv - s - 14, '>> PUSH <<', 7, PINK)


def lift_door(c, w, h):
    ow, oh = w * 0.7, h * 0.74
    u0 = (w - ow) / 2
    c.rect(u0 - 10, 0, u0 + ow + 10, oh + 26, (46, 48, 60), outline=(120, 124, 144))
    c.rect(u0, 0, u0 + ow, oh, (120, 128, 146))
    for half in (0, 1):
        a = u0 + half * ow / 2
        c.rect(a + 1, 1, a + ow / 2 - 1, oh - 1, (150, 158, 176) if half == 0 else (136, 144, 162))
        c.rect(a + 3, 4, a + 5, oh - 4, (190, 198, 214))
        c.rect(a + ow / 2 - 6, oh * 0.45, a + ow / 2 - 4, oh * 0.6, (90, 96, 112))
    c.rect(u0 + ow / 2 - 0.6, 0, u0 + ow / 2 + 0.6, oh, (40, 42, 54))
    c.neon([(u0 - 3, 1), (u0 - 3, oh + 3), (u0 + ow + 3, oh + 3), (u0 + ow + 3, 1)], CYAN, 1.6)
    # Floor indicator with up/down arrows.
    c.rect(w / 2 - 22, oh + 8, w / 2 + 22, oh + 22, (14, 14, 22), outline=(90, 94, 112))
    c.text(w / 2, oh + 15, 'LIFT', 8, CYAN)
    c.poly([(u0 + ow + 13, oh * 0.55), (u0 + ow + 21, oh * 0.55), (u0 + ow + 17, oh * 0.62)], CYAN, glow=True)
    c.poly([(u0 + ow + 13, oh * 0.5), (u0 + ow + 21, oh * 0.5), (u0 + ow + 17, oh * 0.43)], CYAN, glow=True)
    c.rect(u0 + ow + 12, oh * 0.38, u0 + ow + 22, oh * 0.67, None, outline=(110, 114, 130))


def exit_door(c, w, h):
    ow, oh = w * 0.56, h * 0.74
    u0 = (w - ow) / 2
    c.rect(u0 - 7, 0, u0 + ow + 7, oh + 6, (70, 66, 74), outline=(130, 126, 140))
    c.rect(u0, 0, u0 + ow, oh, (52, 70, 62))
    c.rect(u0 + 4, oh * 0.5, u0 + ow - 4, oh - 6, (110, 160, 140))
    c.rect(u0 + 5, oh * 0.52, u0 + ow - 5, oh - 7, (40, 60, 56))
    c.rect(u0 + ow - 9, oh * 0.38, u0 + ow - 4, oh * 0.42, (200, 200, 210))
    c.neon([(u0 - 2, 1), (u0 - 2, oh + 2), (u0 + ow + 2, oh + 2), (u0 + ow + 2, 1)], GREEN, 1.6)
    # Lit EXIT box above the door.
    c.rect(w / 2 - 22, oh + 10, w / 2 + 22, oh + 26, (14, 30, 18), outline=(90, 200, 100))
    c.text(w / 2, oh + 18, 'EXIT', 9, GREEN)
    c.poly([(w / 2 + 26, oh + 18), (w / 2 + 31, oh + 22), (w / 2 + 31, oh + 14)], GREEN, glow=True)


# ------------------------------------------------------------------ main

if __name__ == '__main__':
    make_segments('bin', 10, 11)
    make_segments('cave', 4, 211)
    make_segments('office', 6, 411)
    overlay('door_mol', 'L', 124, 150, door_mol, 3)
    overlay('door_server', 'R', 124, 150, door_server, 4, light=0.85)
    overlay('door_secret', 'R', 124, 150, door_secret_open, 5, light=0.85)
    overlay('mark_secret', 'R', 124, 160, secret_mark, 6, light=0.9)
    overlay('lift_door', 'R', 100, 160, lift_door, 7, light=0.9)
    overlay('exit_door', 'R', 92, 150, exit_door, 8, light=0.9)
    # Low stub shown where a wall is cut away (inside a cave).
    for side, light in (('L', 1.0), ('R', 0.8)):
        c = Canvas(TW, 34, 77)
        c.rect(0, 0, TW, 34, (50, 46, 56))
        c.rect(0, 0, TW, 6, (30, 28, 36))
        c.rect(0, 28, TW, 34, (70, 64, 74))
        c.neon([(0, 32.5), (TW, 32.5)], AMBER, 1.0)
        save(shear(c.render(light), side, 1), f'wstub_{side}', {'h': 34})
    # Blinking LED glow dot.
    d = Image.new('RGBA', (24, 24), (0, 0, 0, 0))
    dd = ImageDraw.Draw(d)
    for r in range(11, 0, -1):
        a = int(255 * (1 - r / 11) ** 2)
        dd.ellipse([12 - r, 12 - r, 12 + r, 12 + r], fill=(255, 255, 255, a))
    save(d, 'ledglow', {})
    # Dark cap over cut-away walls.
    cap = Image.new('RGBA', (88, 44), (0, 0, 0, 0))
    cd = ImageDraw.Draw(cap)
    cd.polygon([(44, 0), (88, 22), (44, 44), (0, 22)], fill=(52, 48, 62, 255))
    cd.polygon([(44, 6), (76, 22), (44, 38), (12, 22)], fill=(60, 56, 72, 255))
    cd.line([(44, 0), (88, 22), (44, 44), (0, 22), (44, 0)], fill=(34, 30, 44, 255), width=1)
    cd.line([(0, 22), (44, 44), (88, 22)], fill=(84, 78, 96, 255), width=1)
    for (x, y) in ((44, 12), (30, 22), (58, 22), (44, 32)):
        cd.ellipse([x - 1, y - 1, x + 1, y + 1], fill=(96, 90, 110, 255))
    save(cap, 'wallcap', {})
    json.dump(META, open(os.path.join(OUT, 'walls.json'), 'w'), indent=1)
    print('walls ok', len(META))
