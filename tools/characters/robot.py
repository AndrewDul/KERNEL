"""Części wspólne robotów: szkielet, przeguby, dłonie, śruby. Wymiary zawsze podaje postać."""
import math
import numpy as np
from shapes import (AUTO, BACK, DOWN, FRONT, LEFT, RIGHT, UP, V, Loft, Path, R, Slab, frame, rot, unit)


def mirrored(s):
    return 'L' if s > 0 else 'R'


def skeleton(body, j):
    """Kości jak u Pixa. Wszystkie osie w spoczynku są zgodne z osiami postaci."""
    b = body.bone
    b('Root', '', (0, 0, 0))
    b('COG', 'Root', j['pelvis'])
    b('Pelvis', 'COG', j['pelvis'])
    b('Spine', 'COG', j['spine'])
    b('Torso', 'Spine', j['chest'])
    b('Neck', 'Torso', j['neck'])
    b('Head', 'Neck', j['head'])
    b('Socket_Overhead', 'Head', j['top'], True)
    b('Socket_Chest', 'Torso', j['front'], True)
    b('Socket_Back', 'Torso', j['back'], True)
    for s in (1, -1):
        k = mirrored(s)
        m = V(s, 1, 1)
        b(f'Shoulder_{k}', 'Torso', j['shoulder'] * m)
        b(f'UpperArm_{k}', f'Shoulder_{k}', j['arm'] * m)
        b(f'Elbow_{k}', f'UpperArm_{k}', j['elbow'] * m)
        b(f'Forearm_{k}', f'Elbow_{k}', (j['elbow'] * .6 + j['wrist'] * .4) * m)
        b(f'Wrist_{k}', f'Forearm_{k}', j['wrist'] * m)
        b(f'Hand_{k}', f'Wrist_{k}', j['wrist'] * m + V(0, -.004, 0))
    for s in (1, -1):
        k = mirrored(s)
        m = V(s, 1, 1)
        b(f'Hip_{k}', 'Pelvis', j['hip'] * m)
        b(f'Thigh_{k}', f'Hip_{k}', j['hip'] * m)
        b(f'Knee_{k}', f'Thigh_{k}', j['knee'] * m)
        b(f'LowerLeg_{k}', f'Knee_{k}', (j['knee'] * .7 + j['ankle'] * .3) * m)
        b(f'Ankle_{k}', f'LowerLeg_{k}', j['ankle'] * m)
        b(f'Foot_{k}', f'Ankle_{k}', j['ankle'] * m)


FINGERS = ('Index', 'Middle', 'Ring', 'Little')


def hand(body, s, wrist, size, back, joint, tip, count=4, fat=1.0, palm_paint=None, shell=None, finger=None):
    """Dłoń z palcami w dół, wnętrzem do środka i kciukiem do przodu. `size` to długość od nadgarstka."""
    k = mirrored(s)
    w = wrist * V(s, 1, 1)
    hb = f'Hand_{k}'
    lp = size * .40                      # śródręcze
    half = size * .148 * (count / 4) ** .5 * fat ** .5
    thick = size * .072 * fat
    body.add(f'dłoń_{k}', hb, Loft([
        R(0, thick * .62, half * .5), R(0, thick * .8, half * .62, .003), R(lp * .22, thick, half * .84, AUTO, p=2.6),
        R(lp * .62, thick * 1.12, half * 1.08, AUTO, p=3), R(lp * .92, thick * .98, half * 1.1, .006, p=3.4),
        R(lp, thick * .72, half * .98, .003, p=3.4), R(lp, 0)], at=w + V(0, -.006, 0), axis=DOWN), back, palm_paint)
    if shell:
        # Płytka na grzbiecie dłoni.
        body.add(f'grzbiet_{k}', hb, Loft([
            R(0, .001, .001), R(0, lp * .36, half * .80, .002, p=4), R(.0035, lp * .36, half * .80, .002, p=4),
            R(.0052, lp * .30, half * .68, .002, p=4), R(.0052, 0)],
            at=w + V(s * thick * .82, -.006 - lp * .56, 0), axis=frame((s, 0, 0), (0, 0, 1))), shell)
    grip = w + V(-s * (thick + .012 * fat), -.006 - lp * .82, .002)
    body.bone(f'Socket_Hand_{k}', hb, grip, True)
    lengths = {4: (.95, 1.04, .98, .80), 3: (.98, 1.05, .95)}[count]
    r = size * .046 * fat
    spread = np.linspace(.80, -.80, count) * half
    base_y = w[1] - .006 - lp - r * .35
    for i, z in enumerate(spread):
        name = FINGERS[i]
        total = size * .60 * lengths[i]
        cuts = (total * .40, total * .32, total * .28)
        y = base_y
        parent = hb
        ri = r * (1.0 if count == 3 else (1, 1.03, .98, .86)[i])
        for n, length in enumerate(cuts):
            bone = f'{name}_{n + 1}_{k}'
            at = V(w[0], y, z)
            body.bone(bone, parent, at)
            parent = bone
            q = ri * (1 - .08 * n)
            # Sworzeń zawiasu i człon palca.
            body.add(f'{bone}_oś', bone, Loft([
                R(-q * .98, 0), R(-q * .98, q * .72, f=q * .25), R(q * .98, q * .72, f=q * .25), R(q * .98, 0)],
                at=at, axis=FRONT), joint, chart=f'oś{n}_{body.name}', lods=(0, 1) if n else (0, 1), density=.8)
            last = n == 2
            gap = q * .34
            end = length - (0 if last else q * .30)
            rings = [R(gap, q * .5), R(gap, q * .86, f=q * .22), R(length * .5, q * 1.06, q * 1.02, AUTO),
                     *((R(end - q * .55, q * .96, f=AUTO), R(end, q * .62, f=q * .5), R(end, 0)) if last else
                       (R(end, q * .92, f=q * .25), R(end, 0)))]
            body.add(f'{bone}_człon', bone, Loft(rings, at=at, axis=DOWN), finger or (tip if last else back if shell is None else tip),
                     chart=f'palec{n}_{body.name}', finer=1.0)
            y -= length
    # Kciuk: z przodu dłoni, zgina się do jej wnętrza.
    at = w + V(-s * thick * .35, -.006 - lp * .30, half * .88)
    parent = hb
    aim = unit(V(-s * .20, -.80, .56))
    for n, length in enumerate((size * .24, size * .22)):
        bone = f'Thumb_{n + 1}_{k}'
        body.bone(bone, parent, at)
        parent = bone
        q = r * 1.08 * (1 - .08 * n)
        ax = frame(aim, (s, 0, 0))
        body.add(f'{bone}_oś', bone, Loft([
            R(-q, 0), R(-q, q * .74, f=q * .25), R(q, q * .74, f=q * .25), R(q, 0)], at=at, axis=frame(ax[:, 0])),
            joint, chart=f'oś0_{body.name}', density=.8, lods=(0, 1))
        last = n == 1
        end = length - (0 if last else q * .3)
        rings = [R(q * .3, q * .5), R(q * .3, q * .9, f=q * .22), R(length * .5, q * 1.08, f=AUTO),
                 *((R(end - q * .5, q * .95, f=AUTO), R(end, q * .6, f=q * .5), R(end, 0)) if last else
                   (R(end, q * .92, f=q * .25), R(end, 0)))]
        body.add(f'{bone}_człon', bone, Loft(rings, at=at, axis=ax), finger or (tip if last else back if shell is None else tip),
                 chart=f'kciuk{n}_{body.name}')
        at = at + aim * length
    return grip


def drum(body, name, bone, at, r, width, rim, face, cap=None, chart='', axis=LEFT, bolt=True, lods=(0, 1, 2)):
    """Przegub zawiasowy: bęben z dwoma stopniowanymi kołnierzami i śrubą osi po obu stronach."""
    h = width / 2
    f = r * .09

    def side(sign):
        rows = [R(h * .52, r * .80, f=f * .6), R(h * .58, r, f=f), R(h * .90, r, f=f), R(h * .97, r * .84, f=f * .6),
                R(h * .84, r * .78, f=f * .5), R(h * .84, r * .60, f=f * .5), R(h * 1.0, r * .55, f=f * .8)]
        if bolt:
            rows += [R(h * 1.0, r * .30, f=f * .5), R(h * 1.10, r * .26, f=f), R(h * 1.12, 0)]
        else:
            rows += [R(h * 1.02, r * .3, f=AUTO), R(h * 1.02, 0)]
        return [_flip(q, sign) for q in rows]

    def flange(T):
        if cap:
            d = np.abs(T.t) - h * .985
            T.fill((np.hypot(T.x, T.y) < r * .57) & (np.abs(T.t) > h * .8), cap)
            _ = d
    rows = side(-1)[::-1] + side(1)
    body.add(name, bone, Loft(rows, at=at, axis=axis), rim, flange, chart=chart, lods=lods)
    _ = face


def _flip(ring, sign):
    q = ring.q.copy()
    q[0] *= sign
    out = R(q[0], q[1], q[2], ring.f, (q[3], q[4]), q[5])
    return out


def screw(body, name, bone, at, normal, r=.0032, material='steel', lods=(0,), turn=20):
    """Śruba z łbem krzyżowym w płytkim gnieździe."""
    def cross(T):
        a, d = np.radians(T.th - turn), np.hypot(T.x, T.y)
        x, y = d * np.cos(a), d * np.sin(a)
        arm = np.minimum(np.maximum(np.abs(x) - r * .58, np.abs(y) - r * .15), np.maximum(np.abs(y) - r * .58, np.abs(x) - r * .15))
        slot = (arm < 0) & (T.t > r * .2)
        T.height -= slot * .0012
        T.cavity = np.maximum(T.cavity, slot.astype('f4'))
    body.add(name, bone, Loft([R(-r * .6, r * 1.02), R(r * .22, r * 1.0, f=r * .3), R(r * .46, r * .5, f=AUTO), R(r * .46, 0)],
                              at=at, axis=frame(normal)), material, cross, chart=f'śruba_{material}', lods=lods, density=2.2)


def rivet(body, name, bone, at, normal, r=.0032, material='steel', lods=(0,)):
    body.add(name, bone, Loft([R(-r * .5, r), R(r * .1, r, f=r * .4), R(r * .7, r * .62, f=AUTO), R(r * .78, 0)],
                              at=at, axis=frame(normal)), material, chart=f'nit_{material}', lods=lods, density=1.6)


def on(surface, u, v, out=0.0):
    """Punkt i normalna na powierzchni części, do osadzania śrub i lamp."""
    from shapes import normal_at
    n, _, _ = normal_at(surface, np.array([u]), np.array([v]))
    p = surface(np.array([u]), np.array([v]))[0]
    n = n[0]
    middle = surface(np.linspace(0, 1, 16, endpoint=False), np.full(16, v)).mean(0)
    if np.dot(n, p - middle) < 0:
        n = -n
    return p + n * out, n


def hit(surface, origin, direction):
    """Miejsce, w którym promień wchodzi w powierzchnię od zewnątrz, z normalną."""
    from shapes import normal_at
    d = unit(np.asarray(direction, float))
    o = np.asarray(origin, float)
    if not hasattr(surface, 'probe'):
        u, v = np.meshgrid(np.linspace(0, 1, 160, endpoint=False), np.linspace(.004, .996, 160))
        out = _outward(surface)
        surface.probe = u, v, normal_at(surface, u, v)[0] * out, surface(u, v), out
    u, v, n, p, out = surface.probe
    along = (p - o) @ d
    away = np.linalg.norm(p - o - along[..., None] * d, axis=-1)
    score = away + np.where(n @ d < -.05, 0, 10) + np.maximum(along - along.min(), 0) * 1e-4
    near = away < away[score < 10].min() + .004 if (score < 10).any() else away < .01
    pick = np.where(near & (score < 10), along + away * 4, 1e9)
    i = np.unravel_index(np.argmin(pick), pick.shape)
    uu, vv, step = u[i], v[i], 1 / 160
    for _ in range(24):
        cu, cv = np.meshgrid(uu + np.linspace(-1, 1, 5) * step, np.clip(vv + np.linspace(-1, 1, 5) * step, .002, .998))
        q = surface(cu, cv)
        w = np.linalg.norm(q - o - ((q - o) @ d)[..., None] * d, axis=-1)
        k = np.unravel_index(np.argmin(w), w.shape)
        uu, vv = cu[k], cv[k]
        step *= .6
    n = normal_at(surface, np.array([uu]), np.array([vv]))[0][0] * out
    return surface(np.array([uu]), np.array([vv]))[0], n


def conform(surface, axis, side=1):
    """Wysokość powierzchni wzdłuż osi (0, 1 albo 2) nad punktami, do nakładania blaszek i kratek."""
    u, v = np.meshgrid(np.linspace(0, 1, 220, endpoint=False), np.linspace(.002, .998, 220))
    p = surface(u, v).reshape(-1, 3)
    rest = [i for i in range(3) if i != axis]
    keep = p[:, axis] * side > np.median(p[:, axis] * side)
    p = p[keep]

    def height(a, b):
        q = np.stack([np.ravel(a), np.ravel(b)], 1)
        out = np.empty(len(q))
        for i in range(0, len(q), 2000):
            d = ((q[i:i + 2000, None] - p[None, :, rest]) ** 2).sum(-1)
            near = np.argpartition(d, 8, axis=1)[:, :8]
            w = 1 / (np.take_along_axis(d, near, 1) + 1e-9)
            out[i:i + 2000] = (p[near, axis] * w).sum(1) / w.sum(1)
        return out.reshape(np.shape(a))
    # Tablica, bo malowanie pyta o miliony punktów.
    lo, hi = p[:, rest].min(0), p[:, rest].max(0)
    gx, gy = np.linspace(lo[0], hi[0], 56), np.linspace(lo[1], hi[1], 56)
    table = height(*np.meshgrid(gx, gy, indexing='ij'))

    def fast(a, b):
        x = np.clip((np.asarray(a) - lo[0]) / (hi[0] - lo[0]) * 55, 0, 54.999)
        y = np.clip((np.asarray(b) - lo[1]) / (hi[1] - lo[1]) * 55, 0, 54.999)
        i, j = x.astype(int), y.astype(int)
        fx, fy = x - i, y - j
        return ((table[i, j] * (1 - fx) + table[i + 1, j] * fx) * (1 - fy) + (table[i, j + 1] * (1 - fx) + table[i + 1, j + 1] * fx) * fy)
    return fast


def _outward(surface):
    from shapes import normal_at
    us = np.linspace(0, 1, 12, endpoint=False)
    vs = np.full(12, surface.reference)
    n, _, _ = normal_at(surface, us, vs)
    ring = surface(us, vs)
    return np.sign(np.sum(n * (ring - ring.mean(0)))) or 1.0


def lamp(body, name, bone, at, axis, a, b, frame_material, light, depth=.006, p=4.0, rim=.0045, lens_lods=(0, 1, 2)):
    """Lampka w metalowej ramce: ramka z atlasu, a szybka z osobnego świecącego materiału."""
    body.add(f'{name}_ramka', bone, Loft([
        R(-depth, a + rim * 1.15, b + rim * 1.15, p=p), R(rim * .55, a + rim, b + rim, rim * .45, p=p),
        R(rim * .72, a + rim * .35, b + rim * .35, rim * .3, p=p), R(rim * .05, a, b, rim * .2, p=p), R(rim * .05, 0, p=p)],
        at=at, axis=axis), frame_material)
    body.add(f'{name}_światło', bone, Loft([
        R(0, a * 1.02, b * 1.02, p=p), R(rim * .34, a * .96, b * .96, rim * .3, p=p), R(rim * .52, a * .6, b * .6, AUTO, p=p), R(rim * .55, 0, p=p)],
        at=at, axis=axis), light, lods=lens_lods)


def light_material(color, strength):
    """Świecący materiał bez tekstury. Kolor w liniowym RGB."""
    top = max(color)
    e = [c / top for c in color]
    return {'emissiveFactor': e, 'extensions': {'KHR_materials_emissive_strength': {'emissiveStrength': strength}},
            'pbrMetallicRoughness': {'baseColorFactor': [*(c * .35 for c in e), 1], 'metallicFactor': 0.0, 'roughnessFactor': .22}}


def glass_material(alpha=.16, color=(1, 1, 1), roughness=.05):
    return {'alphaMode': 'BLEND', 'pbrMetallicRoughness': {'baseColorFactor': [*color, alpha], 'metallicFactor': 0.0, 'roughnessFactor': roughness}}


__all__ = [n for n in dir() if not n.startswith('_')]
_ = (Path, Slab, RIGHT, BACK, UP, rot, math)
