"""Cut-out rig for Pix: builds walk, dash and death sheets from the idle pose.

Usage: python3 -I rig.py <orig_dir> <out_dir>
"""
import math
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

SRC, OUT = sys.argv[1], sys.argv[2]
FS = 256
FEET = (128, 230)


def load(kind, d, i=0):
    im = Image.open(f"{SRC}/pix_{kind}_{d}.png").convert("RGBA")
    return np.asarray(im.crop((i * FS, 0, i * FS + FS, FS))).astype(np.float32)


def poly_mask(pts, size=FS):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m) > 0


def rect_mask(x0, y0, x1, y1):
    m = np.zeros((FS, FS), bool)
    m[y0:y1, x0:x1] = True
    return m


def component(mask, seed):
    """Keep only the 8-connected component of mask that contains seed (x, y)."""
    n, lab = cv2.connectedComponents(mask.astype(np.uint8), connectivity=8)
    v = lab[seed[1], seed[0]]
    return lab == v if v else mask


def luma(a):
    return 0.3 * a[..., 0] + 0.59 * a[..., 1] + 0.11 * a[..., 2]


def take(base, mask):
    p = base.copy()
    p[..., 3] *= mask
    return p


def to_img(a):
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def inpaint(body, hole, fill_alpha):
    """Paint over a hole in the body layer, so moving limbs do not reveal gaps."""
    rgb = np.clip(body[..., :3], 0, 255).astype(np.uint8)
    out = body.copy()
    if hole.any():
        rgb2 = cv2.inpaint(np.ascontiguousarray(rgb[..., ::-1]), hole.astype(np.uint8) * 255, 4, cv2.INPAINT_TELEA)[..., ::-1]
        out[..., :3] = np.where(hole[..., None], rgb2, out[..., :3])
        out[..., 3] = np.where(hole & fill_alpha, 255, np.where(hole, 0, out[..., 3]))
    return out


def shade(a, k, tint=(0, 0, 0)):
    """Darken a layer (for the far leg and far arm)."""
    o = a.copy()
    o[..., :3] = o[..., :3] * k + np.array(tint) * (1 - k)
    return o


def place(canvas, layer, pivot, angle=0.0, dx=0.0, dy=0.0, sx=1.0, sy=1.0, ox=0):
    """Rotate layer (deg, clockwise on screen) about pivot, scale, move, and composite."""
    img = to_img(layer) if isinstance(layer, np.ndarray) else layer
    w, h = canvas.size
    px, py = pivot
    a = math.radians(angle)
    c, s = math.cos(a), math.sin(a)
    # Forward map: p' = R*S*(p - pivot) + pivot + d (+ox for wide canvases).
    # PIL needs the inverse map from output to input.
    tx, ty = px + dx + ox, py + dy
    # inverse of R*S: S^-1 * R^-1
    ia, ib = c / sx, s / sx
    ic, id_ = -s / sy, c / sy
    coeffs = (ia, ib, px - ia * tx - ib * ty, ic, id_, py - ic * tx - id_ * ty)
    t = img.transform((w, h), Image.AFFINE, coeffs, resample=Image.BICUBIC)
    canvas.alpha_composite(t)


# ---------------------------------------------------------------- front / back
class FrontRig:
    def __init__(self, d):
        base = load("idle", d)
        self.d = d
        a = base[..., 3] > 8
        L = luma(base)
        if d == "down":
            legL = rect_mask(82, 191, 122, 234) & a
            legR = rect_mask(122, 191, 160, 234) & a
            legR &= ~((L < 95) & (np.arange(FS)[None, :] >= 147) & (np.arange(FS)[:, None] < 214))
            armL = component(rect_mask(56, 131, 96, 208) & a, (75, 170))
            armR = component(rect_mask(153, 131, 196, 208) & a, (172, 170))
            self.shoulder = ((93, 146), (160, 146))
        else:
            legL = rect_mask(83, 191, 123, 234) & a
            legR = rect_mask(124, 191, 163, 234) & a
            cable = (L < 85) & (np.arange(FS)[:, None] >= 196)
            legR &= ~cable
            legL &= ~(cable & (np.arange(FS)[None, :] >= 117))
            armL = component(rect_mask(57, 131, 97, 208) & a, (75, 170))
            armR = component(rect_mask(154, 131, 197, 208) & a, (175, 170))
            self.shoulder = ((94, 146), (161, 146))
        legL = component(legL, (100, 215))
        legR = component(legR, (140, 215))
        self.legs = [self._leg(base, legL), self._leg(base, legR)]
        for k, m in enumerate((legL, legR)):
            pts = np.argwhere(m)[:, ::-1].astype(np.int32)
            hull = np.zeros((FS, FS), np.uint8)
            cv2.fillConvexPoly(hull, cv2.convexHull(pts), 1)
            hole = (hull > 0) & ~m & (np.arange(FS)[:, None] > 196)
            self.legs[k] = inpaint(self.legs[k], hole, hole)
        self.legpiv = ((102, 200), (141, 200))
        self.arms = [take(base, armL), take(base, armR)]
        body = take(base, ~(legL | legR | armL | armR))
        hole = armL | armR
        torso = rect_mask(92, 132, 162, 190)
        self.body = inpaint(body, hole & torso, torso)
        self.base = base

    @staticmethod
    def _leg(base, m):
        """Leg layer plus a hidden stretch upwards so bobbing never opens a gap."""
        p = take(base, m)
        ys = np.where(m.any(1))[0]
        top = ys.min()
        for k in range(1, 9):
            row = p[top + 2].copy()
            p[top - k] = np.where(row[..., 3:4] > 0, row, p[top - k])
        return p

    def frame(self, ph, amp=1.0, canvas_w=FS, lean=0.0, ox=0, flail=0.0):
        """ph = walk phase in radians. Leg 0 swings forward when sin(ph) > 0."""
        cv = Image.new("RGBA", (canvas_w, FS), (0, 0, 0, 0))
        s = math.sin(ph)
        c = math.cos(ph)
        bob = -3.6 * abs(c) * amp  # body is highest when the legs pass each other
        sway = 2.2 * s * amp
        tilt = 2.6 * s * amp
        toward = 1 if self.d == "down" else -1  # forward foot comes closer to the camera
        for k, sign in ((0, 1), (1, -1)):
            ls = sign * s
            lift = 12.0 * max(0.0, sign * c) * amp
            fy = 4.5 * ls * amp * toward - lift
            sc = 1 + 0.07 * ls * amp * toward
            place(cv, self.legs[k], self.legpiv[k], angle=-sign * 4.0 * s * amp, dx=sway * 0.3 + 1.5 * sign * s * amp, dy=fy, sx=sc, sy=sc, ox=ox)
        # Body: bob, sway and a small tilt towards the planted leg.
        piv = FEET
        place(cv, self.body, piv, angle=tilt * 0.5 + lean, dx=sway, dy=bob, ox=ox)
        for k, sign in ((0, 1), (1, -1)):
            # Arms swing opposite to the leg on the same side.
            asw = -sign * s
            sh = self.shoulder[k]
            ang = (17 * asw * (1 if k == 0 else -1)) * amp
            dy = bob - 3.5 * max(0.0, asw * toward) * amp + 2.0 * max(0.0, -asw * toward) * amp
            sc = 1 + 0.08 * asw * toward * amp
            place(cv, self.arms[k], sh, angle=ang + tilt * 0.5 + lean + (flail if k == 0 else -flail), dx=sway, dy=dy, sx=sc, sy=sc, ox=ox)
        return cv


# ---------------------------------------------------------------- side (right)
class SideRig:
    def __init__(self):
        base = load("idle", "right")
        a = base[..., 3] > 8
        armpoly = [(121, 141), (127, 131), (147, 130), (153, 141), (153, 170), (159, 184), (158, 206),
                   (127, 207), (121, 187), (119, 160)]
        yy = np.arange(FS)[:, None]
        arm = poly_mask(armpoly) & a & ~((luma(base) > 105) & (yy >= 198))
        foot = component(rect_mask(110, 194, 176, 236) & a & ~arm & (np.arange(FS)[:, None] >= 194) & ((luma(base) > 70) | (np.arange(FS)[:, None] >= 203)), (142, 220))
        self.arm = take(base, arm)
        self.foot = take(base, foot)
        body = take(base, ~(arm | foot))
        torso = poly_mask([(104, 140), (175, 136), (176, 186), (160, 192), (118, 192), (104, 180)])
        hole = cv2.dilate((arm & torso).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0
        hole &= torso
        # Source the fill from plain beige only (no purple patches or dark rims).
        src_img = body.copy()
        L = luma(base)
        beige = torso & a & (L > 120) & (base[..., 0] > base[..., 2] + 8) & ~hole
        med = np.median(base[beige][:, :3], axis=0)
        bad = torso & ~beige & ~hole
        src_img[..., :3] = np.where(bad[..., None], med, src_img[..., :3])
        filled = inpaint(src_img, hole, torso)
        body[..., :3] = np.where(hole[..., None], filled[..., :3], body[..., :3])
        body[..., 3] = np.where(hole, filled[..., 3], body[..., 3])
        # Put back some surface grain so the patch is not a smooth smear.
        rgb = base[..., :3]
        blur = cv2.GaussianBlur(rgb, (0, 0), 2.0)
        grain = rgb - blur
        src = np.roll(grain, -36, axis=1)  # grain from the torso's back half
        body[..., :3] = np.where(hole[..., None], body[..., :3] + src * 0.9, body[..., :3])
        self.body = body
        self.torso_alpha = to_img(body).split()[3]
        self.shoulder = (137, 143)
        self.hip = (139, 189)
        self.footpiv = (140, 208)  # top centre of the boot
        self.base = base

    def leg(self, cv, hip, foot_xy, foot_rot, far, ox):
        """Dark shin from hip to boot, then the boot itself."""
        k = 0.55 if far else 1.0
        hx, hy = hip
        fx, fy = foot_xy
        d = ImageDraw.Draw(cv)
        col = tuple(int(v * k) for v in (52, 53, 61))
        hi = tuple(int(v * k) for v in (88, 90, 101))
        dark = tuple(int(v * k) for v in (34, 34, 41))
        d.line([(hx + ox, hy), (fx + ox, fy + 2)], fill=dark + (255,), width=15)
        d.line([(hx + ox - 1, hy), (fx + ox - 1, fy + 2)], fill=col + (255,), width=10)
        d.line([(hx + ox - 3, hy), (fx + ox - 3, fy + 2)], fill=tuple(int((a + b) / 2) for a, b in zip(col, hi)) + (255,), width=3)
        d.ellipse([hx + ox - 8, hy - 7, hx + ox + 8, hy + 7], fill=dark + (255,))
        layer = shade(self.foot, k, (20, 18, 30)) if far else self.foot
        place(cv, layer, self.footpiv, angle=foot_rot, dx=fx - self.footpiv[0], dy=fy - self.footpiv[1], ox=ox)

    def frame(self, ph, amp=1.0, canvas_w=FS, lean=0.0, ox=0, stride=21.0, flail=0.0):
        cv = Image.new("RGBA", (canvas_w, FS), (0, 0, 0, 0))
        s, c = math.sin(ph), math.cos(ph)
        bob = -3.8 * abs(c) * amp
        hip = (self.hip[0] + lean * 0.4, self.hip[1] + bob)
        feet = []
        for sign in (1, -1):
            ls = sign * s
            lift = 13.0 * max(0.0, sign * c) * amp
            fx = self.footpiv[0] + stride * ls * amp
            fy = self.footpiv[1] - lift
            rot = (-14 * sign * c if sign * c > 0 else 10 * ls) * amp * 0.8
            feet.append((fx, fy, rot))
        # Far limbs (behind the body) first: leg 1 and the far arm.
        arm_far = -(-1) * s  # far arm swings with leg 0
        self.leg(cv, (hip[0] - 2, hip[1]), feet[1][:2], feet[1][2], True, ox)
        place(cv, shade(self.arm, 0.5, (20, 18, 30)), self.shoulder, angle=-40 * arm_far * amp + lean - 4 + flail * 0.8,
              dx=-3 + lean * 0.3, dy=bob - 1, ox=ox)
        self.leg(cv, hip, feet[0][:2], feet[0][2], False, ox)
        place(cv, self.body, FEET, angle=lean, dx=0, dy=bob, ox=ox)
        arm_near = -s  # near arm swings against near leg (leg 0)
        # Soft shadow of the near arm on the torso.
        sh = Image.new("RGBA", cv.size, (0, 0, 0, 0))
        place(sh, self.arm, self.shoulder, angle=-42 * arm_near * amp + lean - flail, dx=lean * 0.3 + 3, dy=bob + 1, ox=ox)
        al = sh.split()[3].filter(ImageFilter.GaussianBlur(3))
        body_al = cv.split()[3]
        al = Image.fromarray((np.asarray(al, np.float32) * np.asarray(body_al, np.float32) / 255 * 0.45).astype(np.uint8))
        shadow = Image.new("RGBA", cv.size, (10, 6, 20, 0))
        shadow.putalpha(al)
        cv.alpha_composite(shadow)
        place(cv, self.arm, self.shoulder, angle=-42 * arm_near * amp + lean - flail, dx=lean * 0.3, dy=bob, ox=ox)
        return cv


def mirror(img):
    return ImageOps.mirror(img)


def speed_lines(img, n, ph, left=True):
    """Short motion streaks behind Pix while dashing (side views)."""
    d = ImageDraw.Draw(img)
    cols = [(0, 240, 255), (180, 90, 255), (0, 240, 255)]
    for k, (y, ln) in enumerate(((120, 60), (150, 44), (178, 70))):
        al = int(150 * n)
        off = (ph * 37 + k * 13) % 14
        x1 = 100 - off
        x0 = x1 - ln * n
        if not left:
            x0, x1 = 256 - x1, 256 - x0
        d.line([(x0, y), (x1, y)], fill=cols[k] + (al,), width=3)
    return img


def sheet(frames):
    w = frames[0].size[0]
    out = Image.new("RGBA", (w * len(frames), FS), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        out.paste(f, (i * w, 0))
    return out


def flash(img, k):
    """Blend towards white (hit flash)."""
    a = np.asarray(img).astype(np.float32)
    a[..., :3] = a[..., :3] * (1 - k) + 255 * k
    return to_img(a)


def lights(img, k):
    """Dim the cyan lights (eyes, antenna bulb) to k (1 = on, 0 = off)."""
    a = np.asarray(img).astype(np.float32)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    cyan = (g > 120) & (b > 120) & (r < 0.6 * g)
    dark = np.stack([r * 0.25 + 12, g * 0.18 + 14, b * 0.22 + 24], -1)
    m = cyan[..., None]
    a[..., :3] = np.where(m, a[..., :3] * k + dark * (1 - k), a[..., :3])
    return to_img(a)


def sparks(img, t, seed):
    rng = np.random.default_rng(seed)
    d = ImageDraw.Draw(img)
    for _ in range(9):
        cx, cy = img.size[0] / 2 + rng.uniform(-30, 30), rng.uniform(120, 200)
        ang = rng.uniform(0, 2 * math.pi)
        r0 = 4 + t * rng.uniform(20, 45)
        al = int(255 * max(0.0, 1 - t))
        x0, y0 = cx + math.cos(ang) * r0, cy + math.sin(ang) * r0
        x1, y1 = cx + math.cos(ang) * (r0 + 7), cy + math.sin(ang) * (r0 + 7)
        d.line([(x0, y0), (x1, y1)], fill=(255, 230, 120, al), width=2)
    return img


def death(rig_frame, direction):
    """Hit, knees buckle, topple over, bounce, lights go out. 512-wide frames, feet at (256, 230)."""
    W, OX = 512, 128
    fall_dir = {"right": -1, "left": 1, "down": 1, "up": -1}[direction]  # side views fall backwards
    keys = [
        # (pose phase, amp, lean, sink, squash, flash, lights, sparks t)
        (0.0, 0.0, -5, 0, 1.00, 0.85, 1.0, None),
        (0.0, 0.0, -9, 0, 0.97, 0.35, 0.8, 0.0),
        (0.0, 0.0, -6, 2, 0.95, 0.0, 1.0, 0.3),
        (0.0, 0.0, 4, 6, 0.90, 0.0, 0.4, 0.6),
        (0.0, 0.0, 10, 9, 0.88, 0.0, 0.9, 0.9),
        (0.0, 0.0, 22, 9, 0.90, 0.0, 0.3, None),
        (0.0, 0.0, 42, 8, 0.93, 0.0, 0.6, None),
        (0.0, 0.0, 68, 6, 0.96, 0.0, 0.2, None),
        (0.0, 0.0, 88, 4, 1.00, 0.0, 0.5, None),
        (0.0, 0.0, 80, 0, 1.00, 0.0, 0.15, 0.0),
        (0.0, 0.0, 88, 0, 1.00, 0.0, 0.35, 0.5),
        (0.0, 0.0, 90, 0, 1.00, 0.0, 0.0, None),
        (0.0, 0.0, 90, 0, 1.00, 0.0, 0.0, None),
    ]
    FLAIL = [25, 38, 22, 6, 4, 28, 45, 52, 40, 58, 24, 12, 10]
    frames = []
    for n, (ph, amp, lean, sink, squash, fl, li, sp) in enumerate(keys):
        pose = rig_frame(ph, amp, canvas_w=W, ox=OX, flail=FLAIL[n])
        img = Image.new("RGBA", (W, FS), (0, 0, 0, 0))
        ang = lean * fall_dir
        # Recoil is always "backwards"; the fall pivots on the feet.
        a = math.radians(ang)
        place(img, pose, (256, 230), angle=ang, dy=sink, sy=squash)
        bb = img.getbbox()
        if bb and abs(lean) > 30:
            # Rest on the ground: lift or drop so the lowest point sits on the floor line.
            dy = 232 - bb[3]
            if n == 9:
                dy -= 6  # small bounce
            if dy:
                img2 = Image.new("RGBA", (W, FS), (0, 0, 0, 0))
                img2.alpha_composite(img, (0, int(dy)) if dy > 0 else (0, 0), (0, 0) if dy > 0 else (0, int(-dy)))
                img = img2
        if fl:
            img = flash(img, fl)
        img = lights(img, li)
        if sp is not None:
            img = sparks(img, sp, n)
        frames.append(img)
    return frames


def main():
    front = {d: FrontRig(d) for d in ("down", "up")}
    side = SideRig()

    def side_frame(d):
        if d == "right":
            return side.frame
        return lambda *a, **k: mirror(side.frame(*a, **k))

    out = {}
    for d in ("down", "up", "left", "right"):
        rf = front[d].frame if d in front else side_frame(d)
        # Walk: 8 frames, one full stride per loop.
        walk = [rf(2 * math.pi * i / 8) for i in range(8)]
        # Dash: 6 frames, a fast sprint with a forward lean and bigger arm swing.
        dash = []
        for i in range(6):
            ph = 2 * math.pi * i / 6 * 1.0
            if d in front:
                f = front[d].frame(ph, amp=1.6)
            else:
                f = side.frame(ph, amp=1.35, lean=13, stride=24)
                f = speed_lines(f, 0.4 + 0.6 * math.sin(math.pi * (i + 1) / 7), i, left=True)
                if d == "left":
                    f = mirror(f)
            dash.append(f)
        out[d] = (walk, dash, death(rf, d))
        sheet(walk).save(f"{OUT}/pix_walk_{d}.png", optimize=True)
        sheet(dash).save(f"{OUT}/pix_dash_{d}.png", optimize=True)
        sheet(out[d][2]).save(f"{OUT}/pix_death_{d}.png", optimize=True)


main()
