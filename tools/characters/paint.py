"""Tekstury PBR liczone wprost z powierzchni części: kolor, normalne, ORM (okluzja, szorstkość, metal).

Każdy piksel atlasu zna swoje miejsce na postaci, wypukłość i okluzję. Dzięki temu odpryski leżą na
krawędziach, brud w zagłębieniach, a szwy paneli mają prawdziwy przekrój na mapie normalnych.
Tekstury nie zawierają żadnego światła.
"""
import math
import os
import numpy as np
from concurrent.futures import ThreadPoolExecutor
from shapes import Slab, unit


def linear(hexa):
    c = np.array([int(hexa[i:i + 2], 16) for i in (0, 2, 4)]) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4).astype('f4')


def srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)


def smooth(low, high, x):
    s = np.clip((x - low) / (high - low), 0, 1)
    return s * s * (3 - 2 * s)


_RANDOM = np.random.default_rng(7).random((64, 64, 64)).astype('f4')


def noise(p, scale, seed=0):
    """Gładki szum 3D od 0 do 1. `scale` to rozmiar plamki w jednostkach modelu."""
    q = p / scale + np.array([seed * 7.31, seed * 3.77, seed * 11.93])
    i = np.floor(q).astype(np.int32)
    f = (q - i).astype('f4')
    f = f * f * (3 - 2 * f)
    x0, y0, z0 = (i[..., k] & 63 for k in range(3))
    x1, y1, z1 = (x0 + 1) & 63, (y0 + 1) & 63, (z0 + 1) & 63
    fx, fy, fz = f[..., 0], f[..., 1], f[..., 2]
    g = _RANDOM
    a = g[x0, y0, z0] * (1 - fx) + g[x1, y0, z0] * fx
    b = g[x0, y1, z0] * (1 - fx) + g[x1, y1, z0] * fx
    c = g[x0, y0, z1] * (1 - fx) + g[x1, y0, z1] * fx
    d = g[x0, y1, z1] * (1 - fx) + g[x1, y1, z1] * fx
    return (a * (1 - fy) + b * fy) * (1 - fz) + (c * (1 - fy) + d * fy) * fz


def fbm(p, scale, octaves=3, seed=0):
    total, weight, out = 0, 1.0, 0
    for k in range(octaves):
        out = out + noise(p, scale / 2.03 ** k, seed + k * 5) * weight
        total += weight
        weight *= .5
    return out / total


# nazwa: kolor, metal, szorstkość, rodzaj, odpryski, wytarcie krawędzi
MATERIALS = {
    # lakiery
    'ivory': ('d8cab0', 0, .33, 'enamel', .92, .7), 'teal': ('3b727e', 0, .33, 'enamel', .8, 1.0),
    'cream': ('ead9be', 0, .32, 'enamel', .7, .6), 'orange': ('d9540f', 0, .29, 'enamel', .75, .7),
    'green': ('184334', 0, .33, 'enamel', 1.35, 1.25), 'soot': ('2c292d', 0, .38, 'enamel', .5, .8),
    'red': ('a30f12', 0, .24, 'enamel', .25, .5),
    # metale
    'steel': ('5d595a', 1, .36, 'metal', 0, .5), 'gunmetal': ('3b383c', .92, .38, 'metal', 0, .7),
    'bright': ('a9a6a4', 1, .27, 'metal', 0, .3), 'brass': ('a07c4c', 1, .34, 'metal', 0, .7),
    'gold': ('c89a45', 1, .24, 'metal', 0, .5), 'copper': ('b8693f', 1, .31, 'metal', 0, .6),
    'iron': ('5a4a42', .9, .46, 'metal', 0, .8), 'pewter': ('b0b0b2', 1, .30, 'metal', 0, .4),
    # reszta
    'rubber': ('1f1c1d', 0, .68, 'rubber', 0, .5), 'gasket': ('121012', 0, .5, 'rubber', 0, 0),
    'black': ('08080a', 0, .42, 'plain', 0, 0), 'oak': ('9c6230', 0, .55, 'wood', 0, .5),
    'linen': ('cfc0a2', 0, .9, 'cloth', 0, 0),
}
KINDS = ('enamel', 'metal', 'rubber', 'plain', 'wood', 'cloth')
PRIMER = linear('5a3b28')
BARE = linear('6d6661')
DIRT = linear('2a1d14')


class Texels:
    """Kawałek atlasu jednej części. Funkcja `paint` części dokłada tu strefy, rowki i wzory."""

    def __init__(self, part, w, h, pad, seed):
        self.part = part
        self.pad = pad
        self.nu, self.nv = max(2, int(round(w))), max(2, int(round(h)))
        u = (np.arange(-pad, self.nu + pad) + .5) / self.nu
        v = (np.arange(-pad, self.nv + pad) + .5) / self.nv
        self.u, self.v = np.meshgrid(u, np.clip(v, 0, 1))
        s = part.surface
        self.p = s(self.u, self.v).astype('f8')
        # Wymiary piksela w jednostkach modelu.
        self.du = np.gradient(self.p, axis=1)
        self.dv = np.gradient(self.p, axis=0)
        self.mu = np.maximum(np.linalg.norm(self.du, axis=-1), 1e-6)
        lu, lv = s.size
        self.mv = np.maximum(np.linalg.norm(self.dv, axis=-1), 1e-6)
        inside = np.clip(self.v, .5 / self.nv, 1 - .5 / self.nv)
        self.mv = np.where((self.v == inside), self.mv, lv / self.nv)
        n = np.cross(self.du, self.dv)
        self.n = unit(n)
        mid = (int(self.nv * s.reference) + pad)
        ring = self.p[min(mid, len(self.p) - 1)]
        sign = 1.0
        if not isinstance(s, Slab):
            sign = np.sign(np.sum(self.n[min(mid, len(self.p) - 1)] * (ring - ring.mean(0)))) or 1.0
        self.n = self.n * sign
        self.curve = self._curvature()
        if hasattr(s, 'local'):
            local = s.local(self.u, self.v)
            self.x, self.y, self.t = local[..., 0], local[..., 1], local[..., 2]
            self.th = np.degrees(s.theta(self.u) + s.turn)
        self.seed = seed
        self.height = np.zeros(self.u.shape, 'f4')
        self.cavity = np.zeros(self.u.shape, 'f4')
        self.gloss = np.zeros(self.u.shape, 'f4')
        self.wet = np.zeros(self.u.shape, 'f4')
        self.fill(np.ones(self.u.shape, 'f4'), part.material)

    def _curvature(self):
        """Dodatnia na wypukłych krawędziach, w 1/jednostkę."""
        def along(axis, metric, d):
            dn = np.gradient(self.n, axis=axis)
            return np.sum(dn * d, axis=-1) / metric ** 2
        c = np.maximum(along(1, self.mu, self.du), along(0, self.mv, self.dv))
        c[~np.isfinite(c)] = 0
        return np.clip(c, -2000, 2000)

    # --- narzędzia dla części ---
    def fill(self, mask, name):
        color, metal, rough, kind, chips, wear = MATERIALS[name]
        layer = np.zeros(self.u.shape + (7 + len(KINDS),), 'f4') if not hasattr(self, 'layer') else self.layer
        value = np.zeros(7 + len(KINDS), 'f4')
        value[:3] = linear(color)
        value[3:7] = metal, rough, chips, wear
        value[7 + KINDS.index(kind)] = 1
        m = np.asarray(mask, 'f4')[..., None]
        self.layer = layer * (1 - m) + value * m

    def tint(self, mask, hexa, amount=1.0):
        m = (np.asarray(mask, 'f4') * amount)[..., None]
        self.layer[..., :3] = self.layer[..., :3] * (1 - m) + linear(hexa) * m

    def dist(self, f):
        """Przybliżona odległość ze znakiem od linii f = 0, w jednostkach modelu."""
        f = np.asarray(f, float)
        g = np.hypot(np.gradient(f, axis=1) / self.mu, np.gradient(f, axis=0) / self.mv)
        return f / np.maximum(g, 1e-9)

    @property
    def px(self):
        return float(np.median(np.maximum(self.mu, self.mv)))

    def inside(self, f, soft=1.0):
        """Maska f > 0 z wygładzoną krawędzią szerokości piksela."""
        return smooth(-soft * self.px, soft * self.px, self.dist(f))

    def groove(self, f, width=.0024, depth=.0016, where=None):
        """Szew paneli wzdłuż f = 0: rowek z zaokrąglonymi brzegami i ciemnym dnem."""
        d = np.abs(self.dist(f))
        w = max(width, 1.7 * self.px)
        cut = 1 - smooth(w * .3, w * .85, d)
        if where is not None:
            cut = cut * where
        self.height -= (depth * cut).astype('f4')
        self.cavity = np.maximum(self.cavity, cut.astype('f4'))

    def zone(self, f, name, seam=True, **groove):
        """Strefa innej farby tam, gdzie f > 0, z rowkiem na granicy."""
        self.fill(self.inside(f), name)
        if seam:
            self.groove(f, **groove)

    def emboss(self, f, height, soft=.0012):
        self.height += (height * smooth(-soft, soft, self.dist(f))).astype('f4')

    def panel(self, u0, u1, v0, v1, radius=.25):
        """Pole zaokrąglonego prostokąta w (u, v): dodatnie w środku, w jednostkach modelu."""
        lu, lv = self.part.surface.size
        cu, cv = (u0 + u1) / 2, (v0 + v1) / 2
        x = np.abs((self.u - cu + .5) % 1.0 - .5) * lu
        y = np.abs(self.v - cv) * lv
        a, b = (u1 - u0) / 2 * lu, (v1 - v0) / 2 * lv
        r = min(a, b) * radius
        qx, qy = x - a + r, y - b + r
        return -(np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r)


def finish(T, ao):
    """Zużycie, brud i mikrostruktura. Zwraca kolor, szorstkość, metal i wysokość."""
    p = T.p
    s = T.seed
    layer = T.layer
    color = layer[..., :3].copy()
    metal, rough, chips, wear = (layer[..., k].copy() for k in range(3, 7))
    kind = {k: layer[..., 7 + i] for i, k in enumerate(KINDS)}
    height = T.height.copy()
    has = lambda k: kind[k].max() > .01
    edge = smooth(60, 420, T.curve)
    soft_edge = smooth(14, 120, T.curve)
    broad = fbm(p, .055, 3, s)
    fine = noise(p, .0042, s + 3)
    cavity = np.maximum(T.cavity, smooth(.75, .2, ao) * .8)

    if has('enamel'):
        k = kind['enamel']
        # Lakier: lekko nierówny odcień i połysk, skórka pomarańczy ledwo widoczna pod światło.
        color *= (1 + (broad - .5) * .16 * k)[..., None]
        rough = rough + k * ((fbm(p, .02, 3, s + 9) - .5) * .16 + (broad - .5) * .1)
        height += k * (noise(p, .0075, s + 1) - .5) * .00006
        # Odpryski skupiają się w grupach i na krawędziach.
        cluster = smooth(.46, .74, fbm(p, .06, 3, s + 21))
        grit = noise(p, .0046, s + 31) * .56 + noise(p, .0021, s + 32) * .44
        level = .8 - .115 * cluster - .1 * soft_edge * wear - .16 * edge * wear
        chip = smooth(level, level + .035, grit) * chips.clip(0, 1.4) * k
        halo = smooth(level - .04, level + .01, grit) * chips.clip(0, 1.4) * k
        rub = edge * wear * smooth(.42, .7, fbm(p, .013, 3, s + 41)) * k
        bare = np.maximum(chip, rub * .9)
        deep = smooth(.45, .62, noise(p, .01, s + 51)) * bare
        color = color * (1 - .35 * halo[..., None]) + PRIMER * (.12 * halo[..., None])
        under = PRIMER * (1 - deep[..., None]) + BARE * deep[..., None]
        color = color * (1 - bare[..., None]) + under * bare[..., None]
        metal = metal * (1 - bare) + .85 * deep
        rough = rough * (1 - bare) + bare * .52
        height -= .00035 * bare
        rough = _scratches(T, rough, color, k * chips.clip(0, 1.4))
    if has('metal'):
        k = kind['metal']
        # Ślady obróbki biegną wzdłuż obwodu, a patyna zbiera się w zagłębieniach.
        lu, lv = T.part.surface.size
        brushed = _streaks(T.v * lv, T.u * lu, s)
        spots = fbm(p, .018, 4, s + 61)
        color *= (1 + k * ((brushed - .5) * .16 + (spots - .5) * .34))[..., None]
        rough = rough + k * ((brushed - .5) * .12 + (spots - .5) * .3)
        height += k * (brushed - .5) * .00003
        patina = np.clip(cavity * 1.1 + smooth(.58, .8, spots) * .45, 0, 1) * k * smooth(0, .4, wear)
        color = color * (1 - .72 * patina[..., None])
        rough = rough + .22 * patina
        shine = soft_edge * wear * k * smooth(.3, .6, fbm(p, .01, 2, s + 71))
        color = color * (1 + .55 * shine[..., None])
        rough = rough - .1 * shine
    if has('rubber'):
        k = kind['rubber']
        height += k * (fine - .5) * .00016
        color = color * (1 + k * ((fine - .5) * .3 + (broad - .5) * .5))[..., None]
        dust = smooth(.5, .8, fbm(p, .03, 3, s + 81)) * k * (.35 + soft_edge * wear)
        color = color + dust[..., None] * linear('6b5f55') * .22
        rough = rough + k * (broad - .5) * .16 + dust * .08
    if has('wood'):
        color, rough, height = _wood(T, color, rough, height, kind['wood'], edge, ao)
    if has('cloth'):
        color, rough, height = _cloth(T, color, rough, height, kind['cloth'], ao)

    # Brud w szwach i pod krawędziami, z miękkim zaciekiem obok.
    grime = np.clip(T.cavity * .85 + smooth(.62, .15, ao) * .38 * (.5 + broad), 0, 1)
    grime = grime * (1 - kind['cloth'] * .7) * (1 - kind['plain'])
    color = color * (1 - grime[..., None]) + DIRT * .55 * grime[..., None]
    metal = metal * (1 - .75 * grime)
    rough = rough * (1 - grime) + .72 * grime
    rough = rough + T.gloss
    return color, np.clip(rough, .06, .98), np.clip(metal, 0, 1), height


def _streaks(across, along, seed):
    q = np.stack([across / .0011, along / .06, np.zeros_like(across)], -1)
    return noise(q, 1.0, seed + 5) * .6 + noise(q * np.array([2.7, 1, 1]), 1.0, seed + 6) * .4


def _scratches(T, rough, color, amount):
    """Kilka cienkich rys w losowych miejscach, dłuższych i krótszych, prawie prostych."""
    lu, lv = T.part.surface.size
    rng = np.random.default_rng(T.seed + 991)
    count = min(60, int(lu * lv * 900) + (1 if rng.random() < .4 else 0))
    p = T.pad
    for _ in range(count):
        u, v = rng.random(2)
        angle = rng.normal(.5, .7)
        length = rng.uniform(.004, .02)
        x, y = u * T.nu + p, v * T.nv + p
        sx, sy = lu / T.nu, lv / T.nv
        r = int(length / min(sx, sy)) + 3
        x0, x1 = max(0, int(x) - r), min(T.u.shape[1], int(x) + r)
        y0, y1 = max(0, int(y) - r), min(T.u.shape[0], int(y) + r)
        if x1 <= x0 or y1 <= y0:
            continue
        gy, gx = np.mgrid[y0:y1, x0:x1]
        dx, dy = (gx - x) * sx, (gy - y) * sy
        a = dx * math.cos(angle) + dy * math.sin(angle)
        b = -dx * math.sin(angle) + dy * math.cos(angle) + a * a * rng.normal(0, 6)
        w = max(.00035, .55 * T.px)
        m = smooth(w * 1.5, w * .4, np.abs(b)) * smooth(length / 2, length / 3, np.abs(a)) * amount[y0:y1, x0:x1]
        tone = PRIMER if rng.random() < .6 else BARE
        strength = rng.uniform(.25, .7)
        color[y0:y1, x0:x1] += (tone - color[y0:y1, x0:x1]) * (m * strength)[..., None]
        rough[y0:y1, x0:x1] += m * .2
        T.height[y0:y1, x0:x1] -= (m * .0001).astype('f4')
    return rough


def _wood(T, color, rough, height, k, edge, ao):
    """Dąb: słoje wzdłuż klepki, pory, każda klepka z innego kawałka drewna. `T.stave` ustawia część."""
    stave = getattr(T, 'stave', np.zeros(T.u.shape))
    across = getattr(T, 'across', T.u * T.part.surface.size[0])
    along = getattr(T, 'along', T.v * T.part.surface.size[1])
    rng = np.random.default_rng(T.seed + 5)
    table = rng.random((256, 4)).astype('f4')
    own = table[stave.astype(int) % 256]
    shift = own[..., 0] * 40
    q = np.stack([across / .012 + shift, along / .22 + own[..., 1] * 20, shift], -1)
    bend = fbm(q, 1.0, 2, 11)
    # Słoje: faliste pasma, które przy środku klepki tworzą łuki.
    rings = across / .0085 + bend * 5.5 + own[..., 2] * 9
    grain = .5 + .5 * np.sin(rings * math.pi)
    late = smooth(.62, 1.0, grain)                 # ciemne, wąskie słoje zimowe
    fibre = noise(np.stack([across / .0011 + shift, along / .085, shift], -1), 1.0, 13)
    thread = noise(np.stack([across / .0024 + shift, along / .16, shift + 7], -1), 1.0, 15)
    pores = smooth(.70, .86, noise(np.stack([across / .0008 + shift, along / .026, shift], -1), 1.0, 17)) * (.35 + .65 * late)
    light, base, dark = linear('b56a2e'), linear('7d401a'), linear('381a0b')
    mix = np.clip(late * .55 + fibre * .42 + thread * .40 - .22, 0, 1)[..., None]
    wood = light * (1 - mix) + base * mix
    wood = wood * (1 + (own[..., 3] - .5) * .52)[..., None]
    wood = wood * (1 - pores[..., None] * .55) + dark * pores[..., None] * .3
    damp = getattr(T, 'damp', np.zeros(T.u.shape))
    damp = np.clip(damp * (.55 + fbm(T.p, .05, 3, 23) * .9), 0, 1)
    wood = wood * (1 - damp[..., None] * .55)
    worn = edge * smooth(.4, .65, fbm(T.p, .012, 2, 29))
    wood = wood * (1 + .35 * worn[..., None])
    m = k[..., None]
    color = color * (1 - m) + wood * m
    rough = rough * (1 - k) + k * (.52 + (fibre - .5) * .16 + pores * .15 - damp * .2 + worn * .08)
    height = height + k * (-(pores * .00016) + (fibre - .5) * .00008 - grain * .00005)
    _ = ao
    return color, rough, height


def _cloth(T, color, rough, height, k, ao):
    """Len: splot płócienny widoczny z bliska, nierówne nitki, przetarcia i plamy."""
    lu, lv = T.part.surface.size
    step = getattr(T, 'weave', .0034)
    a, b = T.u * lu / step, T.v * lv / step
    q = np.stack([a * .9, b * .06, np.zeros_like(a)], -1)
    warp = noise(q, 1.0, 3)
    weft = noise(np.stack([a * .06, b * .9, np.zeros_like(a) + 9], -1), 1.0, 5)
    fade = smooth(.75, .4, T.px / step)    # gdy piksel jest większy od nitki, splot znika bez mory
    over = np.sin(a * math.pi) * np.sin(b * math.pi)
    thread = np.abs(np.sin(a * math.pi)) * (over > 0) + np.abs(np.sin(b * math.pi)) * (over <= 0)
    weave = (thread - .6) * fade
    color = color * (1 + k * (weave * .22 + (warp - .5) * .18 + (weft - .5) * .18
                              + (fbm(T.p, .05, 3, 31) - .5) * .16))[..., None]
    stain = smooth(.6, .78, fbm(T.p, .045, 4, 37)) * getattr(T, 'stains', .5) * k
    color = color * (1 - stain[..., None] * .4) + linear('6f4f2c') * (stain * .12)[..., None]
    height = height + k * weave * .0005
    rough = rough + k * (stain * -.08)
    _ = ao
    return color, rough, height


def bake(body, ao, folder, size, runtime=(2048, 1024), workers=8):
    """Liczy atlas w rozmiarze źródłowym i zapisuje mapy przez podany zapis obrazów."""
    pad = max(4, size // 512)
    out = {'color': np.zeros((size, size, 3), 'f4'), 'orm': np.zeros((size, size, 3), 'f4'),
           'normal': np.zeros((size, size, 3), 'f4')}
    out['orm'][...] = (1, .6, 0)
    out['normal'][...] = (.5, .5, 1)
    out['color'][...] = .1

    def one(item):
        number, (name, (part, x, y, w, h, turned)) = item
        T = Texels(part, w, h, pad, 13 + number * 17)
        x0, y0 = int(round(x)) - pad, int(round(y)) - pad
        shape = T.u.shape[::-1] if turned else T.u.shape
        ys = np.clip(np.arange(y0, y0 + shape[0]), 0, size - 1)
        xs = np.clip(np.arange(x0, x0 + shape[1]), 0, size - 1)
        local = ao[np.ix_(ys * ao.shape[0] // size, xs * ao.shape[1] // size)]
        if part.paint:
            part.paint(T)
        color, rough, metal, height = finish(T, local.T if turned else local)
        height = height + T.height * 0
        mu, mv = T.mu, T.mv
        if turned:
            color, rough, metal, height = color.transpose(1, 0, 2), rough.T, metal.T, height.T
            mu, mv = mv.T, mu.T
        gx = np.clip(np.gradient(height, axis=1) / mu, -2.5, 2.5)
        gy = np.clip(np.gradient(height, axis=0) / mv, -2.5, 2.5)
        n = unit(np.stack([-gx, gy, np.ones_like(gx)], -1))
        cavity = T.cavity.T if turned else T.cavity
        occlusion = np.clip(local * (1 - .55 * cavity), 0, 1)
        return ys, xs, color, np.stack([occlusion, rough, metal], -1), n * .5 + .5

    with ThreadPoolExecutor(workers) as pool:
        for ys, xs, color, orm, normal in pool.map(one, enumerate(body.charts.items())):
            at = np.ix_(ys, xs)
            out['color'][at], out['orm'][at], out['normal'][at] = color, orm, normal
    os.makedirs(folder, exist_ok=True)
    files = {}
    for kind, image in out.items():
        for target in sorted({size, *(r for r in runtime if r <= size)}, reverse=True):
            step = size // target
            small = image if step == 1 else image.reshape(target, step, target, step, 3).mean((1, 3))
            if kind == 'normal':
                small = unit(small * 2 - 1) * .5 + .5
            if kind == 'color':
                small = srgb(small)
            path = os.path.join(folder, f'{body.name}_{kind}_{target}')
            files[kind, target] = write_image(path + ('.png' if target == size else '.webp'), small)
    return files


def write_image(path, image, quality=90):
    import bpy
    h, w, _ = image.shape
    data = np.ones((h, w, 4), 'f4')
    data[..., :3] = image
    name = os.path.basename(path)
    old = bpy.data.images.get(name)
    if old:
        bpy.data.images.remove(old)
    picture = bpy.data.images.new(name, w, h, alpha=False, float_buffer=False)
    picture.colorspace_settings.name = 'Non-Color'
    picture.pixels.foreach_set(data[::-1].reshape(-1))
    picture.file_format = 'WEBP' if path.endswith('webp') else 'PNG'
    picture.filepath_raw = path
    picture.save(quality=quality)
    bpy.data.images.remove(picture)
    return path
