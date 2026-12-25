"""Atlas wydruków i etykiet: czysta kartka, mapa z drukarki, naklejki. Zapisuje print.png 1024."""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

SIZE = 1024
SCALE = 2
# Prostokąty w pikselach atlasu: x, y, szerokość, wysokość.
_BOXES = {
    'blank': (0, 0, 512, 676),
    'map': (512, 0, 512, 676),
    'ssd': (0, 684, 344, 228),
    'pin': (0, 920, 256, 80),
    'port': (264, 920, 208, 30),
    'cell': (352, 684, 320, 228),
    'moth': (680, 684, 340, 322),
    'warn': (484, 920, 46, 92),
    'note': (560, 920, 60, 99),
}
AREAS = {k: ((x + 1.5) / SIZE, (y + 1.5) / SIZE, (x + w - 1.5) / SIZE, (y + h - 1.5) / SIZE)
         for k, (x, y, w, h) in _BOXES.items()}
# Sterta przy strażniku. Ta sama, którą opisuje PLACES.heap w src/game/story/places.ts.
HEAP = (38.2, -50.6)
INK = (58, 40, 74)
FONTS = Path('C:/Windows/Fonts')


def font(name, size):
    return ImageFont.truetype(str(FONTS / name), size)


def paper(rng, w, h, base=(233, 214, 178)):
    grain = rng.normal(0, 3.2, (h, w))
    cloud = np.asarray(Image.fromarray(rng.normal(0, 1, (9, 7)).astype('f')).resize((w, h), Image.BICUBIC))
    y, x = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([x, y, w - 1 - x, h - 1 - y]) / SCALE
    dirt = np.exp(-edge / 16) * (14 + cloud * 11)
    rgb = np.array(base)[None, None] + (grain + cloud * 5 - dirt)[..., None] * [1, 1.08, 1.25]
    return Image.fromarray(np.clip(rgb, 0, 255).astype('u1'))


def sheet(rng, w, h):
    im = paper(rng, w, h)
    d = ImageDraw.Draw(im)
    s = SCALE
    margin = 34 * s
    for side in (margin, w - margin):
        for y in range(6 * s, h, 10 * s):
            d.line((side, y, side, y + 5 * s), fill=(171, 143, 112), width=s)
    for y in range(24 * s, h, 41 * s):
        for x in (17 * s, w - 17 * s):
            d.ellipse((x - 8 * s, y - 8 * s, x + 8 * s, y + 8 * s), fill=(66, 50, 56))
            d.arc((x - 9 * s, y - 9 * s, x + 9 * s, y + 9 * s), 20, 170, fill=(252, 238, 210), width=s)
    return im, d


def dots(mask, step):
    """Druk igłowy: maska próbkowana co kilka pikseli i odbita kropkami."""
    w, h = mask.size
    small = np.asarray(mask.resize((w // step, h // step), Image.BOX)) > 96
    out = Image.new('L', mask.size)
    d = ImageDraw.Draw(out)
    r = step * .56
    for y, x in zip(*np.nonzero(small)):
        cx, cy = (x + .5) * step, (y + .5) * step
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=255)
    return out


def printed_map(rng, w, h, layout):
    im, _ = sheet(rng, w, h)
    s = SCALE
    ink = Image.new('L', (w, h))
    d = ImageDraw.Draw(ink)
    # Kierunki jak na mapie w grze: jaskinia Patcha u góry, strażnik po prawej. Bez skrótu wysokości.
    k = 2.86 * s

    def at(x, z):
        return (w * .463 + (x - z) * .7071 * k, 338 * s + (x + z) * .7071 * k * 1.0)

    uv = lambda pts: [at(u - 62.5, v - 62.5) for u, v in pts]
    base = layout['base']
    floor = uv(base['floor_union_outline_uv'])
    d.line(floor + floor[:1], fill=255, width=3 * s, joint='curve')
    plateau = uv(base['plateau_uv'])
    for a, b in list(zip(plateau, plateau[1:] + plateau[:1]))[::2]:
        d.line((*a, *b), fill=255, width=2 * s)
    small = font('consolab.ttf', 19 * s)
    for cave in base['caves']:
        for u0, v0, u1, v1 in cave['rooms'].values():
            q = uv([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
            d.line(q + q[:1], fill=255, width=2 * s)
        rooms = list(cave['rooms'].values())
        c = np.mean([[(r[0] + r[2]) / 2 - 62.5, (r[1] + r[3]) / 2 - 62.5] for r in rooms], 0)
        x, y = at(*c)
        # Podpis stoi obok jaskini, po stronie, na której jest wolne miejsce.
        dx, dy = {'C01': (46, 0), 'C02': (46, 6), 'C03': (-8, 50)}[cave['id']]
        d.text((x + dx * s, y + dy * s), cave['id'], font=small, fill=255, anchor='mm')
    for pile in layout['layout_only']['future_piles']:
        q = uv(pile['polygon_uv'])
        x0, y0, x1, y1 = (int(v) for v in (min(p[0] for p in q), min(p[1] for p in q), max(p[0] for p in q), max(p[1] for p in q)))
        area = Image.new('L', (w, h))
        ImageDraw.Draw(area).polygon(q, fill=255)
        hatch = Image.new('L', (w, h))
        hd = ImageDraw.Draw(hatch)
        for i in range(x0 - (y1 - y0), x1, 7 * s):
            hd.line((i, y1, i + (y1 - y0), y0), fill=255, width=2 * s)
        ink.paste(255, (0, 0), Image.fromarray(np.minimum(np.asarray(area), np.asarray(hatch))))
    big = font('consolab.ttf', 30 * s)
    d.text((w / 2, 52 * s), 'THE BIN', font=big, fill=255, anchor='mm')
    d.line((60 * s, 76 * s, w - 60 * s, 76 * s), fill=255, width=3 * s)
    d.text((w / 2, 626 * s), 'X  =  ???', font=big, fill=255, anchor='mm')
    d.line((60 * s, 598 * s, w - 60 * s, 598 * s), fill=255, width=3 * s)
    printed = dots(ink, 3 * s // 2)
    im.paste(Image.new('RGB', im.size, INK), (0, 0), printed)
    # Krzyżyk i pętla drugim kolorem taśmy.
    red = Image.new('L', (w, h))
    rd = ImageDraw.Draw(red)
    x, y = at(*HEAP)
    r = 12 * s
    rd.line((x - r, y - r, x + r, y + r), fill=255, width=6 * s)
    rd.line((x - r, y + r, x + r, y - r), fill=255, width=6 * s)
    rd.ellipse((x - 24 * s, y - 22 * s, x + 24 * s, y + 22 * s), outline=255, width=4 * s)
    im.paste(Image.new('RGB', im.size, (196, 47, 27)), (0, 0), dots(red, 3 * s // 2))
    return im


def scuff(rng, im, amount):
    """Przetarcia etykiety do metalu."""
    w, h = im.size
    n = np.asarray(Image.fromarray(rng.normal(0, 1, (h // 14 + 2, w // 14 + 2)).astype('f')).resize((w, h), Image.BICUBIC))
    fine = np.asarray(Image.fromarray(rng.normal(0, 1, (h // 4 + 2, w // 4 + 2)).astype('f')).resize((w, h), Image.BICUBIC))
    y, x = np.mgrid[0:h, 0:w]
    edge = np.minimum.reduce([x, y, w - 1 - x, h - 1 - y]) / SCALE
    wear = n * .7 + fine * .55 + np.exp(-edge / 5) * 1.3
    a = np.asarray(im).astype(float)
    a += (n * 5 + fine * 4 + rng.normal(0, 3, (h, w)))[..., None]
    t = np.clip((wear - amount) * 3, 0, 1)[..., None]
    a = a * (1 - t) + np.array([112, 74, 52]) * t
    return Image.fromarray(np.clip(a, 0, 255).astype('u1'))


def moth(d, cx, cy, k, colour, width):
    """Ćma Patcha: te same proste linie co na proporcu i dywanie."""
    for side in (-1, 1):
        for off in (0, 7, 14):
            d.line([(cx + side * u * k, cy + (v + off - 140) * k) for u, v in
                    [(0, 120), (75 - off, 94), (49, 141), (11, 155), (6, 179), (0, 121)]], colour, width, joint='curve')
        d.line((cx, cy - 15 * k, cx + side * 22 * k, cy - 52 * k), colour, max(1, width - 1))
    d.ellipse((cx - 6 * k, cy - 30 * k, cx + 6 * k, cy + 28 * k), fill=colour)


def build(layout_file, out):
    rng = np.random.default_rng(255)
    s = SCALE
    atlas = Image.new('RGB', (SIZE * s, SIZE * s), (120, 84, 60))
    layout = json.loads(Path(layout_file).read_text('utf8'))

    def put(name, im):
        x, y, _, _ = _BOXES[name]
        atlas.paste(im, (x * s, y * s))

    def blank(name, colour):
        _, _, w, h = _BOXES[name]
        im = Image.new('RGB', (w * s, h * s), colour)
        return im, ImageDraw.Draw(im), w * s, h * s
    size = lambda name: (_BOXES[name][2] * s, _BOXES[name][3] * s)
    put('blank', sheet(rng, *size('blank'))[0])
    put('map', printed_map(rng, *size('map'), layout))

    im, d, w, h = blank('ssd', (222, 199, 160))
    d.rectangle((0, 0, w, 62 * s), fill=(28, 112, 112))
    d.text((16 * s, 31 * s), 'KERNEL', font=font('consolab.ttf', 42 * s), fill=(246, 226, 180), anchor='lm')
    d.text((w - 16 * s, 31 * s), 'SSD', font=font('consolab.ttf', 42 * s), fill=(247, 170, 62), anchor='rm')
    for i, text in enumerate(('K-7 / SERVICE UNIT', 'SOLID STATE DRIVE')):
        d.text((16 * s, (88 + i * 27) * s), text, font=font('consolab.ttf', 21 * s), fill=(52, 38, 50), anchor='lm')
    x = 16 * s
    while x < w - 100 * s:
        k = int(rng.integers(1, 5)) * s
        d.rectangle((x, 144 * s, x + k, 206 * s), fill=(44, 32, 44))
        x += k + int(rng.integers(2, 5)) * s
    d.rectangle((w - 82 * s, 144 * s, w - 18 * s, 206 * s), outline=(168, 58, 32), width=4 * s)
    d.text((w - 50 * s, 176 * s), 'K7', font=font('consolab.ttf', 34 * s), fill=(168, 58, 32), anchor='mm')
    put('ssd', scuff(rng, im, 2.1))

    im, d, w, h = blank('pin', (228, 206, 166))
    d.text((w / 2, h / 2 + 2 * s), 'P I N', font=font('consolab.ttf', 54 * s), fill=(150, 44, 28), anchor='mm')
    d.rectangle((5 * s, 5 * s, w - 6 * s, h - 6 * s), outline=(150, 44, 28), width=3 * s)
    put('pin', scuff(rng, im, 2.2))

    im, d, w, h = blank('port', (214, 191, 152))
    d.text((w / 2, h / 2), 'INSERT KEY', font=font('consolab.ttf', 25 * s), fill=(60, 42, 50), anchor='mm')
    put('port', scuff(rng, im, 2.6))

    # Płaszcz baterii: czerwień i błyskawica. Rysunek obiega walec dwa razy.
    im, d, w, h = blank('cell', (158, 34, 26))
    for cy in (h * .25, h * .75):
        bolt = [(.1, -.62), (-.32, .1), (-.04, .1), (-.12, .62), (.32, -.12), (.05, -.12)]
        q = [(w / 2 + py * 74 * s, cy + px * 74 * s) for px, py in bolt]
        d.polygon(q, fill=(250, 214, 142), outline=(98, 24, 18))
    for x in (14 * s, w - 14 * s):
        d.line((x, 0, x, h), fill=(104, 22, 18), width=5 * s)
    put('cell', scuff(rng, im, 1.75))

    im, d, w, h = blank('moth', (32, 44, 66))
    gold = (238, 184, 100)
    for j in (9, 15, 24):
        d.rounded_rectangle((j * s, j * s, w - j * s, h - j * s), 16 * s, outline=gold, width=2 * s)
    moth(d, w / 2, h / 2 - 2 * s, 1.72 * s, gold, 5 * s)
    put('moth', scuff(rng, im, 2.0))

    im, d, w, h = blank('warn', (238, 160, 44))
    for i in range(-6, 12):
        d.polygon([(0, i * 22 * s), (w, (i - 2) * 22 * s), (w, (i - 1.5) * 22 * s), (0, (i + .5) * 22 * s)], fill=(40, 28, 34))
    put('warn', scuff(rng, im, 1.9))

    im, d, w, h = blank('note', (206, 182, 142))
    for i in range(9):
        d.line((7 * s, (12 + i * 9) * s, (w - (8 + 16 * (i % 3))* s), (12 + i * 9) * s), fill=(84, 64, 74), width=3 * s)
    put('note', im)
    small = atlas.resize((SIZE, SIZE), Image.LANCZOS)
    small.save(out)
    small.save(Path(out).with_suffix('.webp'), quality=90, method=6)


if __name__ == '__main__':
    build(sys.argv[1], sys.argv[2])
