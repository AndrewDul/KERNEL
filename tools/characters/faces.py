"""Twarz na wyświetlaczu jako kształty matematyczne. Ten sam wzór rysuje w grze shader
(src/game/npc/characters/faceMaterial.ts), a tutaj powstaje z niego obraz spoczynkowy do pliku GLB."""
import numpy as np

#: Parametry jednego wyrazu twarzy; układ: x w prawo patrzącego, y w górę, 1 = połowa szerokości ekranu.
NEUTRAL = {
    'merchant': {'eye': (.40, .10), 'size': (.114, .250), 'tilt': 17, 'lid': .52, 'slant': 14, 'squint': 0., 'lash': 1., 'raise': 0.,
                 'mouth': (.10, -.46), 'width': .17, 'smile': .5, 'open': 0., 'round': 0.},
    'innkeeper': {'eye': (.40, .0), 'size': (.105, .185), 'tilt': 0, 'lid': 1., 'slant': 0, 'squint': 0., 'lash': 0., 'raise': 0.,
                  'mouth': (0, -9.), 'width': 0., 'smile': 0., 'open': 0., 'round': 1.},
}


def turn(x, y, degrees):
    a = np.radians(degrees)
    return x * np.cos(a) + y * np.sin(a), -x * np.sin(a) + y * np.cos(a)


def eye(x, y, f, side):
    """Pole ze znakiem: ujemne wewnątrz oka. side = -1 dla lewego oka na ekranie."""
    x = (x - side * f['eye'][0]) * side
    y = y - f['eye'][1]
    qx, qy = turn(x, y, -f['tilt'])
    w, h = f['size']
    # Pigułka i elipsa mieszają się parametrem round.
    r = min(w, h)
    px, py = np.abs(qx) - (w - r), np.abs(qy) - (h - r)
    pill = np.hypot(np.maximum(px, 0), np.maximum(py, 0)) + np.minimum(np.maximum(px, py), 0) - r
    k = np.hypot(qx / w, qy / h)
    oval = (k - 1) * r
    d = pill * f['round'] + oval * (1 - f['round'])
    # Powieka: prosta ścinająca oko od góry, przy skroni wyżej.
    lx, ly = turn(qx, qy - h * f['lid'], f['slant'])
    d = np.maximum(d, ly) if f['lid'] < 1 else d
    if f['squint'] > 0:
        # Uśmiechnięte oko: łuk wycięty od dołu.
        bend = h * (1.9 - 1.75 * f['squint'])
        d = np.maximum(d, (w * 1.35) - np.hypot(qx, (qy + bend) * w * 1.35 / (h * .95)))
    _ = lx
    return d


def lash(x, y, f, side):
    x = (x - side * f['eye'][0]) * side
    y = y - f['eye'][1] - f['size'][1] * 1.12 - f['raise']
    # Łuk nad okiem, grubszy w środku, z rzęsą wywiniętą na zewnątrz.
    s = np.clip((x + .20) / .52, 0, 1)
    arc = .055 - 1.25 * (x - .02) ** 2 + .75 * np.maximum(x - .12, 0) ** 1.3
    d = np.abs(y - arc) - .021 * np.sin(np.pi * s ** .8) ** .7
    d = np.where((x < -.20) | (x > .32), 1, d)
    s2 = np.clip((x - .06) / .20, 0, 1)
    arc2 = arc - .055 + .20 * (x - .06)
    d2 = np.abs(y - arc2) - .015 * np.sin(np.pi * s2) ** .8
    d2 = np.where((x < .06) | (x > .26), 1, d2)
    return np.minimum(d, d2)


def mouth(x, y, f):
    x = x - f['mouth'][0]
    y = y - f['mouth'][1]
    w = max(f['width'], 1e-3)
    s = np.clip(x / w, -1, 1)
    curve = f['smile'] * w * .75 * (s + .12) ** 2
    thick = .017 * np.sqrt(np.clip(1 - s ** 2, 0, 1)) * (1 + .5 * s) + f['open'] * np.sqrt(np.clip(1 - s ** 2, 0, 1))
    d = np.abs(y - curve + f['open'] * .5) - thick
    return np.where(np.abs(x) > w, 1, d)


def draw(kind, n=1024, aspect=1.0, color=(.10, 1, .56)):
    f = NEUTRAL[kind]
    x, y = np.meshgrid((np.arange(n) + .5) / n * 2 - 1, (1 - (np.arange(n) + .5) / n * 2) * aspect)
    soft = 2.4 / n
    cover = 0
    for side in (-1, 1):
        cover = np.maximum(cover, np.clip(.5 - eye(x, y, f, side) / soft, 0, 1))
        if f['lash']:
            cover = np.maximum(cover, np.clip(.5 - lash(x, y, f, side) / soft, 0, 1))
    if f['width']:
        cover = np.maximum(cover, np.clip(.5 - mouth(x, y, f) / soft, 0, 1))
    return cover[..., None] * np.array(color, 'f4')
