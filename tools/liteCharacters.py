"""Lekkie wersje Pixa i Patcha dla telefonów: ta sama siatka i ruchy, tekstury o połowę mniejsze.

    py -3.11 tools/liteCharacters.py

Oryginały zostają bez zmian. Na telefonie postać ma najwyżej kilkaset pikseli, a tekstury 2048
zajmowały razem około 170 MB pamięci karty.
"""
import io
import json
import struct
from pathlib import Path

from PIL import Image

MODELS = Path(__file__).resolve().parent.parent / 'public/assets/models'
LIMIT = 1024


def read(path):
    data = path.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    start = 20 + size
    length = struct.unpack_from('<I', data, start)[0]
    return json.loads(data[20:start]), data[start + 8:start + 8 + length]


def shrink(raw):
    image = Image.open(io.BytesIO(raw))
    if max(image.size) <= LIMIT:
        return raw
    image = image.resize([max(1, side * LIMIT // max(image.size)) for side in image.size], Image.LANCZOS)
    out = io.BytesIO()
    image.save(out, 'WEBP', quality=92, method=6)
    return out.getvalue()


def lite(name):
    doc, body = read(MODELS / f'{name}.glb')
    pictures = {image['bufferView'] for image in doc.get('images', [])}
    chunks, at = [], 0
    for index, view in enumerate(doc['bufferViews']):
        begin = view.get('byteOffset', 0)
        raw = body[begin:begin + view['byteLength']]
        if index in pictures:
            raw = shrink(raw)
        view['byteOffset'], view['byteLength'] = at, len(raw)
        raw += b'\0' * (-len(raw) % 4)
        chunks.append(raw)
        at += len(raw)
    for image in doc.get('images', []):
        if doc['bufferViews'][image['bufferView']]['byteLength'] and image['mimeType'] != 'image/webp':
            head = chunks[image['bufferView']][:12]
            image['mimeType'] = 'image/webp' if head[8:12] == b'WEBP' else image['mimeType']
    doc['buffers'][0]['byteLength'] = at
    text = json.dumps(doc, separators=(',', ':'), ensure_ascii=False).encode()
    text += b' ' * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + at
    out = MODELS / f'{name}_Lite.glb'
    out.write_bytes(b''.join([struct.pack('<III', 0x46546C67, 2, total), struct.pack('<II', len(text), 0x4E4F534A), text,
                              struct.pack('<II', at, 0x004E4942), *chunks]))
    print(out.name, round(out.stat().st_size / 1e6, 2), 'MB')


if __name__ == '__main__':
    for model in ('Pix', 'Mol'):
        lite(model)
