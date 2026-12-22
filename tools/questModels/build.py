"""Buduje modele misji drukarki. Uruchamia się ręcznie:

    python tools/questModels/build.py <katalog KERNEL_The_Bin_Quality_Lab> <katalog wyników> [nazwy]

Potrzebuje numpy, scipy, Pillow i g++. Bryły i materiały rysują narzędzia z tej paczki.
Wyniki kopiuje do gry tools/importQuest.ts.
"""
import json
import os
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path



def plain_print(file):
    """Materiał Print dostaje w grze własny obraz, więc w pliku nie ma tekstur atlasu."""
    data = file.read_bytes()
    size = struct.unpack_from('<I', data, 12)[0]
    doc = json.loads(data[20:20 + size])
    for i, material in enumerate(doc['materials']):
        if material['name'] == 'Print':
            doc['materials'][i] = dict(name='Print', doubleSided=True, pbrMetallicRoughness=dict(
                metallicFactor=0, roughnessFactor=.82))
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    rest = data[20 + size:]
    file.write_bytes(struct.pack('<4sIIII', b'glTF', 2, 20 + len(text) + len(rest), len(text), 0x4E4F534A) + text + rest)


lab, target = (Path(p).resolve() for p in sys.argv[1:3])
here = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path[:0] = [str(here), str(lab / 'source')]
import mesh  # noqa: E402
import print_atlas  # noqa: E402
from items import ITEMS  # noqa: E402

mesh.ROOT = target


def make(job):
    name, level = job
    model = mesh.Model(name, level)
    ITEMS[name](model)
    meta = model.export()
    plain_print(target / meta['file'])
    return f"{name} {level} {meta['triangles'] // 3} tris {meta['bytes'] // 1024} KB"


if __name__ == '__main__':
    (target / 'game').mkdir(parents=True, exist_ok=True)
    layout = here.parents[1] / 'public/assets/models/The_Bin_layout.json'
    names = sys.argv[3:] or list(ITEMS)
    with tempfile.TemporaryDirectory() as tmp, ProcessPoolExecutor(4) as pool:
        os.environ['BIN_AO'] = str(Path(tmp) / 'ao.exe')
        subprocess.run(['g++', '-std=c++17', '-O3', '-static', str(lab / 'source/ambient.cpp'),
                        '-o', os.environ['BIN_AO']], check=True)
        jobs = [(name, level) for name in names for level in range(3)]
        for line in pool.map(make, jobs):
            print(line, flush=True)
    if not sys.argv[3:]:
        print_atlas.build(layout, target / 'game/print.png')
