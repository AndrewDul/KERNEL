"""Wspólne dla klipów: rejestr, próbkowanie, znaczniki i zapis ruchu."""
import numpy as np
from motion import FPS, HANDS, Rig, bump, keys, matrix, quat, rx, ry, rz, wave, walk_feet, turn_feet


class Reel:
    """Zbiór klipów jednej postaci."""

    def __init__(self, stance, after=None):
        self.stance = {k: (HANDS[v] if isinstance(v, str) and v in HANDS else v) for k, v in stance.items()}
        self.after = after
        self.clips = {}

    def clip(self, name, length, loop=False, **meta):
        def register(function):
            self.clips[name] = (length, loop, meta, function)
            return function
        return register

    def sample(self, body, name):
        length, loop, meta, function = self.clips[name]
        n = int(round(length * FPS)) + 1
        t = np.arange(n) / FPS
        rig = Rig(body, self.stance)
        control = function(t, length)
        after = control.pop('after', None)

        def both(r):
            if self.after:
                self.after(r)
            if after:
                after(r)
        rig.solve(control, n, loop, both)
        return rig, meta


def tracks(rig):
    """Ścieżki do GLB i Blendera: pomija kości, które się nie ruszają."""
    out = {}
    for bone, m in rig.local.items():
        q = quat(m)
        if np.abs(q - np.array([0, 0, 0, 1])).max() > 2e-5:
            out[bone, 'rotation'] = q
    for bone, p in rig.move.items():
        parent = rig.parent[bone]
        rest = rig.rest[bone] - (rig.rest[parent] if parent else 0)
        if np.abs(p - rest).max() > 1e-6:
            out[bone, 'translation'] = np.array(p)
    for bone, s in rig.scale.items():
        out[bone, 'scale'] = np.array(s)
    return out


def pose_at(rig, i):
    """Ułożenie jednej klatki dla body.skin."""
    pose = {}
    for bone, m in rig.local.items():
        parent = rig.parent[bone]
        rest = rig.rest[bone] - (rig.rest[parent] if parent else 0)
        move = rig.move[bone][i] - rest if bone in rig.move else None
        scale = rig.scale[bone][i] if bone in rig.scale else None
        pose[bone] = (m[i], move, scale)
    return pose


def add(base, *parts):
    return np.asarray(base, float) + sum(np.asarray(p, float) for p in parts)


def vec(*parts):
    """Składa kolumny z krzywych i stałych."""
    n = max(np.size(p) for p in parts)
    return np.stack([np.broadcast_to(np.asarray(p, float).reshape(-1), n) for p in parts], 1)


def hands(t, *pairs, loop=None):
    return keys(t, *[(a, HANDS[b] if isinstance(b, str) else b) for a, b in pairs], loop=loop)


def turning(rest_x, t, T, angle, steps, lift, stance_l, stance_r):
    """Sterowanie stóp dla obrotu w miejscu, razem ze skrętem ciała do metadanych."""
    body, feet = turn_feet(t, T, angle, steps, lift)
    out = {}
    for k, base in (('L', np.asarray(stance_l, float)), ('R', np.asarray(stance_r, float))):
        rel, up = feet[k]
        s = 1 if k == 'L' else -1
        a = np.radians(rel)
        x, z = s * rest_x + base[0], base[2]
        px, pz = x * np.cos(a) + z * np.sin(a), -x * np.sin(a) + z * np.cos(a)
        out[f'foot_{k}'] = vec(px - s * rest_x, up, pz, up * 260, base[4] + rel, 0)
    return body, out


__all__ = ['Reel', 'tracks', 'pose_at', 'add', 'vec', 'hands', 'turning', 'keys', 'wave', 'bump', 'walk_feet', 'np', 'rx', 'ry', 'rz', 'matrix', 'HANDS', 'FPS']
