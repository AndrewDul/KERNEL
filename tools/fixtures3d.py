"""Give the wall fixtures real depth: the flat, wall-projected sprites from assets/foundry are pushed out
of the wall plane with a solid edge, standing pieces lean against the wall with their foot on the floor,
and everything gets a contact shadow on the wall and floor.

Usage: python3 -I fixtures3d.py <foundry_dir_with_flat_sources> <out_dir>
Writes fixture3d-<name>-<L|R>.png sheets and fixtures3d.json (frame size, pads, placement)."""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
os.makedirs(OUT, exist_ok=True)
# name: (w, h, frames) as in src/art/foundry.ts
FIX = {'turbine': (220, 206, 8), 'loom': (142, 185, 8), 'display': (287, 150, 8), 'vent': (151, 110, 1),
       'logic': (144, 112, 1), 'gpu': (176, 94, 1), 'fracture': (64, 126, 1),
       'files': (88, 72, 1), 'html': (88, 72, 1), 'excel': (88, 72, 1)}
# How each piece sits: lean = how far its foot stands out from the wall (px), thick = slab thickness,
# off = gap between wall and back, bottom = height of its foot above the floor (0 = stands on the floor).
STYLE = {
    'turbine': dict(lean=0, thick=20, off=0, bottom=60),
    'loom': dict(lean=0, thick=14, off=0, bottom=34),
    'display': dict(lean=34, thick=12, off=2, bottom=0),
    'vent': dict(lean=0, thick=8, off=0, bottom=64),
    'logic': dict(lean=30, thick=7, off=2, bottom=0),
    'gpu': dict(lean=26, thick=16, off=2, bottom=0),
    'fracture': dict(lean=0, thick=0, off=0, bottom=68),
    'files': dict(lean=22, thick=10, off=1, bottom=0),
    'html': dict(lean=22, thick=10, off=1, bottom=0),
    'excel': dict(lean=22, thick=10, off=1, bottom=0),
}


def sample(img, X, Y):
    """Bilinear sample of an RGBA float image at float coordinates (outside = transparent)."""
    H, W = img.shape[:2]
    x0 = np.floor(X).astype(int); y0 = np.floor(Y).astype(int)
    fx = (X - x0)[..., None]; fy = (Y - y0)[..., None]
    out = np.zeros(X.shape + (4,), np.float32)
    for dy in (0, 1):
        for dx in (0, 1):
            xi = x0 + dx; yi = y0 + dy
            ok = (xi >= 0) & (xi < W) & (yi >= 0) & (yi < H)
            wgt = (fx if dx else 1 - fx) * (fy if dy else 1 - fy)
            v = np.zeros(X.shape + (4,), np.float32)
            v[ok] = img[yi[ok], xi[ok]]
            out += v * wgt
    return out


def build(name, side):
    w, h, frames = FIX[name]
    st = STYLE[name]
    sheet = np.asarray(Image.open(os.path.join(SRC, f'fixture-{name}-{side}.png')).convert('RGBA'), np.float32) / 255
    fh = h + (w + 1) // 2
    pmax = st['lean'] + st['thick'] + st['off']
    sgn = -1 if side == 'L' else 1           # direction of the wall normal on screen: (sgn, +0.5) per px
    padL = pmax + 10 if side == 'L' else 8
    padR = 8 if side == 'L' else pmax + 10
    padT = 6
    padB = int(pmax / 2) + 16
    FW, FH = w + padL + padR, fh + padT + padB
    out_frames = []
    hole = None
    if name == 'turbine':
        # The blade disc of the flat art (pixels that change between frames) becomes the opening.
        fr = [sheet[:, f * w:(f + 1) * w] for f in range(frames)]
        var = np.zeros(fr[0].shape[:2], bool)
        for f2 in fr[1:]:
            var |= np.abs(f2[..., :3] - fr[0][..., :3]).sum(-1) > 0.12
        Y, X = np.mgrid[0:sheet.shape[0], 0:w].astype(np.float32)
        V = Y - (X / 2 if side == 'L' else (w - X) / 2)
        cu, cv = X[var].mean(), V[var].mean()
        ru = (X[var].max() - X[var].min()) / 2 + 3
        rv = (V[var].max() - V[var].min()) / 2 + 3
        rr = max(ru, rv)
        opening = ((((X - cu) / rr) ** 2 + ((V - cv) / rr) ** 2) <= 1).astype(np.float32)
        hole = opening
        fan_blades = []
        for f in range(frames):
            S4 = 4
            R = int(rr) * S4
            disc = Image.new('RGBA', (2 * R + 8, 2 * R + 8), (0, 0, 0, 0))
            dd = ImageDraw.Draw(disc)
            c0 = R + 4
            dd.ellipse([c0 - R, c0 - R, c0 + R, c0 + R], fill=(14, 22, 34, 255))
            dd.ellipse([c0 - R + 10, c0 - R + 10, c0 + R - 10, c0 + R - 10], outline=(40, 52, 66, 255), width=6)
            n = 9
            rot = f * (2 * np.pi / n) / frames
            for k in range(n):
                a0 = rot + k * 2 * np.pi / n
                pts = []
                for t in np.linspace(0, 1, 12):
                    ang = a0 + t * 0.30 + 0.10 * t * t
                    rr = 26 * S4 + t * 0
                    pts.append((c0 + np.cos(ang) * R * 0.86, c0 + np.sin(ang) * R * 0.86))
                inner = [(c0 + np.cos(a0 + 0.25) * 16 * S4, c0 + np.sin(a0 + 0.25) * 16 * S4)]
                poly = inner + pts
                dd.polygon(poly, fill=(104, 124, 146, 255))
                dd.line(pts[:6], fill=(160, 190, 210, 255), width=5)
            dd.ellipse([c0 - 16 * S4, c0 - 16 * S4, c0 + 16 * S4, c0 + 16 * S4], fill=(70, 214, 222, 255))
            dd.ellipse([c0 - 7 * S4, c0 - 7 * S4, c0 + 7 * S4, c0 + 7 * S4], fill=(30, 120, 130, 255))
            disc = disc.resize((disc.width // S4, disc.height // S4), Image.LANCZOS)
            # Project onto the wall plane (2:1 shear) at the opening.
            arr = np.zeros((sheet.shape[0], w, 4), np.float32)
            dsc = np.asarray(disc, np.float32) / 255
            du = X - cu + dsc.shape[1] / 2
            dv = V - cv + dsc.shape[0] / 2
            arr = sample(dsc, du, dv)
            arr[..., 3] *= opening
            fan_blades.append(arr)
    ys, xs = np.mgrid[0:FH, 0:FW].astype(np.float32)
    for f in range(frames):
        src = sheet[:, f * w:(f + 1) * w]
        # Height above the foot for a source pixel (u, v): the wall face is sheared 2:1.
        def height(u, v):
            base = h + (u / 2 if side == 'L' else (w - u) / 2)
            return base - v

        def prot(u, v, extra):
            t = np.clip(height(u, v) / h, 0, 1)
            return st['off'] + st['lean'] * (1 - t) + extra

        def slab(img, thick, base_extra):
            layers = []
            steps = max(1, thick)
            for k in range(steps + 1):
                extra = base_extra + thick * k / steps
                u = xs - padL; v = ys - padT
                for _ in range(3):
                    p = prot(u, v, extra)
                    u = xs - padL - sgn * p
                    v = ys - padT - p / 2
                layers.append((k == steps, sample(img, u, v)))
            return layers

        if name == 'turbine' and hole is not None:
            # The spinning blades sit deep inside the housing: housing with a hole on top, blades behind.
            # Blades drawn deep inside the ring; the housing keeps its ring around the opening.
            blades = fan_blades[f]
            housing = sheet[:, 0:w].copy(); housing[..., 3] *= (1 - opening)
            hole_back = opening
            back = np.zeros_like(src); back[..., :3] = 0.03; back[..., 3] = hole_back
            layer_list = slab(back, 1, 0) + slab(blades, 1, 5) + slab(housing, st['thick'], 0)
        else:
            layer_list = slab(src, st['thick'], 0)
        acc = np.zeros((FH, FW, 4), np.float32)
        for n, (front, lay) in enumerate(layer_list):
            col = lay.copy()
            if not front:
                # The edge: shaded metal taken from the picture itself, lighter towards the front.
                k = 0.45 + 0.25 * (n % 21) / 20
                col[..., :3] = col[..., :3] * k + np.array([0.07, 0.08, 0.10], np.float32)
            a = col[..., 3:4]
            acc[..., :3] = col[..., :3] * a + acc[..., :3] * (1 - a)
            acc[..., 3:4] = a + acc[..., 3:4] * (1 - a)
        # A soft rim light on the top/outer edge of the front face makes it read as a separate piece.
        img = Image.fromarray((np.clip(acc, 0, 1) * 255).astype(np.uint8), 'RGBA')
        # Contact shadow: the silhouette pressed onto the wall (behind) and a dark pool on the floor.
        alpha = img.split()[3]
        sh = Image.new('RGBA', img.size, (6, 8, 14, 0))
        sh.putalpha(alpha.filter(ImageFilter.GaussianBlur(5)).point(lambda a: int(a * 0.55)))
        shadow = Image.new('RGBA', img.size, (0, 0, 0, 0))
        shadow.alpha_composite(sh, (int(-sgn * 4), -2))
        if st['bottom'] == 0:
            floor = Image.new('L', img.size, 0)
            fl = np.zeros((FH, FW), np.float32)
            # Floor pool under the foot: a band along the wall base, pushed out by the lean.
            for u in range(0, w, 2):
                bx = padL + u + sgn * (st['lean'] + st['thick']) * 0.6
                by = padT + h + (u / 2 if side == 'L' else (w - u) / 2) + (st['lean'] + st['thick']) * 0.3
                if src[:, u, 3].max() < 0.1:
                    continue
                yy, xx = int(by), int(bx)
                if 0 <= yy < FH and 0 <= xx < FW:
                    fl[max(0, yy - 3):yy + 4, max(0, xx - 3):xx + 4] = 1
            floor = Image.fromarray((fl * 255).astype(np.uint8), 'L').filter(ImageFilter.GaussianBlur(6))
            pool = Image.new('RGBA', img.size, (4, 6, 12, 0))
            pool.putalpha(floor.point(lambda a: int(a * 0.7)))
            shadow.alpha_composite(pool)
        frame = Image.new('RGBA', img.size, (0, 0, 0, 0))
        frame.alpha_composite(shadow)
        frame.alpha_composite(img)
        out_frames.append(frame)
    res = Image.new('RGBA', (FW * frames, FH), (0, 0, 0, 0))
    for f, fr in enumerate(out_frames):
        res.alpha_composite(fr, (f * FW, 0))
    res.save(os.path.join(OUT, f'fixture3d-{name}-{side}.png'), optimize=True)
    return dict(w=w, h=h, frames=frames, fw=FW, fh=FH, padL=padL, padR=padR, padT=padT, padB=padB, bottom=st['bottom'])


meta = {}
for name in FIX:
    for side in ('L', 'R'):
        meta[f'{name}-{side}'] = build(name, side)
json.dump(meta, open(os.path.join(OUT, 'fixtures3d.json'), 'w'), indent=1)
print('fixtures3d ok', len(meta))
