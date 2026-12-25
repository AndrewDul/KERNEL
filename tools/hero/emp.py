"""EMP z planszy KERNEL_EMP: krótki emiter z miedzianymi zwojami i osobny moduł skupiający.

Oś emitera to +Z, uchwyt jest u góry (+Y). Jednostka to około 24 cm w grze.
"""
import math
import numpy as np
from paint import MATERIALS, fbm, smooth
from shapes import AUTO, FRONT, LEFT, V, Loft, Path, R, Slab, frame, rot, tessellate, unit
from robot import screw
from body import Body

MATERIALS.update({
    'graphite': ('5a5c60', .75, .42, 'metal', 0, .9),
    'hull': ('54565a', .55, .46, 'enamel', .8, 1.0),
    'yellow': ('d8940f', 0, .42, 'enamel', 1.3, 1.1),
    'coil': ('b8602f', 1, .27, 'metal', 0, .5),
    'oldbrass': ('9a7433', 1, .36, 'metal', 0, .9),
    'petal': ('d6c7a8', 0, .42, 'enamel', .9, .9),
    'aqua': ('2ff0e2', 0, .25, 'plain', 0, 0),
    'laminate': ('1f6b4c', 0, .45, 'enamel', .3, .9),
    'chip': ('22242a', 0, .40, 'enamel', .3, .9),
    'wirered': ('b23a2c', 0, .48, 'plain', 0, .8),
    'wireblue': ('2f6fb0', 0, .48, 'plain', 0, .8),
    'cellwrap': ('2b8a86', 0, .40, 'enamel', .6, .9),
    'pin': ('d9b45a', 1, .30, 'metal', 0, .8),
})
GLOW = ('aqua',)
LIFT = .42
H = 1.0
SCALE = .24
CLOSE = {'przód': ((0, .05, .3), .8)}


def around(count, radius, z, start=0):
    for i in range(count):
        a = math.radians(start + 360 * i / count)
        n = V(math.cos(a), math.sin(a), 0)
        yield i, V(0, 0, z) + n * radius, n


def block(b, name, at, n, size, tone, paint=None, chart='', f=.009, low=-.05, **more):
    """Skrzynka z fazką: szerokość po obwodzie, długość wzdłuż osi emitera, wysokość na zewnątrz."""
    w, l, h = size
    b.add(name, 'Root', Loft([R(low, w / 2, l / 2, p=9), R(h - f, w / 2, l / 2, f, p=9), R(h, w / 2 - f, l / 2 - f, f * .6, p=9), R(h, 0, 0, p=9)], at=at, axis=frame(n, (0, 0, 1))), tone, paint, chart=chart or name, **more)


def stripes(T):
    """Ukośne pasy ostrzegawcze na jednej z płyt."""
    f = .5 - np.abs(((T.x + T.y) / .085) % 1.0 - .5) * 2
    inside = np.minimum(.075 - np.abs(T.y), .058 - np.abs(T.x))
    T.fill(T.inside(np.where(T.t > .02, np.minimum(f * .04, inside), -1)), 'soot')


def polar(a, radius, z):
    a = math.radians(a)
    n = V(math.cos(a), math.sin(a), 0)
    return n * radius + V(0, 0, z), n


def build():
    b = Body('Emp')
    b.bone('Root', '', (0, 0, 0))
    core(b)
    stabilizer(b)
    electronics(b)
    casing(b)
    focus(b)
    for part in b.parts:
        if '_shape' not in part.__dict__:
            part._shape = {1: tessellate(part.surface, 1, .32), 2: tessellate(part.surface, 2, .5)}
    return b


def core(b):
    """Rdzeń impulsowy: gruba stopa z żółtymi płytami, trzpień i soczewka."""
    g = 'core'
    b.add('rdzeń', 'Root', Loft([R(-.44, 0), R(-.44, .20, f=.01), R(-.42, .23, f=.01), R(-.40, .30, f=.015), R(-.36, .315, f=.01), R(-.20, .315, f=.01), R(-.185, .27, f=.006),
                                 R(.055, .27, f=.006), R(.070, .205, f=.008), R(.305, .205, f=.008), R(.318, .285, f=.008), R(.345, .285, f=.006), R(.345, 0)], axis=FRONT), 'graphite', finer=1.2, group=g)
    b.add('tył', 'Root', Loft([R(-.03, .12), R(.0, .125, f=.008), R(.018, .10, f=.008), R(.018, .06, f=.004), R(.008, .055, f=.003), R(.008, 0)], at=V(0, 0, -.44), axis=frame((0, 0, -1), (0, 1, 0))), 'hull', group=g)
    for i, at, n in around(6, .30, -.29, 30):
        block(b, f'płyta_tył{i}', at, n, (.235, .150, .062), 'yellow', stripes if i == 3 else None, chart='płyta_pasy' if i == 3 else f'płyta_tył{i % 2}', group=g)
        block(b, f'klamra_tył{i}', V(0, 0, -.29) + rot('z', 30) @ n * .30, rot('z', 30) @ n, (.075, .190, .070), 'graphite', chart='klamra_tył', group=g)
        screw(b, f'śruba_t{i}', 'Root', V(0, 0, -.335) + rot('z', 11) @ n * .3665, rot('z', 11) @ n, .0135, lods=(0, 1))
        b.parts[-1].group = g
    # Gniazda, w które wchodzą części elektroniki.
    for a in (0, 180, 270):
        at, n = polar(a, .200, .185)
        block(b, f'gniazdo{a}', at, n, (.120, .150, .016), 'chip', chart='gniazdo', group=g, f=.004)

    def lens(T):
        r = np.hypot(T.x, T.y)
        T.tint(smooth(.20, .285, r), '0d9aa4', .75)
        T.tint(smooth(.14, .0, r), 'b8fff6', .55)
    b.add('soczewka', 'Root', Loft([R(.33, .278), R(.352, .274, f=.006), R(.372, .20, f=AUTO), R(.380, 0)], axis=FRONT), 'aqua', lens, density=.7, group=g)


def stabilizer(b):
    """Dwa miedziane zwoje na wspólnej tulei. Zsuwają się z trzpienia przez soczewkę."""
    g = 'stabilizer'
    for i, z in enumerate((-.118, -.008)):
        def wound(T):
            T.groove(T.th % 60 - 30, width=.004, depth=.0015, where=.35)
        b.add(f'zwój{i}', 'Root', Loft([R(z - .058, .290), R(z - .053, .325, AUTO), R(z - .030, .368, f=AUTO), R(z, .380, f=AUTO), R(z + .030, .368, f=AUTO), R(z + .053, .325, f=AUTO), R(z + .058, .290)], axis=FRONT), 'coil', wound, chart='zwój', finer=1.5, group=g)
    b.add('tuleja', 'Root', Loft([R(-.178, .288), R(-.178, .305, f=.004), R(.052, .305, f=.004), R(.052, .288), R(-.178, .288)], axis=FRONT), 'hull', group=g)


def electronics(b):
    """Moduł energetyczny, kontroler, ogniwo i dwie wiązki wokół trzpienia. Wychodzą na boki."""
    at, n = polar(0, .218, .185)
    block(b, 'płytka_m', at, n, (.150, .200, .012), 'laminate', group='module', f=.003)
    for i, (dx, dz, size, tone) in enumerate(((-.040, .055, (.052, .060, .046), 'coil'), (.036, .055, (.050, .062, .040), 'chip'), (-.040, -.040, (.040, .080, .034), 'hull'), (.034, -.045, (.048, .050, .050), 'coil'))):
        block(b, f'cewka{i}', polar(0, .228, .185 + dz)[0] + V(0, dx, 0), n, size, tone, group='module', chart=f'cewka{i}', f=.006)
    at, n = polar(180, .218, .185)
    block(b, 'płytka_k', at, n, (.160, .200, .012), 'laminate', group='controller', f=.003)
    block(b, 'układ_k', polar(180, .228, .200)[0], n, (.080, .080, .020), 'chip', group='controller', f=.004)
    for i in range(3):
        block(b, f'dioda_k{i}', polar(180, .228, .115)[0] + V(0, (i - 1) * .036, 0), n, (.018, .024, .012), 'aqua', group='controller', chart='dioda_k', f=.003)
    for i in range(5):
        block(b, f'styk_k{i}', polar(180, .228, .272)[0] + V(0, (i - 2) * .024, 0), n, (.014, .022, .008), 'pin', group='controller', chart='styk_k', f=.002)
    c, n = polar(270, .250, .185)
    b.add('ogniwo', 'Root', Loft([R(-.100, 0), R(-.100, .036, f=.004), R(-.092, .042, f=.004), R(.088, .042, f=.004), R(.094, .036, f=.003), R(.096, .016), R(.108, .016, f=.003), R(.108, 0)], at=c, axis=FRONT), 'cellwrap', group='cell',
          paint=lambda T: T.fill(T.inside(np.where((T.t > .060) & (T.t < .080), .01, -1)), 'yellow') and None)
    for key, a, tone in (('wireA', 48, 'wirered'), ('wireB', 132, 'wireblue')):
        for i in (-1, 0, 1):
            q = [polar(a + i * 7, r, z)[0] for r, z in ((.225, .092), (.262, .130), (.268, .185), (.262, .240), (.225, .282))]
            path = Path([tuple(p) for p in q], up=tuple(polar(a, 1, 0)[1]))
            b.add(f'{key}{i}', 'Root', Loft([R(0, .0125), R(path.length, .0125)], path=path), tone, group=key, chart=key, density=.8)
        at, n = polar(a, .236, .185)
        block(b, f'opaska_{key}', at, n, (.098, .030, .052), 'chip', group=key, chart='opaska', f=.006)


def casing(b):
    """Obudowa: przednia obręcz z żółtymi płytami, kontrolki, nóżki i uchwyt. Zsuwa się do przodu."""
    g = 'casing'
    b.add('obręcz_przód', 'Root', Loft([R(.072, .292), R(.070, .318, f=.008), R(.27, .325, f=.01), R(.29, .345, f=.01), R(.375, .345, f=.018), R(.400, .322, f=.008), R(.395, .300, f=.006), R(.345, .291, f=.004), R(.072, .291)], axis=FRONT), 'graphite', finer=1.2, group=g)
    for i, at, n in around(6, .305, .165, 30):
        block(b, f'płyta_przód{i}', at + n * .008, n, (.215, .150, .050), 'yellow', chart=f'płyta_przód{i % 2}', group=g, low=-.012)
        if i not in (2, 5):
            block(b, f'klamra_przód{i}', V(0, 0, .215) + rot('z', 30) @ n * .312, rot('z', 30) @ n, (.082, .245, .078), 'hull', chart='klamra_przód', group=g, low=-.012)
        screw(b, f'śruba_p{i}', 'Root', V(0, 0, .115) + rot('z', 11) @ n * .3655, rot('z', 11) @ n, .0135, lods=(0, 1))
        b.parts[-1].group = g
    # Skrzynka stanu z trzema świetlikami, po lewej stronie Pixa.
    for s in (1, -1):
        n = unit(V(s, -.08, 0))
        block(b, f'stan{s}', n * .34 + V(0, 0, .175), n, (.150, .120, .098), 'hull', chart='stan', group=g, low=-.030)
        side = np.cross(V(0, 0, 1), n)
        for j in (-1, 0, 1):
            p = n * .4385 + V(0, 0, .175) + side * j * .040
            b.add(f'dioda{s}{j}', 'Root', Loft([R(-.01, .010, .036, p=6), R(.003, .010, .036, .003, p=6), R(.004, 0, 0, p=6)], at=p, axis=frame(n, (0, 0, 1))), 'aqua', chart='dioda', group=g)
    for i, at, n in around(3, .3655, .325, 90):
        b.add(f'światło{i}', 'Root', Loft([R(-.03, .030, .012, p=5), R(.0, .030, .012, .003, p=5), R(.001, 0, 0, p=5)], at=at - n * .016, axis=frame(n, (0, 0, 1))), 'aqua', chart='światło', group=g)
    # Nóżki: tylna para zostaje przy rdzeniu, przednia przy obudowie.
    for s in (1, -1):
        for z, owner in ((-.29, 'core'), (.215, g)):
            block(b, f'nóżka{s}{z}', V(s * .115, -.350, z), V(s * .30, -1, 0), (.090, .080, .062), 'graphite', chart='nóżka', group=owner)
    # Uchwyt wychodzi z przedniej obręczy i sięga nad zwoje, więc obudowa zsuwa się razem z nim.
    arch = Path([(0, .400, -.200), (0, .490, -.215), (0, .560, -.195), (0, .580, -.130), (0, .580, .060), (0, .560, .155), (0, .470, .205), (0, .345, .215)], up=(1, 0, 0))
    b.add('uchwyt', 'Root', Loft([R(0, .036, .046, p=6), R(arch.length, .036, .046, p=6)], path=arch), 'hull', finer=1.3, density=1.0, group=g)
    b.add('rękojeść', 'Root', Loft([R(-.115, .036), R(-.112, .049, .052, .006, p=5), R(.108, .049, .052, .006, p=5), R(.111, .036)], at=V(0, .580, -.045), axis=FRONT), 'rubber', lambda T: [T.groove(T.t - z, width=.007, depth=.004) for z in np.linspace(-.09, .09, 7)] and None, group=g)
    for z, y in ((-.200, .415), (.215, .372)):
        for s in (1, -1):
            b.add(f'przegub{z}{s}', 'Root', Loft([R(-.05, .044), R(.030, .046, f=.008), R(.036, .034, f=.004), R(.030, .030, f=.003), R(.034, .016, f=.004), R(.034, 0)], at=V(s * .018, y, z), axis=LEFT if s > 0 else frame((-1, 0, 0), (0, 1, 0))), 'hull', chart='przegub', density=1.0, group=g)
    for i in range(4):
        screw(b, f'casingScrews_{i + 1}', 'Root', CASING(i), V(0, 0, 1), .017, lods=(0, 1, 2))
        b.parts[-1].group = f'casingScrews_{i + 1}'


def CASING(i):
    return polar(45 + 90 * i, .326, .396)[0]


Z = .405


def focus(b):
    """Nasadka: mosiężny pierścień, matryca z trzema listkami, mikrokontroler i uchwyt z trzema uszami."""

    def notches(T):
        a = (T.th % 24) - 12
        f = np.minimum(6.5 - np.abs(a), 1) * .006
        f = np.minimum(f, .020 - np.abs(T.t - .035))
        r = np.hypot(T.x, T.y)
        T.fill(T.inside(np.where(r > .355, f, -1)), 'dark' if 'dark' in MATERIALS else 'soot')
        T.groove(np.where(r > .355, f, -1), width=.005, depth=.004)
    b.add('obręcz', 'Root', Loft([R(.0, .300), R(-.004, .350, f=.006), R(.0, .372, f=.008), R(.070, .372, f=.008), R(.078, .358, f=.004), R(.088, .366, f=.006), R(.128, .360, f=.012), R(.140, .335, f=.008), R(.138, .296, f=.008), R(.110, .276, f=.006), R(.0, .280)],
                                  at=V(0, 0, Z), axis=FRONT), 'oldbrass', notches, group='ring', finer=1.2)
    b.add('dno_nasadki', 'Root', Loft([R(.012, .285), R(.030, .285, f=.002), R(.034, .10, f=.004), R(.022, .085, f=.002), R(.012, .085)], at=V(0, 0, Z), axis=FRONT), 'soot', group='matrix')
    b.add('rdzeń_nasadki', 'Root', Loft([R(.0, .125), R(.040, .115, f=.01), R(.060, .0)], at=V(0, 0, Z), axis=FRONT), 'aqua', lambda T: T.tint(smooth(.03, .11, np.hypot(T.x, T.y)), '0b8c96', .8), group='matrix')
    for i in range(3):
        a = 90 + 120 * i
        turn = rot('z', a - 90)

        def blade(s, t, turn=turn):
            # Listek w kształcie migdału, obrócony jak ostrze przysłony.
            s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
            x = 2 * t - 1
            half = .098 * np.maximum(1 - np.abs(x) ** 2.1, .0) ** .9 + .002
            y = (2 * s - 1) * half
            q = np.stack([-.030 + x * .205, .172 + y + .030 * x, .100 + .028 * (1 - x ** 2) * (1 - (2 * s - 1) ** 2) - .012 * x], -1)
            return q @ rot('z', 24).T @ turn.T + V(0, 0, Z)
        shape = Slab(blade, (.17, .42), .014)
        b.add(f'segment{i}', 'Root', shape, 'petal', lambda T: T.tint(smooth(.72, .95, fbm(T.p, .06, 3, 4)), '7a5a38', .5), group='matrix', chart=f'segment{i}', finer=.6)

        def fin(s, t, turn=turn):
            s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
            half = .060 * (1 - t) + .003
            q = np.stack([.118 + (2 * s - 1) * half + .030 * t, .262 - .150 * t, .078 + .010 * (1 - t) - .002 * t], -1)
            return q @ rot('z', 24).T @ turn.T + V(0, 0, Z)
        b.add(f'płetwa{i}', 'Root', Slab(fin, (.09, .16), .012), 'coil', group='matrix', chart='płetwa', finer=.6)
        n = V(math.cos(math.radians(a)), math.sin(math.radians(a)), 0)
        block_at = V(0, 0, Z + .070) + n * .330
        b.add(f'ucho{i}', 'Root', Loft([R(-.03, .056, .088, p=9), R(.062, .056, .088, .014, p=9), R(.070, .046, .078, .006, p=9), R(.070, 0, 0, p=9)], at=V(0, 0, Z + .078) + n * .326, axis=frame((0, 0, 1), n)), 'oldbrass', group='bracket', chart='ucho', density=1.0)
        _ = block_at
        screw(b, f'focusScrews_{i + 1}', 'Root', BOLT(i), V(0, 0, 1), .030, 'stal' if 'stal' in MATERIALS else 'steel', lods=(0, 1, 2))
        b.parts[-1].group = f'focusScrews_{i + 1}'
        screw(b, f'bracketScrews_{i + 1}', 'Root', CLAMP(i), V(0, 0, 1), .017, lods=(0, 1, 2))
        b.parts[-1].group = f'bracketScrews_{i + 1}'
    # Uszy łączy wąska obręcz, więc uchwyt jest jedną częścią.
    b.add('obejma', 'Root', Loft([R(.139, .306), R(.139, .352, f=.004), R(.152, .352, f=.005), R(.152, .306, f=.005), R(.139, .306)], at=V(0, 0, Z), axis=FRONT), 'hull', group='bracket')
    at, n = polar(270, .262, 0)
    b.add('mikro_płytka', 'Root', Loft([R(0, .062, .034, p=8), R(.010, .062, .034, .003, p=8), R(.010, 0, 0, p=8)], at=at + V(0, 0, Z + .118), axis=FRONT), 'laminate', group='micro')
    b.add('mikro_układ', 'Root', Loft([R(.008, .024, .022, p=9), R(.024, .024, .022, .003, p=9), R(.024, 0, 0, p=9)], at=at + V(0, 0, Z + .118), axis=FRONT), 'chip', group='micro')
    for i in range(4):
        b.add(f'mikro_styk{i}', 'Root', Loft([R(.008, .005, .020, p=8), R(.014, .005, .020, .001, p=8), R(.014, 0, 0, p=8)], at=at + V((-.050, -.038, .038, .050)[i], 0, Z + .118), axis=FRONT), 'pin', group='micro', chart='mikro_styk')


def BOLT(i):
    a = math.radians(90 + 120 * i)
    return V(math.cos(a) * .330, math.sin(a) * .330, Z + .150)


def CLAMP(i):
    return polar(30 + 120 * i, .329, Z + .156)[0]


POSE = lambda: {}
MAIN = 'core'
FOCUS = ('ring', 'matrix', 'micro', 'bracket')


def node(at, **extras):
    return at, V(0, 0, 1), V(0, 1, 0), extras


def side(angle):
    """Kierunek wyjmowania w układzie stołu: emiter stoi soczewką do góry."""
    n = polar(angle, 1, 0)[1]
    return [round(float(n[0]), 4), 0, round(float(-n[1]), 4)]


SCREWS = {**{f'casingScrews_{i + 1}': node(CASING(i)) for i in range(4)}, **{f'focusScrews_{i + 1}': node(BOLT(i)) for i in range(3)}}
NODES = {
    'core': node(V(0, 0, -.1)), 'stabilizer': node(V(0, 0, -.06)),
    'module': node(polar(0, .23, .185)[0], out=side(0)), 'controller': node(polar(180, .23, .185)[0], out=side(180)),
    'cell': node(polar(270, .25, .185)[0], out=side(270)),
    'wireA': node(polar(48, .25, .185)[0], out=side(48)), 'wireB': node(polar(132, .25, .185)[0], out=side(132)),
    'casing': node(V(0, 0, .2)), 'focus': node(V(0, 0, Z)), **SCREWS,
}
# Nasadka na głowicy to jeden węzeł. Osobno, na stole, ma własne części.
GROUPS = {'focus': (*FOCUS, *(f'bracketScrews_{i + 1}' for i in range(3)))}
EXTRA = {'empFocus': {**{key: node(V(0, 0, Z + .05)) for key in FOCUS}, 'micro': node(polar(270, .262, Z + .125)[0]), **{f'bracketScrews_{i + 1}': node(CLAMP(i)) for i in range(3)}}}
