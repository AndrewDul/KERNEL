"""Stary automat z grami: wysoka obudowa z blachy, wypukły kineskop, dżojstik i przyciski.

Jednostka to metr gry, przód +Z, początek na podłodze. Obraz kineskopu i podświetlony szyld rysuje gra
(src/game/arcade/cabinet.ts), dlatego model ma w tych miejscach samą ramę.
"""
import math
import numpy as np
from paint import MATERIALS, fbm, smooth
from shapes import AUTO, FRONT, LEFT, UP, V, Loft, Path, R, Slab, frame, rot, tessellate, unit
from robot import screw
from body import Body

MATERIALS.update({
    'stal': ('86807a', 1, .36, 'metal', 0, .75),
    'dark': ('2f2e33', .6, .46, 'enamel', .7, .9),
    'panel': ('1f5561', 0, .40, 'enamel', 1.0, 1.0),
    'pink': ('b02a6e', 0, .38, 'enamel', .8, .8),
    'sand': ('d8c39a', 0, .42, 'enamel', .8, .8),
    'plastic': ('121216', 0, .34, 'plain', 0, 0),
    'red': ('c02222', 0, .22, 'plain', 0, 0),
    'yellow': ('e0a010', 0, .24, 'plain', 0, 0),
    'white': ('d8dce0', 0, .28, 'plain', 0, 0),
    'amber': ('ff9d12', 0, .3, 'plain', 0, 0),
    'aqua': ('2ff0e2', 0, .3, 'plain', 0, 0),
})
GLOW = ('amber', 'aqua')
H = 2.6
VIEW = 2.6
SCALE = 1.0
BENCH = np.eye(3)
KEEP_ORIGIN = True
CLOSE = {'pulpit': ((0, 1.12, .3), 1.1), 'ekran': ((0, 1.8, 0), 1.2)}

#: Środek kineskopu i jego pochylenie do tyłu. Te same liczby są w cabinet.ts.
SCREEN = V(0, 1.80, .050)
TILT = -10.0
#: Blat sterowania: środek i nachylenie w stronę Pixa.
DECK = V(0, 1.075, .315)
DECK_TILT = 16.0

SIDE = [(-.42, .05), (.36, .05), (.36, .84), (.50, .93), (.50, 1.03), (.155, 1.155), (.125, 1.42), (-.015, 2.235), (.20, 2.30), (.235, 2.56), (-.34, 2.60), (-.42, 2.36)]


class Prism:
    """Blacha o dowolnym obrysie (z, y) i zaokrąglonych krawędziach."""
    wrap = True

    def __init__(self, outline, x, half, bevel=.012, radius=.03, side=1):
        pts = np.array(outline, float)
        fine = []
        n = len(pts)
        corners = []
        for i in range(n):
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]
            r = min(radius, np.linalg.norm(b - a) * .4, np.linalg.norm(c - b) * .4)
            p, q = b + unit(a - b) * r, b + unit(c - b) * r
            s = np.linspace(0, 1, 5)[:, None]
            corners.append(len(fine))
            fine += list(p * (1 - s) ** 2 + 2 * b * s * (1 - s) + q * s ** 2)
        fine = np.array(fine + [fine[0]])
        step = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(fine, axis=0), axis=1))])
        self.u, self.p = step / step[-1], fine
        t = unit(np.gradient(fine, axis=0))
        self.n = np.stack([t[:, 1], -t[:, 0]], 1)
        center = np.array([-.06, 1.2])
        self.center = center
        self.x, self.half, self.bevel, self.side = x, half, bevel, side
        self.size = (float(step[-1]) * .5, 1.5)
        self.breaks = np.array([0, .44, .47, .53, .56, 1])
        self.reference = .5
        self.extra_u = self.u

    def __call__(self, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        w = u - np.floor(u)
        p = np.stack([np.interp(w, self.u, self.p[:, k]) for k in (0, 1)], -1)
        n = np.stack([np.interp(w, self.u, self.n[:, k]) for k in (0, 1)], -1)
        t = np.interp(v, self.breaks, [-1, -1, -1, 1, 1, 1]) * self.half
        t = np.where((v > .44) & (v < .47), -self.half + self.bevel * (v - .44) / .03, t)
        t = np.where((v >= .47) & (v <= .53), np.interp(v, [.47, .53], [-self.half + self.bevel, self.half - self.bevel]), t)
        t = np.where((v > .53) & (v < .56), self.half - self.bevel * (.56 - v) / .03, t)
        inset = np.interp(v, [.44, .47, .53, .56], [self.bevel, 0, 0, self.bevel])
        k = np.interp(v, self.breaks, [0, 1, 1, 1, 1, 0])[..., None]
        q = p - n * inset[..., None]
        q = self.center + (q - self.center) * k
        return np.stack([self.x + t * self.side, q[..., 1], q[..., 0]], -1)


def cheek(x, side):
    """Płaska blacha boku między tylną a przednią krawędzią. Ma równy układ tekstury, więc pasy są ostre."""
    pts = np.array(SIDE)
    ys = np.linspace(.066, 2.55, 600)
    front = np.interp(ys, *np.array([(.05, .36), (.84, .36), (.93, .50), (1.03, .50), (1.155, .155), (1.42, .125), (2.235, -.015), (2.30, .20), (2.56, .235)]).T) - .016
    back = np.interp(ys, [.05, 2.36, 2.60], [-.42, -.42, -.34]) + .016
    # Górna krawędź lekko opada do przodu.
    top = lambda s: 2.584 - .036 * s

    def mid(s, t):
        s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
        w = s if side > 0 else 1 - s
        y = .066 + (top(w) - .066) * t
        a, c = np.interp(y, ys, back), np.interp(y, ys, front)
        return np.stack([np.full(s.shape, x), y, a + (c - a) * w], -1)
    shape = Slab(mid, (.80, 2.5), .004)
    shape.breaks = np.unique(np.concatenate([shape.breaks, [(y - .066) / 2.5 for y in (.84, .93, 1.03, 1.155, 1.42, 2.235, 2.30, 2.36)]]))
    return shape


def box(b, name, at, size, tone, paint=None, axis=None, f=.008, bone='Root', **more):
    """Skrzynka: `size` to szerokość X, głębokość Z i wysokość Y od spodu."""
    w, d, h = size
    ax = frame((0, 1, 0), (0, 0, 1)) if axis is None else axis
    b.add(name, bone, Loft([R(0, 0, 0, p=12), R(0, w / 2 - f, d / 2 - f, f * .5, p=12), R(f, w / 2, d / 2, f, p=12), R(h - f, w / 2, d / 2, f, p=12), R(h, w / 2 - f, d / 2 - f, f * .5, p=12), R(h, 0, 0, p=12)], at=at, axis=ax), tone, paint, **more)


def livery(T):
    """Boki: turkus, skośne pasy i piaskowe pole u góry, wszystko mocno zużyte."""
    y, z = T.p[..., 1], T.p[..., 2]
    line = y + z * .9
    T.zone(np.minimum(line - 1.62, 1.80 - line), 'pink', width=.006)
    T.zone(np.minimum(line - 1.84, 1.93 - line), 'sand', width=.006)
    T.zone(np.minimum(line - 1.97, 2.0 - line), 'dark', width=.005)
    T.zone(.16 - y, 'dark', width=.006)
    T.tint(smooth(.55, .1, y) * (.35 + .65 * fbm(T.p, .25, 3, 3)), '2a1d14', .55)


def build():
    b = Body('Arcade')
    b.bone('Root', '', (0, 0, 0))
    for s in (1, -1):
        b.add(f'bok{s}', 'Root', Prism(SIDE, s * .465, .026, side=s), 'panel', chart='bok', density=.22)
        b.add(f'blacha{s}', 'Root', cheek(s * .4925, s), 'panel', livery, chart='blacha', density=.62)
        b.add(f'policzek{s}', 'Root', cheek(s * .4375, -s), 'panel', livery, chart='policzek', density=.35)
    # Skrzynia między bokami.
    box(b, 'skrzynia', V(0, .10, -.045), (.90, .74, .76), 'dark', density=.55)
    box(b, 'cokół', V(0, .0, -.03), (.86, .70, .12), 'plastic', density=.4)
    box(b, 'tył', V(0, .80, -.265), (.90, .27, 1.72), 'dark', density=.35)
    box(b, 'dach', V(0, 2.44, -.085), (.90, .56, .125), 'dark', density=.5)
    front(b)
    deck(b)
    screen(b)
    marquee(b)
    for s in (1, -1):
        for y, z in ((.30, .26), (.70, .26), (.30, -.32), (1.4, -.30), (2.2, -.30), (2.45, .10)):
            screw(b, f'śruba{s}{y}{z}', 'Root', V(s * .4915, y, z), V(s, 0, 0), .013, 'stal', lods=(0, 1))
    # Gruby przewód zasilający znika w złomie za automatem.
    b.add('kabel', 'Root', Loft([R(0, .022), R(1.05, .022)], path=Path([(.30, .16, -.36), (.36, .10, -.50), (.52, .03, -.55), (.72, .025, -.46), (.95, .02, -.52)], up=(0, 1, 0))), 'rubber', density=.6)
    for part in b.parts:
        if '_shape' not in part.__dict__:
            part._shape = {1: tessellate(part.surface, 1, .22), 2: tessellate(part.surface, 2, .4)}
    return b


def front(b):
    """Drzwiczki na żetony z dwoma świecącymi szczelinami, kratka i osłona dolna."""
    z = .325
    ax = frame((0, 0, 1), (0, 1, 0))
    b.add('drzwiczki', 'Root', Loft([R(-.01, .205, .235, p=12), R(.012, .205, .235, .004, p=12), R(.020, .195, .225, .004, p=12), R(.020, .180, .210, .003, p=12), R(.013, .176, .206, .003, p=12), R(.013, 0, 0, p=12)], at=V(0, .46, z), axis=ax), 'stal', density=.9)
    for s in (1, -1):
        at = V(s * .078, .53, z + .013)
        b.add(f'wrzutnia{s}', 'Root', Loft([R(-.004, .052, .070, p=10), R(.018, .052, .070, .004, p=10), R(.022, .046, .064, .003, p=10), R(.022, 0, 0, p=10)], at=at, axis=ax), 'plastic', chart='wrzutnia', density=1.1)
        b.add(f'szczelina{s}', 'Root', Loft([R(.018, .030, .038, p=9), R(.026, .030, .038, .003, p=9), R(.027, 0, 0, p=9)], at=at + V(0, .012, 0), axis=ax), 'amber', lambda T: T.fill((np.abs(T.x) < .0035) & (np.abs(T.y) < .024), 'black'), chart='szczelina', density=1.4)
        b.add(f'zwrot{s}', 'Root', Loft([R(.0, .040, .028, p=9), R(.012, .040, .028, .003, p=9), R(.012, .034, .022, .002, p=9), R(-.002, .032, .020, .002, p=9), R(-.002, 0, 0, p=9)], at=at + V(0, -.155, 0), axis=ax), 'stal', chart='zwrot', density=1.1)
    b.add('zamek', 'Root', Loft([R(.0, .016), R(.012, .016, f=.003), R(.012, .008, f=.002), R(.008, 0)], at=V(0, .43, z + .013), axis=ax), 'brass', density=1.2)
    for i in range(7):
        b.add(f'żebro{i}', 'Root', Loft([R(-.16, .010, .007, p=5), R(.16, .010, .007, p=5)], at=V(0, .685 + i * .020, z + .006), axis=LEFT), 'plastic', chart='żebro', density=.6, lods=(0, 1))
    for s in (1, -1):
        b.add(f'listwa{s}', 'Root', Loft([R(-.36, .012, .009, p=4), R(.36, .012, .009, p=4)], at=V(s * .415, .48, z + .010), axis=UP), 'aqua', chart='listwa', density=.5)


def deck(b):
    """Pulpit z obrzeżem. Dżojstik po lewej i przyciski po prawej ręce Pixa."""
    n = rot('x', DECK_TILT) @ V(0, 1, 0)
    along = rot('x', DECK_TILT) @ V(0, 0, 1)
    ax = frame(n, along)

    def art(T):
        # Oś a bryły biegnie w lewo, więc wzór liczy się z położenia w świecie.
        x, z = T.p[..., 0], T.p[..., 2]
        r1 = np.hypot(x + .20, (z - .325) * 1.04)
        T.zone(np.minimum(r1 - .098, .120 - r1), 'pink', width=.004)
        r2 = np.hypot(x - .20, (z - .325) * 1.04)
        T.zone(np.minimum(r2 - .150, .165 - r2), 'aquapaint', width=.004)
        T.zone(np.minimum(.012 - np.abs(z - .478), .40 - np.abs(x)), 'sand', width=.003)
    MATERIALS['aquapaint'] = ('2f8f97', 0, .40, 'enamel', .8, .8)
    b.add('pulpit', 'Root', Loft([R(-.10, 0, 0, p=12), R(-.10, .43, .165, .004, p=12), R(-.006, .435, .178, .006, p=12), R(.0, .428, .171, .004, p=12), R(.0, 0, 0, p=12)], at=DECK, axis=ax), 'dark', density=.6)

    def top(s, t):
        s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
        return DECK + n * .0005 + np.stack([(.5 - s) * .846, np.zeros(s.shape), np.zeros(s.shape)], -1) + along * ((t - .5) * .334)[..., None]
    b.add('nadruk', 'Root', Slab(top, (.846, .334), .003), 'dark', art, density=1.7)
    b.add('krawędź', 'Root', Loft([R(-.44, .026, .036, p=5), R(.44, .026, .036, p=5)], at=V(0, .985, .485), axis=LEFT), 'stal', density=.7)
    up = lambda x, z, lift=0: DECK + along * z + V(x, 0, 0) + n * lift
    # Dżojstik.
    at = up(-.20, .01)
    b.add('kołnierz', 'Root', Loft([R(-.004, .058), R(.004, .058, f=.003), R(.008, .048, f=.003), R(.012, .034, f=.003), R(.012, 0)], at=at, axis=ax), 'stal', density=1.4)
    b.add('mieszek', 'Root', Loft([R(.006, .036), R(.016, .034, f=.004), R(.022, .026, f=.004), R(.030, .024, f=.004), R(.036, .016, f=.004), R(.040, 0)], at=at, axis=ax), 'rubber', density=1.4, group='stick')
    b.add('drążek', 'Root', Loft([R(.02, .0095), R(.112, .0095)], at=at, axis=ax), 'stal', density=1.2, group='stick')
    b.add('kula', 'Root', Loft([R(.098, .012), R(.102, .022, f=AUTO), R(.128, .034, f=AUTO), R(.154, .022, f=AUTO), R(.161, 0)], at=at, axis=ax), 'red', density=1.6, group='stick', finer=1.4)
    for name, x, z, tone, r in (('buttonA', .135, .035, 'red', .034), ('buttonB', .255, -.005, 'yellow', .034), ('buttonS', .36, -.105, 'white', .020)):
        at = up(x, z)
        b.add(name + '_obręcz', 'Root', Loft([R(-.004, r * 1.32), R(.006, r * 1.32, f=.003), R(.010, r * 1.18, f=.003), R(.006, r * 1.04, f=.002), R(-.002, r * 1.04)], at=at, axis=ax), 'plastic', chart='obręcz' if r > .03 else 'obręcz_s', density=1.4)
        b.add(name, 'Root', Loft([R(-.004, r), R(.012, r, f=.004), R(.0165, r * .8, f=AUTO), R(.0155, r * .3, f=AUTO), R(.0152, 0)], at=at, axis=ax), tone, density=1.6, group=name, finer=1.3)


def screen(b):
    n = rot('x', TILT) @ V(0, 0, 1)
    ax = frame(n, (0, 1, 0))
    b.add('rama', 'Root', Loft([R(-.06, .438, .410, p=14), R(.004, .438, .410, .008, p=14), R(.012, .424, .396, .006, p=14), R(.012, .410, .324, .006, p=12), R(-.036, .398, .300, .006, p=11), R(-.052, .394, .296, p=11)], at=SCREEN, axis=ax), 'plastic',
          lambda T: T.fill((T.t > .002) * 1.0, 'dark'), density=1.0, finer=1.2)
    for s in (1, -1):
        for y in (.362, -.362):
            screw(b, f'śruba_ekranu{s}{y}', 'Root', SCREEN + ax @ V(s * .398, y, .012), n, .011, 'stal', lods=(0, 1))
        b.add(f'pasek_ekranu{s}', 'Root', Loft([R(-.30, .008, .006, p=4), R(.30, .008, .006, p=4)], at=SCREEN + ax @ V(0, s * .362, .012), axis=frame(ax[:, 0], n)), 'aqua', chart='pasek_ekranu', density=.6)
    # Kratka głośnika między pulpitem a ekranem.
    m = unit(V(0, .22, 1))
    fx = frame(m, (0, 1, 0))
    b.add('głośnik', 'Root', Loft([R(-.05, .435, .125, p=14), R(.0, .435, .125, .006, p=14), R(.004, .428, .118, .003, p=14), R(.004, 0, 0, p=14)], at=V(0, 1.285, .118), axis=fx), 'dark', density=.8)
    for i in range(9):
        b.add(f'szpara{i}', 'Root', Loft([R(-.13, .006, .004, p=4), R(.13, .006, .004, p=4)], at=V(0, 1.285, .118) + fx @ V(0, (i - 4) * .018, .005), axis=LEFT), 'plastic', chart='szpara', density=.5, lods=(0, 1))


def marquee(b):
    n = unit(V(0, -.13, 1))
    ax = frame(n, (0, 1, 0))
    b.add('szyld', 'Root', Loft([R(-.30, .438, .118, p=14), R(.004, .438, .126, .006, p=14), R(.010, .430, .118, .004, p=14), R(.010, .412, .100, .004, p=13), R(-.004, .406, .094, .003, p=13), R(-.006, 0, 0, p=13)], at=V(0, 2.425, .195), axis=ax), 'dark', density=.7)


POSE = lambda: {}
_N = rot('x', DECK_TILT) @ V(0, 1, 0)
_A = rot('x', DECK_TILT) @ V(0, 0, 1)
_up = lambda x, z: DECK + _A * z + V(x, 0, 0)
NODES = {
    'stick': (_up(-.20, .01), _N, -_A, {}),
    'buttonA': (_up(.135, .035), _N, -_A, {}),
    'buttonB': (_up(.255, -.005), _N, -_A, {}),
    'buttonS': (_up(.36, -.105), _N, -_A, {}),
}
_ = (AUTO, FRONT)
