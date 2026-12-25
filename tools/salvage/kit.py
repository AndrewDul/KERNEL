"""Wspólne części modeli z odzysku. Bryły i atlas pochodzą z paczki KERNEL_The_Bin_Quality_Lab.

Układ urządzenia na stole: X w prawo, Y w górę, Z w stronę siedzącego Pixa, metry gry. Urządzenie leży
otwieraną stroną do góry. Każda czynność z src/game/salvage/graphs.ts ma własny węzeł o tej samej nazwie
(kilka śrub: `nazwa_1`, `nazwa_2`), a lokalna oś +Z węzła wskazuje, w którą stronę element wychodzi.
"""
from contextlib import contextmanager
from scipy.spatial.transform import Rotation as R
from parts import *
import mesh

UP = (-90, 0, 0)          # lokalna oś Z w górę, lokalna Y w głąb stołu
FRONT = (0, 0, 0)
BACK = (0, 180, 0)
RIGHT = (0, 90, 0)
LEFT = (0, -90, 0)
DOWN = (90, 0, 0)


def up(s, p):
    return s.at(p, UP)


def plate(s, p, size, tile, r=.012, b=.004, steps=4, lim=2, face=None):
    """Płyta leżąca na stole. `size` to X, Y (grubość), Z; `p` to jej środek."""
    with up(s, p):
        case(s, (0, 0, 0), (size[0], size[2], size[1]), tile, r, b, steps, face, lim=lim)


def head(s, r, tile=al):
    """Łeb śruby z podkładką, oś +Z na zewnątrz."""
    s.cyl((0, 0, -.001), r * 1.38, .003, seal, segs=14, limit=0)
    s.cyl((0, 0, .002), r, .007, tile, cap=screw, segs=14)
    s.cyl((0, 0, -.014), r * .5, .026, steel, segs=8, limit=0)


def screws(s, name, places, r=.0095, a=UP, tile=al, of=None):
    extra = {'of': of} if of else {}
    for i, p in enumerate(places):
        with s.node(name if len(places) == 1 else f'{name}_{i + 1}', p, a, **extra):
            with s.at((0, 0, 0), (0, 0, s.r.randrange(90))):
                head(s, r, tile)


def nuts(s, name, places, r=.018, a=UP, of=None):
    """Sworznie z sześciokątnym łbem pod klucz."""
    extra = {'of': of} if of else {}
    for i, p in enumerate(places):
        with s.node(name if len(places) == 1 else f'{name}_{i + 1}', p, a, **extra):
            s.cyl((0, 0, 0), r * 1.45, .004, seal, segs=18)
            q = np.arange(6) * pi / 3 + .3
            n = np.stack([np.cos(q), np.sin(q)], 1)
            with s.at((0, 0, .010)):
                extrude(s, n * r, n, .017, brass, .0025, 'Shell', al)
            s.cyl((0, 0, .02), r * .42, .006, steel, segs=12, limit=0)
            s.cyl((0, 0, -.02), r * .5, .04, steel, segs=8, limit=0)


@contextmanager
def into(s, name):
    """Dokłada bryły do istniejącego węzła, choć położenia podaje się nadal w układzie urządzenia."""
    if name is None:
        yield
        return
    j = s.idx[name]
    node = s.nodes[j]
    turn = R.from_quat(node['rotation']).as_matrix()
    before = s.current, s.a, s.o
    s.current, s.a, s.o = j, turn.T, -turn.T @ np.array(node['translation'])
    yield
    s.current, s.a, s.o = before


def plug(s, name, p, start, of, size=(.05, .022, .024), tile=iv, wire=violet, r=.0062, a=UP, pins=True, on=None):
    """Wtyczka w gnieździe części `on`. Przewód od `start` do wtyczki rysuje gra, więc podąża za dłonią."""
    w, h, d = size
    with into(s, on):
        socket(s, p, size, a)
    with s.node(name, p, a, of=of, wire=[*start, r, wire], size=[w, h, d]):
        case(s, (0, 0, d / 2 + .003), (w, h, d), tile, min(h, w) * .22, .0025, 3)
        case(s, (0, h * .5, d * .55), (w * .42, .006, d * .62), tile, .002, .001, 2, lim=1)
        if pins:
            k = max(2, round(w / .014))
            for i in range(k):
                s.box(((i - (k - 1) / 2) * w * .84 / k, 0, d + .0035), (w * .5 / k, h * .45, .0022), ink, limit=0)
        for i in (-1, 1):
            s.cyl((i * w * .2, 0, d + .006), r * .95, .014, wire, segs=8, limit=1)


def socket(s, p, size, a=UP):
    w, h, _ = size
    with s.at(p, a):
        case(s, (0, 0, .002), (w * 1.16, h * 1.28, .010), ink, .004, .002, 3)
        for i in range(max(2, round(w / .014))):
            k = max(2, round(w / .014))
            s.box(((i - (k - 1) / 2) * w * .84 / k, 0, .0085), (.0035, h * .4, .004), gold, limit=0)


def latch(s, name, places, size=(.034, .014, .02), tile=brass, turn=-62, a=UP, of=None):
    """Zatrzask na osi. Gra obraca go wokół lokalnej osi X o `turn` stopni."""
    w, h, d = size
    extra = {'of': of} if of else {}
    for i, p in enumerate(places):
        spin = a
        if len(p) == 4:
            p, spin = p[:3], p[3]
        with s.node(name if len(places) == 1 else f'{name}_{i + 1}', p, spin, turn=turn, **extra):
            s.cyl((0, 0, 0), h * .42, w * 1.12, steel, 0, segs=12)
            case(s, (0, h * .15, d * .5), (w, h * .55, d), tile, h * .2, .0022, 3)
            case(s, (0, h * .5, d * .92), (w * .8, h * .8, d * .26), tile, h * .2, .002, 3, lim=1)


def blobs(s, name, places, r=.0042, a=UP, of=None):
    """Luty: lśniące kropelki wokół nóżek. Po odlutowaniu znikają razem z węzłem."""
    n = len(places)
    middle = np.mean(np.array(places, float), 0)
    extra = {'of': of} if of else {}
    with s.node(name, middle, a, **extra):
        inverse = rot(*a).T
        for p in places:
            q = inverse @ (np.array(p, float) - middle)
            s.cyl((q[0], q[1], .0012), r, .0024, al, segs=8)
            s.cyl((q[0], q[1], .0032), r * .55, .0024, al, segs=8, limit=0)
    _ = n


def chip_block(s, p, size, tile=ink, legs=6, mark=None, a=UP, gold_legs=True):
    """Układ scalony z nóżkami po dwóch stronach. `size`: X, głębokość, grubość."""
    w, d, h = size
    with s.at(p, a):
        case(s, (0, 0, h * .55), (w, d, h), tile, .003, .0016, 2, mark)
        s.cyl((-w * .36, d * .3, h * 1.05), min(w, d) * .06, .001, seal, segs=8, limit=0)
        for i in range(legs):
            x = ((i + .5) / legs - .5) * w * .92
            for side in (-1, 1):
                s.box((x, side * (d / 2 + .002), h * .22), (w * .42 / legs, .006, h * .16), gold if gold_legs else al, limit=1)


def capacitor(s, p, r, h, tile=petrol, a=UP):
    with s.at(p, a):
        s.cyl((0, 0, h * .5), r, h, tile, segs=18, span=(0, .7))
        s.cyl((0, 0, h * .05), r * 1.05, h * .1, ink, segs=18, limit=1)
        s.cyl((0, 0, h + .0006), r * .82, .0015, al, segs=18, cap=al)
        s.box((r * .88, 0, h * .5), (r * .3, r * .7, h * .86), iv, limit=1)


def coil(s, p, r, h, a=UP, turns=5, tile=brass):
    with s.at(p, a):
        s.cyl((0, 0, h * .5), r * .72, h, steel, segs=16)
        for i in range(turns):
            z = h * (.14 + .72 * i / max(1, turns - 1))
            q = np.linspace(0, 2 * pi, 19)
            s.tube([(r * cos(t), r * sin(t), z) for t in q], h * .36 / turns, tile, segs=6, closed=False, limit=1)


def grille(s, p, w, h, rows, a=FRONT, tile=ink, deep=.004):
    with s.at(p, a):
        for i in range(rows):
            y = ((i + .5) / rows - .5) * h
            case(s, (0, y, 0), (w, h / rows * .46, deep), tile, h / rows * .22, .0012, 2, lim=1)


def rim(s, w, d, h, wall, tile, inner=None, r=.03, floor=.012, y=0, b=.006):
    """Otwarta od góry skrzynka: dno i zaokrąglona ściana. Wymiary zewnętrzne w X i Z."""
    inner = tile if inner is None else inner
    plate(s, (0, y + floor / 2, 0), (w - .004, floor, d - .004), tile, r, .003, 5)
    n0 = [6, 3, 2][s.l]
    q = np.concatenate([np.linspace(i * pi / 2, (i + 1) * pi / 2, n0 + 1) for i in range(4)])
    n = np.stack([np.cos(q), np.sin(q)], 1)
    c = np.repeat([[1, 1], [-1, 1], [-1, -1], [1, -1]], n0 + 1, 0) * [w / 2 - r, d / 2 - r]
    rows = [(0, 0, 0, tile), (0, h - b, 0, tile), (b * .3, h - b * .3, pi / 4, tile), (b, h, pi / 2, tile),
            (wall - b * .5, h, pi / 2, inner), (wall, h - b * .5, pi, inner), (wall, floor, pi, inner)]
    with s.at((0, y, 0), UP):
        prev = None
        for inset, z, t, tl in rows:
            ring = np.column_stack([c + n * max(.002, r - inset), np.full(len(c), z)])
            normal = np.column_stack([n * cos(t), np.full(len(c), sin(t))])
            if prev is not None:
                skin(s, prev[0], ring, tl, prev[1], normal)
            prev = ring, normal


def lid(s, w, d, h, wall, tile, inner=None, r=.03, top=.010, y=0, b=.008, under=True):
    """Pokrywa nałożona na skrzynkę: płyta z zagiętym brzegiem w dół. `y` to dolny brzeg."""
    inner = tile if inner is None else inner
    n0 = [7, 4, 2][s.l]
    q = np.concatenate([np.linspace(i * pi / 2, (i + 1) * pi / 2, n0 + 1) for i in range(4)])
    n = np.stack([np.cos(q), np.sin(q)], 1)
    c = np.repeat([[1, 1], [-1, 1], [-1, -1], [1, -1]], n0 + 1, 0) * [w / 2 - r, d / 2 - r]
    rows = [(wall, h - top, pi, inner), (wall, .002, pi, inner), (wall * .6, 0, -pi / 2, tile), (.002, 0, -pi / 2, tile), (0, .002, 0, tile),
            (0, h - b, 0, tile), (b * .29, h - b * .29, pi / 4, tile), (b, h, pi / 2, tile)]
    with s.at((0, y, 0), UP):
        prev = None
        for inset, z, t, tl in rows:
            ring = np.column_stack([c + n * max(.002, r - inset), np.full(len(c), z)])
            normal = np.column_stack([n * cos(t), np.full(len(c), sin(t))])
            if prev is not None:
                skin(s, prev[0], ring, tl, prev[1], normal)
            prev = ring, normal
        # Wierzch i spód jako jedna gładka płyta.
        for z, side, tl, inset in ((h, 1, tile, b), (h - top, -1, inner, wall)):
            if side < 0 and not under:
                continue
            ring = c + n * max(.002, r - inset)
            p = np.column_stack([np.vstack([ring, [[0, 0]]]), np.full(len(ring) + 1, z)])
            u = np.column_stack([.5 + p[:, 0] / w, .5 - side * p[:, 1] / d])
            k = len(ring)
            s.add(p, [(k, i, (i + side) % k) for i in range(k)], tl, u, np.tile([0, 0, side], (k + 1, 1)))


def rivets(s, places, r=.006, a=UP, tile=brass, lim=1):
    for p in places:
        with s.at(p, a, limit=lim):
            s.cyl((0, 0, .001), r, .004, tile, segs=10)


def wires(s, path, tiles, r=.005, spread=.011, lim=2, curves=22):
    """Pęk stałych przewodów, które nie są osobną czynnością."""
    path = np.array(path, float)
    for i, tile in enumerate(tiles):
        shift = np.array([0, 0, (i - (len(tiles) - 1) / 2) * spread])
        harness(s, path + shift, r, tile, curves, 7, (), lim)


def board(s, p, size, tile=pcb, holes=True):
    """Zielona płytka ze złoconymi otworami w rogach."""
    w, t, d = size
    x, y, z = p
    plate(s, p, size, tile, .008, .0015, 3)
    if holes:
        for i in (-1, 1):
            for j in (-1, 1):
                with up(s, (x + i * (w / 2 - .016), y + t / 2, z + j * (d / 2 - .016))):
                    s.cyl((0, 0, .0004), .0105, .0016, gold, segs=14, limit=1)


__all__ = [n for n in dir() if not n.startswith('_')]
