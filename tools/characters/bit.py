"""Chip z gry (moneta Bit) jako jeden mały plik do dłoni handlarki.

Bierze gotowy model Chip_LOD1.glb i dołącza zmniejszony atlas The Bin, więc wieś nie musi
pobierać dużych tekstur. Uruchomienie: blender -b -P bit.py
"""
import json
import os
import struct

import bpy
import numpy as np

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'assets', 'models'))
SOURCE = os.path.join(ROOT, 'the-bin', 'assets')
SIZE = 512


def read(path):
    data = open(path, 'rb').read()
    n = struct.unpack_from('<I', data, 12)[0]
    return json.loads(data[20:20 + n]), data[28 + n:]


def array(doc, blob, index):
    a = doc['accessors'][index]
    v = doc['bufferViews'][a['bufferView']]
    kind = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
    width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    return np.frombuffer(blob, kind, a['count'] * width, start).reshape(-1, width)


def main():
    doc, blob = read(os.path.join(SOURCE, 'Chip_LOD1.glb'))
    parts = []
    for p in doc['meshes'][0]['primitives']:
        q = {k: array(doc, blob, i) for k, i in p['attributes'].items()}
        parts.append((doc['materials'][p['material']]['name'], q, array(doc, blob, p['indices']).reshape(-1)))
    low, high = np.zeros(2), np.ones(2)
    image = bpy.data.images.load(os.path.join(SOURCE, 'textures', 'BaseColor2048.png'))
    out = image
    out.scale(SIZE, SIZE)
    file = os.path.join(bpy.app.tempdir, 'bit.jpg')
    out.filepath_raw, out.file_format = file, 'JPEG'
    out.save()
    buffers, views, accessors, primitives = b'', [], [], []

    def add(x, kind, target=None):
        nonlocal buffers
        views.append({'buffer': 0, 'byteOffset': len(buffers), 'byteLength': x.nbytes, **({'target': target} if target else {})})
        accessors.append({'bufferView': len(views) - 1, 'componentType': 5123 if x.dtype == np.uint16 else 5126, 'count': len(x), 'type': kind,
                          **({'min': x.min(0).tolist(), 'max': x.max(0).tolist()} if kind == 'VEC3' else {})})
        buffers += x.tobytes() + b'\0' * (-x.nbytes % 4)
        return len(accessors) - 1
    for name, q, index in parts:
        t = ((q['TEXCOORD_0'] - low) / (high - low)).astype('f4')
        primitives.append({'material': 0 if name == 'Shell' else 1, 'indices': add(index.astype(np.uint16), 'SCALAR', 34963),
                           'attributes': {'POSITION': add(q['POSITION'].astype('f4'), 'VEC3', 34962), 'NORMAL': add(q['NORMAL'].astype('f4'), 'VEC3', 34962), 'TEXCOORD_0': add(t, 'VEC2', 34962)}})
    png = open(file, 'rb').read()
    views.append({'buffer': 0, 'byteOffset': len(buffers), 'byteLength': len(png)})
    buffers += png + b'\0' * (-len(png) % 4)
    result = {'asset': {'version': '2.0', 'generator': 'KERNEL tools/characters/bit.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'Bit', 'mesh': 0}],
              'meshes': [{'name': 'Bit', 'primitives': primitives}], 'buffers': [{'byteLength': len(buffers)}], 'bufferViews': views, 'accessors': accessors,
              'images': [{'bufferView': len(views) - 1, 'mimeType': 'image/jpeg'}], 'textures': [{'source': 0, 'sampler': 0}], 'samplers': [{'magFilter': 9729, 'minFilter': 9987}],
              # Zielony rdzeń świeci tak jak chipy leżące w The Bin.
              'materials': [{'name': 'Bit_Shell', 'pbrMetallicRoughness': {'baseColorTexture': {'index': 0}, 'metallicFactor': .55, 'roughnessFactor': .38}},
                            {'name': 'Bit_Core', 'pbrMetallicRoughness': {'baseColorFactor': [.02, .3, .12, 1], 'metallicFactor': 0, 'roughnessFactor': .4}, 'emissiveFactor': [.08, 1, .42]}]}
    text = json.dumps(result, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    target = os.path.join(ROOT, 'characters', 'Bit.glb')
    with open(target, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(buffers)) + struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(buffers), b'BIN\0') + buffers)
    print('Bit.glb', os.path.getsize(target), 'obszar', low, high)


main()
