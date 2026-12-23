"""Bryły rozdziału „Pierwszy oddech”. Osie: X w prawo, Y w górę, Z do przodu, metry.

Model to nazwane części (węzły GLB). Każdy wierzchołek pamięta warstwę materiału, barwę, okluzję
i drugą warstwę (na przykład mech albo odsłoniętą cegłę), dlatego cała bryła ma jeden materiał Solid.
"""
import json
import struct
import subprocess
import tempfile
from contextlib import contextmanager
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

LAYERS = ['plaster', 'brick', 'fieldstone', 'old_wood', 'painted_wood', 'clay', 'moss', 'metal', 'fabric',
          'limestone', 'rope', 'oak_bark', 'birch_bark', 'pine_bark', 'rock', 'end_grain', 'glow', 'pcb', 'parts', 'printed', 'plastic', 'chrome']
(PLASTER, BRICK, STONE, WOOD, PAINT, CLAY, MOSS, METAL, FABRIC, LIME, ROPE, OAK, BIRCH, PINE, ROCK, RINGS) = range(16)
#: Świecące elementy nie mają tekstury, tylko barwę.
GLOW = 16
#: Wnętrze komputera: płyta, atlas podzespołów i nadruki mają tekstury (circuits.py), plastik i połysk nie.
PCB, PARTS_LAYER, PRINT, PLASTIC, CHROME = 17, 18, 19, 20, 21
TILE = 2.0

COPPER, IRON, BRASS = (.86, .46, .28), (.26, .25, .25), (.83, .62, .3)
TEAL, AMBER = (.1, .85, .9), (1., .62, .24)


def rot(rx=0, ry=0, rz=0):
    return Rotation.from_euler('xyz', [rx, ry, rz], degrees=True).as_matrix()


def unit(a):
    return a / np.maximum(1e-12, np.linalg.norm(a, axis=-1, keepdims=True))


def value_noise(p, seed=0):
    """Gładki szum przestrzenny 0–1 o fali 1. `p` ma kształt (N, 3)."""
    i = np.floor(p).astype(np.int64)
    f = p - i
    f = f * f * (3 - 2 * f)
    out = 0
    for c in range(8):
        o = np.array([c & 1, c >> 1 & 1, c >> 2 & 1])
        q = i + o
        h = (q[:, 0] * 374761393 + q[:, 1] * 668265263 + q[:, 2] * 2147483647 + seed * 1274126177) & 0xffffffff
        h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff
        h = (h ^ (h >> 16)) / 0xffffffff
        out = out + h * np.prod(np.where(o, f, 1 - f), 1)
    return out


_SIGNS = np.array([[a, b] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def _box_template():
    """24 wierzchołki: po 4 na ścianę. Fazy łączą sąsiednie ściany, więc krawędzie są zaokrąglone."""
    verts, faces, normals = [], [], []
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        for s in (1, -1):
            base = len(verts)
            for a, b in _SIGNS:
                q = [0, 0, 0]
                q[ax], q[u], q[v] = s, a, b
                verts.append(q)
                n = [0, 0, 0]
                n[ax] = s
                normals.append(n)
            k = [0, 1, 2, 3] if s > 0 else [0, 3, 2, 1]
            faces.append([base + i for i in k])
    verts, normals = np.array(verts), np.array(normals)
    flat = [(f[0], f[1], f[2]) for f in faces] + [(f[0], f[2], f[3]) for f in faces]
    soft = []
    # Pasy krawędzi i trójkąty naroży szukają wierzchołków o tym samym narożniku pudełka.
    def at(corner, ax):
        return next(i for i in range(24) if (verts[i] == corner).all() and normals[i][ax] != 0)
    for ax in range(3):
        u, v = (ax + 1) % 3, (ax + 2) % 3
        for su in (1, -1):
            for sv in (1, -1):
                lo, hi = [0, 0, 0], [0, 0, 0]
                lo[ax], hi[ax] = -1, 1
                lo[u] = hi[u] = su
                lo[v] = hi[v] = sv
                q = [at(lo, u), at(hi, u), at(hi, v), at(lo, v)]
                n = np.zeros(3)
                n[u], n[v] = su, sv
                p = verts + normals * .2
                if np.dot(np.cross(p[q[1]] - p[q[0]], p[q[2]] - p[q[0]]), n) < 0:
                    q = q[::-1]
                soft += [(q[0], q[1], q[2]), (q[0], q[2], q[3])]
    for c in range(8):
        corner = [1 if c >> k & 1 else -1 for k in range(3)]
        q = [at(corner, 0), at(corner, 1), at(corner, 2)]
        p = verts + normals * .2
        if np.dot(np.cross(p[q[1]] - p[q[0]], p[q[2]] - p[q[0]]), corner) < 0:
            q = q[::-1]
        soft.append(tuple(q))
    return verts.astype(float), normals.astype(float), np.array(flat), np.array(soft)


BOX_V, BOX_N, BOX_FLAT, BOX_SOFT = _box_template()


class Model:
    def __init__(self, name, level=0, seed=None):
        self.name, self.level = name, level
        self.r = np.random.default_rng(abs(hash_name(name)) if seed is None else seed)
        self.parts = {}
        self.extras = {}
        self.pivots = {}
        self.part = 'body'
        self.a, self.o = np.eye(3), np.zeros(3)
        self.anchors = []
        self.solids = []
        self.floors = []
        self.data = {}
        self.leaves = []

    # --- układ odniesienia i części ---
    @contextmanager
    def at(self, o=(0, 0, 0), a=None):
        prev = self.a, self.o
        self.o = self.o + self.a @ np.asarray(o, float)
        if a is not None:
            self.a = self.a @ (rot(*a) if np.shape(a) == (3,) else a)
        yield self
        self.a, self.o = prev

    @contextmanager
    def on(self, part, pivot=None, **extras):
        """Kolejne bryły trafią do części `part`. `pivot` to oś obrotu ruchomej części."""
        prev = self.part
        self.part = part
        self.extras.setdefault(part, {}).update(extras)
        if pivot is not None:
            self.pivots[part] = self.o + self.a @ np.asarray(pivot, float)
        yield self
        self.part = prev

    def anchor(self, kind, o=(0, 0, 0), yaw=0, **data):
        p = self.o + self.a @ np.asarray(o, float)
        d = self.a @ np.array([np.sin(np.radians(yaw)), 0, np.cos(np.radians(yaw))])
        self.anchors.append(dict(kind=kind, at=p.round(3).tolist(), yaw=round(float(np.degrees(np.arctan2(d[0], d[2]))), 1), **data))

    def solid(self, o, size, yaw=0, tag=None):
        """Uproszczona bryła kolizji: obrócony prostokąt na planie z zakresem wysokości."""
        p = self.o + self.a @ np.asarray(o, float)
        d = self.a @ np.array([np.sin(np.radians(yaw)), 0, np.cos(np.radians(yaw))])
        self.solids.append(dict(x=p[0], z=p[2], y0=p[1] - size[1] / 2, y1=p[1] + size[1] / 2, hx=size[0] / 2, hz=size[2] / 2,
                                yaw=float(np.degrees(np.arctan2(d[0], d[2]))), tag=tag))

    def floor(self, o, size, rise=0.0):
        """Podłoga do chodzenia. `rise` to różnica wysokości od tyłu (−Z) do przodu (+Z)."""
        p = self.o + self.a @ np.asarray(o, float)
        d = self.a @ np.array([0, 0, 1.])
        self.floors.append(dict(x=p[0], z=p[2], y=p[1], hx=size[0] / 2, hz=size[1] / 2, rise=rise, yaw=float(np.degrees(np.arctan2(d[0], d[2])))))

    # --- dodawanie trójkątów ---
    def add(self, p, idx, uv, layer, n=None, tint=1., over=None, amount=0., ao=1., mat='Solid', smooth=True):
        """`tint` to mnożnik barwy (liczba, RGB albo (N, 3)), `over` druga warstwa, `amount` jej udział."""
        p = np.asarray(p, float).reshape(-1, 3)
        idx = np.asarray(idx, np.int64).reshape(-1, 3)
        if len(p) == 0 or len(idx) == 0:
            return
        if n is None:
            t = p[idx]
            f = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
            if smooth:
                n = np.zeros_like(p)
                for k in range(3):
                    np.add.at(n, idx[:, k], f)
            else:
                p, uv = t.reshape(-1, 3), np.asarray(uv, float).reshape(-1, 2)[idx.ravel()]
                n = np.repeat(f, 3, 0)
                tint = np.asarray(tint)[idx.ravel()] if np.ndim(tint) == 2 else tint
                amount = np.asarray(amount)[idx.ravel()] if np.ndim(amount) == 1 else amount
                idx = np.arange(len(p)).reshape(-1, 3)
        n = unit(np.asarray(n, float).reshape(-1, 3))
        count = len(p)
        uv = np.asarray(uv, float).reshape(-1, 2)
        c = np.broadcast_to(np.asarray(tint, float) if np.ndim(tint) != 0 else np.full(3, float(tint)), (count, 3))
        code = np.asarray(layer) if over is None else np.asarray(layer) + 32 * (over + 0)
        self.parts.setdefault((self.part, mat), []).append((
            (p @ self.a.T + self.o), n @ self.a.T, uv, np.broadcast_to(code, count).astype(int),
            np.broadcast_to(0 if over is None else over, count).astype(int), np.broadcast_to(np.asarray(amount, float), count), c,
            np.broadcast_to(np.asarray(ao, float), count), idx, np.broadcast_to(np.asarray(layer), count).astype(int)))

    def cards(self, origin, up, out, size, cell, tint, ao, phase, sway, crown, bend=.16, aspect=1., rows=2, rank=0.):
        """Karty z gałązkami z atlasu liści. Wszystkie argumenty to tablice (N, …).

        `up` prowadzi od nasady do czubka gałązki, `out` to kierunek, w który patrzy karta."""
        o, up, out = (np.asarray(v, float).reshape(-1, 3) for v in (origin, up, out))
        k = len(o)
        if k == 0:
            return
        up = unit(up)
        side = unit(np.cross(up, out))
        out = np.cross(side, up)
        size, tint = np.broadcast_to(size, k), np.broadcast_to(tint, (k, 3))
        t = np.linspace(0, 1, rows + 1)
        # Karta jest wygięta w łuk i lekko złożona wzdłuż gałązki.
        T, S = np.repeat(t, 3), np.tile([-.5, 0, .5], rows + 1)
        lift = bend * (np.sin(T * np.pi * .9) * 1. - 1.1 * T ** 2) - np.abs(S) * .22
        p = o[:, None] + size[:, None, None] * (up[:, None] * T[None, :, None] + side[:, None] * (S * aspect)[None, :, None] + out[:, None] * lift[None, :, None])
        cu, cv = np.broadcast_to(cell, k) % 4, np.broadcast_to(cell, k) // 4
        pad = .004
        u = (cu[:, None] + pad + (S + .5) * (1 - 2 * pad)) / 4
        v = (cv[:, None] + pad + (1 - T) * (1 - 2 * pad)) / 4
        n = unit(out[:, None] + side[:, None] * (S * .7)[None, :, None] + up[:, None] * ((T - .4) * .5)[None, :, None])
        f = []
        for r in range(rows):
            for c in range(2):
                a = r * 3 + c
                f += [(a, a + 1, a + 4), (a, a + 4, a + 3)]
        m = 3 * (rows + 1)
        idx = (np.array(f)[None] + np.arange(k)[:, None, None] * m).reshape(-1, 3)
        rep = lambda a: np.repeat(np.broadcast_to(a, k), m)
        sway = np.broadcast_to(sway, k)[:, None] * (.35 + .65 * T)[None]
        # Ujemny rozmiar oznacza kartę, która zachowuje swoje ułożenie, a nie obraca się do kamery.
        self.leaves.append((self.part, dict(p=p.reshape(-1, 3) @ self.a.T + self.o, n=n.reshape(-1, 3) @ self.a.T, uv=np.stack([u, v], -1).reshape(-1, 2),
                                            tint=np.repeat(tint, m, 0), ao=rep(ao), phase=rep(phase), sway=sway.ravel(),
                                            round=np.repeat(np.broadcast_to(crown, (k, 3)), m, 0) @ self.a.T,
                                            root=np.repeat(o, m, 0) @ self.a.T + self.o, size=-rep(size), axis=np.repeat(up, m, 0) @ self.a.T,
                                            rank=rep(rank), aspect=np.ones(k * m), idx=idx)))

    def clusters(self, centre, axis, size, cell, tint, ao, phase, sway, crown, rank, aspect=1., grow=1.):
        """Kępy liści, które shader ustawia przodem do kamery. Wszystkie argumenty to tablice (N, …).

        `axis` prowadzi od nasady do czubka gałązki, `crown` to kierunek na zewnątrz korony, a `rank`
        (0–1) kolejność znikania z daleka. Zapisane tu ułożenie widzi tylko mapa cieni, dlatego
        w uproszczonych wariantach `grow` od razu powiększa pozostałe kępy."""
        o, axis, crown = (np.asarray(v, float).reshape(-1, 3) for v in (centre, axis, crown))
        k = len(o)
        if k == 0:
            return
        axis, crown = unit(axis), unit(crown)
        side = np.cross(axis, crown + 1e-3)
        side = unit(np.where(np.linalg.norm(side, axis=1, keepdims=True) < .1, np.cross(axis, [.31, .2, .93]), side))
        front = np.cross(side, axis)
        size, tint = np.broadcast_to(size, k).astype(float), np.broadcast_to(tint, (k, 3))
        S, T = np.array([-.5, .5, .5, -.5, 0]), np.array([0, 0, 1, 1, .5])
        lift = np.array([-.1, -.1, -.1, -.1, .1])
        flat = o[:, None] + (size * grow)[:, None, None] * (side[:, None] * (S * aspect)[None, :, None] + axis[:, None] * (T - .5)[None, :, None] + front[:, None] * lift[None, :, None])
        cu, cv = np.broadcast_to(cell, k) % 4, np.broadcast_to(cell, k) // 4
        pad = .004
        u = (cu[:, None] + pad + (S + .5) * (1 - 2 * pad)) / 4
        v = (cv[:, None] + pad + (1 - T) * (1 - 2 * pad)) / 4
        idx = (np.array([(0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)])[None] + np.arange(k)[:, None, None] * 5).reshape(-1, 3)
        rep = lambda a: np.repeat(np.broadcast_to(a, k), 5)
        turn = lambda a: np.repeat(a, 5, 0) @ self.a.T
        self.leaves.append((self.part, dict(p=flat.reshape(-1, 3) @ self.a.T + self.o, n=turn(crown), uv=np.stack([u, v], -1).reshape(-1, 2),
                                            tint=np.repeat(tint, 5, 0), ao=rep(ao), phase=rep(phase), sway=(np.broadcast_to(sway, k)[:, None] * (.4 + .6 * T)[None]).ravel(),
                                            round=turn(crown), root=turn(o) + self.o, size=rep(size), axis=turn(axis), rank=rep(rank), aspect=rep(aspect), idx=idx)))

    def boxes(self, centers, sizes, layer, bevel=.012, rots=None, tint=1., vary=.12, over=None, amount=0., shift=True, grain=None, wobble=0.):
        """Wiele pudełek z zaokrąglonymi krawędziami naraz. Słoje biegną wzdłuż najdłuższego boku."""
        c = np.atleast_2d(np.asarray(centers, float))
        k = len(c)
        s = np.broadcast_to(np.asarray(sizes, float), (k, 3)) / 2
        b = np.minimum(np.broadcast_to(bevel, k), s.min(1) * .8)
        if self.level > 0 and bevel < .035:
            b = b * 0
        soft = b.max() > 0
        v = BOX_V[None] * (s[:, None] - b[:, None, None] * (1 - np.abs(BOX_N[None])))
        if wobble:
            v = v + self.r.normal(0, wobble, (k, 8, 3))[:, ((BOX_V > 0) @ [1, 2, 4]).astype(int)]
        long = np.argmax(s, 1) if grain is None else np.broadcast_to(grain, k)
        u = np.empty((k, 24, 2))
        for ax in range(3):
            m = long == ax
            if not m.any():
                continue
            bx, cx = (ax + 1) % 3, (ax + 2) % 3
            L, B, C = v[m][:, :, ax], v[m][:, :, bx], v[m][:, :, cx]
            hb, hc = s[m][:, bx][:, None], s[m][:, cx][:, None]
            around = np.where(BOX_N[:, bx] > 0, C + hc, np.where(BOX_N[:, cx] < 0, -B - hb + 0 * C, np.where(
                BOX_N[:, bx] < 0, -C - hc - 2 * hb, B * 0 + 2 * hc + (hb - B))))
            end = BOX_N[:, ax] != 0
            u[m] = np.stack([np.where(end, L + BOX_N[:, ax] * (B + hb) * .5, L), np.where(end, C, around)], -1)
        u /= TILE
        if shift:
            u = u + self.r.random((k, 1, 2)) * 4
        n = np.broadcast_to(BOX_N, (k, 24, 3))
        if rots is not None:
            q = np.broadcast_to(rots, (k, 3, 3))
            v, n = np.einsum('kij,kvj->kvi', q, v), np.einsum('kij,kvj->kvi', q, n)
        t = np.broadcast_to(np.asarray(tint, float) if np.ndim(tint) else np.full(3, float(tint)), (k, 3))
        t = t * (1 + self.r.uniform(-vary, vary, (k, 1)))
        faces = np.vstack([BOX_FLAT, BOX_SOFT]) if soft else BOX_FLAT
        idx = (faces[None] + np.arange(k)[:, None, None] * 24).reshape(-1, 3)
        amt = np.repeat(np.broadcast_to(np.asarray(amount, float), k), 24)
        self.add((v + c[:, None]).reshape(-1, 3), idx, u.reshape(-1, 2), layer, n.reshape(-1, 3), np.repeat(t, 24, 0), over, amt)

    def box(self, o, size, layer, bevel=.012, a=None, **kw):
        self.boxes([o], [size], layer, bevel, None if a is None else rot(*a)[None], **kw)

    def beam(self, a, b, width, height, layer=WOOD, bevel=.012, up=(0, 1, 0), **kw):
        """Belka między dwoma punktami."""
        a, b = np.asarray(a, float), np.asarray(b, float)
        x = unit(b - a)
        z = np.cross(x, up)
        if np.linalg.norm(z) < 1e-6:
            z = np.cross(x, (0, 0, 1))
        z = unit(z)
        y = np.cross(z, x)
        self.boxes([(a + b) / 2], [[np.linalg.norm(b - a), height, width]], layer, bevel, np.stack([x, y, z], 1)[None], **kw)

    def grid(self, points, layer, tint=1., over=None, amount=0., uv=None, flip=False, mat='Solid', n=None, ao=1.):
        """Powierzchnia z siatki punktów (R, C, 3)."""
        p = np.asarray(points, float)
        rows, cols = p.shape[:2]
        if uv is None:
            du = np.linalg.norm(np.diff(p, axis=1), axis=-1).mean(0)
            dv = np.linalg.norm(np.diff(p, axis=0), axis=-1).mean(1)
            uv = np.stack(np.meshgrid(np.r_[0, du.cumsum()], np.r_[0, dv.cumsum()]), -1) / TILE + self.r.random(2) * 4
        i = (np.arange(rows - 1)[:, None] * cols + np.arange(cols - 1)).ravel()
        idx = np.stack([i, i + 1, i + cols + 1, i, i + cols + 1, i + cols], 1).reshape(-1, 3)
        if flip:
            idx = idx[:, ::-1]
        t = np.reshape(tint, (-1, 3)) if np.ndim(tint) == 3 else tint
        self.add(p.reshape(-1, 3), idx, np.reshape(uv, (-1, 2)), layer, None if n is None else np.reshape(n, (-1, 3)), t, over,
                 np.reshape(amount, -1) if np.ndim(amount) == 2 else amount, np.reshape(ao, -1) if np.ndim(ao) == 2 else ao, mat)

    def tube(self, points, radius, layer, segs=10, tint=1., cap=True, caplayer=None, spline=0, over=None, amount=0., noise=0., twist=0., uvs=1.):
        """Rura po łamanej. Promień może się zmieniać od punktu do punktu."""
        p = np.asarray(points, float)
        rad = np.broadcast_to(np.asarray(radius, float), len(p))
        if spline:
            from scipy.interpolate import CubicSpline
            t, q = np.linspace(0, 1, len(p)), np.linspace(0, 1, max(3, int(spline * (1, .7, .45)[self.level])))
            p, rad = CubicSpline(t, p, axis=0)(q), np.interp(q, t, rad)
        m = max(4 if self.level else 5, round(segs * (1, .7, .5)[self.level]))
        ax = unit(np.gradient(p, axis=0))
        w = np.eye(3)[np.argmin(np.abs(ax[0]))]
        U, V = [], []
        for d in ax:
            w = unit(w - d * (d @ w))
            U.append(w)
            V.append(np.cross(d, w))
        q = np.arange(m + 1) * 2 * np.pi / m
        phase = np.linspace(0, twist, len(p))[:, None] + q
        ring = np.array(U)[:, None] * np.cos(phase)[..., None] + np.array(V)[:, None] * np.sin(phase)[..., None]
        length = np.r_[0, np.linalg.norm(np.diff(p, axis=0), axis=1).cumsum()]
        rr = np.repeat(rad[:, None], m + 1, 1)
        if noise:
            k = value_noise((p[:, None] + ring * rad[:, None, None]).reshape(-1, 3) * 3.1 + self.r.random(3) * 50, 3).reshape(len(p), m + 1)
            k[:, -1] = k[:, 0]
            rr = rr * (1 + (k - .5) * 2 * noise)
        pts = p[:, None] + ring * rr[..., None]
        around = max(1, round(2 * np.pi * rad.max() / TILE * uvs * 2)) / 2 if rad.max() > .25 else 2 * np.pi * rad.max() / TILE * uvs
        uv = np.stack(np.broadcast_arrays(length[:, None] / TILE * uvs, q / (2 * np.pi) * around), -1) + self.r.random(2) * 3
        # Osie (U, V, kierunek) są prawoskrętne, więc kolejność oczek daje normalne na zewnątrz.
        self.grid(pts, layer, tint, over, amount, uv, n=ring if not noise else None)
        if cap:
            for end, sign in ((0, -1), (-1, 1)):
                c = pts[end, :-1]
                fan = [(0, i, i + 1) for i in range(1, m - 1)]
                idx = np.array(fan) if sign > 0 else np.array(fan)[:, ::-1]
                polar = np.stack([np.cos(q[:-1]), np.sin(q[:-1])], 1)
                tex = .5 + polar * .485 if caplayer == RINGS else polar * rad[end] / TILE + self.r.random(2)
                self.add(c, idx, tex, layer if caplayer is None else caplayer, np.broadcast_to(ax[end] * sign, c.shape), tint)

    def lathe(self, profile, layer, segs=20, tint=1., axis=1, **kw):
        """Bryła obrotowa z profilu [(promień, wysokość)]."""
        m = max(6, round(segs * (1, .7, .5)[self.level]))
        q = np.arange(m + 1) * 2 * np.pi / m
        pr = np.asarray(profile, float)
        pts = np.stack([pr[:, 0, None] * np.cos(q), np.broadcast_to(pr[:, 1, None], (len(pr), m + 1)), pr[:, 0, None] * np.sin(q)], -1)
        if axis != 1:
            pts = pts @ (rot(90, 0, 0) if axis == 2 else rot(0, 0, 90)).T
        self.grid(pts, layer, tint, **{'flip': True, **kw})

    def sheet(self, outline, thickness, layer, tint=1., **kw):
        """Płyta z wypukłego obrysu XY o grubości wzdłuż Z."""
        o = np.asarray(outline, float)
        n = len(o)
        for z, s in ((thickness / 2, 1), (-thickness / 2, -1)):
            idx = np.array([(0, i, i + 1) for i in range(1, n - 1)])
            self.add(np.c_[o, np.full(n, z)], idx if s > 0 else idx[:, ::-1], o / TILE + self.r.random(2), layer, np.tile([0, 0, s], (n, 1)), tint, **kw)
        for a, b in zip(o, np.roll(o, -1, 0)):
            h = thickness / 2
            L = np.linalg.norm(b - a)
            self.add([[*a, h], [*a, -h], [*b, -h], [*b, h]], [(0, 1, 2), (0, 2, 3)], np.array([[0, 0], [0, 2 * h], [L, 2 * h], [L, 0]]) / TILE, layer, None, tint, **kw)

    def rock(self, o, size, seed, layer=ROCK, tint=1., detail=None, moss=.0, a=None):
        """Głaz: kula z podzielonego sześcianu odkształcona szumem i ściętymi płaszczyznami."""
        d = (10, 6, 4)[self.level] if detail is None else max(3, round(detail * (1, .6, .4)[self.level]))
        g = np.linspace(-1, 1, d + 1)
        r = np.random.default_rng(seed)
        cuts = unit(r.normal(size=(9, 3)))
        depth = r.uniform(.62, .95, 9)
        q = np.eye(3) if a is None else rot(*a)
        P, I, count = [], [], 0
        for ax in range(3):
            for s in (1, -1):
                u, v = np.meshgrid(np.tan(g * np.pi / 4), np.tan(g * np.pi / 4))
                f = np.empty(u.shape + (3,))
                f[..., ax], f[..., (ax + 1) % 3], f[..., (ax + 2) % 3] = s, u * s, v
                P.append(unit(f).reshape(-1, 3))
                i = (np.arange(d)[:, None] * (d + 1) + np.arange(d)).ravel()
                I.append(np.stack([i, i + 1, i + d + 2, i, i + d + 2, i + d + 1], 1).reshape(-1, 3) + count)
                count += (d + 1) ** 2
        p, idx = np.vstack(P), np.vstack(I)
        rad = np.ones(len(p))
        for c, h in zip(cuts, depth):
            t = p @ c
            rad = np.minimum(rad, np.where(t > 0, h / np.maximum(t, 1e-6), 9) * .6 + rad * .4)
        rad = rad * (.82 + .28 * value_noise(p * 1.4 + seed % 97, 1) + .1 * value_noise(p * 4.1 + seed % 89, 2) + .04 * value_noise(p * 9 + 7, 4))
        pts = p * rad[:, None] * np.asarray(size, float) / 2 @ q.T
        key = np.round(p * 1e4).astype(int)
        _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        t = pts[idx]
        fn = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        acc = np.zeros((len(first), 3))
        for k in range(3):
            np.add.at(acc, inv.ravel()[idx[:, k]], fn)
        n = unit(acc[inv.ravel()])
        uv = np.stack([pts[:, 0] + pts[:, 2] * .3, pts[:, 1] + pts[:, 2]], 1) / TILE
        amt = np.clip((n[:, 1] - .25) * 1.2 * moss * (.4 + value_noise(pts * 2.2, 9)), 0, 1)
        shade = .8 + .3 * value_noise(p * 2 + 3, 5)
        self.add(pts + np.asarray(o, float), idx, uv, layer, n, np.asarray(tint if np.ndim(tint) else (tint,) * 3) * shade[:, None], MOSS, amt)

    # --- zapis ---
    def shade(self, ground=None):
        """Okluzja otoczenia z ambient.cpp, wspólna dla wszystkich nieruchomych części."""
        P, N, I, spans, k = [], [], [], [], 0
        for key, items in self.parts.items():
            if key[1] != 'Solid':
                continue
            for j, it in enumerate(items):
                P.append(it[0]); N.append(it[1]); I.append(it[8] + k)
                spans.append((key, j, k, k + len(it[0])))
                k += len(it[0])
        if not P:
            return
        if ground is not None:
            x, y, z = np.vstack(P).min(0), ground, np.vstack(P).max(0)
            m = 1.5
            q = np.array([[x[0] - m, y, x[2] - m], [z[0] + m, y, x[2] - m], [z[0] + m, y, z[2] + m], [x[0] - m, y, z[2] + m]])
            P.append(q); N.append(np.tile([0, 1., 0], (4, 1))); I.append(np.array([[0, 2, 1], [0, 3, 2]]) + k)
            k += 4
        with tempfile.TemporaryDirectory() as tmp:
            a, b = Path(tmp) / 'a', Path(tmp) / 'b'
            with a.open('wb') as f:
                f.write(struct.pack('<ii', k, sum(map(len, I))))
                np.vstack(P).astype('<f4').tofile(f)
                np.vstack(N).astype('<f4').tofile(f)
                np.vstack(I).astype('<i4').tofile(f)
            subprocess.run([str(AMBIENT), str(a), str(b)], check=True)
            ao = np.fromfile(b, '<f4')
        for key, j, s, e in spans:
            it = list(self.parts[key][j])
            it[7] = it[7] * ao[s:e]
            self.parts[key][j] = tuple(it)

    def arrays(self):
        """Scalone tablice każdej części i materiału."""
        for (part, mat), items in self.parts.items():
            shift = np.cumsum([0] + [len(i[0]) for i in items])
            cat = [np.concatenate([i[j] for i in items]) for j in range(8)]
            layer = np.concatenate([i[9] for i in items])
            idx = np.concatenate([i[8] + s for i, s in zip(items, shift)])
            t = cat[0][idx]
            good = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1) > 1e-10
            yield part, mat, dict(p=cat[0], n=cat[1], uv=cat[2], layer=layer, over=cat[4], amount=cat[5], tint=cat[6], ao=cat[7], idx=idx[good])

    @property
    def triangles(self):
        return sum(len(i[8]) for items in self.parts.values() for i in items) + sum(len(d['idx']) for _, d in self.leaves)

    def crowns(self):
        for part in dict.fromkeys(p for p, _ in self.leaves):
            items = [d for p, d in self.leaves if p == part]
            shift = np.cumsum([0] + [len(d['p']) for d in items])
            out = {k: np.concatenate([d[k] for d in items]) for k in items[0] if k != 'idx'}
            out['idx'] = np.concatenate([d['idx'] + s for d, s in zip(items, shift)])
            yield part, 'Leaf', out

    def export(self, file):
        write_glb(file, [(self.name + '/' + part, mat, d, self.pivots.get(part, np.zeros(3)), self.extras.get(part, {}))
                         for part, mat, d in [*self.arrays(), *self.crowns()]], self.data)


AMBIENT = Path(tempfile.gettempdir()) / 'kernel-ambient.exe'


def build_ambient():
    here = Path(__file__).resolve().parent
    if not AMBIENT.exists():
        subprocess.run(['g++', '-std=c++17', '-O3', '-static', str(here / 'ambient.cpp'), '-o', str(AMBIENT)], check=True)


def hash_name(name):
    h = 2166136261
    for c in name.encode():
        h = ((h ^ c) * 16777619) & 0xffffffff
    return h


#: Zakres współrzędnych tekstury zapisanych w 16 bitach. Shader mnoży je z powrotem.
UV_SPAN = 32
#: Największy rozmiar kępy liści w metrach, zapisany w 16 bitach.
LEAF_SPAN = 8


def write_glb(file, meshes, extras=None):
    """Zapisuje GLB z danymi w małych typach (KHR_mesh_quantization): 24 bajty na wierzchołek."""
    buf, views, acc, nodes, out, mats = bytearray(), [], [], [], [], []

    def push(a, comp, kind, norm=False, bounds=False, target=34962, stride=None):
        while len(buf) % 4:
            buf.append(0)
        view = dict(buffer=0, byteOffset=len(buf), byteLength=a.nbytes, target=target)
        if stride:
            view['byteStride'] = stride
        views.append(view)
        buf.extend(a.tobytes())
        d = dict(bufferView=len(views) - 1, componentType=comp, count=len(a), type=kind)
        if norm:
            d['normalized'] = True
        if bounds:
            d.update(min=a[:, :3].min(0).tolist(), max=a[:, :3].max(0).tolist())
        acc.append(d)
        return len(acc) - 1

    names = {}
    for name, mat, d, pivot, ex in meshes:
        if len(d['idx']) == 0:
            continue
        p = d['p'] - pivot
        mid = (p.min(0) + p.max(0)) / 2
        half = float(max(1e-4, np.abs(p - mid).max()))
        q = np.zeros((len(p), 4), '<i2')
        q[:, :3] = np.round((p - mid) / half * 32767)
        n = np.zeros((len(p), 4), 'i1')
        n[:, :3] = np.round(unit(d['n']) * 127)
        uv = d['uv']
        # Każda wyspa przesuwa się o pełne kafelki, żeby zmieścić się w zakresie zapisu.
        leaf = mat == 'Leaf'
        if not leaf:
            uv = uv - np.floor(islands(uv, d['idx'])) + 1
        t = np.clip(np.round(uv / (1 if leaf else UV_SPAN) * 65535), 0, 65535).astype('<u2')
        if leaf:
            d = dict(d, layer=np.zeros(len(p)), over=np.zeros(len(p)), amount=np.zeros(len(p)))
        code = np.zeros((len(p), 4), 'u1')
        code[:, 0], code[:, 1], code[:, 2] = d['layer'], d['over'], np.round(np.clip(d['amount'], 0, 1) * 255)
        c = np.empty((len(p), 4), 'u1')
        c[:, :3] = np.round(np.clip(d['tint'], 0, 2) * 127.5)
        c[:, 3] = np.round(np.clip(d['ao'], 0, 1) * 255)
        att = dict(POSITION=push(q, 5122, 'VEC3', True, True, stride=8), NORMAL=push(n, 5120, 'VEC3', True, stride=4),
                   TEXCOORD_0=push(t, 5123, 'VEC2', True), TEXCOORD_1=push(
                       np.stack([code[:, 0] + 256 * code[:, 1].astype(int), code[:, 2].astype(int) * 257], 1).astype('<u2'), 5123, 'VEC2', True),
                   COLOR_0=push(c, 5121, 'VEC4', True))
        if leaf:
            del att['TEXCOORD_1']
            w = np.zeros((len(p), 4), 'u1')
            w[:, 0], w[:, 1] = np.round(d['phase'] * 255), np.round(np.clip(d['sway'], 0, 1) * 255)
            w[:, 2], w[:, 3] = np.round(np.clip(d['rank'], 0, 1) * 255), np.round(np.clip(d['aspect'], 0, 1) * 255)
            root = np.zeros((len(p), 4), '<i2')
            root[:, :3] = np.round(np.clip((d['root'] - pivot - mid) / half, -1, 1) * 32767)
            root[:, 3] = np.round(np.clip(d['size'] / LEAF_SPAN, -1, 1) * 32767)
            axis = np.zeros((len(p), 4), 'i1')
            axis[:, :3] = np.round(unit(d['axis']) * 127)
            rn = np.zeros((len(p), 4), 'i1')
            rn[:, :3] = np.round(unit(d['round']) * 127)
            att.update(_SWAY=push(w, 5121, 'VEC4', True), _ROUND=push(rn, 5120, 'VEC4', True),
                       _ROOT=push(root, 5122, 'VEC4', True), _AXIS=push(axis, 5120, 'VEC4', True))
        small = len(p) < 65536
        ix = push(d['idx'].astype('<u2' if small else '<u4').ravel(), 5123 if small else 5125, 'SCALAR', target=34963)
        if mat not in names:
            names[mat] = len(mats)
            m = dict(name=mat, pbrMetallicRoughness=dict(metallicFactor=0, roughnessFactor=.8))
            if mat == 'Glass':
                m.update(alphaMode='BLEND', pbrMetallicRoughness=dict(baseColorFactor=[.08, .13, .16, .5], metallicFactor=0, roughnessFactor=.08))
            if mat == 'Leaf':
                m.update(doubleSided=True)
            mats.append(m)
        out.append(dict(name=name, primitives=[dict(attributes=att, indices=ix, material=names[mat])]))
        node = dict(name=name + ('' if mat == 'Solid' else '/' + mat), mesh=len(out) - 1, translation=(pivot + mid).tolist(), scale=[half] * 3)
        node['extras'] = dict(ex, pivot=[float(v) for v in pivot])
        nodes.append(node)
    while len(buf) % 4:
        buf.append(0)
    doc = dict(asset=dict(version='2.0', generator='KERNEL / Pierwszy oddech'), extensionsUsed=['KHR_mesh_quantization'],
               extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))), extras=extras or {})], nodes=nodes,
               meshes=out, materials=mats, buffers=[dict(byteLength=len(buf))], bufferViews=views, accessors=acc)
    head = json.dumps(doc, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    file = Path(file)
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_bytes(struct.pack('<4sIIII', b'glTF', 2, 28 + len(head) + len(buf), len(head), 0x4E4F534A) + head
                     + struct.pack('<II', len(buf), 0x4E4942) + bytes(buf))


def islands(uv, idx):
    """Najmniejsze współrzędne każdej spójnej wyspy trójkątów."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    n = len(uv)
    e = np.vstack([idx[:, [0, 1]], idx[:, [1, 2]]])
    _, label = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n, n)), directed=False)
    low = np.full((label.max() + 1, 2), 1e9)
    np.minimum.at(low, label, uv)
    return low[label]
