"""Płoty, furtki i sprzęty podwórek. Długość przęsła to 2 m, oś wzdłuż X.

    py -3.11 tools/village/props.py <katalog modeli> [nazwa ...]
"""
import json
import sys
from pathlib import Path

import numpy as np

from kit import *
from mesh import *
from mesh import build_ambient

GREY = (.9, .82, .72)


def fence_post(m, x, h=1.02, w=.14, tint=GREY, cap=True):
    m.box((x, h / 2 - .15, 0), (w, h + .3, w), WOOD, .018, tint=tint, wobble=.008, over=MOSS, amount=.1)
    if cap and m.level < 2:
        m.box((x, h + .02, 0), (w + .03, .035, w + .03), WOOD, .01, tint=np.array(tint) * .9)


def rails(level):
    """Płot z żerdzi: dwie nieheblowane belki między słupkami."""
    m = Model('plot_zerdzie', level)
    fence_post(m, -1)
    for y, r in ((.78, .055), (.4, .05)):
        d = m.r.normal(0, .02, 4)
        m.tube([(-1.02, y + d[0], .03), (-.35, y + d[1], .035), (.35, y + d[2], .03), (1.02, y + d[3], .03)], [r, r * 1.05, r, r * .95], WOOD, 8, tint=GREY, noise=.1, caplayer=RINGS)
    m.solid((0, .5, 0), (2, 1, .16), tag='fence')
    return m


def pickets(level, low=False):
    """Płot ze sztachet o różnej wysokości."""
    m = Model('plot_niski' if low else 'plot_sztachety', level)
    h = .74 if low else 1.0
    tint = (1.05, 1.0, .92) if low else GREY
    fence_post(m, -1, h + .04, .12, tint)
    for y in (h * .28, h * .74):
        m.box((0, y, -.03), (2, .075, .045), WOOD, .008, tint=np.array(tint) * .92)
    n = 13 if level < 2 else 9
    x = -1 + (np.arange(n) + .75) * 2 / (n + .2)
    hh = h + m.r.uniform(-.045, .045, n)
    m.boxes(np.c_[x, hh / 2 + .06, np.full(n, .012)], np.c_[np.full(n, .095), hh - .1, np.full(n, .024)], WOOD, .006,
            np.array([rot(0, 0, a) for a in m.r.normal(0, 1.1, n)]), tint=tint, vary=.16, grain=1)
    for a, b in zip(x, hh):
        p = np.array([(a - .046, b + .01, .024), (a + .046, b + .01, .024), (a, b + .075, .024), (a - .046, b + .01, 0), (a + .046, b + .01, 0), (a, b + .075, 0)])
        m.add(p, [(0, 1, 2), (5, 4, 3), (1, 4, 5), (1, 5, 2), (3, 0, 2), (3, 2, 5)], p[:, :2] / 2, WOOD, None, tint, smooth=False)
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
    m = Model('ul', level)
    y = (1.0, .78, .34)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * .26, .14, sz * .2), (.06, .3, .06), WOOD, .008, tint=GREY)
    m.box((0, .3, .02), (.68, .05, .62), WOOD, .01, tint=GREY)
    m.box((0, .52, 0), (.6, .4, .5), PAINT, .012, tint=y)
    m.box((0, .87, 0), (.6, .28, .5), PAINT, .012, tint=np.array(y) * 1.04)
    m.box((0, .725, 0), (.63, .025, .53), PAINT, .006, tint=np.array(y) * .8)
    m.box((0, 1.05, .0), (.76, .05, .66), WOOD, .012, a=(4, 0, 0), tint=(.8, .7, .6), grain=0)
    m.box((0, .38, .26), (.4, .035, .02), METAL, 0, tint=(.06, .05, .04))
    m.box((0, .335, .33), (.46, .02, .16), WOOD, .006, tint=GREY)
    m.box((.2, .9, .255), (.09, .06, .016), GLOW, 0, tint=np.array(TEAL) * .7)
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
    m = Model('beczka', level)
    n = 16 if level == 0 else 10
    y = np.array([0, .22, .46, .7, .92])
    r = np.array([.27, .325, .34, .325, .27])
    for k in range(n):
        a = k / n * 2 * np.pi
        q = np.array([[(np.cos(a + s * np.pi / n * .97) * rr, yy, np.sin(a + s * np.pi / n * .97) * rr) for s in (-1, 1)] for yy, rr in zip(y, r)])
        m.grid(q, WOOD, np.array([.98, .8, .62]) * m.r.uniform(.84, 1.12), flip=True)
    for yy, rr in ((.1, .3), (.32, .336), (.6, .336), (.82, .3)):
        m.lathe([(rr + .004, yy - .025), (rr + .01, yy), (rr + .004, yy + .025)], METAL, 22, tint=IRON)
    m.lathe([(.27, .92), (.25, .92), (.25, .84), (0, .84)], WOOD, 20, tint=(.8, .66, .5))
    m.solid((0, .5, 0), (.62, 1, .62), tag='prop')
    m.data.update(small=True)
    return m


def firewood(level):
    """Stos szczap: 2,2 m szerokości, przecięte końce zwrócone do przodu."""
    m = Model('drewno', level)
    r = m.r
    rows, cols = (7, 10) if level < 2 else (5, 7)
    s = 2.2 / cols
    for j in range(rows):
        for i in range(cols - j % 2):
            x = -1.1 + (i + .5 + (j % 2) * .5) * s
            y = s * .5 + j * s * .87
            q = s * .5 * r.uniform(.9, 1.06)
            z = r.uniform(-.05, .05)
            m.tube([(x, y, -.33 + z), (x, y, .33 + z)], q, [OAK, OAK, BIRCH, PINE][r.integers(4)], 9 if level == 0 else 6, tint=r.uniform(.85, 1.1), caplayer=RINGS, noise=.08)
    for x in (-1.16, 1.16):
        m.box((x, .62, 0), (.09, 1.3, .09), WOOD, .01, tint=GREY)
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
    copper(m, [(.085, .1, .03), (.085, 2.3, .03)], .014, level == 0)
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


MODELS = dict(plot_zerdzie=rails, plot_sztachety=pickets, plot_niski=lambda level: pickets(level, True), murek=wall_stones, furtka=gate, ul=hive, donica=pot, beczka=barrel,
              drewno=firewood, kosz=basket, latarnia=lamp_post, slup=pole, gniazdo=nest, tyczki=tripod, pompa=pump, deski=oar_rack)

if __name__ == '__main__':
    from structures import export
    build_ambient()
    for key in sys.argv[2:] or list(MODELS):
        export(Path(sys.argv[1]), key, MODELS[key])
