"""Świat wewnątrz systemu: mury z zer i jedynek, ściany z płyt, dachy z podzespołów i kable.

Kamera w grze ma stały kierunek, dlatego domy znają go w swoim układzie (`Model.view`). Bogate
elementy powstają tylko na powierzchniach, które kamera może zobaczyć. Reszta to płaskie tło.
"""
import numpy as np

from circuits import GLYPHS, PARTS
from mesh import CHROME, GLOW, LIME, PARTS_LAYER, PCB, PLASTIC, PRINT, TEAL, TILE, rot, unit

#: Rysunek płyty drukowanej powtarza się co pięć metrów, więc ścieżki mają około 3 cm.
PCB_TILE = 5.


def lin(*c):
    """Barwa z liniowych składowych. Shader podnosi zapisany mnożnik do kwadratu."""
    return np.sqrt(np.asarray(c, float))


BOARDS = dict(green=lin(.012, .1, .045), blue=lin(.012, .06, .22), black=lin(.014, .018, .02), teal=lin(.01, .11, .11), red=lin(.2, .022, .02))
STONES = dict(stone=[(1.1, 1.06, .98), (.98, .94, .86), (1.16, 1.12, 1.05), (1.04, .96, .84)], brick=[(.84, .5, .39), (.76, .42, .32), (.92, .58, .45), (.7, .37, .29)],
              cream=[(1.18, 1.08, .86), (1.1, .98, .74), (1.24, 1.16, .96), (1.06, .92, .7)], white=[(1.2, 1.18, 1.12), (1.12, 1.1, 1.04), (1.26, 1.23, 1.17), (1.08, 1.04, .96)],
              honey=[(1.2, 1.0, .68), (1.08, .86, .56), (1.26, 1.1, .8), (1.02, .82, .56)])
KEYS = dict(red=[(.5, .1, .05), (.58, .14, .07), (.42, .075, .04), (.62, .2, .1)], dark=[(.05, .07, .075), (.07, .1, .11), (.04, .05, .055), (.06, .14, .15)],
            teal=[(.06, .24, .23), (.08, .3, .28), (.05, .18, .18), (.1, .34, .3)], cream=[(.62, .54, .4), (.7, .62, .47), (.54, .46, .33), (.36, .28, .2)],
            amber=[(.62, .3, .06), (.7, .37, .09), (.54, .24, .045), (.6, .42, .16)], plum=[(.24, .1, .22), (.3, .13, .27), (.19, .075, .18), (.34, .18, .3)])
LETTERS = ['K', 'E', 'R', 'N', 'L', 'P', 'I', 'X', '0', '1', '<', '#', '>', '/', '{', '}', 'M', 'O', '0', '1']
ALU = lin(.62, .65, .68)
GOLD = lin(.86, .55, .16)
CU = lin(.8, .36, .16)
DARK_IC = lin(.03, .032, .037)


def seen(m, normal, least=.05):
    """Czy kamera może zobaczyć powierzchnię o tej normalnej (układ bieżący)."""
    view = getattr(m, 'view', None)
    return view is None or float(m.a @ np.asarray(normal, float) @ view) > least


def cull(m, idx, n):
    """Trójkąty odwrócone od kamery znikają z drobnych elementów."""
    view = getattr(m, 'view', None)
    if view is None:
        return idx
    return idx[((n[idx].sum(1) @ m.a.T) @ view) > -.12]


# --- cyfry ---
def _digit(kind, level):
    """Wzór cyfry w polu 1 × 1 i głębokości 1: wierzchołki, trójkąty i normalne."""
    if kind == 0:
        k = (14, 9)[level]
        q = np.arange(k) * 2 * np.pi / k + .1
        sup = lambda rx, ry: np.stack([np.sign(np.cos(q)) * np.abs(np.cos(q)) ** .82 * rx, np.sign(np.sin(q)) * np.abs(np.sin(q)) ** .82 * ry], 1)
        out = np.stack([np.cos(q), np.sin(q)], 1)
        z = np.zeros((k, 1))
        rings = [(sup(.475, .48), 0, np.c_[out, z]), (sup(.475, .48), .74, np.c_[out, z + .5]), (sup(.39, .42), 1, np.c_[out * .2, z + 1]),
                 (sup(.24, .3), 1, np.c_[-out * .2, z + 1]), (sup(.17, .24), .3, np.c_[-out, z + .3])]
        if level:
            rings = [rings[0], rings[2], rings[3], rings[4]]
        faces = []
    else:
        o = np.array([(-.38, -.48), (.42, -.48), (.42, -.33), (.17, -.33), (.17, .48), (-.08, .48), (-.4, .3), (-.4, .12), (-.12, .22), (-.12, -.33), (-.38, -.33)])
        e = unit(np.roll(o, -1, 0) - o)
        nn = np.stack([e[:, 1], -e[:, 0]], 1)
        w = unit(nn + np.roll(nn, 1, 0))
        k = len(o)
        z = np.zeros((k, 1))
        inner = o - w * np.array([.07, .05])
        rings = [(o, 0, np.c_[w, z]), (o, .76, np.c_[w, z + .5]), (inner, 1, np.c_[w * .2, z + 1])]
        if level:
            rings = [rings[0], (inner, 1, rings[2][2])]
        b = (len(rings) - 1) * k
        faces = [(b + 0, b + 1, b + 2), (b + 0, b + 2, b + 3), (b + 0, b + 3, b + 9), (b + 0, b + 9, b + 10), (b + 9, b + 3, b + 4), (b + 9, b + 4, b + 8), (b + 8, b + 4, b + 5), (b + 8, b + 5, b + 6), (b + 8, b + 6, b + 7)]
    v = np.vstack([np.c_[p, np.full(k, h)] for p, h, _ in rings])
    n = unit(np.vstack([r[2] for r in rings]))
    f = list(faces)
    for r in range(len(rings) - 1):
        for i in range(k):
            j = (i + 1) % k
            a, b_, c, d = r * k + i, r * k + j, (r + 1) * k + j, (r + 1) * k + i
            f += [(a, b_, c), (a, c, d)]
    return v, np.array(f), n


DIGITS = {(k, l): _digit(k, l) for k in (0, 1) for l in (0, 1)}


def digits(m, L, y0, y1, holes, spec, seed=0, top=None, z=-.08, depth=.09, w=.262, h=.36):
    """Mur ułożony z kamiennych zer i jedynek. Cyfry przy otworach zwężają się do krawędzi."""
    r = np.random.default_rng(seed * 7 + 11)
    nx, ny = max(1, round(L / w)), max(1, round((y1 - y0) / h))
    w, h = L / nx, (y1 - y0) / ny
    i, k = (a.ravel() for a in np.meshgrid(np.arange(nx), np.arange(ny)))
    lo = np.stack([i * w - L / 2, y0 + k * h], 1)
    hi = lo + (w, h)
    keep = np.ones(len(lo), bool)
    for ox, oy, ow, oh in holes:
        a, b = np.array([ox - ow / 2, oy]), np.array([ox + ow / 2, oy + oh])
        cross = ((np.minimum(hi, b) - np.maximum(lo, a)) > .01).all(1)
        for t in np.where(cross)[0]:
            left, right, down, up = a[0] - lo[t, 0], hi[t, 0] - b[0], a[1] - lo[t, 1], hi[t, 1] - b[1]
            best = max((left / w, 0), (right / w, 1), (down / h, 2), (up / h, 3))
            if best[0] < .42:
                keep[t] = False
            elif best[1] == 0:
                hi[t, 0] = a[0]
            elif best[1] == 1:
                lo[t, 0] = b[0]
            elif best[1] == 2:
                hi[t, 1] = a[1]
            else:
                lo[t, 1] = b[1]
    if top is not None:
        keep &= top(lo[:, 0]) > hi[:, 1] + .03
        keep &= top(hi[:, 0]) > hi[:, 1] + .03
    kind = r.integers(0, 2, len(lo))
    lit = np.zeros(len(lo), bool)
    grid = np.arange(nx * ny).reshape(ny, nx)
    for c in range(nx):
        if r.random() < spec.get('lit', .34):
            a = r.integers(0, max(1, ny - 2))
            lit[grid[a:a + r.integers(2, 6), c]] = True
    stone = np.array(STONES[spec.get('stone', 'stone')])
    tint = stone[r.integers(0, len(stone), len(lo))] * r.uniform(.86, 1.1, (len(lo), 1))
    glow = (np.array(spec.get('light', TEAL)) * .5 + .1) * r.uniform(.72, 1.12, (len(lo), 1))
    if m.level == 2:
        ok = keep
        flat = np.where(lit[:, None], glow * 1.1, tint * spec.get('flat', .78))
        glyphs(m, np.c_[(lo + hi) / 2, np.full(len(lo), z + .05)][ok], (hi - lo)[ok] * [1.3, 1.2], [str(v) for v in kind[ok]], flat[ok], 1.)
        return
    for d in (0, 1):
        v, f, n = DIGITS[d, m.level]
        for on in (False, True):
            q = np.where(keep & (kind == d) & (lit == on))[0]
            if len(q) == 0:
                continue
            c, s = (lo[q] + hi[q]) / 2, hi[q] - lo[q]
            p = np.empty((len(q), len(v), 3))
            p[..., :2] = c[:, None] + v[None, :, :2] * s[:, None] * [.93, .94]
            p[..., 2] = z + v[None, :, 2] * (depth + r.uniform(-.012, .006, len(q))[:, None])
            g = cull(m, f, n)
            idx = (g[None] + (np.arange(len(q)) * len(v))[:, None, None]).reshape(-1, 3)
            uv = (p[..., :2] + p[..., 2:] * .7) / TILE + r.random((len(q), 1, 2)) * 3
            t = np.repeat(glow[q] if on else tint[q], len(v), 0)
            m.add(p.reshape(-1, 3), idx, uv.reshape(-1, 2), GLOW if on else LIME, np.tile(n, (len(q), 1)), t)


def glyphs(m, o, size, words, tint, amount=0., X=(1, 0, 0), Y=(0, 1, 0), layer=PRINT):
    """Płaskie nadruki. `amount` 0 to jasny znak na tle `tint`, a 1 znak w barwie `tint` na ciemnym tle."""
    o = np.atleast_2d(np.asarray(o, float))
    k = len(o)
    size = np.broadcast_to(np.asarray(size, float), (k, 2))
    X, Y = (np.broadcast_to(np.asarray(v, float), (k, 3)) for v in (X, Y))
    S = np.array([(-.5, -.5), (.5, -.5), (.5, .5), (-.5, .5)])
    p = o[:, None] + X[:, None] * (S[None, :, :1] * size[:, None, :1]) + Y[:, None] * (S[None, :, 1:] * size[:, None, 1:])
    c = np.array([GLYPHS[v] for v in words])
    uv = np.stack([c[:, None, 0] + (S[None, :, 0] + .5) * c[:, None, 2], c[:, None, 1] + (.5 - S[None, :, 1]) * c[:, None, 3]], -1)
    idx = (np.array([(0, 1, 2), (0, 2, 3)])[None] + np.arange(k)[:, None, None] * 4).reshape(-1, 3)
    t = np.repeat(np.broadcast_to(tint, (k, 3)), 4, 0)
    m.add(p.reshape(-1, 3), idx, uv.reshape(-1, 2), layer, np.repeat(np.cross(X, Y), 4, 0), t, 0, amount)


def plates(m, o, X, Y, Z, w, h, d, part, side=PLASTIC, edge=DARK_IC, crop=(0, 0, 1, 1), tint=1., flat=False, taper=1.):
    """Płytki z obrazkiem z atlasu na wierzchu. `o` leży pośrodku spodu, `crop` to wycinek obrazka."""
    o = np.asarray(o, float).reshape(-1, 3)
    k = len(o)
    if k == 0:
        return
    X, Y, Z = (np.broadcast_to(np.asarray(v, float), (k, 3)) for v in (X, Y, Z))
    S = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)]) / 2
    low = o[:, None] + X[:, None] * S[None, :, :1] * w + Y[:, None] * S[None, :, 1:] * h
    up = o[:, None] + (X[:, None] * S[None, :, :1] * w + Y[:, None] * S[None, :, 1:] * h) * taper + Z[:, None] * d
    a, b, c, e = PARTS[part]
    U = a + c * (crop[0] + (S[:, 0] + .5) * (crop[2] - crop[0]))
    V = b + e * (crop[1] + (.5 - S[:, 1]) * (crop[3] - crop[1]))
    quad = np.array([(0, 1, 2), (0, 2, 3)])
    idx = (quad[None] + np.arange(k)[:, None, None] * 4).reshape(-1, 3)
    t = np.repeat(np.broadcast_to(np.asarray(tint, float) if np.ndim(tint) else np.full(3, float(tint)), (k, 3)), 4, 0)
    m.add(up.reshape(-1, 3), idx, np.tile(np.stack([U, V], 1), (k, 1)), PARTS_LAYER, np.repeat(Z, 4, 0), t)
    if flat:
        return
    for i in range(4):
        j = (i + 1) % 4
        n = X * (S[i, 0] + S[j, 0]) + Y * (S[i, 1] + S[j, 1])
        if not seen(m, n[0], -.1):
            continue
        p = np.stack([low[:, i], low[:, j], up[:, j], up[:, i]], 1)
        m.add(p.reshape(-1, 3), idx, np.tile([[0, 0], [.1, 0], [.1, .02], [0, .02]], (k, 1)), side, np.repeat(n, 4, 0), np.asarray(edge, float))


def slabs(m, o, X, Y, w, h, layer, tint):
    """Drobne płaskie blaszki, na przykład nóżki układów."""
    S = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)]) / 2
    k = len(o)
    p = o[:, None] + (X * S[:, :1] * w + Y * S[:, 1:] * h)[None]
    idx = (np.array([(0, 1, 2), (0, 2, 3)])[None] + np.arange(k)[:, None, None] * 4).reshape(-1, 3)
    m.add(p.reshape(-1, 3), idx, np.tile(S * .05, (k, 1)), layer, np.tile(np.cross(X, Y), (4 * k, 1)), tint)


# --- ściany ---
def skin(m, L, y0, y1, holes, spec, seed=0, top=None, corners=True):
    """Lico ściany w wybranym stylu. Zwraca cofnięcie lica względem Z = 0."""
    from kit import panel
    near = seen(m, (0, 0, 1))
    if spec['look'] == 'digits':
        back = -.08 if near else 0
        mortar = spec.get('mortar', (.5, .46, .42))
        panel(m, L - (.12 if near and corners else 0), y0, y1, back, holes, 0, tint=mortar if near else STONES[spec.get('stone', 'stone')][1], bump=0, top=top, seed=seed)
        if near:
            start = max(y0, .5) if y0 < 1 else y0
            wide = L - (.2 if corners else 0)
            digits(m, wide, start, y1, holes, spec, seed, top)
            if corners:
                n = max(1, round((y1 - start) / .3))
                y = start + (np.arange(n) + .5) * (y1 - start) / n
                tone = np.array(STONES[spec.get('stone', 'stone')])
                for s in (-1, 1):
                    m.boxes(np.c_[np.full(n, s * (L / 2 - .055)), y, np.full(n, -.055)], (.13, (y1 - start) / n - .012, .13), LIME, .016, tint=tone[np.arange(n) % len(tone)], vary=.1)
        return -back
    tint = BOARDS[spec['board']]
    circuit(m, L, y0, y1, 0, holes, tint, top, seed)
    if near and m.level < 2:
        components(m, L, max(y0, .55) if y0 < 1 else y0, y1, holes, seed, top)
    return 0.


def circuit(m, L, y0, y1, z, holes, tint, top=None, seed=0):
    """Goła płyta drukowana z rysunkiem ścieżek."""
    from kit import panel
    mark = len(m.parts.get((m.part, 'Solid'), []))
    panel(m, L, y0, y1, z, holes, PCB, tint=tint, bump=0, top=top, seed=seed)
    item = list(m.parts[(m.part, 'Solid')][mark])
    item[2] = item[2] * TILE / PCB_TILE
    m.parts[(m.part, 'Solid')][mark] = tuple(item)


def components(m, L, y0, y1, holes, seed, top=None, step=.6):
    """Podzespoły przylutowane do ściany: układy, kondensatory, oporniki, gniazda i diody."""
    r = np.random.default_rng(seed * 13 + 5)
    nx, ny = max(1, round(L / step)), max(1, round((y1 - y0) / step))
    sets = {k: [] for k in ('ic', 'caps', 'res', 'led', 'slot', 'label')}
    for k in range(ny):
        for i in range(nx):
            x = (i + .5) * L / nx - L / 2 + r.uniform(-.07, .07)
            y = y0 + (k + .5) * (y1 - y0) / ny + r.uniform(-.06, .06)
            if any(abs(x - o[0]) < o[2] * (.5 if o[3] > 2.3 else 1.) + .28 and o[1] - .32 < y < o[1] + o[3] + .36 for o in holes):
                continue
            if top is not None and min(top(x - .25), top(x + .25)) < y + .24:
                continue
            if abs(x) > L / 2 - .24:
                continue
            sets[r.choice(['ic', 'caps', 'res', 'led', 'slot', 'label'], p=[.36, .18, .17, .12, .12, .05])].append((x, y))
    A = (1, 0, 0), (0, 1, 0), (0, 0, 1)
    c = [(x, y, 0) for x, y in sets['ic']]
    if c:
        plates(m, c, *A, .32, .23, .055, 'ic', edge=DARK_IC)
        if m.level == 0:
            c = np.array(c)
            legs = np.concatenate([c + [dx, s * .135, .012] for dx in np.linspace(-.125, .125, 6) for s in (-1, 1)])
            m.boxes(legs, (.02, .045, .02), CHROME, 0, tint=ALU, vary=0)
    for x, y in sets['caps']:
        for k in range(r.integers(1, 4)):
            with m.at((x - .1 + k * .1, y, 0), (90, 0, 0)):
                can(m, .038, .085, [lin(.02, .03, .09), lin(.03, .03, .035), lin(.12, .03, .02)][r.integers(3)])
    for x, y in sets['res']:
        n = r.integers(2, 5)
        o = np.array([(x + (k - (n - 1) / 2) * .075, y, .02) for k in range(n)])
        m.boxes(o, (.036, .12, .035), PLASTIC, .008, tint=lin(.55, .42, .24), vary=.1)
        m.boxes(np.r_[o + [0, .066, 0], o - [0, .066, 0]], (.04, .02, .038), CHROME, 0, tint=ALU, vary=0)
    for x, y in sets['led']:
        t = [TEAL, (.3, .95, .4), (1., .62, .24)][r.integers(3)]
        m.box((x, y, .02), (.05, .05, .04), GLOW, .01, tint=np.array(t) * .85)
        m.box((x, y, .008), (.1, .08, .016), PLASTIC, 0, tint=lin(.5, .48, .42))
    plates(m, [(x, y, 0) for x, y in sets['slot']], *A, .44, .1, .05, 'slot', edge=lin(.56, .52, .42))
    plates(m, [(x, y, 0) for x, y in sets['label']], *A, .24, .13, .008, 'label', edge=lin(.6, .56, .46))


def can(m, r, h, tint):
    """Kondensator wzdłuż osi Y od zera."""
    m.lathe([(r, 0), (r, h * .84), (r * .97, h * .87)], PLASTIC, 9, tint=tint)
    m.lathe([(r * .97, h * .87), (r * .9, h), (0, h)], CHROME, 9, tint=ALU)


# --- dachy ---
SHAPES = dict(cpu=(.575, .52, .5), chip=(.53, .47, .5), ram=(1.25, .33, 0.), ram2=(1.25, .33, 0.), keys=(.372, .36, .5))


def parts_roof(m, width, slope, base, axis_x, axis_s, normal, spec, seed=0, clip=None):
    """Połać ułożona z podzespołów. Dolny brzeg każdego zachodzi na niższy rząd."""
    base, X, S, N = (np.asarray(v, float) for v in (base, axis_x, axis_s, normal))
    kind = spec['roof']
    w, h, shift = SHAPES[kind]
    r = np.random.default_rng(seed + 29)
    ny = max(1, round((slope + .02) / h))
    h = (slope + .02) / ny
    nx = max(1, round(width / w))
    w = width / nx
    cells = []
    for k in range(ny):
        off = shift * (k % 2)
        for i in range(nx + (1 if off else 0)):
            a, b = (i - off) * w, (i - off + 1) * w
            if min(b, width) - max(a, 0) < w * .3:
                continue
            cells.append(((max(a, 0) + min(b, width)) / 2, (k + .5) * h, min(b, width) - max(a, 0)))
    c = np.array(cells)
    if clip is not None:
        c = c[clip(c[:, 0], c[:, 1])]
    if len(c) == 0:
        return
    flat = not seen(m, N, .12)
    t = .09
    Y, Z = S * np.cos(t) - N * np.sin(t), N * np.cos(t) + S * np.sin(t)
    if np.dot(np.cross(X, S), N) < 0:
        X, c[:, 0] = -X, -c[:, 0]
    o = base + c[:, :1] * X + c[:, 1:2] * S + N * .055
    size = c[:, 2]
    full = size > w * .9
    # Skrajne, przycięte elementy są węższe: każda szerokość rysuje się osobno.
    for ww in np.unique(size.round(3)):
        q = np.abs(size - ww) < .002
        _tiles(m, kind, o[q], X, Y, Z, ww - .015, h, spec, r, flat, full[q][0])


def _tiles(m, kind, o, X, Y, Z, w, h, spec, r, flat, full):
    k = len(o)
    vary = r.uniform(.86, 1.1, (k, 1)) * np.ones(3)
    if kind == 'cpu':
        plates(m, o, X, Y, Z, w, h + .05, .035, 'cpu', edge=lin(.03, .16, .07), tint=vary, flat=flat)
        if m.level < 2 and not flat:
            a = .125
            plates(m, o + Z * .035, X, Y, Z, w * .76, (h + .05) * .76, .05, 'cpu', CHROME, lin(.42, .43, .45), (a, a, 1 - a, 1 - a), vary * spec.get('lid', .5), taper=.95)
    elif kind == 'chip':
        plates(m, o, X, Y, Z, w * .94, h * .92, .07, 'chip', tint=vary * spec.get('chipglow', 1.25), flat=flat)
        if not flat and m.level < 2:
            n = 6 if m.level == 0 else 1
            for s in (-1, 1):
                for u in ((np.arange(n) + .5) / n - .5) * w * .9:
                    p = o + X * u + Y * (s * (h * .46 + .03)) + Z * .03
                    slabs(m, p, X, unit(Y - Z * s * .5), .038 if n > 1 else w * .8, .075, CHROME, CU)
    elif kind in ('ram', 'ram2'):
        e = lin(.02, .13, .06) if kind == 'ram' else lin(.015, .07, .2)
        plates(m, o, X, Y, Z, w, h + .05, .026, kind, edge=e, tint=vary, flat=flat)
        if m.level == 0 and not flat and full:
            for j in range(8):
                a = (26 + j * (1024 - 52) / 8) / 1024
                b = a + ((1024 - 52) / 8 - 18) / 1024
                plates(m, o + X * ((a + b) / 2 - .5) * w + Y * (.065 * (h + .05)) + Z * .026, X, Y, Z, (b - a) * w, .61 * (h + .05), .03, kind, crop=(a, .13, b, .74), tint=vary)
    else:
        keycaps(m, o, X, Y, Z, w, h, .125, spec.get('keys', 'red'), r, flat)


def keycaps(m, o, X, Y, Z, w, h, d, palette, r, flat=False, words=None, taper=.76):
    """Klawisze z literami. Boki zaokrąglają się w lekko wklęsły wierzch."""
    k = len(o)
    pal = np.array(KEYS[palette]) if isinstance(palette, str) else np.array(palette)
    t = np.sqrt(pal[r.integers(0, len(pal), k)]) * r.uniform(.94, 1.06, (k, 1))
    words = [LETTERS[i] for i in r.integers(0, len(LETTERS), k)] if words is None else words
    X, Y, Z = (np.asarray(v, float) for v in (X, Y, Z))
    if flat or m.level == 2:
        glyphs(m, o + Z * d * .8, (w * .96, h), words, t, 0., X, Y)
        return
    S = np.array([(-1, -1), (1, -1), (1, 1), (-1, 1)]) / 2
    at = lambda sx, sy, z: X * (sx * w) + Y * (sy * h) + Z * z
    b = .05
    low = np.array([at(x, y, 0) for x, y in S])
    mid = np.array([at(x * (taper + b), y * (taper + b) + .02, d * .84) for x, y in S])
    top = np.array([at(x * (taper - b), y * (taper - b) + .02, d) for x, y in S])
    P, F, NN = [], [], []
    for i in range(4):
        j = (i + 1) % 4
        n = unit(np.cross(low[j] - low[i], mid[i] - low[i]))
        if not seen(m, n, -.15):
            continue
        a = len(P)
        P += [low[i], low[j], mid[j], mid[i], top[j], top[i]]
        NN += [n, n, n, n, Z, Z]
        F += [(a, a + 1, a + 2), (a, a + 2, a + 3), (a + 3, a + 2, a + 4), (a + 3, a + 4, a + 5)]
    P, F, NN = np.array(P), np.array(F), np.array(NN)
    v = o[:, None] + P[None]
    idx = (F[None] + (np.arange(k) * len(P))[:, None, None]).reshape(-1, 3)
    m.add(v.reshape(-1, 3), idx, np.tile(P[:, :2], (k, 1)), PLASTIC, np.tile(NN, (k, 1)), np.repeat(t, len(P), 0))
    s = np.array([w, h]) * (taper - b)
    glyphs(m, o + Z * d + Y * .02, s, words, t, 0., X, Y)


def ridge(m, W, top, spec):
    """Kalenica: miedziana rurka cieplna spięta obejmami."""
    m.tube([(-W / 2 - .02, top + .06, 0), (W / 2 + .02, top + .06, 0)], .1, CHROME, 10, tint=CU)
    if m.level < 2:
        for x in np.linspace(-W / 2 + .1, W / 2 - .1, max(3, round(W / 1.3))):
            m.tube([(x - .05, top + .06, 0), (x + .05, top + .06, 0)], .122, PLASTIC, 10, tint=lin(.05, .055, .06))


def heatsink(m, x, z, y0, y1, w, d, spec):
    """Komin jest radiatorem procesora. Zamiast dymu ulatują z niego zera i jedynki."""
    tint = BOARDS[spec.get('board', 'green')]
    cut = max(y0 + .3, y1 - 1.05)
    for sx, sz, q in ((0, 1, 0), (1, 0, 90), (0, -1, 180), (-1, 0, -90)):
        a, b = (w, d) if q in (0, 180) else (d, w)
        with m.at((x, 0, z), (0, q, 0)), m.at((0, 0, b / 2)):
            circuit(m, a, y0, cut, 0, [], tint, None, q % 7)
    m.box((x, (cut + y1) / 2, z), (w * .5, y1 - cut, d * .5), PLASTIC, 0, tint=lin(.03, .032, .035))
    n = max(2, round((y1 - cut) / (.075, .13, .26)[m.level]))
    y = cut + (np.arange(n) + .5) * (y1 - cut) / n
    m.boxes(np.c_[np.full(n, x), y, np.full(n, z)], (w + .18, .026 if m.level == 0 else .05, d + .18), CHROME, 0, tint=ALU, vary=.05)
    if m.level < 2:
        for a in (-.32, 0, .32):
            for s in (-1, 1):
                m.tube([(x + a * w, cut - .15, z + s * d * .42), (x + a * w, y1 + .08, z + s * d * .42)], .035, CHROME, 8, tint=CU)
    m.box((x, y1 + .03, z), (w + .22, .06, d + .22), PLASTIC, .012, tint=lin(.035, .038, .042))
    g = min(w, d) * .96
    plates(m, [(x, y1 + .06, z)], (1, 0, 0), (0, 0, -1), (0, 1, 0), g, g, .03, 'fan', edge=lin(.04, .042, .046))
    m.anchor('smoke', (x, y1 + .12, z))


# --- kable ---
CABLES = dict(black=lin(.022, .024, .028), brown=lin(.12, .06, .03), grey=lin(.16, .165, .17), teal=lin(.02, .22, .22), amber=lin(.42, .2, .03), red=lin(.32, .035, .025), green=lin(.03, .16, .05),
              blue=lin(.025, .08, .3), white=lin(.5, .49, .45), copper=CU)


def braid(m, points, radius, colours, turns=1.5, wire=None, segs=6, phase=0., rows=None, layer=PLASTIC, cap=False):
    """Skręcona wiązka kabli wzdłuż łamanej. Każda żyła ma własną barwę."""
    p = np.asarray(points, float)
    from scipy.interpolate import CubicSpline
    q = np.linspace(0, 1, len(p))
    n = rows or max(4, round(turns * (9, 6, 3)[m.level]) + 3)
    s = np.linspace(0, 1, n)
    rad = np.interp(s, q, np.broadcast_to(np.asarray(radius, float), len(p)))
    c = CubicSpline(q, p, axis=0)(s) if len(p) > 2 else p[0] + (p[-1] - p[0]) * s[:, None]
    ax = unit(np.gradient(c, axis=0))
    w = np.eye(3)[np.argmin(np.abs(ax[0]))]
    U = []
    for a in ax:
        w = unit(w - a * (a @ w))
        U.append(w)
    U = np.array(U)
    V = np.cross(ax, U)
    k = len(colours)
    if m.level == 2:
        m.tube(c, rad * 1.25, layer, segs, tint=np.mean([np.asarray(v, float) for v in colours], 0), cap=cap)
        return
    thick = wire or .62 * np.pi / k if k > 2 else .55
    for i, t in enumerate(colours):
        a = phase + i * 2 * np.pi / k + s * turns * 2 * np.pi
        m.tube(c + (U * np.cos(a)[:, None] + V * np.sin(a)[:, None]) * (rad * (1 - thick * .5))[:, None], rad * thick, layer, segs, tint=t, cap=cap)
