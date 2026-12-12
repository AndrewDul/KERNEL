"""Five cat colours for Mól's lost cats: recolours the beige plating of the cat sheets.
Usage: python3 -I cats.py <world_dir> <out_dir>"""
import colorsys, os, sys
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
COLS = [  # hue, saturation, value scale
    (0.07, 0.75, 1.0),   # ginger
    (0.70, 0.12, 0.56),  # charcoal
    (0.60, 0.04, 1.12),  # snow white
    (0.58, 0.40, 0.85),  # blue
    (0.78, 0.35, 0.95),  # lilac
]
def recolour(im, hue, sat, val):
    im = im.convert('RGBA'); px = im.load()
    for y in range(im.height):
        for x in range(im.width):
            r, g, b, a = px[x, y]
            if a == 0: continue
            h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
            if s < 0.42 and 0.0 <= h <= 0.2 and v > 0.18:
                nv = min(1, v * val)
                nr, ng, nb = colorsys.hsv_to_rgb(hue, min(1, sat * (0.6 + s)), nv)
                px[x, y] = (int(nr * 255), int(ng * 255), int(nb * 255), a)
    return im
for k, (h, s, v) in enumerate(COLS):
    for name in ('cat_walk', 'cat_idle', 'cat', 'cat_glitch', 'cat_walkdn', 'cat_walkup'):
        if not os.path.exists(os.path.join(src, name + '.png')): continue
        recolour(Image.open(os.path.join(src, name + '.png')), h, s, v).save(os.path.join(out, f'{name}_{k}.png'), optimize=True)
print('cats ok')
