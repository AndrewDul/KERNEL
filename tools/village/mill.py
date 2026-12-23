"""Młyn wodny. Bryła stoi na wschodnim brzegu, a koło na zachód od niej, w nurcie strumienia.

Koło jest odsunięte na południe od korpusu, bo kamera patrzy z południowego wschodu i dom by je zasłonił.
Układ: +Z to wschód (wejście), +X to północ. Woda leży na Y = −0,9 względem ziemi przy domu.
"""
import numpy as np

from houses import GREEN, House, stoop
from digital import ALU, BOARDS, CABLES, CU, DARK_IC, DIGITS, braid, can, circuit, digits, glyphs, keycaps, lin, plates, slabs
from kit import *
from kit import FLOOR, TOP
from mesh import *

WATER_Y = -.9
WHEEL = np.array([-4.5, 1.52, -9.1])
RADIUS = 2.92
WIDTH = 1.25


def ring(m, r0, r1, z0, z1, layer, tint=1., segs=64):
    """Obręcz o prostokątnym przekroju wokół osi Z."""
    n = (segs, segs * 2 // 3, segs // 3)[m.level]
    q = np.linspace(0, 2 * np.pi, n + 1)
    e = np.stack([np.cos(q), np.sin(q)], -1)
    prof = [(r1, z0), (r1, z1), (r0, z1), (r0, z0), (r1, z0)]
    for (ra, za), (rb, zb) in zip(prof, prof[1:]):
        P = np.array([np.c_[e * ra, np.full(n + 1, za)], np.c_[e * rb, np.full(n + 1, zb)]])
        m.grid(P, layer, tint)


def wheel(m):
    """Koło jest wentylatorem: jedenaście wygiętych łopat w drewnianej obręczy z pierścieniem diod."""
    old = np.array([.8, .72, .62])
    with m.at(WHEEL), m.on('wheel', (0, 0, 0), spin=-.42):
        for s in (-1, 1):
            z = s * WIDTH / 2
            ring(m, RADIUS - .3, RADIUS - .06, z - .07, z + .07, WOOD, old)
            for r0, r1 in ((RADIUS - .062, RADIUS - .04), (RADIUS - .32, RADIUS - .298)):
                ring(m, r0, r1, z - .085, z + .085, CHROME, CU)
            ring(m, RADIUS - .22, RADIUS - .15, z - .09, z + .09, GLOW, np.array(TEAL) * .62)
            for k in range(16):
                a = np.radians(k * 22.5)
                m.box(((RADIUS - .18) * np.cos(a), (RADIUS - .18) * np.sin(a), z + s * .072), (.3, .09, .02), WOOD, .004, a=(0, 0, k * 22.5), tint=old * .8)
        # Poprzeczki wiążą obie obręcze i zbierają wodę.
        for k in range(22):
            a = k * 360 / 22
            with m.at((0, 0, 0), (0, 0, a)):
                m.box((RADIUS - .18, 0, 0), (.26, .05, WIDTH - .12), WOOD, .008, tint=old * .95, vary=.2, grain=2)
        rows, cols = ((11, 7), (7, 5), (4, 3))[m.level]
        t, u = np.linspace(0, 1, rows), np.linspace(-1, 1, cols)
        T, U = np.meshgrid(t, u, indexing='ij')
        rad = .5 + (RADIUS - .86) * T
        for k in range(11):
            a = k * 2 * np.pi / 11 + T * .5 + U * (.24 + .02 * T) * (1.12 - .35 * T)
            z = U * (WIDTH * .36) * (1 - .35 * T) + .05 * np.cos(U * np.pi / 2)
            P = np.stack([rad * np.cos(a), rad * np.sin(a), z], -1)
            m.grid(P, PLASTIC, lin(.03, .3, .3), flip=True)
            m.grid(P - [0, 0, .025], PLASTIC, lin(.02, .2, .2))
        for z0, z1, r in ((-.46, .46, .56), (.46, .5, .5), (-.5, -.46, .5)):
            m.tube([(0, 0, z0), (0, 0, z1)], r, PLASTIC, 26, tint=lin(.03, .032, .036))
        for s in (-1, 1):
            plates(m, [(0, 0, s * .5)], (s, 0, 0), (0, 1, 0), (0, 0, s), .68, .68, .012, 'fan', crop=(.03, .03, .97, .97), flat=True)
        ring(m, .56, .6, -.44, .44, GLOW, np.array(TEAL) * .5, 26)
        m.tube([(0, 0, -1.75), (0, 0, -.5)], .15, WOOD, 14, tint=old * .85, caplayer=RINGS)
        m.tube([(0, 0, .5), (0, 0, 4.7)], .15, WOOD, 14, tint=old * .85, caplayer=RINGS)
        for z in (-1.5, -.95, .95, 1.6, 4.3):
            m.tube([(0, 0, z - .04), (0, 0, z + .04)], .172, METAL, 14, tint=IRON)
        m.data['wheel'] = dict(centre=[round(float(v), 3) for v in WHEEL], radius=RADIUS, width=WIDTH, water=WATER_Y)


def bearing(m, z, foot, stone=True):
    """Kozioł z belek pod łożysko osi."""
    x, y, _ = WHEEL
    old = (.82, .74, .66)
    with m.at((x, 0, z)):
        for s in (-1, 1):
            m.beam((s * .95, foot, 0), (s * .27, y - .02, 0), .26, .26, WOOD, .02, up=(0, 0, 1), tint=old, wobble=.006)
        m.box((0, y - .28, 0), (1.5, .24, .32), WOOD, .02, tint=old, wobble=.006)
        m.box((0, foot + .7, 0), (1.75, .18, .2), WOOD, .016, tint=old)
        for s in (-1, 1):
            m.box((s * .27, y + .05, 0), (.2, .52, .3), WOOD, .018, tint=old)
        m.box((0, y + .27, 0), (.78, .13, .34), WOOD, .018, tint=old)
        for s in (-1, 1):
            m.tube([(s * .27, y + .32, 0), (s * .27, y + .37, 0)], .035, METAL, 6, tint=IRON)
        ring_z = .17
        m.boxes([(0, y - .16, ring_z), (0, y - .16, -ring_z)], (.6, .06, .02), METAL, .004, tint=IRON)
        if stone:
            r = np.random.default_rng(int(abs(z) * 10))
            for k in range(11):
                a = k / 11 * 2 * np.pi
                m.rock((1.15 * np.cos(a), foot + .05, .62 * np.sin(a)), r.uniform(.5, .85, 3) * [1, .8, 1], 900 + k + int(abs(z)), ROCK, .95, 5, moss=.35)
            m.rock((0, foot - .1, 0), (2.0, .9, 1.3), 950, ROCK, .9, 7, moss=.2)


def build(level, yaw):
    h = House('M', level, 8.8, 12.0, z=-.4, x=2.4, yaw=yaw, wear=.42, shutter=None, frame=(.5, .36, .25), door=(.56, .4, .28), gable='boards',
              boards=(.72, .62, .52), timber=(.72, .6, .5), moss=.16, plinth=BRICK, plinthtint=(.95, .9, .86), attic=True)
    m = h.m
    h.wall('front', [-2.7, 2.7], [0], size=(1.05, 1.3))
    h.wall('back', [-2.2, 2.2], size=(1.05, 1.3), shutters=False)
    h.wall('left', [-3.6, 0, 3.6], size=(1.05, 1.3))
    h.wall('right', [-3.2, 3.0], size=(1.05, 1.3))
    k = h.z0 + 4.0
    h.rooms([(h.x0, h.x1, k, h.z1, 'boards'), (h.x0, h.x1, h.z0, k, 'tiles', (.92, .88, .82))], [((h.x0, k), (h.x1, k), [5.6])], ['hala młyńska', 'komora mechanizmu'])
    m.anchor('millstones', (h.x0 + 2.2, FLOOR, k + 3.2), width=2.6, depth=2.6)
    h.roof('z', pitch=47, eave=.55, verge=.6)
    h.chimney(4.1, -2.6, .7)
    stoop(h, 0, 3.2)
    with m.on('roof'), m.at((h.x, 0, h.z + h.B / 2)):
        shed_roof(m, 3.2, 1.2, 3.55, 3.05, 0, h.spec, 3, 'tiles', .15)
        # Belka z krążkiem do wciągania worków na strych.
        y = h.r['top'] - .9
        m.box((0, y, .55), (.18, .22, 1.7), WOOD, .016, tint=h.spec['timber'], grain=2)
        m.tube([(-.05, y - .26, 1.2), (.05, y - .26, 1.2)], .14, METAL, 14, tint=IRON)
        m.tube([(0, y - .4, 1.33), (0, y - 1.9, 1.33)], .018, ROPE, 6)
        m.tube([(0, y - 1.9, 1.33), (.05, y - 2.0, 1.33), (0, y - 2.08, 1.33), (-.06, y - 2.0, 1.33)], .014, METAL, 6, tint=IRON)
    a, b = h.frame('front')
    with a, b:
        for s in (-1, 1):
            m.beam((s * 1.55, 2.35, .04), (s * 1.55, 3.05, .95), .1, .1, WOOD, .012, tint=h.spec['timber'])
    h.lamps('front', [-1.8], 2.6)
    h.pipes('left', -1.9)
    h.pipes('front', 3.7)
    with m.on('far'):
        terrace(m, h)
        bearing(m, WHEEL[2] - 1.28, -2.0)
        bearing(m, WHEEL[2] + 1.28, -.7)
        wheel(m)
        # Kamienny fundament od strony wody.
        r = np.random.default_rng(5)
        for k in range(46):
            x = r.uniform(-7, 7)
            z = -7.7 - abs(r.normal(0, .35)) - .1
            if abs(x - WHEEL[0]) < 3.3:
                z = -7.35 + r.uniform(-.12, .1)
            m.rock((x, -.25 - r.uniform(0, .75), z), r.uniform(.5, 1.15, 3) * [1.1, .8, .9], 1200 + k, ROCK, r.uniform(.8, 1.05), 5, moss=.3)
    return h


def terrace(m, h):
    """Niski kamienny taras z przekładnią, która prowadzi napęd do młyna."""
    x0, x1, z0, z1 = -6.9, h.x - h.L / 2, -7.1, -1.6
    y = FLOOR
    # Mur oporowy z ciosów, a na wierzchu płyty.
    m.box(((x0 + x1) / 2, y / 2 - .45, (z0 + z1) / 2), (x1 - x0 - .1, y + .86, z1 - z0 - .1), STONE, .05)
    n, k = 9, 11
    r = np.random.default_rng(3)
    dx, dz = (x1 - x0) / n, (z1 - z0) / k
    c = np.array([(x0 + (i + .5) * dx, y - .02 + r.uniform(-.01, .01), z0 + (j + .5) * dz) for i in range(n) for j in range(k)])
    m.boxes(c, (dx - .02, .12, dz - .02), LIME, .02, tint=(.92, .88, .82), vary=.18, over=MOSS, amount=.1)
    m.solid(((x0 + x1) / 2, .6, (z0 + z1) / 2), (x1 - x0 + .1, 1.6, z1 - z0 + .1), tag='terrace')
    old = (.8, .7, .6)
    wx, wy = WHEEL[0], WHEEL[1]
    # Skrzynia przekładni ze stożkowym kołem widocznym w okienku.
    with m.at((wx, 0, -4.35)):
        m.boxes([(-.7, 1.2, -.62), (.7, 1.2, -.62), (-.7, 1.2, .62), (.7, 1.2, .62)], (.16, 1.8, .16), WOOD, .016, tint=old)
        for q in np.arange(.45, 2.05, .2):
            m.box((0, q, .66), (1.36, .185, .04), WOOD, .008, tint=(.86, .74, .62))
        for q in np.arange(.45, 1.15, .2):
            m.boxes([(-.72, q, 0), (.72, q, 0)], (.04, .185, 1.2), WOOD, .008, tint=(.86, .74, .62), grain=2)
        m.box((0, 2.15, 0), (1.75, .08, 1.6), WOOD, .014, a=(0, 0, -7), tint=old, grain=2)
        with m.at((0, wy, -.2)):
            ring(m, .3, .56, -.07, .07, WOOD, old, 28)
            for k in range(20):
                a = k * 18
                m.box((.6 * np.cos(np.radians(a)), .6 * np.sin(np.radians(a)), 0), (.12, .06, .1), WOOD, .006, a=(0, 0, a), tint=(.9, .8, .66))
        # Wał napędowy do ściany młyna.
        m.tube([(.55, wy, .15), (x1 - wx + .1, wy, .15)], .1, WOOD, 12, tint=old)
        for q in (.9, 1.8):
            m.tube([(q, wy, .15), (q + .08, wy, .15)], .125, METAL, 12, tint=IRON)
        m.box((x1 - wx - .02, wy, .15), (.1, .6, .6), WOOD, .014, tint=old)
    # Dwa stare kamienie młyńskie oparte o ścianę.
    for k, (x, z, lean) in enumerate(((x1 - .35, -2.3, 14), (x1 - .62, -2.75, 20))):
        with m.at((x, y + .56, z), (0, 0, lean)):
            m.lathe([(.12, -.11), (.55, -.11), (.57, -.08), (.57, .08), (.55, .11), (.12, .11), (.12, -.11)], LIME, 26, tint=(.86, .84, .8), axis=0)
    # Skrzynka sterująca kołem na miedzianym słupku.
    with m.at((-6.2, 0, -2.3), (0, 0, 0)):
        copper(m, [(0, .3, 0), (0, 1.35, 0)], .035, False)
        tech_panel(m, 0, 1.55, -.05, .42, .5)
        copper(m, [(0, .42, .02), (1.0, .42, .02), (1.0, .42, -1.4)], .022)
