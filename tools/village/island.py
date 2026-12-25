"""Wyspa na jeziorze: piaszczysty brzeg, trawa, dwie palmy i skała. Dostawia ją expand.py po farm.py.

Te same liczby ma ISLAND w src/game/village/life/boatRules.ts.
"""
import json

import numpy as np

import pack
from plan import HALF, SECTOR, WATER, WORLD
from terrain import CELL, FINE, LAYERS, axis, noise, smooth

#: Środek i promienie linii wody.
X, Z, RX, RZ = 114., 48., 13., 9.5
#: model, x, z, obrót, skala, promień kolizji
THINGS = [('palma_0', -5.6, .4, 200., 1., 0), ('palma_1', .4, -4., 75., 1., 0), ('glaz_3', 5., -1.2, 35., 1.75, 0), ('glaz_0', 6.9, 1.2, 120., 1.1, 0),
          ('glaz_1', -2.4, 4.6, 10., 1., 0), ('glaz_2', -6.9, 2.6, 60., 1., 0), ('kamyki_0', 1.2, 4.9, 0., 1., 0), ('kamyki_0', -7.6, -2.2, 80., 1., 0)]
#: Kępy na suchym środku: gatunek, liczba, skala.
TUFTS = (('trawa', 620, (.8, 1.3)), ('trawa_wysoka', 46, (.6, 1.)), ('stokrotka', 26, (.8, 1.2)), ('dzwonek', 14, (.8, 1.1)), ('swiatlowod', 12, (.8, 1.2)))
PATCH = 8
LAST = 4


def inside(x, z, seed_noise=0.):
    """Od 1 w środku do 0 na linii wody i dalej w minus."""
    return 1 - np.hypot((x - X) / RX, (z - Z) / RZ) + seed_noise


def ground(work):
    """Podnosi dno i maluje piasek oraz trawę. Reszta świata się nie zmienia."""
    file = work / 'teren.npz'
    t = dict(np.load(file))
    a = axis(CELL)
    x, z = np.meshgrid(a, a)
    d = inside(x, z, .055 * noise(x.shape, CELL, 6, 91, 1.2)) * RZ
    top = np.where(d > 0, WATER + .24 * d - .0095 * d ** 2, WATER + .34 * d)
    h = t['height']
    t['height'] = np.where(d > -11, np.maximum(h, top), h).astype('f4')
    a = axis(FINE)
    x, z = np.meshgrid(a, a)
    n = noise(x.shape, FINE, 3, 92, 1.1)
    d = inside(x, z) * RZ
    near = d > -11.5
    s = t['splat'].astype(float) / 255
    grass = smooth(d + 1.1 * n, 3.1, 5.2)[..., None]
    own = np.zeros(s.shape)
    own[..., LAYERS.index('sand')] = 1
    lawn = np.zeros(8)
    lawn[LAYERS.index('grass')], lawn[LAYERS.index('meadow')] = .55, .45
    own = own * (1 - grass) + lawn * grass
    s[near] = own[near]
    t['splat'] = (s * 255 + .5).clip(0, 255).astype('u1')
    np.savez(file, **t)
    return t['height']


def apply(work, out):
    from expand import height_at
    from world import Collisions
    h = ground(work)
    folder = work / 'modele'
    info = {n: json.loads((folder / f'{n}.json').read_text('utf8')) for n in {p[0] for p in THINGS}}
    hits = Collisions()
    models, taken = {}, []
    for name, dx, dz, yaw, scale, _ in THINGS:
        px, pz = X + dx, Z + dz
        y = float(height_at(h, px, pz))
        m = info[name]
        hits.add(dict(solids=[dict(b, x=b['x'] * scale, z=b['z'] * scale, hx=b['hx'] * scale, hz=b['hz'] * scale) for b in m['solids']]), px, y, pz, yaw)
        r = m.get('trunk', 0) * scale
        if r > .3 and not m.get('small'):
            hits.circles.append(dict(x=px, z=pz, r=r, top=y + m['height'] * scale))
        taken.append((px, pz, max(r, .35)))
        models.setdefault(name, []).append((px, y, pz, np.radians(yaw), scale))
    r = np.random.default_rng(93)
    x0, z0 = int((X + HALF) // SECTOR) * SECTOR - HALF, int((Z + HALF) // SECTOR) * SECTOR - HALF
    data, plants = {n: np.array(v, 'f4') for n, v in models.items()}, []
    for name, count, scale in TUFTS:
        a, d = r.uniform(0, 2 * np.pi, count), np.sqrt(r.random(count)) * .66
        x, z = X + np.cos(a) * d * RX, Z + np.sin(a) * d * RZ
        keep = np.all([np.hypot(x - px, z - pz) > q for px, pz, q in taken], axis=0)
        x, z = x[keep], z[keep]
        p = np.c_[x, height_at(h, x, z), z, r.uniform(*scale, len(x))]
        patch = np.clip((x - x0) // PATCH, 0, 7).astype(int) + 8 * np.clip((z - z0) // PATCH, 0, 7).astype(int)
        order = np.argsort(patch, kind='stable')
        p, patch = p[order], patch[order]
        e = np.empty((len(p), 4), '<u2')
        e[:, 0], e[:, 2] = (p[:, 0] - x0) / SECTOR * 65535, (p[:, 2] - z0) / SECTOR * 65535
        e[:, 1], e[:, 3] = np.round((p[:, 1] + 10) * 1000), np.round(p[:, 3] * 1000)
        data[f'{name}.miejsca'], data[f'{name}.wyglad'] = e, (r.random((len(p), 4)) * 255).astype('u1')
        data[f'{name}.pola'] = np.searchsorted(patch, np.arange(65)).astype('<u4')
        plants.append(name)
    c, k = int((X + HALF) // SECTOR), int((Z + HALF) // SECTOR)
    pack.save(out / 'sektory' / f'obiekty_{c}_{k}.dat', dict(id=f'{c}_{k}', x=x0, z=z0, models=list(models), plants=plants), data)
    # Dalsza woda za granicą żeglugi nie ma przedmiotów, ale gra czyta plik każdego sektora.
    for c in range(-1, LAST + 1):
        for k in range(-1, LAST + 1):
            if LAST in (c, k):
                pack.save(out / 'sektory' / f'obiekty_{c}_{k}.dat', dict(id=f'{c}_{k}', x=c * SECTOR - HALF, z=k * SECTOR - HALF, models=[], plants=[]), {})
    file = out / 'swiat.json'
    world = json.loads(file.read_text('utf8'))
    for name, m in info.items():
        world['modele'].setdefault(name, dict(radius=round(float(m.get('radius', 1.)), 2), height=m.get('height', 1.4), **({'small': True} if m.get('small') else {})))
    world['miejsca'] = [p for p in world['miejsca'] if p['id'] != 'miejsce-wyspa']
    world['miejsca'].append(dict(id='miejsce-wyspa', x=X, z=Z, y=round(float(height_at(h, X, Z)), 3)))
    file.write_text(json.dumps(world, ensure_ascii=False, separators=(',', ':')), 'utf8')
    file = work / 'kolizje.json'
    c = json.loads(file.read_text('utf8'))
    c['solids'] += hits.solids
    c['circles'] += hits.circles
    file.write_text(json.dumps(c), 'utf8')
    print('wyspa', round(float(height_at(h, X, Z)), 2), 'm nad zerem, przedmioty', len(THINGS))
