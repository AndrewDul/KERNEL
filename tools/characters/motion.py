"""Ruch: krzywe w czasie, IK rąk i nóg, wahadła i sprężyny. Wynik to próbki obrotów kości.

Kości w spoczynku mają osie postaci, więc kąty czyta się wprost: X pochyla do przodu, Y skręca w lewo
postaci, Z przechyla na prawy bok. Zawiasy łokci i kolan obracają się tylko wokół własnej osi.
"""
import math
import numpy as np
from shapes import unit

FPS = 30


# --- krzywe ---
def keys(t, *pairs, loop=None):
    """Gładka krzywa przez klucze (czas, wartość) bez przestrzeleń. Z `loop` domyka się w pętlę."""
    x = np.array([p[0] for p in pairs], float)
    y = np.array([np.asarray(p[1], float) for p in pairs])
    if len(x) == 1:
        return np.repeat(y[:1], len(t), 0)
    if loop:
        if abs(x[0] + loop - x[-1]) < 1e-6:
            x, y = x[:-1], y[:-1]
        x = np.concatenate([x - loop, x, x + loop])
        y = np.concatenate([y, y, y])
    h = np.diff(x)
    shape = (-1,) + (1,) * (y.ndim - 1)
    d = np.diff(y, axis=0) / h.reshape(shape)
    m = np.zeros_like(y)
    w1 = (2 * h[1:] + h[:-1]).reshape(shape)
    w2 = (h[1:] + 2 * h[:-1]).reshape(shape)
    same = d[1:] * d[:-1] > 0
    safe = np.where(same, d[1:] * d[:-1], 1)
    m[1:-1] = np.where(same, (w1 + w2) * safe / np.where(same, w1 * d[1:] + w2 * d[:-1], 1), 0)
    tt = np.clip(t, x[0], x[-1])
    i = np.clip(np.searchsorted(x, tt, 'right') - 1, 0, len(h) - 1)
    s = ((tt - x[i]) / h[i]).reshape(shape)
    hh = h[i].reshape(shape)
    return (y[i] * (1 + 2 * s) * (1 - s) ** 2 + m[i] * hh * s * (1 - s) ** 2
            + y[i + 1] * s ** 2 * (3 - 2 * s) + m[i + 1] * hh * s ** 2 * (s - 1))


def wave(t, period, phase=0.0):
    return np.sin(2 * math.pi * (t / period + phase))


def bump(t, a, b, c=None, d=None):
    """0 → 1 między a i b, z powrotem do 0 między c i d."""
    s = np.clip((t - a) / max(b - a, 1e-6), 0, 1)
    out = s * s * (3 - 2 * s)
    if c is not None:
        q = np.clip((t - c) / max(d - c, 1e-6), 0, 1)
        out = out * (1 - q * q * (3 - 2 * q))
    return out


def drift(t, T, seed, speed=1.0):
    """Powolny nieregularny ruch, który domyka się w pętlę długości T."""
    rng = np.random.default_rng(seed)
    out = 0
    for k in range(1, 5):
        out = out + rng.normal() / k * np.sin(2 * math.pi * (round(k * speed) or 1) * t / T + rng.random() * 6.28)
    return out * .5


# --- macierze (n, 3, 3) ---
def rx(a):
    return _axis(a, 0)


def ry(a):
    return _axis(a, 1)


def rz(a):
    return _axis(a, 2)


def _axis(degrees, k):
    a = np.radians(np.atleast_1d(np.asarray(degrees, float)))
    c, s = np.cos(a), np.sin(a)
    m = np.zeros((len(a), 3, 3))
    i, j = [(1, 2), (2, 0), (0, 1)][k]
    m[:, k, k] = 1
    m[:, i, i] = m[:, j, j] = c
    m[:, i, j], m[:, j, i] = -s, s
    return m


def euler(e):
    """Obrót (X, Y, Z): najpierw przechył, potem pochylenie, na końcu skręt."""
    e = np.asarray(e, float)
    return ry(e[:, 1]) @ rx(e[:, 0]) @ rz(e[:, 2])


def T_(m):
    return np.swapaxes(m, 1, 2)


def mv(m, v):
    return np.einsum('nij,nj->ni', m, np.broadcast_to(v, (len(m), 3)))


def between(a, b):
    """Najkrótszy obrót z kierunku a do b."""
    a, b = np.broadcast_arrays(unit(a), unit(b))
    v = np.cross(a, b)
    c = np.sum(a * b, -1)
    k = np.zeros((len(a), 3, 3))
    k[:, 0, 1], k[:, 0, 2], k[:, 1, 2] = -v[:, 2], v[:, 1], -v[:, 0]
    k[:, 1, 0], k[:, 2, 0], k[:, 2, 1] = v[:, 2], -v[:, 1], v[:, 0]
    return np.eye(3) + k + k @ k * (1 / np.maximum(1 + c, 1e-4))[:, None, None]


def quat(m):
    """Kwaterniony x, y, z, w bez skoków znaku."""
    n = len(m)
    q = np.zeros((n, 4))
    d = np.stack([m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], m[:, 1, 1] - m[:, 0, 0] - m[:, 2, 2], m[:, 2, 2] - m[:, 0, 0] - m[:, 1, 1], m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]], 1)
    k = np.argmax(d, 1)
    for i in range(n):
        a = m[i]
        big = math.sqrt(max(d[i, k[i]] + 1, 1e-12)) * 2
        if k[i] == 3:
            q[i] = [(a[2, 1] - a[1, 2]) / big, (a[0, 2] - a[2, 0]) / big, (a[1, 0] - a[0, 1]) / big, big / 4]
        elif k[i] == 0:
            q[i] = [big / 4, (a[0, 1] + a[1, 0]) / big, (a[0, 2] + a[2, 0]) / big, (a[2, 1] - a[1, 2]) / big]
        elif k[i] == 1:
            q[i] = [(a[0, 1] + a[1, 0]) / big, big / 4, (a[1, 2] + a[2, 1]) / big, (a[0, 2] - a[2, 0]) / big]
        else:
            q[i] = [(a[0, 2] + a[2, 0]) / big, (a[1, 2] + a[2, 1]) / big, big / 4, (a[1, 0] - a[0, 1]) / big]
    q = unit(q)
    if q[0, 3] < 0:
        q[0] *= -1
    for i in range(1, n):
        if np.dot(q[i], q[i - 1]) < 0:
            q[i] *= -1
    return q


def matrix(q):
    x, y, z, w = np.moveaxis(q, -1, 0)
    return np.stack([np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
                     np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
                     np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


def mix(a, b, w):
    qa, qb = quat(a), quat(b)
    s = np.where(np.sum(qa * qb, 1) < 0, -1, 1)[:, None]
    w = np.broadcast_to(w, len(qa))[:, None]
    return matrix(unit(qa * (1 - w) + qb * s * w))


def twist_y(m):
    """Rozkłada obrót na skręt wokół Y i resztę: m = skręt @ reszta."""
    q = quat(m)
    t = np.zeros_like(q)
    t[:, 1], t[:, 3] = q[:, 1], q[:, 3]
    t = matrix(unit(t + np.array([0, 0, 0, 1e-9])))
    return t, T_(t) @ m


# --- wtórny ruch ---
def spring(x, hertz=2.2, damping=.35, loop=False):
    """Masa na sprężynie, która goni krzywą z opóźnieniem i lekko ją przestrzeliwuje."""
    x = np.asarray(x, float)
    w = 2 * math.pi * hertz
    steps = 4
    dt = 1 / FPS / steps
    passes = 4 if loop else 1
    y, v = x[0].copy() if x.ndim > 1 else float(x[0]), 0 * x[0]
    out = np.empty_like(x)
    n = len(x) - 1 if loop else len(x)
    for _ in range(passes):
        for i in range(n):
            goal = x[i]
            for _ in range(steps):
                v = v + (w * w * (goal - y) - 2 * damping * w * v) * dt
                y = y + v * dt
            out[i] = y
    if loop:
        out[-1] = out[0]
    return out


def pendulum(pivot, length, rest, damping=.16, loop=False, gravity=4.9, stiff=0.0):
    """Kierunek zwisu ciężarka zawieszonego w ruchomym punkcie. Jednostki modelu, więc g = 4,9."""
    steps = 6
    dt = 1 / FPS / steps
    n = len(pivot)
    rest = np.broadcast_to(rest, (n, 3))
    m = n - 1 if loop else n
    at = lambda i: pivot[i % m] if loop else pivot[min(i, n - 1)]
    d = rest[0].copy()
    p = pivot[0] + d * length
    v = np.zeros(3)
    out = np.empty((n, 3))
    w = math.sqrt(gravity / length)
    for _ in range(5 if loop else 1):
        shift = 0
        for i in range(m):
            a, b = at(i), at(i + 1)
            r = rest[min(i, n - 1)]
            for k in range(steps):
                o = a + (b - a) * (k / steps)
                force = r * gravity * (1 + stiff) - 2 * damping * w * (v - (b - a) * FPS * 0)
                v = v + force * dt
                q = p + v * dt
                d = unit(q - o)
                new = o + d * length
                v = (new - p) / dt
                p = new
            out[i] = unit(p - b)
        _ = shift
    if loop:
        out[-1] = out[0]
    return out


# --- ułożenia dłoni: zgięcia palców (po trzy na palec), kciuk (opozycja, zgięcie 1 i 2), rozstaw ---
def _hand(index, middle=None, ring=None, little=None, thumb=(0, 0, 0), spread=0):
    middle = middle or index
    ring = ring or middle
    little = little or ring
    return np.array([*index, *middle, *ring, *little, *thumb, spread], float)


HANDS = {
    'open': _hand((4, 6, 4), thumb=(0, 0, 0), spread=7), 'flat': _hand((0, 2, 0), thumb=(12, 6, 4)),
    'relaxed': _hand((14, 20, 12), (20, 26, 16), (25, 30, 18), (30, 34, 20), (16, 14, 12), 3),
    'cup': _hand((26, 30, 18), (28, 34, 20), (30, 36, 20), (32, 38, 22), (30, 20, 16), 6),
    'fist': _hand((78, 88, 52), (82, 90, 54), (84, 92, 54), (86, 92, 54), (58, 34, 40)),
    'rod': _hand((62, 74, 48), (66, 76, 50), (68, 78, 50), (70, 80, 52), (52, 34, 34)),
    'handle': _hand((58, 70, 40), (60, 72, 42), (62, 72, 42), (62, 72, 42), (44, 30, 30)),
    'lever': _hand((52, 62, 36), (54, 64, 38), (56, 64, 38), (56, 64, 38), (46, 28, 26)),
    'point': _hand((2, 4, 2), (76, 86, 50), (82, 90, 52), (84, 92, 52), (56, 36, 42)),
    'pinch': _hand((46, 44, 20), (34, 38, 22), (28, 34, 22), (22, 32, 22), (50, 22, 16), 4),
    'cloth': _hand((50, 52, 30), (54, 56, 32), (56, 58, 34), (58, 60, 34), (48, 26, 24)),
}
FINGERS = ('Index', 'Middle', 'Ring', 'Little')


class Rig:
    """Liczy ułożenie wszystkich kości ze sterowania. Tablice mają po jednym wierszu na klatkę."""

    def __init__(self, body, stance):
        self.body = body
        self.rest = {k: v.at for k, v in body.bones.items()}
        self.parent = {k: v.parent for k, v in body.bones.items()}
        self.stance = stance

    def solve(self, control, n, loop=False, after=None):
        c = {}
        for source in (self.stance, control):
            for k, v in source.items():
                v = HANDS[v] if isinstance(v, str) and v in HANDS else v
                v = np.asarray(v, float) if not isinstance(v, str) else v
                c[k] = v
        self.n, self.c, self.loop = n, c, loop
        self.R, self.P, self.local, self.move, self.scale = {}, {}, {}, {}, {}
        for bone in self.body.bones:
            if bone not in self.R:
                self._bone(bone)
        if after:
            after(self)
        return self

    def get(self, name, width=None, default=0.0):
        v = self.c.get(name)
        if v is None:
            v = np.full(width or 1, default)
        v = np.asarray(v, float)
        if width:
            if v.ndim == 1 and len(v) == width and not (self.n == width and v.shape == (self.n,)):
                v = np.broadcast_to(v, (self.n, width))
            elif v.ndim == 2 and len(v) == 1:
                v = np.broadcast_to(v, (self.n, width))
            return v
        return np.broadcast_to(v.reshape(-1), (self.n,)) if v.size == 1 else v.reshape(self.n)

    def put(self, bone, local, move=None, scale=None):
        parent = self.parent[bone]
        offset = np.broadcast_to(self.rest[bone] - (self.rest[parent] if parent else 0), (self.n, 3))
        if move is not None:
            offset = offset + move
            self.move[bone] = offset
        if scale is not None:
            self.scale[bone] = np.broadcast_to(scale, (self.n, 3))
        self.local[bone] = local
        if parent:
            if parent not in self.R:
                self._bone(parent)
            self.R[bone] = self.R[parent] @ local
            self.P[bone] = self.P[parent] + mv(self.R[parent], offset)
        else:
            self.R[bone], self.P[bone] = local.copy(), offset.copy()

    def world(self, bone, point):
        """Gdzie jest punkt podany w położeniu spoczynkowym, gdy trzyma się kości."""
        return self.P[bone] + mv(self.R[bone], np.asarray(point) - self.rest[bone])

    BODY = {'COG': 'cog_turn', 'Pelvis': 'pelvis', 'Spine': 'spine', 'Torso': 'chest', 'Neck': 'neck', 'Head': 'head'}

    def _bone(self, bone):
        n = self.n
        same = np.broadcast_to(np.eye(3), (n, 3, 3))
        side = bone[-1] if bone[-2:] in ('_L', '_R') else ''
        if bone == 'Root':
            self.put(bone, same)
        elif bone in self.BODY:
            move = self.get('cog', 3) if bone == 'COG' else None
            self.put(bone, euler(self.get(self.BODY[bone], 3)), move)
        elif side and bone.startswith('Shoulder'):
            self.put(bone, euler(self.get(f'shoulder_{side}', 3)), self.get(f'shrug_{side}', 3))
        elif side and bone.startswith('UpperArm'):
            self._arm(side)
        elif side and bone.startswith('Thigh'):
            self._leg(side)
        elif side and bone.split('_')[0] in FINGERS + ('Thumb',):
            self._finger(bone, side)
        else:
            turn = self.c.get(f'bone:{bone}')
            move = self.c.get(f'move:{bone}')
            scale = self.c.get(f'scale:{bone}')
            raw = self.c.get(f'matrix:{bone}')
            local = same if turn is None else euler(self.get(f'bone:{bone}', 3))
            if raw is not None:
                local = np.broadcast_to(raw, (n, 3, 3))
            self.put(bone, local, None if move is None else self.get(f'move:{bone}', 3),
                     None if scale is None else (self.get(f'scale:{bone}', 3) if np.asarray(scale).shape[-1:] == (3,) else self.get(f'scale:{bone}')[:, None]))

    # --- ręka ---
    def _arm(self, k):
        s = 1 if k == 'L' else -1
        up, elbow, fore, wrist, hand = (f'{x}_{k}' for x in ('UpperArm', 'Elbow', 'Forearm', 'Wrist', 'Hand'))
        shoulder = f'Shoulder_{k}'
        if shoulder not in self.R:
            self._bone(shoulder)
        arm = self.get(f'arm_{k}', 3)
        flex = self.get(f'elbow_{k}')
        w = self.get(f'wrist_{k}', 3)
        upper = rz(s * arm[:, 1]) @ rx(-arm[:, 0]) @ ry(-s * arm[:, 2])
        bend = rx(-flex)
        twist = ry(-s * self.get(f'fore_{k}'))
        # Nadgarstek: zgięcie do wnętrza dłoni, odchylenie w stronę kciuka.
        last = rz(-s * w[:, 0]) @ rx(-w[:, 1]) @ ry(-s * w[:, 2])
        weight = self.get(f'ik_{k}')
        if weight.max() > 0:
            u2, b2, t2, l2 = self._reach(k, s, shoulder, up, elbow, wrist)
            upper, twist, last = mix(upper, u2, weight), mix(twist, t2, weight), mix(last, l2, weight)
            bend = rx(-(flex * (1 - weight) + b2 * weight))
        same = np.broadcast_to(np.eye(3), (self.n, 3, 3))
        self.put(up, upper)
        self.put(elbow, bend)
        self.put(fore, twist)
        self.put(wrist, last)
        self.put(hand, same)

    def _reach(self, k, s, shoulder, up, elbow, wrist):
        goal = self.get(f'reach_{k}', 3)
        f = unit(self.get(f'fingers_dir_{k}', 3))
        p = self.get(f'palm_dir_{k}', 3)
        p = unit(p - f * np.sum(p * f, 1, keepdims=True))
        pole = self.get(f'pole_{k}', 3)
        on = self.c.get(f'on_{k}')
        if isinstance(on, str):
            if on not in self.R:
                self._bone(on)
            goal = self.P[on] + mv(self.R[on], goal - self.rest[on])
            f, p, pole = mv(self.R[on], f), mv(self.R[on], p), mv(self.R[on], pole)
        x, y = -s * p, -f
        H = np.stack([x, y, np.cross(x, y)], -1)
        socket = self.rest[f'Socket_Hand_{k}'] - self.rest[wrist]
        target = goal - mv(H, socket)
        S = self.P[shoulder] + mv(self.R[shoulder], self.rest[up] - self.rest[shoulder])
        v1, v2 = self.rest[elbow] - self.rest[up], self.rest[wrist] - self.rest[elbow]
        angle, turn = two_bone(S, target, v1, v2, pole, -1)
        parent = self.R[shoulder]
        upper = T_(parent) @ turn
        world = turn @ rx(-angle)
        t, last = twist_y(T_(world) @ H)
        far = np.where(self.get(f'ik_{k}') > .98, np.linalg.norm(target - S, axis=1) - np.linalg.norm(v1) - np.linalg.norm(v2), -1)
        if far.max() > getattr(self, 'miss', 0):
            self.miss, self.missed = float(far.max()), f'{k} {far.argmax() / FPS:.2f}s'
        return upper, angle, t, last

    def _finger(self, bone, k):
        s = 1 if k == 'L' else -1
        name, number, _ = bone.split('_')
        i = int(number) - 1
        g = self.get(f'grip_{k}', 16)
        if name == 'Thumb':
            if i == 0:
                aim = unit(self.rest[f'Thumb_2_{k}'] - self.rest[bone])
                axis = unit(np.cross(aim, (-s, 0, 0)))
                local = ry(-s * g[:, 12]) @ _about(axis, g[:, 13])
            else:
                aim = unit(self.rest[bone] - self.rest[f'Thumb_1_{k}'])
                local = _about(unit(np.cross(aim, (-s, 0, 0))), g[:, 14])
        else:
            j = FINGERS.index(name)
            local = rz(-s * g[:, j * 3 + i])
            if i == 0:
                count = 4 if f'Little_1_{k}' in self.rest else 3
                local = rx(-(((count - 1) / 2 - j) / ((count - 1) / 2)) * g[:, 15]) @ local
        self.put(bone, local)

    # --- noga ---
    def _leg(self, k):
        s = 1 if k == 'L' else -1
        thigh, knee, shin, ankle, foot, hip = (f'{x}_{k}' for x in ('Thigh', 'Knee', 'LowerLeg', 'Ankle', 'Foot', 'Hip'))
        if hip not in self.R:
            self._bone(hip)
        c = self.get(f'foot_{k}', 6)          # x, y, z, uniesienie pięty (+) lub palców (−), skręt, przechył
        a = self.rest[ankle]
        yaw = ry(c[:, 4])
        pitch = rx(c[:, 3]) @ rz(c[:, 5])
        toe, heel = self.body.sole
        pivot = np.where(c[:, 3:4] > 0, [[0, 0, toe]], [[0, 0, heel]])
        rel = np.array([0, a[1], a[2]]) - pivot
        lifted = pivot + mv(pitch, rel) - np.array([0, a[1], a[2]]) + np.array([0, 0, 0])
        base = np.array([a[0], 0, 0])
        F = yaw @ pitch
        local = np.array([0, a[1], a[2]]) + lifted
        target = base + c[:, :3] + mv(yaw, local)
        S = self.P[hip] + mv(self.R[hip], self.rest[thigh] - self.rest[hip])
        pole = mv(yaw, np.array([s * self.body.knee_out, 0, 1.0]))
        angle, turn = two_bone(S, target, self.rest[knee] - self.rest[thigh], self.rest[ankle] - self.rest[knee], pole, 1)
        gap = np.linalg.norm(target - S, axis=1) - np.linalg.norm(self.rest[knee] - self.rest[thigh]) - np.linalg.norm(self.rest[ankle] - self.rest[knee])
        self.stretch = max(getattr(self, 'stretch', -1), float(gap.max()))
        same = np.broadcast_to(np.eye(3), (self.n, 3, 3))
        self.put(thigh, T_(self.R[hip]) @ turn)
        self.put(knee, rx(angle))
        self.put(shin, same)
        self.put(ankle, T_(self.R[shin]) @ F)
        self.put(foot, same)

    # --- wahadła ---
    def hang(self, bone, length, damping=.16, rest=None, stiff=0.0, limit=70):
        """Swobodny zwis kości: odtwarza bezwładność latarni, ścierki i troczków."""
        parent = self.parent[bone]
        down = np.array([0, -1., 0]) if rest is None else unit(rest)
        base = np.broadcast_to(down, (self.n, 3)) if rest is None else mv(self.R[parent], down)
        goal = unit(base * (1 if stiff else 0) * stiff + np.array([0, -1., 0])) if rest is not None else base
        pivot = self.P[parent] + mv(self.R[parent], self.rest[bone] - self.rest[parent])
        d = pendulum(pivot, length, goal, damping, self.loop)
        # Zawieszenie ma ogranicznik, więc zwis nie odchyli się bardziej niż o `limit` stopni.
        along = np.sum(d * goal, 1, keepdims=True)
        side = d - goal * along
        size = np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
        angle = np.degrees(np.arctan2(size, along))
        soft = np.radians(np.where(angle > limit * .6, limit * (.6 + .4 * np.tanh((angle / limit - .6) / .4)), angle))
        d = goal * np.cos(soft) + side / size * np.sin(soft)
        local = mv(T_(self.R[parent]), d)
        own = np.array([0, -1., 0])
        m = between(np.broadcast_to(own, (self.n, 3)), local)
        self.put(bone, m)
        self._below(bone)

    def _below(self, bone):
        for child, parent in self.parent.items():
            if parent == bone:
                self.put(child, self.local[child], None if child not in self.move else self.move[child] - (self.rest[child] - self.rest[parent]), self.scale.get(child))
                self._below(child)

    def refresh(self, bone, local, move=None, scale=None):
        self.put(bone, local, move, scale)
        self._below(bone)


def _about(axis, degrees):
    a = np.radians(degrees)
    K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
    return np.eye(3) + np.sin(a)[:, None, None] * K + (1 - np.cos(a))[:, None, None] * (K @ K)


def two_bone(S, target, v1, v2, pole, sign):
    """Zawias o osi X. sign = -1 dla łokcia (przedramię do przodu), +1 dla kolana."""
    d = target - S
    L2 = np.sum(d * d, 1)
    # |v1 + Rx(θ) v2| = L rozwiązane wprost, bo kończyna w spoczynku nie jest idealnie prosta.
    A, B = v1[1] * v2[1] + v1[2] * v2[2], v1[2] * v2[1] - v1[1] * v2[2]
    C = (L2 - v1 @ v1 - v2 @ v2) / 2 - v1[0] * v2[0]
    reach = np.clip(C / math.hypot(A, B), -.97, .99995)
    angle = sign * np.degrees(math.atan2(B, A)) + np.degrees(np.arccos(reach))
    local = v1 + mv(rx(sign * angle), v2)
    d = unit(d)
    nl = np.broadcast_to([-1. * sign, 0, 0], local.shape)
    n = unit(np.cross(d, pole))
    basis = lambda a, b: np.stack([a, b, np.cross(a, b)], -1)
    la = unit(local)
    lb = unit(nl - la * np.sum(nl * la, 1, keepdims=True))
    return angle, basis(d, n) @ T_(basis(la, lb))


def walk_feet(t, T, stride, lift, width=0.0, toe_up=16, heel_up=34, stance=.60, yaw=0.0, lead=0.0):
    """Tor stóp chodu w miejscu: stopa na ziemi cofa się dokładnie z prędkością marszu."""
    out = {}
    for k, shift, s in (('L', 0.0, 1), ('R', .5, -1)):
        p = (t / T + shift) % 1.0
        half = stride * stance / 2
        swing = np.clip((p - stance) / (1 - stance), 0, 1)
        z = np.where(p < stance, half - stride * p, 0)
        # Lot stopy: ta sama prędkość na końcach, łagodny łuk pośrodku.
        v = -stride * (1 - stance)
        h = swing
        air = (-half) * (1 + 2 * h) * (1 - h) ** 2 + v * h * (1 - h) ** 2 + half * h ** 2 * (3 - 2 * h) + v * h ** 2 * (h - 1)
        z = np.where(p < stance, z, air)
        y = np.where(p < stance, 0, lift * np.sin(math.pi * np.clip(swing, 0, 1)) ** 1.4)
        pitch = np.zeros_like(p)
        pitch = np.where(p < .10, -toe_up * np.maximum(1 - p / .10, 0) ** 1.5, pitch)
        off = np.clip((p - (stance - .17)) / .17, 0, 1)
        pitch = np.where((p >= .10) & (p < stance), heel_up * off ** 1.8, pitch)
        pitch = np.where(p >= stance, heel_up * (1 - np.clip(h / .55, 0, 1)) ** 1.3 - toe_up * np.clip((h - .45) / .55, 0, 1) ** 1.3, pitch)
        out[f'foot_{k}'] = np.stack([np.full_like(p, -s * width), y, z + lead, pitch, np.full_like(p, s * yaw), 0 * p], 1)
    return out


def turn_feet(t, T, angle, steps, lift):
    """Stopy podczas obrotu o `angle` stopni w miejscu. Ciało obraca gra, a stopa na ziemi stoi."""
    ease = lambda x: np.clip(x, 0, 1) ** 2 * (3 - 2 * np.clip(x, 0, 1))
    body = angle * ease((t - .08 * T) / (.80 * T))
    order = ('L', 'R') if angle > 0 else ('R', 'L')
    out = {}
    for i, k in enumerate(order):
        # Każda stopa robi `steps` kroków na zmianę z drugą.
        own = np.zeros_like(t)
        up = np.zeros_like(t)
        for q in range(steps):
            a = (.06 + (q + i * .5) * .84 / steps) * T
            b = a + .84 / steps * .62 * T
            goal = angle * ease(((a + b) / 2 + .5 * (b - a) - .02 * T) / T * 1.12) if (q < steps - 1) else angle
            before = own.max() if angle > 0 else own.min()
            own = own + (goal - before) * ease((t - a) / (b - a))
            up = up + lift * np.sin(math.pi * np.clip((t - a) / (b - a), 0, 1)) ** 1.3
        out[k] = (own - body, up)
    return body, out
