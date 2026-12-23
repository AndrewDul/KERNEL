"""Trawy, kwiaty, zboża i warzywa jako prawdziwe źdźbła i płatki, bez obrazków na kartach.

    py -3.11 tools/village/flora.py <public/assets/village>

Każda roślina to jedna kępa rysowana w tysiącach kopii. Barwy są liniowe, zapisane jako pierwiastek.
"""
import sys
from pathlib import Path

import numpy as np

import pack

G0, G1, G2 = (.05, .1, .016), (.13, .24, .035), (.26, .37, .07)
STRAW0, STRAW1 = (.2, .15, .04), (.62, .44, .14)


class Plant:
    def __init__(self, seed):
        self.r = np.random.default_rng(seed)
        self.p, self.n, self.c, self.s, self.i, self.k = [], [], [], [], [], 0

    def add(self, p, c, bend, idx, ao=1., side=0., n=None):
        p = np.asarray(p, float)
        k = len(p)
        if n is None:
            t = p[np.asarray(idx)]
            f = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]).sum(0)
            n = np.tile(f / max(1e-9, np.linalg.norm(f)), (k, 1))
        self.p.append(p)
        self.n.append(n)
        self.c.append(np.c_[np.broadcast_to(c, (k, 3)), np.broadcast_to(ao, k)])
        self.s.append(np.c_[np.broadcast_to(bend, k), np.broadcast_to(side, k)])
        self.i.append(np.asarray(idx) + self.k)
        self.k += k

    def blade(self, o, yaw, h, w, lean, c0, c1, segs=2, bend=None, tip=True):
        """Źdźbło: zwężająca się wstążka wygięta w stronę `yaw`."""
        t = np.linspace(0, 1, segs + 1)
        d, q = np.array([np.sin(yaw), 0, np.cos(yaw)]), np.array([np.cos(yaw), 0, -np.sin(yaw)])
        mid = np.asarray(o) + d * (lean * h * t ** 1.8)[:, None] + np.array([0, 1, 0]) * (h * (t - .22 * lean * t ** 2))[:, None]
        width = w * (1 - t ** 2.2 * (1 if tip else .4)) / 2
        L, R = mid - q * width[:, None], mid + q * width[:, None]
        c = np.asarray(c0) + (np.asarray(c1) - np.asarray(c0)) * (t ** .8)[:, None]
        ao = .45 + .55 * np.minimum(1, t * 2.2)
        b = (h * t ** 1.6 if bend is None else bend * t ** 1.6)
        if tip:
            p = np.vstack([L[:-1], R[:-1], mid[-1:]])
            m = segs
            idx = [(i, m + i, m + i + 1) for i in range(m - 1)] + [(i, m + i + 1, i + 1) for i in range(m - 1)] + [(m - 1, 2 * m - 1, 2 * m)]
            col, a, bb, sd = np.vstack([c[:-1], c[:-1], c[-1:]]), np.r_[ao[:-1], ao[:-1], ao[-1]], np.r_[b[:-1], b[:-1], b[-1]], np.r_[np.zeros(m), np.ones(m), .5]
        else:
            m = segs + 1
            p = np.vstack([L, R])
            idx = [(i, m + i, m + i + 1) for i in range(m - 1)] + [(i, m + i + 1, i + 1) for i in range(m - 1)]
            col, a, bb, sd = np.vstack([c, c]), np.r_[ao, ao], np.r_[b, b], np.r_[np.zeros(m), np.ones(m)]
        self.add(p, col, bb, idx, a, sd)
        return mid[-1]

    def disc(self, o, normal, rad, petals, colour, core, cup=.2, bend=.5, inner=.26, core_h=.25, double=False, lit=False):
        """Kwiat: osobne płatki i wypukły środek. `lit` robi ze środka świecącą diodę."""
        normal = np.asarray(normal, float) / np.linalg.norm(normal)
        u = np.cross(normal, [.3, .1, .9])
        u /= np.linalg.norm(u)
        v = np.cross(normal, u)
        o = np.asarray(o, float)
        for layer in range(2 if double else 1):
            for k in range(petals):
                a = (k + .5 * layer) * 2 * np.pi / petals + self.r.normal(0, .06)
                e, f = u * np.cos(a) + v * np.sin(a), -u * np.sin(a) + v * np.cos(a)
                rr = rad * (1 - .25 * layer) * self.r.uniform(.92, 1.08)
                w = rr * np.sin(np.pi / petals) * 1.15
                p = [o + e * rr * .12, o + e * rr * .62 - f * w + normal * rr * cup * .5, o + e * rr * .62 + f * w + normal * rr * cup * .5, o + e * rr + normal * rr * cup]
                c = np.asarray(colour) * self.r.uniform(.86, 1.1)
                self.add(p, np.array([c * .55, c, c * .94, c * 1.1]), bend, [(0, 1, 3), (0, 3, 2)], 1., .5, np.tile(normal, (4, 1)))
        n = 6
        q = np.arange(n) / n * 2 * np.pi
        ring = o + rad * inner * (np.cos(q)[:, None] * u + np.sin(q)[:, None] * v) + normal * rad * .06
        self.add(np.vstack([ring, o + normal * rad * core_h]), np.vstack([np.tile(np.asarray(core) * .7, (n, 1)), core]), bend, [(i, (i + 1) % n, n) for i in range(n)], 0. if lit else 1., .5)

    def leaf(self, o, yaw, L, w, lift, colour, bend=.1, droop=.3, seg=3):
        """Szeroki liść złożony wzdłuż nerwu."""
        t = np.linspace(0, 1, seg + 1)
        d, q = np.array([np.sin(yaw), 0, np.cos(yaw)]), np.array([np.cos(yaw), 0, -np.sin(yaw)])
        mid = np.asarray(o) + d * (L * t * np.cos(lift))[:, None] + np.array([0, 1, 0]) * (L * (t * np.sin(lift) - droop * t * t))[:, None]
        half = w / 2 * np.sin(np.pi * np.clip(t * .92 + .08, 0, 1) ** .8)
        up = np.array([0, w * .16, 0])
        p = np.vstack([mid - q * half[:, None] + up, mid, mid + q * half[:, None] + up])
        m = seg + 1
        idx = []
        for a, b in ((0, m), (m, 2 * m)):
            for i in range(seg):
                idx += [(a + i, b + i, b + i + 1), (a + i, b + i + 1, a + i + 1)]
        c = np.asarray(colour) * self.r.uniform(.85, 1.12)
        self.add(p, np.vstack([np.tile(c * 1.05, (m, 1)), np.tile(c * 1.35, (m, 1)), np.tile(c * .88, (m, 1))]), bend * np.tile(.4 + .6 * t, 3), idx, np.tile(.6 + .4 * t, 3), np.repeat([1, 0, 1], m))

    def ball(self, o, rad, colour, bend, squash=1., n=6, dark=.55):
        """Mała bryła, na przykład kłos albo główka koniczyny."""
        o = np.asarray(o, float)
        q = np.arange(n) / n * 2 * np.pi
        ring = [o + np.stack([np.cos(q + k * .5) * rad * rr, np.full(n, yy * rad * squash), np.sin(q + k * .5) * rad * rr], 1) for k, (rr, yy) in enumerate(((.86, -.45), (.92, .35)))]
        p = np.vstack([o - [0, rad * squash, 0], *ring, o + [0, rad * squash, 0]])
        a, b, top = 1, 1 + n, 1 + 2 * n
        idx = []
        for i in range(n):
            j = (i + 1) % n
            idx += [(0, a + i, a + j), (a + i, b + i, b + j), (a + i, b + j, a + j), (b + i, top, b + j)]
        c = np.asarray(colour)
        nrm = p - o
        self.add(p, np.vstack([c * dark, np.tile(c * .8, (n, 1)), np.tile(c, (n, 1)), c * 1.12]), bend, idx, 1., .5, nrm / np.linalg.norm(nrm, axis=1)[:, None])

    def arrays(self):
        p, n, c, s = (np.concatenate(a) for a in (self.p, self.n, self.c, self.s))
        nn = np.zeros((len(p), 4), 'i1')
        nn[:, :3] = np.round(n * 127)
        col = np.round(np.clip(np.c_[np.sqrt(np.clip(c[:, :3], 0, 1)), c[:, 3]], 0, 1) * 255).astype('u1')
        sw = np.zeros((len(p), 4), 'u1')
        sw[:, :2] = np.round(np.clip(s, 0, 1) * 255)
        return p.astype('f4'), nn, col, sw, np.concatenate(self.i).astype('u2')


def grass(q, n, h, w, spread, c0=G0, c1=G2, lean=(.15, .8), segs=2, dry=0.):
    for _ in range(n):
        a, d = q.r.uniform(0, 7), spread * q.r.random() ** .6
        o = (d * np.cos(a), 0, d * np.sin(a))
        tone = np.array(c1) * q.r.uniform(.72, 1.2)
        if q.r.random() < dry:
            tone = np.array(STRAW1) * .8
        q.blade(o, a + q.r.normal(0, .8), h * q.r.uniform(.6, 1.2), w * q.r.uniform(.8, 1.25), q.r.uniform(*lean), np.array(c0), tone, segs)


def stems(q, n, h, spread, head, leaf=None, thick=.012):
    for k in range(n):
        a, d = q.r.uniform(0, 7), spread * q.r.random() ** .5
        hh = h * q.r.uniform(.72, 1.15)
        o = np.array([d * np.cos(a), 0, d * np.sin(a)])
        top = q.blade(o, a, hh, thick, q.r.uniform(.05, .3), G0, G1, 2, tip=False)
        if leaf:
            for j in range(leaf):
                q.blade(o * .8, q.r.uniform(0, 7), hh * q.r.uniform(.3, .55), .018, .8, G0, G1, 2)
        # Kwiaty zwracają się ku słońcu i kamerze.
        head(top, np.array([.25 + q.r.normal(0, .3), 1, .25 + q.r.normal(0, .3)]), hh)


def fan(q, o, normal, rad, h):
    """Tarcza słonecznika: bursztynowy wentylator z łopatkami i świecącymi pestkami."""
    normal = np.asarray(normal, float) / np.linalg.norm(normal)
    u = np.cross(normal, [.3, .1, .9])
    u /= np.linalg.norm(u)
    v = np.cross(normal, u)
    at = lambda a, r, z=0.: o + (u * np.cos(a) + v * np.sin(a)) * r + normal * z
    n = np.tile(normal, (6, 1))
    for k in range(11):
        a = k * 2 * np.pi / 11
        p = [at(a - .16, rad * .42, .02), at(a + .2, rad * .42, -.01), at(a - .02, rad * .75, .035), at(a + .42, rad * .75, -.015), at(a + .2, rad, .03), at(a + .6, rad * .96, -.01)]
        c = np.array((.95, .5, .02)) * q.r.uniform(.88, 1.1)
        q.add(p, np.array([c * .6, c * .6, c * 1.05, c * .8, c * 1.15, c * .9]), h, [(0, 1, 3), (0, 3, 2), (2, 3, 5), (2, 5, 4)], 1., .5, n)
    t = np.arange(12) / 12 * 2 * np.pi
    disc = np.vstack([[o + normal * .045], [at(a, rad * .5, .03) for a in t]])
    q.add(disc, (.035, .03, .03), h, [(0, i + 1, (i + 1) % 12 + 1) for i in range(12)], 1., .5, np.tile(normal, (13, 1)))
    for k in range(15):
        a, r = k * 2.39996, rad * .44 * np.sqrt((k + .5) / 15)
        s = .014
        c = at(a, r, .052)
        q.add([c - u * s - v * s, c + u * s - v * s, c + u * s + v * s, c - u * s + v * s], (1., .55, .1), h, [(0, 1, 2), (0, 2, 3)], 0., .5, np.tile(normal, (4, 1)))


def build():
    out = {}

    def new(name, seed):
        out[name] = Plant(seed)
        return out[name]
    grass(new('trawa', 1), 13, .2, .026, .2)
    grass(new('trawa_wysoka', 2), 15, .56, .022, .2, lean=(.1, .65), segs=3, dry=.18)
    q = new('trawa_klosy', 3)
    grass(q, 8, .45, .02, .16, segs=2, dry=.1)
    stems(q, 6, .72, .14, lambda o, n, h: q.ball(o, .017, (.5, .4, .2), h, 3.4, 4))
    q = new('koniczyna', 4)
    for _ in range(11):
        a, d = q.r.uniform(0, 7), .2 * q.r.random() ** .5
        o = np.array([d * np.cos(a), q.r.uniform(.05, .12), d * np.sin(a)])
        for j in range(3):
            q.leaf(o, a + j * 2.09, .045, .05, .35, np.array(G1) * 1.05, .06, .2, 1)
    for _ in range(5):
        a, d = q.r.uniform(0, 7), .17 * q.r.random() ** .5
        q.ball((d * np.cos(a), q.r.uniform(.13, .19), d * np.sin(a)), .026, [(.8, .74, .66), (.66, .26, .42)][q.r.integers(2)], .12, .9, 4)
    q = new('mak', 5)
    stems(q, 5, .52, .17, lambda o, n, h: q.disc(o, n, .062, 4, (.78, .045, .02), (.9, .8, .55), .5, h, .24, .25, lit=True), 2)
    q = new('chaber', 6)
    stems(q, 6, .5, .17, lambda o, n, h: q.disc(o, n, .046, 8, (.09, .16, .74), (.1, .8, .85), .35, h, .34, .34, lit=True), 2)
    q = new('stokrotka', 7)
    stems(q, 8, .36, .19, lambda o, n, h: q.disc(o, n, .04, 9, (.86, .86, .82), (.95, .5, .06), .08, h, .38, .34, lit=True), 1)
    q = new('jaskier', 8)
    stems(q, 9, .32, .19, lambda o, n, h: q.disc(o, n, .026, 5, (.86, .62, .02), (.7, .42, .01), .45, h, .3, .3), 1)
    q = new('dzwonek', 9)
    stems(q, 5, .5, .15, lambda o, n, h: [q.disc(np.array(o) - [0, j * .07, 0] + [np.sin(j * 2.2) * .03, 0, np.cos(j * 2.2) * .03], [np.sin(j * 2.2), .5, np.cos(j * 2.2)], .034, 5, (.34, .2, .7), (.8, .74, .6), .7, h, .2, .2) for j in range(5)], 1)
    q = new('pszenica', 10)
    for _ in range(9):
        a, d = q.r.uniform(0, 7), .22 * q.r.random() ** .5
        o = (d * np.cos(a), 0, d * np.sin(a))
        h = q.r.uniform(.84, 1.06)
        top = q.blade(o, a, h, .011, q.r.uniform(.05, .22), STRAW0, STRAW1, 2, tip=False)
        c = np.array(STRAW1) * q.r.uniform(.86, 1.16)
        dirn = np.array([np.sin(a) * .35, 1, np.cos(a) * .35])
        # Kłos to złote styki: płaska listwa z ząbkami po obu stronach.
        gold = np.array((.92, .56, .13)) * q.r.uniform(.85, 1.15)
        q.ball(top + dirn * .06, .02, c * .5, h, 4., 3)
        for j in range(4):
            y = top + dirn * (.0 + j * .035)
            for e in (0, np.pi):
                q.blade(y, a + e, .05, .022, 1.1, gold, gold * 1.25, 1, h, tip=False)
        q.blade((o[0], h * .35, o[2]), a + 2, .3, .015, 1.0, STRAW0, np.array(STRAW1) * .8, 2, h * .5)
    q = new('trzcina', 11)
    grass(q, 15, 1.5, .034, .24, (.05, .09, .02), (.24, .34, .08), (.08, .5), 4)
    for _ in range(3):
        a, d = q.r.uniform(0, 7), .2 * q.r.random()
        h = q.r.uniform(1.5, 1.85)
        top = q.blade((d * np.cos(a), 0, d * np.sin(a)), a, h, .014, .1, G0, G1, 3, tip=False)
        q.ball(top - [0, .1, 0], .032, (.13, .055, .02), h, 3.6, 7)
        q.blade(top, a, .14, .008, .1, STRAW0, STRAW1, 1, h)
    q = new('malwa', 12)
    for _ in range(3):
        a, d = q.r.uniform(0, 7), .16 * q.r.random()
        h = q.r.uniform(1.5, 1.95)
        o = np.array([d * np.cos(a), 0, d * np.sin(a)])
        q.blade(o, a, h, .034, .06, G0, G1, 4, tip=False)
        c = [(.8, .16, .34), (.86, .42, .52), (.55, .03, .14), (.88, .8, .7)][q.r.integers(4)]
        for k in range(15):
            y = h * (.3 + .68 * k / 15)
            w = k * 2.4
            e = np.array([np.sin(w), .35, np.cos(w)])
            q.disc(o + [e[0] * .05, y, e[2] * .05], e, .088 * (1 - .55 * (k / 15) ** 2), 5, c, (.8, .66, .2), .28, y, .2, .4)
        for k in range(9):
            q.leaf(o + [0, h * (.03 + .4 * k / 9), 0], k * 2.4 + 1, .3 * (1 - .06 * k), .26, .35, G1, .3, .35)
    q = new('slonecznik', 13)
    h = 1.75
    top = q.blade((0, 0, 0), .8, h, .05, .06, G0, G1, 4, tip=False)
    fan(q, top, (.75, .45, .75), .27, h)
    for k in range(9):
        q.leaf((0, h * (.15 + .7 * k / 9), 0), k * 2.4, .42, .34, .35, G1, .4, .45)
    q = new('grazel', 14)
    for k in range(6):
        a = k * 2.399
        d = .28 * np.sqrt(k + .4)
        rad = q.r.uniform(.15, .27)
        o = np.array([d * np.cos(a), .012 + .002 * k, d * np.sin(a)])
        t = np.linspace(.28, 2 * np.pi - .28, 13) + a
        c = np.array((.13, .27, .05)) * q.r.uniform(.8, 1.2)
        q.add(np.vstack([o, o + rad * np.stack([np.cos(t), np.full(13, .01), np.sin(t)], 1)]), np.vstack([c * 1.4, np.tile(c, (13, 1))]), .0, [(0, i + 1, i) for i in range(1, 13)], 1., 0, np.tile([0, 1., 0], (14, 1)))
    for o in ((.1, .06, .12), (-.36, .05, .3)):
        q.disc(o, (0, 1, .1), .11, 9, (.9, .84, .8), (.9, .62, .08), .55, 0, .28, .4, True)
    q = new('kapusta', 15)
    for ring, (count, L, lift) in enumerate(((7, .3, .25), (6, .26, .7), (5, .2, 1.15))):
        for k in range(count):
            q.leaf((0, .02, 0), k * 2 * np.pi / count + ring * .5, L, L * 1.05, lift, np.array((.16, .3, .13)) * (1 + .25 * ring), .04, .25)
    q.ball((0, .14, 0), .11, (.3, .46, .2), .03, .9, 8)
    q = new('pelargonia', 16)
    for _ in range(26):
        a, d = q.r.uniform(0, 7), .15 * q.r.random() ** .5
        q.leaf((d * np.cos(a), q.r.uniform(0, .12), d * np.sin(a)), a, .1, .11, .4, G1, .06, .4, 2)
    for _ in range(9):
        a, d = q.r.uniform(0, 7), .16 * q.r.random() ** .5
        o = np.array([d * np.cos(a), q.r.uniform(.16, .27), d * np.sin(a)])
        c = np.array([(.82, .04, .02), (.86, .1, .1)][q.r.integers(2)])
        for j in range(5):
            q.disc(o + q.r.normal(0, .022, 3), q.r.normal(0, .5, 3) + [.3, 1, .3], .026, 5, c, c * 1.1, .2, .1, .3, .3)
    q = new('rabata', 17)
    for _ in range(18):
        q.leaf((q.r.normal(0, .1), 0, q.r.normal(0, .1)), q.r.uniform(0, 7), .24, .07, .9, G1, .15, .4, 2)
    for _ in range(12):
        a, d = q.r.uniform(0, 7), .19 * q.r.random() ** .5
        c = [(.88, .82, .76), (.84, .3, .5), (.88, .62, .08)][q.r.integers(3)]
        o = np.array([d * np.cos(a), q.r.uniform(.26, .42), d * np.sin(a)])
        q.disc(o, q.r.normal(0, .3, 3) + [.3, 1, .3], .045, 7, c, (.8, .5, .05), .2, .3, .3, .3)
    q = new('salata', 18)
    for ring in range(3):
        for k in range(6):
            q.leaf((0, .01, 0), k * 1.047 + ring * .5, .17 - .03 * ring, .13, .3 + .4 * ring, np.array((.27, .46, .09)) * (1 + .2 * ring), .03, .3, 2)
    q = new('swiatlowod', 19)
    for k in range(7):
        a = k * .9 + q.r.normal(0, .2)
        hh = q.r.uniform(.3, .62)
        top = q.blade((.03 * np.cos(a), 0, .03 * np.sin(a)), a, hh, .01, q.r.uniform(.2, .8), (.1, .2, .16), (.2, .55, .5), 2, tip=False)
        c = [(.1, .85, .9), (.1, .85, .9), (.95, .85, .6)][k % 3]
        s = .014
        q.add([top + [0, s * 1.6, 0], top + [s, 0, -s], top + [-s, 0, s], top - [0, s * 1.6, 0]], c, hh, [(0, 2, 1), (3, 1, 2)], 0., .5, np.tile([0, 1., 0], (4, 1)))
    return out


if __name__ == '__main__':
    arrays, plants = {}, []
    for name, q in build().items():
        p, n, c, s, i = q.arrays()
        plants.append(dict(name=name, height=round(float(p[:, 1].max()), 2), triangles=len(i)))
        arrays.update({f'{name}.p': p, f'{name}.n': n, f'{name}.c': c, f'{name}.s': s, f'{name}.i': i})
    size = pack.save(Path(sys.argv[1]) / 'rosliny.dat', dict(plants=plants), arrays)
    print(size, {p['name']: p['triangles'] for p in plants})
