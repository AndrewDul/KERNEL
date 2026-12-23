"""Materiały powierzchni rozdziału „Pierwszy oddech”.

    py -3.11 tools/village/textures.py <katalog wyników> [nazwy warstw]

Każda warstwa to dwa kafelkujące się obrazy: barwa (sRGB) oraz normalna XY i szorstkość.
Gra składa je w dwie tablice tekstur, więc teren i wszystkie bryły mają po jednym materiale.
Potrzebuje numpy, scipy, Pillow i opencv-python.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

N = 2048
cv2.setNumThreads(2)


# --- podstawowe wzory, wszystkie okresowe ---------------------------------------------------
def rng(seed):
    return np.random.default_rng(seed)


def level(a, lo=0.5, hi=99.5):
    s = a[::7, ::7]
    p, q = np.percentile(s, [lo, hi])
    return np.clip((a - p) / (q - p), 0, 1).astype('f4')


def noise(seed, wave, slope=1.0, stretch=(1, 1)):
    """Szum o najdłuższej fali `wave` (ułamek kafelka). `stretch` wydłuża go wzdłuż U i V."""
    fx = np.fft.rfftfreq(N, 1 / N) * stretch[0]
    fy = np.fft.fftfreq(N, 1 / N)[:, None] * stretch[1]
    f = np.hypot(fx, fy)
    low = 1 / wave
    amp = np.where(f < 1e-6, 0, np.maximum(f, low) ** -(slope + 1)) * np.exp(-((low / np.maximum(f, 1e-6)) ** 4) * .4)
    r = rng(seed)
    spec = np.fft.rfft2(r.standard_normal((N, N)).astype('f4'))
    return level(np.fft.irfft2(spec * amp, s=(N, N)).astype('f4'))


def smooth(a, lo, hi):
    t = np.clip((a - lo) / (hi - lo), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, s):
    return gaussian_filter(a, s, mode='wrap')


def warp(a, dx, dy, amount):
    y, x = np.mgrid[0:N, 0:N].astype('f4')
    return map_coordinates(a, [y + (dy - .5) * amount, x + (dx - .5) * amount], order=1, mode='wrap')


def cells(seed, count, stretch=1.0, jitter=None, points=None):
    """Komórki Woronoja na torusie: odległość do krawędzi, do środka i numer komórki."""
    p = rng(seed).random((count, 2)) if points is None else points
    p = p.copy()
    box = np.array([1.0 * stretch, 1.0])
    tree = cKDTree(p * box % box, boxsize=box)
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    if jitter is not None:
        x = x + (jitter[0] - .5) * jitter[2]
        y = y + (jitter[1] - .5) * jitter[2]
    q = np.stack([(x.ravel() % 1) * stretch, y.ravel() % 1], 1) % box
    d, i = tree.query(q, k=2, workers=2)
    edge = (d[:, 1] - d[:, 0]) * .5
    return edge.reshape(N, N).astype('f4'), d[:, 0].reshape(N, N).astype('f4'), i[:, 0].reshape(N, N)


def rgb(*c):
    return np.array(c, 'f4') / 255


def mix(a, b, t):
    a = np.asarray(a, 'f4')
    b = np.asarray(b, 'f4')
    if t.ndim == 2:
        t = t[..., None]
    return a + (b - a) * t


def paint(base):
    return np.broadcast_to(np.asarray(base, 'f4'), (N, N, 3)).copy()


def ramp(t, *stops):
    """Kolor z listy (próg, barwa)."""
    xs = [s[0] for s in stops]
    return np.stack([np.interp(t, xs, [s[1][k] for s in stops]) for k in range(3)], -1).astype('f4')


def normal(height, metres, tile=2.0):
    """Normalna z wysokości: 0–1 odpowiada `metres` metrom na kafelku o boku `tile`."""
    k = metres * N / tile / 2
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * k
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * k
    z = 1 / np.sqrt(1 + dx * dx + dy * dy)
    return -dx * z, -dy * z


def cavity(height, radius, strength):
    """Ciemniejsze zagłębienia wypieczone w barwie."""
    return np.clip(1 - np.maximum(0, blur(height, radius) - height) * strength, .25, 1)[..., None]


# --- warstwy ------------------------------------------------------------------------------
def plaster():
    big, mid, fine = noise(1, .5, 1.2), noise(2, .12, 1), noise(3, .01, .3)
    trowel = noise(4, .2, 1.4, (1, 3.2))
    edge, _, _ = cells(5, 70, jitter=(noise(6, .1), noise(7, .1), .05))
    crack = (1 - smooth(edge, 0, .0011)) * smooth(noise(8, .4), .55, .75)
    chips = smooth(noise(9, .035, .6), .86, .93) * smooth(mid, .35, .7)
    h = .5 * trowel + .22 * mid + .10 * fine - .5 * crack - .28 * chips
    c = ramp(.6 * big + .4 * mid, (0, rgb(208, 197, 174)), (.45, rgb(229, 221, 203)), (1, rgb(241, 236, 222)))
    c = mix(c, rgb(186, 170, 142), smooth(noise(10, .3, 1.1, (3, .8)), .66, .98) * .35)
    c = mix(c, rgb(176, 160, 132), chips * .65)
    c = mix(c, rgb(120, 108, 90), crack * .6)
    c *= (.95 + .1 * fine)[..., None]
    return c * cavity(h, 9, .7), h, .012, .82 + .12 * fine


def brick():
    rows, cols = 24, 8
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    wob = (noise(11, .06) - .5) * .006, (noise(12, .06) - .5) * .006
    y2 = ((y + wob[1]) % 1) * rows
    row = np.floor(y2).astype(int) % rows
    x2 = ((x + wob[0]) % 1) * cols + (row % 2) * .5
    col = np.floor(x2).astype(int) % cols
    fy, fx = y2 % 1, x2 % 1
    r = rng(13)
    skew = r.normal(0, .03, (rows, cols))[row, col]
    ex = np.minimum(fx, 1 - fx) * 2 / cols
    ey = np.minimum(fy + skew * (fx - .5), 1 - fy - skew * (fx - .5)) * 2 / rows
    d = -np.hypot(np.maximum(.014 - ex, 0), np.maximum(.014 - ey, 0)) + .014
    rough, fine = noise(14, .03, .8), noise(15, .008, .3)
    body = smooth(d + (rough - .5) * .007, .0035, .0085)
    v = r.random((rows, cols))[row, col]
    tone = r.random((rows, cols))[row, col]
    c = ramp(np.clip(v * .8 + rough * .3 - .05, 0, 1), (0, rgb(118, 52, 38)), (.35, rgb(158, 72, 48)),
             (.7, rgb(181, 92, 60)), (1, rgb(202, 122, 84)))
    c = mix(c, rgb(88, 58, 52), (tone > .86) * .45)
    c = mix(c, rgb(196, 178, 154), smooth(noise(16, .15), .7, .95) * .3)
    mortar = mix(rgb(168, 156, 134), rgb(201, 190, 168), noise(17, .02, .4))
    c = mix(mortar, c, body)
    pits = smooth(noise(18, .012, .5), .8, .92)
    h = body * (.72 + .16 * v) + .16 * rough + .07 * fine - .2 * pits * body
    return c * (.93 + .14 * fine)[..., None] * cavity(h, 8, .8), h, .02, .84 + .1 * fine


def fieldstone():
    e, d, i = cells(21, 90, .8, jitter=(noise(22, .16, 2.2), noise(23, .16, 2.2), .05))
    rough, fine = noise(24, .08, 1), noise(25, .012, .5)
    body = smooth(e + (rough - .5) * .004, .002, .008)
    dome = np.sqrt(np.clip(e / .035, 0, 1))
    r = rng(26).random((90, 2))
    c = ramp(r[i, 0], (0, rgb(104, 98, 90)), (.3, rgb(136, 128, 115)), (.6, rgb(158, 144, 122)),
             (.85, rgb(122, 112, 106)), (1, rgb(172, 150, 122)))
    c = mix(c, c * 1.22, rough)
    c = mix(c, rgb(120, 124, 82), smooth(noise(27, .1), .68, .9) * .45)
    c = mix(mix(rgb(120, 110, 94), rgb(162, 150, 130), fine), c, body)
    h = body * (.45 + .4 * dome + .12 * r[i, 1]) + .16 * rough + .06 * fine
    return c * (.88 + .24 * fine)[..., None] * cavity(h, 12, .9), h, .05, .86 + .08 * fine


def grain(seed):
    """Słoje biegną wzdłuż U i omijają sęki."""
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    r = rng(seed)
    bend = (noise(seed + 1, .7, 1.6, (1, 1)) - .5) * .05
    knot = np.zeros((N, N), 'f4')
    for _ in range(9):
        kx, ky, s = r.random(), r.random(), r.uniform(.008, .017)
        dx = (x - kx + .5) % 1 - .5
        dy = (y - ky + .5) % 1 - .5
        g = np.exp(-((dx / (s * 3.4)) ** 2 + (dy / s) ** 2))
        bend += g * np.sign(dy) * s * .8
        knot = np.maximum(knot, np.exp(-((dx / (s * 1.1)) ** 2 + (dy / (s * .6)) ** 2)))
    base = noise(seed + 2, .05, .75, (30, 1))
    lines = map_coordinates(base, [((y + bend) % 1) * N, x * N], order=1, mode='wrap')
    fibre = noise(seed + 3, .012, .4, (24, 1))
    return lines, fibre, knot


def old_wood():
    lines, fibre, knot = grain(31)
    big = noise(36, .4, 1.2, (3, 1))
    split = smooth(noise(37, .03, .8, (40, 1)), .8, .9)
    t = np.clip(.62 * lines + .3 * big + .12 * fibre, 0, 1)
    c = ramp(t, (0, rgb(70, 52, 38)), (.35, rgb(112, 87, 64)), (.65, rgb(146, 119, 91)), (1, rgb(178, 154, 124)))
    c = mix(c, rgb(150, 143, 130), smooth(big, .45, .9) * .4)
    c = mix(c, rgb(58, 40, 28), knot * .75)
    c = mix(c, rgb(38, 28, 21), split * .8)
    h = .5 * lines + .2 * fibre - .6 * split - .2 * knot + .1 * big
    return c * (.92 + .16 * fibre)[..., None], h, .009, .76 + .16 * fibre


def painted_wood():
    lines, fibre, knot = grain(41)
    wear = noise(46, .12, .9, (4, 1))
    bare = smooth(wear * .7 + (1 - lines) * .4, .78, .84)
    paint_c = ramp(.5 * lines + .5 * noise(47, .3), (0, rgb(206, 203, 194)), (1, rgb(240, 238, 232)))
    wood = ramp(lines, (0, rgb(96, 78, 60)), (1, rgb(164, 142, 114)))
    c = mix(paint_c, wood, bare)
    h = .28 * lines + .12 * fibre + .35 * (1 - bare) - .15 * knot
    return c * (.95 + .1 * fibre)[..., None], h, .006, .5 + .32 * bare + .1 * fibre


def clay():
    big, mid, fine = noise(51, .35), noise(52, .06, .9), noise(53, .008, .3)
    pits = smooth(noise(54, .01, .5), .84, .93)
    c = ramp(.55 * big + .45 * mid, (0, rgb(140, 62, 40)), (.4, rgb(178, 86, 54)), (.75, rgb(198, 107, 70)),
             (1, rgb(216, 137, 98)))
    c = mix(c, rgb(92, 56, 45), smooth(noise(55, .1), .62, .95) * .5)
    c = mix(c, rgb(210, 180, 146), smooth(noise(56, .05, .7), .82, .95) * .4)
    lichen = smooth(noise(57, .035, .6), .88, .93)
    c = mix(c, rgb(170, 166, 128), lichen * .6)
    h = .3 * big + .3 * mid + .14 * fine - .3 * pits + .15 * lichen
    return c * (.92 + .16 * fine)[..., None], h, .008, .74 + .16 * fine


def moss():
    a, b, f = noise(61, .08, .8), noise(62, .02, .5), noise(63, .006, .2)
    e, _, _ = cells(64, 900, jitter=(noise(65, .02), noise(66, .02), .02))
    puff = np.sqrt(np.clip(e / .014, 0, 1))
    t = np.clip(.4 * a + .3 * puff + .3 * b, 0, 1)
    c = ramp(t, (0, rgb(44, 50, 22)), (.4, rgb(86, 96, 38)), (.75, rgb(126, 134, 56)), (1, rgb(164, 164, 82)))
    h = .5 * puff + .3 * a + .25 * f
    return c * (.82 + .36 * f)[..., None], h, .02, .93 + .05 * f


def metal():
    big, mid, fine = noise(71, .4), noise(72, .06, .8), noise(73, .006, .2)
    scratch = smooth(noise(74, .02, .5, (22, 1)), .84, .95)
    stain = smooth(noise(75, .12), .55, .9)
    c = paint(rgb(222, 220, 216)) * (.86 + .14 * big)[..., None]
    c = mix(c, rgb(128, 116, 104), stain * .55)
    h = .3 * mid + .1 * fine - .25 * scratch
    return c, h, .003, np.clip(.32 + .34 * stain + .16 * mid - .08 * scratch, .15, .95)


def fabric():
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    k = 256 * np.pi
    u, v = np.abs(np.sin(x * k)), np.abs(np.sin(y * k))
    over = ((np.floor(x * 256) + np.floor(y * 256)) % 2) > .5
    weave = np.where(over, u * .7 + v * .3, v * .7 + u * .3)
    fold, big = noise(81, .25, 1.6, (1, 4)), noise(82, .4)
    c = paint(rgb(236, 232, 224)) * (.8 + .2 * weave)[..., None] * (.9 + .1 * big)[..., None]
    c = mix(c, rgb(186, 172, 146), smooth(noise(83, .2), .6, .95) * .28)
    return c, .10 * weave + .8 * fold, .009, .88 + .06 * weave


def limestone():
    big, mid, fine = noise(91, .4), noise(92, .05, .8), noise(93, .007, .3)
    pits = smooth(noise(94, .018, .5), .8, .9)
    c = ramp(.5 * big + .5 * mid, (0, rgb(158, 151, 137)), (.5, rgb(188, 182, 168)), (1, rgb(214, 209, 196)))
    c = mix(c, rgb(108, 102, 90), pits * .5)
    c = mix(c, rgb(126, 126, 92), smooth(noise(95, .15), .7, .95) * .35)
    h = .4 * mid + .15 * fine - .4 * pits + .2 * big
    return c * (.93 + .14 * fine)[..., None], h, .01, .86 + .08 * fine


def rope():
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    twist = np.abs(np.sin((x * 24 + y * 3) * np.pi))
    fibre = noise(101, .02, .5, (6, 1))
    c = ramp(np.clip(.65 * twist + .35 * fibre, 0, 1), (0, rgb(86, 64, 38)), (.5, rgb(158, 128, 82)), (1, rgb(206, 180, 128)))
    return c, .7 * twist + .25 * fibre, .02, .92 + .04 * fibre


def oak_bark():
    a = noise(111, .16, 2.2), noise(112, .16, 2.2)
    e, _, i = cells(113, 900, .16, jitter=(a[0], a[1], .05))
    ridge = np.sqrt(smooth(e, .0, .009))
    mid, fine = noise(114, .04, .8, (3, 1)), noise(115, .008, .3, (3, 1))
    t = np.clip(.6 * ridge + .3 * mid + .1 * fine, 0, 1)
    c = ramp(t, (0, rgb(40, 31, 24)), (.35, rgb(84, 69, 54)), (.7, rgb(124, 107, 86)), (1, rgb(158, 142, 118)))
    c = mix(c, rgb(112, 122, 74), smooth(noise(116, .2), .62, .9) * .32 * ridge)
    h = .7 * ridge + .24 * mid + .08 * fine
    return c * (.88 + .24 * fine)[..., None], h, .045, .92 + .05 * fine


def birch_bark():
    paper, mid, fine = noise(121, .3, 1, (1, .5)), noise(122, .03, .7, (1, 6)), noise(123, .006, .3)
    lent = smooth(noise(124, .016, .7, (1, 9)), .80, .88)
    scar = smooth(noise(125, .09, 1, (1, 2.4)), .83, .92)
    c = ramp(.6 * paper + .4 * mid, (0, rgb(196, 184, 166)), (.5, rgb(226, 220, 208)), (1, rgb(243, 240, 232)))
    c = mix(c, rgb(214, 172, 138), smooth(noise(126, .2), .7, .95) * .35)
    c = mix(c, rgb(62, 54, 48), lent * .8)
    c = mix(c, rgb(38, 33, 30), scar * .92)
    h = .3 * mid + .1 * fine - .25 * lent + .5 * scar * noise(127, .02, .5)
    return c, h, .014, .72 + .2 * scar + .05 * fine


def pine_bark():
    e, d, i = cells(131, 420, .4, jitter=(noise(132, .1, 1.9), noise(133, .1, 1.9), .035))
    plate = smooth(e, .0005, .006)
    flake, fine = noise(134, .03, .8, (2, 1)), noise(135, .007, .3)
    v = rng(136).random(420)[i]
    c = ramp(np.clip(.5 * v + .5 * flake, 0, 1), (0, rgb(122, 70, 44)), (.5, rgb(166, 104, 66)), (1, rgb(198, 144, 100)))
    c = mix(c, rgb(118, 104, 92), smooth(noise(137, .25), .5, .85) * .5)
    c = mix(rgb(46, 32, 25), c, plate)
    h = plate * (.55 + .25 * v) + .25 * flake
    return c * (.9 + .2 * fine)[..., None], h, .03, .9 + .05 * fine


def rock():
    big, mid, fine = noise(141, .5, 1.1), noise(142, .08, .9), noise(143, .006, .2)
    e, _, _ = cells(144, 26, jitter=(noise(145, .12), noise(146, .12), .12))
    crack = (1 - smooth(e, 0, .003)) * smooth(noise(147, .3), .5, .7)
    speck = smooth(noise(148, .005, .1), .8, .95)
    c = ramp(.6 * mid + .4 * big, (0, rgb(98, 94, 88)), (.5, rgb(138, 133, 124)), (1, rgb(178, 172, 160)))
    c = mix(c, rgb(76, 72, 70), speck * .5)
    c = mix(c, rgb(176, 172, 132), smooth(noise(149, .06, .6), .82, .9) * .5)
    c = mix(c, rgb(60, 55, 50), crack * .7)
    h = .45 * mid + .3 * big + .08 * fine - .45 * crack
    return c * (.9 + .2 * fine)[..., None] * cavity(h, 10, .8), h, .035, .84 + .1 * fine


def end_grain():
    """Przekrój pnia: środek kafelka to rdzeń, a koło o promieniu 0,5 to kora."""
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N - .5
    wob = noise(151, .3, 1.2) - .5
    rad = np.hypot(x, y) * 2 + wob * .05
    ang = np.arctan2(y, x)
    ring = .5 + .5 * np.sin(rad ** .85 * 150 + wob * 5)
    fine = noise(152, .01, .4)
    crack = np.zeros((N, N), 'f4')
    for k, q in enumerate((.4, 2.3, -1.9, -.7)):
        dq = np.abs((ang - q + np.pi) % (2 * np.pi) - np.pi) * rad
        crack = np.maximum(crack, (1 - smooth(dq, .002, .012)) * smooth(rad, .08, .2) * (1 - smooth(rad, .55 + .1 * k, .8)))
    c = ramp(np.clip(.55 * ring + .35 * rad + .1 * fine, 0, 1), (0, rgb(146, 98, 54)), (.5, rgb(196, 150, 94)), (1, rgb(224, 188, 134)))
    c = mix(c, rgb(150, 132, 108), noise(153, .3)[..., None][..., 0] * .35)
    c = mix(c, rgb(66, 44, 28), crack * .8)
    c = mix(c, rgb(76, 58, 42), smooth(rad, .9, .95))
    return c * (.9 + .2 * fine)[..., None], .3 * ring - .6 * crack + .1 * fine, .006, .85 + .08 * fine


# --- teren --------------------------------------------------------------------------------
def strokes(img, height, seed, count, length, width, colours, bend=.5, first=0., last=1., curl=None):
    """Rysuje źdźbła i igły z zawijaniem na brzegach. Późniejsze leżą wyżej."""
    r = rng(seed)
    p = r.random((count, 2)) * N
    a = r.random(count) * 2 * np.pi
    ln = r.uniform(*length, count) * N / 2
    w = r.uniform(*width, count) * N / 2
    turn = r.normal(0, bend, count)
    pick = r.random(count)
    light = r.normal(1, .13, count)
    xs = [k / (len(colours) - 1) for k in range(len(colours))]
    cols = np.stack([np.interp(pick, xs, [c[k] for c in colours]) for k in range(3)], 1) * light[:, None]
    t = np.linspace(0, 1, 5)
    for k in range(count):
        ang = a[k] + turn[k] * t
        pts = np.stack([np.cumsum(np.cos(ang)), np.cumsum(np.sin(ang))], 1) * ln[k] / 5 + p[k]
        z = first + (last - first) * k / count
        lo, hi = pts.min(0) - 4, pts.max(0) + 4
        ox = [0] + ([N] if lo[0] < 0 else []) + ([-N] if hi[0] > N else [])
        oy = [0] + ([N] if lo[1] < 0 else []) + ([-N] if hi[1] > N else [])
        for dx in ox:
            for dy in oy:
                q = ((pts + (dx, dy)) * 16).astype(np.int32)
                for s in range(4):
                    wd = max(1, int(round(w[k] * (1 - .22 * s))))
                    shade = .74 + .13 * s
                    cv2.line(img, tuple(map(int, q[s])), tuple(map(int, q[s + 1])), tuple(map(float, np.clip(cols[k] * shade, 0, 1))), wd, cv2.LINE_AA, 4)
                    cv2.line(height, tuple(map(int, q[s])), tuple(map(int, q[s + 1])), float(z * (.75 + .08 * s)), wd, cv2.LINE_AA, 4)


def grass():
    soil = ramp(noise(201, .1), (0, rgb(38, 42, 18)), (1, rgb(70, 72, 34)))
    img, h = np.ascontiguousarray(soil), np.zeros((N, N), 'f4')
    dark = [rgb(46, 66, 20), rgb(66, 90, 28), rgb(84, 104, 36)]
    lit = [rgb(74, 102, 30), rgb(102, 130, 42), rgb(128, 150, 58), rgb(150, 158, 78)]
    strokes(img, h, 202, 16000, (.05, .11), (.003, .006), dark, .7, .1, .5)
    strokes(img, h, 203, 15000, (.05, .13), (.003, .006), lit, .7, .45, 1)
    strokes(img, h, 204, 900, (.05, .12), (.002, .004), [rgb(168, 156, 96), rgb(196, 184, 126)], .5, .7, .9)
    tone = noise(205, .5)
    return img * (.86 + .28 * tone)[..., None] * cavity(blur(h, 1), 6, .75), blur(h, .8), .03, .88 + .06 * tone


def meadow():
    soil = ramp(noise(211, .1), (0, rgb(54, 50, 24)), (1, rgb(94, 86, 44)))
    img, h = np.ascontiguousarray(soil), np.zeros((N, N), 'f4')
    strokes(img, h, 212, 13000, (.06, .13), (.003, .006), [rgb(66, 84, 28), rgb(94, 112, 40), rgb(122, 128, 56)], .7, .1, .5)
    strokes(img, h, 213, 10000, (.06, .15), (.002, .005), [rgb(98, 122, 42), rgb(140, 148, 66), rgb(178, 168, 96), rgb(200, 184, 120)], .6, .4, .9)
    r = rng(214)
    for x, y, s, g in zip(r.random(1500) * N, r.random(1500) * N, r.uniform(9, 17, 1500), r.random(1500)):
        for q in (0, 2.09, 4.19):
            a = q + g * 6
            c = (np.array(rgb(70, 104, 38)) * (.8 + .5 * g)).tolist()
            o = (int((x + np.cos(a) * s * .62) % N), int((y + np.sin(a) * s * .62) % N))
            cv2.circle(img, o, int(s * .55), c, -1, cv2.LINE_AA)
            cv2.circle(h, o, int(s * .55), .95, -1, cv2.LINE_AA)
    tone = noise(215, .5)
    return img * (.88 + .24 * tone)[..., None] * cavity(blur(h, 1), 6, .75), blur(h, .8), .03, .9 + .05 * tone


def pebbles(seed, count, size, jitter=.012):
    e, d, i = cells(seed, count, jitter=(noise(seed + 1, .05, 2), noise(seed + 2, .05, 2), jitter))
    r = rng(seed + 3).random((count, 3))
    rad = size[0] + (size[1] - size[0]) * r[i, 0] ** 3
    return np.sqrt(np.clip(1 - (d / rad) ** 2, 0, 1)) * (r[i, 1] > .35), r[i, 2]


def path():
    big, mid, fine = noise(221, .5), noise(222, .07, .9), noise(223, .007, .3)
    s1, v1 = pebbles(224, 700, (.004, .016))
    s2, v2 = pebbles(228, 5200, (.0015, .005))
    c = ramp(.55 * big + .45 * mid, (0, rgb(128, 98, 66)), (.45, rgb(164, 130, 90)), (1, rgb(192, 160, 118)))
    c = mix(c, rgb(110, 84, 58), smooth(noise(232, .12), .62, .9) * .4)
    stone = ramp(v1, (0, rgb(136, 122, 104)), (.6, rgb(178, 160, 134)), (1, rgb(204, 190, 168)))
    c = mix(c, stone, smooth(s1, .1, .35))
    c = mix(c, ramp(v2, (0, rgb(112, 92, 70)), (1, rgb(198, 176, 144))), smooth(s2, .1, .4) * .8)
    h = .35 * mid + .2 * big + .08 * fine + .42 * s1 + .16 * s2
    return c * (.9 + .2 * fine)[..., None] * cavity(h, 7, .9), h, .03, .9 + .06 * fine


def mud():
    big, mid, fine = noise(241, .4), noise(242, .08, 1), noise(243, .01, .4)
    s, v = pebbles(244, 500, (.003, .012))
    c = ramp(.5 * big + .5 * mid, (0, rgb(62, 48, 34)), (.5, rgb(88, 70, 49)), (1, rgb(118, 97, 70)))
    c = mix(c, rgb(150, 136, 116), smooth(s, .1, .4) * .8)
    h = .6 * mid + .2 * big + .3 * s + .05 * fine
    return c * (.94 + .12 * fine)[..., None], h, .03, .38 + .3 * smooth(mid, .3, .8) + .05 * fine


def sand():
    y, x = np.mgrid[0:N, 0:N].astype('f4') / N
    big, mid, fine = noise(251, .5), noise(252, .05, .8), noise(253, .004, .1)
    wave = .5 + .5 * np.sin((y * 15 + (noise(254, .4, 1.4) - .5) * 5) * 2 * np.pi)
    s, v = pebbles(255, 420, (.002, .01))
    c = ramp(.4 * big + .3 * mid + .3 * wave, (0, rgb(182, 156, 116)), (.5, rgb(208, 184, 142)), (1, rgb(228, 208, 170)))
    c = mix(c, ramp(v, (0, rgb(140, 124, 104)), (1, rgb(232, 222, 204))), smooth(s, .1, .4) * .85)
    h = .4 * wave * smooth(big, .25, .7) + .2 * mid + .06 * fine + .35 * s
    return c * (.9 + .2 * fine)[..., None], h, .018, .9 + .06 * fine


def litter():
    base = ramp(noise(261, .1), (0, rgb(44, 33, 22)), (1, rgb(78, 60, 40)))
    img, h = np.ascontiguousarray(base), np.zeros((N, N), 'f4')
    strokes(img, h, 262, 15000, (.04, .1), (.0015, .003), [rgb(92, 64, 38), rgb(132, 94, 56), rgb(158, 120, 76)], .2, .05, .5)
    r = rng(263)
    tones = [rgb(110, 74, 40), rgb(142, 98, 54), rgb(166, 126, 76), rgb(120, 104, 58), rgb(96, 60, 38)]
    for k in range(2600):
        x, y, s, a, g = r.random() * N, r.random() * N, r.uniform(12, 30), r.random() * 6.28, r.random()
        q = np.linspace(0, 2 * np.pi, 14)
        lx, ly = np.cos(q) * s, np.sin(q) * s * r.uniform(.35, .6) * (1 - .3 * np.cos(q))
        p = np.stack([lx * np.cos(a) - ly * np.sin(a) + x, lx * np.sin(a) + ly * np.cos(a) + y], 1)
        c = (tones[int(r.integers(5))] * r.uniform(.75, 1.2)).tolist()
        for dx in (0, N if x < 40 else 0, -N if x > N - 40 else 0):
            for dy in (0, N if y < 40 else 0, -N if y > N - 40 else 0):
                pts = ((p + (dx, dy)) * 16).astype(np.int32)
                cv2.fillPoly(img, [pts], c, cv2.LINE_AA, 4)
                cv2.fillPoly(h, [pts], float(.4 + .5 * k / 2600), cv2.LINE_AA, 4)
                e = np.array([[x - np.cos(a) * s, y - np.sin(a) * s], [x + np.cos(a) * s, y + np.sin(a) * s]]) + (dx, dy)
                e = (e * 16).astype(np.int32)
                cv2.line(img, tuple(map(int, e[0])), tuple(map(int, e[1])), (np.array(c) * 1.25).tolist(), 1, cv2.LINE_AA, 4)
    strokes(img, h, 264, 260, (.08, .3), (.006, .012), [rgb(70, 52, 38), rgb(112, 90, 68)], .3, .8, 1)
    m, _, _, _ = moss()
    cover = smooth(noise(265, .25), .62, .78)
    img = mix(img, m, cover * .85)
    h = h * (1 - .5 * cover) + .5 * cover
    return img * cavity(blur(h, 1), 7, .8), blur(h, .8), .035, .92 + .04 * noise(266, .1)


def soil():
    e, d, i = cells(271, 1500, jitter=(noise(272, .05), noise(273, .05), .03))
    clod = np.sqrt(np.clip(e / .012, 0, 1))
    big, mid, fine = noise(274, .4), noise(275, .04, .8), noise(276, .007, .3)
    c = ramp(np.clip(.4 * clod + .4 * mid + .2 * big, 0, 1), (0, rgb(48, 34, 24)), (.5, rgb(84, 62, 43)), (1, rgb(122, 95, 68)))
    h = .5 * clod * (.5 + .5 * rng(277).random(1500)[i]) + .4 * mid + .08 * fine
    return c * (.88 + .24 * fine)[..., None] * cavity(h, 8, .8), h, .045, .93 + .04 * fine


def cobble():
    e, d, i = cells(281, 58, jitter=(noise(282, .2, 2.2), noise(283, .2, 2.2), .04))
    mid, fine = noise(284, .05, .8), noise(285, .007, .3)
    body = smooth(e + (mid - .5) * .005, .005, .011)
    v = rng(286).random((58, 2))[i]
    c = ramp(v[..., 0], (0, rgb(138, 128, 112)), (.5, rgb(170, 160, 142)), (1, rgb(196, 184, 160)))
    c = mix(c, c * 1.16, mid)
    g, gh, _, _ = grass()
    c = mix(g * .9, c, body)
    h = body * (.55 + .15 * v[..., 1]) + .12 * mid + (1 - body) * gh * .4
    return c * (.93 + .14 * fine)[..., None] * cavity(h, 10, .6), h, .04, .84 + .08 * fine


SOLID = ['plaster', 'brick', 'fieldstone', 'old_wood', 'painted_wood', 'clay', 'moss', 'metal', 'fabric',
         'limestone', 'rope', 'oak_bark', 'birch_bark', 'pine_bark', 'rock', 'end_grain', 'pcb', 'parts', 'printed']
#: Te warstwy maluje circuits.py.
CIRCUITS = ('pcb', 'parts', 'printed')
GROUND = ['grass', 'meadow', 'path', 'mud', 'sand', 'litter', 'soil', 'cobble']


def make(job):
    group, name, out = job
    if name in CIRCUITS:
        import circuits
        colour, height, depth, rough = getattr(circuits, name)()
    else:
        colour, height, depth, rough = globals()[name]()
    nx, ny = normal(height.astype('f4'), depth)
    data = np.stack([nx * .5 + .5, ny * .5 + .5, np.clip(rough, 0, 1)], -1)
    done = []
    for size in (2048, 1024, 512):
        for kind, a, q in (('barwa', colour, 86), ('relief', data, 88)):
            image = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1'))
            if size != N:
                image = image.resize((size, size), Image.BOX)
            file = Path(out) / str(size) / f'{group}_{name}_{kind}.webp'
            file.parent.mkdir(parents=True, exist_ok=True)
            image.save(file, quality=q, method=4)
            done.append(file.stat().st_size // 1024)
    return f'{name}: {done} KB'


if __name__ == '__main__':
    out, wanted = sys.argv[1], sys.argv[2:]
    jobs = [(g, n, out) for g, names in (('bryly', SOLID), ('teren', GROUND)) for n in names if not wanted or n in wanted]
    with ProcessPoolExecutor(7) as pool:
        for line in pool.map(make, jobs):
            print(line, flush=True)
