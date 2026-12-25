"""Nogi Patcha: stare, wycięte z jego modelu, i nowe z robota transportowego, w tych samych materiałach.

Stare nogi czyta się wprost z public/assets/models/Mol.glb, więc na stole i na tacce są dokładnie te
same co na postaci. Kafle od 100 to miejsca we własnym atlasie `molLegs`, a nie w atlasie Quality Lab.
Jednostka to metr w grze: postać ma skalę 2.
"""
import io
import json
import struct
from pathlib import Path

from kit import *
import mesh

ROOT = Path(__file__).resolve().parents[2]
SIZE = 2
SHELL, IRON, GUN, BRASS, GASKET, TREAD = range(100, 106)
NAMES = {'Shell': SHELL, 'Iron': IRON, 'Gunmetal': GUN, 'Brass': BRASS, 'Gasket': GASKET, 'Tread': TREAD}
# Prostokąty atlasu (x, y, bok) i ile metrów mieści bok.
REGIONS = {SHELL: (.004, .004, .612, .56), IRON: (.624, .004, .372, .42), GUN: (.63, .40, .08, .42), BRASS: (.73, .40, .08, .42), GASKET: (.83, .40, .08, .42), TREAD: (.63, .50, .08, .42)}
# Odległości stawów w metrach: udo, łydka i kostka nad podłogą.
OLD = dict(hip=(.244, .464), thigh=.1547, shin=.1310, ankle=.180)
NEW = dict(hip=(.244, .740), thigh=.280, shin=.280, ankle=.180)


def planar(p, tile):
    """Położenie w metrach zamienione na miejsce w atlasie, osobno dla trzech kierunków ścian."""
    x0, y0, side, metres = REGIONS[tile]
    q = p / metres
    q = q - q.min(0)
    return np.column_stack([x0 + side * np.clip(q[:, 0], 0, 1), y0 + side * np.clip(q[:, 1], 0, 1)])


def paint(add):
    """Zamienia kafel od 100 na trzy siatki z rzutem wzdłuż osi, więc wzór nigdzie się nie rozciąga."""
    def wrapped(s, p, idx, t, tex, n=None, mat='Shell', limit=2):
        if t < 100:
            return add(s, p, idx, t, tex, n, mat, limit)
        p, idx = np.asarray(p, float), np.asarray(idx).reshape(-1, 3)
        face = np.cross(p[idx[:, 1]] - p[idx[:, 0]], p[idx[:, 2]] - p[idx[:, 0]])
        axis = np.argmax(abs(face), 1)
        if n is None:
            n = np.zeros_like(p)
            np.add.at(n, idx.ravel(), np.repeat(face, 3, 0))
        n = unit(np.asarray(n, float))
        for k in range(3):
            part = idx[axis == k]
            if len(part):
                used, local = np.unique(part, return_inverse=True)
                flat = np.delete(p[used], k, 1)
                add(s, p[used], local.reshape(-1, 3), -1, planar(flat, t), n[used], mat, limit)
    return wrapped


def install(cls):
    cls.add = paint(cls.add)


def read_mol():
    """Trójkąty nóg z modelu postaci, w metrach, z podziałem na kości lewej strony."""
    data = (ROOT / 'public/assets/models/Mol.glb').read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc, raw = json.loads(data[20:20 + size]), data[28 + size:]
    kinds = {5121: 'u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}

    def read(i):
        a = doc['accessors'][i]
        v = doc['bufferViews'][a['bufferView']]
        t, k = np.dtype(kinds[a['componentType']]), {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        o, step = v.get('byteOffset', 0) + a.get('byteOffset', 0), v.get('byteStride') or t.itemsize * k
        return np.array(np.lib.stride_tricks.as_strided(np.frombuffer(raw, t, 1, o), (a['count'], k), (step, t.itemsize)))
    bones = [doc['nodes'][j]['name'] for j in doc['skins'][0]['joints']]
    parts = {}
    for node in doc['nodes']:
        for prim in doc['meshes'][node['mesh']]['primitives'] if 'mesh' in node else ():
            name = doc['materials'][prim['material']]['name']
            joints = read(prim['attributes']['JOINTS_0'])[:, 0].astype(int)
            p, n = read(prim['attributes']['POSITION']).astype(float) * SIZE, read(prim['attributes']['NORMAL']).astype(float)
            idx = read(prim['indices']).reshape(-1, 3).astype(int)
            for key, owners in (('thigh', ('Thigh_L',)), ('shin', ('Knee_L',)), ('foot', ('Ankle_L', 'Foot_L'))):
                own = np.isin(joints, [bones.index(b) for b in owners if b in bones])
                tri = idx[own[idx].all(1)]
                if len(tri):
                    used, local = np.unique(tri, return_inverse=True)
                    parts.setdefault(key, []).append((p[used], n[used], local.reshape(-1, 3), NAMES.get(name, IRON)))
    return parts


_old = None


def old_piece(s, key, origin, mirror):
    global _old
    _old = _old or read_mol()
    if s.l:
        # Dalszy wariant ma co trzeci bieżnik i te same osłony.
        pass
    for p, n, idx, tile in _old[key]:
        q, m = p - origin, n
        if mirror:
            q, m, idx2 = q * [-1, 1, 1], n * [-1, 1, 1], idx[:, ::-1]
        else:
            idx2 = idx
        s.add(q, idx2, tile, np.zeros((len(q), 2)), m)


def lathe(s, rows, tile, a=DOWN):
    """Gładka osłona wzdłuż Y w dół: (odległość, połowa szerokości, połowa głębokości, promień)."""
    rows = np.array(rows, float)
    n = [40, 24, 16][s.l]
    q = np.linspace(0, 2 * pi, n, endpoint=False)
    # Profil między podanymi przekrojami jest zaokrąglony, a krawędzie na końcach zostają ostre.
    steps = [4, 2, 1][s.l]
    z = np.concatenate([np.linspace(u, v, steps, endpoint=False) for u, v in zip(rows[:-1, 0], rows[1:, 0])] + [rows[-1:, 0]])
    from scipy.interpolate import PchipInterpolator
    x, y = PchipInterpolator(rows[:, 0], rows[:, 1])(z), PchipInterpolator(rows[:, 0], rows[:, 2])(z)
    k = 2 / 2.7
    ring = np.stack([np.sign(np.cos(q)) * abs(np.cos(q)) ** k, np.sign(np.sin(q)) * abs(np.sin(q)) ** k], 1)
    p = np.concatenate([np.column_stack([ring * [u, v], np.full(n, w)]) for u, v, w in zip(x, y, z)])
    idx = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, i * n + j, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(z) - 1) for j in range(n)]
    with s.at((0, 0, 0), a):
        s.add(p, idx, tile, np.zeros((len(p), 2)))
        for i, side in ((0, -1), (len(z) - 1, 1)):
            cap = np.vstack([p[i * n:(i + 1) * n], [[0, 0, z[i]]]])
            s.add(cap, [(n, j, (j + side) % n) for j in range(n)], tile, np.zeros((n + 1, 2)), np.tile([0, 0, side], (n + 1, 1)))


def pin(s, p, r, length, x=0):
    """Przegub na osi X: ciemny walec, uszczelki i mosiężne łby."""
    s.cyl(p, r, length, GUN, 0, segs=30)
    for side in (-1, 1):
        s.cyl((p[0] + side * length * .5, p[1], p[2]), r * 1.12, .010, GASKET, 0, segs=30)
        s.cyl((p[0] + side * (length * .5 + .008), p[1], p[2]), r * .62, .014, BRASS, 0, segs=26)
        s.cyl((p[0] + side * (length * .5 + .016), p[1], p[2]), r * .26, .006, GUN, 0, segs=14)
    _ = x


def new_thigh(s):
    d = NEW['thigh']
    pin(s, (0, 0, 0), .050, .118)
    lathe(s, [(.028, .030, .030, .018), (.040, .050, .056, .028), (.070, .060, .068, .034), (.140, .058, .064, .032), (.196, .047, .050, .026), (.214, .034, .036, .020)], SHELL)
    lathe(s, [(.060, .0625, .0705, .034), (.066, .0640, .0720, .034), (.082, .0640, .0720, .034), (.088, .0625, .0700, .034)], IRON)
    lathe(s, [(.205, .026, .026, .014), (d - .020, .026, .026, .014)], IRON)
    # Siłownik z tyłu uda: cylinder, tłoczysko i dwa uszy.
    s.cyl((0, -.105, -.082), .0155, .100, GUN, 1, segs=20)
    s.cyl((0, -.196, -.076), .0080, .110, BRASS, 1, segs=14)
    for y, z in ((-.050, -.070), (-.246, -.060)):
        case(s, (0, y, z), (.034, .026, .034), IRON, .008, .004, 4)
    for x in (-1, 1):
        with s.at((x * .0585, -.125, .012), (0, x * 90, 0)):
            case(s, (0, 0, .002), (.050, .070, .008), IRON, .010, .003, 4)
            for y in (-.022, .022):
                s.cyl((0, y, .007), .0065, .005, BRASS, 2, segs=12)


def new_shin(s):
    d = NEW['shin']
    pin(s, (0, 0, 0), .046, .106)
    lathe(s, [(.030, .022, .024, .012), (.060, .024, .026, .013), (d - .030, .024, .026, .013), (d - .012, .020, .022, .012)], IRON)
    lathe(s, [(.050, .036, .040, .022), (.062, .050, .054, .028), (.110, .054, .058, .030), (.180, .046, .050, .026), (.212, .036, .040, .022)], SHELL)
    # Nakolannik i dwa pręty amortyzatora.
    with s.at((0, .004, .046), (-14, 0, 0)):
        case(s, (0, 0, .010), (.082, .086, .026), SHELL, .030, .012, 6)
        s.cyl((0, 0, .025), .013, .008, BRASS, 2, segs=20)
    for x in (-1, 1):
        s.tube([(x * .034, -.196, -.024), (x * .032, -d + .012, -.016)], .0072, BRASS, segs=12)
        s.cyl((x * .034, -.176, -.026), .0120, .060, GUN, 1, segs=16)


def new_foot(s):
    """But z tym samym bieżnikiem co stary, ale dłuższy, z ruchomym noskiem i osłoną kostki."""
    h = NEW['ankle']
    pin(s, (0, 0, 0), .040, .112)
    case(s, (0, -.052, -.004), (.108, .092, .112), GUN, .034, .020, 5)
    case(s, (0, -h + .030, .052), (.176, .036, .336), TREAD, .016, .010, 5)
    with s.at((0, -h + .012, .052), UP):
        n = 7
        for i in range(n):
            y = ((i + .5) / n - .5) * .310
            for x in (-1, 1):
                case(s, (x * .058, y, 0), (.056, .028, .024), TREAD, .006, .004, 3)
            case(s, (0, y + .020, 0), (.040, .018, .022), TREAD, .005, .003, 2, lim=0)
    # Nosek i pięta jako dwie kopuły, a między nimi pasek z mosiężną klamrą.
    case(s, (0, -h + .080, .120), (.160, .096, .176), SHELL, .044, .042, 7)
    case(s, (0, -h + .078, -.052), (.150, .088, .112), SHELL, .038, .034, 6)
    case(s, (0, -h + .058, .052), (.182, .030, .322), IRON, .014, .010, 5)
    case(s, (0, -h + .098, .026), (.166, .088, .034), IRON, .030, .010, 6)
    for x in (-1, 1):
        s.cyl((x * .086, -h + .098, .026), .014, .008, BRASS, 0, segs=20)
        s.cyl((x * .091, -h + .058, .150), .007, .006, BRASS, 0, segs=12)
        s.cyl((x * .091, -h + .058, -.050), .007, .006, BRASS, 0, segs=12)


def bend(size):
    """Kolano i obroty siedzącej nogi, tak samo jak liczy je gra (BodyPoser i bendLimb)."""
    thigh, shin = size['thigh'], size['shin']
    target = np.array([0, -(thigh * .2 + shin * .94), thigh * .96 + shin * .2])
    length = min(np.linalg.norm(target), (thigh + shin) * .998)
    way = target / np.linalg.norm(target)
    pole = np.array([0, .3, 1.])
    aside = unit(pole - way * pole.dot(way))
    along = (thigh ** 2 - shin ** 2 + length ** 2) / (2 * length)
    knee = way * along + aside * sqrt(max(0, thigh ** 2 - along ** 2))
    ankle = way * length
    turn = lambda v: np.degrees(np.arctan2(v[2], -v[1]))      # od pionu w dół w stronę przodu
    return knee, ankle, -turn(knee), -turn(ankle - knee), 9.2


def leg(s, kind, side, pose='straight'):
    """Cała noga od stawu biodrowego: wyprostowana na tackę albo zgięta jak na krześle."""
    size = OLD if kind == 'old' else NEW
    knee, ankle, a, b, c = bend(size) if pose == 'seated' else (np.array([0, -size['thigh'], 0]), np.array([0, -size['thigh'] - size['shin'], 0]), 0, 0, 0)
    pieces = (('thigh', (0, 0, 0), a, (.244, .464, 0)), ('shin', knee, b, (.26, .310, .016)), ('foot', ankle, c, (.27, .180, 0)))
    for key, at, angle, origin in pieces:
        with s.at(tuple(at), (angle, 0, 0)):
            if kind == 'old':
                old_piece(s, key, np.array(origin), side < 0)
            else:
                {'thigh': new_thigh, 'shin': new_shin, 'foot': new_foot}[key](s)


def item(kind, side):
    def build(s):
        leg(s, kind, side)
    return build


def servo_block(s, side):
    """Serwomotor biodra: ten sam kształt co `servo` z wraku, z tarczą w stronę uda."""
    case(s, (0, 0, 0), (.060, .060, .092), GUN, .008, .004, 4)
    case(s, (0, 0, 0), (.064, .020, .096), BRASS, .008, .003, 4)
    s.cyl((side * .034, .0, .018), .022, .014, IRON, 0, segs=26)
    s.cyl((side * .043, .0, .018), .008, .010, BRASS, 0, segs=14)
    case(s, (0, .034, -.010), (.036, .010, .050), TREAD, .004, .002, 3)


def hips(s):
    """Biodra Patcha na krześle: gniazda przy korpusie i wszystko, co Pix przy nich wymienia."""
    x0, hip = OLD['hip'][0], 0
    for side, tag_ in ((1, 'L'), (-1, 'R')):
        out = RIGHT if side > 0 else LEFT
        # Nieruchome gniazdo wystaje z kadłuba.
        s.cyl((side * .150, hip, 0), .052, .050, GUN, 0, segs=34)
        s.cyl((side * .174, hip, 0), .062, .010, IRON, 0, segs=34)
        for i in range(4):
            q = i * pi / 2 + pi / 4
            s.cyl((side * .180, hip + .046 * cos(q), .046 * sin(q)), .0068, .008, BRASS, 0, segs=12)
        with s.node(f'adapter{tag_}', (side * .188, hip, 0), out=[side, 0, 0]):
            s.cyl((0, 0, 0), .058, .016, BRASS, 0, segs=36)
            s.cyl((side * .004, 0, 0), .044, .024, IRON, 0, segs=34)
            for i in range(6):
                q = i * pi / 3
                s.cyl((side * .009, .050 * cos(q), .050 * sin(q)), .0050, .006, GUN, 0, segs=10)
        with s.node(f'servo{tag_}', (side * .236, hip + .012, -.102), out=[side, 0, -.4]):
            servo_block(s, side)
        for kind in ('old', 'new'):
            k = 1 if kind == 'old' else 2
            fits = f'molLegOld{tag_}' if kind == 'old' else f'molLeg{tag_}'
            with s.node(f'leg{tag_}_{k}', (side * x0, hip, 0), out=[side, -.1, .25], fits=fits):
                leg(s, kind, side, 'seated')
        for i, z in enumerate((-.024, .024)):
            with s.node(f'bolts{tag_}_{i + 1}', (side * .316, hip + .018, z), out):
                s.cyl((0, 0, 0), .015, .004, IRON, 2, segs=18)
                q = np.arange(6) * pi / 3 + .3
                n = np.stack([np.cos(q), np.sin(q)], 1)
                with s.at((0, 0, .008)):
                    extrude(s, n * .0105, n, .014, BRASS, .002, 'Shell')
                s.cyl((0, 0, -.022), .0055, .044, IRON, 2, segs=10)
        with s.node(f'wire{tag_}', (side * .268, hip + .060, .030), out=[side * .5, 1, 0]):
            for k, tile in enumerate((GASKET, BRASS, GASKET)):
                z = (k - 1) * .011
                s.tube([(side * -.070, .020, z), (side * -.030, .036, z), (side * .010, .020, .010 + z), (side * .020, -.012, .052 + z)], .0050, tile, segs=9, curve=18)
            case(s, (side * -.028, .030, 0), (.014, .022, .044), GUN, .004, .002, 3)
        with s.node(f'drive{tag_}', (side * .206, hip + .078, .012), UP, of=f'wire{tag_}', turn=0, size=[.036, .026, .024]):
            case(s, (0, 0, .013), (.036, .026, .026), IRON, .006, .003, 4)
            case(s, (0, 0, .027), (.026, .016, .006), BRASS, .004, .001, 3)


def rig(s):
    """Nowa noga w trzech częściach od własnych stawów. Gra zawiesza je na kościach Patcha."""
    for name, build, at in (('thigh', new_thigh, (0, 0, 0)), ('shin', new_shin, (0, -.40, 0)), ('foot', new_foot, (0, -.80, 0))):
        with s.node(name, at):
            build(s)


ITEMS = {'molLegOldL': item('old', 1), 'molLegOldR': item('old', -1), 'molLegL': item('new', 1), 'molLegR': item('new', -1), 'molHips': hips, 'molLegRig': rig}


def textures():
    """Atlas nóg z tekstur Patcha: 1024 na komputer i 512 na telefon."""
    from PIL import Image
    data = (ROOT / 'public/assets/models/Mol.glb').read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc, raw = json.loads(data[20:20 + size]), data[28 + size:]

    def picture(index):
        source = doc['textures'][index]['extensions']['EXT_texture_webp']['source']
        v = doc['bufferViews'][doc['images'][source]['bufferView']]
        o = v.get('byteOffset', 0)
        return Image.open(io.BytesIO(raw[o:o + v['byteLength']])).convert('RGB')
    by = {m['name']: m for m in doc['materials']}
    srgb = lambda c: tuple(round(255 * (1.055 * v ** (1 / 2.4) - .055 if v > .0031308 else 12.92 * v)) for v in c[:3])
    full = 1024
    sheets = {'color': Image.new('RGB', (full, full), (60, 48, 40)), 'orm': Image.new('RGB', (full, full), (255, 120, 60)), 'normal': Image.new('RGB', (full, full), (128, 128, 255)), 'glow': Image.new('RGB', (full, full))}
    for tile, (x, y, side, metres) in REGIONS.items():
        name = next(k for k, v in NAMES.items() if v == tile)
        m = by[name]
        pbr = m['pbrMetallicRoughness']
        box = lambda pad=4: (round(x * full) - pad, round(y * full) - pad)
        wide = round(side * full) + 8

        def crop(image, part):
            k = min(image.size[0], round(image.size[0] * part))
            return image.crop((0, 0, k, k)).resize((wide, wide), Image.LANCZOS)
        part = metres / 1.4
        if 'baseColorTexture' in pbr:
            sheets['color'].paste(crop(picture(pbr['baseColorTexture']['index']), part), box())
        else:
            sheets['color'].paste(srgb(pbr['baseColorFactor']), (*box(), box()[0] + wide, box()[1] + wide))
        if 'metallicRoughnessTexture' in pbr:
            sheets['orm'].paste(crop(picture(pbr['metallicRoughnessTexture']['index']), part), box())
        else:
            colour = (255, round(255 * pbr.get('roughnessFactor', 1)), round(255 * pbr.get('metallicFactor', 1)))
            sheets['orm'].paste(colour, (*box(), box()[0] + wide, box()[1] + wide))
        if "normalTexture" in m and tile in (SHELL, IRON):
            sheets['normal'].paste(crop(picture(m['normalTexture']['index']), part), box())
    made = {}
    for kind, image in sheets.items():
        for size, tag_ in ((1024, ''), (512, '_1K')):
            small = 64 if kind == 'glow' else size
            file = ROOT / f'public/assets/models/salvage/molLegs_{kind}{tag_}.webp'
            image.resize((small, small), Image.LANCZOS).save(file, quality=88, method=6)
            made[f'salvage/{file.name}'] = max(.01, round(file.stat().st_size / 1e6, 2))
    return made


if __name__ == '__main__':
    made = textures()
    path = ROOT / 'src/game/salvage/files.json'
    known = {**json.loads(path.read_text('utf8')), **made}
    path.write_text(json.dumps(dict(sorted(known.items())), indent=2) + '\n', 'utf8')
    print(made)
_ = mesh
