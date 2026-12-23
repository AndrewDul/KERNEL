"""Atlas gałązek: szesnaście pól 1024 × 1024 z liśćmi, igłami i kwiatami narysowanymi po jednym.

    py -3.11 tools/village/leaves.py <public/assets/village/materials>

Każdy liść ma własny kształt, nerwy, wybrzuszenie i cień rzucany na liście pod spodem.
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

N = 1024
CELLS = ['birch', 'linden', 'oak', 'willow', 'apple', 'pear', 'alder', 'pine', 'spruce', 'fern', 'hazel', 'elder', 'vine', 'blossom', 'nettle', 'raspberry']


class Canvas:
    def __init__(self):
        self.rgb = np.zeros((N, N, 3), 'f4')
        self.a = np.zeros((N, N), 'f4')
        self.n = np.zeros((N, N, 2), 'f4')
        self.rough = np.full((N, N), .6, 'f4')

    def put(self, box, mask, colour, normal, rough=.55, shadow=.45):
        x0, y0, x1, y1 = box
        s = slice(y0, y1), slice(x0, x1)
        # Cień liścia na tym, co już jest pod nim.
        k = max(3, int((x1 - x0) * .08) | 1)
        blur = cv2.GaussianBlur(mask, (k * 2 + 1, k * 2 + 1), 0)
        self.rgb[s] *= (1 - shadow * blur)[..., None]
        m = mask[..., None]
        self.rgb[s] = self.rgb[s] * (1 - m) + colour * m
        self.n[s] = self.n[s] * (1 - m) + normal * m
        self.rough[s] = self.rough[s] * (1 - mask) + rough * mask
        self.a[s] = np.maximum(self.a[s], mask)

    def leaf(self, base, angle, length, shape, colour, r, veins=7, fold=.35, curl=0., rough=.5, rib=1.35):
        """Liść od `base` w kierunku `angle`. `shape(t)` podaje połowę szerokości względem długości."""
        L = length
        W = L * 1.1
        pad = int(L * 1.25) + 3
        cx, cy = base
        x0, y0, x1, y1 = max(0, int(cx - pad)), max(0, int(cy - pad)), min(N, int(cx + pad)), min(N, int(cy + pad))
        if x1 - x0 < 3 or y1 - y0 < 3:
            return
        x, y = np.meshgrid(np.arange(x0, x1) + .5 - cx, np.arange(y0, y1) + .5 - cy)
        c, s = np.cos(angle), np.sin(angle)
        t, w = (x * c + y * s) / L, (-x * s + y * c) / L
        w = w - curl * t * t
        half = shape(np.clip(t, 0, 1))
        edge = (half - np.abs(w)) * L
        ends = np.minimum(t, 1 - t) * L
        mask = np.clip(np.minimum(edge, ends + .6) + .5, 0, 1).astype('f4')
        if mask.max() <= 0:
            return
        q = np.clip(np.abs(w) / np.maximum(half, 1e-3), 0, 1)
        col = np.asarray(colour, 'f4') * r.uniform(.84, 1.14)
        shade = 1 + .16 * (t - .4) - .12 * q ** 3
        vein = np.exp(-(w * L / max(1.1, L * .012)) ** 2) * .5
        side = np.sin((t * 1.15 - np.abs(w) * 1.1) * veins * 2 * np.pi)
        shade = shade + .055 * side
        sun = np.where(w > 0, 1.06, .93)
        rgb = col * (shade * sun)[..., None] * (1 + vein[..., None] * (np.array([rib, 1.22, .9]) - 1) * 1.2)
        # Brzeg jest lekko żółtawy.
        rgb = rgb * (1 + (q ** 8)[..., None] * np.array([.18, .1, -.05]))
        nw = np.sign(w) * fold * (1 - .4 * q) + .16 * side * np.sign(w)
        nt = .25 * (t - .5) + .1 * side
        normal = np.stack([nt * c - nw * s, nt * s + nw * c], -1)
        self.put((x0, y0, x1, y1), mask, rgb.astype('f4'), normal.astype('f4'), rough)

    def stick(self, pts, w0, w1, colour):
        p = np.asarray(pts, float)
        mask = np.zeros((N, N), 'f4')
        n = len(p) - 1
        for i in range(n):
            w = w0 + (w1 - w0) * i / max(1, n - 1)
            cv2.line(mask, tuple((p[i] * 8).astype(int).tolist()), tuple((p[i + 1] * 8).astype(int).tolist()), 1., max(1, int(round(w))), cv2.LINE_AA, 3)
        k = cv2.GaussianBlur(mask, (0, 0), max(1, w0 * .3))
        gx, gy = cv2.Sobel(k, cv2.CV_32F, 1, 0), cv2.Sobel(k, cv2.CV_32F, 0, 1)
        self.put((0, 0, N, N), mask, np.asarray(colour, 'f4') * (.7 + .5 * k[..., None]), np.stack([-gx, -gy], -1) * .5, .8, .0)

    def disc(self, o, rad, colour, bump=.7, rough=.4):
        self.leaf((o[0] - rad, o[1]), 0, rad * 2, lambda t: np.sqrt(np.maximum(0, .25 - (t - .5) ** 2)), colour, np.random.default_rng(int(o[0] * 7 + o[1])), 0, bump, 0, rough, 1)


def oval(width, peak=.42, tip=1.):
    """Owalny kształt z najszerszym miejscem w `peak`."""
    p = np.log(.5) / np.log(peak)
    return lambda t: width * np.sin(np.pi * np.clip(t, 0, 1) ** p) ** (.85 * tip)


def serrated(shape, teeth, depth):
    return lambda t: shape(t) * (1 - depth * np.abs(np.modf(t * teeth)[0]))


def oak_shape(t):
    return .3 * np.sin(np.pi * t ** .72) ** .7 * (.74 + .3 * np.abs(np.sin(t * np.pi * 4.6)))


def heart(width):
    def f(t):
        return width * np.where(t < .28, np.sqrt(np.maximum(0, 1 - ((t - .28) / .29) ** 2)), np.maximum(0, (1 - (t - .28) / .72)) ** .72)
    return f


def curve(a, b, bend, n=12):
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.linspace(0, 1, n)[:, None]
    d = b - a
    return a + d * t + np.array([-d[1], d[0]]) * bend * np.sin(np.pi * t)


def spray(c, r, leaf, colours, size, twig, count=5, droop=0., density=1., dress=None):
    """Gałązka z odgałęzieniami, wyrastająca z dolnej krawędzi pola."""
    root, tip = np.array([N * .5, N * .985]), np.array([N * (.5 + r.uniform(-.05, .05)), N * .1])
    main = curve(root, tip, r.uniform(-.07, .07))
    items = [(main, 1.)]
    for k in range(count):
        t = .16 + .66 * k / max(1, count - 1)
        o = main[int(t * 11)]
        for s in (-1, 1):
            a = -np.pi / 2 + s * r.uniform(.62, 1.0)
            L = N * (.44 - .2 * abs(t - .35)) * r.uniform(.82, 1.05)
            e = o + L * np.array([np.cos(a), np.sin(a) + droop])
            e = np.clip(e, 40, N - 40)
            items.append((curve(o, e, s * r.uniform(-.14, .05)), .7))
    todo = []
    for line, w in items:
        c.stick(line, 9 * w, 3 * w, twig)
        seg = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
        n = int(seg / (size * .34) * density)
        for k in range(n):
            t = (k + .6) / n
            if t < .12 and w == 1.:
                continue
            f = t * (len(line) - 1)
            i = min(len(line) - 2, int(f))
            o = line[i] + (line[i + 1] - line[i]) * (f - i)
            d = line[i + 1] - line[i]
            a = np.arctan2(d[1], d[0]) + (1 if k % 2 else -1) * r.uniform(.5, 1.25)
            if k == n - 1:
                a = np.arctan2(d[1], d[0])
            todo.append((r.random(), o, a, size * r.uniform(.72, 1.12)))
    for _, o, a, L in sorted(todo, key=lambda q: q[0]):
        end = o + L * 1.15 * np.array([np.cos(a), np.sin(a)])
        if end.min() < 6 or end.max() > N - 6 or o.min() < 6:
            continue
        c.leaf(o, a, L, leaf, colours[r.integers(len(colours))], r, curl=r.uniform(-.14, .14), fold=r.uniform(.2, .5))
    if dress:
        dress(c, r, items)


def on_lines(items, r, n):
    for _ in range(n):
        line = items[r.integers(len(items))][0]
        yield line[r.integers(3, len(line))] + r.normal(0, 26, 2)


def flowers(petal, core, count, size, petals=5):
    def f(c, r, items):
        for o in on_lines(items, r, count):
            if o.min() < size * 1.4 or o.max() > N - size * 1.4:
                continue
            a0 = r.uniform(0, 6)
            for k in range(petals):
                c.leaf(o, a0 + k * 2 * np.pi / petals, size * r.uniform(.9, 1.1), oval(.36, .6), petal, r, 2, .25, 0, .6, 1)
            c.disc(o, size * .22, core)
    return f


def fruit(colour, count, size):
    def f(c, r, items):
        for o in on_lines(items, r, count):
            if o.min() > size * 1.5 and o.max() < N - size * 1.5:
                c.disc(o, size, colour, .9, .3)
    return f


def paint(name):
    r = np.random.default_rng(100 + CELLS.index(name))
    c = Canvas()
    brown = (.24, .17, .1)
    if name == 'birch':
        spray(c, r, serrated(oval(.33, .34), 9, .16), [(.3, .47, .12), (.36, .54, .15), (.42, .58, .17)], 92, (.3, .2, .13), 6, .16)
    elif name == 'linden':
        spray(c, r, serrated(heart(.44), 11, .1), [(.27, .45, .1), (.33, .52, .12), (.4, .58, .15)], 104, brown, 6, .05)
    elif name == 'oak':
        spray(c, r, oak_shape, [(.19, .33, .08), (.24, .39, .1), (.29, .43, .11)], 108, brown, 6)
    elif name == 'willow':
        for k in range(9):
            x = N * (.1 + .8 * k / 8) + r.uniform(-20, 20)
            line = curve((N * .5 + (x - N * .5) * .75, 12), (x, N * r.uniform(.8, .98)), r.uniform(-.05, .05), 14)
            c.stick(line, 5, 2, (.42, .4, .16))
            for q in np.linspace(.04, .99, 34):
                f = q * 12.9
                i = int(f)
                o = line[i] + (line[i + 1] - line[i]) * (f - i)
                a = np.pi / 2 + (1 if r.random() > .5 else -1) * r.uniform(.2, .75)
                L = r.uniform(62, 98)
                if 10 < o[0] + np.cos(a) * L < N - 10 and o[1] + np.sin(a) * L < N - 6:
                    c.leaf(o, a, L, oval(.095, .4), [(.42, .54, .2), (.49, .6, .24), (.37, .5, .18)][r.integers(3)], r, 5, .3, r.uniform(-.2, .2))
    elif name == 'apple':
        spray(c, r, serrated(oval(.31, .45), 10, .07), [(.22, .38, .09), (.28, .44, .11), (.33, .48, .14)], 90, brown, 6, 0, 1.05)
    elif name == 'pear':
        spray(c, r, oval(.29, .4), [(.2, .38, .1), (.25, .43, .11), (.32, .49, .14)], 86, brown, 6, 0, 1.05)
    elif name == 'alder':
        spray(c, r, serrated(oval(.42, .56), 9, .09), [(.17, .33, .09), (.21, .38, .1), (.26, .42, .12)], 92, brown, 6)
    elif name == 'pine':
        # Pędzle długich igieł na końcach gałązek.
        tips = [((.5, .97), (.5, .2))] + [((.5, .9 - k * .16), (.5 + s * (.36 - .05 * k), .62 - k * .17)) for k in range(4) for s in (-1, 1)]
        for a, b in tips:
            line = curve(np.array(a) * N, np.array(b) * N, r.uniform(-.08, .08), 14)
            c.stick(line, 13, 7, (.36, .24, .13))
            d0 = np.arctan2(*(line[-1] - line[0])[::-1])
            for q in np.sort(r.random(150)) ** .7:
                i = min(12, int(q * 13))
                o = line[i] + (line[i + 1] - line[i]) * r.random()
                ang = d0 + r.normal(0, .62)
                L = r.uniform(90, 150)
                e = o + L * np.array([np.cos(ang), np.sin(ang)])
                if e.min() > 5 and e.max() < N - 5:
                    c.leaf(o, ang, L, oval(.026, .4), [(.17, .31, .12), (.22, .38, .16), (.27, .42, .17)][r.integers(3)], r, 0, .5, r.uniform(-.12, .12), .45, 1)
    elif name == 'spruce':
        lines = [(curve((N * .5, N * .985), (N * .5, N * .04), .02), 1.)]
        for k in range(9):
            t = .06 + .84 * k / 8
            o = lines[0][0][int(t * 11)]
            for s in (-1, 1):
                L = N * .47 * (1 - .72 * t)
                lines.append((curve(o, o + L * np.array([s * .86, -.5]), s * .06), .6))
        for line, w in lines:
            c.stick(line, 11 * w, 5 * w, (.3, .2, .11))
            seg = np.linalg.norm(np.diff(line, axis=0), axis=1).sum()
            for q in np.linspace(.03, 1, int(seg / 4.6)):
                f = min(10.99, q * 11)
                i = int(f)
                o = line[i] + (line[i + 1] - line[i]) * (f - i)
                d = np.arctan2(*(line[i + 1] - line[i])[::-1])
                ang = d + (1 if r.random() > .5 else -1) * r.uniform(.35, .95)
                L = r.uniform(34, 52)
                e = o + L * np.array([np.cos(ang), np.sin(ang)])
                if e.min() > 4 and e.max() < N - 4:
                    c.leaf(o, ang, L, oval(.06, .45), [(.11, .24, .11), (.15, .3, .13), (.2, .36, .15)][r.integers(3)], r, 0, .5, 0, .5, 1)
    elif name == 'fern':
        line = curve((N * .5, N * .99), (N * .5, N * .03), .03, 40)
        c.stick(line, 9, 3, (.36, .42, .15))
        for k in range(30):
            t = .06 + .92 * k / 29
            o = line[int(t * 38)]
            L = N * .44 * np.sin(np.pi * (.12 + .86 * t) ** .75) ** .9
            for s in (-1, 1):
                a = -np.pi / 2 + s * (1.28 - .35 * t)
                n = max(3, int(L / 17))
                for j in range(n):
                    q = o + np.array([np.cos(a), np.sin(a)]) * L * (j + .4) / n
                    size = 40 * (1 - .75 * j / n) * (1.1 - .5 * t)
                    for u in (-1, 1):
                        e = q + size * 1.1
                        if 8 < q[0] < N - 8 and q[1] > 8:
                            c.leaf(q, a + u * 1.0, size, oval(.24, .4), [(.24, .43, .11), (.3, .5, .14)][(j + k) % 2], r, 2, .3, 0, .55, 1.1)
    elif name == 'hazel':
        spray(c, r, serrated(oval(.4, .5), 10, .1), [(.25, .42, .11), (.31, .48, .13), (.36, .52, .15)], 98, brown, 6)
    elif name == 'elder':
        def dress(c, r, items):
            for o in on_lines(items, r, 9):
                for _ in range(46):
                    p = o + r.normal(0, 34, 2) * [1, .7]
                    if p.min() > 20 and p.max() < N - 20:
                        c.disc(p, r.uniform(7, 11), (.88, .86, .7), .4, .7)
        spray(c, r, serrated(oval(.24, .42), 10, .08), [(.2, .37, .1), (.3, .47, .13)], 94, (.34, .3, .2), 6, 0, 1., dress)
    elif name == 'vine':
        spray(c, r, lambda t: heart(.5)(t) * (.72 + .3 * np.abs(np.cos(t * 7.5))), [(.24, .42, .1), (.31, .5, .13), (.38, .55, .16)], 150, (.34, .24, .14), 5, .1)
    elif name == 'blossom':
        spray(c, r, serrated(heart(.44), 11, .1), [(.3, .48, .11), (.36, .54, .13), (.42, .6, .16)], 102, brown, 6, .05, .95,
              flowers((.92, .86, .52), (.86, .66, .2), 30, 26))
    elif name == 'nettle':
        line = curve((N * .5, N * .99), (N * .5, N * .06), .02, 20)
        c.stick(line, 12, 5, (.3, .36, .14))
        for k in range(11):
            o = line[int((1 - k / 11) * 1 + (k / 11) * 18.9)]
            for s in (-1, 1):
                for a in ((.5, 1.), (1.0, .8)):
                    c.leaf(o, -np.pi / 2 + s * (1.25 - .06 * k + a[0] * .2), 260 * (1 - .055 * k) * a[1], serrated(oval(.27, .3), 11, .22), [(.17, .33, .1), (.22, .39, .12)][k % 2], r, 8, .4, s * .1)
    elif name == 'raspberry':
        spray(c, r, serrated(oval(.36, .42), 10, .12), [(.26, .42, .15), (.32, .48, .17)], 128, (.4, .28, .18), 5, 0, .95, fruit((.72, .08, .12), 16, 17))
    # Barwa poza maską rozlewa się na zewnątrz, żeby mipmapy nie miały ciemnych obwódek.
    a = c.a
    rgb, w = c.rgb * a[..., None], a.copy()
    out = rgb.copy()
    for s in (2, 4, 8, 16, 40):
        b, bw = cv2.GaussianBlur(rgb, (0, 0), s), cv2.GaussianBlur(w, (0, 0), s)
        fill = b / np.maximum(bw, 1e-4)[..., None]
        out = np.where((w > .02)[..., None], out, fill * (bw > 1e-3)[..., None])
        hole = (w <= .02) & (bw > 1e-3)
        rgb = np.where(hole[..., None], fill, out)
        w = np.where(hole, 1, w)
        out = rgb
    colour = np.where((a > .02)[..., None], c.rgb, out)
    return np.clip(colour, 0, 1), a, c.n, c.rough


def main(out):
    with ProcessPoolExecutor(6) as pool:
        cells = list(pool.map(paint, CELLS))
    size = N * 4
    colour, relief = np.zeros((size, size, 4), 'u1'), np.zeros((size, size, 3), 'u1')
    for i, (rgb, a, n, rough) in enumerate(cells):
        s = slice(i // 4 * N, (i // 4 + 1) * N), slice(i % 4 * N, (i % 4 + 1) * N)
        colour[s] = np.round(np.dstack([rgb, a]) * 255)
        relief[s] = np.round(np.clip(np.dstack([n[..., 0] * .5 + .5, n[..., 1] * .5 + .5, rough]), 0, 1) * 255)
    print({n: round(float(c[1].mean()), 2) for n, c in zip(CELLS, cells)})
    for px in (4096, 2048):
        folder = Path(out) / 'liscie'
        folder.mkdir(parents=True, exist_ok=True)
        # Kolor i przezroczystość leżą osobno, bo zwykłe zmniejszanie zjada drobne igły.
        k = size // px
        rgb = colour[..., :3].astype('f4')
        a = colour[..., 3].astype('f4')
        if k > 1:
            rgb = cv2.resize(rgb, (px, px), interpolation=cv2.INTER_AREA)
            a = np.clip(cv2.resize(a, (px, px), interpolation=cv2.INTER_AREA) * 1.1, 0, 255)
        rel = cv2.resize(relief, (px // 2, px // 2), interpolation=cv2.INTER_AREA)
        Image.fromarray(np.dstack([rgb, a]).round().astype('u1')).save(folder / f'kolor_{px}.webp', quality=88, method=4, exact=True)
        Image.fromarray(rel).save(folder / f'relief_{px}.webp', quality=88, method=4)
        print(px, [round(f.stat().st_size / 1e6, 2) for f in sorted(folder.glob(f'*_{px}.webp'))])
    prev = np.array(Image.fromarray(colour).resize((1400, 1400), Image.LANCZOS)).astype('f4')
    k = prev[..., 3:] / 255
    return (prev[..., :3] * k + np.array([150, 170, 190]) * (1 - k)).astype('u1')


if __name__ == '__main__':
    preview = main(sys.argv[1])
    if len(sys.argv) > 2:
        Image.fromarray(preview).save(sys.argv[2], quality=88)
