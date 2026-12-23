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


def paving(kind):
    """Kamień ścieżki w kształcie układu scalonego: miedziane nóżki, a czasem świecąca kropka."""
    def build(level):
        m = Model(f'godnik_{kind}', level)
        w, d = ((.62, .46), (.5, .46), (.7, .46), (.56, .46), (.66, .45))[kind]
        # Dwa ostatnie rodzaje są starsze: wytarte i brunatne od ziemi.
        tone = ((2.2, 2.2, 2.2), (2.3, 2.3, 2.35), (2.5, 2.5, 2.5), (2.35, 2.15, 1.85), (1.95, 1.9, 1.75))[kind]
        plates(m, [(0, -.05, 0)], (1, 0, 0), (0, 0, -1), (0, 1, 0), w, d, .1, 'chip', edge=lin(.1, .105, .115), tint=np.array(tone), taper=.93, flat=level == 2)
        n = (6, 5, 7, 5, 6)[kind] if level == 0 else 1
        if level < 2:
            for s in (-1, 1):
                o = [((k + .5) / n * w * .9 - w * .45, .022, s * (d / 2 + .03)) for k in range(n)]
                slabs(m, np.array(o), np.array([1., 0, 0]), unit(np.array([0, .35 * s, -1.])), .045 if n > 1 else w * .8, .09, CHROME, np.array(CU) * (.72 if level == 0 else .5))
        if kind == 1 and level < 2:
            m.box((w * .28, .05, -d * .26), (.05, .02, .05), GLOW, 0, tint=np.array(TEAL) * .7)
        m.data.update(radius=.5, height=.1, small=True)
        return m
    return build


MODELS = dict(plot_zerdzie=rails, plot_sztachety=pickets, plot_niski=lambda level: pickets(level, True), murek=wall_stones, furtka=gate, ul=hive, donica=pot, beczka=barrel,
              drewno=firewood, kosz=basket, latarnia=lamp_post, slup=pole, gniazdo=nest, tyczki=tripod, pompa=pump, deski=oar_rack, pranie=laundry, kursor=cursor, bela=bale, godnik_0=paving(0), godnik_1=paving(1), godnik_2=paving(2), godnik_3=paving(3), godnik_4=paving(4))

if __name__ == '__main__':
    from structures import export
    build_ambient()
    for key in sys.argv[2:] or list(MODELS):
        export(Path(sys.argv[1]), key, MODELS[key])
