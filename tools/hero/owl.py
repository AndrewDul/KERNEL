"""Robotyczna sowa z planszy KERNEL_OWL: rdzawy brąz, kremowe pióra z płytek, bursztynowe oczy.

Układ jak u postaci: +Y w górę, przód +Z, lewa strona sowy +X, wysokość około 1. Skrzydła są zbudowane
rozłożone na boki, a złożenie liczy `fold`. Ta sama funkcja jest w src/game/owl/owlPose.ts.
"""
import math
import numpy as np
from paint import MATERIALS, fbm, smooth
from shapes import AUTO, FRONT, LEFT, RIGHT, UP, V, Loft, Path, R, Slab, frame, normal_at, rot, tessellate, unit
from robot import drum, screw
from body import Body

MATERIALS.update({
    'bone': ('d9c9ab', 0, .44, 'enamel', .42, .75),
    'rust': ('6a3120', .25, .43, 'enamel', .55, .9),
    'stal': ('86807a', 1, .36, 'metal', 0, .75),
    'dark': ('3a383b', .9, .42, 'metal', 0, .7),
    'amber': ('ff9d12', 0, .3, 'plain', 0, 0),
    'aqua': ('2ff0e2', 0, .3, 'plain', 0, 0),
    'lens': ('050507', 0, .08, 'plain', 0, 0),
    'pcb': ('1f5a3a', 0, .45, 'plain', 0, 0),
})
GLOW = ('amber', 'aqua')
H = 1.0
SCALE = .76
CLOSE = {'glowa': ((0, .80, .05), .5), 'brzuch': ((0, .36, .05), .45)}
SHOULDER = V(.182, .590, -.005)
NECK = V(0, .665, .02)
HEAD = V(0, .815, .035)

LEAN = unit(V(0, 1, .10))
TORSO = Loft([R(.165, 0), R(.170, .050, .055, .01), R(.215, .092, .098, AUTO), R(.30, .138, .132, AUTO), R(.42, .168, .150, AUTO),
              R(.54, .172, .146, AUTO), R(.63, .140, .120, AUTO), R(.70, .092, .084, AUTO), R(.725, .055, .05), R(.725, 0)],
             axis=frame(LEAN, (0, 0, 1)))
OPEN = (.076, .330, .076)     # połowa szerokości, środek i połowa wysokości wnęki w brzuchu


def dent(local, u, v):
    """Wnęka na pamięć i dysk: przód korpusu cofa się wewnątrz prostokąta."""
    out = local.copy()
    edge = np.maximum(np.abs(local[..., 0]) - OPEN[0], np.abs(local[..., 2] - OPEN[1]) - OPEN[2])
    depth = .040 + 9 * np.maximum(edge, 0)
    out[..., 1] = np.where(local[..., 1] > 0, np.minimum(local[..., 1], depth), local[..., 1])
    return out


def width(t):
    """Obrys pióra: węższa nasada, najszerzej w połowie, zaokrąglony koniec."""
    t = np.clip(t, 0, 1)
    grow = .60 + .40 * np.sin(np.minimum(t / .42, 1) * math.pi / 2)
    end = np.clip((t - .40) / .60, 0, 1)
    return grow * np.maximum((1 - end ** 2.1) ** .85, .05)


def plate(b, name, bone, shape, tone, paint, finer=(.20, .06, .025), **more):
    """Płytka ma w przekroju tylko sześć ścian, bo jest ich ponad dwieście. Krzywiznę oddają normalne."""
    _, a, _, c, _ = shape.cut
    shape.knots_u = np.array([0, a / 2, a, .5, c, 1])
    part = b.add(name, bone, shape, tone, paint, **more)
    part._shape = {lod: tessellate(shape, 0, q) for lod, q in enumerate(finer)}
    return part


def feather(b, name, bone, base, d, n, length, wide, tone='bone', tip=.0, bend=0., camber=.10, thick=.0055, chart='', **more):
    """Płytka w kształcie pióra od `base` w kierunku `d`, wypukła w stronę `n`."""
    d = unit(d)
    n = unit(n - d * np.dot(n, d))
    side = np.cross(n, d)

    def mid(s, t):
        s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
        x = 2 * s - 1
        return (base + d * (length * t)[..., None] + side * (x * wide / 2 * width(t))[..., None]
                + n * (bend * length * t ** 2 + camber * wide * (1 - x ** 2) * (.4 + .6 * width(t)))[..., None])
    shape = Slab(mid, (wide * .92, length), thick)

    def paint(T):
        s, _ = shape.parts(T.u)
        soft = fbm(T.p, .05, 3, T.seed)
        if tip > 0:
            m = smooth(1.02 - .55 * tip, 1.04, T.v + (soft - .5) * .34)
            T.tint(m, '7a3a1e', .92)
            T.tint(m * smooth(.93, 1.0, T.v), '3c1c10', .5)
        T.tint(smooth(.24, .02, T.v) * .55, '6b5138' if tone == 'bone' else '2c140d', .8)
        T.groove(s - .5, width=.0022, depth=.0010, where=smooth(.05, .12, T.v) * smooth(.9, .8, T.v) * .55)
    plate(b, name, bone, shape, tone, paint, chart=chart or name, density=more.pop('density', .8), **more)


def on_torso(t, angle, lift=.004):
    """Punkt i normalna korpusu. Kąt 90 to przód, 270 to plecy."""
    v = float(np.interp(t, [TORSO.profile(x)[0] for x in np.linspace(0, 1, 400)], np.linspace(0, 1, 400)))
    table = np.degrees(TORSO.table_theta)
    u = float(np.interp((angle + 90) % 360 - 90, table, TORSO.table_u))
    p = TORSO(np.array([u]), np.array([v]))[0]
    n, _, _ = normal_at(TORSO, np.array([u]), np.array([v]))
    n = n[0] * np.sign(np.dot(n[0], p - LEAN * t))
    return p + n * lift, n


def build():
    b = Body('Owl')
    b.bone('Root', '', (0, 0, 0))
    b.bone('Body', 'Root', (0, .30, 0))
    b.bone('Head', 'Body', NECK)
    b.bone('Tail', 'Body', (0, .245, -.105))
    torso(b)
    head(b)
    for s in (1, -1):
        leg(b, s)
        wing(b, s)
    lighten(b)
    return b


def lighten(b):
    """Do świata i lotu wystarczą prostsze przeguby. Z bliska rysuje się tylko pełny wariant."""
    for part in b.parts:
        if '_shape' not in part.__dict__:
            part._shape = {1: tessellate(part.surface, 1, .26), 2: tessellate(part.surface, 2, .30)}


def torso(b):
    core = Loft([], axis=UP) if False else TORSO
    core = Loft([R(.165, 0), R(.170, .046, .050, .01), R(.215, .086, .092, AUTO), R(.30, .131, .125, AUTO), R(.42, .160, .142, AUTO),
                 R(.54, .164, .138, AUTO), R(.63, .133, .113, AUTO), R(.70, .086, .078, AUTO), R(.725, .05, .045), R(.725, 0)],
                axis=frame(LEAN, (0, 0, 1)), warp=dent)
    b.add('korpus', 'Body', core, 'dark', finer=1.6, density=.8)
    k = 0
    # Pierś i boki: kremowe płytki od dołu do góry, żeby wyższe zachodziły na niższe.
    rows = [(.255, .085, [2, 22, 158, 178], .082), (.335, .10, [-6, 14, 31, 149, 166, 186], .078), (.415, .105, [0, 18, 35, 145, 162, 180], .078),
            (.490, .100, [-22, -5, 12, 30, 47, 63.5, 80, 100, 116.5, 133, 150, 168, 185, 202], .070), (.560, .098, [22, 40, 56, 73, 90, 107, 124, 140, 158], .072),
            (.625, .096, [30, 48, 66, 82, 98, 114, 132, 150], .062), (.672, .092, [18, 40, 62, 80, 100, 118, 140, 162], .060), (.708, .080, [20, 48, 76, 104, 132, 160], .062)]
    for r, (t, length, angles, wide) in enumerate(rows):
        for i, angle in enumerate(angles):
            shift = (-1) ** i
            p, n = on_torso(t + .008 * shift, angle, .008 + .003 * (i % 2))
            d = unit(-LEAN + n * (.16 if t > .45 else .08))
            feather(b, f'pierś{r}_{i}', 'Body', p, d, n, length * (1.12 + .10 * (i % 2)), wide * 1.12, chart=f'pierś{r}_{i % 3}', bend=-.10, thick=.006, tip=.12)
            k += 1
    # Plecy: większe, rdzawe płyty.
    for r, (t, length, angles, wide) in enumerate([(.33, .13, [212, 240, 270, 300, 328], .105), (.44, .14, [204, 232, 256, 284, 308, 336], .105),
                                                   (.55, .14, [210, 240, 270, 300, 330], .11), (.655, .13, [196, 224, 254, 286, 316, 344], .10), (.708, .10, [205, 238, 270, 302, 335], .085)]):
        for i, angle in enumerate(angles):
            p, n = on_torso(t, angle, .006 + .0015 * (i % 2))
            feather(b, f'plecy{r}_{i}', 'Body', p, unit(-LEAN + n * .10), n, length, wide, 'rust', chart=f'plecy{r}_{i % 3}', bend=-.08, thick=.008)
    for i, x in enumerate((-3, -2, -1, 0, 1, 2, 3)):
        d = unit(V(x * .115, -.80, -.58))
        feather(b, f'ogon{i}', 'Tail', V(x * .017, .262 - .004 * abs(x), -.100 - .004 * (3 - abs(x))), d, V(x * .04, .55, -.82), .285 - .012 * abs(x), .064, tip=.85,
                chart=f'ogon{abs(x)}', bend=.05, thick=.007)
    for i, x in enumerate((-1.5, -.5, .5, 1.5)):
        feather(b, f'kuper{i}', 'Tail', V(x * .036, .290, -.108), unit(V(x * .12, -.80, -.60)), V(0, .55, -.82), .125, .070, 'rust', chart=f'kuper{i % 2}', bend=.0, thick=.008)
    belly(b)
    for s in (1, -1):
        k = 'L' if s > 0 else 'R'
        side = LEFT if s > 0 else RIGHT
        at = SHOULDER * V(s, 1, 1)
        # Gniazdo skrzydła: stalowa obręcz z ciemnym wnętrzem.
        b.add(f'gniazdo_{k}', 'Body', Loft([R(-.075, .050), R(-.030, .066, f=.004), R(-.012, .070, f=.004), R(.0, .068, f=.004), R(.004, .060, f=.003), R(.002, .049, f=.003),
                                            R(-.030, .046, f=.003), R(-.034, .020, f=.002), R(-.026, .017, f=.002), R(-.026, 0)], at=at, axis=side), 'stal', chart='gniazdo', finer=1.3, density=1.1)
        p, n = on_torso(.665, 90 - s * 62, .012)
        feather(b, f'bark_{k}', 'Body', p + V(-s * .012, .012, 0), unit(V(s * .62, -.62, .0)), unit(V(s * .5, .75, .35)), .115, .115, 'rust', chart='bark', bend=-.12, camber=.16, thick=.009)
        # Świetlik na boku brzucha.
        p, n = on_torso(.455, 90 - s * 41, .017)
        strip(b, f'światło_brzuch_{k}', 'Body', p, n, unit(-LEAN + V(-s * .55, 0, 0)), .028)


def strip(b, name, bone, p, n, along, length, chart='światło'):
    ax = frame(n, along)
    b.add(name + '_o', bone, Loft([R(-.012, .0095, length * .5 + .0045, p=5), R(.0005, .0095, length * .5 + .0045, .0015, p=5), R(.0005, 0, .0, p=5)], at=p, axis=ax), 'dark', chart=chart + '_o', density=.8, lods=(0, 1))
    b.add(name, bone, Loft([R(-.004, .0055, length * .5, p=5), R(.0022, .0055, length * .5, .0016, p=5), R(.003, 0, 0, p=5)], at=p, axis=ax), 'aqua', chart=chart, density=.8)


def belly(b):
    z = .146
    c = V(0, .334, z)
    ax = frame(unit(V(0, -.02, 1)), (0, 1, 0))
    b.add('rama', 'Body', Loft([R(-.075, .079, .079, p=7), R(-.030, .094, .094, .004, p=7), R(.002, .092, .092, .004, p=7), R(.004, .084, .084, .003, p=7), R(-.004, .0775, .0775, .003, p=7), R(-.075, .0765, .0765, p=7)], at=c, axis=ax), 'stal', finer=1.2)
    # Dno wnęki z dwoma gniazdami i wiązką przewodów.
    b.add('dno', 'Body', Loft([R(-.01, .074, .074, p=8), R(.004, .074, .074, .002, p=8), R(.005, 0, 0, p=8)], at=V(0, .334, .046), axis=FRONT), 'dark')
    for i, x in enumerate((-.036, .036)):
        at = V(x, .330, .056)
        b.add(f'gniazdo_kart{i}', 'Body', Loft([R(-.006, .030, .058, p=9), R(.018, .030, .058, .002, p=9), R(.020, .0275, .0555, .001, p=9), R(.020, .0245, .0525, .001, p=9), R(.004, .0240, .0520, .001, p=9), R(.004, 0, 0, p=9)], at=at, axis=FRONT), 'dark', chart='gniazdo_kart', density=1.2)
        for j in range(5):
            b.add(f'styk{i}{j}', 'Body', Loft([R(0, .0030, .007, p=6), R(.0045, .0030, .007, .001, p=6), R(.005, 0, 0, p=6)], at=at + V((j - 2) * .0086, -.041, .004), axis=FRONT), 'gold', chart='styk', density=1.2, lods=(0, 1))
    for i, (x, r) in enumerate(((-.066, .0062), (.0, .0058), (.066, .0062))):
        b.add(f'kabel{i}', 'Body', Loft([R(0, r), R(.17, r)], path=Path([(x, .268, .062), (x * .9, .30, .076 + .006 * i), (x, .345, .070), (x * .94, .402, .060)])), 'rubber', chart=f'kabel{i}', density=.8, lods=(0, 1))
    # Pamięć i dysk jako osobne węzły.
    b.add('ram_płytka', 'Body', Loft([R(0, .0225, .049, p=10), R(.005, .0225, .049, .0008, p=10), R(.005, 0, 0, p=10)], at=V(-.036, .331, .066), axis=FRONT), 'pcb', group='ram', density=1.3)
    for j, y in enumerate((-.012, .012, .034)):
        b.add(f'ram_kość{j}', 'Body', Loft([R(0, .017, .0088, p=9), R(.0052, .017, .0088, .0012, p=9), R(.0054, 0, 0, p=9)], at=V(-.036, .331 + y, .0705), axis=FRONT), 'black', group='ram', chart='ram_kość')
    b.add('ram_styki', 'Body', Loft([R(0, .0195, .0055, p=9), R(.0008, .0195, .0055, .0003, p=9), R(.001, 0, 0, p=9)], at=V(-.036, .331 - .0415, .0708), axis=FRONT), 'gold', group='ram')

    def lid(T):
        f = T.panel(.0, 1, .56, .97, .2) if False else np.minimum(.0135 - np.abs(T.x), .026 - np.abs(T.y - .010))
        T.zone(np.where(T.t > .008, f, -1), 'soot', width=.002)
    b.add('dysk_płytka', 'Body', Loft([R(0, .0225, .049, p=9), R(.0125, .0225, .049, .0018, p=9), R(.0127, 0, 0, p=9)], at=V(.036, .331, .066), axis=FRONT), 'pewter', lid, group='disk', density=1.3)
    b.add('dysk_styki', 'Body', Loft([R(0, .018, .004, p=9), R(.0008, .018, .004, .0003, p=9), R(.001, 0, 0, p=9)], at=V(.036, .331 - .043, .0787), axis=FRONT), 'gold', group='disk')
    for name, x in (('ramClip', -.036), ('diskClip', .036)):
        latch(b, name, V(x, .3895, .0775))
    # Klapa: stalowa płyta od środka i te same pióra na wierzchu.
    b.add('klapa', 'Body', Loft([R(-.002, .0755, .0755, p=7), R(.004, .0755, .0755, .002, p=7), R(.0075, .072, .072, .002, p=7), R(.0075, 0, 0, p=7)], at=c, axis=ax), 'stal', group='hatch', density=.9)
    for r, (y, xs) in enumerate(((-.018, (-.050, 0, .050)), (.026, (-.026, .026)), (.024, (-.066, .066)), (.066, (-.048, 0, .048)))):
        for i, x in enumerate(xs):
            feather(b, f'klapa{r}_{i}', 'Body', c + V(x, y, .010 + .0035 * r - 1.2 * x * x), unit(V(0, -1, .10 - .0 * r)), V(x * 1.8, 0, 1), .074 if r else .066, .058, chart=f'klapa{r}', group='hatch', bend=-.10, thick=.0055)
    latch(b, 'hatchLatch', c + V(0, .089, .010), .8)
    for s, k in ((1, 'L'), (-1, 'R')):
        nut(b, f'wingBolt{k}', V(s * .172, .640, .060), unit(V(s * .15, .25, 1)))


def latch(b, name, at, size=1.0):
    q = size
    b.add(name + '_oś', 'Body', Loft([R(-.013 * q, 0), R(-.013 * q, .0036 * q, f=.001), R(.013 * q, .0036 * q, f=.001), R(.013 * q, 0)], at=at, axis=LEFT), 'stal', group=name, chart='zatrzask_oś', density=.8)
    b.add(name, 'Body', Loft([R(-.002, .0105 * q, .0058 * q, p=6), R(.010 * q, .0105 * q, .0058 * q, .002, p=6), R(.0115 * q, .008 * q, .0044 * q, .001, p=6), R(.0115 * q, 0, 0, p=6)], at=at + V(0, -.002, 0), axis=FRONT), 'brass', group=name, chart='zatrzask', density=1.1)


def nut(b, name, at, n):
    six = tuple((60 * i, 1) for i in range(6))
    ax = frame(n)
    b.add(name + '_podkładka', 'Body', Loft([R(-.012, .0200), R(.002, .0200, f=.001), R(.003, 0)], at=at, axis=ax), 'dark', group=name, chart='podkładka')
    b.add(name, 'Body', Loft([R(.0, .0145, p=30), R(.012, .0145, f=.003, p=30), R(.0145, .011, f=.002, p=20), R(.0145, .006, f=.001), R(.0185, .0055, f=.0015), R(.019, 0)], at=at, axis=ax, shape=six), 'brass', group=name, chart='nakrętka', density=1.2)


#: Dysk twarzy: im dalej od środka, tym bardziej cofnięty.
def disc(x, y):
    return .163 - 2.3 * x ** 2 - 1.15 * (y + .01) ** 2


EYE = V(.066, .012, 0)


def heart(angle):
    """Długość płatka od oka. 0 to skroń, 90 to czoło, 180 to nos."""
    a = angle % 360
    return float(np.interp(a, [0, 35, 65, 95, 125, 150, 180, 215, 245, 270, 300, 330, 360],
                           [.094, .104, .118, .124, .108, .078, .062, .100, .142, .152, .134, .108, .094]))


def head(b):
    skull = Loft([R(-.150, 0), R(-.146, .070, .066, .01), R(-.105, .124, .112, AUTO), R(-.03, .160, .142, AUTO), R(.055, .160, .142, AUTO), R(.115, .118, .108, AUTO), R(.148, .055, .052, AUTO), R(.155, 0)],
                 at=HEAD, axis=frame((0, 1, 0), (0, 0, 1)))
    b.add('czaszka', 'Head', skull, 'rust', density=.7)
    b.add('szyja', 'Head', Loft([R(-.05, .055), R(-.03, .080, f=.004), R(-.02, .085, f=.004), R(-.01, .080, f=.004), R(.0, .088, f=.004), R(.012, .08, f=.004), R(.03, .06)], at=NECK + V(0, .008, -.002)), 'gasket', density=.7)

    def cap(name, t, angle, length, wide, chart, lift=.006, lean=.05):
        v = float(np.interp(t, [skull.profile(x)[0] for x in np.linspace(0, 1, 400)], np.linspace(0, 1, 400)))
        u = float(np.interp((angle + 90) % 360 - 90, np.degrees(skull.table_theta), skull.table_u))
        at, n = skull(np.array([u]), np.array([v]))[0], normal_at(skull, np.array([u]), np.array([v]))[0][0]
        n = n * np.sign(np.dot(n, at - HEAD))
        down = unit(V(0, -1, 0) - n * -n[1])
        feather(b, name, 'Head', at + n * lift, unit(down + n * lean), n, length, wide, 'rust', chart=chart, bend=-.30, camber=.09, thick=.008)
    for r, (t, angles, length, wide) in enumerate([(-.055, [172, 200, 228, 256, 284, 312, 340, 368], .095, .092), (.025, [160, 186, 214, 242, 270, 298, 326, 354, 380], .105, .096),
                                                   (.095, [150, 186, 222, 252, 288, 318, 354, 390], .10, .092)]):
        for i, angle in enumerate(angles):
            cap(f'głowa{r}_{i}', t, angle, length, wide, f'głowa{r}_{i % 2}', .005 + .0015 * (i % 2))
    # Ciemię: trzy duże płyty zbiegające się nad dziobem.
    for i, (x, d) in enumerate(((-.036, V(-.42, -.30, .86)), (.036, V(.42, -.30, .86)), (0, V(0, -.42, .90)))):
        feather(b, f'ciemię{i}', 'Head', HEAD + V(x * .7, .163 + (.007 if i == 2 else 0), -.040), unit(d), V(x * 2.2, 1, .30), .176 if i == 2 else .150, .098, 'rust', chart=f'ciemię{min(i, 1) if i < 2 else 2}', bend=-.10, camber=.10, thick=.009)
    for i, (x, d) in enumerate(((-.05, V(-.60, -.42, -.68)), (.05, V(.60, -.42, -.68)), (0, V(0, -.42, -.90)))):
        feather(b, f'potylica{i}', 'Head', HEAD + V(x * .6, .160, .0), unit(d), V(x * 3, 1, -.4), .130, .110, 'rust', chart=f'potylica{i % 2}', bend=-.22, camber=.10, thick=.008)
    n = 19
    petal = lambda t: (.62 + .38 * np.sin(np.minimum(t / .5, 1) * math.pi / 2)) * np.maximum((1 - np.clip((t - .66) / .34, 0, 1) ** 2.4) ** .5, .12)
    b.add('ciemię_guz', 'Head', Loft([R(-.03, .080, .084), R(-.010, .074, .078, AUTO), R(.004, .046, .050, AUTO), R(.0075, 0)], at=HEAD + V(0, .1605, -.012), axis=frame(unit(V(0, 1, .05)))), 'rust', density=.9)
    for s in (1, -1):
        k = 'L' if s > 0 else 'R'
        eye = EYE * V(s, 1, 1)
        for i in range(n):
            angle = 360 * (i + .5) / n
            length = heart(angle)
            half = math.radians(360 / n) * .98

            def mid(p, t, angle=angle, length=length, half=half, i=i, s=s, eye=eye):
                p, t = np.broadcast_arrays(np.asarray(p, float), np.asarray(t, float))
                p = p if s < 0 else 1 - p
                r = .030 + (length - .030) * t
                q = math.radians(angle) + (2 * p - 1) * half * petal(t) * (.050 / np.maximum(r, .050)) ** .38
                x, y = eye[0] + s * np.cos(q) * r, eye[1] + np.sin(q) * r
                # Serce: płatki obu stron spotykają się na linii dzioba.
                x = np.where(s * x < .003, s * .003, x)
                z = disc(x, y) + .0035 * (1 - (2 * p - 1) ** 2) + (.0022 if i % 2 else 0) - .010 * np.clip(1 - t * 3, 0, 1)
                return np.stack([x, y, z], -1) + HEAD
            shape = Slab(mid, (2 * half * .075, length - .03), .005)

            def paint(T, shape=shape):
                p, _ = shape.parts(T.u)
                T.tint(smooth(.22, .0, T.v), '4d3a28', .7)
                T.tint(smooth(.93, 1.02, T.v + (fbm(T.p, .03, 2, 3) - .5) * .1), '8a4a26', .55)
                T.groove(p - .5, width=.0020, depth=.0008, where=smooth(.14, .22, T.v) * smooth(.88, .78, T.v) * .45)
            plate(b, f'twarz_{k}{i}', 'Head', shape, 'bone', paint, density=1.0, chart=f'twarz{i}', finer=(.5, .15, .05))
            # Rdzawa obwódka z małych łusek.
            a = math.radians(angle)
            r = length - .008
            x, y = eye[0] + s * math.cos(a) * r, eye[1] + math.sin(a) * r
            if s * x > .012:
                out = unit(V(s * math.cos(a), math.sin(a), -.85))
                feather(b, f'brzeg_{k}{i}', 'Head', HEAD + V(x, y, disc(x, y) - .007), out, V(s * math.cos(a) * .6, math.sin(a) * .6, 1), .036, .046, 'rust', chart=f'brzeg{i % 3}', bend=-.2, thick=.007)
        at = HEAD + V(eye[0], eye[1], disc(eye[0], eye[1]) - .010)
        ax = frame(unit(V(s * .13, .0, 1)), (0, 1, 0))
        b.add(f'oko_{k}', 'Head', Loft([R(-.02, .036), R(.006, .0405, f=.003), R(.0145, .0405, f=.003), R(.0165, .0365, f=.0015), R(.0125, .034, f=.0015), R(.004, .0325, f=.001), R(.003, 0)], at=at, axis=ax), 'dark', chart='oko', density=1.5, finer=1.4)

        def iris(T):
            r = np.hypot(T.x, T.y)
            T.tint(smooth(.0275, .0325, r), '8a3c00', .9)
            T.tint(smooth(.019, .0135, r), '6a2a00', .9)
            T.groove((T.th % 30) * r * .0175 - .0002, width=.0016, depth=.0006, where=smooth(.018, .020, r))
        b.add(f'tęczówka_{k}', 'Head', Loft([R(.004, .0325), R(.0075, .0322, f=.001), R(.0065, .014, f=.002), R(.0065, 0)], at=at, axis=ax), 'amber', iris, chart='tęczówka', density=2.2)
        b.add(f'źrenica_{k}', 'Head', Loft([R(.004, .0155), R(.0085, .0150, f=.002), R(.0125, .010, f=AUTO), R(.0138, 0)], at=at, axis=ax), 'lens', chart='źrenica', density=1.2)
        side = unit(V(s, .12, .12))
        strip(b, f'światło_głowa_{k}', 'Head', HEAD + V(s * .1735, -.062, .008), side, V(0, -.86, .5), .034)
    # Dziób: krótki, zakrzywiony, z garbem.
    hook = Path([(0, -.004, .160), (0, -.030, .183), (0, -.062, .181), (0, -.090, .160)], up=(1, 0, 0))
    b.add('dziób', 'Head', Loft([R(-.004, 0), R(-.002, .0145, .0125, .003), R(.022, .0165, .0150, AUTO), R(.055, .0125, .0110, AUTO), R(hook.length - .008, .0045, .0040, AUTO), R(hook.length, 0)], at=HEAD, path=hook), 'gold', density=1.4, finer=1.3)


def leg(b, s):
    k = 'L' if s > 0 else 'R'
    m = V(s, 1, 1)
    hip, knee, ankle = V(.072, .235, .012) * m, V(.076, .165, .030) * m, V(.080, .052, .014) * m
    b.bone(f'Leg_{k}', 'Body', hip)
    b.bone(f'Shank_{k}', f'Leg_{k}', knee)
    b.bone(f'Foot_{k}', f'Shank_{k}', ankle)
    d = knee - hip
    b.add(f'udo_{k}', f'Leg_{k}', Loft([R(-.02, 0), R(-.02, .030, f=.006), R(.03, .031, f=AUTO), R(.062, .022, f=.005), R(.07, 0)], at=hip, axis=frame(unit(d))), 'stal', chart='udo')
    feather(b, f'udo_pióro_{k}', f'Leg_{k}', hip + V(s * .020, .028, .012), unit(V(s * .20, -1, .28)), V(s * .8, .1, .7), .092, .066, 'bone', chart='udo_pióro', bend=-.1)
    drum(b, f'kolano_{k}', f'Shank_{k}', knee, .0225, .046, 'stal', 'brass', cap='brass', chart='kolano')
    d = ankle - knee
    length = float(np.linalg.norm(d))
    b.add(f'goleń_{k}', f'Shank_{k}', Loft([R(.008, .010), R(.016, .0135, f=.003), R(.05, .0125, .0145, .004, p=4), R(length - .034, .0110, .0130, .003, p=4), R(length - .030, .0085, f=.001), R(length - .008, .0085)], at=knee, axis=frame(unit(d))), 'stal', chart='goleń', density=1.1)
    drum(b, f'kostka_{k}', f'Foot_{k}', ankle, .0195, .040, 'brass', 'stal', cap='stal', chart='kostka')
    for i, (angle, reach) in enumerate(((s * 6 - 30, .100), (s * 6, .112), (s * 6 + 30, .100), (s * 6 + 180, .070))):
        a = math.radians(angle)
        f = V(math.sin(a), 0, math.cos(a))
        up = V(0, 1, 0)
        start = ankle + f * .010 - up * .008
        toe = Path([start, start + f * reach * .32 + up * .006, start + f * reach * .62 - up * .012])
        q = toe.length
        b.add(f'palec_{k}{i}', f'Foot_{k}', Loft([R(-.004, .008), R(.004, .0115, f=.003), R(q * .46, .0105, f=.002), R(q * .48, .008, f=.001), R(q * .54, .008, f=.001), R(q * .56, .0112, f=.002), R(q * .97, .0092, f=.003), R(q, 0)], path=toe), 'stal', chart=f'palec{min(i, 2)}', density=1.0)
        end = start + f * reach * .60 - up * .0105
        claw = Path([end, end + f * reach * .20 + up * .004, end + f * reach * .36 - up * .010, V(end[0], .001, end[2]) + f * reach * .42])
        b.add(f'szpon_{k}{i}', f'Foot_{k}', Loft([R(-.002, .0088), R(.006, .0100, f=.002), R(claw.length * .55, .0066, f=AUTO), R(claw.length, 0)], path=claw), 'gold', chart='szpon', density=1.0)


# --- skrzydła ---
#: Kierunek 0 to na zewnątrz, 90 do tyłu. Pary: skrzydło rozłożone i złożone.
ARM = {'Wing': (16., 35.), 'Fore': (-24., -112.), 'Hand': (10., 8.)}
ELBOW, WRIST = V(.170, 0, -.049), V(.330, 0, .022)
PRIMARY = [(i, 6 + 7.6 * i, 3 + 1.1 * i) for i in range(8)]
SECONDARY = [(i, 68 + 3.2 * i, 4 + 2.0 * i) for i in range(7)]
COVER = (80., 14.)
#: Złożone skrzydło: jego oś idzie w dół i do tyłu, a wierzch patrzy na zewnątrz.
FOLDED = (V(-.085, -.95, -.24), V(1, .02, .02))


def folded_matrix(s):
    d = unit(FOLDED[0])
    o = unit(FOLDED[1] - d * np.dot(FOLDED[1], d))
    m = np.stack([d, o, np.cross(d, o)], 1)
    if s < 0:
        flip = np.diag([-1., 1, 1])
        m = flip @ m @ flip
    return m


def fold(f=1.0):
    """Poza kości skrzydeł. Kąt każdej kości odejmuje to, o ile obrócił się już jej rodzic."""
    pose = {}
    change = lambda pair: (pair[1] - pair[0]) * f
    for s, k in ((1, 'L'), (-1, 'R')):
        wing_, fore, hand = (change(ARM[q]) for q in ('Wing', 'Fore', 'Hand'))
        turn = lambda a: rot('y', a * s)
        pose[f'Wing_{k}'] = ((folded_matrix(s) if f == 1 else np.eye(3)) @ turn(wing_), None, None)
        pose[f'Fore_{k}'] = (turn(fore - wing_), None, None)
        pose[f'Hand_{k}'] = (turn(hand - fore), None, None)
        for i, a, c in PRIMARY:
            pose[f'P{i}_{k}'] = (turn((c - a) * f - hand), None, None)
        for i, a, c in SECONDARY:
            pose[f'S{i}_{k}'] = (turn((c - a) * f - (fore if i < 4 else wing_)), None, None)
        for name, own in (('CovW', wing_), ('CovF', fore), ('CovH', hand)):
            pose[f'{name}_{k}'] = (turn(change(COVER) - own), None, None)
    return pose


def wing(b, s):
    k = 'L' if s > 0 else 'R'
    m = V(s, 1, 1)
    at = SHOULDER * m
    group = f'wing{k}'
    put = lambda p: at + np.asarray(p) * m
    turned = lambda a: V(s * math.cos(math.radians(a)), 0, -math.sin(math.radians(a)))
    b.bone(f'Wing_{k}', 'Body', at)
    b.bone(f'Fore_{k}', f'Wing_{k}', put(ELBOW))
    b.bone(f'Hand_{k}', f'Fore_{k}', put(WRIST))
    side = LEFT if s > 0 else RIGHT
    up = V(0, 1, 0)
    b.add(f'złącze_{k}', f'Wing_{k}', Loft([R(-.026, 0), R(-.026, .030, f=.002), R(-.016, .032, f=.002), R(-.015, .043, f=.003), R(.004, .044, f=.002), R(.005, .039, f=.001), R(.010, .039, f=.001), R(.011, .046, f=.003), R(.026, .046, f=.004), R(.030, .030, f=.003), R(.045, .022)],
                                          at=at, axis=side), 'stal', group=group, chart='złącze', density=1.1, finer=1.2)
    for i in range(6):
        a = math.radians(60 * i + 30)
        n = V(0, math.sin(a), math.cos(a))
        b.add(f'złącze_klin_{k}{i}', f'Wing_{k}', Loft([R(-.004, .009, .010, p=6), R(.005, .009, .010, .002, p=6), R(.006, 0, 0, p=6)], at=at + V(s * .0185, 0, 0) + n * .044, axis=frame(n, (1, 0, 0))), 'brass', group=group, chart='złącze_klin', lods=(0, 1))
    limb = lambda name, bone, a, c, r, tone: b.add(name, bone, Loft([R(0, r * .7), R(.012, r, f=.003), R(np.linalg.norm(c - a) * .5, r * .86, r * 1.05, .004, p=4), R(np.linalg.norm(c - a) - .012, r, f=.003), R(np.linalg.norm(c - a), r * .7)], at=put(a), axis=frame(unit((c - a) * m), up)), tone, group=group, chart=name[:-2], density=.9)
    limb(f'ramię_{k}', f'Wing_{k}', V(.03, 0, -.008), ELBOW, .019, 'stal')
    limb(f'przedramię_{k}', f'Fore_{k}', ELBOW, WRIST, .016, 'stal')
    tip = WRIST + V(.088, 0, -.016)
    limb(f'nadgarstek_{k}', f'Hand_{k}', WRIST, tip, .012, 'stal')
    b.add(f'siłownik_{k}', f'Fore_{k}', Loft([R(0, .004), R(.01, .0075, f=.002), R(.09, .0075, f=.002), R(.092, .0045, f=.001), R(.140, .0045)], at=put(ELBOW + V(.012, .012, .022)), axis=frame(unit((WRIST - ELBOW) * m), up)), 'brass', group=group, chart='siłownik', lods=(0, 1))
    drum(b, f'łokieć_{k}', f'Fore_{k}', put(ELBOW), .0255, .048, 'dark', 'brass', cap='brass', axis=UP, chart='łokieć')
    drum(b, f'nadgarstek_oś_{k}', f'Hand_{k}', put(WRIST), .0205, .040, 'dark', 'brass', cap='brass', axis=UP, chart='nadgarstek_oś')
    for part in b.parts[-6:]:
        part.group = group

    def plume(name, bone, base, angle, length, wide, y, **more):
        # Lekko opadający koniec i nachylenie w bok: każde pióro zachodzi na sąsiednie.
        d = turned(angle)
        across = V(s * -math.sin(math.radians(angle)), 0, -math.cos(math.radians(angle)))
        feather(b, f'{name}_{k}', bone, put(base) + up * y, d, up + across * .055, length, wide, group=group, camber=.055, **more)
    for i, a, _ in PRIMARY:
        share = i / 7
        base = tip * (1 - share) + WRIST * share + V(0, 0, -.006)
        bone = f'P{i}_{k}'
        b.bone(bone, f'Hand_{k}', put(base))
        length = (.375, .405, .415, .405, .385, .360, .335, .310)[i]
        plume(f'lotka{i}', bone, base, a, length, .064, -.010 - .0024 * i, tip=1.0, chart=f'lotka{i // 2}', thick=.0065)
    for i, a, _ in SECONDARY:
        share = (i + .6) / 7
        x = WRIST * (1 - share) + V(.045, 0, -.010) * share if False else None
        path = [WRIST, ELBOW, V(.045, 0, -.012)]
        base = path[0] * (1 - i / 4) + path[1] * (i / 4) if i < 4 else path[1] * (1 - (i - 3.7) / 3) + path[2] * ((i - 3.7) / 3)
        bone = f'S{i}_{k}'
        b.bone(bone, f'Fore_{k}' if i < 4 else f'Wing_{k}', put(base))
        plume(f'pióro{i}', bone, base + V(0, 0, -.008), a, .282 - .010 * i, .070, -.004 - .0022 * i + .0095, tip=.45, chart=f'pióro{i // 2}', thick=.0062)
        _ = (share, x)
    b.bone(f'CovW_{k}', f'Wing_{k}', put(ELBOW * .55))
    b.bone(f'CovF_{k}', f'Fore_{k}', put((ELBOW + WRIST) / 2))
    b.bone(f'CovH_{k}', f'Hand_{k}', put((WRIST + tip) / 2))
    for row, (count, length, wide, y, back) in enumerate(((8, .170, .068, .016, -.006), (9, .108, .058, .026, .004))):
        for i in range(count):
            share = i / (count - 1)
            if share < .30:
                bone, base = f'CovH_{k}', tip * (1 - share / .3) + WRIST * (share / .3)
            elif share < .68:
                q = (share - .3) / .38
                bone, base = f'CovF_{k}', WRIST * (1 - q) + ELBOW * q
            else:
                q = (share - .68) / .32
                bone, base = f'CovW_{k}', ELBOW * (1 - q) + V(.035, 0, -.006) * q
            plume(f'pokrywa{row}_{i}', bone, base + V(0, 0, back), 62 + 24 * share, length * (1 - .12 * share), wide, y - .0016 * i, chart=f'pokrywa{row}_{i % 3}', thick=.0055)
    # Rdzawe osłony ramienia i przedramienia.
    feather(b, f'osłona_ramię_{k}', f'Wing_{k}', put(V(-.030, .036, .012)), unit((ELBOW + V(.02, 0, .0)) * m), up, .235, .150, 'rust', group=group, chart='osłona_ramię', camber=.13, bend=-.03, thick=.010, density=1.0)
    feather(b, f'osłona_ramię2_{k}', f'CovW_{k}', put(V(.030, .033, -.018)), turned(66), up, .150, .092, 'rust', group=group, chart='osłona_ramię2', camber=.10, thick=.009)
    feather(b, f'osłona_przedramię_{k}', f'Fore_{k}', put(ELBOW + V(-.012, .036, .010)), unit((WRIST - ELBOW + V(.02, 0, -.006)) * m), up, .200, .076, 'rust', group=group, chart='osłona_przedramię', camber=.13, thick=.009, density=1.0)
    feather(b, f'osłona_dłoń_{k}', f'Hand_{k}', put(WRIST + V(-.006, .030, .004)), unit((tip - WRIST) * m), up, .125, .050, 'rust', group=group, chart='osłona_dłoń', camber=.12, thick=.008)
    strip(b, f'światło_skrzydło_{k}', f'Wing_{k}', put(V(.088, .0565, -.010)), up, unit(ELBOW * m), .036)
    for part in b.parts[-2:]:
        part.group = group


POSE = lambda: fold(1.0)
OPEN_POSE = lambda: {}
#: Węzły na stole: nazwa czynności -> (środek obrotu, oś +Z węzła, oś +Y węzła, dodatki)
NODES = {
    'hatch': (V(0, .334, .146), V(0, 0, 1), V(0, 1, 0), {'cover': True}),
    'hatchLatch': (V(0, .423, .156), V(0, 0, 1), V(0, 1, 0), {'turn': -70}),
    'ramClip': (V(-.036, .3895, .0775), V(0, 0, 1), V(0, 1, 0), {'turn': -65}),
    'diskClip': (V(.036, .3895, .0775), V(0, 0, 1), V(0, 1, 0), {'turn': -65}),
    'ram': (V(-.036, .331, .066), V(0, 0, 1), V(0, 1, 0), {}),
    'disk': (V(.036, .331, .066), V(0, 0, 1), V(0, 1, 0), {}),
    'wingBoltL': (V(.172, .640, .060), unit(V(.15, .25, 1)), V(0, 1, 0), {}),
    'wingBoltR': (V(-.172, .640, .060), unit(V(-.15, .25, 1)), V(0, 1, 0), {}),
    'wingL': (SHOULDER, V(0, 0, 1), V(0, 1, 0), {'out': [1, .25, 0]}),
    'wingR': (SHOULDER * V(-1, 1, 1), V(0, 0, 1), V(0, 1, 0), {'out': [-1, .25, 0]}),
}
RIG = True
