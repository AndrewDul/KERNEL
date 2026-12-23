"""Pliki dla gry: trzy warianty kształtu, osobny plik ruchów i opis klipów (JSON)."""
import json
import os
import numpy as np
from acting import FPS, tracks
from body import Glb

#: Warianty: LOD, rozmiar tekstur (0 = plik bez tekstur, bierze je z LOD1).
VARIANTS = (('', 0, 2048), ('_LOD1', 1, 1024), ('_LOD2', 2, 0))


def export(body, module, reel, folder, out, clips_only=False):
    os.makedirs(out, exist_ok=True)
    body.pack(4096, 10)
    module.pictures(body, folder) if hasattr(module, 'pictures') else None
    report = {}
    if not clips_only:
        for tag, lod, size in VARIANTS:
            path = os.path.join(out, f'{body.name}{tag}.glb')
            report[os.path.basename(path)] = _shape(body, folder, path, lod, size)
    path = os.path.join(out, f'{body.name}_Clips.glb')
    g = Glb()
    g.skeleton(body)
    info = {}
    for name, (length, loop, meta, _) in reel.clips.items():
        rig, meta = reel.sample(body, name)
        moving = tracks(rig)
        if meta.get('layer') == 'eyes':
            # Mrugnięcie i ostrzenie nakładają się na dowolny ruch, więc zawierają same oczy.
            moving = {k: v for k, v in moving.items() if k[0].split('_')[0] in ('Lid', 'Iris', 'Focus')}
        g.animation(name, length, FPS, moving)
        item = {'loop': loop, 'duration': round(rig.n / FPS - 1 / FPS, 4)}
        for key in ('emotion', 'speed', 'turn', 'hand', 'pinch', 'counter', 'start', 'end', 'layer'):
            if key in meta:
                item[key] = round(meta[key], 4) if isinstance(meta[key], float) else meta[key]
        if 'shows' in meta:
            item['shows'] = list(meta['shows'])
        if 'markers' in meta:
            item['markers'] = [[round(t, 3), n] for t, n in meta['markers']]
        if 'face' in meta:
            item['face'] = [[t, n] for t, n in meta['face']]
        info[name] = item
    # Kości, które w którymś klipie się ruszają, muszą wracać do spoczynku w pozostałych.
    _complete(g, body)
    g.save(path)
    report[os.path.basename(path)] = os.path.getsize(path)
    with open(os.path.join(out, f'{body.name}.json'), 'w', encoding='utf8', newline='\n') as f:
        json.dump({'height': module.H, 'clips': info}, f, ensure_ascii=False, indent=1)
    for k, v in report.items():
        print(k, v if isinstance(v, int) else v, flush=True)


def _complete(g, body):
    """Dodaje kanały spoczynkowe, żeby przejście między klipami zawsze miało co mieszać."""
    nodes = g.doc['nodes']
    every = {(c['target']['node'], c['target']['path']) for a in g.doc['animations'] for c in a['channels']}
    rest = {}
    for a in g.doc['animations']:
        have = {(c['target']['node'], c['target']['path']) for c in a['channels']}
        if all(nodes[n]['name'].split('_')[0] in ('Lid', 'Iris', 'Focus') for n, _ in have):
            continue
        for node, path in sorted(every - have):
            if (node, path) not in rest:
                if path == 'rotation':
                    value = np.array([[0, 0, 0, 1]], 'f4')
                elif path == 'scale':
                    value = np.ones((1, 3), 'f4')
                else:
                    value = np.array([nodes[node]['translation']], 'f4')
                time = g.accessor(np.zeros(1, 'f4'), 'SCALAR', bounds=True)
                rest[node, path] = (time, g.accessor(value, 'VEC4' if path == 'rotation' else 'VEC3'))
            time, output = rest[node, path]
            a['samplers'].append({'input': time, 'output': output, 'interpolation': 'STEP'})
            a['channels'].append({'sampler': len(a['samplers']) - 1, 'target': {'node': node, 'path': path}})


def _shape(body, folder, path, lod, size):
    g = Glb()
    g.skeleton(body)
    number = {}

    def material(key):
        if key in number:
            return number[key]
        if key == 'Body':
            item = {'name': f'{body.name}_Body', 'pbrMetallicRoughness': {'metallicFactor': 1.0, 'roughnessFactor': 1.0}}
            if size:
                at = lambda kind: os.path.join(folder, f'{body.name}_{kind}_{size}.webp')
                orm = g.image(f'{body.name}_ORM', at('orm'))
                item['pbrMetallicRoughness'].update(baseColorTexture=g.image(f'{body.name}_BaseColor', at('color')), metallicRoughnessTexture=orm)
                item['normalTexture'] = g.image(f'{body.name}_Normal', at('normal'))
                item['occlusionTexture'] = {**orm, 'strength': .85}
        else:
            source = body.extra[key]
            item = {'name': f'{body.name}_{key}', **{k: v for k, v in source.items() if not k.startswith('_')}}
            if '_emission' in source and size and key != 'Display':
                item['emissiveTexture'] = g.image(f'{body.name}_{key}_Emissive', source['_emission'])
            if key == 'Display':
                # Twarz rysuje w grze shader, więc plik ma sam czarny ekran.
                item.pop('emissiveFactor', None)
                item.pop('extensions', None)
        number[key] = g.material(item)
        return number[key]

    groups = {}
    triangles = 0
    for (group, key), m in body.mesh(lod).items():
        groups.setdefault(group, []).append((m, material(key)))
        triangles += len(m['f'])
    for group, primitives in groups.items():
        g.mesh(f'{body.name}_{group or "Body"}', primitives)
    g.save(path)
    return {'MB': round(os.path.getsize(path) / 1e6, 2), 'trójkąty': triangles, 'materiały': len(g.doc.get('materials', [])), 'siatki': len(groups), 'kości': len(body.bones)}
