"""Mechaniczne zwierzęta: piętnaście gatunków z ruchomych części.

    py -3.11 tools/village/animals.py <katalog modeli> <public/assets/village>

Osie: +Z do przodu, +Y w górę, +X w lewo. Każda część obraca się wokół stawu `pivot`, a drzewo części
zapisuje zwierzeta.json. Jednostką jest metr. Gra rysuje jedną część wszystkich kur jednym poleceniem.
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np

from digital import ALU, BOARDS, CABLES, lin, plates
from furniture import RUBBER, STEEL
from mesh import *

DARK = lin(.035, .037, .042)
CREAM = lin(.7, .62, .46)
ORANGE = lin(.8, .26, .03)
RED = lin(.62, .035, .02)
JOINT = lin(.16, .165, .175)


class Kit:
    """Jeden gatunek: skrót do części, stawów i powtarzalnych kształtów."""

    def __init__(self, m, kind, tree):
        self.m, self.kind, self.tree = m, kind, tree.setdefault(kind, {})

    def part(self, name, pivot, parent=None):
        self.tree[name] = dict(parent=parent, pivot=[round(float(v), 4) for v in pivot])
        return self.m.on(f'{self.kind}.{name}', pivot)

    def loft(self, rings, layer=METAL, tint=1., segs=16, cap=True, flat=0.):
        """Bryła z owalnych przekrojów (x, y, z, półszerokość, półwysokość). Oś biegnie wzdłuż przyrostu."""
        m = self.m
        n = max(7, round(segs * (1, .6)[m.level]))
        a = np.arange(n + 1) * 2 * np.pi / n
        c = np.array([r[:3] for r in rings], float)
        size = np.array([r[3:5] for r in rings], float)
        d = unit(np.gradient(c, axis=0))
        side = unit(np.cross([0, 1., 0], d) + np.array([1e-9, 0, 0]))
        side[np.abs(d[:, 1]) > .985] = [1, 0, 0]
        up = np.cross(d, side)
        # Spłaszczony spód daje sylwetce brzuch zamiast rury.
        cy = np.sin(a) * np.where(np.sin(a) < 0, 1 - flat, 1)
        p = c[:, None] + side[:, None] * (size[:, :1] * np.cos(a))[..., None] + up[:, None] * (size[:, 1:] * cy)[..., None]
        m.grid(p, layer, tint)
        if cap:
            for e, s in ((0, -1), (-1, 1)):
                idx = np.array([(0, i, i + 1) for i in range(1, n - 1)])
                q = p[e, :-1]
                m.add(q, idx if s > 0 else idx[:, ::-1], q[:, :2] * .5, layer, np.broadcast_to(d[e] * s, q.shape), tint)

    def armour(self, rings, tints, layer=METAL, segs=16, lip=1.05, flat=0., core=.9):
        """Nachodzące na siebie blachy na ciemnym rdzeniu. Każda ma wywinięty brzeg."""
        r = np.array(rings, float)
        q = r.copy()
        q[:, 3:5] *= core
        self.loft(q, PLASTIC, DARK, max(8, segs - 6), flat=flat)
        for k in range(len(r) - 1):
            a, b = r[k], r[k + 1]
            mid = (a + b) / 2
            edge = a + (b - a) * .93
            shell = [a * 1., mid, edge, edge + (b - a) * .001]
            shell = [np.r_[s[:3], s[3:5] * g] for s, g in zip(shell, (1, 1.015, lip, .93))]
            self.loft(shell, layer, tints[k % len(tints)], segs, cap=False, flat=flat)
        # Oba końce zamyka mała czasza, więc rdzeń nie wygląda jak dziura.
        for first, e, i, tone in ((True, r[0], r[1], tints[0]), (False, r[-1], r[-2], tints[(len(r) - 2) % len(tints)])):
            d = unit(e[:3] - i[:3])
            size = min(e[3], e[4])
            cap = [np.r_[e[:3] + d * size * f, e[3:5] * g] for f, g in ((-.04, 1.), (.28, .86), (.5, .5), (.56, .12))]
            self.loft(cap[::-1] if first else cap, layer, tone, segs, flat=flat)

    def eye(self, at, r, tint=TEAL, out=(1, 0, 0)):
        at, out = np.asarray(at, float), unit(np.asarray(out, float))
        self.m.tube([at - out * r * .3, at + out * r * .18], r * 1.35, METAL, 12, tint=JOINT)
        self.m.tube([at + out * r * .1, at + out * r * .42, at + out * r * .55], [r, r * .8, r * .3], GLOW, 12, tint=np.array(tint) * .95)

    def disc(self, at, r, w, tint=JOINT):
        """Oś stawu w poprzek ciała z jasną śrubą."""
        x, y, z = at
        self.m.tube([(x - w / 2, y, z), (x + w / 2, y, z)], r, METAL, 12, tint=tint)
        if self.m.level == 0:
            self.m.tube([(x - w / 2 - .004, y, z), (x + w / 2 + .004, y, z)], r * .45, METAL, 8, tint=BRASS)

    def plate(self, outline, thick=.008, layer=METAL, tint=1.):
        """Cienka płyta z obrysu w trzech wymiarach, widoczna z obu stron."""
        q = np.asarray(outline, float)
        c = q.mean(0)
        n = unit(np.cross(q[1] - q[0], q[2] - q[0]))
        k = len(q)
        for s in (1, -1):
            p = np.vstack([q, c[None]]) + n * thick / 2 * s
            idx = np.array([(k, i, (i + 1) % k) for i in range(k)])
            self.m.add(p, idx if s > 0 else idx[:, ::-1], (p[:, [0, 2]] + p[:, [1, 1]]) * .5, layer, np.broadcast_to(n * s, p.shape), tint)
        rim = np.array([(i, (i + 1) % k, k + (i + 1) % k, i, k + (i + 1) % k, k + i) for i in range(k)]).reshape(-1, 3)
        p = np.vstack([q - n * thick / 2, q + n * thick / 2])
        self.m.add(p, rim, p[:, :2] * .5, layer, None, tint, smooth=False)

    def quill(self, base, tip, width, tint, up=(0, 1, 0), layer=METAL, thick=.006):
        """Metalowe pióro: zwężona blaszka z jaśniejszą stosiną."""
        b, t = np.asarray(base, float), np.asarray(tip, float)
        d = unit(t - b)
        s = unit(np.cross(d, up)) * width / 2
        L = np.linalg.norm(t - b)
        self.plate([b - s * .55, b + d * L * .55 - s, t - s * .35, t + s * .35, b + d * L * .55 + s, b + s * .55], thick, layer, tint)
        if self.m.level == 0:
            u = unit(np.cross(s, d)) * thick
            self.m.tube([b + u, t + u], width * .06, METAL, 4, tint=BRASS, cap=False)

    def limb(self, a, b, r0, r1, tint, piston=True):
        """Człon kończyny: osłona, a z tyłu siłownik."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        self.m.tube([a, a + (b - a) * .12, a + (b - a) * .7, b], [r0 * .7, r0, r1 * 1.15, r1 * .75], METAL, 11, tint=tint)
        if piston and self.m.level == 0:
            o = np.array([0, 0, -(r0 + r1) * .62])
            self.m.tube([a + (b - a) * .12 + o, a + (b - a) * .6 + o], r1 * .34, CHROME, 6, tint=ALU)
            self.m.tube([a + (b - a) * .05 + o * .9, a + (b - a) * .36 + o], r1 * .52, METAL, 7, tint=JOINT)


# --- ptaki ---
def bird(k, p):
    """Kura, kogut, kaczka, bocian i jaskółka z jednego opisu proporcji."""
    m, L, H = k.m, p['length'], p['height']
    hip = p['leg']
    w, h = p['wide'], p['deep']
    main, wing, dark = p['main'], p['wing'], p['dark']
    y = hip + h * .62
    slope = p.get('slope', .12) * L
    ring = lambda t, s: (0, y + slope * (t - .5) * 2, (t - .5) * L, w * s, h * s)
    with k.part('tulow', (0, y, 0)):
        k.armour([ring(0, .34), ring(.16, .68), ring(.36, .96), ring(.6, 1.), ring(.82, .8), ring(1, .42)], [main, np.array(main) * .86], p.get('layer', METAL), segs=18, flat=.12)
        if m.level == 0:
            k.disc((0, y, -.02 * L), .045 * L, w * 1.9)
            m.box((0, y + h * .9, -.05 * L), (w * .5, .014, L * .3), PCB, .003, tint=BOARDS['green'])
            m.tube([(0, y + h * .93, -.16 * L), (0, y + h * .95, .02 * L)], .008 * L / .3, GLOW, 5, tint=np.array(TEAL) * .6)
    # Ogon jest przeciwwagą: osobna część z wachlarzem piór.
    root = (0, y - slope * .75, -.46 * L)
    with k.part('ogon', root, 'tulow'):
        k.disc(root, .1 * h + .01, w * .5)
        for i, (side, up, back, width) in enumerate(p['tail']):
            for s in ((-1, 1) if side else (1,)):
                tip = np.array(root) + [s * side * w, up * h, -back * L]
                tone = np.array(p['tailtint'][i % len(p['tailtint'])])
                if p.get('sickle'):
                    base = np.array(root)
                    pts = [base, base + (tip - base) * .45 + [0, abs(up) * h * .38 + .04, 0], tip + [0, abs(up) * h * .1, 0], tip + [0, -h * .5, -.06 * L]]
                    m.tube(pts, [.012, .02 * width, .016 * width, .005], METAL, 6, tint=tone, spline=9)
                else:
                    k.quill(root, tip, width * w, tone, up=(0, 1, .4))
    # Szyja z pierścieni i głowa.
    n0 = np.array([0, y + slope * .8 + h * .15, .42 * L])
    n1 = np.array([0, H - p['head'] * .9, n0[2] + p['reach'] * L])
    with k.part('szyja', n0, 'tulow'):
        c = np.linspace(0, 1, p['rings'] + 1)
        bow = np.array([0, 0, p.get('bow', .1) * L])
        path = [n0 + (n1 - n0) * t + bow * np.sin(np.pi * t) for t in c]
        rad = np.interp(c, [0, 1], [p['neck'] * 1.5, p['neck']])
        k.armour([(*q, r, r) for q, r in zip(path, rad)], [p['necktint'], np.array(p['necktint']) * .82], p.get('layer', METAL), segs=12, lip=1.12)
    r = p['head']
    with k.part('glowa', n1, 'szyja'):
        c = n1 + [0, r * .45, r * .25]
        k.loft([(*(c + [0, 0, -r * 1.0]), r * .4, r * .45), (*(c + [0, .06 * r, -r * .5]), r * .86, r * .88), (*(c + [0, .04 * r, r * .1]), r * .92, r * .92), (*(c + [0, -.08 * r, r * .75]), r * .55, r * .52)], METAL, p['headtint'], 14)
        for s in (-1, 1):
            k.eye(c + [s * r * .84, r * .2, r * .2], r * .27, p.get('eye', AMBER), (s, 0, .25))
        b = c + [0, -r * .1, r * .62]
        bl, bw = p['beak'] * r, p.get('bill', .34) * r
        k.loft([(*b, bw, r * .3), (*(b + [0, -.03 * r, bl * .55]), bw * p.get('flat', .62), r * .17), (*(b + [0, -.12 * r, bl]), bw * p.get('end', .1), r * .05)], METAL, p['beaktint'], 9)
        if p.get('comb'):
            for i in range(4):
                z = c[2] + r * (.55 - i * .42)
                m.tube([(0, c[1] + r * .75, z), (0, c[1] + r * (.9 + p['comb'] * (.75, 1.1, 1., .65)[i]), z - r * .12)], [r * .17, r * .1], PLASTIC, 8, tint=RED)
            for s in (-1, 1):
                m.tube([(s * r * .16, c[1] - r * .5, c[2] + r * .62), (s * r * .2, c[1] - r * (.7 + p['comb'] * .8), c[2] + r * .6)], [r * .12, r * .16], PLASTIC, 8, tint=RED)
        if p.get('collar') is not None:
            m.tube([(0, c[1] - r * .95, c[2] - r * .25), (0, c[1] - r * .75, c[2] - r * .2)], r * .72, METAL, 12, tint=p['collar'])
    if p.get('twig'):
        tip = c + [0, -r * .22, r * .62 + bl * .82]
        with k.part('galazka', tip, 'glowa'):
            m.tube([tip - [.24, .01, 0], tip, tip + [.2, .02, .03]], [.009, .012, .006], OAK, 5, tint=1.2)
            m.tube([tip + [.06, .01, .01], tip + [.13, .07, .02]], [.007, .003], OAK, 5, tint=1.2)
    # Skrzydła: bark, przedramię i lotki. Złożone leżą przy bokach.
    span = p['span']
    for s, side in ((1, 'L'), (-1, 'P')):
        a = np.array([s * w * .86, y + h * .42, .2 * L])
        e = a + [s * span * .42, 0, -.02 * L]
        t = a + [s * span, 0, -.12 * L]
        with k.part(f'skrzydlo_{side}', a, 'tulow'):
            m.tube([a + [-s * w * .25, 0, 0], a, e], [.05 * h + .008, .07 * h + .01, .05 * h + .007], METAL, 8, tint=JOINT)
            n = p['quills']
            for i in range(n):
                q = i / n
                b = a + (e - a) * (q + .06)
                k.quill(b + [0, .004 * i, .03 * L], b + [s * span * .05, -.01, -p['chord'] * L * (1 - .12 * q)], span * .42 / n * 1.7, np.array(wing) * (.86 + .14 * (i % 2)), layer=p.get('winglayer', METAL))
            k.quill(a + [0, .012, .05 * L], e + [0, .012, .03 * L], .2 * p['chord'] * L + .02, main)
        with k.part(f'lotki_{side}', e, f'skrzydlo_{side}'):
            m.tube([e, t], [.05 * h + .006, .01], METAL, 7, tint=JOINT)
            for i in range(n + 1):
                q = i / n
                b = e + (t - e) * q * .9
                back = p['chord'] * L * (.94 - .3 * q)
                k.quill(b + [0, -.004 * i, .02 * L], b + [s * span * (.06 + .16 * q), -.01, -back * (1 - .55 * q * q)], span * .56 / n * 1.55, np.array(dark) * (.9 + .2 * (i % 2)), layer=p.get('winglayer', METAL))
    # Nogi: udo, skok i stopa z palcami.
    if p.get('nolegs'):
        return
    f = p['foot']
    for s, side in ((1, 'L'), (-1, 'P')):
        x = s * w * .5
        a, b, c = np.array([x, hip, 0]), np.array([x, hip * .52, -.0]), np.array([x, hip * .07 + .008, 0])
        with k.part(f'udo_{side}', a, 'tulow'):
            k.disc(a, p['shin'] * 2.1, .02 + p['shin'])
            k.limb(a, b, p['shin'] * p.get('thigh', 2.4), p['shin'] * 1.2, main, hip > .3)
        with k.part(f'golen_{side}', b, f'udo_{side}'):
            k.disc(b, p['shin'] * 1.55, .016 + p['shin'])
            m.tube([b, c], [p['shin'] * 1.05, p['shin'] * .9], METAL, 8, tint=p['legtint'])
        with k.part(f'stopa_{side}', c, f'golen_{side}'):
            k.disc(c, p['shin'] * 1.3, .012 + p['shin'])
            if p.get('web'):
                k.plate([c + [0, 0, -.2 * f], c + [f * .55, -c[1] + .006, f * .9], c + [0, -c[1] + .006, f], c + [-f * .55, -c[1] + .006, f * .9]], .008, PLASTIC, p['legtint'])
            for dx, dz in ((0, 1), (.52, .82), (-.52, .82), (0, -.5)):
                m.tube([c, c + [dx * f, -c[1] + p['shin'] * .7, dz * f]], [p['shin'] * .85, p['shin'] * .5], METAL, 6, tint=p['legtint'])


HEN = dict(length=.44, height=.6, leg=.2, wide=.135, deep=.15, slope=.1, main=lin(.62, .27, .1), wing=lin(.45, .17, .06), dark=lin(.2, .08, .04), head=.062, reach=.12, rings=5, neck=.05,
           necktint=lin(.75, .42, .14), headtint=lin(.7, .34, .12), beak=1.0, beaktint=lin(.75, .5, .1), comb=.55, span=.36, quills=4, chord=.42, shin=.013, foot=.085, legtint=lin(.72, .47, .1),
           tail=[(0, 1.0, .3, .5), (.3, .95, .3, .5), (.6, .75, .28, .5)], tailtint=[lin(.24, .1, .05), lin(.4, .16, .06)])
ROOSTER = dict(HEN, length=.48, height=.8, leg=.27, main=lin(.42, .06, .025), wing=lin(.03, .14, .15), dark=lin(.02, .06, .07), necktint=lin(.85, .45, .06), headtint=lin(.7, .2, .04), comb=1.15, head=.068,
               neck=.058, reach=.1, shin=.015, foot=.1, sickle=True, span=.46,
               tail=[(0, 2.6, .62, 1.5), (.2, 2.3, .72, 1.3), (.34, 1.7, .8, 1.3), (.5, 1.1, .78, 1.1)], tailtint=[lin(.02, .2, .17), lin(.02, .1, .15), lin(.05, .22, .1)])
DUCK = dict(length=.56, height=.52, leg=.13, wide=.15, deep=.14, slope=.0, main=lin(.5, .47, .4), wing=lin(.32, .3, .27), dark=lin(.05, .12, .3), head=.07, reach=.16, rings=5, neck=.046,
            necktint=lin(.02, .22, .12), headtint=lin(.015, .2, .11), beak=1.25, bill=.5, flat=.95, end=.75, beaktint=lin(.8, .5, .06), span=.52, quills=5, chord=.36, shin=.014, foot=.1, web=True, layer=PLASTIC,
            legtint=lin(.8, .3, .04), collar=lin(.75, .75, .72), tail=[(0, .5, .22, .5), (.35, .42, .2, .5)], tailtint=[lin(.6, .58, .52), lin(.2, .2, .2)], thigh=2.)
STORK = dict(length=.72, height=1.5, leg=.72, wide=.16, deep=.17, slope=.1, main=lin(.56, .55, .52), wing=lin(.54, .53, .5), dark=lin(.03, .032, .04), head=.078, reach=.2, bow=-.1, rings=8, neck=.045,
             necktint=lin(.55, .54, .51), headtint=lin(.78, .77, .73), beak=3.9, bill=.3, flat=.6, beaktint=lin(.72, .1, .03), span=1.02, quills=7, chord=.6, shin=.02, foot=.13, legtint=lin(.7, .12, .04),
             tail=[(0, -.2, .3, .7), (.4, -.15, .27, .7)], tailtint=[lin(.05, .05, .06)], thigh=2.1, eye=TEAL, twig=True, layer=PLASTIC, winglayer=PLASTIC)
SWALLOW = dict(length=.3, height=.27, leg=.09, wide=.055, deep=.055, slope=.0, main=lin(.03, .06, .2), wing=lin(.03, .06, .18), dark=lin(.02, .025, .05), head=.045, reach=.06, bow=0, rings=2, neck=.045,
               necktint=lin(.45, .1, .04), headtint=lin(.03, .06, .2), beak=.7, beaktint=DARK, span=.42, quills=4, chord=.5, shin=.006, foot=.02, legtint=DARK, nolegs=True,
               tail=[(1.5, .1, .75, .5), (.6, .05, .42, .7)], tailtint=[lin(.02, .04, .13), lin(.5, .48, .42)])


# --- czworonogi ---
def beast(k, p):
    """Pies, krowa, koń i wiewiórka: kręgosłup z blach, szyja, głowa, ogon i cztery nogi po trzy człony."""
    m, L = k.m, p['length']
    top, w, h = p['back'], p['wide'], p['deep']
    y = top - h
    main = p['main']
    with k.part('tulow', (0, y, 0)):
        k.armour([(0, y + dy * h, (t - .5) * L, w * a, h * b) for t, a, b, dy in p['body']], p.get('tones', [main, np.array(main) * .88]), p.get('layer', METAL), segs=20, flat=p.get('flat', .0))
        if m.level == 0:
            for t in np.linspace(-.3, .3, 5):
                m.box((0, y + h * 1.0, t * L), (.05 * p['bolt'], .03 * p['bolt'], .07 * p['bolt']), METAL, .004, tint=JOINT)
            for s in (-1, 1):
                m.tube([(s * w * .93, y + h * .3, -.2 * L), (s * w * 1.05, y + h * .1, 0), (s * w * .9, y + h * .3, .25 * L)], .012 * p['bolt'], PLASTIC, 6, tint=CABLES['black'], spline=10)
                m.tube([(s * w * 1.02, y + h * .12, .02 * L), (s * w * 1.07, y + h * .12, .02 * L)], .035 * p['bolt'], GLOW, 10, tint=np.array(TEAL) * .7)
        if 'extra' in p:
            p['extra'](k, y)
    n0, n1 = np.array([0, *p['neckfrom']]), np.array([0, *p['neckto']])
    with k.part('szyja', n0, 'tulow'):
        c = np.linspace(0, 1, 6)
        k.armour([(*(n0 + (n1 - n0) * t), *(np.array(p['neck'][0]) * (1 - t) + np.array(p['neck'][1]) * t)) for t in c], [main, np.array(main) * .88], p.get('layer', METAL), segs=14, lip=1.06)
        if p.get('mane') is not None:
            back = unit(np.cross(unit(n1 - n0), [1, 0, 0]))
            back = back if back[2] < 0 else -back
            for i, t in enumerate(np.linspace(.02, 1.02, (15, 7)[m.level])):
                b = n0 + (n1 - n0) * t + back * (p['neck'][0][1] * (1 - t) + p['neck'][1][1] * t) * .95
                s = (-1) ** i
                m.tube([b, b + back * .05 + [s * .05, .01, 0], b + back * .04 + [s * .1, -.13, 0], b + back * .02 + [s * .11, -.24, .01]], [.018, .017, .013, .005], PLASTIC, 5, tint=p['mane'], spline=6)
    with k.part('glowa', n1, 'szyja'):
        p['skull'](k, n1)
    # Ogon z dwóch części, żeby mógł się wyginać.
    r0 = np.array([0, *p['tailfrom']])
    d = np.array([0, *p['tail']])
    r1 = r0 + d * .5
    a, b, c = p['tailsize']
    with k.part('ogon', r0, 'tulow'):
        m.tube([r0, r1], [a, b], PLASTIC if not p.get('bushy') else METAL, 9, tint=p['tailtint'])
        k.disc(r0, a * 1.2, a * 1.8)
    with k.part('ogon_2', r1, 'ogon'):
        m.tube([r1, r1 + d * .3, r1 + d * .5], [b, c, c * .5], PLASTIC if not p.get('bushy') else METAL, 9, tint=p['tailtint'])
        if p.get('tuft'):
            for i in range((9, 5)[m.level]):
                q = i * 2.4
                e = r1 + d * .36
                m.tube([e, e + d * .3 + [np.cos(q) * .035, 0, np.sin(q) * .035], e + d * p['tuft'] + [np.cos(q) * .05, 0, np.sin(q) * .05]], [.014, .013, .004], PLASTIC, 5, tint=p['mane'] if p.get('mane') is not None else DARK, spline=6)
    for fore, tag, z in ((True, 'p', p['front']), (False, 't', p['rear'])):
        for s, side in ((1, 'L'), (-1, 'P')):
            x = s * p['stance']
            ry, ky, ay = p['joints']
            bend = p['bend'] * (1 if fore else -1)
            a, b, c = np.array([x, ry, z]), np.array([x, ky, z + bend]), np.array([x, ay, z])
            th = p['limb'] * (1 if fore else 1.25)
            with k.part(f'udo_{tag}{side}', a, 'tulow'):
                k.loft([(*(a + [0, th * .7, 0]), th * .8, th * 1.2), (*a, th * 1.05, th * 1.45), (*(a + (b - a) * .55), th * .8, th * .95), (*b, th * .58, th * .6)], METAL, main, 12)
                k.disc(a, th * .7, th * 2.3)
            with k.part(f'golen_{tag}{side}', b, f'udo_{tag}{side}'):
                k.disc(b, th * .62, th * 1.25)
                k.limb(b, c, th * .56, th * .4, p.get('shintint', main))
            with k.part(f'stopa_{tag}{side}', c, f'golen_{tag}{side}'):
                k.disc(c, th * .44, th * .95)
                p['hoof'](k, c, th)


def hoof(tint):
    def make(k, c, th):
        y = c[1]
        k.m.tube([c, (c[0], y * .5, c[2] + th * .12), (c[0], 0, c[2] + th * .3)], [th * .42, th * .5, th * .74], METAL, 11, tint=tint)
        k.m.tube([(c[0], y * .5, c[2] + th * .12), (c[0], y * .62, c[2] + th * .1)], th * .54, METAL, 11, tint=BRASS)
    return make


def paw(tint, size=1.):
    def make(k, c, th):
        y = c[1]
        k.m.box((c[0], y * .45, c[2] + th * .55 * size), (th * 1.35, y * .9, th * 2.1 * size), METAL, y * .3, tint=tint)
        for d in (-.4, 0, .4):
            k.m.box((c[0] + d * th, y * .3, c[2] + th * 1.55 * size), (th * .36, y * .6, th * .6 * size), PLASTIC, y * .2, tint=DARK)
    return make


def dog_skull(k, n):
    m = k.m
    t, d = lin(.6, .33, .12), lin(.16, .08, .04)
    k.loft([(0, n[1] + .0, n[2] - .07, .06, .07), (0, n[1] + .035, n[2] - .01, .1, .1), (0, n[1] + .035, n[2] + .08, .095, .095), (0, n[1] + .0, n[2] + .14, .062, .06), (0, n[1] - .02, n[2] + .25, .046, .042)], METAL, t, 14)
    m.box((0, n[1] - .058, n[2] + .16), (.075, .022, .19), METAL, .008, tint=d)
    m.box((0, n[1] + .004, n[2] + .262), (.05, .036, .03), PLASTIC, .012, tint=DARK)
    for s in (-1, 1):
        k.eye((s * .062, n[1] + .06, n[2] + .115), .021, TEAL, (s * .5, .15, 1))
        k.plate([(s * .06, n[1] + .115, n[2] + .02), (s * .125, n[1] + .1, n[2] - .02), (s * .16, n[1] - .02, n[2] + .01), (s * .125, n[1] - .045, n[2] + .05), (s * .09, n[1] + .06, n[2] + .06)], .016, METAL, d)
    m.tube([(0, n[1] - .075, n[2] - .05), (0, n[1] - .095, n[2] - .1)], .105, METAL, 14, tint=lin(.03, .16, .3))
    m.tube([(0, n[1] - .17, n[2] + .02), (0, n[1] - .17, n[2] + .036)], .028, GLOW, 10, tint=np.array(AMBER))


def cow_skull(k, n):
    m = k.m
    t, b = lin(.72, .69, .63), lin(.05, .045, .045)
    k.loft([(0, n[1] + .02, n[2] - .1, .1, .12), (0, n[1] + .03, n[2] + .02, .145, .15), (0, n[1] - .03, n[2] + .18, .12, .13), (0, n[1] - .1, n[2] + .36, .1, .1), (0, n[1] - .125, n[2] + .47, .105, .095)], METAL, t, 16)
    k.loft([(0, n[1] - .115, n[2] + .4, .112, .1), (0, n[1] - .135, n[2] + .5, .108, .09), (0, n[1] - .14, n[2] + .525, .08, .065)], PLASTIC, lin(.55, .3, .24), 14)
    m.box((0, n[1] + .09, n[2] + .16), (.13, .02, .26), METAL, .008, a=(20, 0, 0), tint=b)
    for s in (-1, 1):
        k.eye((s * .128, n[1] + .045, n[2] + .1), .03, TEAL, (s, .1, .4))
        m.tube([(s * .045, n[1] - .125, n[2] + .515), (s * .046, n[1] - .126, n[2] + .531)], .018, PLASTIC, 8, tint=DARK)
        m.tube([(s * .1, n[1] + .14, n[2] - .02), (s * .19, n[1] + .17, n[2] - .01), (s * .25, n[1] + .25, n[2] + .03), (s * .245, n[1] + .33, n[2] + .06)], [.034, .03, .02, .006], LIME, 9, tint=lin(.75, .7, .55), spline=10)
        k.plate([(s * .13, n[1] + .06, n[2] - .05), (s * .23, n[1] + .11, n[2] - .09), (s * .33, n[1] + .05, n[2] - .09), (s * .29, n[1] - .01, n[2] - .06), (s * .17, n[1] + .0, n[2] - .03)], .018, METAL, b)
    m.tube([(0, n[1] - .16, n[2] - .1), (0, n[1] - .19, n[2] - .16)], .15, PLASTIC, 16, tint=lin(.32, .1, .03))
    m.tube([(0, n[1] - .33, n[2] - .13), (0, n[1] - .27, n[2] - .13), (0, n[1] - .24, n[2] - .13)], [.055, .045, .02], METAL, 12, tint=BRASS)


def horse_skull(k, n):
    m = k.m
    t = lin(.36, .15, .06)
    k.loft([(0, n[1] + .02, n[2] - .1, .08, .12), (0, n[1] + .03, n[2] + .02, .115, .155), (0, n[1] - .05, n[2] + .17, .095, .13), (0, n[1] - .17, n[2] + .34, .07, .085), (0, n[1] - .235, n[2] + .44, .072, .08), (0, n[1] - .26, n[2] + .48, .05, .055)], METAL, t, 16)
    k.plate([(-.03, n[1] + .155, n[2] + .1), (.03, n[1] + .155, n[2] + .1), (.025, n[1] - .04, n[2] + .345), (-.025, n[1] - .04, n[2] + .345)], .02, METAL, lin(.75, .72, .66))
    for s in (-1, 1):
        k.eye((s * .1, n[1] + .06, n[2] + .1), .027, TEAL, (s, .15, .5))
        m.tube([(s * .04, n[1] - .235, n[2] + .475), (s * .043, n[1] - .237, n[2] + .49)], .015, PLASTIC, 8, tint=DARK)
        m.tube([(s * .055, n[1] + .14, n[2] - .03), (s * .07, n[1] + .23, n[2] - .02), (s * .068, n[1] + .3, n[2])], [.036, .034, .005], METAL, 8, tint=t)
        m.tube([(s * .085, n[1] - .15, n[2] + .33), (s * .1, n[1] - .02, n[2] + .06), (s * .06, n[1] + .14, n[2] - .06)], .011, PLASTIC, 6, tint=lin(.03, .16, .3), spline=8)
    m.tube([(0, n[1] - .185, n[2] + .32), (0, n[1] - .17, n[2] + .345)], .1, PLASTIC, 12, tint=lin(.03, .16, .3))
    for i in range((5, 3)[m.level]):
        m.tube([(0, n[1] + .17, n[2] - .02), ((i - 2) * .02, n[1] + .16, n[2] + .1), ((i - 2) * .03, n[1] + .04, n[2] + .2)], [.018, .016, .005], PLASTIC, 5, tint=lin(.05, .03, .025), spline=6)


def squirrel_skull(k, n):
    t = lin(.62, .2, .05)
    k.loft([(0, n[1], n[2] - .025, .024, .028), (0, n[1] + .014, n[2] + .005, .038, .038), (0, n[1] + .008, n[2] + .04, .03, .029), (0, n[1] - .004, n[2] + .07, .012, .012)], METAL, t, 12)
    for s in (-1, 1):
        k.eye((s * .032, n[1] + .018, n[2] + .022), .011, TEAL, (s, .1, .4))
        k.m.tube([(s * .02, n[1] + .042, n[2] - .005), (s * .026, n[1] + .085, n[2] - .012)], [.013, .003], METAL, 7, tint=lin(.4, .11, .03))
    k.m.tube([(0, n[1] - .002, n[2] + .068), (0, n[1] - .002, n[2] + .078)], .007, PLASTIC, 7, tint=DARK)


def udder(k, y):
    m = k.m
    m.tube([(0, y - .27, -.36), (0, y - .4, -.38)], [.16, .13], PLASTIC, 14, tint=lin(.62, .33, .27))
    for s in (-1, 1):
        for z in (-.05, .05):
            m.tube([(s * .06, y - .39, -.38 + z), (s * .065, y - .47, -.38 + z)], [.024, .018], PLASTIC, 7, tint=lin(.6, .27, .22))
    # Łaty to dokręcone ciemne blachy.
    for s, z, dy, r in ((1, .22, .12, .2), (1, -.42, .16, .22), (-1, .02, .1, .23), (-1, -.5, -.02, .16), (-1, .48, .1, .15)):
        q = np.linspace(0, 2 * np.pi, 9)[:-1]
        wob = 1 + .22 * np.sin(q * 3 + z * 9)
        ang = [(np.cos(a) * r * o, dy + np.sin(a) * r * .8 * o) for a, o in zip(q, wob)]
        k.plate([(s * (.37 * np.sqrt(max(.05, 1 - (v / .42) ** 2)) + .018), y + v, z + u) for u, v in ang], .014, METAL, lin(.05, .045, .045))


DOG = dict(length=.72, back=.62, wide=.13, deep=.15, main=lin(.6, .33, .12), body=[(0, .5, .55, .1), (.18, .85, .85, .02), (.42, .8, .78, .06), (.7, 1.05, 1.08, -.06), (.9, .85, .9, .02), (1, .5, .5, .12)],
           tones=[lin(.6, .33, .12), lin(.5, .26, .09)], neckfrom=(.56, .32), neckto=(.76, .46), neck=((.095, .1), (.07, .075)), skull=dog_skull, tailfrom=(.6, -.36), tail=(.26, -.3), tailsize=(.034, .03, .02),
           tailtint=lin(.45, .22, .08), stance=.105, front=.25, rear=-.25, joints=(.43, .235, .06), bend=-.035, limb=.045, hoof=paw(lin(.5, .27, .1)), bolt=.8)
COW = dict(length=1.7, back=1.36, wide=.37, deep=.42, main=lin(.5, .48, .43), body=[(0, .55, .6, .14), (.1, .82, .84, .06), (.3, .98, .98, 0), (.55, 1.04, 1.05, -.04), (.8, .9, .96, 0), (.95, .62, .72, .06), (1, .4, .46, .1)],
           tones=[lin(.5, .48, .43), lin(.44, .42, .37)], neckfrom=(1.06, .78), neckto=(1.2, 1.14), neck=((.2, .27), (.13, .16)), skull=cow_skull, tailfrom=(1.26, -.86), tail=(-.86, -.1), tailsize=(.035, .024, .02),
           tailtint=lin(.6, .57, .5), tuft=.36, stance=.22, front=.56, rear=-.6, joints=(.8, .42, .13), bend=-.04, limb=.085, hoof=hoof(DARK), bolt=2., extra=udder, layer=PLASTIC)
HORSE = dict(length=1.6, back=1.56, wide=.28, deep=.34, main=lin(.36, .15, .06), body=[(0, .6, .62, .08), (.12, .95, .94, .02), (.35, .92, .88, .02), (.62, .98, 1.02, -.05), (.85, .92, 1.0, 0), (1, .5, .6, .12)],
             tones=[lin(.38, .16, .06), lin(.31, .12, .045)], neckfrom=(1.32, .62), neckto=(1.9, 1.02), neck=((.15, .28), (.085, .125)), skull=horse_skull, tailfrom=(1.5, -.78), tail=(-.6, -.24), tailsize=(.05, .04, .03),
             tailtint=lin(.05, .03, .025), tuft=.95, mane=lin(.05, .03, .025), stance=.17, front=.54, rear=-.56, joints=(.98, .52, .15), bend=-.05, limb=.078, hoof=hoof(DARK), bolt=1.8)
SQUIRREL = dict(length=.24, back=.17, wide=.045, deep=.052, main=lin(.62, .2, .05), body=[(0, .7, .75, 0), (.25, 1.05, 1.05, 0), (.6, .9, .9, .03), (.85, .8, .8, .1), (1, .5, .5, .15)],
                neckfrom=(.13, .1), neckto=(.17, .13), neck=((.034, .036), (.026, .028)), skull=squirrel_skull, tailfrom=(.12, -.11), tail=(.26, -.1), tailsize=(.03, .055, .045), tailtint=lin(.7, .26, .07), bushy=True,
                stance=.036, front=.075, rear=-.07, joints=(.105, .055, .014), bend=-.016, limb=.017, hoof=paw(lin(.4, .11, .03), .8), bolt=.26)


# --- pozostałe ---
def frog(k):
    m = k.m
    g, d = lin(.09, .34, .08), lin(.05, .2, .05)
    with k.part('tulow', (0, .1, 0)):
        k.armour([(0, .07, -.13, .05, .035), (0, .09, -.06, .1, .062), (0, .105, .03, .108, .068), (0, .1, .11, .085, .052), (0, .088, .165, .045, .026)], [g, d], segs=16, flat=.25)
        k.loft([(0, .075, .06, .085, .02), (0, .074, .12, .07, .018), (0, .076, .172, .03, .01)], PLASTIC, lin(.6, .62, .3), 12)
        for s in (-1, 1):
            m.tube([(s * .055, .14, .075), (s * .062, .175, .08)], [.034, .03], METAL, 10, tint=g)
            k.eye((s * .066, .178, .092), .022, AMBER, (s * .6, .25, 1))
            if m.level == 0:
                for z in (-.06, -.01, .03):
                    m.tube([(s * .05, .155 + z * .1, z), (s * .052, .162 + z * .1, z)], .009, GLOW, 7, tint=np.array(TEAL) * .55)
    for s, side in ((1, 'L'), (-1, 'P')):
        a, b, c = np.array([s * .075, .085, -.08]), np.array([s * .15, .1, .03]), np.array([s * .13, .02, -.11])
        with k.part(f'udo_t{side}', a, 'tulow'):
            k.disc(a, .024, .04), k.limb(a, b, .036, .022, g, False)
        with k.part(f'golen_t{side}', b, f'udo_t{side}'):
            k.disc(b, .021, .036), k.limb(b, c, .021, .014, d)
        with k.part(f'stopa_t{side}', c, f'golen_t{side}'):
            k.disc(c, .014, .024)
            k.plate([c, c + [s * .045, -.013, .13], c + [0, -.013, .15], c + [-s * .045, -.013, .13]], .007, PLASTIC, lin(.3, .5, .12))
            for q in (-.045, 0, .045):
                m.tube([c, c + [q, -.012, .14]], [.009, .005], METAL, 5, tint=d)
        a, b = np.array([s * .085, .08, .09]), np.array([s * .115, .008, .13])
        with k.part(f'udo_p{side}', a, 'tulow'):
            k.disc(a, .017, .03), k.limb(a, b, .019, .012, g, False)
            for q in (-.03, 0, .03):
                m.tube([b, b + [q, 0, .04]], [.007, .004], METAL, 5, tint=d)


def hedgehog(k):
    """Trzy segmenty pancerza z kolcami. Zwinięte pod siebie tworzą kulę."""
    m = k.m
    y = .1
    shell, spike = lin(.17, .11, .07), lin(.5, .4, .28)

    def dome(a0, a1, seed, R=.13):
        # Wycinek kuli wokół poprzecznej osi: kąt liczony od tyłu przez grzbiet do przodu.
        n, q = (9, 5)[m.level], np.linspace(0, np.pi, (13, 8)[m.level])
        t = np.linspace(a0, a1, n)
        P = np.array([[(R * .92 * np.cos(b), y + R * np.sin(b) * np.sin(a), -R * 1.05 * np.sin(b) * np.cos(a)) for b in q] for a in t])
        m.grid(P, METAL, shell)
        m.grid(P * 1., METAL, DARK, flip=True)
        r = np.random.default_rng(seed)
        for a in np.linspace(a0 + .1, a1 - .1, (5, 3)[m.level]):
            for b in np.linspace(.35, np.pi - .35, (9, 6)[m.level]):
                a_, b_ = a + r.normal(0, .05), b + r.normal(0, .05)
                d = np.array([.92 * np.cos(b_), np.sin(b_) * np.sin(a_), -1.05 * np.sin(b_) * np.cos(a_)])
                c = np.array([0, y, 0]) + d * R
                m.tube([c * 1., c + unit(d + [0, .1, -.5]) * r.uniform(.05, .066)], [.0105, .002], METAL, 5, tint=spike * r.uniform(.75, 1.2), cap=False)
    with k.part('srodek', (0, y, 0)):
        dome(1.05, 2.1, 1)
        if m.level == 0:
            k.disc((0, y, 0), .03, .25)
    with k.part('brzuch', (0, y, 0), 'srodek'):
        k.loft([(0, .07, -.1, .085, .04), (0, .062, 0, .1, .05), (0, .07, .1, .08, .04)], PLASTIC, lin(.42, .27, .15), 12)
    # Dwie wsunięte blachy wychodzą spod wierzchnich dopiero przy zwijaniu i domykają kulę od spodu.
    with k.part('przod_2', (0, y, 0), 'srodek'):
        dome(2.05, 3.1, 4, .121)
    with k.part('tyl_2', (0, y, 0), 'srodek'):
        dome(.04, 1.09, 5, .121)
    with k.part('tyl', (0, y, 0), 'srodek'):
        dome(.06, 1.08, 2)
    with k.part('przod', (0, y, 0), 'srodek'):
        dome(2.07, 2.72, 3)
    n = np.array([0, .085, .09])
    with k.part('glowa', n, 'srodek'):
        t = lin(.55, .36, .2)
        k.loft([(0, .087, .08, .06, .055), (0, .085, .125, .052, .046), (0, .072, .18, .024, .021), (0, .072, .215, .011, .011)], METAL, t, 13)
        m.tube([(0, .074, .212), (0, .076, .228)], .014, PLASTIC, 9, tint=DARK)
        for s in (-1, 1):
            k.eye((s * .036, .1, .152), .0125, TEAL, (s, .3, .8))
            m.tube([(s * .045, .12, .112), (s * .058, .142, .108)], [.018, .012], METAL, 8, tint=t * .7)
    for tag, z in (('p', .07), ('t', -.075)):
        for s, side in ((1, 'L'), (-1, 'P')):
            a = np.array([s * .06, .055, z])
            with k.part(f'udo_{tag}{side}', a, 'srodek'):
                m.tube([a, a + [0, -.042, .004]], [.018, .013], METAL, 8, tint=lin(.42, .27, .15))
                m.box(a + [0, -.047, .014], (.026, .014, .044), METAL, .004, tint=DARK)


def butterfly(k, tones):
    m = k.m
    with k.part('tulow', (0, 0, 0)):
        k.loft([(0, 0, -.075, .005, .005), (0, 0, -.03, .012, .012), (0, .002, .01, .015, .016), (0, .004, .04, .013, .013), (0, .004, .058, .006, .006)], METAL, DARK, 9)
        for s in (-1, 1):
            m.tube([(s * .005, .012, .052), (s * .02, .04, .085), (s * .03, .05, .1)], [.0024, .002, .0045], METAL, 5, tint=BRASS, spline=6)
            m.tube([(s * .01, .008, .05), (s * .014, .008, .052)], .006, GLOW, 7, tint=np.array(TEAL))
    for s, side in ((1, 'L'), (-1, 'P')):
        with k.part(f'skrzydlo_{side}', (s * .008, .006, 0), 'tulow'):
            up = [(.008, .0, .03), (.05, 0, .1), (.115, 0, .13), (.15, 0, .1), (.135, 0, .04), (.08, 0, .004), (.008, 0, .0)]
            low = [(.008, -.002, .004), (.07, -.002, .0), (.105, -.002, -.04), (.085, -.002, -.09), (.045, -.002, -.085), (.008, -.002, -.02)]
            for q, t in ((up, tones[0]), (low, tones[1])):
                q = np.array(q) * [s, 1, 1]
                k.plate(q, .004, PLASTIC, DARK)
                c = q.mean(0)
                k.plate(c + (q - c) * .8 + [0, .0012, 0], .0055, PLASTIC, t)
                if m.level == 0:
                    for v in q[1:-1]:
                        m.tube([(s * .008, .003, .012), c + (v - c) * .86 + [0, .004, 0]], .0014, GLOW, 4, tint=np.array(TEAL) * .45, cap=False)


def bee(k):
    m = k.m
    y = lin(.8, .5, .03)
    with k.part('tulow', (0, 0, 0)):
        prof = [(-.05, .004), (-.036, .017), (-.018, .024), (0, .022), (.008, .014)]
        for i in range(4):
            (a, ra), (b, rb) = prof[i], prof[i + 1]
            k.loft([(0, 0, a, ra, ra), (0, 0, (a + b) / 2, (ra + rb) / 2 * 1.08, (ra + rb) / 2 * 1.08), (0, 0, b, rb, rb)], METAL, y if i % 2 else DARK, 10)
        k.loft([(0, .003, .004, .013, .013), (0, .004, .018, .019, .019), (0, .003, .032, .013, .013)], ROPE, lin(.6, .36, .08), 9)
        k.loft([(0, 0, .03, .01, .011), (0, 0, .042, .015, .015), (0, -.002, .053, .008, .008)], METAL, DARK, 9)
        for s in (-1, 1):
            m.tube([(s * .011, .004, .043), (s * .016, .005, .045)], .007, GLOW, 7, tint=np.array(TEAL))
            m.tube([(s * .005, .011, .05), (s * .012, .022, .066)], .0016, METAL, 4, tint=DARK)
    for s, side in ((1, 'L'), (-1, 'P')):
        with k.part(f'skrzydlo_{side}', (s * .008, .016, .016), 'tulow'):
            k.plate([(s * .008, .017, .02), (s * .035, .019, .03), (s * .062, .02, .02), (s * .058, .019, .004), (s * .02, .017, .008)], .002, PLASTIC, lin(.45, .62, .7))
            k.plate([(s * .008, .016, .012), (s * .04, .017, .004), (s * .042, .017, -.012), (s * .014, .016, -.002)], .002, PLASTIC, lin(.4, .56, .64))


def firefly(k):
    with k.part('tulow', (0, 0, 0)):
        k.loft([(0, 0, -.012, .012, .01), (0, .002, .012, .014, .012), (0, 0, .035, .008, .008)], METAL, DARK, 9)
        for s in (-1, 1):
            k.plate([(s * .004, .011, .018), (s * .028, .02, .008), (s * .036, .021, -.022), (s * .012, .014, -.02)], .002, PLASTIC, lin(.1, .08, .06))
    with k.part('swiatlo', (0, -.002, -.022), 'tulow'):
        k.loft([(0, -.002, -.05, .003, .003), (0, -.002, -.036, .017, .016), (0, -.002, -.02, .019, .018), (0, -.001, -.008, .01, .01)], GLOW, (1.25, 1.2, .25), 10)


def fish(k, p):
    """Ryba z czterech ruchomych odcinków i dwóch płetw piersiowych."""
    m, L, h, w = k.m, p['L'], p['h'], p['w']
    prof = lambda t: np.sin(np.pi * np.clip(t, .001, 1) ** .7) ** .72
    cut = (0, .42, .64, .84, 1.)
    names = ('tulow', 'ogon', 'ogon_2', 'pletwa')
    z = lambda t: L * (.42 - t)
    for i, name in enumerate(names):
        with k.part(name, (0, 0, z(cut[i]) if i else 0), names[i - 1] if i else None):
            if i == 3:
                a = z(.84)
                k.loft([(0, 0, z(.92), w * .05, h * .1), (0, 0, a + .01, w * .12, h * .16)], METAL, p['tint'] * .8, 8)
                k.plate([(0, h * .06, a - .02 * L), (0, h * .62, a - .2 * L), (0, h * .1, a - .12 * L), (0, -h * .1, a - .12 * L), (0, -h * .62, a - .2 * L), (0, -h * .06, a - .02 * L)], .006, METAL, p['fin'])
                continue
            n = 5 if i == 0 else 2
            t = np.linspace(cut[i], cut[i + 1] + .02, n + 1)
            k.armour([(0, 0, z(q), w / 2 * max(.05, prof(q)), h / 2 * max(.05, prof(q))) for q in t[::-1]], [p['tint'], p['tint'] * .82], CHROME, segs=13, lip=1.0, core=.86)
            if i == 0:
                for s in (-1, 1):
                    k.eye((s * w * .42 * prof(.13), h * .1, z(.13)), h * .09, TEAL, (s, 0, .3))
                k.plate([(0, h * .42, z(.24)), (0, h * .86, z(.4)), (0, h * .74, z(.5)), (0, h * .4, z(.46))], .006, METAL, p['fin'])
    for s, side in ((1, 'L'), (-1, 'P')):
        a = np.array([s * w * .44, -h * .14, z(.28)])
        with k.part(f'pletwa_{side}', a, 'tulow'):
            k.plate([a + [0, 0, .02 * L], a + [s * h * .42, -h * .16, -.05 * L], a + [s * h * .36, -h * .16, -.13 * L], a + [0, 0, -.06 * L]], .005, METAL, p['fin'])


def everything(level, tree):
    m = Model('zwierzeta', level)
    k = lambda name: Kit(m, name, tree)
    bird(k('kura'), HEN), bird(k('kogut'), ROOSTER), bird(k('kaczka'), DUCK), bird(k('bocian'), STORK), bird(k('jaskolka'), SWALLOW)
    beast(k('pies'), DOG), beast(k('krowa'), COW), beast(k('kon'), HORSE), beast(k('wiewiorka'), SQUIRREL)
    frog(k('zaba')), hedgehog(k('jez')), bee(k('pszczola')), firefly(k('swietlik'))
    butterfly(k('motyl'), (lin(.75, .3, .03), lin(.6, .16, .03)))
    fish(k('ryba'), dict(L=.62, h=.24, w=.13, tint=lin(.5, .47, .36), fin=lin(.62, .14, .04)))
    return m


def main(work, out):
    tree, counts = {}, []
    for level in range(2):
        m = everything(level, tree)
        file = work / f'zwierzeta_LOD{level}.glb'
        m.export(file)
        with open(out / 'modele' / f'{file.name}.gz', 'wb') as raw, gzip.GzipFile('', 'wb', 9, raw, mtime=0) as g:
            g.write(file.read_bytes())
        count = {}
        for part, _, d in m.arrays():
            name = part.split('.')[0]
            count[name] = count.get(name, 0) + len(d['idx'])
        counts.append(count)
    (out / 'zwierzeta.json').write_text(json.dumps(tree, separators=(',', ':')), 'utf8')
    for name in tree:
        print(name, len(tree[name]), 'części', [c[name] for c in counts])


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
