"""Drzewa i krzewy wsi: pień z korzeniami, konary, gałęzie i gęste korony z gałązek atlasu.

    py -3.11 tools/village/trees.py <katalog modeli> [gatunek ...]
"""
import json
import sys
from pathlib import Path

import numpy as np

from circuits import PARTS
from digital import ALU, BOARDS, CABLES, CU, braid, can, lin, plates
from kit import OLD
from leaves import CELLS
from mesh import *
from mesh import build_ambient

CELL = {n: i for i, n in enumerate(CELLS)}

#: Wysokość, promień korony, promień pnia, kora i sposób wzrostu każdego gatunku.
SPECIES = dict(
    lipa_wielka=dict(h=12.5, crown=(6.4, 4.3), base=3.1, trunk=.86, bark=OAK, cell=['blossom', 'linden', 'linden'], card=1.5, cards=1500, limbs=11, roots=9, flare=2.1),
    lipa=dict(h=10, crown=(3.6, 3.7), base=2.5, trunk=.36, bark=OAK, cell=['linden', 'linden', 'blossom'], card=1.25, cards=620, limbs=9, variants=2),
    dab=dict(h=11, crown=(4.4, 3.4), base=2.9, trunk=.5, bark=OAK, cell=['oak'], card=1.35, cards=720, limbs=10, crook=.32, roots=6, variants=3),
    brzoza=dict(h=11.5, crown=(2.35, 4.3), base=3.2, trunk=.2, bark=BIRCH, cell=['birch'], card=1.05, cards=400, limbs=16, droop=.85, up=.75, variants=4),
    olcha=dict(h=9, crown=(2.4, 3.3), base=2.0, trunk=.22, bark=OAK, cell=['alder'], card=1.1, cards=460, limbs=12, up=.4, variants=2),
    wierzba=dict(h=8.6, crown=(4.0, 2.6), base=2.6, trunk=.52, bark=OAK, cell=['willow'], card=2.1, cards=440, limbs=12, weep=True, roots=6, variants=2),
    jablon=dict(h=4.6, crown=(2.3, 1.55), base=1.35, trunk=.19, bark=OAK, cell=['apple'], card=.82, cards=430, limbs=8, crook=.4, fruit=((.82, .12, .08), 62, .062), variants=3),
    grusza=dict(h=6.6, crown=(2.2, 2.4), base=1.7, trunk=.22, bark=OAK, cell=['pear'], card=.9, cards=480, limbs=9, up=.5, fruit=((.8, .72, .24), 46, .06)),
    sosna=dict(h=14, crown=(2.7, 2.7), base=7.6, trunk=.27, bark=PINE, cell=['pine'], card=1.35, cards=420, limbs=12, whorl=True, variants=3),
    swierk=dict(h=13, crown=(2.7, 6), base=1.0, trunk=.23, bark=PINE, cell=['spruce'], card=1.5, cards=520, cone=True, variants=3),
    leszczyna=dict(h=2.5, crown=(1.35, 1.05), base=.2, trunk=.045, bark=OAK, cell=['hazel'], card=.85, cards=190, bush=7, variants=2),
    bez=dict(h=2.6, crown=(1.35, 1.1), base=.25, trunk=.05, bark=OAK, cell=['elder'], card=.85, cards=180, bush=6, variants=2),
    malina=dict(h=1.25, crown=(.85, .5), base=.1, trunk=.018, bark=OAK, cell=['raspberry'], card=.6, cards=95, bush=8),
)
#: Żyły pnia według dawnej kory: dąb i lipa są brązowe, brzoza biała, a sosna miedziana.
STRANDS = {OAK: ['brown', 'black', 'brown', 'copper', 'brown', 'grey', 'brown', 'teal'], BIRCH: ['white', 'white', 'black', 'white', 'white', 'grey', 'white', 'teal'],
           PINE: ['copper', 'brown', 'amber', 'brown', 'copper', 'black', 'brown', 'red']}
TINTS = dict(olcha=(.95, 1.02, .9), brzoza=(1.02, 1.0, .9), sosna=(1.05, 1.02, .9), swierk=(1.0, 1.02, .95), wierzba=(1.02, 1.03, .92))


def limb(m, a, d, length, r0, r1, bark, r, up=.0, crook=.18, n=7, segs=9):
    """Konar: łamana skręcająca losowo i ciągnąca do światła."""
    p, d = [np.asarray(a, float)], unit(np.asarray(d, float))
    for _ in range(n - 1):
        d = unit(d + r.normal(0, crook, 3) + np.array([0, up, 0]) * .25)
        p.append(p[-1] + d * length / (n - 1))
    p = np.array(p)
    rad = np.linspace(r0, r1, n)
    tones = [CABLES[k] for k in STRANDS[bark]]
    if r0 > .045 and m.level < 2:
        k = int(r.integers(0, 5))
        braid(m, p, rad * 1.12, tones[k:k + 3], length * 1.3 / max(.6, r0 * 6), None, 5, rows=(10, 6)[m.level])
    else:
        m.tube(p, rad, PLASTIC, 5 if m.level else 6, tint=tones[int(r.integers(0, 7))], cap=False)
    return p, d


def trunk(m, s, r, top, lean):
    """Pień rozszerzony u dołu, z korzeniami wchodzącymi w ziemię."""
    R, bark = s['trunk'], s['bark']
    n = 9
    t = np.linspace(0, 1, n)
    flare = s.get('flare', 1.55)
    crook = s.get('crook', .16) * .5
    sway = np.cumsum(r.normal(0, crook * R * .8, (n, 2)), 0) * t[:, None]
    p = np.c_[lean[0] * t ** 1.5 + sway[:, 0], t * top - .25, lean[1] * t ** 1.5 + sway[:, 1]]
    rad = R * (1 - .72 * t) + R * (flare - 1) * np.exp(-t * top / (R * 1.7))
    amount = np.array([.55, .4, .2, .08, 0, 0, 0, 0, 0])
    # Pień jest skręcony z grubych kabli wokół ciemnego rdzenia, a opaski świecą.
    tones = [CABLES[k] for k in STRANDS[bark]]
    if m.level == 2:
        m.tube(p, rad, PLASTIC, 9, tint=tones[0] * 1.1, cap=False)
    else:
        many = tones + tones[:3] if R > .4 else tones
        m.tube(p, rad * .72, PLASTIC, 8, tint=CABLES['black'], cap=False)
        braid(m, p, rad * 1.04, many, top / (R * 14 + 3.2), None, 6, rows=(22, 12)[m.level])
        for f in (.16, .42):
            c = np.array([np.interp(f, t, p[:, q]) for q in range(3)])
            rr = float(np.interp(f, t, rad)) * 1.08
            q = np.linspace(0, 2 * np.pi, 15 if m.level == 0 else 9)
            m.tube(np.c_[c[0] + rr * np.cos(q), np.full(len(q), c[1]), c[2] + rr * np.sin(q)], .03 + R * .04, GLOW, 6, tint=np.array(TEAL) * .55, cap=False)
    if m.level < 2:
        for k in range(s.get('roots', 5)):
            a = (k + r.uniform(-.3, .3)) / s.get('roots', 5) * 2 * np.pi
            c = np.array([np.cos(a), 0, np.sin(a)])
            L = R * r.uniform(1.9, 3.0)
            side = np.array([-c[2], 0, c[0]]) * r.normal(0, .3) * L
            m.tube([c * R * .6 + [0, R * .95, 0], c * R * 1.25 + [0, R * .26, 0], c * (R + L * .42) + side * .5 + [0, -.02, 0], c * (R + L * .8) + side + [0, -.2, 0]],
                   [R * .36, R * .28, R * .2, R * .13], PLASTIC, 7, tint=tones[k % 8], spline=8, cap=False)
    return p, rad


def clumps(points, centre, radii, seed, count):
    """Dzieli koronę na kłęby liści. Każdy ma własną bryłę, a między nimi zostają cieniste szczeliny."""
    c = np.random.default_rng(seed)
    i = np.arange(count) + .5
    y = 1 - 1.72 * i / count
    a = i * 2.39996 + c.uniform(0, 6.28)
    flat = np.sqrt(np.maximum(0, 1 - y * y))
    mid = np.stack([flat * np.cos(a), y, flat * np.sin(a)], 1) * c.uniform(.5, .74, (count, 1))
    rel = (points - centre) / radii
    d = np.linalg.norm(rel[:, None] - mid[None], axis=2)
    order = np.argsort(d, axis=1)
    own, near = order[:, 0], np.take_along_axis(d, order[:, :2], 1)
    gap = np.clip((near[:, 1] - near[:, 0]) / .24, 0, 1)
    return rel, rel - mid[own], gap, c.uniform(.86, 1.12, count)[own]


def crown_cards(m, s, r, points, dirs, centre, radii, name):
    """Gałązki atlasu wokół końców konarów. Światło daje normalna od środka kłębu i całej korony."""
    rel, local, gap, shade = clumps(points, centre, radii, hash_name(m.name) % 9999, s.get('clumps', 7 if 'bush' in s else 15 if s['crown'][0] > 5 else 11))
    # Szczeliny między kłębami są głębsze, więc korona ma nieregularną sylwetkę i prześwity.
    points = centre + rel * radii * (.84 + .19 * gap[:, None])
    k = len(points)
    cells = np.array([CELL[c] for c in s['cell']])[r.integers(0, len(s['cell']), k)]
    rel = (points - centre) / radii
    depth = np.linalg.norm(rel, axis=1)
    outward = unit(unit(rel / radii + np.array([0, .12, 0])) * .7 + unit(local / radii) * .85)
    size = s['card'] * r.uniform(.72, 1.14, k) * (1, 1.14, 1.42)[m.level]
    # Wnętrze i spód korony są ciemniejsze.
    ao = np.clip((.26 + .62 * depth ** 1.6 + .2 * rel[:, 1]) * (.5 + .5 * gap), .16, 1)
    tone = np.array(TINTS.get(name, (1, 1, 1.)))
    # Kłęby różnią się jasnością, a wierzch korony jest jaśniejszy od spodu.
    tint = tone * (shade * (.8 + .2 * gap) * (.97 + .1 * rel[:, 1]))[:, None] * r.uniform(.94, 1.06, (k, 1)) * (1 + (depth - .8)[:, None] * np.array([.16, .1, .0]))
    if s.get('weep'):
        up = unit(np.c_[outward[:, 0] * .16, np.full(k, -1.), outward[:, 2] * .16])
        # Pole atlasu ma wierzchołki pędów na dole, więc karta zwisa od góry.
        out = unit(np.c_[outward[:, 0], np.full(k, .25), outward[:, 2]] + r.normal(0, .25, (k, 3)))
        m.cards(points + up * size[:, None], -up, out, size, cells, tint, ao, r.random(k), .95, outward, .02, .85)
        return
    up = unit(dirs * .5 + outward * .6 + r.normal(0, .38, (k, 3)) + np.array([0, -s.get('droop', 0) + .1, 0]))
    out = unit(outward * .75 + np.array([0, .55, 0]) + r.normal(0, .42, (k, 3)))
    m.cards(points - up * size[:, None] * .42, up, out, size, cells, tint, ao, r.random(k), .55, outward, .16)


def tree(name, variant, level):
    s = dict(SPECIES[name])
    m = Model(f'{name}_{variant}', level, seed=hash_name(name) % 9999 + variant * 77)
    r = np.random.default_rng(hash_name(name) % 99999 + variant * 131)
    grow = 1 if 'variants' not in s else [1., .86, 1.1, .94][variant]
    h, base = s['h'] * grow, s['base'] * grow
    cw, ch = s['crown'][0] * grow * r.uniform(.94, 1.06), s['crown'][1] * grow
    centre = np.array([r.normal(0, .08) * cw, h - ch, r.normal(0, .08) * cw])
    radii = np.array([cw, ch, cw])
    count = int(s['cards'] * (1, .72, .42)[level])
    P, D = [], []
    if 'bush' in s:
        for k in range(s['bush']):
            a = k / s['bush'] * 2 * np.pi + r.normal(0, .3)
            d = np.array([np.cos(a) * .5, 1, np.sin(a) * .5])
            p, _ = limb(m, (np.cos(a) * .1, -.05, np.sin(a) * .1), d, h * .85, s['trunk'], s['trunk'] * .35, s['bark'], r, .2, .16, 5, 6)
        u = unit(r.normal(size=(count, 3)))
        u[:, 1] = np.where(u[:, 1] < -.5, -u[:, 1], u[:, 1])
        P = centre + u * radii * (r.random((count, 1)) ** .33) * .86
        P[:, 1] = np.maximum(P[:, 1], .22)
        crown_cards(m, s, r, P, u, centre, radii, name)
        if level < 2:
            dew(m, r, centre, radii * .92, 9 if name != 'malina' else 5, .035, AMBER)
        return finish(m, s, name, h, max(cw, .4), solid=False)
    if s.get('cone'):
        p, rad = trunk(m, s, r, h * .98, r.normal(0, .15, 2))
        rows = int(26 * grow) if level < 2 else 13
        for k in range(rows):
            t = (k + .5) / rows
            y = base + (h * .97 - base) * t
            reach = cw * (1 - t) ** .82 + .12
            n = max(4, round((15 - 9 * t) * (1, .75, .8)[level]))
            a = (np.arange(n) + r.random()) / n * 2 * np.pi + r.normal(0, .12, n)
            c = np.stack([np.cos(a), np.zeros(n), np.sin(a)], 1)
            L = reach * r.uniform(.85, 1.12, n)
            # Gałęzie opadają łukiem, a końce unoszą się ku górze.
            up = unit(c + np.array([0, -.34 + .42 * t, 0]))
            size = np.maximum(.5, L * 1.02)
            crown = unit(c + np.array([0, .55, 0]))
            ax = np.c_[np.interp(np.full(n, y), p[:, 1], p[:, 0]), np.full(n, y), np.interp(np.full(n, y), p[:, 1], p[:, 2])]
            ton = np.array(TINTS['swierk']) * r.uniform(.86, 1.1, (n, 1))
            m.cards(ax + c * .05, up, unit(np.array([0, 1, 0]) + r.normal(0, .16, (n, 3))), size, CELL['spruce'], ton, .62 + .38 * t, r.random(n), .4, crown, -.1, .72, 3 if level == 0 else 2)
            if level < 2:
                # Druga warstwa zwisa pionowo i wypełnia gałąź od spodu.
                m.cards(ax + c * .1, up, unit(np.cross(c, [0, 1, 0]) + np.array([0, .3, 0]) + r.normal(0, .2, (n, 3))), size * .9, CELL['spruce'], ton * .86, .5 + .3 * t, r.random(n), .4, crown, .05, .5)
        m.cards(np.array([[p[-1][0], h * .88, p[-1][2]]] * 3), np.array([[0, 1, 0]] * 3), np.array([[1, 0, 0], [0, 0, 1], [.7, 0, .7]]), h * .13, CELL['spruce'], (1.05, 1.08, .95), 1., .5, .3, np.array([0, 1., 0]), 0, .6)
        return finish(m, s, name, h, cw)
    top = h - ch * (.55 if not s.get('whorl') else .3)
    p, rad = trunk(m, s, r, top, r.normal(0, .035 * h * (1 + s.get('crook', 0)), 2))
    limbs = s['limbs']
    ends = []
    for k in range(limbs):
        t = (k + .5) / limbs
        y = base + (top - base) * t ** .9
        i = np.clip(np.searchsorted(p[:, 1], y), 1, len(p) - 1)
        f = (y - p[i - 1, 1]) / max(1e-6, p[i, 1] - p[i - 1, 1])
        o = p[i - 1] + (p[i] - p[i - 1]) * f
        R = rad[i] * .62
        a = k * 2.399 + r.normal(0, .3)
        target = centre + radii * np.array([np.cos(a) * .82, -.55 + 1.25 * t + r.normal(0, .1), np.sin(a) * .82])
        d = target - o
        L = np.linalg.norm(d)
        q, dd = limb(m, o, d + np.array([0, L * s.get('up', .12), 0]), L * 1.02, max(.025, R), max(.012, R * .28), s['bark'], r, s.get('up', .2) if not s.get('weep') else .1, s.get('crook', .16) * .8, 7, 10)
        ends.append((q, max(.03, R)))
        if level < 2 or R > .16:
            for j in range(4 if level == 0 else 2):
                w = r.integers(2, 6)
                dv = unit(unit(q[w] - q[w - 1]) + unit(r.normal(size=3)) * .9 + np.array([0, .25, 0]))
                e, _ = limb(m, q[w], dv, L * r.uniform(.3, .5), max(.016, R * .4), .008, s['bark'], r, .15, .2, 5, 6)
                ends.append((e, .02))
    # Karty: część przy gałęziach, reszta równo na powłoce korony, żeby nie było dziur.
    near = int(count * (.8 if s.get('whorl') else .72 if s['bark'] == BIRCH else .42))
    pick = r.integers(0, len(ends), near)
    pts = np.array([ends[i][0][r.integers(len(ends[i][0]) // 2, len(ends[i][0]))] for i in pick]) + r.normal(0, s['card'] * .3, (near, 3))
    u = unit(r.normal(size=(count - near, 3)) + np.array([0, .25, 0]))
    lumps = value_noise(u * 2.3 + variant * 5 + 20, 9)[:, None]
    shell = centre + u * radii * (.72 + .36 * lumps - .1 * r.random((count - near, 1)))
    P = np.vstack([pts, shell])
    D = np.vstack([unit(pts - centre), u])
    P[:, 1] = np.maximum(P[:, 1], base * .72)
    crown_cards(m, s, r, P, D, centre, radii * 1.02, name)
    if level < 2:
        dew(m, r, centre, radii, 10 if level == 0 else 6, .05 if level == 0 else .07)
    if 'fruit' in s and level < 2:
        colour, n, size = s['fruit']
        n = n if level == 0 else n // 2
        u = unit(r.normal(size=(n, 3)) + np.array([.35, -.05, .35]))
        for q in centre + u * radii * r.uniform(.78, .95, (n, 1)):
            if q[1] > .8:
                fruit_ball(m, q, size * (1 if level == 0 else 1.25), np.array(colour) * r.uniform(.85, 1.15), name == 'grusza')
    return finish(m, s, name, h, cw)


def dew(m, r, centre, radii, count, size, colour=TEAL):
    """Diody jak krople rosy na końcach gałązek, od strony kamery i słońca."""
    u = unit(r.normal(size=(count, 3)) + np.array([.3, .3, .3]))
    p = centre + u * radii * r.uniform(.9, 1.02, (count, 1))
    m.boxes(p, size, GLOW, 0, tint=np.array(colour) * .72 + .1, vary=.15)


def fruit_ball(m, o, size, colour, pear):
    prof = [(0, -1), (.6, -.86), (1, -.2), (.86, .5), (.35, .9), (0, .82)] if not pear else [(0, -1.1), (.75, -.9), (1, -.3), (.62, .5), (.34, 1.1), (0, 1.25)]
    with m.at(o):
        m.lathe(np.array(prof) * size, FABRIC, 9 if m.level == 0 else 7, tint=np.sqrt(colour * 1.9))


def finish(m, s, name, h, cw, solid=True):
    m.data.update(radius=round(float(cw), 2), height=round(float(h), 2), tree=True)
    if solid:
        m.data['trunk'] = round(float(s['trunk'] * 1.12), 3)
    return m


# --- runo leśne i drobiazgi natury ---
def fern(level):
    m = Model('paproc_0', level)
    r = m.r
    n = (13, 10, 7)[level]
    a = np.arange(n) * 2.399 + r.normal(0, .2, n)
    lean = r.uniform(.5, 1.05, n)
    c = np.stack([np.cos(a), np.zeros(n), np.sin(a)], 1)
    up = unit(c * lean[:, None] + np.array([0, .8, 0]))
    m.cards(c * .04, up, unit(np.array([0, 1., 0]) - c * .2), r.uniform(.7, 1.0, n), CELL['fern'], np.array([1.02, 1.04, .9]) * r.uniform(.9, 1.1, (n, 1)), r.uniform(.7, 1, n), r.random(n), .7,
            unit(c * .4 + [0, 1, 0]), .34, .62, 4 if level == 0 else 3)
    m.data.update(radius=.9, height=.8, small=True, tree=True)
    return m


def nettle(level):
    m = Model('pokrzywa_0', level)
    r = m.r
    n = (12, 8, 6)[level]
    a = r.uniform(0, 7, n)
    o = np.c_[r.normal(0, .26, n), np.zeros(n), r.normal(0, .26, n)]
    out = np.stack([np.cos(a), np.full(n, .3), np.sin(a)], 1)
    m.cards(o, np.array([0, 1., 0]) + r.normal(0, .12, (n, 3)), out, r.uniform(.75, 1.1, n), CELL['nettle'], (1, 1.02, .95), .85, r.random(n), .5, np.array([0, 1., 0]), .05, .6)
    m.cards(o, np.array([0, 1., 0]) + r.normal(0, .12, (n, 3)), np.cross(out, [0, 1, 0]), r.uniform(.75, 1.1, n), CELL['nettle'], (1, 1.02, .95), .85, r.random(n), .5, np.array([0, 1., 0]), .05, .6)
    m.data.update(radius=.6, height=1., small=True, tree=True)
    return m


def vine(level):
    """Pnącze oplatające słup ganku i kawałek belki."""
    m = Model('pnacze_0', level)
    r = m.r
    t = np.linspace(0, 1, 30)
    stem = np.c_[.12 * np.cos(t * 14), t * 3.0, .12 * np.sin(t * 14)]
    m.tube(stem, np.linspace(.03, .014, 30), OAK, 6, cap=False)
    n = (90, 55, 28)[level]
    k = r.random(n) ** .8
    p = np.c_[r.normal(0, .16 + .1 * k, n), k * 3.05 + .1, r.normal(0, .16 + .1 * k, n)]
    c = unit(np.c_[p[:, 0], np.full(n, .05), p[:, 2]] + r.normal(0, .05, (n, 3)))
    m.cards(p, unit(np.array([0, -.5, 0]) + c * .7 + r.normal(0, .4, (n, 3))), unit(c + [0, .5, 0]), r.uniform(.42, .62, n) * (1, 1.2, 1.6)[level], CELL['vine'], (1, 1.02, .92), .5 + .5 * r.random(n), r.random(n), .4, c, .12)
    m.data.update(radius=.6, height=3.2, tree=True, small=True)
    return m


def stump(level):
    m = Model('pniak_0', level)
    r = m.r
    m.tube([(0, -.2, 0), (0, .12, 0), (.02, .3, 0), (.03, .46, .01)], [.5, .36, .31, .3], OAK, 18, noise=.14, caplayer=RINGS, over=MOSS, amount=.3)
    for k in range(6):
        a = k + r.normal(0, .2)
        c = np.array([np.cos(a), 0, np.sin(a)])
        m.tube([c * .2 + [0, .28, 0], c * .42 + [0, .1, 0], c * .75 + [0, -.1, 0]], [.13, .1, .04], OAK, 7, spline=7, noise=.12, cap=False, over=MOSS, amount=.5)
    mushrooms(m, [(.34, .12, .3), (.42, .03, .2), (.3, .02, .44)], .07)
    m.data.update(radius=.8, height=.5, trunk=.42)
    return m


def log(level):
    m = Model('klody_0', level)
    p = np.array([(-1.9, .2, 0), (-.8, .24, .06), (.6, .22, -.02), (2.0, .26, .08)])
    m.tube(p, [.27, .25, .23, .2], OAK, 16, spline=14, noise=.12, caplayer=RINGS, over=MOSS, amount=.55)
    for x, a in ((-.6, 1.2), (.8, -1.), (1.3, .9)):
        m.tube([(x, .26, 0), (x + .16, .5, .2 * a), (x + .2, .62, .32 * a)], [.07, .055, .04], OAK, 7, caplayer=RINGS)
    mushrooms(m, [(-1.2, .44, .06), (-1.05, .43, -.02), (.1, .0, .34)], .06)
    m.solid((0, .3, 0), (4, .7, .5), tag='log')
    m.data.update(radius=2.1, height=.6)
    return m


def mushrooms(m, places, size):
    """Grzyby z podzespołów: czerwony przycisk z diodami, okrągła płytka i kondensator."""
    for k, o in enumerate(places):
        s = size * (1 - .2 * (k % 3))
        with m.at(o, (4 * k - 5, 0, 6 - 5 * k)):
            if k % 3 == 2:
                with m.at((0, -s * .3, 0)):
                    can(m, s * .5, s * 1.9, lin(.03, .05, .2))
                continue
            m.lathe([(.32 * s, -s * .3), (.26 * s, 0), (.24 * s, s)], CHROME if k % 3 else LIME, 8, tint=ALU if k % 3 else (1.05, 1.0, .9))
            m.lathe([(.24 * s, s * .92), (s, s * .95), (.96 * s, s * 1.12), (.6 * s, s * 1.42), (0, s * 1.55)], PLASTIC, 11, tint=BOARDS['green'] * 1.3 if k % 3 else lin(.55, .04, .02))
            if m.level < 2:
                a = np.arange(5) * 1.257 + k
                m.boxes(np.c_[np.cos(a) * s * .68, np.full(5, s * 1.36), np.sin(a) * s * .68], s * .17, GLOW, 0, tint=(.75, .75, .66) if k % 3 == 0 else np.array(TEAL) * .8, vary=0)


def mushroom_group(level):
    m = Model('grzyby_0', level)
    mushrooms(m, [(0, 0, 0), (.3, 0, .1), (-.17, 0, .26), (.12, 0, -.28), (-.3, 0, -.08)], .17)
    m.data.update(radius=.3, height=.2, small=True)
    return m


def boulder(variant):
    def build(level):
        m = Model(f'glaz_{variant}', level)
        size = [(1.5, 1.05, 1.25), (1.0, .72, .86), (.55, .4, .5), (2.1, 1.35, 1.7)][variant]
        m.rock((0, size[1] * .28, 0), size, 40 + variant, ROCK, 1., 14 if variant != 2 else 9, moss=.3)
        if variant in (0, 3):
            m.rock((size[0] * .55, .1, size[2] * .3), np.array(size) * .45, 50 + variant, ROCK, .95, 8, moss=.3)
        m.data.update(radius=size[0] * .6, height=size[1], trunk=max(size[0], size[2]) * .47, small=variant == 2)
        return m
    return build


def pebbles(level):
    m = Model('kamyki_0', level)
    for k in range(9):
        a, d = m.r.uniform(0, 7), m.r.uniform(.05, .6)
        s = m.r.uniform(.1, .3)
        m.rock((d * np.cos(a), s * .15, d * np.sin(a)), (s, s * .6, s * .85), 300 + k, ROCK, m.r.uniform(.85, 1.15), 4, moss=.05)
    m.data.update(radius=.7, height=.2, small=True)
    return m


SMALL = dict(paproc_0=fern, pokrzywa_0=nettle, pnacze_0=vine, pniak_0=stump, klody_0=log, grzyby_0=mushroom_group, kamyki_0=pebbles, **{f'glaz_{k}': boulder(k) for k in range(4)})


def names():
    return [f'{n}_{v}' for n, s in SPECIES.items() for v in range(s.get('variants', 1))] + list(SMALL)


def export(out, key):
    info = []
    for level in range(3):
        if key in SMALL:
            m = SMALL[key](level)
        else:
            n, v = key.rsplit('_', 1)
            m = tree(n, int(v), level)
        m.shade(ground=0)
        m.export(out / f'{key}_LOD{level}.glb')
        info.append(m.triangles)
        if level == 0:
            (out / f'{key}.json').write_text(json.dumps(dict(m.data, anchors=m.anchors, solids=m.solids, floors=m.floors), separators=(',', ':'), ensure_ascii=False), 'utf8')
    print(key, info, [round((out / f'{key}_LOD{k}.glb').stat().st_size / 1e6, 2) for k in range(3)], flush=True)


if __name__ == '__main__':
    build_ambient()
    wanted = sys.argv[2:] or names()
    for key in names():
        if any(key.startswith(w) for w in wanted):
            export(Path(sys.argv[1]), key)
