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
#: `lobes` to liczba kłębów korony, a `puff` ich wielkość względem całości.
SPECIES = dict(
    lipa_wielka=dict(h=12.5, crown=(6.4, 4.3), base=3.1, trunk=.86, bark=OAK, cell=['blossom', 'linden', 'linden'], card=1.75, cards=980, lobes=17, puff=.36, limbs=13, roots=9, flare=2.1),
    lipa=dict(h=10, crown=(3.6, 3.7), base=2.5, trunk=.36, bark=OAK, cell=['linden', 'linden', 'blossom'], card=1.4, cards=430, lobes=11, puff=.42, limbs=9, variants=2),
    dab=dict(h=11, crown=(4.4, 3.4), base=2.9, trunk=.5, bark=OAK, cell=['oak'], card=1.5, cards=480, lobes=11, puff=.4, limbs=10, crook=.32, roots=6, variants=3),
    brzoza=dict(h=11.5, crown=(2.35, 4.3), base=3.2, trunk=.2, bark=BIRCH, cell=['birch'], card=1.15, cards=330, lobes=15, puff=.4, tall=.72, limbs=15, droop=.85, up=.75, variants=4),
    olcha=dict(h=9, crown=(2.4, 3.3), base=2.0, trunk=.22, bark=OAK, cell=['alder'], card=1.2, cards=330, lobes=12, puff=.42, limbs=12, up=.4, variants=2),
    wierzba=dict(h=8.6, crown=(4.0, 2.6), base=2.6, trunk=.52, bark=OAK, cell=['willow'], card=2.3, cards=330, lobes=11, puff=.42, limbs=12, weep=True, roots=6, variants=2),
    jablon=dict(h=4.6, crown=(2.3, 1.55), base=1.35, trunk=.19, bark=OAK, cell=['apple'], card=.92, cards=300, lobes=9, puff=.42, limbs=8, crook=.4, fruit=((.82, .12, .08), 46, .075), variants=3),
    grusza=dict(h=6.6, crown=(2.2, 2.4), base=1.7, trunk=.22, bark=OAK, cell=['pear'], card=1.0, cards=330, lobes=10, puff=.42, limbs=9, up=.5, fruit=((.8, .72, .24), 36, .07)),
    sosna=dict(h=14, crown=(2.7, 2.7), base=7.6, trunk=.27, bark=PINE, cell=['pine'], card=1.35, cards=330, lobes=11, puff=.42, flat=.62, limbs=11, whorl=True, variants=3),
    swierk=dict(h=13, crown=(2.7, 6), base=1.0, trunk=.23, bark=PINE, cell=['spruce'], card=1.5, cards=520, cone=True, variants=3),
    leszczyna=dict(h=2.5, crown=(1.35, 1.05), base=.2, trunk=.045, bark=OAK, cell=['hazel'], card=.8, cards=150, lobes=8, puff=.46, bush=7, variants=4),
    bez=dict(h=2.6, crown=(1.35, 1.1), base=.25, trunk=.05, bark=OAK, cell=['elder'], card=.8, cards=145, lobes=7, puff=.48, bush=6, variants=4),
    malina=dict(h=1.25, crown=(.85, .5), base=.1, trunk=.018, bark=OAK, cell=['raspberry'], card=.55, cards=85, lobes=6, puff=.5, bush=8, variants=3),
)
#: Żyły pnia według dawnej kory: dąb i lipa są brązowe, brzoza biała, a sosna miedziana.
STRANDS = {OAK: ['brown', 'black', 'brown', 'copper', 'brown', 'grey', 'brown', 'teal'], BIRCH: ['white', 'white', 'black', 'white', 'white', 'grey', 'white', 'teal'],
           PINE: ['copper', 'brown', 'amber', 'brown', 'copper', 'black', 'brown', 'red']}
TINTS = dict(olcha=(.95, 1.02, .9), brzoza=(.86, .95, .9), sosna=(1.05, 1.02, .9), swierk=(1.0, 1.02, .95), wierzba=(1.02, 1.03, .92))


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


#: Jaka część kęp zostaje w kolejnych wariantach. Te same progi ma leafShare w climate.ts.
SHARE = (1, .66, .4)


def grown(share):
    """O ile rosną pozostałe kępy, żeby korona zachowała krycie. Ten sam wzór ma shader."""
    return share ** -.42


def lobes_of(s, r, centre, radii):
    """Nieregularna korona z kłębów: każdy ma inną wielkość, a między nimi widać niebo i gałęzie."""
    n = s['lobes']
    bush = 'bush' in s
    # Korona jest niesymetryczna: jedna strona sięga dalej, druga jest niższa.
    heavy = r.uniform(0, 2 * np.pi)
    c, q = [centre + radii * [0, .1, 0]], [radii * [.5, .62, .5]]
    for k in range(n):
        t = (k + .5) / n
        y = (-.62 + 1.42 * t if not bush else -.8 + 1.45 * t) + r.normal(0, .07)
        a = k * 2.39996 + r.normal(0, .35)
        size = s['puff'] * r.uniform(.72, 1.22) * (1.1 - .3 * t)
        reach = (1 + .17 * np.cos(a - heavy) + r.normal(0, .07)) - size * .75
        flat = np.sqrt(max(.06, 1 - min(.97, abs(y)) ** 2.3))
        c.append(centre + radii * np.array([np.cos(a) * flat * reach, y * .8, np.sin(a) * flat * reach]))
        w = radii[0] * size
        q.append(np.array([w * r.uniform(.9, 1.15), w * s.get('flat', r.uniform(.78, .98)), w * r.uniform(.9, 1.15)]) * [1, s.get('tall', 1) ** -1, 1])
    c, q = np.array(c), np.array(q)
    if bush:
        # Dolne kłęby opierają się o ziemię, więc krzew wyrasta z trawy, a nie stoi na nóżce.
        c[1:3, 1] = q[1:3, 1] * .55
    return c, q


def crown_cards(m, s, r, blobs, centre, radii, name):
    """Kępy liści na powierzchni kłębów. Światło daje normalna kłębu i całej korony."""
    c, q = blobs
    n = s['cards']
    area = (q[:, 0] * q[:, 1]) ** .9
    area[0] *= .5
    many = int(n * 4)
    own = r.choice(len(c), many, p=area / area.sum())
    u = r.normal(size=(many, 3)) + [0, .22, 0]
    u = unit(u)
    skin = r.uniform(.72, 1.02, (many, 1))
    # Pojedyncze pędy wystają poza kłąb i łamią jego obrys.
    shoot = r.random(many) < .09
    skin[shoot] = r.uniform(1.06, 1.24, (int(shoot.sum()), 1))
    p = c[own] + u * q[own] * skin
    d = np.linalg.norm((p[:, None] - c[None]) / q[None], axis=2)
    d[np.arange(many), own] = 9
    near = d.min(1)
    # Wnętrze sąsiednich kłębów jest puste, bo nikt go nie zobaczy.
    keep = np.flatnonzero((near > .74) & (p[:, 1] > (.12 if 'bush' in s else s['base'] * .7)))[:n]
    p, u, own, near, shoot = p[keep], u[keep], own[keep], near[keep], shoot[keep]
    k = len(p)
    rel = (p - centre) / radii
    whole = unit(rel / radii + 1e-6)
    local = unit(u / q[own])
    crown = unit(local * .8 + whole * .5 + [0, .16, 0])
    # Szczeliny między kłębami, ich spód i wnętrze korony są w cieniu.
    gap = np.clip((near - .74) / .5, 0, 1)
    ao = np.clip((.42 + .58 * gap) * (.66 + .34 * np.clip(u[:, 1] + .55, 0, 1)) * (.7 + .3 * np.clip(np.linalg.norm(rel, axis=1), 0, 1)) + .1 * shoot, .2, 1)
    shade = r.uniform(.88, 1.12, len(c))[own]
    warm = r.uniform(-1, 1, len(c))[own]
    tone = np.array(TINTS.get(name, (1, 1, 1.)))
    tint = tone * (shade * (.93 + .1 * u[:, 1]) * r.uniform(.94, 1.06, k))[:, None] * (1 + warm[:, None] * np.array([.05, .012, -.03])) * (1 + shoot[:, None] * np.array([.09, .07, 0]))
    size = s['card'] * r.uniform(.78, 1.18, k) * np.where(shoot, .74, 1)
    cells = np.array([CELL[v] for v in s['cell']])[r.integers(0, len(s['cell']), k)]
    phase, rank = r.random(k), (r.permutation(k) + .5) / k
    if s.get('weep'):
        # Pole atlasu ma wierzchołki pędów na dole, więc kępa zwisa od góry.
        axis = unit(np.c_[-crown[:, 0] * .22, np.ones(k), -crown[:, 2] * .22] + r.normal(0, .07, (k, 3)))
        p = p - axis * size[:, None] * .3
        p[:, 1] = np.maximum(p[:, 1], size * .5 + .1)
        size = size * r.uniform(.85, 1.25, k)
        sway, aspect = .95, .8
    else:
        axis = unit(local * .85 + whole * .3 + r.normal(0, .34, (k, 3)) + [0, .28 - s.get('droop', 0) * 1.25, 0])
        sway, aspect = .5, 1.
    use = rank < SHARE[m.level]
    m.clusters(p[use], axis[use], size[use], cells[use], tint[use], ao[use], phase[use], sway, crown[use], rank[use], aspect, grown(SHARE[m.level]))


def surface(r, blobs, count, up=.1):
    """Losowe punkty na wierzchu kłębów, na owoce i diody."""
    c, q = blobs
    own = r.integers(1, len(c), count * 5)
    u = unit(r.normal(size=(count * 5, 3)) + [0, up, 0])
    p = c[own] + u * q[own] * 1.04
    d = np.linalg.norm((p[:, None] - c[None]) / q[None], axis=2)
    return p[d.min(1) > .99][:count]


def spruce(m, s, rl, rc, p, h, base, cw, grow):
    """Piętra gałęzi z płaskich kart. Świerk ma gałęzie jak talerze, więc karty leżą tak, jak rosną,
    a nie obracają się do kamery. Z góry widać kolejne spódnice i ostry stożek."""
    rows = int(26 * grow)
    parts = [[], []]
    for k in range(rows):
        t = (k + .5) / rows
        y = base + (h * .97 - base) * t
        # Co drugie piętro jest krótsze i ciemniejsze, więc spódnice odcinają się od siebie.
        long = k % 2 == 0
        reach = (cw * (1 - t) ** .84 + .12) * (1.06 if long else .86)
        n = max(4, round(14 - 8 * t))
        a = (np.arange(n) + rc.random()) / n * 2 * np.pi + rc.normal(0, .12, n)
        c = np.stack([np.cos(a), np.zeros(n), np.sin(a)], 1)
        L = reach * rc.uniform(.85, 1.12, n)
        # Gałęzie opadają łukiem, a końce unoszą się ku górze.
        up = unit(c + np.array([0, -.34 + .42 * t, 0]))
        size = np.maximum(.5, L * 1.02)
        crown = unit(c + np.array([0, .55, 0]))
        ax = np.c_[np.interp(np.full(n, y), p[:, 1], p[:, 0]), np.full(n, y), np.interp(np.full(n, y), p[:, 1], p[:, 2])]
        tone = np.array(TINTS['swierk']) * rc.uniform(.88, 1.12, (n, 1)) * (1.16 if long else .92)
        light = (.68 + .32 * t) * (1 if long else .82)
        flat = unit(np.array([0, 1, 0]) + rc.normal(0, .16, (n, 3)))
        hang = unit(np.cross(c, [0, 1, 0]) + np.array([0, .3, 0]) + rc.normal(0, .2, (n, 3)))
        parts[0].append((ax + c * .05, up, flat, size, tone, np.full(n, light), crown))
        # Druga warstwa zwisa pionowo i wypełnia gałąź od spodu.
        parts[1].append((ax + c * .1, up, hang, size * .9, tone * .86, np.full(n, light * .74), crown))
    for part, rows2, bend, aspect in ((parts[0], (2, 1, 1)[m.level], -.1, .72), (parts[1], 1, .05, .5)):
        o, up, out, size, tint, ao, crown = (np.concatenate([v[i] for v in part]) for i in range(7))
        k = len(o)
        # Karty na obrysie są widoczne pojedynczo, więc z daleka znika ich mniej niż liści.
        phase, rank = rc.random(k), ((rc.permutation(k) + .5) / k) ** 2.4
        use = rank < SHARE[m.level]
        m.cards(o[use], up[use], out[use], size[use], CELL['spruce'], tint[use], ao[use], phase[use], .4, crown[use], bend, aspect, rows2, rank[use])
    top = p[-1]
    m.cards(np.array([[top[0], h * .88, top[2]]] * 3), np.array([[0, 1, 0]] * 3), np.array([[1, 0, 0], [0, 0, 1], [.7, 0, .7]]), h * .13, CELL['spruce'], (1.05, 1.08, .95), 1., .5, .3, np.array([0, 1., 0]), 0, .6)


def tree(name, variant, level):
    s = dict(SPECIES[name])
    m = Model(f'{name}_{variant}', level, seed=hash_name(name) % 9999 + variant * 77)
    # Osobne ciągi losowe pnia, konarów i korony. Dzięki nim każdy wariant ma tę samą budowę.
    seed = hash_name(name) % 99999 + variant * 131
    r, rt, rc = (np.random.default_rng([seed, k]) for k in range(3))
    grow = 1 if 'variants' not in s else [1., .86, 1.1, .94][variant]
    h, base = s['h'] * grow, s['base'] * grow
    cw, ch = s['crown'][0] * grow * r.uniform(.94, 1.06), s['crown'][1] * grow
    centre = np.array([r.normal(0, .08) * cw, h - ch, r.normal(0, .08) * cw])
    radii = np.array([cw, ch, cw])
    if 'bush' in s:
        # Krzewy są szersze niż wyższe i wydłużone w jedną stronę.
        radii = radii * [r.uniform(.95, 1.25), 1, r.uniform(.78, 1.02)]
        blobs = lobes_of(s, rc, centre, radii)
        for k in range(s['bush']):
            a = k / s['bush'] * 2 * np.pi + r.normal(0, .3)
            foot = np.array([np.cos(a) * .1, -.05, np.sin(a) * .1])
            to = blobs[0][1 + k % s['lobes']] - foot
            limb(m, foot, to + [0, .3 * h, 0], np.linalg.norm(to) * 1.25, s['trunk'], s['trunk'] * .35, s['bark'], np.random.default_rng([seed, 9, k]), .1, .16, 5, 6)
        crown_cards(m, s, rc, blobs, centre, radii, name)
        if level < 2:
            m.boxes(surface(np.random.default_rng([seed, 5]), blobs, 8 if name != 'malina' else 5, .5), .035, GLOW, 0, tint=np.array(AMBER) * .72 + .1, vary=.15)
        return finish(m, s, name, h, max(cw, .4), solid=False)
    if s.get('cone'):
        p, rad = trunk(m, s, rt, h * .96, r.normal(0, .15, 2))
        spruce(m, s, r, rc, p, h, base, cw, grow)
        return finish(m, s, name, h, cw)
    blobs = lobes_of(s, rc, centre, radii)
    top = h - ch * (.55 if not s.get('whorl') else .3)
    p, rad = trunk(m, s, rt, top, r.normal(0, .035 * h * (1 + s.get('crook', 0)), 2))
    limbs = s['limbs']
    order = np.argsort(blobs[0][1:, 1]) + 1
    for k in range(limbs):
        own = np.random.default_rng([seed, 7, k])
        t = (k + .5) / limbs
        y = base + (top - base) * t ** .9
        i = np.clip(np.searchsorted(p[:, 1], y), 1, len(p) - 1)
        f = (y - p[i - 1, 1]) / max(1e-6, p[i, 1] - p[i - 1, 1])
        o = p[i - 1] + (p[i] - p[i - 1]) * f
        R = rad[i] * .62
        # Każdy konar prowadzi do swojego kłębu, więc gałęzie widać tam, gdzie korona ma prześwit.
        j = order[int(k * len(order) / limbs)]
        d = blobs[0][j] - o
        L = np.linalg.norm(d)
        up = s.get('up', .12) * .5
        q, _ = limb(m, o, d + np.array([0, L * up, 0]), L * 1.08, max(.025, R), max(.012, R * .28), s['bark'], own, up * .5, s.get('crook', .16) * .6, 7, 10)
        if level < 2 or R > .16:
            for w in range(4 if level == 0 else 2):
                e = np.random.default_rng([seed, 8, k, w])
                at = int(e.integers(2, 6))
                dv = unit(unit(q[at] - q[at - 1]) + unit(e.normal(size=3)) * .9 + np.array([0, .25, 0]))
                limb(m, q[at], dv, L * e.uniform(.3, .5), max(.016, R * .4), .008, s['bark'], e, .15, .2, 5, 6)
    crown_cards(m, s, rc, blobs, centre, radii, name)
    extra = np.random.default_rng([seed, 5])
    if level < 2:
        m.boxes(surface(extra, blobs, 9 if level == 0 else 6), .05 if level == 0 else .07, GLOW, 0, tint=np.array(TEAL) * .72 + .1, vary=.15)
    if 'fruit' in s and level < 2:
        colour, n, size = s['fruit']
        for q in surface(extra, blobs, n if level == 0 else n // 2, .0):
            if q[1] > .8:
                fruit_ball(m, q, size * (1 if level == 0 else 1.25), np.array(colour) * extra.uniform(.85, 1.15), name == 'grusza')
    return finish(m, s, name, h, cw)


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
