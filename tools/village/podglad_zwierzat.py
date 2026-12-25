"""Plansza piętnastu zwierząt z modeli, do kontroli bez uruchamiania gry.

    py -3.11 tools/village/podglad_zwierzat.py <plik.png> [poziom] [gatunek ...]
"""
import sys

from PIL import Image

import animals
import icons


def main(file, level=0, only=()):
    tree = {}
    m = animals.everything(level, tree)
    names = list(only) or list(tree)
    size = 420 if only else 300
    views = ((40, 18), (100, 8)) if only else ((40, 18),)
    tiles = [icons.render(m, [f'{n}.{p}' for p in tree[n]], yaw, tilt, size, 2) for n in names for yaw, tilt in views]
    cols = 4 if only else 5
    sheet = Image.new('RGB', (cols * size, -(-len(tiles) // cols) * size), (92, 104, 92))
    for k, t in enumerate(tiles):
        sheet.paste(t, (k % cols * size, k // cols * size), t)
    sheet.save(file)


if __name__ == '__main__':
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 0, sys.argv[3:])
