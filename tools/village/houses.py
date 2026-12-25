"""Budynki wsi. Każdy ma własną bryłę, dach, stolarkę, ganek i układ pokoi.

    py -3.11 tools/village/houses.py <public/assets/village/modele> [klucz ...]

Układ budynku: przód z drzwiami w stronę +Z, środek obrysu w początku, ziemia na Y = 0.
"""
import json
import sys
from pathlib import Path

import numpy as np

import digital
from kit import *
from kit import FLOOR, TOP, WALL
from mesh import *
from mesh import build_ambient
from plan import EXTRA, BUILDINGS as PLANNED, FRONT_YAW

#: Domy z planu i dobudowana pracownia.
BUILDINGS = {**PLANNED, **EXTRA}

SIDES = dict(front=0, right=90, back=180, left=-90)
GREEN, BLUE, RED, OCHRE, TEALP, PLUM = (.36, .56, .34), (.36, .6, .8), (.72, .26, .2), (.86, .62, .28), (.3, .58, .56), (.5, .36, .5)
SILVER = (.74, .72, .7)


#: Styl każdego domu w świecie wewnątrz systemu: mur z cyfr albo z płyt i rodzaj dachu.
LOOKS = {
    '01': dict(look='board', board='blue', roof='ram'),
    '02': dict(look='digits', stone='cream', roof='keys', keys='red', board='green'),
    '03': dict(look='digits', stone='brick', roof='keys', keys='dark', board='black', mortar=(1.0, .95, .88)),
    '04': dict(look='digits', stone='white', roof='chip', board='green'),
    '05': dict(look='board', board='green', roof='keys', keys='amber'),
    '06': dict(look='board', board='blue', roof='keys', keys='cream'),
    '07': dict(look='board', board='black', roof='keys', keys='red'),
    '08': dict(look='board', board='teal', roof='ram2'),
    '09': dict(look='digits', stone='stone', roof='cpu', board='green'),
    '10': dict(look='board', board='green', roof='chip'),
    'G': dict(look='digits', stone='honey', roof='keys', keys='red', board='green', lit=.26),
    'S': dict(look='digits', stone='brick', roof='cpu', board='green', mortar=(1.0, .95, .88)),
    'E': dict(look='digits', stone='white', roof='keys', keys='teal', board='teal'),
    'M': dict(look='board', board='green', roof='chip'),
    'A': dict(look='digits', stone='honey', roof='ram', board='green'),
    'B': dict(look='board', board='green', roof='ram2'),
    'C': dict(look='board', board='teal', roof='keys', keys='dark'),
    'W': dict(look='board', board='blue', roof='ram'),
}


class House:
    """Korpus domu: cztery mury, podłoga, sufit i dach."""

    def __init__(self, key, level, L, B, z=0., x=0., yaw=0, **spec):
        self.m = m = Model(f'dom_{key}', level)
        spec.update(LOOKS.get(key, {}))
        # Kamera patrzy z góry od strony +X i +Z świata.
        m.view = rot(0, -yaw, 0) @ np.full(3, 3 ** -.5)
        self.key, self.L, self.B, self.z, self.x, self.yaw, self.spec = key, L, B, z, x, yaw, spec
        self.x0, self.x1, self.z0, self.z1 = x - L / 2 + WALL, x + L / 2 - WALL, z - B / 2 + WALL, z + B / 2 - WALL
        m.data.update(interior=[self.x0, self.z0, self.x1, self.z1], floor=FLOOR, body=[x - L / 2, z - B / 2, x + L / 2, z + B / 2])
        m.floor((x, FLOOR, z), (L - WALL, B - WALL))

    def side(self, name):
        """Układ ściany i część modelu, do której należy: bliższa kamerze czy dalsza."""
        q = SIDES[name]
        o = dict(front=(self.x, 0, self.z + self.B / 2), back=(self.x, 0, self.z - self.B / 2),
                 right=(self.x + self.L / 2, 0, self.z), left=(self.x - self.L / 2, 0, self.z))[name]
        near = (self.yaw + q) % 360 in (0, 90)
        return o, q, 'near' if near else 'far'

    def wall(self, name, windows=(), doors=(), size=(1.15, 1.35), sill=1.02, **kw):
        """`windows` to położenia środków okien, `doors` drzwi zewnętrznych."""
        m, spec = self.m, dict(self.spec)
        extra = {k: kw.pop(k) for k in ('shutters', 'box', 'cross') if k in kw}
        spec.update(kw)
        o, q, part = self.side(name)
        L = self.L if name in ('front', 'back') else self.B
        wins = [w if isinstance(w, tuple) else (w, *size) for w in windows]
        holes = [(w[0], FLOOR + sill, w[1], w[2]) for w in wins] + [(d, FLOOR, DOOR_W, DOOR_H) for d in doors]
        with m.at(o, (0, q, 0)), m.on(part):
            wall(m, L, holes, spec, seed=q % 7 + len(self.key) + int(ord(self.key[-1])))
            for w in wins:
                window(m, w[0], FLOOR + sill, w[1], w[2], spec, **extra)
            for d in doors:
                doorway(m, d, spec, name='door')
                if self.key not in 'GSM':
                    lamp(m, d + 1.46, FLOOR + 2.1)
            m.anchor('wall', (0, 0, 0), side=name)

    def frame(self, name):
        """Układ lica wybranej ściany do dokładania elementów."""
        o, q, part = self.side(name)
        return self.m.at(o, (0, q, 0)), self.m.on(part)

    def rooms(self, floors, walls=(), names=()):
        """`floors`: (x0, x1, z0, z1, rodzaj, barwa) w układzie domu. `walls`: (p0, p1, [przejścia])."""
        m = self.m
        with m.on('far'):
            for i, f in enumerate(floors):
                interior_floor(m, *f[:4], f[4], tint=f[5] if len(f) > 5 else WARM)
                m.anchor('room', ((f[0] + f[1]) / 2, FLOOR, (f[2] + f[3]) / 2), name=names[i] if i < len(names) else f'pokój {i + 1}',
                         size=[round(f[1] - f[0], 2), round(f[3] - f[2], 2)])
            for p0, p1, doors in walls:
                partition(m, p0, p1, doors, self.spec)
        with m.on('roof'):
            ceiling(m, self.x0, self.x1, self.z0, self.z1, tint=self.spec.get('timber', OLD))

    def roof(self, along='x', **kw):
        m = self.m
        with m.on('roof'):
            if along == 'x':
                with m.at((self.x, 0, self.z)):
                    self.r = gable_roof(m, self.L, self.B, self.spec, seed=ord(self.key[-1]), **kw)
            else:
                with m.at((self.x, 0, self.z), (0, 90, 0)):
                    self.r = gable_roof(m, self.B, self.L, self.spec, seed=ord(self.key[-1]), **kw)
        self.along = along
        return self.r

    def height(self, x=0., z=0.):
        """Wysokość połaci nad punktem w układzie domu."""
        d = abs(z - self.z) if self.along == 'x' else abs(x - self.x)
        return self.r['top'] - d * np.tan(self.r['a'])

    def chimney(self, x, z, up=1.0, **kw):
        with self.m.on('roof'):
            y = self.height(x, z)
            chimney(self.m, x, z, y - .9, max(y + .9, self.r['top'] + up), self.spec, **kw)

    def stack(self, x, z, w=.95, d=.8):
        """Trzon kominowy we wnętrzu."""
        m = self.m
        with m.on('far'):
            for sx, sz, q, L, D in ((0, 1, 0, w, d), (1, 0, 90, d, w), (0, -1, 180, w, d), (-1, 0, -90, d, w)):
                with m.at((x, 0, z), (0, q, 0)), m.at((0, 0, D / 2)):
                    panel(m, L, FLOOR, TOP, 0, [], PLASTER, over=BRICK, wear=.42, tint=self.spec.get('inside', (.98, .95, .9)), bump=.005, seed=q)
            m.solid((x, TOP / 2, z), (w, TOP, d), tag='stack')

    def pipes(self, name, x, seed=0):
        """Skrzynka KERNELA z miedzianymi przewodami i izolatorami pod okapem."""
        a, b = self.frame(name)
        m = self.m
        with a, b:
            tech_panel(m, x, 1.75)
            copper(m, [(x, 1.97, .05), (x, 3.18, .05), (x + .9, 3.18, .05)])
            copper(m, [(x - .1, 1.53, .05), (x - .1, .55, .06), (x - .1, .1, .16)], .016)
            for k in (.25, .6):
                with m.at((x + k, 3.2, .07), (90, 0, 0)):
                    insulator(m, (0, 0, 0), .14)

    def lamps(self, name, xs, y=2.75):
        a, b = self.frame(name)
        with a, b:
            for x in xs:
                lamp(self.m, x, y)

    def drains(self, xs, name='front', wall_z=None):
        """Rury spustowe od rynien. Tylko dla dachu z kalenicą wzdłuż ściany frontowej."""
        r = self.r
        z = (r['half'] + .07) * (1 if name == 'front' else -1)
        with self.m.on('roof'):
            for x in xs:
                downpipe(self.m, self.x + x, self.z + z, r['low'] - .1, .0, self.z + self.B / 2 * (1 if name == 'front' else -1), self.spec)


def stoop(h, dx=0., w=2.9, count=2, layer=LIME):
    """Schodki wprost przed drzwiami."""
    with h.m.on('far'), h.m.at((h.x + dx, 0, h.z + h.B / 2 + .02)):
        steps(h.m, w, FLOOR, 0, count, layer)


def porch(h, dx, w, d, kind='gable', tint=OLD, roof='tiles', rail=True, layer=WOOD, y1=2.98, brackets=True):
    """Ganek: pomost, słupy, balustrada, daszek i schodki na wprost drzwi."""
    m = h.m
    spec = dict(h.spec, timber=tint)
    with m.at((h.x + dx, 0, h.z + h.B / 2)):
        with m.on('far'):
            deck(m, w, d, FLOOR, .02)
            m.box((0, .1, d / 2), (w - .2, .24, d - .1), STONE, .02)
            with m.at((0, 0, d + .02)):
                steps(m, 2.7, FLOOR, 0, 2, WOOD if roof == 'boards' else LIME)
            if rail and w > 3.4:
                for s in (-1, 1):
                    railing(m, (s * (w / 2 - .1), .12), (s * (w / 2 - .1), d - .1), FLOOR, tint=tint, layer=layer)
                    railing(m, (s * (w / 2 - .1), d - .1), (s * 1.32, d - .1), FLOOR, tint=tint, layer=layer)
        with m.on('near'):
            xs = [-w / 2 + .1, w / 2 - .1] + ([-1.3, 1.3] if w > 4.4 else [])
            for x in xs:
                s = np.sign(x)
                post(m, x, d - .1, FLOOR, y1, tint, braces=[(-s, 0)] if brackets else [], layer=layer)
            m.box((0, y1 + .07, d - .1), (w + .1, .16, .16), layer, .014, tint=tint)
            for s in (-1, 1):
                m.box((s * (w / 2 - .1), y1 + .07, d / 2), (.14, .16, d), layer, .014, tint=tint)
        with m.on('roof'):
            if kind == 'gable':
                with m.at((0, 0, d / 2 - .25), (0, 90, 0)):
                    q = dict(spec, gable='boards', boards=tint, attic=False)
                    gable_roof(m, d + .3, w - .1, q, y=y1 + .1, pitch=34, eave=.28, verge=.2, gutter=False, seed=3)
            else:
                shed_roof(m, w, d + .25, y1 + 1.0 * d / 2.2 + .15, y1 + .12, .0, spec, 5, roof)


def lean_to(h, name, w, d, x=0., spec=None, kind='boards', open_front=True, y_high=2.75, y_low=2.05):
    """Otwarta przybudówka przy ścianie, na przykład drewutnia."""
    m = h.m
    a, b = h.frame(name)
    spec = dict(h.spec, **(spec or {}))
    with a, m.at((x, 0, 0)):
        with m.on('roof'):
            shed_roof(m, w, d + .3, y_high, y_low, .0, spec, 9, kind, side=.12)
        with b:
            for s in (-1, 1):
                post(m, s * (w / 2 - .08), d - .05, 0, y_low + .05, spec.get('timber', OLD))
                n = max(2, round(d / .21))
                k = (np.arange(n) + .5) / n * d
                m.boxes(np.c_[np.full(n, s * (w / 2 - .02)), 1.0 + (1 - k / d) * .3, k], np.c_[np.full(n, .03), 1.9 + (1 - k / d) * .55, np.full(n, d / n - .012)],
                        WOOD, .006, tint=spec.get('boards', OLD), vary=.2)
                m.solid((s * (w / 2 - .02), 1, d / 2), (.1, 2, d), tag='shed')
            m.box((0, y_low + .02, d - .05), (w, .14, .12), WOOD, .012, tint=spec.get('timber', OLD))
            m.anchor('shed', (0, 0, d / 2), width=w, depth=d)


def antenna(h, x, z):
    """Subtelna antena odbiorcza: maszt, trzy pierścienie i miedziany przewód."""
    m = h.m
    y = h.height(x, z)
    with m.on('roof'), m.at((x, y, z)):
        m.tube([(0, -.4, 0), (0, 2.1, 0)], .022, METAL, 8, tint=IRON)
        for k, r in enumerate((.34, .25, .16)):
            q = np.linspace(-1.25, 1.25, 14)
            m.tube(np.c_[np.sin(q) * r * 1.5, 1.35 + k * .24 + np.cos(q) * r * .35, np.zeros(14)], .011, METAL, 6, tint=COPPER)
        m.tube([(0, 2.1, 0), (0, 2.2, 0)], .04, GLOW, 8, tint=np.array(TEAL) * .9)
        insulator(m, (0, .9, 0), .16)
        copper(m, [(0, .95, .03), (.12, .5, .1), (.3, -.05, .32)], .012, False)
        m.anchor('antenna', (0, 2.15, 0))


def dormer(h, x, w=2.0, d=2.4, front=True, spec=None):
    """Lukarna z własnym daszkiem i oknem."""
    m = h.m
    s = 1 if front else -1
    spec = dict(h.spec, **(spec or {}), gable='boards', attic=False)
    z = h.B / 2 * .62
    y = h.height(0, h.z + z) + .02
    top = y + 1.12
    with m.on('roof'), m.at((h.x + x, 0, h.z), (0, 0 if front else 180, 0)):
        with m.at((0, 0, z)):
            digital.skin(m, w, y - .1, top, [(0, y + .22, .95, .85)], spec, abs(int(x * 3)), corners=False)
            with m.at((0, 0, 0)):
                window(m, 0, y + .22, .95, .85, dict(spec, stonesill=False), t=.2, shutters=False, box=False, inner=False)
            for k in (-1, 1):
                m.box((k * (w / 2 - .06), (y + top) / 2, .02), (.14, top - y + .1, .1), WOOD, .012, tint=spec.get('timber', OLD))
                with m.at((k * w / 2, 0, 0), (0, k * 90, 0)):
                    n = 8
                    c = [(k * (i + .5) * d / n, (top + y) / 2, .0) for i in range(n)]
                    m.boxes(c, (d / n - .01, top - y + .2, .04), WOOD, .006, tint=spec.get('boards', OLD), vary=.2)
        with m.at((0, 0, z - d / 2 + .02), (0, 90, 0)):
            gable_roof(m, d, w, spec, y=top - .1, pitch=40, eave=.22, verge=.22, gutter=False, gables=True, seed=int(x) + 3)


# --- poszczególne domy ---
def inn(level, yaw):
    # Lico frontu (Z = 3,1) i drzwi zostały na miejscu. Bryła urosła w głąb i w prawo, bo Pix potrzebuje
    # przejść szerokich na 1,7 m, a karczmarz z tacą mija go za odsuniętymi krzesłami.
    h = House('G', level, 22.2, 15.4, z=-4.6, x=1.5, yaw=yaw, wear=.34, shutter=None, frame=(.52, .37, .26), door=(.62, .4, .26), gable='timber',
              chimney='brick', moss=.1, timber=(.74, .62, .52), boards=(.78, .68, .58))
    m = h.m
    h.wall('front', [-9.1, -6.5, 3.5, 6.1, 8.9], [-1.5], box=True, shutters=False)
    h.wall('back', [-9.4, -6.2, -3.0, 2.3, 5.9, 9.2], shutters=False)
    h.wall('left', [-5.3, -1.7, 1.9, 5.5], [], shutters=False)
    h.wall('right', [-5.2, -1.4, 2.0, 5.4], shutters=False)
    for n, L in (('front', 22.2), ('back', 22.2), ('left', 15.4), ('right', 15.4)):
        a, b = h.frame(n)
        with a, b:
            xs = [-L / 2 + .09, L / 2 - .09] + dict(front=[-7.8, -4.9, -3.0, 0, 1.9, 4.8, 7.5], back=[-7.8, -4.6, -.4, 4.1, 7.5], left=[-3.5, .1, 3.7], right=[-3.3, .3, 3.7])[n]
            timbers(m, L, .5, TOP, sorted(xs), h.spec['timber'])
    x0, x1, z0, z1 = h.x0, h.x1, h.z0, h.z1
    cut, mid, cellar = 3.9, -4.9, 9.1
    h.rooms([(x0, cut, z0, z1, 'boards'), (cut, cellar, z0, mid, 'tiles', (.92, .88, .82)), (cellar, x1, z0, mid, 'boards', (.92, .78, .64)), (cut, x1, mid, z1, 'boards', (.8, .62, .5))],
            [((cut, z0), (cut, z1), [1.95, z1 - z0 - 3.6]), ((cut, mid), (x1, mid), []), ((cellar, z0), (cellar, mid), [2.2])], ['sala główna', 'kuchnia', 'zaplecze', 'sala gier'])
    m.anchor('counter', (1.15, FLOOR, -8.9), width=5.3, depth=.8)
    m.anchor('kitchen', ((cut + cellar) / 2, FLOOR, (z0 + mid) / 2))
    h.roof('x', pitch=31, eave=.6, verge=.55)
    for x in (-6.1, 3.1):
        dormer(h, x)
    h.chimney(-6.4, -6.6, .9, w=.95, d=.75)
    h.chimney(7.2, -7.2, .7)
    h.stack(-6.4, z0 + .4, 1.5)
    # Weranda na całej długości.
    w, d = 18.6, 2.9
    tim = h.spec['timber']
    with m.at((0, 0, h.z + h.B / 2)):
        with m.on('far'):
            deck(m, w, d, FLOOR, .02, (.8, .68, .56))
            n = 12
            for k in range(n):
                m.rock((-w / 2 + .5 + k * (w - 1) / (n - 1), .02, d - .25), (.7, .5, .5), 400 + k, LIME, .85)
            with m.at((0, 0, d + .02)):
                steps(m, 4.4, FLOOR, 0, 2, WOOD, (.8, .68, .56), .46)
            xs = [-9.1, -6.8, -4.5, -2.35, 2.35, 4.5, 6.8, 9.1]
            for a, b in zip(xs, xs[1:]):
                if a != -2.35:
                    railing(m, (a, d - .12), (b, d - .12), FLOOR, tint=tim)
            for s in (-1, 1):
                railing(m, (s * 9.1, .2), (s * 9.1, d - .12), FLOOR, tint=tim)
        with m.on('near'):
            for x in xs:
                post(m, x, d - .12, FLOOR, 2.85, tim, .18, [(1, 0), (-1, 0)] if abs(x) < 9 else [(-np.sign(x), 0)])
            m.box((0, 2.93, d - .12), (w + .1, .2, .18), WOOD, .016, tint=tim)
            for x in (-6.8, -4.5, 4.5, 6.8):
                lamp(m, x, 2.5, d - .04)
            # Miejsce na przyszły szyld: pusta deska na łańcuchach.
            for s in (-1, 1):
                m.tube([(s * .95, 2.84, d - .08), (s * .95, 2.6, d - .08)], .012, METAL, 6, tint=IRON)
            m.box((0, 2.46, d - .08), (2.3, .34, .06), WOOD, .014, tint=(.78, .6, .44))
            m.anchor('sign', (0, 2.46, d), width=2.2, height=.32)
        with m.on('roof'):
            shed_roof(m, w, d + .3, 3.92, 3.02, 0, dict(h.spec), 4, 'boards', .3)
    h.pipes('right', 4.2)
    h.pipes('front', -10.4)
    h.lamps('front', [-3.25, .25], 2.6)
    return h


def shop(level, yaw):
    # Front zostaje na miejscu, a w głąb przybyło 3,8 m na ladę, ogon Szóstki i zaplecze.
    h = House('S', level, 12.4, 11.4, z=-2.6, yaw=yaw, wear=.24, shutter=None, frame=(.5, .34, .23), door=(.56, .36, .24), gable='boards',
              boards=(.7, .56, .45), timber=(.68, .54, .43), moss=.05, plinth=BRICK)
    m = h.m
    h.wall('front', [(-3.7, 2.7, 1.75), (3.7, 2.7, 1.75)], [0], sill=.72, box=False, shutters=False)
    h.wall('back', [-3.5, 3.5], box=False)
    h.wall('left', [-1.4], [], box=True, shutter=GREEN)
    h.wall('right', [.4], [], box=True, shutter=GREEN)
    a, b = h.frame('front')
    with a, b:
        # Drewniany front z pilastrami i gzymsem.
        t = (.66, .46, .32)
        for x in (-6.05, -5.2, -2.2, -1.42, 1.42, 2.2, 5.2, 6.05):
            m.box((x, 1.72, .05), (.2, 3.4, .1), WOOD, .014, tint=t)
        m.box((0, 3.44, .07), (12.5, .3, .16), WOOD, .02, tint=t)
        m.box((0, 3.64, .1), (12.7, .1, .26), WOOD, .016, tint=np.array(t) * .85)
        for s in (-1, 1):
            m.box((s * 3.7, .68, .05), (3.0, .5, .06), WOOD, .01, tint=t)
            m.boxes([(s * 3.7 + k, .68, .09) for k in (-.98, 0, .98)], (.86, .36, .03), WOOD, .014, tint=np.array(t) * 1.12)
    with m.at((0, 0, h.z + h.B / 2)), m.on('near'):
        awning(m, 11.4, 1.75, 3.3, 2.62, .1, 18)
        # Pusta mosiężna tablica w miedzianej ramie.
        with m.at((0, 4.42, .42)):
            q = np.linspace(0, 2 * np.pi, 41)
            ex = np.sign(np.cos(q)) * np.abs(np.cos(q)) ** .62
            ey = np.sign(np.sin(q)) * np.abs(np.sin(q)) ** .62
            m.sheet(np.c_[ex * 1.75, ey * .5][:-1], .06, METAL, tint=(.92, .72, .36))
            m.tube(np.c_[ex * 1.8, ey * .55, np.full(41, .02)], .045, METAL, 8, tint=COPPER, cap=False)
            for s in (-1, 1):
                m.tube([(s * 1.3, .45, 0), (s * 1.5, .95, -.02), (s * 1.12, 1.12, -.02), (s * 1.2, .8, -.02)], .03, METAL, 8, tint=COPPER, spline=16)
                m.tube([(s * 1.5, -.35, -.02), (s * 1.62, -.8, -.12), (s * 1.62, -1.0, -.35)], .035, METAL, 8, tint=COPPER, spline=10)
                for k in (-1.45, 1.45):
                    m.tube([(k, s * .3, .02), (k, s * .3, .045)], .03, METAL, 8, tint=BRASS)
            m.anchor('sign', (0, 0, .06), width=3.1, height=.8)
    x0, x1, z0, z1 = h.x0, h.x1, h.z0, h.z1
    k = z0 + 2.75
    # Przejście na zaplecze jest za ladą, po prawej stronie, z dala od półek za plecami Szóstki.
    h.rooms([(x0, x1, k, z1, 'boards'), (x0, x1, z0, k, 'clay', (.95, .88, .82))], [((x0, k), (x1, k), [10.2])], ['sala sprzedaży', 'zaplecze'])
    m.anchor('counter', (-2.2, FLOOR, k + 2.35), width=5.4, depth=.8)
    h.roof('x', pitch=33)
    h.chimney(3.2, -1.9)
    h.drains([-5.9, 5.9], 'back')
    stoop(h, 0, 3.6)
    h.pipes('right', 2.7)
    a, b = h.frame('front')
    with a, b:
        tech_panel(m, 1.81, 1.75, .02, .3, .4)
        copper(m, [(1.81, 1.95, .08), (1.81, 3.2, .08), (5.6, 3.24, .18)], .018)
        for q in (2.6, 3.4, 4.2, 5.0):
            insulator(m, (q, 3.25, .19), .13)
    h.lamps('front', [-1.81], 2.5)
    # Mała antena i sprzęt elektroniczny na dachu.
    antenna(h, -4.6, -1.6)
    return h


def workshop(level, yaw):
    """Pracownia przy sklepie: szeroka brama wejściowa, płyta drukowana na ścianach i dach z pamięci RAM."""
    h = House('W', level, 12.0, 10.4, z=-2.1, yaw=yaw, wear=.2, shutter=None, frame=(.4, .42, .44), door=(.42, .36, .32), gable='boards',
              boards=(.62, .54, .48), timber=(.58, .5, .44), moss=.03, plinth=BRICK)
    m = h.m
    h.wall('front', [(-3.8, 2.4, 1.5), (3.8, 2.4, 1.5)], [0], sill=.9, box=False, shutters=False)
    h.wall('back', [-3.6, 0, 3.6], box=False)
    h.wall('left', [-2.4, 1.6], box=False)
    h.wall('right', [-1.8, 2.0], box=False)
    h.rooms([(h.x0, h.x1, h.z0, h.z1, 'tiles', (.72, .74, .78))], [], ['pracownia'])
    h.roof('x', pitch=32)
    h.chimney(-3.4, -4.4, .6)
    h.drains([-5.7, 5.7], 'back')
    stoop(h, 0, 3.6)
    h.pipes('right', 3.2)
    a, b = h.frame('front')
    with a, b:
        t = (.5, .44, .4)
        for x in (-5.85, -1.42, 1.42, 5.85):
            m.box((x, 1.72, .05), (.2, 3.4, .1), WOOD, .014, tint=t)
        m.box((0, 3.44, .07), (12.1, .3, .16), WOOD, .02, tint=t)
        # Szyld: wielkie koło zębate z kluczem, czytelne z daleka bez napisu.
        with m.at((0, 3.98, .3)):
            q = np.linspace(0, 2 * np.pi, 25)[:-1]
            m.boxes(np.c_[.46 * np.cos(q[::2]), .46 * np.sin(q[::2]), np.zeros(12)], (.16, .13, .1), METAL, .012, np.array([rot(0, 0, np.degrees(v)) for v in q[::2]]), tint=COPPER)
            m.tube(np.c_[.4 * np.cos(np.r_[q, q[0]]), .4 * np.sin(np.r_[q, q[0]]), np.zeros(25)], .07, METAL, 8, tint=COPPER, cap=False)
            m.box((0, 0, .06), (.12, .78, .06), CHROME, .014, a=(0, 0, 38), tint=digital.ALU)
            m.tube([(0, .34, -.32), (0, .34, 0)], .03, METAL, 7, tint=IRON)
        tech_panel(m, 1.95, 1.75, .02, .34, .46)
        copper(m, [(1.95, 1.98, .08), (1.95, 3.24, .08), (5.4, 3.24, .18)], .02)
    h.lamps('front', [-1.85], 2.5)
    antenna(h, 4.2, -3.2)
    return h


def echo(level, yaw):
    h = House('E', level, 11.0, 7.4, z=-.75, yaw=yaw, wear=.2, shutter=GREEN, frame=(.93, .9, .82), painted=True, door=(.5, .38, .28), gable='boards',
              boards=(.76, .7, .62), moss=.3, plinth=BRICK, tiles=[(.98, .9, .84), (.88, .84, .74), (1.0, .92, .8), (.82, .78, .68)])
    m = h.m
    h.wall('front', [-3.6, 3.6], [0])
    h.wall('back', [-3.2, 3.0])
    h.wall('left', [.6])
    h.wall('right', [-1.2, 1.7])
    x0, x1, z0, z1 = h.x0, h.x1, h.z0, h.z1
    h.rooms([(x0, 1.7, z0, z1, 'boards'), (1.7, x1, z0, z1, 'boards', (.92, .8, .66))], [((1.7, z0), (1.7, z1), [2.2])], ['pokój główny', 'drugi pokój'])
    h.roof('x', pitch=44)
    h.chimney(-2.6, -1.3, .8)
    h.stack(1.15, z0 + .4, .9, .8)
    porch(h, 0, 3.3, 1.7, 'gable', (.7, .6, .5), rail=False)
    antenna(h, 3.1, -1.35)
    h.pipes('right', .25)
    a, b = h.frame('front')
    with a, b:
        copper(m, [(1.6, 2.2, .05), (1.6, 3.2, .05), (5.2, 3.2, .05)], .015)
        tech_panel(m, 1.65, 1.8, .0, .26, .36)
    h.drains([-5.2, 5.2])
    return h


def house01(level, yaw):
    h = House('01', level, 11.4, 7.2, z=-.8, yaw=yaw, wear=.36, shutter=None, frame=(.55, .4, .28), door=(.6, .42, .28), boards=(.8, .72, .62), moss=.14)
    h.wall('front', [-3.7, 3.7], [0])
    h.wall('back', [-2.6, 2.6], shutters=False)
    h.wall('left', [-.5])
    h.wall('right', [.8])
    h.rooms([(h.x0, -1.6, h.z0, h.z1, 'clay', (.98, .9, .84)), (-1.6, h.x1, h.z0, h.z1, 'boards')], [((-1.6, h.z0), (-1.6, h.z1), [1.9])], ['kuchnia', 'izba'])
    h.roof('x', pitch=43)
    h.chimney(-1.6, -.9)
    porch(h, 0, 5.2, 1.75, 'shed', (.8, .7, .6), roof='boards')
    h.pipes('right', -1.6)
    h.drains([-5.3, 5.3], 'back')
    return h


def house02(level, yaw):
    """Kremowa elewacja i dach zwrócony szczytem do drogi."""
    cream = (1.02, .93, .74)
    h = House('02', level, 9.2, 8.2, z=-.35, yaw=yaw, wear=.14, plaster=cream, shutter=(.62, .44, .3), frame=(.94, .9, .82), painted=True, door=(.46, .58, .5),
              doorpaint=True, gable='timber', moss=.08, plinth=STONE, timber=(.66, .52, .42))
    h.wall('front', [-3.0, 3.0], [0])
    h.wall('back', [-2.4, 2.4])
    h.wall('left', [-1.8, 1.8])
    h.wall('right', [-1.9, 1.7])
    h.rooms([(h.x0, h.x1, -.3, h.z1, 'boards'), (h.x0, .6, h.z0, -.3, 'boards', (.92, .8, .66)), (.6, h.x1, h.z0, -.3, 'clay', (1, .94, .88))],
            [((h.x0, -.3), (h.x1, -.3), [1.8, 6.7]), ((.6, h.z0), (.6, -.3), [])], ['izba', 'alkierz', 'kuchnia'])
    h.roof('z', pitch=46)
    h.chimney(1.9, -1.9)
    stoop(h, 0, 3.0)
    with h.m.on('roof'), h.m.at((0, 0, h.z + h.B / 2)):
        shed_roof(h.m, 3.2, 1.25, 3.55, 3.05, 0, h.spec, 3, 'tiles', .15)
    a, b = h.frame('front')
    with a, b:
        for s in (-1, 1):
            h.m.beam((s * 1.55, 2.35, .04), (s * 1.55, 3.05, .95), .1, .1, WOOD, .012, tint=h.spec['timber'])
    h.pipes('right', -.1)
    return h


def house03(level, yaw):
    """Miedziane rynny i ganek kryty dachówką."""
    h = House('03', level, 11.2, 7.4, z=-.75, yaw=yaw, wear=.28, shutter=TEALP, frame=(.93, .9, .82), painted=True, door=(.3, .5, .48), doorpaint=True,
              gutter=(.92, .52, .32), moss=.1, plaster=(1.0, .97, .93), boards=(.66, .54, .44), timber=(.64, .5, .4))
    h.wall('front', [-3.5, 2.6, 4.4], [-.4], size=(1.0, 1.35))
    h.wall('back', [-3, 0, 3])
    h.wall('left', [-1.2, 1.3], size=(1.0, 1.35))
    h.wall('right', [.3])
    h.rooms([(h.x0, 1.4, h.z0, h.z1, 'boards'), (1.4, h.x1, h.z0, h.z1, 'tiles', (.9, .88, .84))], [((1.4, h.z0), (1.4, h.z1), [4.3])], ['izba', 'pracownia'])
    h.roof('x', pitch=47)
    h.chimney(3.4, .9)
    porch(h, -.4, 3.4, 1.65, 'gable', (.62, .48, .38), rail=False)
    h.drains([-5.2, 5.2])
    h.pipes('right', 2.2)
    a, b = h.frame('front')
    with a, b:
        copper(h.m, [(1.5, .5, .05), (1.5, 3.2, .05), (-5.3, 3.2, .05)], .022)
    return h


def house04(level, yaw):
    """Niska chata z wydłużonym okapem, pod którym suszą się zioła."""
    h = House('04', level, 9.4, 6.4, z=-1.1, yaw=yaw, wear=.44, shutter=OCHRE, frame=(.6, .44, .3), door=(.62, .44, .3), boards=(.82, .74, .64), moss=.26,
              chimney='brick', plinth=STONE)
    m = h.m
    h.wall('front', [-3.0, 3.0], [0], size=(1.05, 1.15), box=False)
    h.wall('back', [-2.2, 2.2], size=(1.05, 1.15))
    h.wall('left', [0], size=(1.05, 1.15))
    h.wall('right', [.9], size=(1.05, 1.15))
    h.rooms([(h.x0, h.x1, h.z0, h.z1, 'clay', (1, .9, .82))], [], ['izba'])
    h.roof('x', pitch=36, eave=.4)
    h.chimney(-2.6, .2)
    tim = (.8, .7, .6)
    with m.at((0, 0, h.z + h.B / 2)):
        with m.on('near'):
            for x in (-4.4, -1.6, 1.6, 4.4):
                post(m, x, 1.75, 0, 2.6, tim, braces=[(1, 0)] if x < 0 else [(-1, 0)])
            m.box((0, 2.66, 1.75), (9.3, .15, .15), WOOD, .014, tint=tim)
            # Pęki ziół na żerdzi.
            m.tube([(-4.3, 2.42, 1.62), (4.3, 2.42, 1.62)], .022, WOOD, 6)
            for k in range(15):
                x = -4.1 + k * .585
                if abs(x) < 1.35:
                    continue
                c = [(.62, .66, .38), (.72, .6, .72), (.8, .7, .4)][k % 3]
                m.tube([(x, 2.41, 1.62), (x, 2.3, 1.62), (x + .01, 2.12, 1.63), (x, 1.9, 1.62)], [.02, .035, .09, .05], FABRIC, 7, tint=c, noise=.3)
        with m.on('roof'):
            shed_roof(m, 9.0, 2.05, 3.5, 2.75, -.05, h.spec, 6, 'tiles', .3)
    stoop(h, 0, 3.0)
    h.pipes('right', -1.4)
    return h


def house05(level, yaw):
    h = House('05', level, 9.4, 9.2, z=-1.0, yaw=yaw, wear=.32, shutter=RED, frame=(.93, .9, .82), painted=True, door=(.62, .26, .2), doorpaint=True, gable='boards',
              boards=(.7, .6, .5), moss=.1)
    h.wall('front', [-3.1, 3.1], [0])
    h.wall('back', [-2.6, 2.6])
    h.wall('left', [-2.2, 1.6])
    h.wall('right', [-2.0, 1.9])
    h.rooms([(h.x0, h.x1, -.7, h.z1, 'boards'), (h.x0, h.x1, h.z0, -.7, 'tiles', (.95, .85, .76))], [((h.x0, -.7), (h.x1, -.7), [6.2])], ['izba', 'kuchnia'])
    h.roof('x', pitch=41)
    h.chimney(-2.4, -2.0)
    porch(h, 0, 4.6, 1.6, 'shed', (.76, .66, .56), roof='tiles')
    h.pipes('left', -.3)
    h.pipes('right', 3.6)
    h.drains([-4.3, 4.3], 'back')
    return h


def house06(level, yaw):
    """Niebieski ganek z pnączem."""
    h = House('06', level, 8.4, 10.0, z=-.95, yaw=yaw, wear=.26, shutter=BLUE, frame=(.95, .94, .9), painted=True, door=(.34, .56, .76), doorpaint=True,
              boards=(.78, .7, .62), moss=.12)
    m = h.m
    h.wall('front', [-2.9, 2.9], [0], size=(1.05, 1.35))
    h.wall('back', [-2, 2], size=(1.05, 1.35))
    h.wall('left', [-3, 0, 3], size=(1.05, 1.35))
    h.wall('right', [-2.6, 1.2], size=(1.05, 1.35))
    h.rooms([(h.x0, h.x1, -1.0, h.z1, 'boards'), (h.x0, h.x1, h.z0, -1.0, 'boards', (.9, .78, .64))], [((h.x0, -1.0), (h.x1, -1.0), [2.0])], ['izba', 'sypialnia'])
    h.roof('z', pitch=45)
    h.chimney(2.0, -2.4)
    porch(h, 0, 5.4, 1.75, 'shed', (.4, .66, .86), roof='tiles', layer=PAINT)
    m.anchor('vine', (-2.4, 0, h.z + h.B / 2 + 1.6))
    m.anchor('vine', (2.4, 0, h.z + h.B / 2 + 1.6))
    h.pipes('right', -.7)
    return h


def house07(level, yaw):
    """Długi dom z gankiem w narożniku i jasnym drewnem."""
    h = House('07', level, 11.4, 8.2, z=-.8, yaw=yaw, wear=.3, shutter=(.9, .7, .34), frame=(.58, .42, .3), door=(.66, .46, .3), gable='timber',
              timber=(.78, .64, .52), moss=.08, plinth=BRICK)
    h.wall('front', [-4.0, 3.9], [.9])
    h.wall('back', [-3.4, 0, 3.4])
    h.wall('left', [-1.6, 1.6])
    h.wall('right', [0])
    h.rooms([(h.x0, -1.3, h.z0, h.z1, 'tiles', (.94, .86, .78)), (-1.3, h.x1, h.z0, h.z1, 'boards')], [((-1.3, h.z0), (-1.3, h.z1), [2.2])], ['spiżarnia', 'izba'])
    h.roof('x', pitch=42)
    h.chimney(-3.0, 1.0)
    h.chimney(3.6, -1.4, .6, w=.62, d=.55)
    porch(h, .9, 3.6, 1.8, 'gable', (.8, .66, .54), rail=True)
    h.pipes('back', 1.7)
    h.pipes('left', 0)
    h.drains([-5.3, 5.3], 'back')
    return h


def house08(level, yaw):
    """Dom z drewutnią od strony strumienia."""
    h = House('08', level, 9.0, 7.6, z=1.0, x=.4, yaw=yaw, wear=.42, shutter=PLUM, frame=(.56, .42, .3), door=(.54, .38, .28), boards=(.74, .66, .58), moss=.2,
              chimney='brick')
    m = h.m
    h.wall('front', [-2.9, 2.9], [0], size=(1.05, 1.3))
    h.wall('back', [], box=False)
    h.wall('left', [-1.5, 1.5], size=(1.05, 1.3))
    h.wall('right', [.2])
    h.rooms([(h.x0, 2.2, h.z0, h.z1, 'boards'), (2.2, h.x1, h.z0, h.z1, 'clay', (.98, .9, .84))], [((2.2, h.z0), (2.2, h.z1), [4.2])], ['izba', 'warsztat'])
    h.roof('x', pitch=44)
    h.chimney(2.2, -.9)
    stoop(h, 0, 3.0)
    with m.on('roof'), m.at((h.x, 0, h.z + h.B / 2)):
        shed_roof(m, 3.1, 1.2, 3.5, 3.0, 0, h.spec, 3, 'boards', .15)
    a, b = h.frame('front')
    with a, b:
        for s in (-1, 1):
            m.beam((s * 1.5, 2.3, .04), (s * 1.5, 3.0, .9), .1, .1, WOOD, .012, tint=h.spec['boards'])
    lean_to(h, 'back', 7.6, 1.9)
    h.pipes('right', -2.2)
    return h


def house09(level, yaw):
    """Ceglany cokół i odsłonięta cegła w narożach."""
    h = House('09', level, 10.6, 7.4, z=-.7, yaw=yaw, wear=.5, shutter=(.4, .5, .62), frame=(.93, .9, .84), painted=True, door=(.36, .42, .5), doorpaint=True,
              plinth=BRICK, lintel='brick', gable='boards', boards=(.6, .5, .42), timber=(.6, .48, .38), moss=.06, chimney='brick')
    h.wall('front', [-3.4, 3.4], [0])
    h.wall('back', [-3, 0, 3])
    h.wall('left', [0])
    h.wall('right', [-1.4, 1.6])
    h.rooms([(h.x0, h.x1, h.z0 + 2.5, h.z1, 'boards'), (h.x0, h.x1, h.z0, h.z0 + 2.5, 'boards', (.9, .78, .66))],
            [((h.x0, h.z0 + 2.5), (h.x1, h.z0 + 2.5), [2.3, 7.6])], ['izba', 'korytarz i komora'])
    h.roof('x', pitch=45)
    h.chimney(-3.4, -.8)
    porch(h, 0, 3.4, 1.55, 'gable', (.6, .5, .42), rail=False)
    h.pipes('back', 1.5)
    h.drains([-4.9, 4.9])
    return h


def house10(level, yaw):
    """Najmniejszy dom z wejściem w szczycie."""
    h = House('10', level, 7.8, 6.8, z=-.5, yaw=yaw, wear=.22, shutter=(.72, .8, .66), frame=(.95, .93, .88), painted=True, door=(.5, .62, .46), doorpaint=True,
              boards=(.84, .78, .7), moss=.16, plaster=(1.0, .98, .97))
    h.wall('front', [-2.55, 2.55], [0], size=(.95, 1.25))
    h.wall('back', [0])
    h.wall('left', [.2])
    h.wall('right', [.2])
    h.rooms([(h.x0, h.x1, h.z0, h.z1, 'boards')], [], ['izba'])
    h.roof('z', pitch=48)
    h.chimney(1.4, -1.6, .5, w=.62, d=.55)
    stoop(h, 0, 3.0)
    with h.m.on('roof'), h.m.at((0, 0, h.z + h.B / 2)):
        shed_roof(h.m, 3.0, 1.1, 3.5, 3.05, 0, h.spec, 3, 'tiles', .15)
    a, b = h.frame('front')
    with a, b:
        for s in (-1, 1):
            h.m.beam((s * 1.45, 2.4, .04), (s * 1.45, 3.05, .85), .09, .09, WOOD, .012, tint=h.spec['boards'])
    h.pipes('right', 1.9)
    return h


def bakery(level, yaw):
    h = House('A', level, 10.8, 7.6, z=-1.0, yaw=yaw, wear=.36, shutter=None, frame=(.52, .36, .25), door=(.62, .42, .28), chimney='brick', moss=.07, plinth=BRICK,
              plaster=(1.03, .95, .84), gable='timber', timber=(.68, .54, .43))
    m = h.m
    h.wall('front', [(-3.4, 2.4, 1.6), 3.3], [0], sill=.85, box=False, shutters=False)
    h.wall('back', [3.0])
    h.wall('left', [2.0])
    h.wall('right', [0])
    k = -.1
    h.rooms([(h.x0, h.x1, k, h.z1, 'tiles', (.95, .9, .84)), (h.x0, h.x1, h.z0, k, 'clay', (.96, .86, .78))], [((h.x0, k), (h.x1, k), [7.4])], ['sklep', 'piekarnia'])
    h.roof('x', pitch=42)
    h.chimney(-2.8, -2.6, 1.0, w=1.05, d=.95)
    # Miejsce na przyszły piec chlebowy pod szerokim kominem. Wnętrze zostaje puste.
    m.anchor('oven', (-2.8, FLOOR, h.z0 + .9), width=2.6, depth=1.6)
    stoop(h, 0, 3.4)
    with m.on('near'), m.at((0, 0, h.z + h.B / 2)):
        awning(m, 9.6, 1.5, 3.1, 2.55, .08, 12)
    h.pipes('right', 2.3)
    return h


def dryer(level, yaw):
    """Suszarnia owoców: ażurowe ściany z listew na kamiennym cokole."""
    h = House('B', level, 11.0, 7.0, z=-.3, yaw=yaw, wear=.2, boards=(.84, .76, .66), timber=(.76, .66, .56), moss=.18, door=(.7, .56, .44))
    m = h.m
    for name in ('front', 'back', 'left', 'right'):
        o, q, part = h.side(name)
        L = h.L if name in ('front', 'back') else h.B
        doors = [(0, FLOOR, DOOR_W, DOOR_H)] if name == 'front' else []
        with m.at(o, (0, q, 0)), m.on(part):
            plinth(m, L, doors, h.spec, 3, h=.6, d=.12)
            n = round(L / 1.55)
            xs = np.linspace(-L / 2 + .1, L / 2 - .1, n + 1)
            if doors:
                xs = np.array([-5.4, -3.9, -2.5, -1.2, 1.2, 2.5, 3.9, 5.4])
            for x in xs:
                m.box((x, 2.05, -.1), (.2, 3.1, .2), WOOD, .016, tint=h.spec['timber'], wobble=.004)
            m.box((0, TOP - .05, -.1), (L, .2, .22), WOOD, .016, tint=h.spec['timber'])
            for a, b in zip(xs, xs[1:]):
                if doors and a < 0 < b:
                    m.box((0, 3.25, -.1), (b - a, .5, .06), WOOD, .01, tint=h.spec['boards'])
                    continue
                # Ukośne listwy przepuszczają powietrze i światło.
                y = np.arange(.75, 3.42, .15 if level < 2 else .45)
                m.boxes(np.c_[np.full(len(y), (a + b) / 2), y, np.full(len(y), -.1)], (b - a - .18, .022, .12), WOOD, .005,
                        np.repeat(rot(38, 0, 0)[None], len(y), 0), tint=h.spec['boards'], vary=.2)
            for a, b in gaps(-L / 2, L / 2, doors):
                m.solid(((a + b) / 2, 1.8, -.12), (b - a, 3.6, .3), tag='wall')
            if doors:
                doorway(m, 0, h.spec, t=.3)
    h.x0, h.x1, h.z0, h.z1 = -5.3, 5.3, h.z - 3.3, h.z + 3.3
    m.data['interior'] = [h.x0, h.z0, h.x1, h.z1]
    h.rooms([(h.x0, h.x1, h.z0, h.z1, 'boards', (.92, .82, .7))], [], ['suszarnia'])
    with m.on('far'):
        for x in (-3.6, 3.6):
            for z in (h.z - 1.6,):
                m.anchor('rack', (x, FLOOR, z), width=2.6, depth=.8)
    h.roof('x', pitch=38, eave=.75, verge=.6)
    stoop(h, 0, 3.0, 2, WOOD)
    h.pipes('right', 2.6)
    return h


def boathouse(level, yaw):
    """Szopa na łodzie: deski, szerokie wrota i bosaki na ścianie."""
    h = House('C', level, 7.4, 11.0, z=-.4, yaw=yaw, boards=(1.12, 1.04, .94), timber=(.92, .82, .72), moss=.22, door=(.62, .78, .8), plinth=STONE)
    m = h.m
    for name in ('front', 'back', 'left', 'right'):
        o, q, part = h.side(name)
        L = h.L if name in ('front', 'back') else h.B
        doors = [(0, FLOOR, DOOR_W, DOOR_H)] if name == 'front' else []
        wins = [(-2.6, FLOOR + 1.2, 1.0, .9), (2.6, FLOOR + 1.2, 1.0, .9)] if name in ('left', 'right') else []
        with m.at(o, (0, q, 0)), m.on(part):
            plinth(m, L, doors, h.spec, 5, h=.4, d=.06)
            n = round(L / (.21 if level < 2 else .6))
            x = (np.arange(n) + .5) / n * L - L / 2
            for zz, tint in ((-.03, h.spec['boards']), (-.2, (1.15, 1.02, .88))):
                segs = []
                for xx in x:
                    cutsy = [(.3, TOP)]
                    for ox, oy, ow, oh in doors + wins:
                        if abs(xx - ox) < ow / 2 + L / n * .3:
                            cutsy = [s for s in ((.3, oy), (oy + oh, TOP)) if s[1] - s[0] > .05]
                    segs += [(xx, a, b) for a, b in cutsy]
                s = np.array(segs)
                m.boxes(np.c_[s[:, 0], (s[:, 1] + s[:, 2]) / 2, np.full(len(s), zz)], np.c_[np.full(len(s), L / n - .012), s[:, 2] - s[:, 1], np.full(len(s), .045)],
                        WOOD, .008, tint=tint, vary=.2)
            for ox, oy, ow, oh in wins:
                window(m, ox, oy, ow, oh, h.spec, t=.22, shutters=False, box=False)
            for a in (-L / 2 + .09, L / 2 - .09):
                m.box((a, 1.95, .0), (.2, 3.35, .14), WOOD, .016, tint=h.spec['timber'])
            for a, b in gaps(-L / 2, L / 2, doors):
                m.solid(((a + b) / 2, 1.8, -.12), (b - a, 3.6, .3), tag='wall')
            if doors:
                doorway(m, 0, h.spec, t=.26)
            if name == 'right':
                for k in range(3):
                    x = -.9 + k * .5
                    m.tube([(x, .5, .09), (x + .1, 3.1, .07)], .025, WOOD, 7, tint=(.86, .74, .6))
                    m.tube([(x + .1, 3.1, .07), (x + .1, 3.3, .07), (x + .2, 3.36, .07), (x + .24, 3.24, .07)], .014, METAL, 6, tint=IRON)
    h.x0, h.x1, h.z0, h.z1 = -3.45, 3.45, h.z - 5.25, h.z + 5.25
    m.data['interior'] = [h.x0, h.z0, h.x1, h.z1]
    h.rooms([(h.x0, h.x1, h.z0, h.z1, 'boards', (.8, .74, .66))], [], ['szopa'])
    m.anchor('boat_storage', (0, FLOOR, h.z), length=5.2)
    h.roof('z', pitch=40, eave=.5)
    stoop(h, 0, 3.0, 2, WOOD)
    h.pipes('right', 4.4)
    return h


BUILDERS = {'G': inn, 'S': shop, 'M': None, 'E': echo, '01': house01, '02': house02, '03': house03, '04': house04, '05': house05, '06': house06,
            '07': house07, '08': house08, '09': house09, '10': house10, 'A': bakery, 'B': dryer, 'C': boathouse, 'W': workshop}


def make(key, level):
    if key == 'M':
        import mill
        return mill.build(level, FRONT_YAW[BUILDINGS[key]['front']])
    return BUILDERS[key](level, FRONT_YAW[BUILDINGS[key]['front']])


def main(out, keys):
    build_ambient()
    out = Path(out)
    for key in keys:
        info = []
        for level in range(3):
            h = make(key, level)
            m = h.m
            m.shade(ground=0)
            m.export(out / f'dom_{key}_LOD{level}.glb')
            info.append(m.triangles)
            if level == 0:
                (out / f'dom_{key}.json').write_text(json.dumps(dict(m.data, anchors=m.anchors, solids=m.solids, floors=m.floors), separators=(',', ':'), ensure_ascii=False), 'utf8')
        print(key, info, [round((out / f'dom_{key}_LOD{k}.glb').stat().st_size / 1e6, 2) for k in range(3)], flush=True)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:] or list(BUILDERS))
