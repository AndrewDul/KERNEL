"""Kształty postaci: gładkie powierzchnie P(u, v), z których powstają siatki LOD i tekstury.

Układ jak w glTF: +Y w górę, przód postaci +Z, lewa ręka postaci +X. Jednostka to jednostka pliku
(w grze razy 2, jak Pix). Siatka każdego LOD powstaje z tej samej powierzchni, więc uproszczenie nie
psuje sylwetki, a normalne są zawsze dokładne.
"""
import math
import numpy as np

#: Największe odchylenie siatki od powierzchni i największy kąt między normalnymi dla LOD0–LOD2.
TOLERANCE = (.00068, 0.0012, 0.0036)
MAX_ANGLE = (44.0, 42.0, 62.0)


def V(*a):
    return np.array(a, float)


def unit(a):
    a = np.asarray(a, float)
    return a / np.maximum(np.linalg.norm(a, axis=-1, keepdims=True), 1e-12)


def rot(axis, degrees):
    """Macierz obrotu wokół osi 'x', 'y', 'z' albo wektora."""
    k = {'x': V(1, 0, 0), 'y': V(0, 1, 0), 'z': V(0, 0, 1)}[axis] if isinstance(axis, str) else unit(axis)
    a = math.radians(degrees)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(a) * K + (1 - math.cos(a)) * K @ K


def frame(axis, up=None):
    """Kolumny: kierunek a, kierunek b, oś bryły."""
    t = unit(axis)
    if up is None:
        up = V(0, 1, 0) if abs(t[1]) < 0.9 else V(0, 0, 1)
    b = unit(np.asarray(up, float) - t * np.dot(up, t))
    return np.stack([np.cross(b, t), b, t], axis=1)


UP = frame((0, 1, 0), (0, 0, 1))        # a = +X, b = +Z, oś = +Y
DOWN = frame((0, -1, 0), (0, 0, 1))
FRONT = frame((0, 0, 1), (0, 1, 0))     # a = +X, b = +Y, oś = +Z
BACK = frame((0, 0, -1), (0, 1, 0))
LEFT = frame((1, 0, 0), (0, 1, 0))
RIGHT = frame((-1, 0, 0), (0, 1, 0))


class Ring:
    """Przekrój: położenie na osi, półosie, zaokrąglenie narożnika profilu, środek, kanciastość."""

    def __init__(self, t, a, b=None, f=0.0, c=(0, 0), p=2.0):
        self.q = V(t, max(a, 1e-5), max(a if b is None else b, 1e-5), c[0], c[1], p)
        self.f = f


R = Ring
AUTO = None


class Profile:
    """Łamana w przestrzeni przekrojów z narożnikami zaokrąglonymi krzywą kwadratową."""

    def __init__(self, rings):
        q = [r.q for r in rings]

        def dist(a, b):
            d = b - a
            return math.sqrt(d[0] ** 2 + (d[1] ** 2 + d[2] ** 2) / 2 + d[3] ** 2 + d[4] ** 2) + 1e-9
        n = len(q)
        gap = [dist(q[i], q[i + 1]) for i in range(n - 1)]
        cut = [0.0] * n
        for i in range(1, n - 1):
            f = rings[i].f
            cut[i] = min(gap[i - 1], gap[i]) * 0.5 if f is AUTO else f
        for i in range(n - 1):
            total = cut[i] + cut[i + 1]
            if total > gap[i]:
                scale = gap[i] / total
                cut[i] *= scale
                cut[i + 1] *= scale
        pieces = []
        last = q[0]
        for i in range(1, n):
            start = q[i] + (q[i - 1] - q[i]) * (cut[i] / gap[i - 1])
            if dist(last, start) > 2e-7:
                pieces.append((last, (last + start) / 2, start))
            last = start
            if i < n - 1 and cut[i] > 0:
                end = q[i] + (q[i + 1] - q[i]) * (cut[i] / gap[i])
                pieces.append((start, q[i], end))
                last = end
        self.pieces = np.array(pieces)
        size = np.array([(dist(a, b) + dist(b, c) + dist(a, c)) / 2 for a, b, c in pieces])
        self.length = float(size.sum())
        self.edges = np.concatenate([[0], np.cumsum(size)]) / self.length
        self.edges[-1] = 1.0

    def __call__(self, v):
        v = np.clip(np.asarray(v, float), 0, 1)
        i = np.clip(np.searchsorted(self.edges, v, 'right') - 1, 0, len(self.pieces) - 1)
        lo, hi = self.edges[i], self.edges[i + 1]
        s = ((v - lo) / (hi - lo))[..., None]
        a, b, c = (self.pieces[i, k] for k in range(3))
        return a * (1 - s) ** 2 + 2 * b * s * (1 - s) + c * s * s


#: Obrysy jednostkowe jako płaszczyzny (kąt w stopniach, odległość). Domyślny to superelipsa.
BOX = ((0, 1), (90, 1), (180, 1), (270, 1))


class Path:
    """Gładka krzywa przez punkty z układem przenoszonym równolegle."""

    def __init__(self, points, up=(0, 0, 1), closed=False, dense=400):
        p = np.array(points, float)
        if len(p) == 2:
            fine = p[0] + (p[1] - p[0]) * np.linspace(0, 1, dense)[:, None]
        else:
            ext = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]])
            out = []
            m = max(8, dense // (len(p) - 1))
            for i in range(1, len(ext) - 2):
                a, b, c, d = ext[i - 1:i + 3]
                s = np.linspace(0, 1, m, endpoint=False)[:, None]
                # Centripetalna krzywa Catmulla-Roma nie robi pętelek przy nierównych odstępach.
                ka = np.linalg.norm(b - a) ** .5 + 1e-9
                kb = np.linalg.norm(c - b) ** .5 + 1e-9
                kc = np.linalg.norm(d - c) ** .5 + 1e-9
                m1 = kb * ((b - a) / ka - (c - a) / (ka + kb) + (c - b) / kb)
                m2 = kb * ((c - b) / kb - (d - b) / (kb + kc) + (d - c) / kc)
                out.append(b * (2 * s ** 3 - 3 * s ** 2 + 1) + m1 * (s ** 3 - 2 * s ** 2 + s)
                           + c * (-2 * s ** 3 + 3 * s ** 2) + m2 * (s ** 3 - s ** 2))
            fine = np.vstack(out + [p[-1:]])
        step = np.linalg.norm(np.diff(fine, axis=0), axis=1)
        self.s = np.concatenate([[0], np.cumsum(step)])
        self.length = float(self.s[-1])
        self.p = fine
        t = unit(np.gradient(fine, axis=0))
        b = np.asarray(up, float)
        if abs(np.dot(unit(b), t[0])) > .95:
            b = V(1, 0, 0) if abs(t[0][0]) < .9 else V(0, 1, 0)
        bs = []
        for d in t:
            b = unit(b - d * np.dot(b, d))
            bs.append(b)
        self.b = np.array(bs)
        self.a = np.cross(self.b, t)
        self.t = t

    def at(self, s, field=None):
        table = self.p if field is None else field
        s = np.asarray(s, float)
        return np.stack([np.interp(s, self.s, table[:, k]) for k in range(3)], axis=-1)

    def bend(self, local):
        """Przenosi bryłę z osi prostej na krzywą."""
        s = local[..., 2]
        over = s - np.clip(s, 0, self.length)
        return (self.at(s) + self.at(s, self.a) * local[..., :1] + self.at(s, self.b) * local[..., 1:2]
                + self.at(s, self.t) * over[..., None])


class Loft:
    """Bryła z przekrojów wzdłuż osi. Obejmuje walce, stożki, beczki, zaokrąglone skrzynki i skorupy."""
    wrap = True

    def __init__(self, rings, at=(0, 0, 0), axis=UP, shape=BOX, warp=None, path=None, turn=0.0, start=-90.0):
        self.profile = Profile(rings)
        self.at = np.asarray(at, float)
        self.axis = np.asarray(axis, float)
        self.angles = np.radians([a for a, _ in shape])
        self.inverse = np.array([1 / h for _, h in shape])
        self.warp = warp
        self.path = path
        self.turn = math.radians(turn)
        widest = max(rings, key=lambda r: r.q[1] + r.q[2]).q
        # Szew tekstury leży pod kątem `start`; równe odstępy u to równe odcinki obwodu.
        theta = np.linspace(0, 2 * math.pi, 2049) + math.radians(start)
        xy = self.section(theta, widest[5]) * widest[1:3]
        step = np.linalg.norm(np.diff(xy, axis=0), axis=1)
        total = np.concatenate([[0], np.cumsum(step)])
        self.table_u = total / total[-1]
        self.table_theta = theta
        self.size = (float(total[-1]), self.profile.length)
        sample = np.linspace(0, 1, 129)
        size = self.profile(sample)
        self.reference = float(sample[np.argmax(size[:, 1] + size[:, 2] - 1e-3 * abs(sample - .5))])
        self.breaks = self.profile.edges

    def section(self, theta, p):
        c = np.cos(np.asarray(theta)[..., None] - self.angles) * self.inverse
        p = np.asarray(p, float)
        r = np.sum(np.maximum(c, 0) ** p[..., None], axis=-1) ** (-1 / p)
        return np.stack([np.cos(theta) * r, np.sin(theta) * r], axis=-1)

    def theta(self, u):
        whole = np.floor(u)
        return np.interp(u - whole, self.table_u, self.table_theta) + whole * 2 * math.pi

    def local(self, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        q = self.profile(v)
        xy = self.section(self.theta(u) + self.turn, q[..., 5]) * q[..., 1:3] + q[..., 3:5]
        return np.concatenate([xy, q[..., :1]], axis=-1)

    def place(self, local, u, v):
        if self.warp is not None:
            local = self.warp(local, u, v)
        if self.path is not None:
            return self.path.bend(local) @ self.axis.T + self.at if self.axis is not UP else self.path.bend(local) + self.at
        return local @ self.axis.T + self.at

    def __call__(self, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        return self.place(self.local(u, v), u, v)


class Slab:
    """Tkanina albo blacha o danej grubości na powierzchni środkowej mid(s, t), s i t od 0 do 1."""
    wrap = True

    def __init__(self, mid, size, thick=.004):
        self.mid = mid
        self.thick = thick
        w, h = size
        edge = thick * 1.6
        self.size = (2 * (w + edge), h)
        self.cut = np.array([0, w / 2 / (w + edge), .5, .5 + w / 2 / (w + edge), 1])
        self.reference = .5
        self.breaks = np.array([0, .012, .5, .988, 1])
        self.extra_u = self.cut

    def parts(self, u):
        """Położenie w poprzek od 0 do 1 i strona od 1 (wierzch) do -1 (spód)."""
        u = np.asarray(u, float) % 1.0
        _, a, b, c, _ = self.cut
        s = np.where(u < a, u / a, np.where(u < b, 1, np.where(u < c, 1 - (u - b) / (c - b), 0)))
        turn = np.where(u < a, 0, np.where(u < b, (u - a) / (b - a), np.where(u < c, 1, 1 + (u - c) / (1 - c))))
        return s, turn * math.pi

    def __call__(self, u, v):
        u, v = np.broadcast_arrays(np.asarray(u, float), np.asarray(v, float))
        s, turn = self.parts(u)
        e = 1e-3
        s0, t0 = np.clip(s, e, 1 - e), np.clip(v, e, 1 - e)
        ds = self.mid(s0 + e, t0) - self.mid(s0 - e, t0)
        dt = self.mid(s0, t0 + e) - self.mid(s0, t0 - e)
        n = unit(np.cross(ds, dt))
        out = unit(ds)
        half = self.thick / 2 * np.sqrt(np.clip(np.minimum(v, 1 - v) / .012, 0, 1))[..., None]
        return self.mid(s, v) + n * half * np.cos(turn)[..., None] + out * half * np.sin(turn)[..., None] * \
            np.where(turn <= math.pi, 1, 1)[..., None]


def normal_at(surface, u, v):
    e = 6e-4
    v = np.clip(v, 2.2e-3, 1 - 2.2e-3)
    du = surface(u + e, v) - surface(u - e, v)
    dv = surface(u, v + e) - surface(u, v - e)
    return unit(np.cross(du, dv)), unit(du), dv


def _refine(points, probe, tolerance, angle, least):
    """Dzieli odcinki, dopóki siatka odstaje od powierzchni albo normalne za bardzo się różnią."""
    knots = sorted(set(np.round(points, 9)))
    while len(knots) - 1 < least:
        widths = np.diff(knots)
        i = int(np.argmax(widths))
        knots.insert(i + 1, (knots[i] + knots[i + 1]) / 2)
    knots = np.array(knots)
    limit = math.cos(math.radians(angle))
    for _ in range(9):
        mid = (knots[1:] + knots[:-1]) / 2
        a, na = probe(knots)
        m, _ = probe(mid)
        gap = np.linalg.norm(m - (a[1:] + a[:-1]) / 2, axis=-1).max(axis=1)
        bent = np.sum(na[1:] * na[:-1], axis=-1)
        width = np.linalg.norm(a[1:] - a[:-1], axis=-1)
        # Kąt liczy się tylko tam, gdzie odcinek jest dłuższy od najdrobniejszych fazek.
        sharp = ((bent < limit) & (width > tolerance * 6)).any(axis=1)
        split = (gap > tolerance) | sharp
        if not split.any():
            break
        knots = np.sort(np.concatenate([knots, mid[split]]))
    return knots


def tessellate(surface, lod, finer=1.0):
    """Wierzchołki, normalne, styczne, uv (0–1 w obrębie części) i trójkąty."""
    tolerance = TOLERANCE[lod] / finer
    angle = MAX_ANGLE[lod] / math.sqrt(finer)
    vs_probe = np.unique(np.concatenate([np.linspace(.02, .98, 9), [surface.reference]]))
    us_probe = np.linspace(0, 1, 13)[:-1] + .013

    def along_u(us):
        u, v = np.meshgrid(us, vs_probe, indexing='ij')
        return surface(u, v), normal_at(surface, u, v)[0]

    def along_v(vs):
        v, u = np.meshgrid(vs, us_probe, indexing='ij')
        return surface(u, v), normal_at(surface, u, v)[0]
    least = (8, 6, 5)[lod]
    start = np.concatenate([np.linspace(0, 1, least + 1), getattr(surface, 'extra_u', [])])
    fixed = getattr(surface, 'knots_u', None)
    us = _refine(start, along_u, tolerance, angle, least) if fixed is None or lod else np.asarray(fixed)
    vs = _refine(surface.breaks, along_v, tolerance, angle, 1)
    vs = _drop_close(vs, along_v, tolerance)
    u, v = np.meshgrid(us, vs, indexing='xy')
    points = surface(u, v)
    normals, tangents, dv = normal_at(surface, u, v)
    middle = surface.reference
    probe_n, _, _ = normal_at(surface, us_probe, np.full_like(us_probe, middle))
    ring = surface(us_probe, np.full_like(us_probe, middle))
    outward = 1.0
    if not isinstance(surface, Slab):
        outward = np.sign(np.sum(probe_n * (ring - ring.mean(axis=0))))
    normals = normals * outward
    # Kierunek w górę tekstury przeciwny do rosnącego v.
    tangents = unit(tangents - normals * np.sum(tangents * normals, axis=-1, keepdims=True))
    side = np.sign(np.sum(np.cross(normals, tangents) * -dv, axis=-1))
    side[side == 0] = 1
    n, m = len(us), len(vs)
    index = np.arange(n * m).reshape(m, n)
    a, b, c, d = index[:-1, :-1], index[:-1, 1:], index[1:, 1:], index[1:, :-1]
    faces = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])
    if outward < 0:
        faces = faces[:, ::-1]
    flat = points.reshape(-1, 3)
    area = np.linalg.norm(np.cross(flat[faces[:, 1]] - flat[faces[:, 0]], flat[faces[:, 2]] - flat[faces[:, 0]]), axis=1)
    faces = faces[area > 2e-9]
    used, faces = np.unique(faces, return_inverse=True)
    pick = lambda x: x.reshape(-1, x.shape[-1])[used]
    return (pick(points), pick(normals), np.concatenate([pick(tangents), side.reshape(-1, 1)[used]], 1),
            pick(np.stack([u, v], -1)), faces.reshape(-1, 3), outward)


def _drop_close(vs, probe, tolerance):
    """W prostszych wariantach usuwa przekroje, które prawie nie zmieniają kształtu."""
    keep = list(range(len(vs)))
    points, normals = probe(vs)
    changed = True
    while changed and len(keep) > 2:
        changed = False
        i = 1
        while i < len(keep) - 1:
            a, b, c = keep[i - 1], keep[i], keep[i + 1]
            share = (vs[b] - vs[a]) / (vs[c] - vs[a])
            line = points[a] * (1 - share) + points[c] * share
            inside = range(a + 1, c)
            worst = max(np.linalg.norm(points[k] - (points[a] + (points[c] - points[a]) *
                        ((vs[k] - vs[a]) / (vs[c] - vs[a]))), axis=-1).max() for k in inside)
            turn = np.sum(normals[a] * normals[c], axis=-1).min()
            if worst < tolerance * .45 and (turn > .97 or tolerance > .0006):
                del keep[i]
                changed = True
            else:
                i += 1
            _ = line
    return vs[keep]
