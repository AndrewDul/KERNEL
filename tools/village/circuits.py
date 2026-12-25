"""Warstwy z wnętrza komputera: płyta drukowana, podzespoły i nadruki.

Płyta i nadruki to maski, a barwę nadaje im model. Atlas podzespołów ma własne kolory.
Podział atlasów opisują słowniki PARTS i GLYPHS, z których korzysta digital.py.
"""
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from textures import N, blur, noise, rng

FONT, THIN = 'C:/Windows/Fonts/consolab.ttf', 'C:/Windows/Fonts/consola.ttf'

#: Pola atlasu podzespołów: (x, y, szerokość, wysokość) w częściach kafelka.
C = 1 / 4
PARTS = dict(cpu=(0, 0, C, C), chip=(C, 0, C, C * .84), ram=(2 * C, 0, 2 * C, C * .58), ram2=(2 * C, C * .6, 2 * C, C * .4), ic=(0, C, C * .5, C * .36), battery=(C * .55, C, C * .45, C * .9),
             server=(C, C, C, C), fan=(2 * C, C, C, C), seeds=(3 * C, C, C, C), window=(0, 2 * C, 2 * C, C), code=(2 * C, 2 * C, C, C), photo=(3 * C, 2 * C, C, C),
             slot=(0, C * 1.4, C * .5, C * .12), pads=(0, C * 1.56, C * .5, C * .1), label=(0, C * 1.7, C * .5, C * .25), keyboard=(0, 3 * C, 2 * C, C), disk=(2 * C, 3 * C, C, C), solar=(3 * C, 3 * C, C, C))
#: Atlas nadruków 8 × 8. Pole ma 25 cm.
WORDS = ['0', '1', 'K', 'E', 'R', 'N', 'L', 'P', 'I', 'X', '<', '#', '>', '/', '{', '}', 'A', 'B', 'C', 'D', 'F', 'G', 'H', 'M', 'O', 'S', 'T', 'U', 'W', 'Y', 'Z', '?',
         'NEX', 'KRNL', 'PIX', 'PATCH', '64', 'OK', 'IN', 'OUT', 'USB', 'RAM', 'CPU', 'GND', '+5V', 'ESC', 'TAB', 'ALT', 'on', 'off', '%', '=', '*', ';', '!', '&', '□', '■', '↑', '→', '↓', '←', '●', ' ']
GLYPHS = {w: ((k % 8) / 8, (k // 8) / 8, 1 / 8, 1 / 8) for k, w in enumerate(WORDS)}


def canvas(mode='L', fill=0):
    im = Image.new(mode, (N, N), fill)
    return im, ImageDraw.Draw(im)


def grey(im):
    return np.asarray(im, 'f4') / 255


def pcb():
    """Czerwień: ścieżki, zieleń: pola lutownicze, błękit: biały opis płytki."""
    r = rng(301)
    g, cell = 64, N / 64
    used = np.zeros((g, g), bool)
    (trace, dt), (pad, dp), (ink, di) = canvas(), canvas(), canvas()
    D = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
    shifts = [(ox, oy) for ox in (-N, 0, N) for oy in (-N, 0, N)]
    # Pola układów z rzędem nóżek i podpisem.
    small = ImageFont.truetype(THIN, 30)
    for i in range(7):
        w, h, x, y = r.integers(5, 9), r.integers(4, 7), r.integers(g), r.integers(g)
        box = np.ix_(np.arange(y - 1, y + h + 2) % g, np.arange(x - 1, x + w + 2) % g)
        if used[box].any():
            continue
        used[box] = True
        for ox, oy in shifts:
            a, b, c, d = x * cell + ox, y * cell + oy, (x + w) * cell + ox, (y + h) * cell + oy
            di.rectangle((a + 12, b + 12, c - 12, d - 12), outline=200, width=4)
            di.text((a + 26, b + 22), ['U4', 'R17', 'C08', 'NEX', 'J2', 'IC9', 'D3'][i], font=small, fill=210)
            for t in np.arange(a + cell * .6, c - 6, cell * .7):
                for q in (b - 4, d - 14):
                    dp.rectangle((t - 7, q, t + 7, q + 18), fill=255)
    for _ in range(620):
        x, y = r.integers(g), r.integers(g)
        if used[y, x]:
            continue
        d = r.integers(4) * 2
        pts = [(x, y)]
        used[y, x] = True
        for _ in range(r.integers(8, 42)):
            if r.random() < .15:
                d = (d + r.choice([-1, 1])) % 8
            nx, ny = pts[-1][0] + D[d][0], pts[-1][1] + D[d][1]
            if used[ny % g, nx % g]:
                break
            used[ny % g, nx % g] = True
            pts.append((nx, ny))
        if len(pts) < 4:
            continue
        w = int(r.choice([8, 10, 14]))
        for ox, oy in shifts:
            z = [((px + .5) * cell + ox, (py + .5) * cell + oy) for px, py in pts]
            dt.line(z, fill=255, width=w, joint='curve')
            for px, py in (z[0], z[-1]):
                dt.ellipse((px - 14, py - 14, px + 14, py + 14), fill=255)
                dp.ellipse((px - 11, py - 11, px + 11, py + 11), fill=255)
                dp.ellipse((px - 4, py - 4, px + 4, py + 4), fill=0)
    t, p, k = (blur(grey(a), .8) for a in (trace, pad, ink))
    fine = noise(302, .01, .2)
    height = .3 + .4 * t + .5 * p + .15 * k + .04 * fine
    rough = .52 + .08 * fine - .1 * t - .22 * p + .2 * k
    return np.stack([t, p, k], -1), height, .006, rough


def printed():
    """Czerwień: nadruk. Pozostałe kanały są puste, bo barwę daje model."""
    im, d = canvas()
    s = N // 8
    for k, w in enumerate(WORDS):
        size = {1: .74, 2: .56, 3: .4, 4: .32, 5: .26}[max(1, len(w))]
        f = ImageFont.truetype(FONT, int(s * size))
        d.text(((k % 8 + .5) * s, (k // 8 + .5) * s), w, font=f, fill=255, anchor='mm')
    a = blur(grey(im), .7)
    fine = noise(312, .01, .2)
    return np.stack([a, a, a], -1), .5 + .1 * a + .06 * fine, .004, .46 + .08 * fine + .12 * a


def parts():
    """Barwne podzespoły widziane z góry. Szorstkość poniżej 0,4 oznacza metal."""
    r = rng(321)
    col, dc = canvas('RGB', (30, 31, 34))
    hei, dh = canvas('L', 90)
    rou, dr = canvas('L', 150)
    f = lambda size, font=FONT: ImageFont.truetype(font, size)

    def rect(x0, y0, x1, y1, c, h=None, m=None, radius=0):
        for d, v in ((dc, c), (dh, h), (dr, m)):
            if v is not None:
                d.rounded_rectangle((x0, y0, x1, y1), radius, fill=v)

    def disc(x, y, q, c, h=None, m=None):
        for d, v in ((dc, c), (dh, h), (dr, m)):
            if v is not None:
                d.ellipse((x - q, y - q, x + q, y + q), fill=v)

    def label(x, y, s, size, c, font=FONT, anchor='mm', h=None):
        dc.text((x, y), s, font=f(size, font), fill=c, anchor=anchor)
        if h is not None:
            dh.text((x, y), s, font=f(size, font), fill=h, anchor=anchor)

    at = lambda name: [round(v * N) for v in PARTS[name]]
    GOLD, SHINE, FLAT = (214, 164, 72), 70, 150
    # Procesor: zielona płytka, złote pola i metalowa pokrywa z grawerem.
    x, y, w, h = at('cpu')
    rect(x, y, x + w, y + h, (26, 84, 52), 70, 130)
    for k in range(17):
        t = 22 + k * (w - 44) / 16
        for a, b in ((x + t, y + 14), (x + t, y + h - 14), (x + 14, y + t), (x + w - 14, y + t)):
            rect(a - 8, b - 8, a + 8, b + 8, GOLD, 100, SHINE)
    q = 58
    rect(x + q, y + q, x + w - q, y + h - q, (112, 113, 116), 150, 92, 26)
    rect(x + q + 20, y + q + 20, x + w - q - 20, y + h - q - 20, (148, 149, 151), 215, 88, 18)
    label(x + w / 2, y + h * .43, 'NEX', 118, (26, 26, 28), h=190)
    label(x + w / 2, y + h * .62, '0x64', 66, (34, 34, 36), h=196)
    disc(x + q + 44, y + h - q - 44, 9, (70, 70, 72), 190)
    # Czarny układ z miedzianą ramką.
    x, y, w, h = at('chip')
    rect(x, y, x + w, y + h, (40, 41, 46), 160, FLAT)
    rect(x + 14, y + 14, x + w - 14, y + h - 14, (48, 49, 54), 190, 165, 12)
    label(x + w / 2, y + h * .4, 'KRNL', 112, (152, 152, 146))
    label(x + w / 2, y + h * .66, '1010-64', 50, (112, 112, 108), THIN)
    disc(x + 58, y + h - 58, 15, (22, 22, 25), 120)
    # Dwa moduły pamięci: osiem kości i złote styki.
    for name, base in (('ram', (24, 88, 54)), ('ram2', (22, 62, 118))):
        x, y, w, h = at(name)
        rect(x, y, x + w, y + h, base, 70, 130)
        for _ in range(60):
            a, b, l = x + r.integers(w - 60), y + r.integers(h), r.integers(20, 90)
            dc.line((a, b, min(x + w, a + l), b), fill=tuple(int(v * 1.35) for v in base), width=4)
        for k in range(8):
            a = x + 26 + k * (w - 52) / 8
            b = (w - 52) / 8 - 18
            rect(a, y + h * .13, a + b, y + h * .74, (30, 31, 35), 230, FLAT, 6)
            label(a + b / 2, y + h * .43, 'RAM', 34, (124, 124, 120))
        for k in range(44):
            a = x + 14 + k * (w - 28) / 44
            if k != 19:
                rect(a, y + h * .84, a + 15, y + h - 2, GOLD, 110, SHINE)
    x, y, w, h = at('ic')
    rect(x, y, x + w, y + h, (38, 39, 43), 170, FLAT)
    label(x + w / 2, y + h * .5, 'NEX', 84, (150, 150, 144))
    disc(x + 28, y + h - 30, 10, (22, 22, 24), 120)
    # Etykieta baterii, dookoła walca.
    x, y, w, h = at('battery')
    rect(x, y, x + w, y + h, (222, 150, 44), 150, 120)
    rect(x, y + h * .55, x + w, y + h, (34, 35, 39), 150, 120)
    label(x + w * .5, y + h * .28, '+', 120, (252, 244, 220))
    label(x + w * .5, y + h * .72, '1.5V', 70, (240, 232, 210))
    # Szufladowy serwer: rzędy dysków, diody i kratka.
    x, y, w, h = at('server')
    rect(x, y, x + w, y + h, (196, 166, 70), 130, 125)
    for k in range(4):
        b = y + 22 + k * (h - 30) / 4
        rect(x + 22, b, x + w - 22, b + 96, (46, 47, 52), 90, FLAT, 8)
        for i in range(12):
            rect(x + 40 + i * 24, b + 20, x + 52 + i * 24, b + 76, (22, 23, 26), 40, 170)
        for i in range(3):
            disc(x + w - 118 + i * 34, b + 48, 9, [(70, 230, 220), (250, 180, 60), (110, 230, 120)][(i + k) % 3], 140)
    # Wentylator i środek słonecznika z pestek.
    x, y, w, h = at('fan')
    rect(x, y, x + w, y + h, (30, 31, 34), 90, FLAT)
    disc(x + w / 2, y + h / 2, w * .47, (64, 66, 70), 120, 96)
    disc(x + w / 2, y + h / 2, w * .43, (24, 25, 28), 60, FLAT)
    label(x + w / 2, y + h / 2, 'NEX', 140, (170, 170, 164))
    x, y, w, h = at('seeds')
    rect(x, y, x + w, y + h, (58, 36, 18), 70, FLAT)
    for k in range(520):
        q, a = .47 * w * np.sqrt(k / 520), k * 2.39996
        v = r.uniform(.7, 1.15)
        disc(x + w / 2 + q * np.cos(a), y + h / 2 + q * np.sin(a), 11, tuple(int(c * v) for c in ((236, 168, 60) if k % 7 == 0 else (124, 78, 34))), 200)
    # Okna systemu, które suszą się na sznurze.
    x, y, w, h = at('window')
    rect(x, y, x + w, y + h, (240, 236, 222), 130, 190)
    rect(x, y, x + w, y + 74, (64, 150, 158), 130, 190)
    label(x + 34, y + 38, 'nex://dom', 44, (250, 250, 244), anchor='lm')
    for k, c in enumerate(((232, 96, 74), (240, 186, 74), (120, 196, 110))):
        disc(x + w - 150 + k * 48, y + 37, 15, c)
    for k in range(6):
        b = y + 124 + k * 58
        rect(x + 44, b, x + 44 + r.integers(380, 900), b + 20, [(110, 126, 128), (196, 120, 80), (92, 156, 120)][k % 3], None, None, 10)
    x, y, w, h = at('code')
    rect(x, y, x + w, y + h, (32, 40, 52), 130, 190)
    rect(x, y, x + w, y + 60, (220, 130, 64), 130, 190)
    label(x + 26, y + 31, 'main.nex', 38, (255, 250, 240), anchor='lm')
    for k in range(9):
        b, a = y + 92 + k * 45, x + 26 + [0, 1, 1, 2, 2, 1, 1, 0, 0][k] * 36
        for i in range(r.integers(1, 4)):
            l = int(r.integers(40, 130))
            rect(a, b, min(a + l, x + w - 20), b + 16, [(94, 214, 206), (240, 190, 96), (226, 230, 224), (150, 206, 120)][r.integers(4)], None, None, 8)
            a += l + 18
    x, y, w, h = at('photo')
    rect(x, y, x + w, y + h, (236, 232, 220), 130, 190)
    rect(x, y, x + w, y + 60, (96, 150, 92), 130, 190)
    label(x + 26, y + 31, 'lato.png', 38, (250, 250, 240), anchor='lm')
    rect(x + 30, y + 88, x + w - 30, y + h - 30, (134, 196, 222))
    disc(x + w * .72, y + h * .38, 44, (250, 220, 110))
    rect(x + 30, y + h * .68, x + w - 30, y + h - 30, (112, 168, 84))
    # Gniazdo, pola styków, etykieta.
    x, y, w, h = at('slot')
    rect(x, y, x + w, y + h, (206, 200, 182), 190, 140)
    rect(x + 10, y + h * .36, x + w - 10, y + h * .64, GOLD, 60, SHINE)
    x, y, w, h = at('pads')
    rect(x, y, x + w, y + h, (24, 70, 46), 70, 130)
    for k in range(14):
        rect(x + 6 + k * w / 14, y + 5, x + w / 14 * (k + 1) - 4, y + h - 5, GOLD, 120, SHINE)
    x, y, w, h = at('label')
    rect(x, y, x + w, y + h, (228, 222, 204), 120, 190)
    label(x + w / 2, y + h * .36, 'NEX 5.1', 52, (50, 52, 56))
    for k in range(34):
        if r.random() < .62:
            rect(x + 16 + k * 6.6, y + h * .62, x + 20 + k * 6.6, y + h * .9, (40, 42, 46))
    # Klawiatura na oparcie ławki.
    x, y, w, h = at('keyboard')
    rect(x, y, x + w, y + h, (40, 42, 46), 40, FLAT)
    names = '1234567890-=QWERTYUIOP[]ASDFGHJKL;<>ZXCVBNM,./?!'
    for k in range(48):
        a, b = x + 10 + (k % 12) * (w - 20) / 12, y + 10 + (k // 12) * (h - 20) / 4
        c = (84, 170, 170) if k % 12 in (0, 11) else (214, 208, 192)
        rect(a + 6, b + 6, a + (w - 20) / 12 - 6, b + (h - 20) / 4 - 6, c, 200, 140, 14)
        label(a + (w - 20) / 24, b + (h - 20) / 8, names[k], 54, (48, 50, 54))
    x, y, w, h = at('disk')
    rect(x, y, x + w, y + h, (40, 41, 45), 90, FLAT)
    disc(x + w / 2, y + h / 2, w * .46, (176, 178, 180), 160, 60)
    for q in np.linspace(.18, .44, 9):
        dc.ellipse((x + w * (.5 - q), y + h * (.5 - q), x + w * (.5 + q), y + h * (.5 + q)), outline=(150, 152, 156), width=3)
    disc(x + w / 2, y + h / 2, w * .13, (70, 72, 76), 200, 90)
    x, y, w, h = at('solar')
    rect(x, y, x + w, y + h, (20, 40, 92), 110, 110)
    for k in range(9):
        for d in (dc, dh):
            c = (170, 178, 196) if d is dc else 150
            d.line((x + k * w / 8, y, x + k * w / 8, y + h), fill=c, width=5)
            d.line((x, y + k * h / 8, x + w, y + k * h / 8), fill=c, width=5)
    fine = noise(322, .012, .2)
    colour = grey(col) * (.94 + .12 * fine)[..., None]
    return colour, blur(grey(hei), 1.2) + .02 * fine, .012, grey(rou) + .05 * (fine - .5)
