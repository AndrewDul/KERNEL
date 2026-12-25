"""Most, pomost, łódka Patcha i zagospodarowanie środka wsi.

    py -3.11 tools/village/structures.py <katalog modeli> [nazwa ...]
"""
import json
import sys
from pathlib import Path

import numpy as np

from digital import ALU, BOARDS, CABLES, CU, DARK_IC, DIGITS, braid, can, circuit, digits, glyphs, keycaps, lin, plates, slabs
from kit import *
from mesh import *
from mesh import build_ambient
from mill import ring

OAKY = (.9, .8, .68)


def bridge(level):
    """Łukowy most długi na 14 m. Oś Z biegnie w poprzek strumienia, Y to wysokość w świecie."""
    m = Model('most', level)
    half, wide = 7.3, 4.8
    rise, a0, b0 = .95, .93, .52
    top = lambda z: (a0 + b0) / 2 + (b0 - a0) * z / (2 * half) + rise * (1 - (z / half) ** 2)
    slope = lambda z: (b0 - a0) / (2 * half) - 2 * rise * z / half ** 2
    m.floor((0, (a0 + b0) / 2, 0), (wide, 2 * half), rise=b0 - a0)
    m.floors[-1]['arch'] = rise
    r = np.random.default_rng(8)
    n = 62 if level < 2 else 30
    z = (np.arange(n) + .5) / n * 2 * half - half
    pitch = np.degrees(np.arctan(slope(z)))
    # Każda deska to para modułów pamięci ze złotymi stykami.
    d = 2 * half / n - .014
    for k in range(n):
        q = rot(-pitch[k], 0, 0)
        for s in (-1, 1):
            o = np.array([s * wide / 4 + (.05 if k % 2 else -.05), top(z[k]) - .05, z[k]])
            t = r.uniform(.92, 1.12)
            X, Y, Z = q[:, 0], -q[:, 2], q[:, 1]
            part = 'ram' if (k // 3 + (s > 0)) % 2 else 'ram2'
            plates(m, [o], X, Y, Z, wide / 2 - .02, d, .055, part, edge=BOARDS['green' if part == 'ram' else 'blue'] * 1.2, tint=t, flat=level == 2)
            if level == 0:
                a = ((np.arange(8) + .5) / 8 - .5)[:, None] * (wide / 2 - .07)
                m.boxes(o + X * a + Z * .058 + Y * .015, (.235, .02, d * .56), PLASTIC, 0, np.repeat(q[None], 8, 0), tint=DARK_IC, vary=.08)
    seg = (15, 9, 5)[level]
    q = np.linspace(-half, half, seg + 1)
    for x in (-2.05, 0, 2.05):
        for a, b in zip(q, q[1:]):
            m.beam((x, top(a) - .24, a), (x, top(b) - .24, b), .24, .32, WOOD, .02, tint=(.72, .62, .54), wobble=.006)
    for s in (-1, 1):
        # Okuty bok łuku.
        for a, b in zip(q, q[1:]):
            m.beam((s * 2.42, top(a) - .17, a), (s * 2.42, top(b) - .17, b), .07, .3, WOOD, .014, tint=OAKY)
        # Podpory w nurcie z krzyżulcami.
        for zz in (-3.1, 3.1):
            m.tube([(s * 1.95, -2.4, zz), (s * 1.95, top(zz) - .3, zz)], .17, WOOD, 14, tint=(.62, .56, .48), over=MOSS, amount=.3)
            for y in (-.2, .55):
                m.tube([(s * 1.95, y, zz), (s * 1.95, y + .07, zz)], .182, METAL, 14, tint=IRON)
    for zz in (-3.1, 3.1):
        m.box((0, top(zz) - .5, zz), (4.7, .26, .26), WOOD, .02, tint=(.7, .6, .5))
        m.beam((-1.95, -.7, zz), (1.95, top(zz) - .7, zz), .09, .16, WOOD, .014, up=(0, 0, 1), tint=(.7, .6, .5))
        m.beam((1.95, -.7, zz + .1), (-1.95, top(zz) - .7, zz + .1), .09, .16, WOOD, .014, up=(0, 0, 1), tint=(.7, .6, .5))
    posts = np.linspace(-half + .15, half - .15, 9)
    for s in (-1, 1):
        x = s * (wide / 2 - .1)
        for i, zz in enumerate(posts):
            end = i in (0, len(posts) - 1)
            w, h = (.34, 1.35) if end else (.17, 1.12)
            y = top(zz)
            m.box((x, y + h / 2 - .25, zz), (w, h + .5, w), WOOD, .025, tint=OAKY, wobble=.006)
            if end:
                m.box((x, y + h + .03, zz), (w + .08, .07, w + .08), WOOD, .02, tint=(.8, .7, .58))
                for yy in (.18, h - .12):
                    m.box((x, y + yy, zz), (w + .02, .06, w + .02), METAL, .006, tint=IRON)
                out = np.sign(zz)
                with m.at((x, y + .78, zz + out * w / 2), (0, 0 if out > 0 else 180, 0)):
                    m.box((0, 0, .02), (.24, .16, .05), METAL, .01, tint=COPPER)
                    m.box((0, 0, .047), (.17, .09, .012), GLOW, 0, tint=np.array(TEAL) * .8)
                with m.at((x + w / 2, y + .78, zz), (0, 90, 0)):
                    m.box((0, 0, .02), (.24, .16, .05), METAL, .01, tint=COPPER)
                    m.box((0, 0, .047), (.17, .09, .012), GLOW, 0, tint=np.array(TEAL) * .8)
                m.anchor('glow', (x, y + .8, zz), colour='teal')
            else:
                m.tube([(x, y + h, zz), (x, y + h + .02, zz)], .07, METAL, 8, tint=IRON)
                if i % 2 == 0 and level < 2:
                    # Małe światełko w desce przy słupku.
                    m.box((x - s * .13, y + .02, zz), (.07, .03, .16), GLOW, .006, tint=np.array(AMBER) * .8)
                    m.anchor('spot', (x - s * .13, y + .1, zz))
        k = np.linspace(-half + .15, half - .15, (33, 17, 9)[level])
        # Poręcze to skręcone wiązki kabli.
        for hh, rr, names in ((1.02, .075, ('black', 'copper', 'brown', 'teal')), (.55, .05, ('brown', 'black', 'grey')), (.24, .045, ('black', 'amber', 'brown'))):
            braid(m, np.c_[np.full(len(k), x), top(k) + hh, k], rr, [CABLES[v] for v in names], 16, None, 5, rows=(97, 49, 9)[level])
        w = np.c_[np.full(len(k), x + s * .1), top(k) + .1, k]
        m.tube(w, .018, METAL, 6, tint=COPPER)
        m.solid((x, 1.4, 0), (.2, 3.2, 2 * half), tag='rail')
    m.anchor('bridge_west', (0, a0, -half))
    m.anchor('bridge_east', (0, b0, half))
    return m


def pier(level):
    """Pomost: 17 m w głąb jeziora i poprzeczna głowica. Z rośnie w stronę wody, Y to wysokość w świecie."""
    m = Model('pomost', level)
    y, w = .34, 3.0
    r = np.random.default_rng(4)
    # Pomost główny i głowica w kształcie litery L.
    parts = [(0, 0, 17.0, w), (-2.6, 13.4, 3.6, 2.3)]
    for i, (cx, z0, d, ww) in enumerate(parts):
        n = round(d / (.235 if level < 2 else .5))
        z = z0 + (np.arange(n) + .5) / n * d
        m.boxes(np.c_[cx + r.uniform(-.03, .03, n), np.full(n, y - .035), z], np.c_[ww + r.uniform(-.07, .07, n), np.full(n, .07), np.full(n, d / n - .016)], WOOD, .012,
                np.array([rot(0, r.normal(0, .35), r.normal(0, .25)) for _ in range(n)]), tint=OAKY, vary=.26, grain=0, wobble=.006)
        if level == 0:
            for x in (-ww * .38, ww * .38):
                m.boxes(np.c_[np.full(n, cx + x), np.full(n, y + .002), z], (.028, .012, .028), METAL, .003, tint=IRON)
        for x in (-ww * .38, ww * .38):
            m.box((cx + x, y - .19, z0 + d / 2), (.18, .24, d), WOOD, .016, tint=(.66, .58, .5), grain=2)
        m.floor((cx, y, z0 + d / 2), (ww + (.7 if i else 0), d))
    m.floor((0, y, -.4), (w, 1.1))
    # Pale: ciemne i mokre do wysokości fal, wyżej suche.
    piles = [(s * 1.42, z) for z in (.4, 4.3, 8.2, 12.1, 16.7) for s in (-1, 1)] + [(-3.7, 13.5), (-3.7, 16.9)]
    for k, (x, z) in enumerate(piles):
        up = 1.0 + .16 * ((k * 7) % 4) / 3 if z > 1 else .8
        lean = r.normal(0, .02, 2)
        m.tube([(x, -4.4 if z > 5 else -2.4, z), (x, -.38, z)], .15, WOOD, 14, tint=(.42, .42, .34), over=MOSS, amount=.4)
        m.tube([(x, -.38, z), (x + lean[0], y + up, z + lean[1])], .15, WOOD, 14, tint=(.88, .78, .66), caplayer=RINGS)
        m.tube([(x, y + .12, z), (x, y + .19, z)], .163, METAL, 14, tint=IRON)
        m.solid((x, .7, z), (.34, 2, .34), tag='pile')
        if k % 3 == 0 and z > 1:
            for j in range(4):
                m.tube([(x + .168 * np.cos(a), y + .42 + j * .035 + .01 * np.sin(a * 2), z + .168 * np.sin(a)) for a in np.linspace(0, 2 * np.pi, 17)], .02, ROPE, 6, cap=False)
    # Liny między palami po stronie północnej.
    for a, b in ((4.3, 8.2), (8.2, 12.1)):
        t = np.linspace(0, 1, (13, 8, 5)[level])
        m.tube(np.c_[np.full(len(t), 1.42), y + .85 - .32 * np.sin(np.pi * t), a + (b - a) * t], .024, ROPE, 8)
    # Knagi, pachołki, lampka i skrzynka z czujnikiem poziomu wody.
    for x, z in ((-1.32, 6.2), (-1.32, 10.2)):
        with m.at((x, y, z)):
            m.box((0, .03, 0), (.12, .05, .2), METAL, .008, tint=IRON)
            m.tube([(0, .12, -.19), (0, .1, 0), (0, .12, .19)], .024, METAL, 8, tint=IRON)
            m.tube([(0, .04, 0), (0, .11, 0)], .03, METAL, 8, tint=IRON)
    with m.at((1.42, y + .62, 16.54), (0, 180, 0)):
        tech_panel(m, 0, 0, 0, .24, .32)
    with m.at((1.58, y + .62, 16.7), (0, 90, 0)):
        tech_panel(m, 0, 0, 0, .24, .32)
    copper(m, [(1.34, y - .3, .2), (1.34, y - .3, 16.4), (1.34, y + .4, 16.45)], .02, False)
    for z in (4.3, 12.1):
        with m.at((-1.42, y + 1.1, z), (0, 90, 0)):
            lamp(m, 0, .1, .1)
    # Drabinka do wody.
    for s in (-.22, .22):
        m.tube([(s - 2.6, y + .3, 17.08), (s - 2.6, -1.6, 17.12)], .032, WOOD, 8, tint=OAKY)
    for k in range(5):
        m.tube([(-2.84, .2 - k * .32, 17.1), (-2.36, .2 - k * .32, 17.1)], .026, WOOD, 8, tint=OAKY)
    m.anchor('pier_start', (0, y, .4))
    m.anchor('pier_end', (0, y, 16.2))
    m.anchor('Boat_Mooring', (-1.32, y, 6.2))
    m.anchor('Boat_Mooring', (-1.32, y, 10.2))
    return m


def boat(level):
    """Łódka dopasowana do Patcha (1,9 m szerokości). Dziób w stronę +Z, linia wody na Y = 0."""
    m = Model('lodka', level)
    L, beam, deep = 5.6, 2.36, .38
    side = lambda t: np.where(t < 0, 1 - .3 * np.abs(t) ** 2.4, 1 - np.abs(t) ** 2.5) * beam / 2
    sheer = lambda t: .5 + .2 * np.abs(t) ** 2 + .14 * np.maximum(0, t) ** 3
    keel = lambda t: -.22 + .16 * np.abs(t) ** 3 + .2 * np.maximum(0, t) ** 5
    T = np.linspace(-1, 1, (37, 21, 11)[level])
    strakes = 6
    teal = (.36, .62, .62)

    def hull_point(t, s, sign, inset=0.):
        """s od 0 (stępka) do 1 (burta)."""
        half = np.maximum(.015, side(t) - inset)
        x = half * np.sin(np.minimum(1, .12 + s * .98) * np.pi / 2) ** .8
        yy = keel(t) + inset * .8 + (sheer(t) - keel(t) - inset * .8) * s ** 1.45
        return np.stack([sign * x, yy, t * L / 2], -1)

    for sign in (-1, 1):
        for k in range(strakes):
            a, b = k / strakes, (k + 1) / strakes
            # Klinki: każda klepka zachodzi na niższą.
            tint = teal if k >= strakes - 2 else (.95, .84, .7)
            layer = PAINT if k >= strakes - 2 else WOOD
            low, high = hull_point(T, a, sign), hull_point(T, b, sign)
            low = low + np.array([sign * .024, -.012, 0])
            m.grid(np.array([low, high]), layer, tint, flip=sign < 0)
            m.grid(np.array([low, hull_point(T, a, sign)]), layer, np.array(tint) * .6, flip=sign > 0)
            m.grid(np.array([hull_point(T, a, sign, .035), hull_point(T, b, sign, .035)]), WOOD, (.9, .78, .64), flip=sign > 0)
        # Burta z listwą odbojową.
        g = hull_point(T, np.ones(len(T)), sign)
        m.tube(g + [sign * .01, .02, 0], .045, WOOD, 8, tint=(.86, .7, .54))
        m.tube(g + [sign * .035, -.09, 0], .026, ROPE, 8)
        for t in np.linspace(-.8, .72, (9, 9, 4)[level]):
            s = np.linspace(.0, .97, 8)
            m.tube(hull_point(np.full(8, t), s, sign, .05), .026, WOOD, 6, tint=(.78, .64, .5))
    # Dno między burtami. Bez niego przez szpary w podłodze widać wodę.
    for inset, down in ((0., True), (.035, False)):
        m.grid(np.array([hull_point(T, np.zeros(len(T)), -1, inset), hull_point(T, np.zeros(len(T)), 1, inset)]), WOOD, (.72, .6, .48), flip=down)
    # Pawęż.
    s = np.linspace(0, 1, 8)
    ta = np.full(8, -1.)
    out = np.r_[hull_point(ta, s, 1), hull_point(ta, s[::-1], -1)]
    with m.at((0, 0, -L / 2)):
        m.sheet(out[:, :2], .06, WOOD, tint=(.86, .72, .56))
        m.box((0, .52, -.05), (.5, .22, .05), WOOD, .01, tint=(.78, .62, .48))
    m.tube([(0, keel(1.) - .06, L / 2 - .12), (0, .3, L / 2 + .02), (0, sheer(1.) + .16, L / 2 + .07)], [.05, .055, .045], WOOD, 8, tint=(.8, .64, .48))
    m.beam((0, -.2, -L / 2 + .05), (0, -.2, L / 2 - .7), .07, .14, WOOD, .01, tint=(.7, .56, .44))
    # Podłoga z gretingów i trzy ławki.
    n = 7
    for k in range(n):
        x = (k - 3) * .19
        m.box((x, -.02, -.25), (.17, .035, 3.7 - abs(k - 3) * .28), WOOD, .006, tint=(.96, .84, .7), grain=2)
    benches = dict(Boat_Seat_Mol=(-.35, .62), Boat_Seat_Passenger=(-1.95, .5), bow=(1.35, .42))
    for name, (z, d) in benches.items():
        t = z / (L / 2)
        w = float(hull_point(np.array(t), np.array(.72), 1, .04)[0]) * 2
        for k in range(3):
            m.box((0, .26, z + (k - 1) * d / 3), (w, .05, d / 3 - .012), WOOD, .01, tint=(.98, .84, .68), grain=0)
        for q in (-1, 1):
            m.box((q * w * .3, .1, z), (.06, .28, d * .7), WOOD, .008, tint=(.8, .66, .52))
        if name.startswith('Boat'):
            m.anchor(name, (0, .285, z))
    # Dulki i dwa wiosła złożone wzdłuż burt. Każde ma własną oś w dulce.
    for q, name in ((-1, 'Boat_LeftOar'), (1, 'Boat_RightOar')):
        z = .28
        g = hull_point(np.array(z / (L / 2)), np.array(1.), q)
        pivot = (float(g[0]) + q * .0, float(g[1]) + .13, z)
        with m.at((pivot[0], pivot[1] - .13, z)):
            m.box((0, .045, 0), (.09, .06, .26), METAL, .008, tint=IRON)
            m.tube([(0, .06, -.07), (0, .17, -.075), (0, .19, -.06)], .013, METAL, 6, tint=BRASS)
            m.tube([(0, .06, .07), (0, .17, .075), (0, .19, .06)], .013, METAL, 6, tint=BRASS)
        with m.on(name, pivot):
            with m.at(pivot, (0, q * -76, q * 0)):
                m.tube([(-1.0 * q, .0, 0), (-.75 * q, 0, 0), (1.55 * q, -.0, 0)], [.022, .03, .028], WOOD, 8, tint=(1.0, .86, .68))
                m.tube([(-.13 * q, 0, 0), (.13 * q, 0, 0)], .038, ROPE, 8)
                m.box((1.9 * q, 0, 0), (.78, .2, .024), WOOD, .01, tint=(1.0, .86, .68), a=(90, 0, 0))
                m.box((2.24 * q, 0, 0), (.05, .205, .032), METAL, .004, tint=COPPER, a=(90, 0, 0))
        m.anchor(name, pivot)
    # Elektronika: panel na rufie, lampa na dziobie i miedziany przewód.
    with m.at((.34, .36, -L / 2 + .32), (-30, 0, 0)):
        tech_panel(m, 0, 0, 0, .3, .24)
    k = np.linspace(-.9, .86, 15)
    p = hull_point(k, np.full(15, .9), 1, .06)
    m.tube(p, .014, METAL, 6, tint=COPPER)
    with m.at((0, sheer(1.) + .14, L / 2 - .2)):
        m.tube([(0, -.1, 0), (0, .26, 0)], .018, METAL, 8, tint=IRON)
        m.lathe([(0, .26), (.05, .26), (.06, .3), (.05, .42), (.07, .43), (.03, .49), (0, .5)], METAL, 10, tint=BRASS)
        m.lathe([(0, .3), (.064, .3), (.064, .4), (0, .4)], GLOW, 10, tint=AMBER)
    m.anchor('lamp', (0, sheer(1.) + .5, L / 2 - .2))
    m.tube([(0, .58, L / 2 - .5), (0, .6, L / 2 - .44)], .05, METAL, 8, tint=IRON)
    m.anchor('rope_bow', (0, .62, L / 2 - .45))
    m.anchor('rope_stern', (.7, .55, -L / 2 + .1))
    m.anchor('Boat_Boarding', (1.5, .3, -.9))
    m.anchor('Boat_Departure', (0, 0, L / 2 + 6))
    return m


def well(level):
    """Kamienna studnia: cembrowina, daszek, kołowrót z korbą i wiadro na linie."""
    m = Model('studnia', level)
    r = np.random.default_rng(2)
    R, h = 1.02, .92
    for row in range(4):
        n = 13
        for k in range(n if level < 2 else n // 2 + 3):
            nn = n if level < 2 else n // 2 + 3
            a = (k + row * .5) / nn * 2 * np.pi
            w = 2 * np.pi * R / nn
            m.rock((R * np.cos(a), .12 + row * .235, R * np.sin(a)), (w * 1.14, .3, .46), 60 + row * 20 + k, LIME, np.array([.92, .9, .84]) * r.uniform(.86, 1.08), 5, moss=.24 if row < 2 else .06,
                   a=(0, 90 - np.degrees(a), 0))
    n = 11
    for k in range(n):
        a = (k + .5) / n * 2 * np.pi
        m.box((1.03 * np.cos(a), h + .05, 1.03 * np.sin(a)), (2 * np.pi * 1.03 / n - .015, .13, .54), LIME, .035, a=(0, 90 - np.degrees(a), 0), tint=np.array([.98, .95, .88]) * r.uniform(.92, 1.04))
    q = np.linspace(0, 2 * np.pi, 25)
    c = np.stack([np.cos(q), np.zeros(25), np.sin(q)], -1)
    m.grid(np.array([c * .8 + [0, h, 0], c * .8 + [0, -.5, 0]]), STONE, .5, flip=True)
    m.add(np.r_[[[0, -.32, 0]], c * .82 + [0, -.32, 0]], [(0, i + 1, i) for i in range(1, 25)], np.r_[[[0, 0]], c[:, [0, 2]]] / 2, GLOW, None, lin(.004, .06, .07))
    data_column(m)
    wood = (.86, .76, .64)
    for s in (-1, 1):
        m.box((s * 1.02, 1.35, 0), (.17, 2.5, .17), WOOD, .018, tint=wood, wobble=.006)
        for z in (-1, 1):
            m.beam((s * 1.02, 2.0, 0), (s * 1.02, 2.42, z * .5), .09, .1, WOOD, .012, up=(1, 0, 0), tint=wood)
        m.box((s * 1.02, .8, 0), (.2, .07, .2), METAL, .006, tint=IRON)
        m.box((s * 1.02, 2.5, 0), (.12, .12, 1.5), WOOD, .012, tint=wood, grain=2)
    spec = dict(timber=wood, boards=wood, moss=.15, attic=False, roof='keys', keys='red')
    with m.at((0, 0, 0)):
        gable_roof(m, 2.2, 1.25, spec, y=2.46, pitch=40, eave=.2, verge=.24, gutter=False, seed=2)
    # Kołowrót obraca się razem z korbą, dlatego jest osobną częścią.
    with m.on('crank', (0, 1.72, 0)):
        with m.at((0, 1.72, 0)):
            m.tube([(-1.1, 0, 0), (1.1, 0, 0)], .035, METAL, 8, tint=IRON)
            m.tube([(-.78, 0, 0), (.78, 0, 0)], .115, WOOD, 14, tint=(.8, .68, .54), caplayer=RINGS)
            k = np.linspace(0, 9 * 2 * np.pi, (145, 80, 30)[level])
            m.tube(np.c_[-.3 + k / k[-1] * .6, .135 * np.cos(k), .135 * np.sin(k)], .021, ROPE, 6)
            m.tube([(1.1, 0, 0), (1.24, 0, 0), (1.27, -.05, 0), (1.27, -.36, 0), (1.3, -.4, 0), (1.56, -.4, 0)], .021, METAL, 8, tint=IRON)
            m.tube([(1.34, -.4, 0), (1.56, -.4, 0)], .035, WOOD, 8, tint=(.95, .8, .62))
    with m.on('bucket', (0, 1.72, .135)):
        m.tube([(.0, 1.72, .135), (.0, 1.28, .135)], .02, ROPE, 6)
        bucket(m, (0, .92, .135))
    with m.at((1.02, 1.55, .1)):
        tech_panel(m, 0, 0, 0, .2, .28)
    m.solid((0, .6, 0), (2.1, 1.6, 2.1), yaw=0, tag='well')
    m.solid((0, .6, 0), (2.1, 1.6, 2.1), yaw=45, tag='well')
    m.anchor('use', (0, 0, 1.9))
    return m


def data_column(m):
    """Woda w studni to dane: zera i jedynki pływają po lustrze i pienią się w kolumnie."""
    r = np.random.default_rng(12)
    for k in range((46, 26, 12)[m.level]):
        a, q = r.uniform(0, 2 * np.pi), .7 * np.sqrt(r.random())
        v, f, n = DIGITS[int(r.integers(2)), 1]
        t = np.array(TEAL) * r.uniform(.4, .85) + .06
        s = r.uniform(.12, .2) * (1, 1.2, 1.6)[m.level]
        with m.at((q * np.cos(a), -.28 + .5 * r.random() ** 2.5, q * np.sin(a)), (-55 + r.uniform(-20, 20), 45 + r.uniform(-25, 25), 0)):
            m.add(v * [s * .72, s, .02], f, v[:, :2] * .05, GLOW, n, t)


def bucket(m, o, full=False):
    with m.at(o):
        n = 14 if m.level == 0 else 8
        for k in range(n):
            a = k / n * 2 * np.pi
            m.beam((.115 * np.cos(a), 0, .115 * np.sin(a)), (.155 * np.cos(a), .3, .155 * np.sin(a)), .02, .155 * 2 * np.pi / n * .98, WOOD, .004, up=(np.cos(a), 0, np.sin(a)), tint=(.92, .78, .6))
        m.lathe([(0, .02), (.12, .02)], WOOD, 12, tint=(.7, .56, .44))
        for y, r in ((.06, .135), (.24, .16)):
            m.lathe([(r, y - .018), (r + .004, y + .018)], METAL, 16, tint=COPPER, flip=True)
        q = np.linspace(0, np.pi, 9)
        m.tube(np.c_[.16 * np.cos(q), .28 + .16 * np.sin(q), np.zeros(9)], .009, METAL, 6, tint=IRON)


def bench(level):
    """Ławka z klawiszy: siedzisko i oparcie z dużych klawiszy na drewnianych nogach."""
    m = Model('lawka', level)
    r = np.random.default_rng(31)
    m.box((0, .41, 0), (1.9, .06, .48), WOOD, .02, tint=(.9, .76, .62), grain=0)
    x = (np.arange(8) + .5) / 8 * 1.88 - .94
    for z in (-.115, .115):
        keycaps(m, np.c_[x, np.full(8, .44), np.full(8, z)], (1, 0, 0), (0, 0, -1), (0, 1, 0), .226, .222, .08, 'cream', r, level == 2, [*'KERNEL', '64', 'OK'] if z < 0 else list('01<PIX>0'), .84)
    with m.at((0, 0, -.25), (-12, 0, 0)):
        m.box((0, .74, -.02), (1.9, .46, .05), WOOD, .014, tint=(.9, .76, .62), grain=0)
        for j, y in enumerate((.63, .855)):
            for s in (1, -1):
                keycaps(m, np.c_[x, np.full(8, y), np.full(8, .005 if s > 0 else -.045)], (s, 0, 0), (0, 1, 0), (0, 0, s), .226, .22, .06, 'cream' if j else 'teal', r, level == 2, None, .84)
    for s in (-1, 1):
        m.box((s * .66, .2, 0), (.14, .42, .38), WOOD, .02, tint=(.8, .7, .58), wobble=.008)
    m.box((0, .2, 0), (1.3, .09, .07), WOOD, .01, tint=(.8, .7, .58))
    m.solid((0, .3, 0), (1.9, .8, .46), tag='bench')
    m.anchor('seat', (0, .5, 0))
    return m


def cabinet(level):
    """Skrzynka rozdzielcza na skraju pola. Tędy Pix i Patch wchodzą do wsi."""
    m = Model('szafa', level)
    yellow = (.94, .72, .3)
    m.box((0, .09, 0), (1.7, .22, 1.3), LIME, .06, tint=(.86, .84, .8))
    m.box((0, 1.12, 0), (1.3, 1.85, .95), PAINT, .07, tint=yellow, over=METAL, amount=.12)
    # Daszek jest lekko wypukły, z zaokrąglonym okapem i listwą pod spodem.
    m.box((0, 2.04, .01), (1.36, .07, 1.02), PAINT, .025, tint=np.array(yellow) * .7)
    m.box((0, 2.12, .02), (1.5, .13, 1.16), PAINT, .06, tint=np.array(yellow) * .86, over=METAL, amount=.12)
    m.box((0, 2.185, .02), (1.2, .06, .86), PAINT, .028, tint=np.array(yellow) * .9, over=METAL, amount=.08)
    for s in (-1, 1):
        m.box((s * .315, 1.1, .485), (.6, 1.62, .05), PAINT, .022, tint=np.array(yellow) * 1.04, over=METAL, amount=.1)
        for y in (.5, 1.7):
            m.tube([(s * .625, y - .07, .5), (s * .625, y + .07, .5)], .02, METAL, 8, tint=IRON)
        for k in range(5):
            m.box((s * .315, .45 + k * .06, .503), (.4, .022, .02), METAL, .004, a=(30, 0, 0), tint=IRON)
    m.box((.06, 1.12, .515), (.04, .3, .04), METAL, .008, tint=BRASS)
    m.box((-.315, 1.55, .5), (.4, .28, .04), METAL, .018, tint=IRON)
    m.box((-.315, 1.55, .515), (.32, .2, .03), GLOW, .012, tint=np.array(TEAL) * .7)
    m.box((.315, 1.6, .505), (.06, .06, .02), GLOW, 0, tint=AMBER)
    m.box((.45, 1.6, .505), (.06, .06, .02), GLOW, 0, tint=np.array(TEAL) * .8)
    # Maszt z miedzianymi przewodami i izolatorami.
    m.tube([(-1.05, 0, -.1), (-1.05, 3.1, -.1)], .075, METAL, 12, tint=(.5, .42, .36))
    m.box((-1.05, 2.8, -.1), (.9, .09, .09), WOOD, .012, tint=OAKY)
    for x in (-1.42, -1.05, -.68):
        insulator(m, (x, 2.84, -.1), .17)
    m.tube([(-1.05, 2.3, -.1), (-.86, 2.2, -.1), (-.66, 1.9, -.1), (-.62, 1.6, -.1)], .03, METAL, 8, tint=COPPER, spline=14)
    m.tube([(-.62, .5, .1), (-.95, .42, .3), (-1.1, .06, .5), (-1.3, -.1, .6)], .045, METAL, 8, tint=COPPER, spline=14)
    with m.at((-1.05, 2.35, 0)):
        lamp(m, 0, 0, .04)
    m.solid((0, 1, 0), (1.7, 2.2, 1.3), tag='cabinet')
    m.solid((-1.05, 1, -.1), (.2, 2, .2), tag='mast')
    m.anchor('entry', (0, 0, 2.2))
    m.anchor('glow', (-.3, 1.5, .8), colour='teal')
    return m


def cellar(level):
    """Ziemianka w zboczu: kamienne czoło i zamknięte drzwi. Wnętrze czeka na dalszą fabułę."""
    m = Model('ziemianka', level)
    r = np.random.default_rng(6)
    for row in range(8):
        for x in np.arange(-2.1, 2.2, .52):
            xx = x + (row % 2) * .26
            y = .18 + row * .33
            if abs(xx) < 1.05 and y < 2.35 or abs(xx) > 2.45 - row * .12:
                continue
            m.rock((xx, y, r.uniform(-.05, .05)), (.62, .42, .6), 700 + row * 20 + int((x + 3) * 4), ROCK, r.uniform(.85, 1.05), 5, moss=.12 + row * .05)
    for s in (-1, 1):
        m.box((s * 1.02, 1.15, .12), (.2, 2.3, .3), WOOD, .02, tint=OAKY)
    m.box((0, 2.42, .14), (2.6, .26, .36), WOOD, .025, tint=OAKY, wobble=.01)
    with m.at((-.46, 1.16, .16)):
        leaf_boards(m, .9, 2.2, .06, (.72, .58, .44), brace=1)
    with m.at((.46, 1.16, .16)):
        leaf_boards(m, .9, 2.2, .06, (.72, .58, .44), brace=-1)
    m.box((0, 1.2, .24), (.5, .08, .05), METAL, .01, tint=IRON)
    m.box((0, 1.1, .27), (.12, .15, .06), METAL, .012, tint=BRASS)
    m.boxes([(-.8 + k * .55, .02, .75 + (k % 2) * .1) for k in range(4)], (.52, .12, .6), LIME, .03, tint=(.9, .87, .8))
    m.box((0, 2.62, -.3), (4.6, .2, 1.1), MOSS, .08)
    m.solid((0, 1.2, -.1), (4.8, 2.6, .9), tag='cellar')
    m.anchor('entry', (0, 0, 1.4))
    return m


MODELS = dict(most=bridge, pomost=pier, lodka=boat, studnia=well, lawka=bench, szafa=cabinet, ziemianka=cellar)


def export(out, name, build):
    info = []
    for level in range(3):
        m = build(level)
        m.shade(ground=None if name in ('most', 'pomost', 'lodka') else 0)
        m.export(out / f'{name}_LOD{level}.glb')
        info.append(m.triangles)
        if level == 0:
            (out / f'{name}.json').write_text(json.dumps(dict(m.data, anchors=m.anchors, solids=m.solids, floors=m.floors), separators=(',', ':'), ensure_ascii=False), 'utf8')
    print(name, info, [round((out / f'{name}_LOD{k}.glb').stat().st_size / 1e6, 2) for k in range(3)], flush=True)


if __name__ == '__main__':
    build_ambient()
    for key in sys.argv[2:] or list(MODELS):
        export(Path(sys.argv[1]), key, MODELS[key])
