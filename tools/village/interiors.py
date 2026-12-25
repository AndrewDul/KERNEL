"""Wnętrza gospody, sklepu i pracowni: układ mebli, kolizje, punkty podejścia i ruchome części.

    py -3.11 tools/village/interiors.py <katalog roboczy>/modele <public/assets/village> [G S W rekwizyty]

Układ jest w osiach domu (przód z drzwiami w stronę +Z, podłoga na Y = 0). Z jednego opisu powstają modele,
kolizje i `wnetrza.json`, który czyta gra i testy.
"""
import gzip
import json
import sys
from pathlib import Path

import numpy as np

import furniture as f
import gear
from furniture import *
from mesh import *
from mesh import build_ambient

#: Odległość krawędzi blatu od środka postaci stojącej przy nim (klipy karczmarza stawiają kufel na 0,69 m).
WORK = .69


def seat(m, table, k, x, z, yaw, edge, chair_name, table_yaw=0):
    """Krzesło przy stole i wszystkie jego punkty: dosunięte, odsunięte, dojście i miejsce na naczynia."""
    a = np.radians(yaw)
    d = np.array([np.sin(a), np.cos(a)])
    at = lambda r, s=0: (x - d[0] * r + d[1] * s, 0, z - d[1] * r - d[0] * s)
    with m.at(at(.17)):
        chair(m, chair_name, yaw)
        m.solid((0, .5, 0), (.5, 1, .54), yaw=yaw, tag='chair')
    m.anchor('seat', at(.17), yaw, id=f'{table}/{k}', table=table, chair=chair_name, place=[round(float(x + d[0] * .24), 3), round(float(z + d[1] * .24), 3)],
             side=[round(float(d[1]), 4), round(float(-d[0]), 4)])


def round_table(m, name, x, z, yaws, r=.62):
    with m.at((x, 0, z)):
        table_round(m, r)
    m.anchor('table', (x, .94, z), id=name, size=[2 * r, 2 * r], round=True)
    for k, yaw in enumerate(yaws):
        a = np.radians(yaw)
        seat(m, name, k, x - np.sin(a) * r, z - np.cos(a) * r, yaw, r, f'krzeslo_{name}_{k}')


def rect_table(m, name, x, z, w, d, slots):
    """`slots`: (przesunięcie wzdłuż stołu, strona ±1)."""
    with m.at((x, 0, z)):
        table_rect(m, w, d)
    m.anchor('table', (x, .94, z), id=name, size=[w, d], round=False)
    for k, (u, s) in enumerate(slots):
        seat(m, name, k, x + u, z + s * d / 2, 180 if s > 0 else 0, d / 2, f'krzeslo_{name}_{k}')


def use(m, name, o, yaw, **data):
    """Miejsce, w którym staje postać, i kierunek patrzenia."""
    m.anchor('use', o, yaw, id=name, **data)


def inn(level):
    m = Model('wnetrze_G', level)
    x0, x1, z0, z1 = -9.24, 12.24, -11.94, 2.74
    cut, mid, cellar = 3.9, -4.9, 9.1
    with m.on('stale'):
        # Lada i zaplecze barowe.
        with m.at((1.15, 0, -8.76)):
            counter(m, 5.3)
        for x in (-.9, .1, 1.1):
            with m.at((x, 0, -7.88)):
                stool(m, 'stale')
                m.solid((0, .4, 0), (.42, .8, .42), tag='stool')
        with m.at((1.35, 0, z0 + .3)):
            low_cabinet(m, 4.9, .6, doors=7)
            with m.at((1.55, .94, .0)):
                espresso(m)
            with m.at((-.1, 0, 0)):
                sink(m)
            for k, y in enumerate((1.5, 1.98)):
                with m.at((-1.62, 0, -.3)):
                    wall_shelf(m, 1.5, y, .26, seed=k)
            with m.at((.95, 0, -.3)):
                wall_shelf(m, 1.3, 1.6, .26, seed=5)
                wall_shelf(m, 1.3, 2.05, .26, seed=6)
            for k in range(4):
                gear.mug(m, (-1.0 + k * .19, .94, -.06))
        for k, x in enumerate((-1.75, -2.6)):
            with m.at((x, 0, z0 + .5)):
                barrel_tap(m, f'kurek_{k}')
        m.anchor('spout', (-1.75, .33, z0 + 1.05), id='kran')
        # Kominek, zegar, tablica, telewizor.
        with m.at((-6.4, 0, z0 + 1.0)):
            fireplace(m, 'ogien')
        m.anchor('fire', (-6.4, .5, z0 + 1.1), 0, id='kominek')
        with m.at((-4.1, 1.95, z0 + .01)):
            clock(m, 'wskazowka_h', 'wskazowka_m')
        with m.at((-8.55, 1.6, z0 + .01)):
            notice_board(m)
        with m.at((-3.9, 0, z0 + .3)):
            low_cabinet(m, 1.1, .5, .8, 2)
            with m.at((0, .8, 0)):
                radio(m, 'pokretlo')
        with m.at((cut - .42, 0, -4.35), (0, -90, 0)):
            television(m, 'ekran')
        # Stoły.
        round_table(m, 'okno', -6.0, -.35, [0, 90, 180, 270])
        rect_table(m, 'dlugi', -6.6, -4.75, 1.9, .96, [(-.48, -1), (.48, -1), (-.48, 1), (.48, 1)])
        round_table(m, 'srodek', -1.9, -4.7, [30, 150, 270])
        round_table(m, 'dwojka', .3, -1.2, [90, 270], .54)
        with m.at((-6.45, 0, -8.5)):
            chess_table(m)
            seat(m, 'szachy', 0, -.53, 0, 90, .53, 'krzeslo_szachy_0')
            m.anchor('table', (0, CHESS['y'], 0), id='szachy', size=[1.06, 1.06], round=False)
            use(m, 'szachy-przeciwnik', (1.5, 0, 0), 270)
        # Sala gier.
        with m.at((7.45, 0, -1.1)):
            rug(m, 4.6, 3.5, (.3, .16, .12))
            pool_table(m)
            m.anchor('pool', (0, POOL['y'], 0), id='bilard', size=[POOL['w'], POOL['d']])
        with m.at((5.0, 0, mid + .1)):
            cue_rack(m, 4)
        with m.at((11.0, 1.55, mid + .1)):
            dartboard(m)
            m.anchor('board', (0, 0, .062), id='tarcza', scale=DART_SCALE)
        m.box((11.0, .006, mid + 2.62), (1.1, .012, .07), GLOW, .002, tint=np.array(AMBER) * .6)
        use(m, 'rzutki', (11.0, 0, mid + 3.05), 180)
        with m.at((x1 - .22, 0, 1.2), (0, -90, 0)):
            shelf_unit(m, 1.5, 1.2, .4, 3)
        # Kuchnia.
        with m.at((6.4, 0, z0 + .4)):
            stove(m, 'drzwiczki')
            pot(m, (-.4, .957, .02)), pot(m, (.3, .957, .02), .11, .11, IRON)
        with m.at((7.95, 0, z0 + .36)):
            fridge(m, 'lodowka')
        with m.at((5.0, 0, z0 + .32)):
            low_cabinet(m, 1.1, .6, doors=2)
        with m.at((6.4, 0, -7.4)):
            low_cabinet(m, 1.9, .8, doors=3)
            for k in range(3):
                gear.plate(m, (-.6, .94 + k * .014, 0))
            crate(m, (.55, .94, 0), (.44, .2, .34))
        # Zaplecze.
        with m.at((10.7, 0, z0 + .26)):
            y = shelf_unit(m, 2.4, 1.9, .46, 4)
            for i, yy in enumerate(y[:3]):
                crate(m, (-.75, yy, 0), (.5, .28, .36)), crate(m, (.1, yy, 0), (.5, .28, .36), LIGHT_)
                for k in range(3):
                    bottle(m, (.62 + k * .15, yy, 0), k + i)
        for z in (-7.6, -6.6):
            with m.at((x1 - .5, 0, z), (0, -90, 0)):
                barrel_tap(m, 'stale')
        crate(m, (9.7, 0, -5.4)), crate(m, (9.7, .42, -5.4), (.52, .34, .4), LIGHT_)
        m.solid((9.7, .4, -5.4), (.6, .8, .44), tag='crate')
        # Dywan przy kominku.
        with m.at((-6.45, 0, -8.55)):
            rug(m, 3.2, 3.0)
    # Stanowiska karczmarza.
    back = z0 + .6
    use(m, 'lada', (1.15, 0, -9.16 - WORK), 0)
    use(m, 'lada-gosc', (2.35, 0, -8.36 + 1.02), 180)
    use(m, 'ekspres', (2.76, 0, back + WORK), 180)
    use(m, 'zlew', (1.25, 0, back + WORK), 180)
    use(m, 'polka', (-.15, 0, back + WORK), 180)
    use(m, 'beczka', (-1.75, 0, z0 + 1.05 + .75), 180)
    use(m, 'piec', (6.1, 0, z0 + .77 + WORK), 180)
    use(m, 'lodowka', (7.85, 0, z0 + .72 + .95), 180)
    use(m, 'skrzynie', (10.2, 0, z0 + .5 + 1.1), 180)
    use(m, 'odpoczynek', (3.0, 0, -9.16 - WORK), 0)
    use(m, 'radio', (-3.9, 0, z0 + 1.45), 180)
    use(m, 'telewizor', (cut - 2.6, 0, -4.3), 90)
    use(m, 'zegar', (-4.1, 0, z0 + 1.5), 180)
    use(m, 'kominek', (-4.9, 0, z0 + 2.3), 235)
    use(m, 'bilard', (7.45, 0, 1.2), 180)
    return m


def shop(level):
    m = Model('wnetrze_S', level)
    x0, x1, z0, z1, k = -5.84, 5.84, -7.94, 2.74, -5.19
    with m.on('stale'):
        with m.at((-2.2, 0, -2.52)):
            counter(m, 5.4)
            gear.terminal(m, (1.9, .94, -.05)), gear.till(m, (1.1, .94, -.05)), gear.scale(m, (-1.9, .94, 0))
            m.box((-.4, .946, .02), (1.0, .012, .5), FABRIC, .004, tint=(.16, .42, .34))
        m.anchor('mat', (-2.6, .955, -2.5), id='mata')
        for x, n in ((-4.55, 0), (1.35, 1)):
            with m.at((x, 0, k + .31)):
                y = shelf_unit(m, 2.2, 2.05, .4, 4)
                gear.stock(m, y, 2.0, n)
        with m.at((-2.05, 0, k + .32)):
            gear.drawers(m, 2.6, ['szuflada_a', 'szuflada_b', 'szuflada_c', 'szuflada_d'])
        # Kamera patrzy od strony +X i +Z, więc przeszklone fronty stoją przy ścianach naprzeciw niej.
        with m.at((x0 + .34, 0, -.35), (0, 90, 0)):
            gear.vitrine(m, 2.5, ['gablota_l', 'gablota_p'])
        with m.at((-3.9, 0, 1.95)):
            gear.mannequin(m, 0)
        with m.at((x1 - .3, 0, .1), (0, -90, 0)):
            gear.limb_rack(m, 2.4)
        with m.at((x1 - .42, 0, -2.75), (0, -90, 0)):
            gear.test_bench(m)
        with m.at((3.75, 0, 2.3), (0, 180, 0)):
            gear.rod_stand(m)
        with m.at((-1.0, 0, z0 + .26)):
            y = shelf_unit(m, 3.0, 1.95, .46, 4)
            for i, yy in enumerate(y[:3]):
                for q in range(4):
                    crate(m, (-1.1 + q * .72, yy, 0), (.52, .3, .36), (OAK_, LIGHT_)[(q + i) % 2])
        for x, z, s in ((-4.9, z0 + .5, 1.), (-4.2, z0 + .45, .8), (3.0, z0 + .45, 1.)):
            crate(m, (x, 0, z), (.66 * s, .5 * s, .5 * s))
            m.solid((x, .3, z), (.66 * s, .6, .5 * s), tag='crate')
        crate(m, (-4.9, .52, z0 + .5), (.5, .34, .4), LIGHT_)
        with m.at((-.2, 0, .85)):
            rug(m, 3.4, 2.2, (.16, .36, .38))
    use(m, 'lada', (-2.2, 0, -2.92 - WORK), 0)
    use(m, 'lada-gosc', (-2.2, 0, -2.12 + 1.0), 180)
    use(m, 'szuflady', (-2.05, 0, k + .6 + .72), 180)
    use(m, 'polka', (-4.4, 0, k + .52 + .72), 180)
    use(m, 'terminal', (-.3, 0, -2.92 - WORK), 0)
    use(m, 'test', (x1 - .85 - .95, 0, -2.75), 90)
    use(m, 'gablota', (x0 + .7 + .95, 0, -.35), 270)
    use(m, 'wedki', (3.4, 0, .75), 20)
    use(m, 'konczyny', (x1 - .62 - 1.0, 0, .1), 90)
    use(m, 'zaplecze', (.6, 0, z0 + 1.5), 180)
    return m


def workshop(level):
    m = Model('wnetrze_W', level)
    x0, x1, z0, z1 = -5.64, 5.64, -6.94, 2.74
    with m.on('stale'):
        gear.floor_channels(m, x0, x1, z0, z1)
        for i, (x, kind) in enumerate(((-3.55, 'glowy'), (-1.95, 'tulowie'), (-.35, 'ramiona'), (1.25, 'nogi'))):
            with m.at((x, 0, z0 + .32)):
                gear.part_rack(m, kind)
                m.anchor('rack', (0, 1.0, .1), id=kind)
        with m.at((x0 + .42, 0, -4.7), (0, 90, 0)):
            gear.design_desk(m, 'ekran_projekt')
        with m.at((x0 + .55, 0, -2.0), (0, 90, 0)):
            gear.printer(m, 'glowica', 'belka', 'stol')
        with m.at((x0 + .12, 0, 1.0), (0, 90, 0)):
            gear.mirror(m, 'lustro')
        with m.at((3.75, 0, z0 + .92)):
            gear.paint_booth(m, 'dysza')
        with m.at((-5.0, 0, z0 + .24)):
            gear.switchboard(m)
        with m.at((x1 - .42, 0, -1.6), (0, -90, 0)):
            gear.workbench(m, 2.8)
        with m.at((-1.6, 0, -3.0)):
            gear.body_chair(m, ('fotel_siedzisko', 'fotel_oparcie'))
        with m.at((-1.6, 0, -4.35)):
            gear.robot_arm(m, 'ramie_a', -1, .85), gear.robot_arm(m, 'ramie_b', 1, .85)
        with m.at((1.6, 0, -2.7)):
            gear.lift(m, 'podnosnik')
        with m.at((-2.3, 0, .9)):
            gear.scanner(m, 'skaner')
        with m.at((2.3, 0, 1.0)):
            gear.test_floor(m, 3.0, 2.4)
    use(m, 'fotel', (-1.6, 0, -1.35), 180)
    use(m, 'projekt', (x0 + .84 + .72, 0, -4.7), 270)
    use(m, 'drukarka', (x0 + 1.1 + .75, 0, -2.0), 270)
    use(m, 'lustro', (x0 + 1.5, 0, 1.0), 270)
    use(m, 'lakiernia', (3.75, 0, z0 + 1.8 + .95), 180)
    use(m, 'stol', (x1 - .84 - .72, 0, -1.6), 90)
    use(m, 'podnosnik', (1.6, 0, -1.05), 180)
    use(m, 'skaner', (-2.3, 0, .9), 0)
    use(m, 'proba', (2.3, 0, 1.0), 0)
    return m


HOUSES = dict(G=inn, S=shop, W=workshop)


def pack_glb(work, out, name, build, levels=2):
    counts = []
    for level in range(levels):
        m = build(level)
        # Rekwizyty mają wspólny początek układu, więc zasłaniałyby się nawzajem.
        if name not in ('rekwizyty', 'cialo'):
            m.shade(ground=0)
        file = work / f'{name}_LOD{level}.glb'
        m.export(file)
        with open(out / 'modele' / f'{file.name}.gz', 'wb') as raw, gzip.GzipFile('', 'wb', 9, raw, mtime=0) as g:
            g.write(file.read_bytes())
        counts.append(m.triangles)
        if level == 0:
            data = dict(anchors=m.anchors, solids=[{k: (round(float(v), 3) if not isinstance(v, str) and v is not None else v) for k, v in b.items()} for b in m.solids])
    print(name, counts, flush=True)
    return data


def main(work, out, keys):
    build_ambient()
    file = out / 'wnetrza.json'
    data = json.loads(file.read_text('utf8')) if file.exists() else {}
    for key in keys:
        if key == 'rekwizyty':
            pack_glb(work, out, key, gear.props)
            # Części Pixa mają osobny plik, bo Kosz wczytuje tylko je.
            pack_glb(work, out, 'cialo', gear.body_model, 1)
        else:
            data[f'budynek-{key}'] = pack_glb(work, out, f'wnetrze_{key}', HOUSES[key])
            # Kilka procesów naraz dopisuje swoje domy do jednego pliku.
            old = json.loads(file.read_text('utf8')) if file.exists() else {}
            old[f'budynek-{key}'] = data[f'budynek-{key}']
            file.write_text(json.dumps(old, ensure_ascii=False, separators=(',', ':')), 'utf8')


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3:] or [*HOUSES, 'rekwizyty'])
