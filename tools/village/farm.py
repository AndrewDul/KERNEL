"""Obejście dla zwierząt: zagroda konia, kurnik, buda i poidła. Dostawia je expand.py po rozbudowie domów.

Miejsca zwierząt w grze opisuje src/game/village/animals/habitats.ts i korzysta z tych samych liczb.
"""
import json

import numpy as np

import pack
from expand import height_at
from plan import SECTOR
from terrain import box_distance

#: Zagroda na zachód od stodoły C: x0, z0, x1, z1.
PADDOCK = (33.4, 9., 45.4, 27.)
#: Przęsła na północnym boku są niskie. Tam Pix może przeskoczyć płot.
LOW = (2, 3)
OLD_NEST = (12., 3.)
PLACES = [
    ('kurnik', 52.5, 33.2, 0., 1.), ('buda', 62.2, 32.2, 90., 1.), ('poidlo', 36.2, 12., 90., 1.), ('poidlo', -46.5, 66., 25., 1.), ('plot_listwa', 48.6, 33.4, 0., 1.),
    ('podest', 57.5, -15.5, 0., 1.),
    # Dawne gniazdo stało w koronie wierzby, więc bociana nie było widać.
    ('gniazdo', -3.5, -19., 0., 1.),
]


def pieces():
    """Płot zagrody z przęseł po około dwa metry i sprzęty."""
    x0, z0, x1, z1 = PADDOCK
    out = []
    for (ax, az), (bx, bz), side in (((x0, z0), (x1, z0), 'n'), ((x1, z0), (x1, z1), 'e'), ((x1, z1), (x0, z1), 's'), ((x0, z1), (x0, z0), 'w')):
        L = np.hypot(bx - ax, bz - az)
        n = round(L / 2)
        d = np.array([bx - ax, bz - az]) / L
        for k in range(n):
            p = np.array([ax, az]) + d * (k + .5) * L / n
            low = side == 'n' and k in LOW
            out.append(('plot_niski' if low else 'plot_zerdzie', float(p[0]), float(p[1]), float(np.degrees(np.arctan2(-d[1], d[0]))), L / n / 2))
    return out + PLACES


def apply(work, out, height):
    """Usuwa rośliny i drobiazgi spod nowych rzeczy, dopisuje je do sektorów i do kolizji."""
    from world import Collisions
    items = pieces()
    info = {name: json.loads((work / 'modele' / f'{name}.json').read_text('utf8')) for name in {p[0] for p in items}}
    hits = Collisions()
    boxes = []
    for name, x, z, yaw, scale in items:
        y = float(height_at(height, x, z))
        before = len(hits.solids)
        hits.add(dict(solids=[dict(b, x=b['x'] * scale, z=b['z'] * scale, hx=b['hx'] * scale, hz=b['hz'] * scale) for b in info[name]['solids']]), x, y, z, yaw)
        boxes += hits.solids[before:]

    def away(x, z):
        """Odległość do najbliższej dostawionej bryły."""
        best = np.full(np.shape(x), 99.)
        for b in boxes:
            a = np.radians(b['yaw'])
            dx, dz = np.asarray(x) - b['x'], np.asarray(z) - b['z']
            u, v = np.abs(dx * np.cos(a) - dz * np.sin(a)) - b['hx'], np.abs(dx * np.sin(a) + dz * np.cos(a)) - b['hz']
            best = np.minimum(best, np.hypot(np.maximum(u, 0), np.maximum(v, 0)))
        return best

    def inside(x, z):
        return box_distance(x, z, *PADDOCK) <= .4
    gone = 0
    for file in sorted((out / 'sektory').glob('obiekty_*.dat')):
        meta, arrays = pack.load(file)
        x0, z0 = meta['x'], meta['z']
        own = [p for p in items if x0 <= p[1] < x0 + SECTOR and z0 <= p[2] < z0 + SECTOR]
        if not own and 'gniazdo' not in meta['models']:
            continue
        data, models = {}, []
        for name in meta['models']:
            q = arrays[name].reshape(-1, 5)
            keep = (away(q[:, 0], q[:, 2]) > .8) & ~inside(q[:, 0], q[:, 2]) & (name != 'gniazdo')
            gone += int((~keep).sum())
            if keep.any():
                data[name] = q[keep].astype('f4')
                models.append(name)
        for name in dict.fromkeys(p[0] for p in own):
            fresh = np.array([(x, height_at(height, x, z), z, np.radians(yaw), scale) for n, x, z, yaw, scale in own if n == name], 'f4')
            data[name] = np.vstack([data[name], fresh]) if name in data else fresh
            if name not in models:
                models.append(name)
        for name in meta['plants']:
            q = arrays[f'{name}.miejsca'].reshape(-1, 4)
            look = arrays[f'{name}.wyglad'].reshape(-1, 4)
            start = arrays[f'{name}.pola'].astype(int)
            x, z = x0 + q[:, 0] / 65535 * SECTOR, z0 + q[:, 2] / 65535 * SECTOR
            keep = away(x, z) > .12
            patch = np.repeat(np.arange(64), np.diff(start))
            data[f'{name}.miejsca'], data[f'{name}.wyglad'] = q[keep], look[keep]
            data[f'{name}.pola'] = np.searchsorted(patch[keep], np.arange(65)).astype('<u4')
        pack.save(file, dict({k: v for k, v in meta.items() if k != 'arrays'}, models=models), data)
    file = out / 'swiat.json'
    world = json.loads(file.read_text('utf8'))
    for name, m in info.items():
        size = max([1.] + [np.hypot(b['x'], b['z']) + np.hypot(b['hx'], b['hz']) for b in m['solids']])
        world['modele'].setdefault(name, dict(radius=round(float(size), 2), height=m.get('height', 1.4)))
    world['zagroda'] = [round(v, 2) for v in PADDOCK]
    file.write_text(json.dumps(world, ensure_ascii=False, separators=(',', ':')), 'utf8')
    c = json.loads((work / 'kolizje.json').read_text('utf8'))
    for kind in ('solids', 'circles'):
        c[kind] = [b for b in c[kind] if away(b['x'], b['z']) > .5 and not inside(b['x'], b['z'])]
    old = lambda b: np.hypot(b['x'] - OLD_NEST[0], b['z'] - OLD_NEST[1]) < .3
    c['solids'] = [b for b in c['solids'] if not old(b)] + hits.solids
    (work / 'kolizje.json').write_text(json.dumps(c), 'utf8')
    habitats(work, out)
    print('obejście', len(items), 'usunięte przedmioty', gone)


#: Łąki, na których siadają motyle i pszczoły: x, z, promień i liczba wybranych kwiatów.
MEADOWS = dict(lipa=(-24., -13., 9., 26), start=(-63., 50., 10., 26), ule=(-28., 46., 8., 30), srodek=(-18., 23., 7., 20), pomost=(55., -2., 9., 24))
FLOWERS = dict(mak=.6, chaber=.6, stokrotka=.4, jaskier=.36, dzwonek=.6)


def habitats(work, out):
    """Prawdziwe kwiaty i pnie do odwiedzania. Gra nie szuka ich sama, bo leżą w plikach sektorów."""
    found = {name: [] for name in MEADOWS}
    for file in sorted((out / 'sektory').glob('obiekty_*.dat')):
        meta, arrays = pack.load(file)
        for plant in set(meta['plants']) & set(FLOWERS):
            q = arrays[f'{plant}.miejsca'].reshape(-1, 4).astype(float)
            look = arrays[f'{plant}.wyglad'].reshape(-1, 4)[:, 2] / 255
            x, y, z, scale = meta['x'] + q[:, 0] / 65535 * SECTOR, q[:, 1] / 1000 - 10, meta['z'] + q[:, 2] / 65535 * SECTOR, q[:, 3] / 1000
            top = y + FLOWERS[plant] * scale * (.72 + .56 * look)
            for name, (cx, cz, r, _) in MEADOWS.items():
                near = np.hypot(x - cx, z - cz) < r
                found[name] += np.c_[x, top, z][near].tolist()
    r = np.random.default_rng(15)
    flowers = {}
    for name, (*_, n) in MEADOWS.items():
        spots = np.array(sorted(found[name]))
        flowers[name] = spots[np.sort(r.choice(len(spots), min(n, len(spots)), replace=False))].round(2).tolist()
    circles = json.loads((work / 'kolizje.json').read_text('utf8'))['circles']
    trees = [[round(c['x'], 2), round(c['z'], 2), round(c['r'], 3), round(c['top'], 2)] for c in circles if .3 < c['r'] < 1.1 and c['top'] > 6]
    (out / 'siedliska.json').write_text(json.dumps(dict(kwiaty=flowers, drzewa=trees), separators=(',', ':')), 'utf8')
    print('siedliska', {k: len(v) for k, v in flowers.items()}, 'drzewa', len(trees))


if __name__ == '__main__':
    import sys
    from pathlib import Path
    habitats(Path(sys.argv[1]), Path(sys.argv[2]))
