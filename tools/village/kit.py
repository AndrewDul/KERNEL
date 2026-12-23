"""Zestaw części budowlanych: mury z otworami, okna, drzwi, dachy, ganki, kominy i instalacje.

Układ ściany: X wzdłuż ściany w prawo (patrząc z zewnątrz), Y w górę, Z na zewnątrz. Lico zewnętrzne
leży na Z = 0, wewnętrzne na Z = −grubość.
"""
import zlib

import numpy as np

import digital
from mesh import (AMBER, BRASS, BRICK, CLAY, COPPER, FABRIC, GLOW, IRON, LIME, METAL, MOSS, PAINT, PLASTER, RINGS, ROCK, ROPE, STONE, TEAL,
                  TILE, WOOD, rot, unit, value_noise)

WALL = .36
FLOOR = .32
#: Wysokość pokoju od podłogi do desek sufitu.
ROOM = 3.3
TOP = FLOOR + ROOM
DOOR_W, DOOR_H = 2.2, 2.6
OLD = (.86, .8, .74)
DARK = (.62, .52, .44)
WARM = (1.02, .86, .68)
WHITE = (1.0, .985, .95)


def cuts(lo, hi, step, extra):
    """Podział odcinka z obowiązkowymi miejscami cięcia."""
    e = sorted({round(v, 4) for v in [lo, hi, *extra] if lo - 1e-6 <= v <= hi + 1e-6})
    out = []
    for a, b in zip(e, e[1:]):
        n = max(1, round((b - a) / step))
        out += list(np.linspace(a, b, n + 1)[:-1])
    return np.array(out + [hi])


def panel(m, L, y0, y1, z, openings, layer, inside=False, tint=WHITE, over=None, wear=0., bump=.012, top=None, low=0., seed=0):
    """Lico muru z wyciętymi otworami [(x, y, szerokość, wysokość)]. `top` to funkcja ucinająca szczyt."""
    step = (.42, .8, 1.6)[m.level]
    xs = cuts(-L / 2, L / 2, step, [o[0] - o[2] / 2 for o in openings] + [o[0] + o[2] / 2 for o in openings] + ([0] if top else []))
    ys = cuts(y0, y1, step, [o[1] for o in openings] + [o[1] + o[3] for o in openings])
    x, y = np.meshgrid(xs, ys)
    if top is not None:
        # Szczyt: górne rzędy zbiegają się do linii dachu.
        lim = top(x)
        y = y0 + (y - y0) / (y1 - y0) * np.maximum(lim - y0, 1e-3)
    p = np.stack([x, y, np.full(x.shape, z)], -1)
    world = p.reshape(-1, 3) @ m.a.T + m.o
    n = value_noise(world * 1.1 + 31 + seed, 7).reshape(x.shape) - .5
    edge = np.minimum(1, np.minimum(np.abs(x + L / 2), np.abs(x - L / 2)) * 3)
    for ox, oy, ow, oh in openings:
        d = np.maximum(np.abs(x - ox) - ow / 2, np.abs(y - oy - oh / 2) - oh / 2)
        edge = np.minimum(edge, np.clip(np.abs(d) * 3, 0, 1))
    p[..., 2] += n * 2 * bump * edge * (-1 if inside else 1)
    r, c = np.meshgrid(np.arange(len(ys) - 1), np.arange(len(xs) - 1), indexing='ij')
    cx, cy = (xs[:-1] + xs[1:])[c] / 2, (ys[:-1] + ys[1:])[r] / 2
    keep = np.ones(cx.shape, bool)
    for ox, oy, ow, oh in openings:
        keep &= ~((np.abs(cx - ox) < ow / 2) & (cy > oy) & (cy < oy + oh))
    i = (r * len(xs) + c)[keep]
    w = len(xs)
    idx = np.stack([i, i + 1, i + w + 1, i, i + w + 1, i + w], 1).reshape(-1, 3)
    if inside:
        idx = idx[:, ::-1]
    amount = 0.
    if over is not None:
        k = .62 * value_noise(world * .62 + seed * 3.1, 11) + .38 * value_noise(world * 1.9 + seed, 12)
        corner = np.exp(-np.minimum(np.abs(x + L / 2), np.abs(x - L / 2)) * 1.6).ravel() * .13
        ground = np.exp(-np.maximum(0, y - y0) * 1.5).ravel() * .16
        amount = np.clip((k + corner + ground - (1 - wear)) * 4.2, 0, 1)
    shade = 1 - .1 * np.clip(1 - (y - y0) / 1.3, 0, 1).ravel()[:, None] if not inside else np.ones((x.size, 1))
    u = np.stack([x.ravel() + seed * .37, y.ravel()], 1) / TILE
    m.add(p.reshape(-1, 3), idx, u, layer, None, np.asarray(tint) * shade, over, amount)


def reveal(m, o, t, layer=PLASTER, tint=WHITE, sides='lrtb'):
    x, y, w, h = o
    a, b, c, d = x - w / 2, x + w / 2, y, y + h
    quads = dict(l=[(a, c), (a, d)], r=[(b, d), (b, c)], t=[(a, d), (b, d)], b=[(b, c), (a, c)])
    for s in sides:
        (x0, y0), (x1, y1) = quads[s]
        # Kolejność rogów daje normalną skierowaną do środka otworu.
        p = np.array([[x0, y0, 0], [x0, y0, -t], [x1, y1, -t], [x1, y1, 0]])
        L = np.hypot(x1 - x0, y1 - y0)
        m.add(p, [(0, 1, 2), (0, 2, 3)][::1], np.array([[0, 0], [t, 0], [t, L], [0, L]]) / TILE, layer, None, tint)


def wall(m, L, openings, spec, y1=TOP, t=WALL, seed=0, inner=True, collide=True):
    """Pełny mur: cokół, tynk z ubytkami, wnęki otworów i bielone wnętrze."""
    holes = [o[:4] for o in openings]
    back = 0.
    if 'look' in spec:
        back = digital.skin(m, L, .42, y1, holes, spec, seed)
    else:
        panel(m, L, .42, y1, 0, holes, PLASTER, over=BRICK, wear=spec.get('wear', .3), tint=spec.get('plaster', WHITE), seed=seed)
    for o in holes:
        with m.at((0, 0, -back)):
            reveal(m, o, t - back, tint=spec.get('plaster', WHITE), sides='lrtb' if o[1] > FLOOR + .1 else 'lrt')
    if inner:
        panel(m, L - 2 * t, FLOOR, y1, -t, holes, PLASTER, inside=True, tint=spec.get('inside', (.98, .95, .9)), bump=.006, seed=seed + 50)
        # Listwa przy podłodze.
        for a, b in gaps(-L / 2 + t, L / 2 - t, [o for o in holes if o[1] < FLOOR + .3]):
            m.box(((a + b) / 2, FLOOR + .07, -t - .015), (b - a, .14, .03), WOOD, .006, tint=DARK)
    plinth(m, L, [o for o in holes if o[1] < .5], spec, seed)
    if collide:
        for a, b in gaps(-L / 2, L / 2, [o for o in holes if o[1] < FLOOR + .3]):
            m.solid(((a + b) / 2, y1 / 2, -t / 2), (b - a, y1, t), tag='wall')


def gaps(lo, hi, holes, pad=0.):
    """Odcinki między otworami."""
    out, at = [], lo
    for x, _, w, _ in sorted(holes):
        if x - w / 2 - pad > at + .02:
            out.append((at, x - w / 2 - pad))
        at = x + w / 2 + pad
    if hi > at + .02:
        out.append((at, hi))
    return out


def plinth(m, L, doors, spec, seed=0, h=.5, d=.09):
    layer = spec.get('plinth', STONE)
    for a, b in gaps(-L / 2 - d, L / 2 + d, doors):
        n = max(2, round((b - a) / (.5, 1, 2)[m.level]))
        xs = np.linspace(a, b, n + 1)
        prof = [(-.35, d + .02), (h - .1, d), (h - .03, d - .025), (h, 0)]
        p = np.array([[(x, y, z) for x in xs] for y, z in prof])
        q = value_noise(p.reshape(-1, 3) @ m.a.T * 2.3 + m.o + seed, 21).reshape(p.shape[:2]) - .5
        p[..., 2] += q * .035
        uv = np.stack([p[..., 0], np.cumsum(np.r_[0, np.hypot(*np.diff(np.array(prof), axis=0).T)])[:, None] * np.ones(n + 1)], -1) / TILE + seed * .13
        m.grid(p, layer, spec.get('plinthtint', 1.), MOSS, np.clip((q + .1) * 1.8, 0, .5) * np.array([1, .7, .4, .4])[:, None], uv)
        # Czoło cokołu przy drzwiach.
        for x, s in ((a, -1), (b, 1)):
            if abs(abs(x) - L / 2 - d) > .02:
                k = np.array([[x, -.35, 0], [x, -.35, d + .02], [x, h - .1, d], [x, h, 0]])
                m.add(k, [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], k[:, [2, 1]] / TILE, layer)


# --- stolarka ---
def pane(m):
    """Losy okna: pora zapalenia i gaszenia oraz rodzaj domu. Shader i spis świata czytają te same liczby."""
    seed = zlib.crc32(f'{m.name} {np.round(m.o, 1).tolist()}'.encode())
    kind = 1. if m.name == 'dom_G' else .5 if m.name in ('dom_B', 'dom_C') else 0.
    return np.round([(seed & 255) / 255, (seed >> 8 & 255) / 255, kind], 4)


def window(m, x, y, w, h, spec, t=WALL, shutters=True, box=True, cross=True, inner=True):
    """Okno ze skrzydłami, parapetem, okiennicami i szkłem widocznym z obu stron."""
    paint = spec.get('frame', (.5, .36, .25))
    layer = PAINT if spec.get('painted', False) else WOOD
    z = -.13
    k = .075
    with m.at((x, y, 0)):
        rows = [((0, k / 2, z), (w, k, .1)), ((0, h - k / 2, z), (w, k, .1)), ((-w / 2 + k / 2, h / 2, z), (k, h - 2 * k, .1)),
                ((w / 2 - k / 2, h / 2, z), (k, h - 2 * k, .1)), ((0, h / 2, z), (.075, h - 2 * k, .08))]
        if cross and m.level < 2:
            rows += [((s * w / 4, h * .62, z), (w / 2 - k, .038, .045)) for s in (-1, 1)]
            rows += [((s * w / 4, h * .32, z), (w / 2 - k, .03, .04)) for s in (-1, 1)]
            if w > 1.3:
                rows += [((s * w / 4, h / 2, z), (.03, h - 2 * k, .04)) for s in (-1, 1)]
        m.boxes([r[0] for r in rows], [r[1] for r in rows], layer, .008, tint=paint)
        g = np.array([[-w / 2 + k, k, z], [w / 2 - k, k, z], [w / 2 - k, h - k, z], [-w / 2 + k, h - k, z]])
        m.add(g, [(0, 1, 2), (0, 2, 3)], g[:, :2] / TILE, METAL, None, pane(m) * 2, mat='Glass')
        m.anchor('window', (0, h / 2, 0), width=w, seed=pane(m).tolist())
        # Kamienny parapet i drewniane nadproże.
        m.box((0, -.045, .05), (w + .24, .09, .34), LIME if spec.get('stonesill', True) else WOOD, .015, tint=(.95, .92, .86))
        lintel(m, w, h, spec)
        if inner:
            m.box((0, -.02, -t - .06), (w + .16, .05, .22), WOOD, .01, tint=WARM)
        if box and m.level < 2:
            m.box((0, .11, .19), (w * .92, .19, .2), WOOD, .012, tint=(.72, .56, .42))
            for s in (-1, 1):
                m.box((s * w * .3, .0, .13), (.035, .13, .22), METAL, .004, tint=IRON)
            m.anchor('flowerbox', (0, .2, .19), width=round(w * .9, 2))
        if shutters:
            shutter = spec.get('shutter')
            for s in (-1, 1):
                sw = w / 2 + .02
                with m.at((s * (w / 2 + .05), h / 2, .035), (0, s * -m.r.uniform(3, 10), 0)):
                    with m.at((s * sw / 2, 0, 0)):
                        leaf_boards(m, sw, h + .06, .035, shutter or paint, PAINT if shutter else WOOD, brace=s)


def lintel(m, w, h, spec):
    kind = spec.get('lintel', 'wood')
    if kind == 'wood':
        m.box((0, h + .09, .015), (w + .34, .17, .1), WOOD, .014, tint=spec.get('timber', OLD), wobble=.004)
    else:
        n = max(5, round((w + .2) / .11))
        a = np.linspace(-.5, .5, n)
        c = [((w + .16) * k, h + .1 + .05 * np.cos(k * np.pi), .01) for k in a]
        m.boxes(c, (.095, .23, .1), BRICK, .012, np.array([rot(0, 0, -k * 26) for k in a]), vary=.2)


def leaf_boards(m, w, h, t, tint, layer=WOOD, brace=1, bands=True):
    """Skrzydło z pionowych desek ze szprosami w kształcie litery Z."""
    n = max(2, round(w / .15))
    x = (np.arange(n) + .5) / n * w - w / 2
    m.boxes(np.c_[x, np.zeros(n), np.zeros(n)], (w / n - .008, h, t), layer, .006, tint=tint)
    if m.level < 2:
        for y in (-h * .36, h * .36):
            m.box((0, y, t * .9), (w * .96, .1, t * .8), layer, .006, tint=np.asarray(tint) * .94)
        if h > .9:
            m.beam((-brace * w * .4, -h * .33, t * .9), (brace * w * .4, h * .33, t * .9), t * .8, .085, layer, .006, up=(0, 0, 1), tint=np.asarray(tint) * .92)
        if bands and m.level == 0:
            for y in (-h * .36, h * .36):
                m.box((-brace * w * .25, y, t * 1.35), (w * .5, .035, .012), METAL, .003, tint=IRON)


def doorway(m, x, spec, t=WALL, w=DOOR_W, h=DOOR_H, y=FLOOR, leaves=True, name='door', outside=True):
    """Drzwi dwuskrzydłowe. Skrzydła są osobnymi częściami z osią na zawiasach."""
    tint = spec.get('door', (.6, .42, .28))
    layer = PAINT if spec.get('doorpaint') else WOOD
    trim = spec.get('timber', OLD)
    with m.at((x, y, 0)):
        k = .11
        # Ościeżnica, nadproże i próg.
        m.boxes([(-w / 2 + k / 2, h / 2, -t / 2), (w / 2 - k / 2, h / 2, -t / 2), (0, h - k / 2, -t / 2)],
                [(k, h, t * .6), (k, h, t * .6), (w, k, t * .6)], WOOD, .012, tint=trim)
        if outside:
            m.boxes([(-w / 2 - .06, h / 2 - .02, .03), (w / 2 + .06, h / 2 - .02, .03)], (.16, h + .02, .08), WOOD, .014, tint=trim)
            m.box((0, h + .1, .035), (w + .5, .22, .12), WOOD, .016, tint=trim, wobble=.004)
            m.box((0, -.03, .02), (w + .1, .08, t + .3), LIME, .02, tint=(.86, .84, .8))
        m.anchor(name, (0, 0, 0), width=w)
        if not leaves:
            return
        lw = w / 2 - k - .006
        for s in (-1, 1):
            part = f'{name}_{"l" if s < 0 else "r"}'
            hinge = (s * (w / 2 - k), 0, -t / 2 + .02)
            with m.on(part, hinge, hinge=s):
                with m.at((s * (w / 2 - k) - s * lw / 2, (h - k) / 2 + .015, -t / 2 + .02)):
                    leaf_boards(m, lw, h - k - .03, .05, tint, layer, brace=s)
                    if m.level < 2:
                        # Klamka, szyld i zawiasy.
                        m.box((-s * (lw / 2 - .09), 0, .045), (.05, .24, .014), METAL, .004, tint=BRASS)
                        m.tube([(-s * (lw / 2 - .09), .03, .05), (-s * (lw / 2 - .09), .03, .1), (-s * (lw / 2 - .22), .03, .1)], .012, METAL, 6, tint=BRASS)
                        m.box((-s * (lw / 2 - .09), 0, -.04), (.05, .24, .014), METAL, .004, tint=BRASS)
                        for q in (-.36, .36):
                            m.tube([(s * lw / 2, q * h - .07, .03), (s * lw / 2, q * h + .07, .03)], .018, METAL, 6, tint=IRON)


# --- dach ---
def tiles(m, width, slope, base, axis_x, axis_s, normal, spec, seed=0, clip=None):
    """Dachówki na prostokątnej połaci. `base` to lewy dolny róg, `axis_s` biegnie w górę połaci."""
    if 'roof' in spec:
        return digital.parts_roof(m, width, slope, base, axis_x, axis_s, normal, spec, seed, clip)
    base, axis_x, axis_s, normal = (np.asarray(v, float) for v in (base, axis_x, axis_s, normal))
    tw, e = .235, .33
    if m.level == 2:
        tw *= 4
    nx, ns = max(1, round(width / tw)), max(1, round(slope / e))
    tw, e = width / nx, slope / ns
    r = np.random.default_rng(seed + 17)
    i, k = (a.ravel() for a in np.meshgrid(np.arange(nx), np.arange(ns)))
    if clip is not None:
        ok = clip((i + .5) * tw, (k + .5) * e)
        i, k = i[ok], k[ok]
    n = len(i)
    cols = (6, 4, 2)[m.level]
    u = np.linspace(0, 1, cols)
    # Esowaty przekrój: garb i łagodna rynna.
    wave = {6: [.004, .034, .05, .036, .008, .004], 4: [.004, .046, .03, .004], 2: [.02, .02]}[cols]
    length = e + .07
    rows = np.array([[0, -.03], [0, 0], [length, -.028]])
    X = np.tile(u, 3)
    S = np.repeat(rows[:, 0], cols)
    H = np.repeat(rows[:, 1], cols) + np.r_[np.array(wave) * .55, np.array(wave), np.array(wave)]
    turn = r.normal(0, .009, n)
    lift = r.uniform(0, .012, n)
    slip = r.normal(0, .007, n)
    sx = (i[:, None] + .5) * tw + (X - .5) * tw * 1.05 + turn[:, None] * (S - length / 2)
    ss = k[:, None] * e + S - turn[:, None] * (X - .5) * tw + slip[:, None]
    # Stary dach lekko faluje.
    bow = (np.sin(i * .11 + seed) * .012 + np.sin(k * .5 + i * .05 + seed * 2) * .008)[:, None]
    hh = H + lift[:, None] + bow + .045
    p = base + sx[..., None] * axis_x + ss[..., None] * axis_s + hh[..., None] * normal
    c = cols
    f = []
    for row in range(2):
        for q in range(c - 1):
            a = row * c + q
            f += [(a, a + 1, a + c + 1), (a, a + c + 1, a + c)]
    f = np.array(f)
    if np.dot(np.cross(axis_x, axis_s), normal) < 0:
        f = f[:, ::-1]
    idx = (f[None] + (np.arange(n) * c * 3)[:, None, None]).reshape(-1, 3)
    uv = np.stack([np.broadcast_to(X * tw, sx.shape), np.broadcast_to(S, sx.shape)], -1) / TILE + r.random((n, 1, 2)) * 4
    pal = np.array(spec.get('tiles', [(1.02, .98, .95), (.92, .84, .8), (1.08, .98, .9), (.8, .72, .7), (1.0, .9, .82)]))
    t = pal[r.integers(0, len(pal), n)] * r.uniform(.88, 1.08, (n, 1))
    # Zacieki: dolny brzeg dachówki jest ciemniejszy.
    dark = np.where(np.repeat([0, 1, 2], cols) == 2, .8, 1.)
    T = (t[:, None] * dark[None, :, None]).reshape(-1, 3)
    q = p.reshape(-1, 3) @ m.a.T + m.o
    moss = spec.get('moss', .12)
    own = np.repeat(r.random(n), c * 3)
    a = np.clip((value_noise(q * .55 + 9 + seed, 31) * .5 + value_noise(q * 3.1, 32) * .3 + own * .2 - (1 - moss) + .2) * 2.6, 0, .85)
    m.add(p.reshape(-1, 3), idx, uv.reshape(-1, 2), CLAY, None, T, MOSS, a)


def gable_roof(m, L, D, spec, y=TOP, pitch=43, eave=.55, verge=.45, seed=0, gutter=True, gables=True, ridge_y=None):
    """Dach dwuspadowy z kalenicą wzdłuż X. L i D to wymiary murów."""
    a = np.radians(pitch)
    half = D / 2 + eave
    slope = half / np.cos(a)
    top = y + .1 + D / 2 * np.tan(a)
    low = top - half * np.tan(a)
    W = L + 2 * verge
    timber = spec.get('timber', OLD)
    for s in (1, -1):
        up = np.array([0, np.sin(a), -s * np.cos(a)])
        out = np.array([0, np.cos(a), s * np.sin(a)])
        base = np.array([-W / 2, low, s * half])
        tiles(m, W, slope, base, (1, 0, 0), up, out, spec, seed + (s > 0) * 7)
        # Deskowanie pod dachówką i czoła krokwi.
        q = np.array([base + out * .02, base + out * .02 + [W, 0, 0], base + out * .02 + [W, 0, 0] + up * slope, base + out * .02 + up * slope])
        m.add(q, [(0, 1, 2), (0, 2, 3)] if s > 0 else [(0, 2, 1), (0, 3, 2)], [[0, 0], [W / 2, 0], [W / 2, slope / 2], [0, slope / 2]], WOOD, None, .5)
        q = q - out * .05
        m.add(q, [(0, 2, 1), (0, 3, 2)] if s > 0 else [(0, 1, 2), (0, 2, 3)], [[0, 0], [W / 2, 0], [W / 2, slope / 2], [0, slope / 2]], WOOD, None, .62)
        m.box(base + [W / 2, -.075, s * .01], (W, .15, .03), WOOD, .008, tint=timber)
        if m.level < 2:
            n = max(2, round(W / .85))
            x = np.linspace(-W / 2 + .12, W / 2 - .12, n)
            foot = [base + up * .42 - out * .11 + [k + W / 2, 0, 0] for k in x]
            m.boxes(foot, (.09, .13, .95), WOOD, .01, np.repeat((rot(s * pitch, 0, 0))[None], n, 0), tint=timber)
        for e in (-1, 1):
            # Wiatrownice na szczytach.
            p0, p1 = base - out * .03 + [0, 0, 0], base + up * slope - out * .03
            for p in (p0, p1):
                p[0] = e * (W / 2 + .01)
            m.beam(p0, p1, .035, .2, WOOD, .01, up=out, tint=timber)
        if gutter:
            gutter_line(m, W, low - .02, s * (half + .07), s, spec)
    # Gąsiory na kalenicy.
    n = max(3, round(W / .36))
    if 'roof' in spec:
        digital.ridge(m, W, top, spec)
    elif m.level < 2:
        for k in range(n):
            x = -W / 2 + (k + .5) * W / n
            q = np.linspace(-.15, np.pi + .15, (9, 6)[min(1, m.level)])
            rr = np.array([.135, .15, .15])
            xs = np.array([x - W / n / 2 - .05, x - W / n / 2, x + W / n / 2])
            lift = np.array([-.012, .012, -.004]) + m.r.uniform(-.006, .006)
            pts = np.stack([np.repeat(xs[:, None], len(q), 1), top + .0 + lift[:, None] + rr[:, None] * np.sin(q) * .9, rr[:, None] * np.cos(q)], -1)
            m.grid(pts, CLAY, np.array([.92, .84, .8]) * m.r.uniform(.85, 1.1), MOSS, np.full(pts.shape[:2], spec.get('moss', .12) * m.r.uniform(0, 1.6)), flip=True)
    else:
        m.tube([(-W / 2, top, 0), (W / 2, top, 0)], .14, CLAY, 6, tint=(.9, .82, .78))
    if gables:
        for e in (-1, 1):
            with m.at((e * L / 2, 0, 0), (0, e * 90, 0)):
                gable(m, D, y, top - .06, a, spec, seed + e)
    return dict(top=top, low=low, half=half, slope=slope, a=a, W=W)


def gable(m, D, y, top, a, spec, seed=0):
    """Szczyt z desek albo z tynku i belek."""
    line = lambda x: top - np.abs(x) * np.tan(a) + .02
    if spec.get('gable', 'boards') == 'boards':
        n = max(4, round(D / (.2, .3, .6)[m.level]))
        x = (np.arange(n) + .5) / n * D - D / 2
        h = line(x) - y
        ok = h > .03
        x, h = x[ok], h[ok]
        m.boxes(np.c_[x, y + h / 2, np.zeros(len(x))], np.c_[np.full(len(x), D / n - .012), h, np.full(len(x), .045)], WOOD, .008, tint=spec.get('boards', OLD), vary=.2)
        if m.level < 2:
            m.boxes(np.c_[x[:-1] + D / n / 2, y + np.minimum(h[:-1], h[1:]) / 2, np.full(len(x) - 1, .03)],
                    np.c_[np.full(len(x) - 1, .045), np.minimum(h[:-1], h[1:]), np.full(len(x) - 1, .03)], WOOD, 0, tint=np.asarray(spec.get('boards', OLD)) * .85)
    else:
        if 'look' in spec:
            digital.skin(m, D, y - .01, top, [], spec, seed + 5, line, corners=False)
        else:
            panel(m, D, y - .01, top, 0, [], PLASTER, over=BRICK, wear=spec.get('wear', .3), tint=spec.get('plaster', WHITE), top=line, seed=seed + 5)
        beams = [((0, y + .1, .02), (0, line(0) - .1, .02))]
        for k in (.27, -.27):
            beams.append(((k * D, y + .1, .02), (k * D, line(k * D) - .1, .02)))
        c = y + (top - y) * .45
        reach = (top - c) / np.tan(a)
        beams.append(((-reach, c, .025), (reach, c, .025)))
        for p, q in beams:
            m.beam(p, q, .08, .16, WOOD, .012, up=(0, 0, 1), tint=spec.get('timber', OLD), wobble=.004)
    # Belka oczepowa.
    m.box((0, y + .02, .03), (D + .1, .2, .14), WOOD, .016, tint=spec.get('timber', OLD), wobble=.004)
    if spec.get('attic', True) and m.level < 2:
        w, h = .8, .85
        c = y + (top - y) * .24
        with m.at((0, 0, .03)):
            m.box((0, c + h / 2, .01), (w, h, .02), METAL, 0, tint=(.1, .12, .13))
            k = .08
            m.boxes([(0, c + k / 2, .04), (0, c + h - k / 2, .04), (-w / 2, c + h / 2, .04), (w / 2, c + h / 2, .04), (0, c + h / 2, .035), (0, c + h / 2, .035)],
                    [(w + .1, k, .06), (w + .1, k, .06), (k, h, .06), (k, h, .06), (.04, h, .04), (w, .04, .04)],
                    PAINT if spec.get('shutter') else WOOD, .008, tint=spec.get('shutter') or spec.get('frame', OLD))
            g = np.array([[-w / 2, c, .025], [w / 2, c, .025], [w / 2, c + h, .025], [-w / 2, c + h, .025]])
            m.add(g, [(0, 1, 2), (0, 2, 3)], g[:, :2], METAL, None, pane(m) * 2, mat='Glass')


def gutter_line(m, W, y, z, s, spec):
    tint = spec.get('gutter', (.62, .56, .5))
    q = np.linspace(np.pi, 2 * np.pi, (9, 5, 4)[m.level])
    r = .07
    for rr, flip in ((r, True), (r - .008, False)):
        pts = np.array([[(x, y + rr * np.sin(a), z + rr * np.cos(a)) for a in q] for x in (-W / 2, W / 2)])
        m.grid(pts, METAL, tint, flip=flip)
    if m.level < 2:
        for x in np.arange(-W / 2 + .4, W / 2, 1.3):
            m.box((x, y - .03, z - s * .01), (.02, .09, .17), METAL, .003, tint=np.array(tint) * .8)


def downpipe(m, x, z, y_top, y_low, wall_z, spec):
    """Rura spustowa z kolankami. Ściana na `wall_z`."""
    s = np.sign(z - wall_z) or 1
    p = [(x, y_top, z), (x, y_top - .16, z), (x, y_top - .55, wall_z + s * .09), (x, y_low + .28, wall_z + s * .09), (x, y_low + .1, wall_z + s * .28)]
    m.tube(p, .042, METAL, 8, tint=spec.get('gutter', (.62, .56, .5)))
    if m.level < 2:
        for y in (y_top - .9, (y_top + y_low) / 2, y_low + .6):
            m.tube([(x, y - .02, wall_z + s * .09), (x, y + .02, wall_z + s * .09)], .055, METAL, 8, tint=np.array(spec.get('gutter', (.62, .56, .5))) * .7)


def chimney(m, x, z, y0, y1, spec, w=.75, d=.62):
    if 'look' in spec:
        return digital.heatsink(m, x, z, y0, y1, w, d, spec)
    kind = spec.get('chimney', 'plaster')
    layer, tint = (BRICK, 1.) if kind == 'brick' else (PLASTER, spec.get('plaster', WHITE))
    for sx, sz, ax in ((0, 1, 0), (1, 0, 90), (0, -1, 180), (-1, 0, -90)):
        L, D = (w, d) if ax in (0, 180) else (d, w)
        with m.at((x, 0, z), (0, ax, 0)):
            with m.at((0, 0, D / 2)):
                panel(m, L, y0, y1 - .25, 0, [], layer, over=BRICK if kind != 'brick' else MOSS, wear=.5 if kind != 'brick' else .3, tint=tint, bump=.008, seed=ax)
    m.boxes([(x, y1 - .2, z), (x, y1 - .09, z), (x, y1 + .0, z)], [(w + .12, .1, d + .12), (w + .22, .12, d + .22), (w + .08, .07, d + .08)],
            BRICK if m.level < 2 else BRICK, .02, vary=.1)
    # Wylot i daszek z blachy.
    m.box((x, y1 + .03, z), (w * .6, .05, d * .55), METAL, 0, tint=(.05, .05, .05))
    if m.level < 2 and spec.get('cowl', True):
        for a in (-1, 1):
            for b in (-1, 1):
                m.box((x + a * w * .34, y1 + .13, z + b * d * .34), (.03, .24, .03), METAL, 0, tint=IRON)
        m.box((x, y1 + .27, z), (w * .98, .03, d * .98), METAL, .008, a=(4, 0, 3), tint=(.5, .42, .36))


def timbers(m, L, y0, y1, xs, tint=OLD, braces=(), rail=None):
    """Szkielet z belek na licu ściany."""
    r = [((x, y0, .02), (x, y1, .02)) for x in xs]
    r += [((-L / 2, y1 - .08, .025), (L / 2, y1 - .08, .025))]
    if rail:
        r += [((a, rail, .022), (b, rail, .022)) for a, b in zip(xs, xs[1:])]
    r += [((a, y0 + .1, .018), (b, y1 - .2, .018)) for a, b in braces]
    for p, q in r:
        m.beam(p, q, .08, .17, WOOD, .014, up=(0, 0, 1), tint=tint, wobble=.004)


# --- ganki, schody, balustrady ---
def steps(m, w, y, z, count=2, layer=LIME, tint=(.9, .87, .8), run=.42):
    """Stopnie w dół od poziomu `y` w stronę +Z. Dodaje też pochylnię dla mapy ruchu."""
    h = y / count
    for k in range(count):
        top = y - (k) * h - (h if count > 1 else 0) * 0
        d = run * (k + 1)
        n = max(2, round(w / .8)) if layer != WOOD else 1
        x = np.linspace(-w / 2, w / 2, n + 1)
        c = [((a + b) / 2, top - h / 2 - .02, z + d - run / 2) for a, b in zip(x, x[1:])]
        m.boxes(c, [(b - a - .01, h + .04, run + .04) for a, b in zip(x, x[1:])], layer, .025, tint=tint, wobble=.006)
    m.floor((0, y / 2, z + run * count / 2), (w, run * count + .12), rise=-y)


def deck(m, w, d, y, z0, tint=OLD, across=True):
    """Pomost z desek od `z0` do `z0 + d` z legarami i czołem."""
    n = max(2, round((w if across else d) / (.17 if m.level < 2 else .5)))
    s = (w if across else d) / n
    k = (np.arange(n) + .5) * s
    if across:
        m.boxes(np.c_[k - w / 2, np.full(n, y - .025), np.full(n, z0 + d / 2)], (s - .01, .05, d + .03), WOOD, .008, tint=tint, vary=.18, grain=2)
    else:
        m.boxes(np.c_[np.zeros(n), np.full(n, y - .025), z0 + k], (w + .03, .05, s - .01), WOOD, .008, tint=tint, vary=.18, grain=0)
    m.box((0, y - .14, z0 + d - .03), (w, .18, .06), WOOD, .01, tint=np.asarray(tint) * .85)
    for e in (-1, 1):
        m.box((e * (w / 2 - .03), y - .14, z0 + d / 2), (.06, .18, d), WOOD, .01, tint=np.asarray(tint) * .85)
    m.floor((0, y, z0 + d / 2), (w, d))


def post(m, x, z, y0, y1, tint=OLD, w=.16, braces=(), layer=WOOD, base=True):
    m.box((x, (y0 + y1) / 2, z), (w, y1 - y0, w), layer, .018, tint=tint, wobble=.004)
    if base:
        m.box((x, y0 + .06, z), (w + .1, .14, w + .1), LIME, .02, tint=(.88, .85, .8))
    for dx, dz in braces:
        m.beam((x, y1 - .62, z), (x + dx * .55, y1 - .06, z + dz * .55), .1, .1, layer, .012, tint=tint)
    m.solid((x, (y0 + y1) / 2, z), (w, y1 - y0, w), tag='post')


def railing(m, a, b, y, h=.95, tint=OLD, layer=WOOD, gap=.17, solid=True):
    """Balustrada z tralkami między punktami (x, z)."""
    a, b = np.array([a[0], y, a[1]], float), np.array([b[0], y, b[1]], float)
    L = np.linalg.norm(b - a)
    d = (b - a) / L
    m.beam(a + [0, h, 0], b + [0, h, 0], .1, .07, layer, .014, tint=tint)
    m.beam(a + [0, .14, 0], b + [0, .14, 0], .07, .07, layer, .01, tint=tint)
    n = max(1, round(L / (gap if m.level < 2 else gap * 2.5)))
    k = (np.arange(n) + .5) / n
    yaw = np.degrees(np.arctan2(-d[2], d[0]))
    m.boxes(a + (b - a) * k[:, None] + [0, (h + .14) / 2, 0], (.045, h - .16, .045), layer, .008, np.repeat(rot(0, yaw, 0)[None], n, 0), tint=tint, grain=1)
    if solid:
        c = (a + b) / 2
        m.solid((c[0], y + h / 2, c[2]), (L, h, .14), yaw=yaw, tag='rail')


def shed_roof(m, w, d, y_high, y_low, z0, spec, seed=0, kind='tiles', side=.25):
    """Pulpitowy daszek od ściany (z0) w stronę +Z."""
    a = np.arctan2(y_high - y_low, d)
    slope = np.hypot(d, y_high - y_low) + .28
    up = np.array([0, np.sin(a), -np.cos(a)])
    out = np.array([0, np.cos(a), np.sin(a)])
    W = w + 2 * side
    base = np.array([-W / 2, y_high, z0]) - up * slope
    timber = spec.get('timber', OLD)
    if kind == 'tiles':
        tiles(m, W, slope, base, (1, 0, 0), up, out, spec, seed)
    else:
        n = max(2, round(W / (.19 if m.level < 2 else .6)))
        x = (np.arange(n) + .5) * W / n
        c = base + np.c_[x, np.zeros((n, 2))] + up * slope / 2 + out * .05
        c = c + out * (np.arange(n) % 2 * .022)[:, None]
        m.boxes(c, (W / n + .02, .028, slope), WOOD, .006, np.repeat(rot(np.degrees(a), 0, 0)[None], n, 0), tint=np.asarray(spec.get('boards', OLD)) * .95, vary=.22, grain=2)
    q = np.array([base, base + [W, 0, 0], base + [W, 0, 0] + up * slope, base + up * slope])
    m.add(q, [(0, 2, 1), (0, 3, 2)], [[0, 0], [W / 2, 0], [W / 2, slope / 2], [0, slope / 2]], WOOD, None, .6)
    n = max(2, round(W / .8))
    if m.level < 2:
        x = np.linspace(-W / 2 + .1, W / 2 - .1, n)
        m.boxes([base + up * slope / 2 - out * .06 + [k + W / 2, 0, 0] for k in x], (.08, .11, slope - .04), WOOD, .01,
                np.repeat(rot(np.degrees(a), 0, 0)[None], n, 0), tint=timber, grain=2)
    for e in (0, 1):
        p = base + [e * W, 0, 0] + out * .03
        m.beam(p, p + up * slope, .035, .16, WOOD, .01, up=out, tint=timber)
    return base


# --- technika KERNELA ---
def tech_panel(m, x, y, z=.0, w=.34, h=.44, glow=TEAL, seed=0):
    """Mała skrzynka z ekranem, diodami i kablami. Wspólny znak wszystkich domów."""
    with m.at((x, y, z)):
        m.box((0, 0, .05), (w, h, .1), METAL, .015, tint=(.52, .4, .3))
        m.box((0, h * .12, .103), (w * .66, h * .4, .012), GLOW, 0, tint=np.array(glow) * .62)
        m.box((0, h * .12, .1), (w * .76, h * .5, .014), METAL, .005, tint=(.12, .13, .14))
        if m.level < 2:
            for k in range(3):
                m.box((-w * .24 + k * w * .24, -h * .3, .106), (.026, .026, .014), GLOW, 0, tint=[AMBER, glow, (.3, .9, .35)][k])
            for a in (-1, 1):
                for b in (-1, 1):
                    m.tube([(a * w * .42, b * h * .43, .1), (a * w * .42, b * h * .43, .11)], .012, METAL, 6, tint=BRASS)
        m.anchor('glow', (0, h * .1, .3), colour='teal')


def copper(m, points, r=.02, clips=True):
    m.tube(points, r, METAL, 8, tint=COPPER, spline=0)
    p = np.asarray(points, float)
    if clips and m.level == 0:
        for a, b in zip(p, p[1:]):
            L = np.linalg.norm(b - a)
            for k in np.arange(.35, L, .9):
                c = a + (b - a) * k / L
                d = (b - a) / L * .02
                m.tube([c - d, c + d], r * 1.5, METAL, 8, tint=BRASS)


def insulator(m, o, h=.16):
    """Ceramiczny izolator na trzpieniu."""
    with m.at(o):
        m.lathe([(0, 0), (.012, 0), (.012, h * .3), (.05, h * .3), (.055, h * .42), (.03, h * .5), (.05, h * .58), (.05, h * .7), (.028, h * .8), (.03, h), (0, h * 1.03)],
                LIME, 10, tint=(1.05, 1.02, .98))


def lamp(m, x, y, z=0., warm=True):
    """Latarenka na kutym wsporniku."""
    with m.at((x, y, z)):
        m.tube([(0, .1, 0), (0, .22, .06), (0, .24, .22), (0, .16, .28)], .014, METAL, 6, tint=IRON, spline=8)
        m.box((0, .1, .01), (.09, .22, .02), METAL, .005, tint=IRON)
        with m.at((0, -.08, .28)):
            m.lathe([(.0, .25), (.03, .24), (.11, .15), (.115, .14), (.0, .14)][::-1], METAL, 8, tint=IRON)
            m.box((0, .03, 0), (.1, .19, .1), GLOW, .01, tint=np.array(AMBER) * (1 if warm else .6))
            for a in (-1, 1):
                for b in (-1, 1):
                    m.box((a * .058, .03, b * .058), (.012, .22, .012), METAL, 0, tint=IRON)
            m.box((0, -.075, 0), (.15, .02, .15), METAL, .004, tint=IRON)
        m.anchor('lamp', (0, -.05, .32))


# --- wnętrze ---
def interior_floor(m, x0, x1, z0, z1, kind='boards', y=FLOOR, tint=WARM):
    w, d = x1 - x0, z1 - z0
    if kind == 'boards':
        s = .2 if m.level < 2 else .8
        n = max(1, round(d / s))
        z = z0 + (np.arange(n) + .5) * d / n
        # Deski mają łączenia w różnych miejscach.
        cut = x0 + w * m.r.uniform(.3, .7, n)
        c = np.r_[np.c_[(x0 + cut) / 2, np.full(n, y - .03), z], np.c_[(cut + x1) / 2, np.full(n, y - .03), z]]
        l = np.r_[cut - x0 - .006, x1 - cut - .006]
        m.boxes(c, np.c_[l, np.full(2 * n, .06), np.full(2 * n, d / n - .007)], WOOD, .005, tint=tint, vary=.14, grain=0)
    else:
        s = .4
        nx, nz = max(1, round(w / s)), max(1, round(d / s))
        i, k = (a.ravel() for a in np.meshgrid(np.arange(nx), np.arange(nz)))
        c = np.c_[x0 + (i + .5) * w / nx, np.full(len(i), y - .03), z0 + (k + .5) * d / nz]
        m.boxes(c, (w / nx - .012, .06, d / nz - .012), CLAY if kind == 'clay' else LIME, .008, tint=tint, vary=.1)
        q = np.array([[x0, y - .012, z0], [x0, y - .012, z1], [x1, y - .012, z1], [x1, y - .012, z0]])
        m.add(q, [(0, 1, 2), (0, 2, 3)], q[:, [0, 2]] / TILE, PLASTER, None, (.6, .55, .5))


def ceiling(m, x0, x1, z0, z1, y=TOP, tint=OLD, along='x'):
    """Belki i deski sufitu. Leżą powyżej progu, od którego gra odsłania wnętrze."""
    w, d = x1 - x0, z1 - z0
    y += .06
    q = np.array([[x0, y + .2, z0], [x1, y + .2, z0], [x1, y + .2, z1], [x0, y + .2, z1]])
    m.add(q, [(0, 1, 2), (0, 2, 3)], q[:, [0, 2]] / TILE, WOOD, None, WARM)
    if m.level < 2:
        n = max(2, round(w / 1.1))
        x = x0 + (np.arange(n) + .5) * w / n
        m.boxes(np.c_[x, np.full(n, y + .11), np.full(n, (z0 + z1) / 2)], (.16, .2, d), WOOD, .014, tint=tint, wobble=.004)


def partition(m, p0, p1, doors, spec, t=.18):
    """Ścianka działowa od p0 do p1 (x, z). `doors` to odległości środków przejść od p0."""
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    L = np.linalg.norm(p1 - p0)
    c = (p0 + p1) / 2
    yaw = np.degrees(np.arctan2(-(p1 - p0)[1], (p1 - p0)[0]))
    holes = [(k - L / 2, FLOOR, DOOR_W, DOOR_H) for k in doors]
    with m.at((c[0], 0, c[1]), (0, yaw, 0)):
        for side in (0, 1):
            with m.at((0, 0, 0), (0, 180 * side, 0)):
                hs = [(-h[0] if side else h[0], *h[1:]) for h in holes]
                panel(m, L, FLOOR, TOP, t / 2, hs, PLASTER, tint=spec.get('inside', (.98, .95, .9)), bump=.005, seed=60 + side)
                for a, b in gaps(-L / 2, L / 2, hs):
                    m.box(((a + b) / 2, FLOOR + .07, t / 2 + .012), (b - a, .14, .025), WOOD, .006, tint=DARK)
        for h in holes:
            x, y, w, hh = h
            k = .1
            m.boxes([(x - w / 2 + k / 2, y + hh / 2, 0), (x + w / 2 - k / 2, y + hh / 2, 0), (x, y + hh - k / 2, 0)],
                    [(k, hh, t + .08), (k, hh, t + .08), (w, k, t + .08)], WOOD, .012, tint=spec.get('timber', OLD))
            m.anchor('inner_door', (x, FLOOR, 0), width=w)
        for a, b in gaps(-L / 2, L / 2, holes):
            m.solid(((a + b) / 2, TOP / 2, 0), (b - a, TOP, t), tag='partition')


def awning(m, w, d, y0, y1, z, stripes=14):
    """Markiza w pasy z falującym brzegiem."""
    n = stripes * (4 if m.level == 0 else 2)
    x = np.linspace(-w / 2, w / 2, n + 1)
    rows = 7 if m.level == 0 else 3
    t = np.linspace(0, 1, rows)
    sag = lambda u, v: -.05 * np.sin(np.pi * v) * (1 + .3 * np.sin(u * 5))
    P = np.array([[(a, y0 + (y1 - y0) * v + sag(a, v), z + d * v) for a in x] for v in t])
    lip = P[-1] + np.c_[np.zeros(n + 1), -.2 - .05 * np.abs(np.sin((x + w / 2) / w * stripes * np.pi)), np.full(n + 1, .012)]
    P = np.concatenate([P, lip[None]])
    band = np.floor((x[:-1] + x[1:] + w) / 2 / w * stripes).astype(int)
    for c in range(n):
        q = P[:, c:c + 2]
        tint = (.86, .2, .16) if band[c] % 2 == 0 else (1.05, .98, .86)
        uv = np.stack([q[..., 0], np.cumsum(np.r_[0, np.linalg.norm(np.diff(q[:, 0], axis=0), axis=1)])[:, None] * np.ones(2)], -1) / TILE
        m.grid(q, FABRIC, tint, uv=uv, flip=True)
        m.grid(q - [0, .012, 0], FABRIC, np.array(tint) * .8, uv=uv)
    for e in (-1, 1):
        m.tube([(e * (w / 2 - .02), y0 - .5, z + .02), (e * (w / 2 - .02), y1 - .02, z + d - .03)], .02, METAL, 6, tint=IRON)
    m.tube([(-w / 2, y1 - .02, z + d - .02), (w / 2, y1 - .02, z + d - .02)], .022, METAL, 6, tint=IRON)
