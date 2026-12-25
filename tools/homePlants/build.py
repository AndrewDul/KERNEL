"""Buduje rośliny do domu Patcha. Uruchamia się ręcznie:

    python tools/homePlants/build.py [katalog wyników]

Bez katalogu zapisuje wprost do gry. Potrzebuje numpy, scipy i Pillow. Układ pliku jest taki jak w
tools/packMolHome.ts: korzeń o nazwie modelu, siatka z wariantami LOD @1 i @2 oraz bryła COL_.
"""
import io
import json
import struct
import sys
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from atlas import GRID, T, build as draw_atlas  # noqa: E402

UP = np.array([0., 1, 0])
#: Margines pola atlasu, żeby sąsiednie barwy nie przeciekały w mipmapach.
INSET = .02


def unit(a):
    return a / np.maximum(1e-9, np.linalg.norm(a, axis=-1, keepdims=True))


def around(azimuth):
    return np.array([np.sin(azimuth), 0, np.cos(azimuth)])


class Plant:
    def __init__(self, level):
        self.level = level
        self.parts = []
        self.count = 0
        self.rng = np.random.default_rng(3)

    def n(self, *counts):
        """Liczba podziałów dla bieżącego wariantu."""
        return counts[min(self.level, len(counts) - 1)]

    def grid(self, points, u, v, tile, outward=None):
        """Gładka siatka z tablicy punktów [wiersz, kolumna]. Normalne liczą się z powierzchni."""
        rows, cols = points.shape[:2]
        du = np.gradient(points, axis=1)
        dv = np.gradient(points, axis=0)
        normal = unit(np.cross(dv, du))
        bad = np.linalg.norm(np.cross(dv, du), axis=-1) < 1e-10
        normal[bad] = unit(normal[~bad].mean(0)) if (~bad).any() else UP
        flip = outward is not None and (normal * outward).sum() < 0
        if flip:
            normal = -normal
        tangent = unit(du - normal * (du * normal).sum(-1, keepdims=True))
        tangent[np.linalg.norm(tangent, axis=-1) < .5] = np.array([1., 0, 0])
        side = np.where((np.cross(normal, tangent) * -dv).sum(-1) < 0, -1., 1.)
        u, v = np.broadcast_arrays(u, v)
        uv = np.stack([(tile % GRID + INSET + u * (1 - 2 * INSET)) / GRID,
                       (tile // GRID + INSET + v * (1 - 2 * INSET)) / GRID], -1)
        i = np.arange(rows * cols).reshape(rows, cols)
        a, b, c, d = i[:-1, :-1], i[:-1, 1:], i[1:, :-1], i[1:, 1:]
        faces = np.stack([a, b, d, a, d, c], -1).reshape(-1, 3)
        flat = points.reshape(-1, 3)
        face = np.cross(flat[faces[:, 1]] - flat[faces[:, 0]], flat[faces[:, 2]] - flat[faces[:, 0]])
        faces = faces[np.linalg.norm(face, axis=1) > 1e-9]
        face = np.cross(flat[faces[:, 1]] - flat[faces[:, 0]], flat[faces[:, 2]] - flat[faces[:, 0]])
        wrong = (face * normal.reshape(-1, 3)[faces].mean(1)).sum(1) < 0
        faces[wrong] = faces[wrong][:, ::-1]
        self.parts.append((flat, normal.reshape(-1, 3), np.concatenate(
            [tangent.reshape(-1, 3), side.reshape(-1, 1)], 1), uv.reshape(-1, 2), faces + self.count))
        self.count += len(flat)

    def lathe(self, profile, tile, steps=(40, 24, 12), centre=(0, 0, 0), smooth=False):
        """Bryła obrotowa. Każdy odcinek profilu ma własne krawędzie, chyba że jest gładki."""
        n = self.n(*steps)
        a = np.linspace(0, 2 * np.pi, n + 1)
        profile = np.array(profile, float)
        v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(profile, axis=0), axis=1))])
        v /= v[-1]
        pairs = [np.arange(len(profile))] if smooth else [np.array([k, k + 1]) for k in range(len(profile) - 1)]
        ping = np.abs((np.linspace(0, 4, n + 1) + 1) % 2 - 1)
        for ids in pairs:
            r, y = profile[ids, 0][:, None], profile[ids, 1][:, None]
            points = np.stack([r * np.sin(a), np.broadcast_to(y, (len(ids), n + 1)), r * np.cos(a)], -1)
            edge = profile[ids[-1]] - profile[ids[0]]
            out = np.stack([np.sin(a) * -edge[1], np.full(n + 1, edge[0]), np.cos(a) * -edge[1]], -1)
            self.grid(points + np.array(centre), ping[None], v[ids][:, None], tile, out)

    def tube(self, path, radius, tile, sides=(8, 6, 4)):
        path = np.array(path, float)
        radius = np.broadcast_to(radius, len(path))
        n = self.n(*sides)
        along = unit(np.gradient(path, axis=0))
        helper = np.array([1., 0, 0]) if abs(along[0][0]) < .8 else np.array([0, 0, 1.])
        x = unit(np.cross(along, helper))
        y = np.cross(along, x)
        a = np.linspace(0, 2 * np.pi, n + 1)
        ring = np.cos(a)[None, :, None] * x[:, None] + np.sin(a)[None, :, None] * y[:, None]
        points = path[:, None] + ring * radius[:, None, None]
        self.grid(points, np.abs(np.linspace(-1, 1, n + 1))[None], np.linspace(0, 1, len(path))[:, None], tile, ring)

    def leaf(self, base, azimuth, rise, length, tile, *, droop=.6, roll=0., fold=.12, width=.5, back=2.1,
             front=.35, body=.8, shape=lambda v: 1., lobes=0, wave=.0, cols=(6, 4, 2), rows=(12, 8, 4), split=.4,
             twist=0.):
        """Liść wygięty wzdłuż nerwu. Nerwy boczne odchodzą od kąta `back` przy ogonku do `front` na czubku."""
        phase = self.rng.uniform(0, 6)
        fine = np.linspace(0, 1, 25)
        angle = rise - droop * fine
        head = around(azimuth)
        direction = np.cos(angle)[:, None] * head + np.sin(angle)[:, None] * UP
        curve = np.concatenate([np.zeros((1, 3)), np.cumsum((direction[1:] + direction[:-1]) / 2 / 24, axis=0)]) * length
        cross = np.cross(UP, head)

        def surface(r, v, s):
            spread = back + (front - back) * v ** .8
            reach = width * length * shape(v) * r
            t = body * v + reach * np.cos(spread) / length
            x = s * reach * np.sin(spread)
            at = np.stack([np.interp(t, fine, curve[:, k]) for k in range(3)], -1)
            # Za ogonkiem nerw już nie biegnie, więc płat idzie dalej po prostej.
            at = at + np.minimum(t, 0)[..., None] * length * direction[0]
            along = np.stack([np.interp(t, fine, direction[:, k]) for k in range(3)], -1)
            turn = roll + twist * v
            normal = unit(np.cross(along, cross))
            c, z = np.cos(turn)[..., None], np.sin(turn)[..., None]
            side, up = cross * c + normal * z, normal * c - cross * z
            lift = fold * np.abs(x) - .9 * x * x / max(length, .01) * (fold > 0)
            lift = lift + wave * length * np.sin(v * 17 + phase + 2 * s) * r * r
            return base + at + side * x[..., None] + up * lift[..., None]

        columns = np.linspace(0, 1, self.n(*cols) + 1)
        for s in (-1, 1):
            if lobes:
                step = self.n(4, 3, 2)
                for k in range(lobes):
                    t = np.linspace(-.5, .5, step + 1)[:, None]
                    far = np.clip((columns - split) / (1 - split), 0, 1)[None]
                    grip = 1 - .3 * np.sqrt(far) - .5 * far ** 4
                    v = np.clip((k + .5 + t * grip) / lobes, 0, 1)
                    r = np.broadcast_to(columns[None], v.shape) * (1 - .1 * (2 * t) ** 2 * far)
                    self.grid(surface(r, v, s), .5 + s * r / 2, v, tile, UP)
            else:
                v = np.linspace(0, 1, self.n(*rows) + 1)[:, None]
                r = np.broadcast_to(columns[None], (len(v), len(columns)))
                self.grid(surface(r, np.broadcast_to(v, r.shape), s), .5 + s * r / 2, v, tile, UP)

    def arrays(self, scale, back=.46):
        """Liście z tyłu nie sięgają dalej niż do ściany, przy której stoi donica."""
        out = [np.concatenate([p[k] for p in self.parts]) for k in range(5)]
        out[0] = out[0] * scale
        z = out[0][:, 2]
        start = .36
        far = z < -start
        z[far] = -start - (back - start) * np.tanh((-z[far] - start) / (back - start))
        return out


def path(a, b, sag, n=7):
    t = np.linspace(0, 1, n)[:, None]
    return a + (b - a) * t + sag * (4 * t * (1 - t))


def pot(p, r, h, tile, band, y=0., taper=.78, rim=.022, soil=.05):
    """Emaliowana donica z metalową obręczą, wywiniętym brzegiem i nitami."""
    bottom = r * taper
    at = lambda k: bottom + (r - bottom) * k  # noqa: E731
    p.lathe([(0, y), (bottom - .015, y), (bottom, y + .015), (at(.93), y + h * .93)], T[tile])
    p.lathe([(at(.93), y + h * .93), (r + rim, y + h * .93), (r + rim + .006, y + h * .945), (r + rim + .006, y + h - .008),
             (r + rim - .004, y + h), (r - .012, y + h), (r - .02, y + h - .01), (r - .022, y + h - soil)], T[band])
    for k in (.16, .2):
        p.lathe([(at(k) + .002, y + h * k), (at(k) + .012, y + h * k + .006), (at(k + .03) + .012, y + h * (k + .03)),
                 (at(k + .03) + .002, y + h * (k + .03) + .006)], T[band]) if k == .16 else None
    if p.level == 0:
        for a in np.linspace(0, 2 * np.pi, 10, endpoint=False):
            c = around(a) * (at(.175) + .013) + UP * (y + h * .178)
            p.tube([c - around(a) * .004, c + around(a) * .007, c + around(a) * .009], [.011, .009, .0005], T['steel'], (6,))
    # Ziemia jest wypukła i nierówna.
    n, m = p.n(20, 14, 8), p.n(5, 3, 2)
    a, k = np.linspace(0, 2 * np.pi, n + 1), np.linspace(0, 1, m + 1)[:, None]
    bump = .014 * np.sin(3 * a + 7 * k) * k * (1 - k) * 4
    top = y + h - soil + .035 * (1 - k ** 2) + bump
    R = (r - .018) * k
    points = np.stack([R * np.sin(a), np.broadcast_to(top, (m + 1, n + 1)), R * np.cos(a)], -1)
    p.grid(points, .5 + .5 * k * np.sin(a), .5 + .5 * k * np.cos(a), T['soil'], UP)
    return y + h - soil + .03


def monstera(p):
    top = pot(p, .25, .42, 'navy', 'brass')
    rng = p.rng
    for i in range(13):
        a = i * 2.39996 + rng.uniform(-.2, .2)
        inner = i / 12
        reach = .36 - .26 * inner + rng.uniform(-.03, .03)
        height = .34 + .6 * inner + rng.uniform(-.05, .05)
        base = around(a + 1) * .05 + UP * (top - .03)
        end = around(a) * reach + UP * (top + height)
        p.tube(path(base, end, around(a) * -.05 + UP * .1, p.n(9, 6, 4)), np.linspace(.013, .008, p.n(9, 6, 4)), T['stem'])
        size = rng.uniform(.34, .42) * (1 - .22 * inner)
        p.leaf(end, a, .1 + .35 * inner, size, T['monstera'], droop=1.05, roll=rng.uniform(-.25, .25), fold=.16, width=.56,
               back=2.25, front=.42, body=.78, lobes=6, wave=.02, cols=(7, 4, 3), split=.36,
               shape=lambda v: .72 + .4 * np.sin(np.pi * np.clip(v * .9 + .1, 0, 1)) - .32 * v)
    # Zwinięty młody liść w środku.
    tip = np.array([.02, top + 1.1, .02])
    p.tube(path(np.array([0, top - .03, 0]), tip, np.array([.04, 0, 0]), 8), [.012, .011, .01, .01, .013, .016, .011, .001], T['stem'])
    return .27, .44


def snake(p):
    top = pot(p, .19, .4, 'cream', 'burgundy', taper=.88)
    rng = p.rng
    for i in range(13):
        a = i * 2.39996
        base = around(a) * (.03 + .085 * np.sqrt(i / 13)) + UP * (top - .03)
        length = rng.uniform(.95, 1.25) * (1 - .35 * (i / 13) ** 2)
        p.leaf(base, a + rng.uniform(-.3, .3), np.pi / 2 - rng.uniform(.03, .08) - .007 * i, length, T['snake'],
               droop=rng.uniform(-.02, .12), roll=0, twist=rng.uniform(-.9, .9), fold=.35, width=.05, back=np.pi / 2,
               front=np.pi / 2, body=1, wave=.006, cols=(3, 2, 1), rows=(16, 9, 5),
               shape=lambda v: (.72 + .5 * np.sin(np.pi * v ** .8) * .8) * np.sqrt(np.clip(1 - v ** 7, .0008, 1)))
    return .21, .42


def fern(p):
    # Trójnóg z drewna i mosiężna obręcz pod donicą.
    for k in range(3):
        a = k * 2 * np.pi / 3 + .4
        p.tube([around(a) * .25, around(a) * .2 + UP * .27, around(a) * .192 + UP * .33], [.014, .019, .017], T['wood'], (10, 7, 5))
        p.tube([around(a) * .25, around(a) * .249 + UP * .035], [.018, .02], T['brass'], (10, 7, 5))
    p.lathe([(.15, .27), (.198, .27), (.198, .292), (.15, .292), (.15, .27)], T['brass'])
    top = pot(p, .21, .27, 'burgundy', 'brass', y=.29, taper=.74)
    rng = p.rng
    fronds = 19
    for i in range(fronds):
        a = i * 2.39996
        inner = i / fronds
        length = rng.uniform(.46, .58) * (1 - .25 * inner)
        rise = .75 + .65 * inner + rng.uniform(-.08, .08)
        droop = 1.9 - .5 * inner
        base = around(a) * .05 * (1 - inner) + UP * (top - .02)
        n = 24
        t = np.linspace(0, 1, n)
        angle = rise - droop * t ** 1.3
        go = np.cos(angle)[:, None] * around(a) + np.sin(angle)[:, None] * UP
        spine = base + np.concatenate([np.zeros((1, 3)), np.cumsum((go[1:] + go[:-1]) / 2 / (n - 1), axis=0)]) * length
        keep = np.linspace(0, n - 1, p.n(10, 6, 4)).round().astype(int)
        p.tube(spine[keep], np.linspace(.0055, .0015, len(keep)), T['stem'], (5, 4, 3))
        pairs = p.n(17, 12, 8)
        for k in range(pairs):
            q = .13 + .87 * k / (pairs - 1)
            at = np.array([np.interp(q, t, spine[:, c]) for c in range(3)])
            slope = np.interp(q, t, angle)
            size = (.105 * np.sin(np.pi * (q * .84 + .13)) ** .8 + .012) * (17 / pairs) ** .35
            for s in (-1, 1):
                p.leaf(at, a + s * (1.15 - .3 * q), slope * .45 - .1, size, T['fern'], droop=.7, fold=.1, width=.17 * (17 / pairs) ** .4,
                       back=1.6, front=.8, body=.95, cols=(1, 1, 1), rows=(4, 3, 2),
                       shape=lambda v: np.sqrt(np.clip(1 - v ** 2.5, .001, 1)) * (.75 + .3 * v))
    return .25, .58


def dracaena(p):
    top = pot(p, .27, .44, 'teal', 'steel', taper=.86)
    rng = p.rng
    for k, (a, tall) in enumerate([(.4, 1.12), (2.5, .74), (4.5, .42)]):
        base = around(a) * .08 + UP * (top - .04)
        end = around(a) * (.12 + .05 * k) + UP * (top + tall)
        line = path(base, end, around(a + 1.6) * .035, p.n(12, 7, 4))
        p.tube(line, np.linspace(.034, .024, len(line)), T['cane'], (12, 8, 5))
        crown = 30 - 4 * k
        for i in range(crown):
            inner = i / crown
            b = i * 2.39996 + k
            at = end + UP * (.17 * inner - .05) + around(b) * .018
            p.leaf(at, b, -.1 + 1.45 * inner + rng.uniform(-.1, .1), rng.uniform(.4, .5) * (1 - .25 * inner), T['dracaena'],
                   droop=1.25 - .5 * inner, fold=.5, width=.042, back=np.pi / 2, front=np.pi / 2, body=1, twist=rng.uniform(-.4, .4),
                   cols=(2, 1, 1), rows=(10, 6, 4),
                   shape=lambda v: (.6 + .6 * np.sin(np.pi * np.clip(v * 1.1 + .1, 0, 1))) * np.clip((1 - v) * 3.2, .01, 1) ** .7)
        p.tube([end, end + UP * .1, end + UP * .2], [.022, .017, .003], T['stem'], (8, 6, 4))
    return .29, .46


def ficus(p):
    top = pot(p, .22, .37, 'burgundy', 'steel', taper=.7)
    rng = p.rng
    for k, (a, tall) in enumerate([(.6, 1.02), (2.8, .8), (4.7, .56)]):
        base = around(a) * .05 + UP * (top - .04)
        end = around(a) * .16 + UP * (top + tall)
        line = path(base, end, around(a + .8) * .04, 24)
        keep = np.linspace(0, 23, p.n(12, 7, 4)).round().astype(int)
        p.tube(line[keep], np.linspace(.017, .008, len(keep)), T['cane'], (10, 7, 5))
        leaves = [13, 10, 8][k]
        for i in range(leaves):
            q = .2 + .78 * i / (leaves - 1)
            at = np.array([np.interp(q, np.linspace(0, 1, 24), line[:, c]) for c in range(3)])
            b = a + i * 2.39996
            go = around(b) * .055 + UP * .035
            p.tube([at, at + go * .5 + UP * .006, at + go], [.005, .0045, .004], T['sheath'], (6, 4, 3))
            p.leaf(at + go, b, .35 + .6 * q, rng.uniform(.27, .33) * (1.1 - .35 * q), T['ficus'], droop=.95 - .3 * q,
                   roll=rng.uniform(-.2, .2), fold=.22, width=.34, back=1.5, front=.75, body=.86, wave=.008, cols=(5, 3, 2),
                   rows=(12, 7, 4), shape=lambda v: np.sin(np.pi * np.clip(v * .86 + .1, 0, 1)) ** .75)
        p.tube([end, end + around(a) * .015 + UP * .07, end + around(a) * .03 + UP * .13], [.008, .009, .001], T['sheath'], (8, 5, 4))
    return .24, .39


PLANTS = dict(Monstera=monstera, SnakePlant=snake, Fern=fern, Dracaena=dracaena, Ficus=ficus)


#: Wielkość względem mebli. Sansewieria stoi w najwęższej luce, więc rośnie tylko w górę.
SCALE = dict(Monstera=1.1, SnakePlant=1.05, Fern=1.2, Dracaena=1.1, Ficus=1.25)


def pack(meshes, images):
    blob, views, accessors = bytearray(), [], []

    def view(data, target=None):
        blob.extend(b'\0' * (-len(blob) % 4))
        views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(data), **({'target': target} if target else {})))
        blob.extend(data)
        return len(views) - 1

    def accessor(array, kind, target):
        code = {np.dtype('f4'): 5126, np.dtype('u2'): 5123, np.dtype('u4'): 5125}[array.dtype]
        item = dict(bufferView=view(array.tobytes(), target), componentType=code, count=array.size if kind == 'SCALAR' else len(array), type=kind)
        if kind == 'VEC3':
            item.update(min=array.min(0).tolist(), max=array.max(0).tolist())
        accessors.append(item)
        return len(accessors) - 1

    nodes, roots, shapes = [], [], []
    for name, (levels, radius, height) in meshes.items():
        root = dict(name=name, children=[])
        roots.append(len(nodes))
        nodes.append(root)
        for level, (pos, normal, tangent, uv, faces) in enumerate(levels):
            pos, normal, tangent, uv = (a.astype('f4') for a in (pos, normal, tangent, uv))
            index = faces.astype('u2' if len(pos) < 65536 else 'u4').reshape(-1)
            own = f'{name}_leaves' + (f'@{level}' if level else '')
            shapes.append(dict(name=own, primitives=[dict(material=0, indices=accessor(index, 'SCALAR', 34963), attributes=dict(
                POSITION=accessor(pos, 'VEC3', 34962), NORMAL=accessor(normal, 'VEC3', 34962),
                TEXCOORD_0=accessor(uv, 'VEC2', 34962), TANGENT=accessor(tangent, 'VEC4', 34962)))]))
            root['children'].append(len(nodes))
            nodes.append(dict(name=own, mesh=len(shapes) - 1))
        root['children'].append(len(nodes))
        # Kolizję ma sama donica. Liście sięgają nad głowę kota i mogą lekko zwisać nad przejściem.
        side = round(radius * 1.8, 3)
        nodes.append(dict(name=f'COL_{name}', translation=[0, height / 2, 0], extras=dict(box=[side, height, side])))
    textures = []
    for name, image in zip(('plants_colour', 'plants_orm', 'plants_normal'), images):
        data = io.BytesIO()
        image.save(data, 'WEBP', quality=88, method=6)
        textures.append(dict(name=name, bufferView=view(data.getvalue()), mimeType='image/webp'))
    blob.extend(b'\0' * (-len(blob) % 4))
    doc = dict(
        asset=dict(version='2.0', generator='KERNEL homePlants'), scene=0, scenes=[dict(nodes=roots)], nodes=nodes, meshes=shapes,
        materials=[dict(name='Plant', doubleSided=True, pbrMetallicRoughness=dict(
            baseColorTexture=dict(index=0), metallicRoughnessTexture=dict(index=1)),
            occlusionTexture=dict(index=1), normalTexture=dict(index=2, scale=.7))],
        textures=[dict(extensions=dict(EXT_texture_webp=dict(source=i))) for i in range(3)], images=textures,
        extensionsUsed=['EXT_texture_webp'], extensionsRequired=['EXT_texture_webp'],
        accessors=accessors, bufferViews=views, buffers=[dict(byteLength=len(blob))])
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    size = 28 + len(text) + len(blob)
    return struct.pack('<4sIIII', b'glTF', 2, size, len(text), 0x4E4F534A) + text + struct.pack('<II', len(blob), 0x4E4942) + bytes(blob)


if __name__ == '__main__':
    here = Path(__file__).resolve().parents[2]
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else here / 'public/assets/models/home'
    built = {}
    for name, make in PLANTS.items():
        levels = []
        for level in range(3):
            plant = Plant(level)
            radius, height = make(plant)
            levels.append(plant.arrays(SCALE[name]))
        box = levels[0][0]
        print(name, [len(level[4]) for level in levels], 'size', np.round(np.ptp(box, axis=0), 2))
        built[name] = (levels, radius * SCALE[name], height * SCALE[name])
    images = draw_atlas((1024, 512))
    lite = {name: (levels[1:], radius, height) for name, (levels, radius, height) in built.items()}
    for file, models, size in (('Plants.glb', built, 1024), ('Plants_Lite.glb', lite, 512)):
        data = pack(models, images[size])
        (target / file).write_bytes(data)
        print(file, len(data) // 1024, 'KB')
    if len(sys.argv) > 1:
        images[1024][0].save(target / 'plants_colour.png')
