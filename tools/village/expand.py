"""Rozbudowa wsi po rozplanowaniu: większa gospoda i sklep oraz pracownia.

    py -3.11 tools/village/expand.py <katalog roboczy> <public/assets/village>

Uruchamia go world.py na końcu swojej pracy. Rośliny i przedmioty losują się według dawnych obrysów
z uklad_bazowy/, więc rozbudowa domu nie przesuwa lasu ani łąk. Dopiero ten skrypt podmienia bryły,
usuwa to, co stoi w nowych obrysach, wyrównuje teren i przelicza wysokości.
"""
import json
import sys
from pathlib import Path

import numpy as np

import pack
from plan import BUILDINGS, EXTRA, FRONT_YAW, HALF, SECTOR, WORLD, world
from terrain import CELL, FINE, LAYERS, axis, box_distance, noise, smooth

CHANGED = ('G', 'S', 'W')
#: Tyle wolnego miejsca zostaje wokół ścian i tyle przed drzwiami.
MARGIN, DOORSTEP = .55, 1.9
PATCH = 8


def height_at(h, x, z):
    a, b = (np.asarray(x) + WORLD) / CELL, (np.asarray(z) + WORLD) / CELL
    i, k = np.clip(np.floor(a).astype(int), 0, h.shape[1] - 2), np.clip(np.floor(b).astype(int), 0, h.shape[0] - 2)
    fx, fz = a - i, b - k
    return (h[k, i] * (1 - fx) + h[k, i + 1] * fx) * (1 - fz) + (h[k + 1, i] * (1 - fx) + h[k + 1, i + 1] * fx) * fz


def outline(work, key):
    """Obrys murów domu w świecie: x0, z0, x1, z1."""
    from world import turn
    b = {**BUILDINGS, **EXTRA}[key]
    m = json.loads((work / 'modele' / f'dom_{key}.json').read_text('utf8'))
    c = world(b['srodek'])
    q = [turn(m['body'][i], m['body'][k], FRONT_YAW[b['front']]) for i in (0, 2) for k in (1, 3)]
    return min(p[0] for p in q) + c[0], min(p[1] for p in q) + c[1], max(p[0] for p in q) + c[0], max(p[1] for p in q) + c[1]


def terrain(work, areas):
    """Płaskie podłoże pod nowymi obrysami i wydeptana ziemia przy pracowni."""
    t = dict(np.load(work / 'teren_baza.npz'))
    old = t['height']
    h = old.astype(float).copy()
    a = axis(CELL)
    x, z = np.meshgrid(a, a)
    levels = {}
    for key, r in areas.items():
        c = world({**BUILDINGS, **EXTRA}[key]['srodek'])
        inside = box_distance(x, z, *r) <= 0
        levels[key] = float(height_at(old, *c)) if key != 'W' else float(np.median(old[inside]))
        h += (levels[key] - h) * (1 - smooth(box_distance(x, z, *r), .9, 4.2))
    t['height'] = h.astype('f4')
    a = axis(FINE)
    x, z = np.meshgrid(a, a)
    n = noise(x.shape, FINE, 2.2, 12, 1)
    w = np.zeros(x.shape)
    for r in areas.values():
        w = np.maximum(w, .75 * (1 - smooth(box_distance(x, z, *r) + .3 * n, .15, .9)))
    # Dojście od drzwi pracowni do ścieżki przy sklepie.
    x0, z0, x1, z1 = areas['W']
    door = np.array([(x0 + x1) / 2, z1])
    from plan import chaikin, segment_distance
    line = chaikin(np.array([door + [0, .2], door + [.1, 3.2], door + [4.5, 5.4], [-21., -26.6]]), 3)
    away = segment_distance(np.stack([x, z], -1), line)
    w = np.maximum(w, 1 - smooth(away + .3 * n, .45, 1.25))
    s = t['splat'].astype(float) / 255
    s *= (1 - w)[..., None]
    s[..., LAYERS.index('path')] += w
    t['splat'] = (s * 255 + .5).clip(0, 255).astype('u1')
    t['path'] = np.minimum(t['path'], np.where(away < 3, away, 99)).astype('f4')
    np.savez(work / 'teren.npz', **t)
    return old, t['height'], levels, away


def rebuild(work, out, areas, old, new, away, plans, before):
    """Usuwa przedmioty i rośliny z nowych obrysów i ścieżki, a reszcie poprawia wysokość."""
    def blocked(x, z, grow=MARGIN):
        hit = np.zeros(np.shape(x), bool)
        for r in areas.values():
            hit |= box_distance(x, z, *r) < grow
        for key in ('W',):
            x0, _, x1, z1 = areas[key]
            hit |= box_distance(x, z, (x0 + x1) / 2 - 2, z1, (x0 + x1) / 2 + 2, z1 + DOORSTEP) <= 0
        return hit

    def trodden(x, z, limit):
        i = np.clip(np.round((np.asarray(x) + WORLD) / FINE).astype(int), 0, away.shape[1] - 1)
        k = np.clip(np.round((np.asarray(z) + WORLD) / FINE).astype(int), 0, away.shape[0] - 1)
        return away[k, i] < limit
    boxes = [p for b in before for p in b['points'] if p['kind'] == 'flowerbox']
    fresh = [p for b in plans if b['id'][-1] in CHANGED for p in b['points'] if p['kind'] == 'flowerbox']
    r = np.random.default_rng(77)
    pots = []
    for a in fresh:
        x, y, z = a['at']
        n = max(2, round(a['width'] / .27))
        c, d = np.cos(np.radians(a['yaw'])), -np.sin(np.radians(a['yaw']))
        for k in range(n):
            t = (k + .5) / n * a['width'] - a['width'] / 2
            pots.append((x + c * t, y - .02, z + d * t, r.uniform(.72, .92), r.random(), r.random(), r.random(), r.random()))
    pots = np.array(pots)
    gone = 0
    for file in sorted((out / 'sektory').glob('obiekty_*.dat')):
        meta, arrays = pack.load(file)
        x0, z0 = meta['x'], meta['z']
        reach = [box_distance(x0 + SECTOR / 2, z0 + SECTOR / 2, *a) for a in areas.values()]
        if min(reach) > SECTOR * .75 + 6:
            continue
        data, models = {}, []
        for name in meta['models']:
            q = arrays[name].reshape(-1, 5).copy()
            keep = ~blocked(q[:, 0], q[:, 2], MARGIN + (.7 if name[:3] in ('bez', 'les', 'mal') or name[:4] in ('brzo', 'dab_', 'lipa') else .1)) & ~trodden(q[:, 0], q[:, 2], 1.5)
            gone += int((~keep).sum())
            q = q[keep]
            if len(q):
                q[:, 1] += height_at(new, q[:, 0], q[:, 2]) - height_at(old, q[:, 0], q[:, 2])
                data[name] = q.astype('f4')
                models.append(name)
        names = list(dict.fromkeys([*meta['plants'], 'pelargonia']))
        plants = []
        for name in names:
            q = arrays[f'{name}.miejsca'].reshape(-1, 4) if name in meta['plants'] else np.zeros((0, 4), 'u2')
            look = arrays[f'{name}.wyglad'].reshape(-1, 4) if name in meta['plants'] else np.zeros((0, 4), 'u1')
            p = np.c_[x0 + q[:, 0] / 65535 * SECTOR, q[:, 1] / 1000 - 10, z0 + q[:, 2] / 65535 * SECTOR, q[:, 3] / 1000]
            if name == 'pelargonia':
                near = np.zeros(len(p), bool)
                for b in boxes:
                    near |= np.hypot(p[:, 0] - b['at'][0], p[:, 2] - b['at'][2]) < 1.1
                own = pots[(pots[:, 0] >= x0) & (pots[:, 0] < x0 + SECTOR) & (pots[:, 2] >= z0) & (pots[:, 2] < z0 + SECTOR)]
                p, look = np.vstack([p[~near], own[:, :4]]), np.vstack([look[~near], np.round(own[:, 4:] * 255).astype('u1')])
            else:
                keep = ~blocked(p[:, 0], p[:, 2], .12) & ~trodden(p[:, 0], p[:, 2], .85)
                p, look = p[keep], look[keep]
                if name != 'grazel':
                    p[:, 1] += height_at(new, p[:, 0], p[:, 2]) - height_at(old, p[:, 0], p[:, 2])
            if len(p) == 0:
                continue
            patch = np.clip((p[:, 0] - x0) // PATCH, 0, 7).astype(int) + 8 * np.clip((p[:, 2] - z0) // PATCH, 0, 7).astype(int)
            order = np.argsort(patch, kind='stable')
            p, look, patch = p[order], look[order], patch[order]
            e = np.empty((len(p), 4), '<u2')
            e[:, 0], e[:, 2] = (np.clip((p[:, k] - o) / SECTOR * 65535, 0, 65535) for k, o in ((0, x0), (2, z0)))
            e[:, 1], e[:, 3] = np.round((p[:, 1] + 10) * 1000), np.round(p[:, 3] * 1000)
            data[f'{name}.miejsca'], data[f'{name}.wyglad'], data[f'{name}.pola'] = e, look, np.searchsorted(patch, np.arange(65)).astype('<u4')
            plants.append(name)
        meta = {k: v for k, v in meta.items() if k != 'arrays'}
        pack.save(file, dict(meta, models=models, plants=plants), data)
    print('usunięte przedmioty', gone)


def main(work, out):
    import world as w
    areas = {key: outline(work, key) for key in CHANGED}
    old, new, levels, away = terrain(work, areas)
    world_file = out / 'swiat.json'
    data = json.loads(world_file.read_text('utf8'))
    before = [b for b in data['budynki'] if b['id'][-1] in CHANGED and b['id'] != 'budynek-A']
    hits = w.Collisions()
    plans = w.house_plans(work / 'modele', {k: {**BUILDINGS, **EXTRA}[k] for k in CHANGED}, lambda k, x, z: levels[k], hits)
    fresh = {p['id']: p for p in plans}
    data['budynki'] = [fresh.pop(b['id'], b) for b in data['budynki']] + list(fresh.values())
    x0, _, x1, z1 = areas['W']
    data['miejsca'] = [m for m in data['miejsca'] if m['id'] != 'miejsce-pracownia']
    data['miejsca'].append(dict(id='miejsce-pracownia', x=round((x0 + x1) / 2, 2), z=round(z1 + 3.2, 2), y=round(float(height_at(new, (x0 + x1) / 2, z1 + 3.2)), 3)))
    rebuild(work, out, areas, old, new, away, plans, before)
    world_file.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), 'utf8')
    c = json.loads((work / 'kolizje.json').read_text('utf8'))
    outside = lambda b: all(box_distance(b['x'], b['z'], *r) > MARGIN + .1 for r in areas.values())
    # Dawne bryły gospody i sklepu leżą wewnątrz nowych obrysów albo tuż przed frontem.
    base = w.Collisions()
    w.house_plans(w.BASE, {k: BUILDINGS[k] for k in ('G', 'S')}, lambda k, x, z: levels[k], base)
    same = {(round(b['x'], 2), round(b['z'], 2)) for b in base.solids + base.floors}
    for kind, own in (('solids', hits.solids), ('floors', hits.floors), ('circles', [])):
        c[kind] = [b for b in c[kind] if outside(b) and (kind == 'circles' or (round(b['x'], 2), round(b['z'], 2)) not in same)] + own
    (work / 'kolizje.json').write_text(json.dumps(c), 'utf8')
    import farm
    farm.apply(work, out, new)
    import island
    island.apply(work, out)
    print('nowe obrysy', {k: tuple(round(float(v), 2) for v in r) for k, r in areas.items()})


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]))
