"""Płoty, furtki i sprzęty podwórek. Długość przęsła to 2 m, oś wzdłuż X.

    py -3.11 tools/village/props.py <katalog modeli> [nazwa ...]
"""
import json
import sys
from pathlib import Path

import numpy as np

from digital import ALU, BOARDS, CABLES, CU, DARK_IC, DIGITS, braid, can, circuit, digits, glyphs, keycaps, lin, plates, slabs
from kit import *
from mesh import *
from mesh import build_ambient

GREY = (.9, .82, .72)


def fence_post(m, x, h=1.02, w=.14, tint=GREY, cap=True):
    """Drewniany słupek ze świecącą diodą na czubku."""
    m.box((x, h / 2 - .15, 0), (w, h + .3, w), WOOD, .018, tint=tint, wobble=.008, over=MOSS, amount=.1)
    if cap and m.level < 2:
        m.box((x, h + .02, 0), (w + .03, .035, w + .03), WOOD, .01, tint=np.array(tint) * .9)
        m.box((x, h + .065, 0), (.075, .06, .075), GLOW, .02, tint=np.array(TEAL) * .6 + .08)


def small_digits(m, o, size, tint, seed=0, depth=.012):
    """Wypalone w drewnie zera i jedynki."""
    r = np.random.default_rng(seed)
    for k, c in enumerate(o):
        v, f, n = DIGITS[int(r.integers(2)), 1]
        m.add(np.asarray(c, float) + v * [size * .72, size, depth], f, v[:, :2] * .05, PLASTIC, n, tint)


def rails(level):
    """Płot wyplatany z kabli wokół drewnianych kołków. Jedna żyła to świecący światłowód."""
    m = Model('plot_zerdzie', level)
    fence_post(m, -1)
    stakes = np.array([-.6, -.2, .2, .6])
    m.boxes(np.c_[stakes, np.full(4, .46), np.zeros(4)], (.05, 1.0, .05), WOOD, .008, tint=GREY, vary=.12, grain=1)
    x = np.linspace(-1.02, 1.02, (13, 9, 5)[level])
    tones = [CABLES[k] for k in ('black', 'brown', 'copper', 'grey', 'brown', 'black', 'teal', 'brown')]
    rows = [.17, .3, .43, .56, .69, .82] if level < 2 else [.2, .44, .68, .84]
    for k, y in enumerate(rows):
        wave = np.cos((x + 1.02) * np.pi / .34 * (1 if level == 0 else .5)) * (.045 if k % 2 else -.045)
        lit = k == (3 if level < 2 else 2)
        m.tube(np.c_[x, y + .008 * np.sin(x * 7 + k), wave], (.034 if lit else .052) if level < 2 else .07, GLOW if lit else PLASTIC, 5, tint=np.array(TEAL) * .62 if lit else tones[k], cap=False)
    m.solid((0, .5, 0), (2, 1, .16), tag='fence')
    return m


def pickets(level, low=False):
    """Płot ze sztachet z wypalonymi cyframi albo niski płotek z modułów pamięci."""
    m = Model('plot_niski' if low else 'plot_sztachety', level)
    h = .74 if low else 1.0
    tint = (1.05, 1.0, .92) if low else GREY
    fence_post(m, -1, h + .04, .12, tint)
    if low:
        for y, part in ((.27, 'ram'), (.6, 'ram2')):
            for s in (-1, 1):
                plates(m, [(0, y, 0)], (s, 0, 0), (0, 1, 0), (0, 0, s), 1.86, .29, .018, part, edge=BOARDS['green' if part == 'ram' else 'blue'])
            if level == 0:
                a = (np.arange(8) + .5) / 8 * 1.76 - .88
                for s in (-1, 1):
                    m.boxes(np.c_[a, np.full(8, y + .017), np.full(8, s * .03)], (.17, .17, .03), PLASTIC, 0, tint=DARK_IC, vary=.05)
        for x in (-.62, .62):
            m.box((x, .4, 0), (.07, .86, .07), WOOD, .01, tint=tint)
        m.solid((0, .5, 0), (2, 1, .16), tag='fence')
        return m
    for y in (h * .28, h * .74):
        m.box((0, y, -.03), (2, .075, .045), WOOD, .008, tint=np.array(tint) * .92)
    n = 9 if level < 2 else 7
    x = -1 + (np.arange(n) + .75) * 2 / (n + .2)
    w = .15 if level < 2 else .18
    hh = h + m.r.uniform(-.045, .045, n)
    m.boxes(np.c_[x, hh / 2 + .06, np.full(n, .012)], np.c_[np.full(n, w), hh - .1, np.full(n, .024)], WOOD, .006,
            np.array([rot(0, 0, a) for a in m.r.normal(0, 1.1, n)]), tint=tint, vary=.16, grain=1)
    for a, b in zip(x, hh):
        q = w / 2 - .002
        p = np.array([(a - q, b + .01, .024), (a + q, b + .01, .024), (a, b + .085, .024), (a - q, b + .01, 0), (a + q, b + .01, 0), (a, b + .085, 0)])
        m.add(p, [(0, 1, 2), (5, 4, 3), (1, 4, 5), (1, 5, 2), (3, 0, 2), (3, 2, 5)], p[:, :2] / 2, WOOD, None, tint, smooth=False)
    if level < 2:
        for s in (-1, 1):
            with m.at((0, 0, 0), (0, 0 if s > 0 else 180, 0)):
                small_digits(m, [(s * a, y, .024 if s > 0 else .0) for a in x for y in ((.4, .6) if level == 0 else (.5,))], .155 if level == 0 else .19, lin(.05, .024, .012), 3)
    m.solid((0, .5, 0), (2, 1, .16), tag='fence')
    return m


def wall_stones(level):
    """Niski murek z polnych kamieni."""
    m = Model('murek', level)
    r = m.r
    for row in range(3):
        n = 5
        for k in range(n):
            x = -1 + (k + .5 + (row % 2) * .3 - .15) * 2 / n
            for z in (-.12, .12):
                m.rock((x + r.normal(0, .03), .1 + row * .2, z), (.46, .27, .32), 500 + row * 30 + k * 2 + (z > 0), ROCK, r.uniform(.82, 1.1), 5 if level == 0 else 4, moss=.1 + .1 * row)
    m.solid((0, .4, 0), (2, .9, .5), tag='fence')
    return m


def gate(level):
    """Furtka szeroka na 2,8 m: dwa słupy i skrzydło na zawiasach."""
    m = Model('furtka', level)
    w = 2.8
    with m.on('posts'):
        for s in (-1, 1):
            fence_post(m, s * w / 2, 1.38, .2)
            m.solid((s * w / 2, .7, 0), (.22, 1.4, .22), tag='post')
        with m.at((w / 2, 1.12, .1)):
            tech_panel(m, 0, 0, 0, .13, .19)
        m.box((w / 2 - .11, .74, 0), (.03, .09, .1), METAL, .006, tint=IRON)
    x0, x1 = -w / 2 + .13, w / 2 - .14
    L = x1 - x0
    c = (x0 + x1) / 2
    with m.on('leaf', (x0, 0, 0), hinge=-1):
        h = .98
        for y in (.24, .8):
            m.box((c, y, 0), (L, .09, .055), WOOD, .01, tint=GREY)
        m.beam((x0 + .1, .27, .005), (x1 - .1, .78, .005), .05, .085, WOOD, .01, up=(0, 0, 1), tint=GREY)
        n = 15 if level < 2 else 9
        x = x0 + (np.arange(n) + .5) * L / n
        top = h + .15 * np.sin(np.pi * (np.arange(n) + .5) / n)
        m.boxes(np.c_[x, top / 2 + .05, np.full(n, .036)], np.c_[np.full(n, .1), top - .08, np.full(n, .024)], WOOD, .007, tint=GREY, vary=.18, grain=1)
        for y in (.24, .8):
            m.box((x0 + .3, y, .055), (.62, .045, .012), METAL, .004, tint=IRON)
            m.tube([(x0 - .02, y - .06, .03), (x0 - .02, y + .06, .03)], .022, METAL, 8, tint=IRON)
        m.box((x1 - .12, .8, .06), (.24, .03, .02), METAL, .004, tint=BRASS)
    m.anchor('use', (0, 0, 0))
    return m


def hive(level):
    """Ul jest małym serwerem: szuflady z diodami, a pod nimi wylot dla pszczół."""
    m = Model('ul', level)
    y = lin(.56, .36, .09)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * .26, .14, sz * .2), (.06, .3, .06), WOOD, .008, tint=GREY)
    m.box((0, .3, .02), (.68, .05, .62), WOOD, .01, tint=GREY)
    for c, h in ((.53, .4), (.875, .27)):
        m.box((0, c, 0), (.6, h, .5), PLASTIC, .012, tint=y)
        for s in (-1, 1):
            crop = (.03, .02, .97, .98) if h > .3 else (.03, .02, .97, .5)
            plates(m, [(0, c, s * .25)], (s, 0, 0), (0, 1, 0), (0, 0, s), .54, h - .06, .014, 'server', crop=crop, flat=level == 2)
        for s in (-1, 1):
            plates(m, [(s * .3, c, 0)], (0, 0, -s), (0, 1, 0), (s, 0, 0), .4, h - .08, .01, 'server', crop=(.05, .04, .6, .5), flat=level == 2)
    m.box((0, .735, 0), (.63, .03, .53), CHROME, .006, tint=ALU)
    m.box((0, 1.05, .0), (.76, .05, .66), WOOD, .012, a=(4, 0, 0), tint=(.8, .7, .6), grain=0)
    m.box((0, .345, .33), (.46, .02, .16), WOOD, .006, tint=GREY)
    m.tube([(.25, .4, -.26), (.3, .2, -.34), (.34, .02, -.5)], .018, PLASTIC, 6, tint=CABLES['black'], spline=8)
    m.solid((0, .5, 0), (.72, 1.1, .62), tag='prop')
    m.data.update(small=True)
    return m


def pot(level):
    m = Model('donica', level)
    m.lathe([(0, .02), (.17, .02), (.2, .06), (.27, .36), (.3, .37), (.31, .44), (.27, .45), (.25, .4), (0, .39)], CLAY, 22, tint=(1.1, .98, .9))
    m.lathe([(.26, .395), (0, .41)], MOSS, 14, tint=(.6, .42, .3), flip=False)
    m.solid((0, .3, 0), (.5, .7, .5), tag='prop')
    m.data.update(small=True)
    m.anchor('plant', (0, .38, 0))
    return m


def barrel(level):
    """Beczka z kondensatora: granatowa koszulka, biały pasek i nacięte denko, spięte miedzianymi obręczami."""
    m = Model('beczka', level)
    m.lathe([(.29, 0), (.31, .03), (.31, .84), (.285, .87)], PLASTIC, 24, tint=lin(.02, .045, .16))
    m.lathe([(.285, .87), (.27, .92), (.25, .91), (0, .91)], CHROME, 24, tint=ALU)
    if level < 2:
        m.boxes([(0, .915, 0), (0, .915, 0)], [(.4, .012, .018), (.018, .012, .4)], PLASTIC, 0, tint=lin(.08, .085, .09), vary=0)
        q = np.linspace(-.42, .42, 5) + np.pi / 4
        P = np.array([np.c_[.314 * np.sin(q), np.full(5, yy), .314 * np.cos(q)] for yy in (.06, .82)])
        m.grid(P, PLASTIC, lin(.6, .6, .56))
        d = np.array([np.sin(np.pi / 4), 0, np.cos(np.pi / 4)])
        glyphs(m, [d * .322 + [0, yy, 0] for yy in (.22, .45, .68)], .17, ['0', '1', '0'], lin(.6, .6, .56), 0., (d[2], 0, -d[0])) if level == 0 else None
    for yy in (.16, .74):
        m.lathe([(.316, yy - .025), (.326, yy), (.316, yy + .025)], CHROME, 24, tint=CU)
    m.solid((0, .5, 0), (.62, 1, .62), tag='prop')
    m.data.update(small=True)
    return m


def firewood(level):
    """Drewutnia z bateriami zamiast polan i daszkiem z klawiszy."""
    m = Model('drewno', level)
    r = m.r
    rows, cols = (6, 9) if level < 2 else (4, 6)
    s = 2.2 / cols
    tones = [lin(.62, .3, .05), lin(.6, .58, .52), lin(.05, .28, .27), lin(.5, .09, .04)]
    for j in range(rows):
        for i in range(cols - j % 2):
            x = -1.1 + (i + .5 + (j % 2) * .5) * s
            y = s * .5 + j * s * .87
            q = s * .48
            z = r.uniform(-.04, .04)
            back = r.random() < .4
            t = tones[r.integers(4)]
            a, b = (.33, -.33) if not back else (-.33, .33)
            seg = 9 if level == 0 else 6
            m.tube([(x, y, b + z), (x, y, a * .25 + z)], q, PLASTIC, seg, tint=DARK_IC * 1.1)
            m.tube([(x, y, a * .25 + z), (x, y, a + z)], q, PLASTIC, seg, tint=t)
            m.tube([(x, y, .32 + z), (x, y, .345 + z)], q * .9, CHROME, seg, tint=ALU)
            if not back and level < 2:
                m.tube([(x, y, .34 + z), (x, y, .385 + z)], q * .36, CHROME, 7, tint=ALU)
    for x in (-1.16, 1.16):
        m.box((x, .82, .3), (.09, 1.7, .09), WOOD, .01, tint=GREY)
        m.box((x, .72, -.3), (.09, 1.5, .09), WOOD, .01, tint=GREY)
    # Spadek daszku jest zwrócony do przodu.
    spec = dict(roof='keys', keys='red', timber=GREY)
    shed_roof(m, 2.3, .92, 1.86, 1.5, -.46, spec, 5, 'tiles', .16)
    m.solid((0, .6, 0), (2.4, 1.3, .75), tag='prop')
    return m


def basket(level):
    m = Model('kosz', level)
    prof = [(.0, .02), (.2, .02), (.24, .14), (.27, .3), (.285, .34), (.27, .35), (.25, .3), (.21, .1), (0, .08)]
    m.lathe(prof, ROPE, 20, tint=(.95, .72, .48))
    for y, r in ((.08, .222), (.2, .256), (.33, .285)):
        m.lathe([(r, y - .015), (r + .016, y), (r, y + .015)], ROPE, 20, tint=(.8, .58, .36))
    q = np.linspace(0, np.pi, 11)
    m.tube(np.c_[.27 * np.cos(q), .33 + .24 * np.sin(q), np.zeros(11)], .016, ROPE, 7, tint=(.86, .62, .4))
    m.solid((0, .2, 0), (.5, .6, .5), tag='prop')
    m.data.update(small=True)
    return m


def lamp_post(level):
    m = Model('latarnia', level)
    m.box((0, 1.25, 0), (.15, 2.9, .15), WOOD, .02, tint=GREY, wobble=.006)
    for k in range(5):
        a = k * 1.257
        m.rock((.2 * np.cos(a), .02, .2 * np.sin(a)), (.26, .2, .24), 620 + k, ROCK, .95, 4, moss=.2)
    m.box((0, 2.5, .0), (.18, .05, .18), METAL, .006, tint=IRON)
    with m.at((0, 2.38, .07)):
        lamp(m, 0, 0, 0)
    braid(m, [(0, .05, 0), (0, 1.1, 0), (0, 2.3, 0)], .115, [CABLES['black'], CABLES['copper'], CABLES['teal']], 3.2, .1, 5) if level < 2 else None
    with m.at((0, 1.4, .075)):
        tech_panel(m, 0, 0, 0, .12, .2)
    m.solid((0, 1, 0), (.2, 2, .2), tag='post')
    return m


def pole(level):
    """Słup miedzianych przewodów z ceramicznymi izolatorami."""
    m = Model('slup', level)
    m.tube([(0, -.3, 0), (0, 2.5, 0), (.02, 5.6, 0)], [.15, .13, .1], PINE, 12, tint=(1.1, 1.05, 1.), caplayer=RINGS)
    m.box((0, 5.25, 0), (1.3, .11, .11), WOOD, .014, tint=GREY)
    for s in (-1, 1):
        m.beam((s * .08, 4.75, .06), (s * .45, 5.2, .06), .05, .06, WOOD, .008, up=(0, 0, 1), tint=GREY)
    for x in (-.55, 0, .55):
        insulator(m, (x, 5.3 + (.38 if x == 0 else 0), 0), .22)
    m.tube([(0, 5.55, 0), (0, 5.7, 0)], .016, METAL, 6, tint=IRON)
    with m.at((0, 1.7, .13)):
        tech_panel(m, 0, 0, 0, .22, .3)
    copper(m, [(.0, 1.9, .15), (.0, 4.9, .13)], .016, level == 0)
    m.solid((0, 1, 0), (.3, 2, .3), tag='post')
    return m


def nest(level):
    """Bocianie gniazdo na słupie ze starym kołem od wozu."""
    m = Model('gniazdo', level)
    m.tube([(0, -.3, 0), (0, 6.2, 0)], [.17, .12], PINE, 12)
    a = np.linspace(0, 2 * np.pi, 25)
    m.tube(np.c_[.62 * np.cos(a), np.full(25, 6.22), .62 * np.sin(a)], .05, WOOD, 7, tint=GREY, cap=False)
    for k in range(4):
        c = np.array([np.cos(k * np.pi / 4), 0, np.sin(k * np.pi / 4)]) * .62
        m.beam(-c + [0, 6.22, 0], c + [0, 6.22, 0], .06, .06, WOOD, .008, tint=GREY)
    r = m.r
    for k in range((190, 100, 50)[level]):
        q = r.uniform(0, 2 * np.pi)
        t = r.random()
        rad = .46 + .24 * t
        c = np.array([np.cos(q) * rad, 6.26 + .42 * t + r.normal(0, .02), np.sin(q) * rad])
        d = np.array([-np.sin(q), r.normal(0, .16), np.cos(q)]) + r.normal(0, .3, 3)
        L = r.uniform(.3, .6)
        m.tube([c - d * L / 2, c + d * L / 2], r.uniform(.009, .017), OAK, 5, tint=r.uniform(.8, 1.3), cap=False)
    m.lathe([(.62, 6.5), (.4, 6.42), (0, 6.38)], ROPE, 14, tint=(.8, .66, .44), flip=False)
    m.solid((0, 1, 0), (.36, 2, .36), tag='post')
    return m


def tripod(level):
    """Stożek z tyczek na fasolę."""
    m = Model('tyczki', level)
    for k in range(8):
        a = k / 8 * 2 * np.pi
        m.tube([(.62 * np.cos(a), -.05, .62 * np.sin(a)), (-.05 * np.cos(a), 2.3, -.05 * np.sin(a))], .02, WOOD, 6, tint=(1.05, .9, .7))
    for y in (.35, .75, 1.15, 1.5, 1.8):
        q = np.linspace(0, 2 * np.pi, 17)
        r = .62 * (1 - y / 2.2) + .02
        m.tube(np.c_[r * np.cos(q), np.full(17, y), r * np.sin(q)], .012, WOOD, 5, tint=(1.05, .9, .7), cap=False)
    m.tube([(0, 2.1, 0), (0, 2.2, 0)], .06, ROPE, 8)
    m.solid((0, .6, 0), (1.0, 1.2, 1.0), tag='prop')
    m.data.update(small=True)
    return m


def pump(level):
    """Zielona studzienka ogrodowa z ręczną pompą."""
    m = Model('pompa', level)
    g = (.3, .56, .38)
    m.lathe([(0, .3), (.55, .3), (.57, .24), (.55, -.1)][::-1], LIME, 22, tint=(.92, .9, .84))
    m.lathe([(.13, .3), (.13, .36), (.085, .38), (.075, 1.05), (.1, 1.07), (.1, 1.2), (.05, 1.28), (0, 1.3)], PAINT, 16, tint=g)
    m.tube([(0, 1.0, .06), (0, 1.02, .28), (0, .92, .36), (0, .84, .37)], .035, PAINT, 9, tint=g, spline=10)
    m.tube([(0, 1.24, -.02), (0, 1.36, -.2), (0, 1.1, -.55), (0, .82, -.68)], .022, PAINT, 8, tint=g, spline=14)
    m.box((.0, .31, .42), (.4, .03, .3), METAL, .008, tint=IRON)
    m.solid((0, .4, 0), (1.1, .9, 1.1), tag='prop')
    m.data.update(small=True)
    return m


def oar_rack(level):
    """Deski i bosaki przy szopie na łodzie."""
    m = Model('deski', level)
    for k in range(6):
        m.box((m.r.normal(0, .04), .06 + k * .05, m.r.normal(0, .03)), (2.8 + m.r.uniform(-.2, .2), .042, .24 + .02 * k), WOOD, .008, a=(0, m.r.normal(0, 1.5), 0), tint=(1.0, .86, .7), vary=.16)
    for x in (-.9, .9):
        m.box((x, .015, 0), (.1, .07, .6), WOOD, .01, tint=GREY)
    m.solid((0, .25, 0), (2.9, .6, .5), tag='prop')
    m.data.update(small=True)
    return m


def laundry(level):
    """Pranie: okna systemu wyschną na sznurze między dwoma słupkami."""
    m = Model('pranie', level)
    for s in (-1, 1):
        m.box((s * 2.1, .95, 0), (.1, 2.1, .1), WOOD, .014, tint=GREY, wobble=.004)
        m.box((s * 2.1, 1.92, 0), (.1, .08, .7), WOOD, .012, tint=GREY, grain=2)
        m.box((s * 2.1, 2.03, 0), (.07, .06, .07), GLOW, .015, tint=np.array(TEAL) * .65)
        m.solid((s * 2.1, .9, 0), (.2, 1.8, .2), tag='post')
    x = np.linspace(-2.1, 2.1, 17)
    line = lambda a: 1.9 - .1 * (1 - (a / 2.1) ** 2)
    m.tube(np.c_[x, line(x), np.zeros(17)], .014, PLASTIC, 6, tint=CABLES['black'], cap=False)
    from circuits import PARTS
    n = (9, 5, 2)[level]
    for k, (part, c, w, h) in enumerate((('window', -1.35, 1.0, .52), ('code', -.42, .62, .62), ('photo', .36, .62, .62), ('window', 1.28, .94, .5))):
        u, v = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, max(2, n - 2)))
        X = c + (u - .5) * w
        Z = (.05 * np.sin(u * 7 + k * 2) + .03 * np.sin(v * 5 + k)) * v
        P = np.stack([X, line(X) - .03 - v * h, Z], -1)
        a, b, d, e = PARTS[part]
        uv = np.stack([a + d * (.01 + u * .98), b + e * (.01 + v * .98)], -1)
        m.grid(P, PARTS_LAYER, 1., uv=uv, flip=True)
        back = uv.copy()
        m.grid(P - [0, 0, .006], PARTS_LAYER, .9, uv=back)
        for s in (-.42, .42):
            m.box((c + s * w, float(line(c + s * w)) - .01, 0), (.03, .09, .035), PLASTIC, .004, tint=[CABLES['red'], CABLES['teal'], CABLES['amber']][k % 3])
    m.solid((0, 1, 0), (4.0, 1.2, .2), tag='prop')
    return m


def cursor(level):
    """Strach na wróble w kształcie kursora myszy."""
    m = Model('kursor', level)
    m.box((0, .7, 0), (.09, 1.7, .09), WOOD, .012, tint=GREY)
    # Strzałka to dwa wypukłe kawałki: grot i ogonek.
    for size, layer, tint, t in ((1., PLASTIC, lin(.02, .022, .025), .08), (.84, PLASTIC, lin(.78, .77, .72), .12)):
        with m.at((-.12, 2.12, 0), (0, 0, 14)):
            c = np.array([.24, -.42])
            at = lambda *p: (np.array(p) - c) * size + c
            m.sheet(np.array([at(0, 0), at(0, -1.12), at(.8, -.8)]), t, layer, tint=tint)
            m.sheet(np.array([at(.24, -.82), at(.42, -1.3), at(.62, -1.22), at(.44, -.76)]), t * .99, layer, tint=tint)
    m.solid((0, .7, 0), (.4, 1.5, .4), tag='prop')
    return m


def bale(level):
    """Bela zwiniętych kabli zamiast słomy."""
    m = Model('bela', level)
    with m.at((0, .62, 0)):
        n = (44, 26, 14)[level]
        q = np.linspace(0, 2 * np.pi, n + 1)
        tones = [CABLES[k] for k in ('amber', 'brown', 'amber', 'copper', 'amber', 'brown', 'amber', 'grey')]
        for k in range(8 if level < 2 else 4):
            z = (k - (3.5 if level < 2 else 1.5)) * (.12 if level < 2 else .24)
            rr = .06 if level < 2 else .12
            m.tube(np.c_[.56 * np.cos(q), .56 * np.sin(q), np.full(n + 1, z)], rr, PLASTIC, 7, tint=tones[k], cap=False)
        for s in (-1, 1):
            for j, rad in enumerate((.46, .36, .26, .16) if level < 2 else (.4, .2)):
                m.tube(np.c_[rad * np.cos(q), rad * np.sin(q), np.full(n + 1, s * .43)], .055 if level < 2 else .1, PLASTIC, 6, tint=tones[(j * 3 + 1) % 8], cap=False)
            m.tube([(0, 0, s * .38), (0, 0, s * .47)], .1, CHROME, 8, tint=CU)
        m.box((0, 0, 0), (.6, .6, .8), PLASTIC, 0, tint=CABLES['brown'])
        a = np.linspace(-.5, .5, 5)
        m.tube(np.c_[np.full(5, .1), .63 + 0 * a, a], .02, GLOW, 6, tint=np.array(TEAL) * .6)
    m.solid((0, .6, 0), (1.2, 1.3, 1.0), tag='prop')
    return m


def coop(level):
    """Kurnik z obudowy starego komputera: grzęda, wejście z rampą i dioda nad drzwiami. Wejście po stronie +Z."""
    m = Model('kurnik', level)
    side = lin(.5, .13, .07)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * .78, .28, sz * .55), (.12, .7, .12), WOOD, .014, tint=GREY)
    m.box((0, .56, 0), (1.8, .08, 1.34), WOOD, .012, tint=GREY)
    m.box((0, 1.04, -.6), (1.7, .9, .06), WOOD, .01, tint=(1.0, .5, .38), grain=0)
    for s in (-1, 1):
        m.box((s * .84, 1.04, 0), (.06, .9, 1.24), WOOD, .01, tint=(1.0, .5, .38), grain=2)
        plates(m, [(s * .875, 1.1, .1)], (0, 0, -s), (0, 1, 0), (s, 0, 0), .8, .5, .012, 'server', crop=(.03, .02, .97, .7), flat=level == 2)
        m.box((s * .56, 1.04, .6), (.54, .9, .06), WOOD, .01, tint=(1.0, .5, .38), grain=1)
    m.box((0, 1.36, .6), (.62, .26, .06), WOOD, .01, tint=(1.0, .5, .38), grain=0)
    m.box((0, .92, .3), (.6, .62, .5), PLASTIC, .01, tint=(.05, .05, .055))
    m.box((0, 1.27, .64), (.12, .05, .03), GLOW, .01, tint=np.array(AMBER) * .8)
    for s in (-1, 1):
        m.box((0, 1.72, s * .38), (2.06, .06, .96), WOOD, .012, a=(s * 32, 0, 0), tint=(.72, .62, .55), grain=0)
        plates(m, [(0, 1.765, s * .4)], (1, 0, 0), (0, np.sin(np.radians(32)), -s * np.cos(np.radians(32))), (0, np.cos(np.radians(32)), s * np.sin(np.radians(32))), 1.7, .62, .02, 'server', crop=(.03, .02, .97, .98), flat=True)
    m.box((0, .3, 1.04), (.44, .04, 1.0), WOOD, .008, a=(31, 0, 0), tint=GREY, grain=2)
    if level < 2:
        for k in range(5):
            t = -.36 + k * .18
            m.box((0, .33 - t * np.sin(np.radians(31)), 1.04 + t * np.cos(np.radians(31))), (.42, .03, .035), WOOD, .006, a=(31, 0, 0), tint=(1.1, .9, .7))
    m.solid((0, .8, 0), (1.9, 1.6, 1.4), tag='prop')
    m.solid((0, .3, 1.05), (.5, .5, .9), tag='prop')
    m.data.update(height=2.2)
    return m


def kennel(level):
    """Buda z poszycia szafy serwerowej. Wejście po stronie +Z."""
    m = Model('buda', level)
    tone = lin(.05, .15, .19)
    m.box((0, .06, 0), (1.34, .12, 1.6), WOOD, .014, tint=GREY)
    m.box((0, .62, -.72), (1.2, 1.0, .07), WOOD, .01, tint=(.55, .8, .86), grain=0)
    for s in (-1, 1):
        m.box((s * .6, .62, 0), (.07, 1.0, 1.44), WOOD, .01, tint=(.55, .8, .86), grain=2)
        plates(m, [(s * .64, .64, 0)], (0, 0, -s), (0, 1, 0), (s, 0, 0), 1.1, .6, .012, 'server', crop=(.03, .02, .97, .8), flat=level == 2)
        m.box((s * .47, .56, .72), (.27, .88, .07), WOOD, .01, tint=(.55, .8, .86), grain=1)
        m.box((s * .38, 1.32, 0), (.96, .07, 1.78), WOOD, .012, a=(0, 0, -s * 34), tint=(.72, .5, .4), grain=2)
    m.box((0, 1.12, .72), (1.2, .26, .07), WOOD, .01, tint=(.55, .8, .86), grain=0)
    m.sheet([(-.56, 1.24), (.56, 1.24), (0, 1.62)], .07, WOOD, tint=(.55, .8, .86))
    m.box((0, .56, -.1), (.62, .8, 1.1), PLASTIC, .01, tint=(.045, .045, .05))
    # Tabliczka z kością i miska.
    m.box((0, 1.16, .765), (.36, .09, .02), METAL, .02, tint=BRASS)
    for s in (-1, 1):
        for q in (-1, 1):
            m.tube([(s * .18, 1.16 + q * .045, .755), (s * .18, 1.16 + q * .045, .775)], .05, METAL, 10, tint=BRASS)
    with m.at((.95, 0, .95)):
        m.lathe([(0, .02), (.17, 0), (.21, .02), (.18, .13), (.155, .13), (.15, .05), (0, .05)], METAL, 18, tint=lin(.4, .41, .42))
    m.solid((0, .6, 0), (1.4, 1.3, 1.7), tag='prop')
    m.data.update(height=1.7)
    return m


def trough(level):
    """Poidło z przeciętej obudowy zbiornika, z zaworem na końcu."""
    m = Model('poidlo', level)
    for x in (-.7, .7):
        m.box((x, .16, 0), (.1, .34, .62), WOOD, .012, tint=GREY)
    m.box((0, .34, 0), (1.9, .06, .56), METAL, .012, tint=lin(.3, .32, .34))
    for s in (-1, 1):
        m.box((0, .52, s * .29), (1.9, .36, .05), METAL, .012, tint=lin(.3, .32, .34))
        m.box((s * .94, .52, 0), (.05, .36, .6), METAL, .012, tint=lin(.3, .32, .34))
        m.box((0, .7, s * .3), (1.98, .05, .09), METAL, .014, tint=BRASS)
    m.box((0, .6, 0), (1.84, .02, .54), CHROME, .002, tint=(.25, .5, .62))
    m.tube([(.86, .1, -.42), (.86, .95, -.42), (.86, 1.02, -.3), (.86, .9, -.12)], .028, METAL, 9, tint=COPPER, spline=14)
    m.solid((0, .4, 0), (2, .9, .7), tag='prop')
    return m


def perch(level):
    """Przęsło z płaską górną listwą. Kogut chwyta ją stopami."""
    m = Model('plot_listwa', level)
    for x in (-1, 1):
        fence_post(m, x, .98, .12)
    for y, h in ((.36, .09), (.66, .09)):
        m.box((0, y, 0), (2.0, h, .045), WOOD, .008, tint=GREY, wobble=.004)
    m.box((0, .97, 0), (1.92, .06, .09), WOOD, .014, tint=(1.05, .95, .84))
    m.solid((0, .5, 0), (2.1, 1, .16), tag='fence')
    return m


def lookout(level):
    """Podest widokowy z drabiną po stronie +Z. Pomost leży 2,2 m nad ziemią, a drabina wystaje ponad niego."""
    m = Model('podest', level)
    top = 2.2
    for x in (-1.05, 1.05):
        for z in (-1.05, 1.05):
            m.box((x, 1.2 if z < 0 else 1.0, z), (.15, 3.1 if z < 0 else 2.7, .15), WOOD, .016, tint=GREY, grain=1)
    for k in range(9 if level < 2 else 4):
        n = 9 if level < 2 else 4
        m.box((0, top - .03, -1.1 + (k + .5) * 2.2 / n), (2.3, .06, 2.2 / n - .02), WOOD, .008, tint=OAKY_, grain=0)
    for z in (-1.05, 1.05):
        m.box((0, top - .14, z), (2.24, .16, .09), WOOD, .01, tint=GREY)
    for a, b in (((-1.05, .3, -1.05), (1.05, 1.9, -1.05)), ((-1.05, 1.9, -1.05), (-1.05, .3, 1.05)), ((1.05, .3, -1.05), (1.05, 1.9, 1.05))):
        m.beam(a, b, .07, .05, WOOD, .008, tint=GREY)
    # Barierka z trzech stron. Od strony drabiny jest przejście.
    for y in (.5, .92):
        m.box((0, top + y - .2, -1.05), (2.2, .08, .05), WOOD, .01, tint=GREY)
        for s in (-1, 1):
            m.box((s * 1.05, top + y - .2, -.05), (.05, .08, 2.0), WOOD, .01, tint=GREY)
    for s in (-1, 1):
        m.box((s * 1.05, top + .35, .95), (.1, .75, .1), WOOD, .012, tint=GREY, grain=1)
        m.tube([(s * .3, -.1, 1.36), (s * .3, top + .85, 1.2)], .042, WOOD, 9, tint=OAKY_)
    for k in range(8):
        y = .28 * (k + 1)
        z = 1.36 - .16 * (y + .1) / (top + .95)
        m.tube([(-.33, y, z), (.33, y, z)], .034, WOOD, 8, tint=OAKY_)
    if level < 2:
        with m.at((0, top + .55, -1.0), (0, 0, 0)):
            m.box((0, .02, 0), (.42, .04, .2), METAL, .008, a=(-24, 0, 0), tint=BRASS)
            m.box((0, .045, 0), (.36, .01, .15), GLOW, 0, a=(-24, 0, 0), tint=np.array(TEAL) * .5)
    m.solid((0, 1, 0), (2.3, 2, 2.3), tag='prop')
    m.solid((0, .8, 1.32), (.8, 1.6, .2), tag='prop')
    m.data.update(height=3.2)
    return m


def palm(variant):
    """Palma z pnia splecionego z kabli i liści z taśm. Pień wygina się w stronę +X."""
    def build(level):
        m = Model(f'palma_{variant}', level)
        r = np.random.default_rng(71 + variant)
        h, lean = ((6.4, 1.5), (5.2, 1.0))[variant]
        q = np.linspace(0, 1, 9)
        path = np.stack([lean * q ** 1.8, h * q - .1, .25 * np.sin(q * 3)], -1)
        thick = .27 - .12 * q + .12 * np.exp(-q * 14)
        digital.braid(m, path, thick, [digital.CABLES[k] for k in ('brown', 'amber', 'brown', 'copper', 'brown')], 3.2, None, 6)
        m.tube(path, thick * .72, PLASTIC, 7, tint=digital.CABLES['brown'], cap=False)
        if level < 2:
            # Opaski po dawnych liściach.
            for k in np.linspace(.1, .95, 11):
                c = np.array([np.interp(k, q, path[:, i]) for i in range(3)])
                w = float(np.interp(k, q, thick)) * 1.06
                m.tube([c, c + [0, .05, 0]], w, METAL, 10, tint=COPPER)
        top = path[-1]
        n = (15, 12, 9)[level]
        for k in range(n):
            a = k * 2.39996 + r.uniform(-.15, .15)
            rise = (1.15, .62, .12)[k % 3] + r.uniform(-.08, .08)
            L = r.uniform(2.5, 3.1) * (1, .92)[variant]
            s = np.linspace(0, 1, (12, 8, 5)[level])
            out, up = L * (s - .12 * s ** 2), L * (rise * s - (.72 + rise * .55) * s ** 2)
            d, side = np.array([np.cos(a), 0, np.sin(a)]), np.array([-np.sin(a), 0, np.cos(a)])
            spine = top + d * out[:, None] + np.array([0, 1, 0]) * up[:, None]
            tone = digital.lin(*(np.array([.05, .26, .05]) * r.uniform(.8, 1.35) + [.03 * (k % 3 == 2), 0, 0]))
            m.tube(spine, np.linspace(.035, .01, len(s)), PLASTIC, 5, tint=digital.CABLES['copper'], cap=False)
            wide = .5 * np.sin(np.pi * np.clip(s * .92 + .08, 0, 1)) ** .7
            if level == 2:
                for sign in (-1, 1):
                    edge = spine + side * (sign * wide)[:, None] - np.array([0, .16, 0])
                    for flip in (False, True):
                        m.grid(np.array([spine, edge]), PLASTIC, tone, flip=flip)
                continue
            leaflets = (26, 15)[level]
            for t in np.linspace(.1, .99, leaflets):
                c = np.array([np.interp(t, s, spine[:, i]) for i in range(3)])
                b = np.array([np.interp(min(1, t + .035), s, spine[:, i]) for i in range(3)])
                w = float(np.interp(t, s, wide)) + .08
                for sign in (-1, 1):
                    tip = c + side * sign * w + d * w * .55 - np.array([0, w * .42, 0])
                    mid = (c + b) / 2 + (tip - c) * .55 + np.array([0, .03, 0])
                    strip = np.array([[c, mid - d * .035, tip], [b, mid + d * .035, tip + d * .012]])
                    for flip in (False, True):
                        m.grid(strip, PLASTIC, tone * (1.0 + .12 * (sign > 0)), flip=flip)
        for k in range(4):
            a = k * 1.7 + variant
            with m.at(top + np.array([np.cos(a) * .24, -.2 - .06 * (k % 2), np.sin(a) * .24])):
                m.lathe([(0, -.15), (.1, -.11), (.14, 0), (.1, .11), (0, .15)], FABRIC, (10, 7, 5)[level], tint=(.52, .36, .24))
        m.solid((.02, 1, 0), (.5, 2.2, .5), tag='prop')
        m.data.update(height=h + 1.4, radius=3.4)
        return m
    return build


OAKY_ = (1.02, .82, .62)
MODELS = dict(plot_zerdzie=rails, plot_sztachety=pickets, plot_niski=lambda level: pickets(level, True), murek=wall_stones, furtka=gate, ul=hive, donica=pot, beczka=barrel,
              drewno=firewood, kosz=basket, latarnia=lamp_post, slup=pole, gniazdo=nest, tyczki=tripod, pompa=pump, deski=oar_rack, pranie=laundry, kursor=cursor, bela=bale, kurnik=coop, buda=kennel, poidlo=trough, plot_listwa=perch, podest=lookout, palma_0=palm(0), palma_1=palm(1))

if __name__ == '__main__':
    from structures import export
    build_ambient()
    for key in sys.argv[2:] or list(MODELS):
        export(Path(sys.argv[1]), key, MODELS[key])
