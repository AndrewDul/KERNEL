"""Buduje modele urządzeń i części z odzysku. Uruchamia się ręcznie, w zwykłym Pythonie 3.11:

    python tools/salvage/build.py [nazwa …]

Potrzebuje numpy, scipy i g++. Pliki trafiają od razu do public/assets/models/salvage, a ich rozmiary do
src/game/salvage/files.json. Tekstury są wspólne ze stertami (atlas Quality Lab), więc GLB mają sam kształt.
"""
import json
import os
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parents[1]
lab = root / 'incoming/KERNEL_The_Bin_Quality_Lab/source'
target = root / 'public/assets/models/salvage'
sys.dont_write_bytecode = True
sys.path[:0] = [str(here), str(lab)]
import numpy as np  # noqa: E402
from scipy.spatial.transform import Rotation  # noqa: E402
import mesh  # noqa: E402

LEVELS = (0, 1)
if 'SALVAGE_TMP' in os.environ:
    mesh.ROOT = Path(os.environ['SALVAGE_TMP'])


class Model(mesh.Model):
    """Model, w którym okluzję dostają też części w osobnych węzłach."""

    def add(s, p, idx, t, tex, n=None, mat='Shell', limit=2):
        """Pomija trójkąty bez pola albo bez miejsca w teksturze, które zostają po drobnych fazkach."""
        p, tex, idx = np.asarray(p, float), np.asarray(tex, float), np.asarray(idx).reshape(-1, 3)
        a, b = p[idx[:, 1]] - p[idx[:, 0]], p[idx[:, 2]] - p[idx[:, 0]]
        u, v = tex[idx[:, 1]] - tex[idx[:, 0]], tex[idx[:, 2]] - tex[idx[:, 0]]
        good = (np.linalg.norm(np.cross(a, b), axis=1) > 4e-11) & (abs(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0]) > 1e-10)
        if good.any():
            super().add(p, idx[good], t, tex, n, mat, limit)

    def shade(s):
        """Wnętrze liczy się bez pokryw, bo gracz ogląda je po ich zdjęciu."""
        covers = {i for i, node in enumerate(s.nodes) if node.get('extras', {}).get('cover')}
        inside = lambda j: any(s.nodes[j] is s.nodes[c] for c in covers) or any(up is s.nodes[c] for up in chain(s, j) for c in covers)
        full = s.occlusion(lambda j: True)
        if not covers:
            return full
        open_ = s.occlusion(lambda j: not inside(j))
        return {**full, **open_}

    def occlusion(s, wanted):
        pos, norm, idx, pieces, k = [], [], [], [], 0
        for (j, m), arrays in s.data.items():
            if not wanted(j):
                continue
            start = k
            for p, t, n, _ in arrays:
                for up in chain(s, j):
                    a = Rotation.from_quat(up['rotation']).as_matrix()
                    p, n = p @ a.T + up['translation'], n @ a.T
                pos.append(p)
                norm.append(n)
                idx.append(t + k)
                k += len(p)
            pieces.append(((j, m), start, k))
        with tempfile.TemporaryDirectory() as folder:
            a, b = Path(folder) / 'geometry', Path(folder) / 'ao'
            with a.open('wb') as f:
                f.write(struct.pack('<ii', k, sum(map(len, idx))))
                for v in (pos, norm):
                    np.concatenate(v).astype('<f4').tofile(f)
                np.concatenate(idx).astype('<i4').tofile(f)
            subprocess.run([os.environ['BIN_AO'], a, b], check=True)
            ao = np.fromfile(b, '<f4')
        # Wyjęta część nie może być czarna, więc cień własny jest łagodniejszy niż w nieruchomej stercie.
        return {key: np.repeat((.42 + .58 * ao[i:n])[:, None], 3, 1) for key, i, n in pieces}


def _paint_legs():
    import mol_legs
    mol_legs.install(Model)


def chain(s, j):
    """Węzły od `j` w górę, bez korzenia."""
    parent = {c: i for i, node in enumerate(s.nodes) for c in node.get('children', [])}
    while j:
        yield s.nodes[j]
        j = parent[j]


def slim(file):
    """Usuwa obrazy, bo gra podstawia wspólny atlas, i zapisuje liczby oszczędniej."""
    data = file.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + size])
    for key in ('images', 'textures'):
        doc.pop(key, None)
    for material in doc['materials']:
        for key in ('normalTexture', 'occlusionTexture', 'emissiveTexture'):
            material.pop(key, None)
        for key in ('baseColorTexture', 'metallicRoughnessTexture'):
            material.get('pbrMetallicRoughness', {}).pop(key, None)
    raw = data[28 + size:]
    kinds = {}
    for m in doc['meshes']:
        for p in m['primitives']:
            for name, i in p['attributes'].items():
                kinds[i] = name
    out, views = bytearray(), []
    for i, acc in enumerate(doc['accessors']):
        view = doc['bufferViews'][acc['bufferView']]
        blob = raw[view['byteOffset']:view['byteOffset'] + view['byteLength']]
        kind = kinds.get(i)
        stride = None
        if kind in ('NORMAL', 'TANGENT', 'COLOR_0'):
            wide = 4 if kind == 'TANGENT' else 3
            a = np.frombuffer(blob, '<f4').reshape(-1, wide)
            full = np.zeros((len(a), 4), 'i1' if kind != 'COLOR_0' else 'u1')
            full[:, :wide] = np.round(a * (127 if kind != 'COLOR_0' else 255))
            blob = full.tobytes()
            acc.update(componentType=5120 if kind != 'COLOR_0' else 5121, normalized=True)
            stride = 4
        elif kind == 'TEXCOORD_0':
            a = np.frombuffer(blob, '<f4')
            blob = np.round(np.clip(a, 0, 1) * 65535).astype('<u2').tobytes()
            acc.update(componentType=5123, normalized=True)
            acc.pop('min', None)
            acc.pop('max', None)
        while len(out) % 4:
            out.append(0)
        item = dict(buffer=0, byteOffset=len(out), byteLength=len(blob))
        if stride:
            item['byteStride'] = stride
        views.append(item)
        out += blob
    while len(out) % 4:
        out.append(0)
    doc['bufferViews'], doc['buffers'] = views, [dict(byteLength=len(out))]
    doc['extensionsUsed'] = doc['extensionsRequired'] = ['KHR_mesh_quantization']
    doc['asset']['generator'] = 'KERNEL tools/salvage'
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    file.write_bytes(struct.pack('<4sIIII', b'glTF', 2, 28 + len(text) + len(out), len(text), 0x4E4F534A) + text
                     + struct.pack('<II', len(out), 0x004E4942) + out)


def make(job):
    from catalogue import MODELS
    if not getattr(Model, 'has_legs', False):
        _paint_legs()
        Model.has_legs = True
    name, level = job
    model = Model(name, level)
    MODELS[name](model)
    meta = model.export()
    file = mesh.ROOT / meta['file']
    slim(file)
    done = target / f'{name}_LOD{level}.glb'
    os.replace(file, done)
    return name, level, meta['triangles'], done.stat().st_size, meta['nodes']


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf8')
    from catalogue import MODELS
    target.mkdir(parents=True, exist_ok=True)
    names = sys.argv[1:] or list(MODELS)
    sizes_file = root / 'src/game/salvage/files.json'
    sizes = json.loads(sizes_file.read_text('utf8')) if sizes_file.exists() else {}
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        os.environ['SALVAGE_TMP'] = tmp
        (Path(tmp) / 'game').mkdir()
        os.environ['BIN_AO'] = str(Path(tmp) / 'ao.exe')
        subprocess.run(['g++', '-std=c++17', '-O3', '-static', str(lab / 'ambient.cpp'), '-o', os.environ['BIN_AO']], check=True)
        with ProcessPoolExecutor(8) as pool:
            for name, level, triangles, size, nodes in pool.map(make, [(n, l) for n in names for l in LEVELS]):
                sizes[f'salvage/{name}_LOD{level}.glb'] = max(.01, round(size / 1e6, 2))
                print(f'{name} LOD{level}: {triangles} trójkątów, {size // 1024} KB, {nodes} węzłów', flush=True)
    sizes_file.write_text(json.dumps(dict(sorted(sizes.items())), indent=2) + '\n', 'utf8')
