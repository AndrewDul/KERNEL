"""Rzuty wnętrz z góry: ściany, meble, drzwi, obrysy postaci i najwęższe przejścia.

    py -3.11 tools/village/rzuty.py <public/assets/village> <folder na obrazy>

Szerokość przejścia liczy się z tych samych brył, które w grze zatrzymują postacie.
"""
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import distance_transform_edt, label

HERE = Path(__file__).resolve().parent
S = 70
STEP = .05
NAMES = dict(G='Gospoda', S='Sklep Szóstki', W='Pracownia')
#: Promień ciała w ruchu, w metrach. Tacę Host trzyma przed sobą i z boku.
BODIES = dict(Pix=.64, Mól=.8, Szóstka=.4, Host=.54, Host_z_tacą=.72, Echo=.4)


def boxes(img, box, value=True):
    d = ImageDraw.Draw(img)
    a = np.radians(box['yaw'])
    pts = [(box['x'] + u * box['hx'] * np.cos(a) + v * box['hz'] * np.sin(a), box['z'] - u * box['hx'] * np.sin(a) + v * box['hz'] * np.cos(a)) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    return d, pts


def draw(key, data, models, out):
    shell = json.loads((models / f'dom_{key}.json').read_text('utf8'))
    room = data[f'budynek-{key}']
    x0, z0, x1, z1 = shell['interior']
    x0, z0, x1, z1 = x0 - .5, z0 - .5, x1 + .5, z1 + .9
    n = int((x1 - x0) / STEP), int((z1 - z0) / STEP)
    mask = Image.new('L', n, 0)
    for b in [s for s in shell['solids'] if s['y1'] > .6 and s['y0'] < 2.3] + room['solids']:
        d, pts = boxes(mask, b)
        d.polygon([((x - x0) / STEP, (z - z0) / STEP) for x, z in pts], fill=1)
    solid = np.array(mask) > 0
    clear = distance_transform_edt(~solid) * STEP
    size = int((x1 - x0) * S), int((z1 - z0) * S)
    img = Image.new('RGB', size, (244, 240, 232))
    d = ImageDraw.Draw(img)
    font, small = (ImageFont.truetype('C:/Windows/Fonts/segoeui.ttf', q) for q in (22, 15))
    tone = np.array(Image.fromarray(np.digitize(clear, [.64, .84]).astype('u1')).resize(size, Image.NEAREST))
    px = np.array(img)
    px[tone == 0], px[tone == 1], px[tone == 2] = (232, 208, 190), (240, 230, 190), (206, 232, 206)
    img = Image.fromarray(px)
    d = ImageDraw.Draw(img)
    at = lambda x, z: ((x - x0) * S, (z - z0) * S)
    for b in shell['solids']:
        if b['y1'] > .6 and b['y0'] < 2.3:
            d.polygon([at(*p) for p in boxes(img, b)[1]], fill=(70, 62, 56))
    for b in room['solids']:
        d.polygon([at(*p) for p in boxes(img, b)[1]], fill=(176, 128, 84), outline=(90, 58, 30))
    for a in shell['anchors']:
        if a['kind'] == 'door':
            x, _, z = a['at']
            for s in (-1, 1):
                c = at(x + s * 1.1, z - .2)
                r = 1.1 * S
                d.arc((c[0] - r, c[1] - r, c[0] + r, c[1] + r), 180 if s > 0 else 270, 270 if s > 0 else 360, fill=(200, 60, 40), width=3)
    report = []
    for a in room['anchors']:
        x, _, z = a['at']
        c = at(x, z)
        q = np.radians(a['yaw'])
        i, k = int((x - x0) / STEP), int((z - z0) / STEP)
        free = float(clear[min(k, n[1] - 1), min(i, n[0] - 1)])
        if a['kind'] == 'use':
            r = .3 * S
            d.ellipse((c[0] - r, c[1] - r, c[0] + r, c[1] + r), outline=(30, 90, 170), width=3)
            d.line((*c, c[0] + np.sin(q) * r * 1.6, c[1] + np.cos(q) * r * 1.6), fill=(30, 90, 170), width=3)
            d.text((c[0] - 24, c[1] + r), f"{a['id']} {free:.2f}", fill=(20, 60, 130), font=small)
            report.append((a['id'], free))
        elif a['kind'] == 'seat':
            p = at(x - np.sin(q) * .75, z - np.cos(q) * .75)
            r = .3 * S
            d.ellipse((p[0] - r, p[1] - r, p[0] + r, p[1] + r), outline=(150, 60, 150), width=2)
    # Najszersza postać, która przejdzie między każdymi dwoma miejscami.
    spots = {a['id']: (int((a['at'][2] - z0) / STEP), int((a['at'][0] - x0) / STEP)) for a in room['anchors'] if a['kind'] == 'use'}
    door = next(a for a in shell['anchors'] if a['kind'] == 'door')['at']
    start = int((door[2] - 1.1 - z0) / STEP), int((door[0] - x0) / STEP)
    lines = []
    for name, (k, i) in spots.items():
        best = 0
        for r in np.arange(1.3, .2, -.02):
            lab, _ = label(clear >= r)
            # Do samego stanowiska dochodzi się na wprost, więc wystarczy okolica 0,9 m.
            near = lab[max(0, k - 18):k + 19, max(0, i - 18):i + 19]
            if lab[start] and (near == lab[start]).any():
                best = r
                break
        lines.append(f'{name}: przejście {2 * best:.2f} m')
    d.text((14, 8), f"{NAMES[key]}, wnętrze {shell['interior'][2] - shell['interior'][0]:.2f} × {shell['interior'][3] - shell['interior'][1]:.2f} m", fill=(20, 20, 20), font=font)
    side = Image.new('RGB', (size[0] + 330, max(size[1], 40 + 22 * (len(lines) + 12))), (250, 248, 244))
    side.paste(img, (0, 0))
    d = ImageDraw.Draw(side)
    y = 14
    for t in ['Najwęższe miejsce na drodze', 'od drzwi do stanowiska:', *lines, '', 'Obrys w ruchu (średnica):', *[f'{k.replace("_", " ")}: {2 * v:.2f} m' for k, v in BODIES.items()], '', 'Zielone: trasa kliknięciem,', 'żółte: sterowanie klawiszami.']:
        d.text((size[0] + 14, y), t, fill=(30, 30, 30), font=small)
        y += 21
    out.mkdir(parents=True, exist_ok=True)
    side.save(out / f'rzut_{key}.png')
    print(key, '; '.join(lines))


if __name__ == '__main__':
    village, out = Path(sys.argv[1]), Path(sys.argv[2])
    data = json.loads((village / 'wnetrza.json').read_text('utf8'))
    for key in 'GSW':
        draw(key, data, Path(sys.argv[3]) if len(sys.argv) > 3 else HERE.parents[2] / 'KERNEL_3D_zrodla/rozdzial2/robocze/modele', out)
