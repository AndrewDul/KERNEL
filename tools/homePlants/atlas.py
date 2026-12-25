"""Atlas roślin Patcha: liście, łodygi, ziemia i donice. Siatka 4 × 4 pola, jak w atlasie mebli."""
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom

GRID = 4
SIZE = 1024
#: Rysowane dwa razy większe i pomniejszane na końcu.
TILE = SIZE // GRID * 2
NAMES = ['monstera', 'snake', 'fern', 'dracaena', 'ficus', 'sheath', 'stem', 'cane',
         'soil', 'navy', 'cream', 'brass', 'burgundy', 'steel', 'teal', 'wood']
T = {name: index for index, name in enumerate(NAMES)}

rng = np.random.default_rng(7)
V, U = (np.mgrid[0:TILE, 0:TILE] + .5) / TILE


def noise(cells, octaves=4):
    out, power, total = np.zeros((TILE, TILE)), 1., 0.
    for _ in range(octaves):
        grid = rng.random((cells + 3, cells + 3))
        out += power * zoom(grid, TILE / cells, order=3)[:TILE, :TILE]
        total += power
        power *= .5
        cells = min(cells * 2, TILE // 2)
    return out / total


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(text):
    return np.array([int(text[i:i + 2], 16) for i in (0, 2, 4)]) / 255


def blend(a, b, k):
    return a + (b - a) * np.clip(k, 0, 1)[..., None]


def plain(colour):
    return np.ones((TILE, TILE, 1)) * rgb(colour)


def leaf(dark, light, vein, veins, slant=0., width=.01, puff=.5, gloss=.42, edge=None):
    """r to odległość od nerwu głównego, a v biegnie od ogonka do czubka."""
    r = np.abs(U - .5) * 2
    line = (V + slant * r) * veins
    near = np.abs(line - np.round(line)) / veins
    main = 1 - step(.0, .05 + .02 * (1 - V), r)
    side = (1 - step(0, width * (1.35 - r), near)) * step(0, .1, r)
    fine = (1 - step(0, .22, np.abs(((r * 26 + 2 * noise(6)) % 1) - .5))) * .25
    tone = .55 * noise(5) + .25 * noise(22) + .35 * (1 - r) * .4 + .3 * step(0, .5 / veins, near) * .5
    out = blend(plain(dark), plain(light), tone * 1.25 - .15)
    out = blend(out, plain(vein), np.maximum(main * .85, side * .5) + fine * .12)
    out *= (1 - .3 * step(.18, 0, V))[..., None]
    if edge:
        out = blend(out, plain(edge), step(.86, .97, r + .06 * (noise(18) - .5)))
    # Drobne przebarwienia: dom stoi na złomowisku, więc liście nie są jak z katalogu.
    out = blend(out, plain('8a6a35'), step(.70, .80, noise(9)) * step(.6, 1, r) * .5)
    height = puff * step(0, .45 / veins, near) - main * .5 - side * .35 + .12 * noise(40)
    return out, height, np.clip(gloss + .16 * (noise(14) - .5) + .1 * side, .2, 1), 0., 1.


def snake():
    r = np.abs(U - .5) * 2
    wave = np.sin((V * 13 + 1.6 * noise(5) + .5 * noise(20) + .4 * r) * 2 * np.pi)
    out = blend(plain('1c4a35'), plain('6f9a63'), step(-.1, .75, wave) * .8 + .25 * noise(30))
    streak = zoom(rng.random((3, 90)), (TILE / 3, TILE / 90), order=1)[:TILE, :TILE]
    out *= (.86 + .28 * streak)[..., None]
    out = blend(out, plain('d9c878'), step(.70, .78, r + .05 * (noise(16) - .5)))
    out *= (1 - .35 * step(.16, 0, V))[..., None]
    return out, .25 * streak + .1 * noise(24), np.full_like(U, .46), 0., 1.


def dracaena():
    r = np.abs(U - .5) * 2
    streak = zoom(rng.random((2, 60)), (TILE / 2, TILE / 60), order=1)[:TILE, :TILE]
    out = blend(plain('1f5a3a'), plain('5d9a4e'), .7 * streak + .4 * (1 - r) - .1)
    out = blend(out, plain('b8d080'), (1 - step(0, .1, r)) * .7)
    out = blend(out, plain('8a2f4d'), step(.68, .84, r + .05 * (noise(14) - .5)))
    out = blend(out, plain('7a5a33'), step(.94, 1, V))
    out *= (1 - .35 * step(.2, 0, V))[..., None]
    return out, .3 * streak + .4 * r, np.full_like(U, .44), 0., 1.


def stem(dark, light, ring=0):
    streak = zoom(rng.random((4, 70)), (TILE / 4, TILE / 70), order=1)[:TILE, :TILE]
    out = blend(plain(dark), plain(light), .6 * streak + .5 * noise(8) - .05)
    height = .35 * streak + .15 * noise(30)
    if ring:
        line = V * ring + .12 * noise(6)
        gap = np.abs(line - np.round(line))
        out *= (1 - .45 * (1 - step(0, .16, gap)))[..., None]
        height += .7 * step(0, .2, gap)
    return out, height, np.full_like(U, .72 if ring else .5), 0., 1.


def soil():
    grain, big = noise(70, 2), noise(18, 3)
    height = .8 * grain + .7 * big
    out = blend(plain('1b120e'), plain('4d3526'), height - .35)
    chip = step(.80, .84, noise(44, 1))
    out = blend(out, plain('8d8375'), chip * .75)
    return out, height * 1.6 + chip * .6, np.full_like(U, .95), 0., .55 + .45 * step(.35, .7, big)


def enamel(colour, light, wear=.63, under='6b3d25', gloss=.36):
    """Emalia odpryskuje do rdzy, jak na meblach i urządzeniach."""
    n = .6 * noise(7, 5) + .4 * noise(28, 3)
    out = blend(plain(colour), plain(light), .75 * noise(5) + .3 * noise(40, 2) - .15)
    chip = step(wear, wear + .015, n)
    halo = step(wear - .035, wear, n) * (1 - chip)
    out = blend(out, plain('17120f'), halo * .45)
    rust = blend(plain(under), plain('a1602f'), noise(50, 2))
    out = blend(out, rust, chip)
    drip = zoom(rng.random((2, 36)), (TILE / 2, TILE / 36), order=1)[:TILE, :TILE]
    out *= (1 - .22 * step(.55, 1, drip) * V - .2 * step(.8, 1, V))[..., None]
    rough = blend1(gloss + .2 * noise(20), .85, chip)
    return out, -.8 * chip + .08 * noise(60, 2), rough, 0., 1 - .25 * halo


def blend1(a, b, k):
    return a + (b - a) * k


def metal(dark, light, rough):
    lines = zoom(rng.random((160, 3)), (TILE / 160, TILE / 3), order=1)[:TILE, :TILE]
    stain = step(.52, .72, noise(8, 5))
    out = blend(plain(dark), plain(light), .55 * lines + .6 * noise(6) - .1)
    out = blend(out, plain('3a2a1c'), stain * .65)
    return out, .2 * lines - .15 * stain, np.clip(rough + .3 * stain + .12 * lines, 0, 1), .92 - .5 * stain, 1.


def wood():
    grain = np.sin((U * 9 + 1.7 * noise(3) + .25 * V) * 2 * np.pi) * .5 + .5
    fine = zoom(rng.random((5, 150)), (TILE / 5, TILE / 150), order=1)[:TILE, :TILE]
    out = blend(plain('2b140c'), plain('7d4325'), .55 * grain + .5 * fine - .1)
    return out, .3 * grain + .3 * fine, .5 + .2 * fine, 0., 1.


def tiles():
    return [
        leaf('123f2b', '3f8a4c', 'a9cf86', 7, .0, .011, .7),
        snake(),
        leaf('235a2c', '7db653', 'c0dc86', 9, -.25, .012, .4, .58),
        dracaena(),
        leaf('17452f', '43855a', 'c7607a', 13, -.12, .006, .18, .36, edge='5d2440'),
        leaf('6b1f34', 'c2485c', 'e2919a', 5, 0, .01, .3, .4),
        stem('3a6b35', '86ad58'),
        stem('4a3427', '9a7a58', 9),
        soil(),
        enamel('16263f', '2b4a70'),
        enamel('b9ab8c', 'e4d8ba', .66),
        metal('7a5320', 'd6a04a', .3),
        enamel('4d1524', '86283a'),
        metal('2b2f37', '6a717c', .42),
        enamel('0f4a4d', '2a7f7c'),
        wood(),
    ]


def build(sizes):
    """Zwraca {rozmiar: (kolor, ORM, normalne)}."""
    side = TILE * GRID
    colour, orm, normal = (np.zeros((side, side, 3)) for _ in range(3))
    for index, (base, height, rough, metallic, ao) in enumerate(tiles()):
        if index <= T['stem']:
            # W domu jest półmrok, więc liście muszą być jaśniejsze niż na zdjęciach.
            base = np.clip(base, 0, 1) ** .74 * 1.1
        place = np.s_[index // GRID * TILE:(index // GRID + 1) * TILE, index % GRID * TILE:(index % GRID + 1) * TILE]
        colour[place] = base
        cavity = np.clip(1 + .5 * (height - gaussian_filter(height, 7)), .55, 1)
        orm[place] = np.stack(np.broadcast_arrays(ao * cavity, rough, metallic), -1)
        soft = gaussian_filter(height, 1.1)
        dy, dx = np.gradient(soft)
        n = np.stack([-dx * 9, dy * 9, np.ones_like(dx)], -1)
        normal[place] = n / np.linalg.norm(n, axis=-1, keepdims=True) * .5 + .5
    image = [Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8')) for a in (colour, orm, normal)]
    return {size: [im.resize((size, size), Image.LANCZOS) for im in image] for size in sizes}
