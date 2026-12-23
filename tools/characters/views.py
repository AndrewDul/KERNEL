"""Kadry podglądu w Blenderze, wspólne dla make.py i studio.py."""
import numpy as np

LENS = 108      # mm przy matrycy 36 mm
AWAY = 3.0      # odległość kamery w szerokościach kadru
MARGIN = 1.22   # szerokość kadru względem wysokości postaci
#: Kąt w stopniach od przodu i wysokość kamery w radianach.
VIEWS = {'przod': (0, .12), '34': (-28, .30), 'tyl': (180, .15), 'lewy': (90, .1), 'prawy': (-90, .1), 'gra': (45, .615), 'gora': (0, 1.5)}


def frame(module, shot):
    """Cel, położenie kamery i szerokość kadru w układzie gry. `34:glowa` to zbliżenie z module.CLOSE."""
    view, _, close = shot.partition(':')
    angle, high = VIEWS[view]
    tall = getattr(module, 'VIEW', module.H)
    target, width = (0, tall * .5, 0), tall * MARGIN
    if close:
        target, width = module.CLOSE[close]
    a = np.radians(angle)
    toward = np.array([np.sin(a) * np.cos(high), np.sin(high), np.cos(a) * np.cos(high)])
    return np.array(target), np.array(target) + toward * width * AWAY, width
