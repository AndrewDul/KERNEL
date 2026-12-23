"""Rozmieszczenie obiektów wsi: spis świata, kolizje i pliki sektorów.

    py -3.11 tools/village/world.py <katalog roboczy> <public/assets/village>

Modele w <katalog roboczy>/modele muszą już istnieć.
"""
import gzip
import json
import shutil
import sys
from pathlib import Path

import numpy as np

import cv2

import pack
from mesh import value_noise
from plan import (BRIDGE, BUILDINGS, CABINET, CELLAR, FRONT_YAW, HALF, LINDEN, PATHS, PIER, SECTOR, SHORE, STREAM, WATER, WELL, WORLD, lot, world,
                  x_at)
from terrain import CELL, footprint, garden_beds


class Ground:
    def __init__(self, work):
        self.data = np.load(work / 'teren.npz')
        self.h = self.data['height']

    def y(self, x, z):
        a, b = (np.asarray(x) + WORLD) / CELL, (np.asarray(z) + WORLD) / CELL
        i, k = np.floor(a).astype(int), np.floor(b).astype(int)
        i, k = np.clip(i, 0, self.h.shape[1] - 2), np.clip(k, 0, self.h.shape[0] - 2)
        fx, fz = a - i, b - k
        h = self.h
        return (h[k, i] * (1 - fx) + h[k, i + 1] * fx) * (1 - fz) + (h[k + 1, i] * (1 - fx) + h[k + 1, i + 1] * fx) * fz


def sector(x, z):
    return f'{int((x + HALF) // SECTOR)}_{int((z + HALF) // SECTOR)}'


def turn(x, z, yaw):
    a = np.radians(yaw)
    return x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)


class Collisions:
    def __init__(self):
        self.floors, self.solids, self.circles = [], [], []

    def add(self, model, x, y, z, yaw):
        """Przenosi bryły i podłogi modelu do układu świata."""
        for b in model.get('solids', []):
            dx, dz = turn(b['x'], b['z'], yaw)
            self.solids.append(dict(b, x=x + dx, z=z + dz, y0=b['y0'] + y, y1=b['y1'] + y, yaw=b['yaw'] + yaw))
        for f in model.get('floors', []):
            dx, dz = turn(f['x'], f['z'], yaw)
            self.floors.append(dict(f, x=x + dx, z=z + dz, y=f['y'] + y, yaw=f.get('yaw', 0) + yaw))


def buildings(work, ground, hits):
    out = []
    for key, b in BUILDINGS.items():
        file = work / 'modele' / f'dom_{key}.json'
        if not file.exists():
            continue
        m = json.loads(file.read_text('utf8'))
        x, z = (float(v) for v in world(b['srodek']))
        y = float(ground.y(x, z))
        yaw = FRONT_YAW[b['front']]
        hits.add(m, x, y, z, yaw)
        c = [turn(m['interior'][i], m['interior'][k], yaw) for i in (0, 2) for k in (1, 3)]
        area = [min(p[0] for p in c) + x, min(p[1] for p in c) + z, max(p[0] for p in c) + x, max(p[1] for p in c) + z]
        spots, doors = [], []
        for a in m['anchors']:
            dx, dz = turn(a['at'][0], a['at'][2], yaw)
            at = [round(x + dx, 3), round(y + a['at'][1], 3), round(z + dz, 3)]
            if a['kind'] == 'door':
                doors.append(dict(x=at[0], z=at[2]))
            spots.append(dict({k: v for k, v in a.items() if k not in ('at', 'yaw')}, at=at, yaw=round((a['yaw'] + yaw) % 360, 1)))
        w, d = b['rozmiar']
        out.append(dict(id=f'budynek-{key}', model=f'dom_{key}', sector=sector(x, z), x=x, y=round(y, 3), z=z, yaw=yaw, radius=round(float(np.hypot(w, d)) / 2 + 1, 2),
                        height=9, interior=[round(v, 3) for v in area], floor=round(y + m['floor'], 3), doors=doors, points=spots))
    return out


class Site:
    """Wspólna plansza: co gdzie leży i ile jest wolnego miejsca."""

    def __init__(self, work, ground, hits):
        d = ground.data
        self.g, self.hits = ground, hits
        self.splat, self.path, self.forest, self.stream, self.lake = (d[k] for k in ('splat', 'path', 'forest', 'stream', 'lake'))
        self.items, self.lights = {}, []
        self.taken = {}
        self.boxes = [(b['x'], b['z'], b['hx'], b['hz'], b['yaw']) for b in hits.solids]
        self.rects = []

    def at(self, field, x, z):
        i = np.clip(np.round((np.asarray(x) + WORLD) / FINE).astype(int), 0, field.shape[1] - 1)
        k = np.clip(np.round((np.asarray(z) + WORLD) / FINE).astype(int), 0, field.shape[0] - 1)
        return field[k, i]

    def put(self, model, x, z, yaw=0., scale=1., y=None, radius=0., sink=0.):
        """Stawia egzemplarz i zajmuje pod nim miejsce. Zwraca wysokość ziemi."""
        ground = float(self.g.y(x, z)) if y is None else y
        self.items.setdefault(model, []).append((x, ground - sink, z, np.radians(yaw), scale))
        if radius:
            self.taken.setdefault((int(x // 4), int(z // 4)), []).append((x, z, radius))
        info = info_of(model)
        for a in info.get('anchors', []):
            if a['kind'] in ('lamp', 'spot') or (a['kind'] == 'glow' and model in ('most', 'szafa')):
                dx, dz = turn(a['at'][0] * scale, a['at'][2] * scale, yaw)
                self.lights.append(dict(kind=a['kind'], at=[round(float(v), 3) for v in (x + dx, ground - sink + a['at'][1] * scale, z + dz)], yaw=round((a['yaw'] + yaw) % 360, 1)))
        self.hits.add(dict(solids=[dict(b, x=b['x'] * scale, z=b['z'] * scale, hx=b['hx'] * scale, hz=b['hz'] * scale) for b in info.get('solids', [])],
                           floors=info.get('floors', [])), x, ground, z, yaw)
        if info.get('trunk'):
            self.hits.circles.append(dict(x=x, z=z, r=info['trunk'] * scale, top=ground + info['height'] * scale - .3))
        return ground

    def gap(self, x, z):
        """Odległość do najbliższego zajętego miejsca."""
        best = 9.
        c, r = int(x // 4), int(z // 4)
        for i in range(c - 2, c + 3):
            for k in range(r - 2, r + 3):
                for a, b, rad in self.taken.get((i, k), ()):
                    best = min(best, np.hypot(a - x, b - z) - rad)
        return best

    def house(self, x, z):
        """Odległość do obrysu najbliższego budynku lub posesji."""
        x, z = np.asarray(x, float), np.asarray(z, float)
        best = np.full(x.shape, 99.)
        for x0, z0, x1, z1 in self.rects:
            dx = np.maximum(np.maximum(x0 - x, x - x1), 0)
            dz = np.maximum(np.maximum(z0 - z, z - z1), 0)
            best = np.minimum(best, np.hypot(dx, dz))
        return best


FINE = .25
MODELS = None
INFO = {}


def info_of(name):
    if name not in INFO:
        INFO[name] = json.loads((MODELS / f'{name}.json').read_text('utf8'))
    return INFO[name]


FENCES = {'E': 'plot_zerdzie', '01': 'plot_zerdzie', '02': 'plot_sztachety', '03': 'plot_sztachety', '04': 'plot_zerdzie', '05': 'plot_sztachety', '06': 'plot_zerdzie',
          '07': 'plot_zerdzie', '08': 'plot_zerdzie', '09': 'plot_sztachety', '10': 'plot_niski'}


def fences(s, out):
    """Płot wokół każdej posesji z prawdziwym wejściem na wprost drzwi."""
    gates = []
    for key, kind in FENCES.items():
        b = BUILDINGS[key]
        x0, z0, x1, z1 = lot(b)
        gate = world(b['furtka'])
        corners = [(x0, z0), (x1, z0), (x1, z1), (x0, z1)]
        for i in range(4):
            a, c = np.array(corners[i], float), np.array(corners[(i + 1) % 4], float)
            L = np.linalg.norm(c - a)
            d = (c - a) / L
            t = float((gate - a) @ d)
            spans = [(0, L)]
            if abs((gate - a) @ np.array([-d[1], d[0]])) < .6 and 0 < t < L:
                spans = [(0, t - GATE / 2), (t + GATE / 2, L)]
                yaw = {'S': 0, 'E': 90, 'N': 180, 'W': 270}[b['front']]
                y = float(s.g.y(*gate))
                gates.append(dict(id=f'furtka-{key}', x=float(gate[0]), y=round(y, 3), z=float(gate[1]), yaw=yaw, open=key != 'E', sector=sector(*gate)))
                for q in (-1, 1):
                    dx, dz = turn(q * GATE / 2, 0, yaw)
                    s.hits.solids.append(dict(x=float(gate[0] + dx), z=float(gate[1] + dz), y0=y, y1=y + 1.4, hx=.11, hz=.11, yaw=yaw, tag='post'))
            for u, v in spans:
                n = max(1, round((v - u) / 2))
                w = (v - u) / n
                for k in range(n):
                    p = a + d * (u + (k + .5) * w)
                    # Płot omija ścieżki i wodę.
                    if s.at(s.stream, *p) < 5.4:
                        continue
                    s.put(kind, *p, np.degrees(np.arctan2(-d[1], d[0])), w / 2, radius=.3)
        s.rects.append((x0, z0, x1, z1))
    return gates


GATE = 2.8


def lot_place(key, u, v):
    """Punkt posesji: u, v od −1 do 1 w układzie domu, gdzie v = 1 to front."""
    b = BUILDINGS[key]
    x0, z0, x1, z1 = lot(b)
    c = np.array([(x0 + x1) / 2, (z0 + z1) / 2])
    yaw = FRONT_YAW[b['front']]
    side = yaw % 180 == 90
    w, d = ((z1 - z0) / 2, (x1 - x0) / 2) if side else ((x1 - x0) / 2, (z1 - z0) / 2)
    dx, dz = turn(u * w, v * d, yaw)
    return float(c[0] + dx), float(c[1] + dz), yaw


def walls(s):
    """Kamienne murki na miedzach. Przerywają się przy każdej ścieżce."""
    for start, count, bend in (((-62, 44.5), 16, .035), ((44, 2), 9, -.05)):
        at, heading = np.array(start, float), 0. if bend > 0 else .5
        for _ in range(count):
            step = np.array([np.cos(heading), np.sin(heading)])
            middle = at + step
            if s.at(s.path, *middle) > 2.3 and s.house(*middle) > 2:
                s.put('murek', *middle, -np.degrees(heading), radius=1.1)
            at, heading = at + step * 1.96, heading + bend


def yards(s, r):
    """Znaki rozpoznawcze każdego domu z planu wsi."""
    def put(key, model, u, v, yaw=0, scale=1., radius=.6):
        x, z, front = lot_place(key, u, v)
        s.put(model, x, z, front + yaw, scale, radius=radius)
    put('01', 'kosz', -.46, .42, radius=.3), put('01', 'kosz', -.53, .5, 40, .9, .3), put('01', 'beczka', .86, .42), put('01', 'drewno', 0, -.9)
    put('02', 'grusza_0', .84, .74, radius=1.6), put('02', 'pompa', -.8, .76), put('02', 'beczka', .9, -.2)
    put('03', 'beczka', -.9, .3), put('03', 'drewno', .2, -.88)
    put('04', 'kosz', .72, .5, radius=.3), put('04', 'drewno', -.1, -.88), put('04', 'donica', -.32, .62, radius=.3), put('04', 'donica', .32, .62, radius=.3)
    put('05', 'tyczki', .8, .82), put('05', 'tyczki', -.82, .78), put('05', 'beczka', .5, .5)
    for u in (-.34, .34, -.62, .62):
        put('06', 'donica', u, .64, radius=.3)
    x, z, yaw = lot_place('06', 0, 0)
    for u in (-2.6, 2.6):
        # Słupki ganku stoją 5,6 m przed środkiem domu.
        dx, dz = turn(u, 5.68, yaw)
        s.put('pnacze_0', x + dx, z + dz, r.uniform(0, 360), y=float(s.g.y(x, z)) + .1)
    for u in (-.6, -.3, .0, .3):
        put('07', 'ul', u, -.88, 180)
    put('07', 'beczka', -.88, .5), put('07', 'donica', -.1, .72, radius=.3)
    put('08', 'drewno', -.42, -.5, 180), put('08', 'drewno', .1, -.5, 180), put('08', 'drewno', .52, -.5, 180)
    put('09', 'donica', -.24, .7, radius=.3), put('09', 'donica', .24, .7, radius=.3), put('09', 'beczka', -.88, -.3)
    put('10', 'brzoza_0', -.88, -.72, radius=1.2), put('10', 'brzoza_1', .84, -.8, radius=1.2), put('10', 'donica', .3, .68, radius=.3)
    put('E', 'brzoza_2', -.86, .74, radius=1.2), put('E', 'brzoza_3', .9, -.8, radius=1.2), put('E', 'brzoza_0', -.9, -.75, radius=1.2), put('E', 'beczka', .86, .3)
    for (u, v), model in {(8, 73.6): 'drewno', (8.6, 67.2): 'beczka', (149.6, 113.4): 'deski', (155.6, 114.8): 'deski', (143.2, 121.5): 'beczka', (85, 55.4): 'beczka',
                          (70.5, 66.6): 'donica', (83.5, 66.6): 'donica', (46.4, 74.6): 'donica', (46.4, 83.4): 'donica', (142, 60.5): 'donica', (142.2, 70.6): 'beczka'}.items():
        s.put(model, u - HALF, v - HALF, 90 if model == 'deski' and u > 150 else 0, radius=.6)


def centre(s):
    """Lipa z ławkami, studnia, szafa, ziemianka, latarnie, słupy i bocianie gniazdo."""
    s.put('lipa_wielka_0', *LINDEN, 20, radius=3)
    for k in range(6):
        a = np.radians(k * 60 + 15)
        s.put('lawka', LINDEN[0] + 3.7 * np.cos(a), LINDEN[1] + 3.7 * np.sin(a), 90 - np.degrees(a), radius=1.1)
    s.put('studnia', *WELL, 30, radius=1.8)
    s.put('szafa', *CABINET, 35, radius=1.6)
    s.put('ziemianka', *CELLAR, 0, radius=2.6, y=float(s.g.y(CELLAR[0], CELLAR[1] + .6)))
    s.put('most', *((BRIDGE[0] + BRIDGE[1]) / 2), 90, y=0.)
    s.put('pomost', *PIER[0], 90, y=0.)
    for u, v in ((48.5, 88.5), (60.5, 71.5), (72, 104.6), (86, 84), (109.5, 84.6), (128.6, 91.4), (162, 84.8), (44.8, 98), (36.8, 117.5), (77, 118.5), (144.6, 43)):
        s.put('latarnia', *free_spot(s, u - HALF, v - HALF), 45, radius=.5)
    s.put('gniazdo', 118 - HALF, 104 - HALF - 4, 0, radius=.6) if s.at(s.stream, 118 - HALF, 100 - HALF) > 6.5 else s.put('gniazdo', 108 - HALF, 99 - HALF, 0, radius=.6)
    line = [(12, 146), (16, 120), (12, 97), (18, 88), (14, 58), (38, 52), (64, 48), (92, 52), (108, 57)]
    spots = []
    for k, (u, v) in enumerate(line):
        x, z = free_spot(s, u - HALF, v - HALF)
        n = line[min(len(line) - 1, k + 1)]
        p = line[max(0, k - 1)]
        yaw = np.degrees(np.arctan2(n[0] - p[0], n[1] - p[1]))
        y = s.put('slup', x, z, yaw, radius=.5)
        spots.append((x, y, z, yaw))
    wires = []
    for a, b in zip(spots, spots[1:]):
        for side in (-.55, .55):
            e = []
            for x, y, z, yaw in (a, b):
                dx, dz = turn(side, 0, yaw)
                e.append([round(x + dx, 3), round(y + 5.52, 3), round(z + dz, 3)])
            wires.append(e)
    return wires


def free_spot(s, x, z):
    """Najbliższe miejsce obok ścieżki, domu i innych rzeczy."""
    for d in np.arange(0, 6, .4):
        for a in np.arange(0, 6.28, .5):
            p = x + d * np.cos(a), z + d * np.sin(a)
            if s.at(s.path, *p) > 1.7 and s.house(*p) > .6 and s.gap(*p) > .8 and s.at(s.stream, *p) > 6.6:
                return p
    return x, z


def trees(s, r):
    """Las, sad, aleja brzóz i pojedyncze drzewa. Drogi i wejścia zostają wolne."""
    def ok(x, z, space, path=2.2, house=2.6):
        return s.at(s.path, x, z) > path and s.at(s.stream, x, z) > 6.6 and s.at(s.lake, x, z) < -4.5 and s.house(x, z) > house and s.gap(x, z) > space

    def pick(mix):
        n = [m for m, w in mix]
        w = np.array([w for m, w in mix], float)
        return n[r.choice(len(n), p=w / w.sum())]

    def plant(name, x, z, scale=None, radius=None):
        k = r.uniform(.86, 1.16) if scale is None else scale
        s.put(name, x, z, r.uniform(0, 360), k, radius=radius if radius is not None else 1.)
    # Sad z planu: rzędy co 6 na 7 m.
    for u in range(4, 47, 6):
        for v in range(19, 48, 7):
            x, z = u - HALF + r.normal(0, .35), v - HALF + r.normal(0, .35)
            if ok(x, z, 2, 1.8, 1.7) and np.hypot(u - 12, v - 24) > 7:
                plant(f'jablon_{r.integers(3)}', x, z, radius=1.5)
    # Wierzby i olchy nad wodą.
    for u, v, name in ((108.5, 100, 'wierzba_0'), (110, 126, 'wierzba_1'), (131, 107, 'olcha_0'), (128.5, 140, 'wierzba_0'), (107, 150, 'olcha_1'), (158, 57, 'wierzba_1'), (157.5, 101, 'olcha_0'), (126, 168, 'olcha_1'),
                       (110.5, 76, 'olcha_0'), (129.6, 46, 'olcha_1'), (154.5, 135, 'wierzba_0'), (160, 152, 'olcha_0'), (109, 172, 'wierzba_1')):
        x, z = u - HALF, v - HALF
        if s.at(s.path, x, z) > 1.6 and s.house(x, z) > 1.5 and s.at(s.stream, x, z) > 5.6:
            plant(name, x, z, radius=2)
    # Drzewa między domami, z dala od głównych dróg, żeby nie zasłaniały placu.
    for u, v, name in ((8, 60, 'lipa_0'), (20, 56, 'dab_0'), (46, 60, 'jablon_1'), (52, 112, 'jablon_2'), (12, 82, 'dab_1'), (112, 44, 'brzoza_1'), (113.5, 39, 'brzoza_2'), (126, 37, 'brzoza_3'), (129, 33, 'brzoza_0'),
                       (131, 29, 'brzoza_1'), (152.5, 31, 'brzoza_2'), (153, 37, 'brzoza_0'), (133, 23, 'brzoza_3'), (146, 21.5, 'brzoza_1'), (69, 34, 'lipa_1'), (113, 58, 'brzoza_0'), (8, 118, 'lipa_1'), (48, 141, 'dab_2'),
                       (79, 137, 'lipa_0'), (110, 138, 'brzoza_2'), (142, 96, 'jablon_0'), (146, 104, 'lipa_1'), (138, 112, 'brzoza_1'), (133, 126, 'dab_0'), (142, 131, 'brzoza_3'), (12, 168, 'dab_0'), (52, 160, 'brzoza_1'),
                       (55, 163, 'brzoza_3'), (106, 160, 'dab_1'), (80, 172, 'lipa_0'), (146, 150, 'dab_2'), (134, 158, 'brzoza_0'), (137, 161, 'brzoza_2'), (30, 172, 'brzoza_0'), (150, 170, 'lipa_1'), (102, 90.5, 'jablon_1')):
        x, z = u - HALF, v - HALF
        if ok(x, z, 1.2, 1.7, .9):
            plant(name, x, z, radius=1.8)
    # Las: gęsty mieszany drzewostan z podszytem. Poza wsią zajmuje cały pas krajobrazu.
    woods = [('sosna_0', 3), ('sosna_1', 3), ('sosna_2', 3), ('swierk_0', 2.4), ('swierk_1', 2.4), ('swierk_2', 2.4), ('dab_0', 1), ('dab_1', 1), ('brzoza_0', 1.2), ('brzoza_2', 1.2), ('olcha_0', .6)]
    under = [('leszczyna_0', 2), ('leszczyna_1', 2), ('malina_0', 2.2), ('bez_0', .8), ('paproc_0', 13), ('pniak_0', .6), ('klody_0', .5), ('grzyby_0', 2.4), ('glaz_1', .7), ('glaz_2', 1), ('kamyki_0', 1)]
    n = 52000
    x, z = r.uniform(-158, 158, n), r.uniform(-158, 158, n)
    f, p, st, la = s.at(s.forest, x, z), s.at(s.path, x, z), s.at(s.stream, x, z), s.at(s.lake, x, z)
    ring = (np.abs(x) > 98) | (np.abs(z) > 98)
    # Lasek na południu i kępy za polami zamykają widok.
    south = np.clip((z - 100 + 9 * np.sin(x * .09)) / 14, 0, 1) * (x < 60)
    west = np.clip((-x - 128 + 8 * np.sin(z * .08)) / 14, 0, 1)
    f = np.maximum(f, np.maximum(south, west) * ring * .9)
    house = s.house(x, z)
    glade = np.hypot(x - (72 - HALF), z - (6 - HALF)) < 6.5
    count = 0
    for i in np.flatnonzero((f > .25) & (st > 6.6) & (la < -5) & (house > 3) & ~glade):
        if r.random() < .34:
            if p[i] > 2.4 and count < 1500 and s.gap(x[i], z[i]) > (2.2 if not ring[i] else 2.7) and r.random() < f[i]:
                plant(pick(woods), x[i], z[i], radius=1.0)
                count += 1
        elif p[i] > 1.5 and s.gap(x[i], z[i]) > .55 and not (ring[i] and r.random() < .7):
            plant(pick(under), x[i], z[i], radius=.55)
    # Skraj łąk: krzewy, głazy i pokrzywy.
    edge = [('leszczyna_0', 1), ('leszczyna_1', 1), ('bez_0', 1.6), ('bez_1', 1.6), ('malina_0', 1.2), ('glaz_0', .7), ('glaz_1', 1.2), ('glaz_2', 1.6), ('pokrzywa_0', 2.4), ('paproc_0', .8), ('kamyki_0', 1)]
    n = 5200
    x, z = r.uniform(-150, 150, n), r.uniform(-150, 150, n)
    wild = 1 - np.exp(-(((x + 24) / 40) ** 2 + ((z + 2) / 34) ** 2) ** 2)
    for i in range(n):
        if r.random() < (.18 + wild[i] * .6) and ok(x[i], z[i], 1., 2.0, 1.2) and s.at(s.splat[..., 6], x[i], z[i]) < 30:
            plant(pick(edge), x[i], z[i], radius=.9)
    # Krzewy i głazy tuż za płotami i przy ścianach.
    for x0, z0, x1, z1 in s.rects:
        for _ in range(16):
            t = r.uniform(0, 4)
            q = t % 1
            a = [(x0 + (x1 - x0) * q, z0 - 1.1), (x1 + 1.1, z0 + (z1 - z0) * q), (x0 + (x1 - x0) * q, z1 + 1.1), (x0 - 1.1, z0 + (z1 - z0) * q)][int(t)]
            if ok(*a, .8, 1.9, .7):
                plant(pick([('bez_0', 1), ('bez_1', 1), ('leszczyna_1', .6), ('malina_0', 1), ('pokrzywa_0', 1), ('glaz_2', .8)]), *a, scale=r.uniform(.6, .85), radius=.9)
    # Kamienie w nurcie i na brzegach.
    for t in np.linspace(0, len(STREAM) - 1.001, 620):
        i = int(t)
        c = STREAM[i] + (STREAM[i + 1] - STREAM[i]) * (t - i)
        d = STREAM[i + 1] - STREAM[i]
        nrm = np.array([-d[1], d[0]]) / max(1e-9, np.linalg.norm(d))
        side = r.choice([-1, 1])
        off = r.uniform(3.7, 5.6) if r.random() < .84 else r.uniform(0, 3.4)
        a = c + nrm * side * off
        if min(np.hypot(*(a - BRIDGE[0])), np.hypot(*(a - BRIDGE[1]))) < 3.4:
            continue
        if abs(a[0] - (134 - 9.1 - HALF)) < 2.2 and abs(a[1] - (69.5 - HALF)) < 4.2 or s.house(*a) < .3 or s.gap(*a) < .15:
            continue
        name = pick([('glaz_0', 1.3), ('glaz_1', 2.4), ('glaz_2', 3), ('kamyki_0', 1.4), ('glaz_3', .5)])
        plant(name, *a, scale=r.uniform(.7, 1.15), radius=.6)
    for z0 in np.arange(-150, 150, 3.1):
        x0 = x_at(SHORE, z0) + r.uniform(-1.4, 3)
        if abs(z0 - PIER[0][1]) > 4 and r.random() < .55 and s.gap(x0, z0) > .5:
            plant(pick([('glaz_0', 1), ('glaz_1', 1.6), ('glaz_2', 2), ('kamyki_0', 2), ('glaz_3', .5)]), x0, z0, scale=r.uniform(.7, 1.1), radius=.7)


def flora(s, r, c, k):
    """Trawy i kwiaty jednego sektora: położenia i wygląd każdej kępy."""
    ox, oz = c * SECTOR - HALF, k * SECTOR - HALF
    inner = 0 <= c < 3 and 0 <= k < 3
    out = {}

    def scatter(name, density, chance, scale=(.8, 1.2), y=None):
        """Równomierny rozrzut na siatce z losowym przesunięciem. `chance` to funkcja (x, z)."""
        step = 1 / np.sqrt(density)
        n = int(SECTOR / step)
        a = (np.arange(n) + .5) * SECTOR / n
        x, z = np.meshgrid(a, a)
        x, z = (ox + x + r.uniform(-.5, .5, x.shape) * step).ravel(), (oz + z + r.uniform(-.5, .5, z.shape) * step).ravel()
        keep = r.random(len(x)) < chance(x, z)
        x, z = x[keep], z[keep]
        add(name, x, z, s.g.y(x, z) if y is None else np.full(len(x), y), r.uniform(*scale, len(x)))

    def add(name, x, z, y, scale, yaw=None):
        m = len(x)
        if m:
            look = np.c_[r.random(m) if yaw is None else (np.asarray(yaw) / 360) % 1, r.random(m), r.random(m), r.random(m)]
            out.setdefault(name, []).append((np.c_[x, y, z, np.broadcast_to(scale, m)], look))
    layer = lambda i: lambda x, z: s.at(s.splat[..., i], x, z) / 255.
    grass, meadow, path, mud, sand, litter, soil, cobble = (layer(i) for i in range(8))
    level = lambda x, z: s.g.y(x, z) - WATER

    def drift(x, z, wave, seed):
        q = np.stack([x / wave + seed * 7.3, z / wave - seed * 3.1, np.full(len(x), seed * 1.7)], 1)
        return value_noise(q, seed)

    def free(x, z):
        """Bez ścian, podłóg i przedmiotów."""
        return s.at(s.taken_map, x, z) == 0
    far = 1. if inner else .62
    path_gap = lambda x, z: s.at(s.path, x, z)

    def rest(x, z):
        """Miejsca odpoczynku dla oczu: polany z niską trawą, pobocza ścieżek i wejścia do domów."""
        glade = np.clip((drift(x, z, 13, 41) - .4) * 7, 0, 1)
        return glade * np.clip((path_gap(x, z) - 1.5) / 1.6, .06, 1) * np.clip((s.house(x, z) - .8) / 2.4, .1, 1)
    land = lambda x, z: (level(x, z) > .16) * free(x, z)
    scatter('trawa', 10.5 * far, lambda x, z: land(x, z) * np.clip(grass(x, z) * 1.15 + meadow(x, z) * .8 + litter(x, z) * .12, 0, 1), (.8, 1.35))
    scatter('trawa_wysoka', 3.6 * far, lambda x, z: land(x, z) * np.clip(meadow(x, z) * 1.1 - .12, 0, 1) * np.clip(drift(x, z, 5, 3) * 2.2 - .35, 0, 1) * (.12 + .88 * rest(x, z)), (.6, 1.1))
    scatter('trawa_klosy', 1.3 * far, lambda x, z: land(x, z) * meadow(x, z) * np.clip(drift(x, z, 7, 4) * 3 - 1.2, 0, 1) * rest(x, z), (.75, 1.2))
    # Wyższe kępy przy ścianach, płotach i kamieniach.
    scatter('trawa_wysoka', 2.5 * far, lambda x, z: land(x, z) * (grass(x, z) > .5) * (s.at(s.near_map, x, z) > 0) * .8, (.45, .75))
    green = lambda x, z: np.clip(grass(x, z) + meadow(x, z), 0, 1) * land(x, z)
    scatter('koniczyna', 1.6 * far, lambda x, z: green(x, z) * np.clip(drift(x, z, 4.5, 5) * 4 - 2.2, 0, 1), (.8, 1.3))
    for i, (name, density, wave, cut, wild) in enumerate((('stokrotka', 1.7, 6, 2.2, .3), ('jaskier', 2.6, 7, 2.1, .3), ('mak', 2.6, 8, 2.35, .7), ('chaber', 2.4, 7, 2.3, .7), ('dzwonek', 1.1, 6, 2.4, .75))):
        scatter(name, density * 1.35 * far, lambda x, z, i=i, wave=wave, cut=cut, wild=wild: green(x, z) * rest(x, z) * np.clip(drift(x, z, wave * .62, 11 + i) * 9 - cut * 2.3, 0, 1) * np.clip(meadow(x, z) + 1 - wild, 0, 1), (.8, 1.2))
    # Pole pszenicy z makami i chabrami na miedzy.
    wheat = lambda x, z: (soil(x, z) > .5) * (((x > -94.2) & (x < -83.2) & (z > 2.8) & (z < 31.2)) | (x < -99)) * free(x, z)
    scatter('pszenica', 6.2 if inner else 4.4, wheat, (.92, 1.14))
    scatter('mak', .5, lambda x, z: wheat(x, z) * .5, (1.4, 1.8)), scatter('chaber', .5, lambda x, z: wheat(x, z) * .5, (1.4, 1.8))
    # Trzcina na płyciźnie i grążele dalej od brzegu.
    lake = lambda x, z: s.at(s.lake, x, z)
    calm = lambda x, z: (np.hypot(x - PIER[0][0], (z - PIER[0][1]) * 1.) > 6) * (np.abs(z - PIER[0][1]) > 3.6)
    scatter('trzcina', 3.2, lambda x, z: (np.abs(level(x, z) + .16) < .34) * (lake(x, z) > -7) * calm(x, z) * np.clip(drift(x, z, 8, 21) * 5 - 1.4, 0, 1), (.75, 1.15))
    bank = lambda x, z: (np.abs(s.at(s.stream, x, z) - 4.5) < 1.1) * (np.hypot(x - 23, z + 8) > 9.5) * (np.hypot(x - 28.9, z + 26.5) > 5)
    scatter('trzcina', 3.6, lambda x, z: bank(x, z) * (np.abs(level(x, z)) < .42) * np.clip(drift(x, z, 5, 22) * 5 - 1.1, 0, 1), (.5, .85))
    scatter('trawa_wysoka', 5, lambda x, z: bank(x, z) * (level(x, z) > .04) * free(x, z) * .85, (.7, 1.15))
    scatter('grazel', .5, lambda x, z: (level(x, z) < -.3) * (level(x, z) > -1.5) * (lake(x, z) > 0) * calm(x, z) * np.clip(drift(x, z, 9, 23) * 5 - 2.1, 0, 1), (.8, 1.4), WATER + .02)
    # Ogrody.
    for q in s.beds:
        for name, x, z, scale in q:
            if ox <= x < ox + SECTOR and oz <= z < oz + SECTOR:
                add(name, np.array([x]), np.array([z]), s.g.y(np.array([x]), np.array([z])), scale)
    for name, x, y, z, yaw, scale in s.pots:
        if ox <= x < ox + SECTOR and oz <= z < oz + SECTOR:
            add(name, np.array([x]), np.array([z]), np.array([y]), scale, [yaw])
    # Światłowody w trawie mają osobny ciąg losowy, więc nie przesuwają innych roślin.
    r = np.random.default_rng(6400 + c * 10 + k)
    scatter('swiatlowod', .2 * far, lambda x, z: green(x, z) * np.clip(drift(x, z, 6, 31) * 2.4 - .6, .06, 1), (.8, 1.25))
    return {n: (np.vstack([p for p, _ in v]), np.vstack([l for _, l in v])) for n, v in out.items()}


def gardens(s, r, plans):
    """Rabaty przy ścianach, grządki, skrzynki z pelargoniami i donice."""
    s.beds, s.pots = [[]], []
    bed = s.beds[0]
    for key, b in BUILDINGS.items():
        if key in ('B', 'C'):
            continue
        plan = next((p for p in plans if p['id'] == f'budynek-{key}'), None)
        if plan is None:
            continue
        for a in plan['points']:
            x, y, z = a['at']
            if a['kind'] == 'flowerbox':
                w = a['width']
                n = max(2, round(w / .27))
                c, d = np.cos(np.radians(a['yaw'])), -np.sin(np.radians(a['yaw']))
                for k in range(n):
                    t = (k + .5) / n * w - w / 2
                    s.pots.append(('pelargonia', x + c * t, y - .02, z + d * t, r.uniform(0, 360), r.uniform(.72, .92)))
            if a['kind'] == 'wall' and a['side'] != 'back':
                # Malwy i rabaty wzdłuż ścian, z wolnym miejscem przed drzwiami i skrzynkami KERNELA.
                L = 4.4
                yaw = np.radians(a['yaw'])
                for t in np.arange(-L, L + .1, .52):
                    if a['side'] == 'front' and abs(t) < 3.1 or r.random() < .3:
                        continue
                    px, pz = x + np.cos(yaw) * t + np.sin(yaw) * .62, z - np.sin(yaw) * t + np.cos(yaw) * .62
                    if s.gap(px, pz) < .3 or s.at(s.path, px, pz) < 1.2:
                        continue
                    tall = .55 if key in ('03', 'G', 'S', 'M', '07') else .22
                    name = r.choice(['malwa', 'rabata', 'dzwonek', 'trawa_wysoka'], p=[tall, .85 - tall, .08, .07])
                    bed.append((str(name), px, pz, r.uniform(.8, 1.12)))
    for i, (x0, z0, x1, z1) in enumerate(garden_beds()):
        name, step = [('kapusta', .62), ('salata', .42), ('slonecznik', .8), ('kapusta', .62), ('rabata', .42)][i % 5]
        nx, nz = max(1, round((x1 - x0) / step)), max(1, round((z1 - z0) / step))
        for a in range(nx):
            for c in range(nz):
                bed.append((name, x0 + (a + .5) * (x1 - x0) / nx + r.normal(0, .03), z0 + (c + .5) * (z1 - z0) / nz + r.normal(0, .03), r.uniform(.8, 1.1)))
    for x, y, z, yaw, k in s.items.get('donica', []):
        s.pots.append(('pelargonia', x, y + .36, z, 0, 1.25))
        s.pots.append(('rabata', x, y + .3, z, 90, .8))


def system(s):
    """Znaki świata wewnątrz systemu: kamienie ścieżek z układów, pranie z okien, bele kabli i kursor na polu.

    Stoją na końcu i mają własny ciąg losowy, więc reszta wsi zostaje na swoich miejscach."""
    r = np.random.default_rng(64)
    laid = {}
    for line in PATHS:
        L = np.r_[0, np.linalg.norm(np.diff(line, axis=0), axis=1).cumsum()]
        for row, t in enumerate(np.arange(.4, L[-1], .66)):
            c = np.array([np.interp(t, L, line[:, k]) for k in (0, 1)])
            if np.abs(c).max() > 112:
                continue
            d = np.array([np.interp(t + .8, L, line[:, k]) - np.interp(t - .8, L, line[:, k]) for k in (0, 1)])
            d = d / max(1e-6, np.linalg.norm(d))
            side = np.array([-d[1], d[0]])
            yaw = np.degrees(np.arctan2(-side[1], side[0]))
            for k in (-1, 0, 1):
                p = c + side * (k * .78 + (.18 if row % 2 else -.18) + r.normal(0, .025)) + d * r.normal(0, .03)
                a, b = int(p[0] // .7), int(p[1] // .7)
                if any(np.hypot(*(p - q)) < .68 for i in (-1, 0, 1) for j in (-1, 0, 1) for q in laid.get((a + i, b + j), ())):
                    continue
                if s.at(s.taken_map, *p) or s.at(s.stream, *p) < 5.2 or s.house(*p) < .25 or s.at(s.splat[..., 2], *p) < 90 or s.g.y(*p) < WATER + .2 or r.random() < .05:
                    continue
                laid.setdefault((a, b), []).append(p)
                # Każdy kamień jest inaczej wgnieciony w ziemię i lekko przekręcony.
                worn = np.random.default_rng(int(abs(p[0]) * 977 + abs(p[1]) * 7919))
                s.put(f'godnik_{r.choice(5, p=[.3, .12, .2, .2, .18])}', *p, yaw + r.normal(0, 2.5) + worn.normal(0, 3), sink=worn.uniform(.004, .04))
    for key, u, v, yaw in (('02', .1, -.86, 0), ('08', -.1, .82, 0), ('05', .0, .84, 0), ('01', .55, .72, 0)):
        x, z, front = lot_place(key, u, v)
        best = None
        for d in np.arange(0, 5, .4):
            for a in np.arange(0, 6.28, .5):
                p = np.array([x + d * np.cos(a), z + d * np.sin(a)])
                e = np.array(turn(1, 0, front + yaw))
                line = [p + e * q for q in (-2.2, -1.1, 0, 1.1, 2.2)]
                if best is None and min(s.gap(*q) for q in line) > .45 and min(s.at(s.path, *q) for q in line) > 1.9 and not any(s.at(s.taken_map, *q) for q in line) and min(float(s.house(*q)) for q in line) > .9:
                    best = p
        if best is not None:
            s.put('pranie', *best, front + yaw, radius=1.5)
    for x, z, yaw in ((-84.8, 11.5, 20), (-81.4, 24.5, 75), (-80.2, 26.2, 10), (-88.5, -.2, 50)):
        if s.at(s.path, x, z) > 2 and s.gap(x, z) > .3:
            s.put('bela', x, z, yaw, radius=.8)
    s.put('kursor', -87.4, 17.5, 45, radius=.5)


def maps(s):
    """Rastry 25 cm: miejsca zajęte przez przedmioty i ich najbliższe otoczenie."""
    size = s.path.shape
    taken, near = np.zeros(size, 'u1'), np.zeros(size, 'u1')
    q = lambda v: int(round((v + WORLD) / FINE * 16))
    for b in s.hits.solids:
        if b['y0'] > float(s.g.y(b['x'], b['z'])) + .9:
            continue
        a = np.radians(b['yaw'])
        for img, grow in ((taken, .04), (near, .5)):
            pts = [(b['x'] + (u * (b['hx'] + grow)) * np.cos(a) + v * (b['hz'] + grow) * np.sin(a), b['z'] - u * (b['hx'] + grow) * np.sin(a) + v * (b['hz'] + grow) * np.cos(a)) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            cv2.fillPoly(img, [np.array([[q(x), q(z)] for x, z in pts])], 1, cv2.LINE_8, 4)
    for f in s.hits.floors:
        a = np.radians(f['yaw'])
        pts = [(f['x'] + u * f['hx'] * np.cos(a) + v * f['hz'] * np.sin(a), f['z'] - u * f['hx'] * np.sin(a) + v * f['hz'] * np.cos(a)) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        cv2.fillPoly(taken, [np.array([[q(x), q(z)] for x, z in pts])], 1, cv2.LINE_8, 4)
    for c in s.hits.circles:
        cv2.circle(taken, (q(c['x']), q(c['z'])), int(c['r'] * .9 / FINE * 16), 1, -1, cv2.LINE_8, 4)
        cv2.circle(near, (q(c['x']), q(c['z'])), int((c['r'] + .45) / FINE * 16), 1, -1, cv2.LINE_8, 4)
    s.taken_map, s.near_map = taken, near


PATCH = 8


def boat_place(s):
    """Łódka stoi przy południowej burcie pomostu, dziobem w stronę jeziora."""
    x, z = float(PIER[0][0]) + 8.2, float(PIER[0][1]) + 3.0
    out = dict(id='lodka-mola', x=x, y=WATER, z=z, yaw=90, points=[])
    for a in info_of('lodka')['anchors']:
        dx, dz = turn(a['at'][0], a['at'][2], 90)
        if a['kind'].startswith('rope'):
            # Cumy sięgają pachołków na południowej krawędzi pomostu.
            cx, cz = turn(-1.32, 6.2 if a['kind'] == 'rope_stern' else 10.2, 90)
            out.setdefault('cumy', []).append([a['at'], [round(float(PIER[0][0]) + cx, 3), .5, round(float(PIER[0][1]) + cz, 3)]])
        out['points'].append(dict(kind=a['kind'], at=[round(x + dx, 3), round(WATER + a['at'][1], 3), round(z + dz, 3)]))
    return out


def shafts(s, r):
    """Smugi słońca między drzewami: miejsce na ziemi, długość i szerokość."""
    out = []
    for _ in range(9000):
        x, z = r.uniform(-94, 94), r.uniform(-95, -60)
        near = [t for n in s.items if n.startswith(('sosna', 'swierk', 'dab', 'brzoza')) for t in s.items[n] if np.hypot(t[0] - x, t[2] - z) < 6]
        if len(out) >= 46 or s.at(s.forest, x, z) < .5 or len(near) < 3 or min(np.hypot(t[0] - x, t[2] - z) for t in near) < 1.6:
            continue
        if all(np.hypot(x - a[0], z - a[2]) > 4.5 for a in out):
            out.append([round(x, 2), round(float(s.g.y(x, z)), 2), round(z, 2), round(r.uniform(7, 11), 2), round(r.uniform(.5, 1.5), 2)])
    return out


def sounds(s):
    """Strefy dźwięku na przyszłe nagrania: środek, promień i rodzaj."""
    zones = dict(mlyn=(124.9, 69.5, 16, 'koło'), most=(119, 88, 14, 'strumień'), strumien_polnoc=(112, 20, 22, 'strumień'), strumien_poludnie=(116, 150, 26, 'strumień'),
                 jezioro=(180, 88, 40, 'jezioro'), las=(72, 6, 34, 'las'), brzozy=(142, 22, 22, 'las'), plac=(66, 92, 20, 'plac'), pole=(8, 112, 20, 'łąka'), laka=(30, 160, 34, 'łąka'))
    return [dict(id=f'dzwiek-{k}', kind=v[3], x=round(v[0] - HALF, 2), z=round(v[1] - HALF, 2), radius=v[2]) for k, v in zones.items()]


def places(s):
    """Punkty fabularne i orientacyjne. Same miejsca, bez postaci i zdarzeń."""
    spots = dict(start=(23, 149.6), szafa=(CABINET[0] + HALF + 1.4, CABINET[1] + HALF + 1.6), most_zachod=(109.5, 88), most_wschod=(128.5, 88), lipa=(64, 95), studnia=(80, 101.5), dane=(WELL[0] + HALF, WELL[1] + HALF), pomost=(163.5, 88), wejscie_lodki=(172, 88.2), gospoda=(48, 79), sklep=(77, 68),
                 dom_echo=(142, 41), mlyn=(144, 65), las=(72, 8), pole=(16, 112), sad=(18, 30))
    return [dict(id=f'miejsce-{k}', x=round(float(v[0]) - HALF, 2), z=round(float(v[1]) - HALF, 2), y=round(float(s.g.y(v[0] - HALF, v[1] - HALF)), 3)) for k, v in spots.items()]


def publish(work, out):
    """Kopiuje modele do gry w postaci spakowanej."""
    target = out / 'modele'
    target.mkdir(parents=True, exist_ok=True)
    for f in (work / 'modele').glob('*.glb'):
        t = target / (f.name + '.gz')
        if not t.exists() or t.stat().st_mtime < f.stat().st_mtime:
            # Przerwane pakowanie nie może zostawić pustego modelu, więc plik podmienia się na końcu.
            part = t.with_suffix('.part')
            with open(part, 'wb') as raw, gzip.GzipFile('', 'wb', 9, raw, mtime=0) as g:
                g.write(f.read_bytes())
            part.replace(t)


def main(work, out):
    global MODELS
    MODELS = work / 'modele'
    r = np.random.default_rng(2412)
    ground, hits = Ground(work), Collisions()
    plans = buildings(work, ground, hits)
    s = Site(work, ground, hits)
    # Bryła bywa dłuższa niż prostokąt z planu, na przykład w gospodzie, więc liczy się suma obu.
    s.rects = []
    for key, b in BUILDINGS.items():
        a, i = footprint(b), next(p['interior'] for p in plans if p['id'] == f'budynek-{key}')
        s.rects.append((min(a[0], i[0] - .5), min(a[1], i[1] - .5), max(a[2], i[2] + .5), max(a[3], i[3] + .5)))
    gates = fences(s, out)
    yards(s, r)
    walls(s)
    wires = centre(s)
    trees(s, r)
    gardens(s, r, plans)
    maps(s)
    system(s)
    maps(s)
    boat = boat_place(s)
    models = {}
    for name in s.items:
        m = info_of(name)
        size = m.get('radius') or max([1.] + [np.hypot(b['x'], b['z']) + np.hypot(b['hx'], b['hz']) for b in m.get('solids', []) + m.get('floors', [])])
        models[name] = dict(radius=round(float(size), 2), height=m.get('height', 6.5 if name in ('slup', 'gniazdo') else 3 if name in ('latarnia', 'studnia') else 1.4))
        models[name].update({k: True for k in ('tree', 'small') if m.get(k)})
    for f in (out / 'sektory').glob('obiekty_*.dat'):
        f.unlink()
    total, count, tufts = 0, 0, 0
    arrays = {n: np.array(v, 'f4') for n, v in s.items.items()}
    for k in range(-1, 4):
        for c in range(-1, 4):
            x0, z0 = c * SECTOR - HALF, k * SECTOR - HALF
            own = {}
            for n, a in arrays.items():
                w = (a[:, 0] >= x0) & (a[:, 0] < x0 + SECTOR) & (a[:, 2] >= z0) & (a[:, 2] < z0 + SECTOR)
                if w.any():
                    own[n] = a[w]
                    count += int(w.sum())
            plants = flora(s, np.random.default_rng(900 + k * 10 + c), c, k)
            data_ = dict(own)
            for n, (p, look) in plants.items():
                # Kępy leżą pogrupowane w kwadraty 8 m, w każdym w losowej kolejności.
                patch = np.clip((p[:, 0] - x0) // PATCH, 0, 7).astype(int) + 8 * np.clip((p[:, 2] - z0) // PATCH, 0, 7).astype(int)
                order = np.lexsort((np.random.default_rng(1).random(len(p)), patch))
                p, look, patch = p[order], look[order], patch[order]
                q = np.empty((len(p), 4), '<u2')
                q[:, 0] = np.clip((p[:, 0] - x0) / SECTOR * 65535, 0, 65535)
                q[:, 1] = np.round((p[:, 1] + 10) * 1000)
                q[:, 2] = np.clip((p[:, 2] - z0) / SECTOR * 65535, 0, 65535)
                q[:, 3] = np.round(p[:, 3] * 1000)
                data_[f'{n}.miejsca'] = q
                data_[f'{n}.wyglad'] = np.round(look * 255).astype('u1')
                data_[f'{n}.pola'] = np.searchsorted(patch, np.arange(65)).astype('<u4')
                tufts += len(p)
            total += pack.save(out / 'sektory' / f'obiekty_{c}_{k}.dat', dict(id=f'{c}_{k}', x=x0, z=z0, models=list(own), plants=list(plants)), data_)
    mill = next(b for b in plans if b['id'] == 'budynek-M')
    wheel = info_of('dom_M')['wheel']
    dx, dz = turn(wheel['centre'][0], wheel['centre'][2], mill['yaw'])
    kolo = dict(x=round(mill['x'] + dx, 3), y=round(mill['y'] + wheel['centre'][1], 3), z=round(mill['z'] + dz, 3), yaw=mill['yaw'], radius=wheel['radius'], width=wheel['width'])
    data = dict(kolo=kolo, promienie=shafts(s, r), budynki=plans, modele=models, furtki=gates, przewody=wires, lampy=s.lights, lodka=boat, miejsca=places(s), dzwieki=sounds(s))
    print('przedmioty', count, 'kępy', tufts, 'MB', round(total / 1e6, 2))
    (work / 'kolizje.json').write_text(json.dumps(dict(floors=hits.floors, solids=hits.solids, circles=hits.circles)), 'utf8')
    (out / 'swiat.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), 'utf8')
    publish(work, out)
    print('budynki', len(data['budynki']), 'bryły', len(hits.solids), 'podłogi', len(hits.floors))


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
