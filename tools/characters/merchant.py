"""Szóstka, handlarka: robot o lisiej sylwetce. Uszy na przegubach i ogon z dziesięciu członów."""
from robot import *
from robot import _flip
from body import Body
from echo import tread, _v_at

H = .995
J = {'pelvis': V(0, .452, 0), 'spine': V(0, .485, 0), 'chest': V(0, .553, 0), 'neck': V(0, .668, -.004), 'head': V(0, .692, -.004),
     'top': V(0, 1.24, 0), 'front': V(0, .617, .06), 'back': V(0, .60, -.055),
     'shoulder': V(.078, .640, 0), 'arm': V(.116, .640, 0), 'elbow': V(.116, .528, 0), 'wrist': V(.116, .404, 0),
     'hip': V(.066, .448, 0), 'knee': V(.074, .312, 0), 'ankle': V(.074, .146, -.010)}
HAND = .128
MINT = (.035, .90, .40)
TAIL = [p * V(1, 1, 1.14) + V(0, 0, .006) for p in (V(0, .420, -.050), V(0, .372, -.130), V(0, .352, -.225), V(0, .372, -.330), V(0, .440, -.425), V(0, .545, -.480), V(0, .655, -.488), V(0, .755, -.452), V(0, .835, -.385), V(0, .885, -.300))]


def build():
    b = Body('Merchant', sole=(.115, -.070), knee_out=.10)
    skeleton(b, J)
    b.extra = {'Mint': light_material(MINT, 1.35), 'Display': {'_face': 'merchant'}}
    head(b)
    torso(b)
    for s in (1, -1):
        ear(b, s)
        arm(b, s)
        leg(b, s)
    tail(b)
    b.ao_pose = {
        **{f'UpperArm_{k}': (rot('z', s * 42), None, None) for k, s in (('L', 1), ('R', -1))},
        **{f'Thigh_{k}': (rot('z', s * 12), None, None) for k, s in (('L', 1), ('R', -1))}}
    return b


CY = .846
#: Obrys głowy: szerokie czoło, policzki zbiegające się do małej brody.
FACE = ((78, .985), (102, .985), (-9, .985), (189, .985), (-40, .800), (220, .800), (270, 1.0))


def head(b):
    c = V(0, CY, .004)
    shell = Loft([
        R(-.138, 0, p=5), R(-.138, .070, .056, AUTO, p=4, c=(0, .012)), R(-.108, .138, .104, AUTO, p=4.6, c=(0, .008)), R(-.030, .182, .141, AUTO, p=5.6, c=(0, .002)), R(.060, .188, .148, AUTO, p=6.4),
        R(.116, .180, .140, .012, p=6.6), R(.131, .165, .126, .008, p=6.4), R(.1245, .1545, .1155, .005, p=6.2), R(.112, .152, .113, .003, p=6.2), R(.112, 0, p=6)], at=c, axis=FRONT, shape=FACE, start=-90)

    def paint(T):
        outer = T.v < _v_at(T, T.t.max())
        # Kremowa żuchwa: linia biegnie od ucha do przedniej ramy.
        line = np.interp(T.t, (-.14, -.03, .06, .13), (-.075, -.066, -.030, .035))
        T.zone(line - T.y, 'cream', width=.0026)
        up = T.y > line + .004
        T.groove(np.where(up & outer, T.t - (.050 - .16 * np.abs(T.x) ** 1.2), 1), width=.0024)
        T.groove(np.where(up & outer, T.t + .062, 1), width=.0022)
        T.groove(np.where(up & (T.t < -.062), T.x, 1), width=.0022)
        T.groove(np.where(~up & outer & (T.t < .06), T.t + .030, 1), width=.0022)
        rim = (T.v > _v_at(T, T.t.max())) & (T.t < .1215)
        T.fill(rim.astype('f4'), 'black')
        for y in (-.012, 0, .012):
            f = np.minimum(.0020 - np.abs(T.y - y - .02), .024 - np.abs(np.abs(T.x) - .045))
            f = np.where(T.t < -.10, f, -1)
            T.groove(f, width=.0022, depth=.0028)
            T.fill(T.inside(f), 'black')
    b.add('głowa', 'Head', shell, 'orange', paint, density=1.2, finer=1.5)
    # Wypukły wyświetlacz.
    b.bone('FaceScreen', 'Head', c + V(0, 0, .118))
    flat = lambda p, uv: np.stack([.5 + (p[:, 0] - c[0]) / .306, .5 - (p[:, 1] - c[1]) / .306], 1)
    b.add('ekran', 'FaceScreen', Loft([R(.108, .1535, .1145, p=6.2), R(.1135, .1525, .1135, .002, p=6.2), R(.1195, .120, .088, AUTO, p=4.5), R(.1245, .060, .044, AUTO, p=3), R(.1255, 0, p=2.4)], at=c, axis=FRONT, shape=FACE, start=-90),
          'Display', uv=flat, finer=1.3)
    for i, d in enumerate(((.62, .60, .55), (-.62, .60, .55), (.80, .30, -.55), (-.80, .30, -.55), (.5, -.75, .1), (-.5, -.75, .1))):
        p, n = hit(shell, c + V(*d) * .4, -V(*d))
        screw(b, f'śruba_głowy{i}', 'Head', p, n, .0042, lods=(0, 1))
    b.add('obejma', 'Head', Loft([R(-.012, .022), R(-.012, .040, f=.003), R(.002, .046, f=.004), R(.014, .040, f=.003), R(.02, .02)], at=V(0, .698, -.004)), 'gunmetal')
    p, n = hit(shell, V(0, CY + .3, .066), (0, -1, 0))
    lamp(b, 'lampka', 'Head', p + n * .001, frame(n, (0, 0, 1)), .0275, .0085, 'gunmetal', 'Mint', p=5, rim=.0042, depth=.008)
    for s in (1, -1):
        k = mirrored(s)
        at = V(s * .166, CY - .040, -.030)
        side = frame(unit(V(s, -.12, 0)), (0, 1, 0))
        b.add(f'słuchawka_{k}', 'Head', Loft([
            R(-.03, .052), R(.006, .0525, f=.004), R(.014, .049, f=.002), R(.015, .044, f=.002), R(.022, .044, f=.003), R(.0255, .040, f=.002), R(.0225, .0375, f=.001), R(.0225, .0325, f=.001),
            R(.0265, .031, f=.002), R(.0275, .022, f=.002), R(.0245, .0205, f=.001), R(.0245, .017, f=.001), R(.030, .015, f=.003), R(.031, 0)], at=at, axis=side), 'gunmetal', density=1.1)
        b.add(f'słuchawka_światło_{k}', 'Head', Loft([R(.0215, .0372), R(.0246, .0366, f=.0008), R(.0246, .0334, f=.0008), R(.0215, .0328)], at=at, axis=side), 'Mint')


def ear(b, s):
    k = mirrored(s)
    base = V(s * .104, CY + .128, -.030)
    lean = unit(V(s * .30, .95, -.05))
    b.bone(f'Ear_Base_{k}', 'Head', base)
    ball = base + lean * .028
    b.bone(f'Ear_{k}', f'Ear_Base_{k}', ball)
    b.add(f'ucho_stopa_{k}', f'Ear_Base_{k}', Loft([R(-.022, .040), R(.0, .041, f=.003), R(.006, .038, f=.002), R(.008, .032, f=.002), R(.012, .030, f=.002), R(.016, .024, f=.003), R(.024, .016)],
                                                   at=base, axis=frame(lean)), 'gunmetal', chart='ucho_stopa')
    drum(b, f'ucho_przegub_{k}', f'Ear_Base_{k}', ball, .0245, .050, 'gunmetal', 'steel', cap='steel', axis=FRONT)
    # Małżowina: płaska z przodu, wypukła z tyłu. Oś bryły biegnie do czubka.
    ax = frame(lean, (0, 0, 1))
    front = .020
    size = [(.012, .046, .022), (.024, .067, .031), (.062, .073, .034), (.150, .046, .025), (.222, .0165, .0125), (.256, .0030, .0040)]
    rings = [R(.012, 0, c=(0, front - .022))] + [R(t, a, d, f=.008 if i == 0 else AUTO, p=4.4 - 1.2 * (t / .256), c=(-s * .010 * (t / .256) ** 2, front - d)) for i, (t, a, d) in enumerate(size)] + [R(.2585, 0, c=(-s * .010, front - .0040))]
    shell = Loft(rings, at=ball, axis=ax, shape=((0, 1), (90, 1.0), (180, 1), (222, 1.02), (270, 1), (318, 1.02)), start=-90)

    def paint(T):
        T.zone(T.t - .168 - .10 * np.abs(T.x), 'soot', width=.0026)
        T.groove(np.where(T.t < .168, T.t - .052, 1) if False else np.where((T.y < front - .012) & (T.t < .165), T.t - .058, 1), width=.0022)
        T.groove(np.where((T.y < front - .012) & (T.t > .058) & (T.t < .165), T.x, 1), width=.002)
    b.add(f'ucho_{k}', f'Ear_{k}', shell, 'orange', paint, density=1.1, finer=1.3)
    # Jasna płytka wewnętrzna z trzema śrubami.
    mid = ball + ax[:, 2] * .082 + ax[:, 1] * (front - .0008) - ax[:, 0] * s * .003
    plate = frame(ax[:, 1], ax[:, 2])
    tri = ((270, .72), (24, .44), (156, .44))
    b.add(f'ucho_wnętrze_{k}', f'Ear_{k}', Loft([R(-.004, .0500, .072, p=9), R(.0008, .0500, .072, .001, p=9), R(.0030, .0462, .067, .0018, p=9), R(.0030, .0425, .062, .001, p=9), R(.0018, .041, .060, .001, p=9), R(.0018, 0, p=9)],
                                                at=mid, axis=plate, shape=tri), 'cream', density=1.0)
    for i, (x, y) in enumerate(((-.031, -.041), (.031, -.041), (0, .046))):
        screw(b, f'śruba_ucha_{k}{i}', f'Ear_{k}', mid + plate @ V(x, y, .0016), plate[:, 2], .0034, lods=(0, 1))


def torso(b):
    b.add('szyja', 'Neck', Loft([R(-.012, .022), *sum(([R(y, .022, f=.001), R(y + .002, .0265, f=.002), R(y + .007, .0265, f=.002), R(y + .009, .022, f=.001)] for y in (0, .0105, .021)), []), R(.036, .02)], at=V(0, .660, -.004)), 'gunmetal')
    chest = Loft([
        R(.545, 0), R(.545, .040, .036, .004, p=2.5), R(.552, .050, .043, .008, p=2.6), R(.585, .069, .056, AUTO, p=2.7), R(.624, .083, .061, AUTO, p=2.8), R(.650, .076, .053, AUTO, p=2.8), R(.667, .046, .036, .007, p=2.4), R(.667, 0)])

    def paint(T):
        T.groove(T.t - .5765 - .16 * np.abs(T.x) + .8 * T.x ** 2, width=.0024)
        T.groove(np.where(T.t > .60, np.abs(T.x) - .050 - .12 * (T.t - .62), 1), width=.0022)
        T.groove(np.where((T.y < 0) & (T.t > .578), T.x, 1), width=.0022)
        T.groove(np.where(T.t > .60, T.t - .655, 1), width=.0018)
    b.add('klatka', 'Torso', chest, 'cream', paint, density=1.1, finer=1.3)
    p, n = hit(chest, V(0, .619, .3), (0, 0, -1))
    ax = frame(n, (0, 1, 0))
    lamp(b, 'serce', 'Torso', p - n * .001, ax, .0135, .0150, 'gunmetal', 'Mint', p=4.5, rim=.0060, depth=.01)
    for x in (-1, 1):
        q, m = hit(chest, V(x * .062, .640, .3), (0, 0, -1))
        screw(b, f'śruba_klatki{x}', 'Torso', q, m, .0032)
        q, m = hit(chest, V(x * .040, .640, -.3), (0, 0, 1))
        screw(b, f'śruba_pleców{x}', 'Torso', q, m, .0032)
    core = lambda p, u, v: [('Pelvis', np.clip((.505 - p[:, 1]) / .05, 0, 1)), ('Torso', np.clip((p[:, 1] - .515) / .04, 0, 1)), ('Spine', np.clip(1 - np.abs(p[:, 1] - .51) / .05, .001, 1))]
    b.add('rdzeń', core, Loft([R(.440, .030, .027), *sum(([R(y, .031, .027, f=.0015), R(y + .0045, .035, .031, f=.0015), R(y + .009, .031, .027, f=.0015)] for y in np.arange(.462, .55, .0135)), []), R(.562, .03)]), 'gunmetal', density=.6)
    belly = Loft([R(.470, .030), R(.470, .042, .034, .004, p=2.5), R(.476, .0475, .039, .005, p=2.6), R(.507, .0455, .0375, AUTO, p=2.6), R(.533, .0485, .0400, .005, p=2.6), R(.5385, .043, .035, .003, p=2.5), R(.5385, .030)])

    def plates(T):
        T.groove(T.t - .505 + .10 * np.abs(T.x), width=.0024)
        T.groove(np.abs(T.x) - .0205, width=.0022)
    b.add('brzuch', 'Spine', belly, 'cream', plates, finer=1.2, density=1.1)
    pelvis = Loft([R(.385, 0), R(.385, .016, .022, AUTO, p=2.3), R(.398, .032, .036, AUTO, p=2.5), R(.430, .050, .043, AUTO, p=2.7), R(.455, .053, .044, .006, p=2.7), R(.4625, .046, .038, .003, p=2.6), R(.4625, .03)])

    def bowl(T):
        T.groove(np.abs(T.x) - .020 - .34 * np.clip(T.t - .40, 0, 1), width=.0024)
        T.groove(np.where(np.abs(T.x) < .02 + .34 * np.clip(T.t - .40, 0, 1), T.t - .425, 1), width=.002)
    b.add('miednica', 'Pelvis', pelvis, 'cream', bowl, finer=1.2, density=1.1)


def arm(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    side = LEFT if s > 0 else RIGHT
    j = lambda n: J[n] * m
    x, y, z = j('arm')
    b.add(f'gniazdo_{k}', 'Torso', Loft([R(-.020, .034), R(-.002, .036, f=.003), R(.006, .035, f=.003), R(.009, .029, f=.002), R(.004, .023, f=.002), R(-.006, .021)], at=V(s * .072, y, 0), axis=side), 'gunmetal', chart='gniazdo')
    b.add(f'bark_wał_{k}', f'Shoulder_{k}', Loft([R(-.012, .019), *sum(([R(t, .019, f=.001), R(t + .002, .0225, f=.0015), R(t + .005, .019, f=.001)] for t in (0, .0055, .011)), []), R(.03, .018)], at=V(s * .072, y, 0), axis=side), 'gunmetal', density=.7, chart='bark_wał')
    pad = Loft([R(-.030, .012), R(-.030, .028, f=.004), R(-.020, .0375, f=AUTO), R(.004, .0415, f=AUTO), R(.026, .035, f=AUTO), R(.039, .018, f=AUTO), R(.0415, 0)], at=j('arm') + V(s * .001, .002, 0), axis=frame(unit(V(s * .80, .60, 0)), (0, 0, 1)))
    b.add(f'bark_{k}', f'UpperArm_{k}', pad, 'orange', lambda T: (T.groove(T.t - .018, width=.0022), T.groove(T.t + .014, width=.002)), density=1.1, finer=1.2)
    b.add(f'ramię_{k}', f'UpperArm_{k}', Loft([R(.018, .014), R(.032, .0165, f=.002), R(.036, .021, f=.002), R(.042, .021, f=.002), R(.044, .0185, f=.001), R(.046, .0205, f=.001), R(.067, .0205, f=.001), R(.069, .0185, f=.001), R(.071, .021, f=.002), R(.078, .021, f=.002), R(.083, .016, f=.002), R(.10, .015)],
                                              at=V(x, y, z), axis=DOWN), 'gunmetal', lambda T: T.fill(((T.t > .045) & (T.t < .068)).astype('f4'), 'copper'), chart='ramię')
    drum(b, f'łokieć_{k}', f'UpperArm_{k}', j('elbow'), .0265, .046, 'gunmetal', 'steel', cap='steel')
    b.add(f'łokieć_rdzeń_{k}', f'Elbow_{k}', Loft([R(-.011, 0), R(-.011, .0232, f=.002), R(.011, .0232, f=.002), R(.011, 0)], at=j('elbow'), axis=LEFT), 'steel', chart='łokieć_rdzeń', density=.7)
    b.add(f'łokieć_szyjka_{k}', f'Elbow_{k}', Loft([R(.012, .015), R(.026, .017, f=.002), R(.030, .022, f=.002), R(.040, .021)], at=j('elbow'), axis=DOWN), 'gunmetal', chart='łokieć_szyjka')
    fore = Loft([R(0, .018), R(0, .0275, f=.003), R(.007, .0335, f=.005), R(.045, .0395, f=AUTO), R(.078, .0385, f=AUTO), R(.092, .0345, f=.004), R(.0945, .029, f=.002), R(.088, .025, f=.002), R(.07, .022)], at=V(x, .497, z), axis=DOWN)

    def plates(T):
        o = T.v < _v_at(T, T.t.max())
        T.groove(np.where(o, T.t - .079, 1), width=.0024)
        T.groove(np.where(o & (T.x * s < 0) & (T.t < .079), T.y, 1), width=.0022)
        T.groove(np.where(o, T.t - .012, 1), width=.002)
    b.add(f'przedramię_{k}', f'Forearm_{k}', fore, 'orange', plates, density=1.1, finer=1.3)
    p, n = hit(fore, V(x + s * .2, .453, .10), unit(V(-s * .2, 0, -.10)))
    lamp(b, f'lampka_ręki_{k}', f'Forearm_{k}', p - n * .0012, frame(n, (0, 1, 0)), .0062, .0165, 'gunmetal', 'Mint', p=4.5, rim=.0036, depth=.006)
    for i, a in enumerate((90, 200, 330)):
        d = V(math.cos(math.radians(a)) * s, 0, math.sin(math.radians(a)))
        q, n = hit(fore, V(x, .4135, z) + d * .1, -d)
        screw(b, f'śruba_ręki_{k}{i}', f'Forearm_{k}', q, n, .0028)
    b.add(f'mankiet_{k}', f'Forearm_{k}', Loft([R(.075, .022), R(.095, .0235, f=.002), R(.098, .0195, f=.002), R(.098, .008)], at=V(x, .497, z), axis=DOWN), 'gunmetal', chart='mankiet')
    b.add(f'nadgarstek_{k}', f'Wrist_{k}', Loft([R(-.014, .004), R(-.010, .012, f=AUTO), R(0, .0155, f=AUTO), R(.008, .013, f=.002), R(.011, .0175, f=.002), R(.016, .0175, f=.002), R(.018, .010)], at=j('wrist'), axis=DOWN), 'steel', chart='nadgarstek')
    hand(b, s, J['wrist'] + V(0, -.012, 0), HAND, 'gunmetal', 'steel', 'gunmetal', 4, 1.10)


def leg(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    j = lambda n: J[n] * m
    hx = J['hip'][0] * s
    kx = J['knee'][0] * s
    side = LEFT if s > 0 else RIGHT
    b.add(f'biodro_{k}', 'Pelvis', Loft([R(-.03, .030), R(-.004, .0385, f=.003), R(.006, .0385, f=.003), R(.009, .034, f=.002), R(.004, .028, f=.002), R(-.01, .024)], at=V(s * .046, .438, 0), axis=frame(unit(V(s, -.35, 0)), (0, 0, 1))), 'gunmetal', chart='biodro')
    b.add(f'biodro_kula_{k}', f'Hip_{k}', Loft([R(-.030, 0), R(-.030, .020, f=AUTO), R(-.004, .0345, f=AUTO), R(.022, .026, f=AUTO), R(.03, .014)], at=j('hip') + V(s * .002, -.006, 0), axis=DOWN), 'steel', chart='biodro_kula', density=.7)
    down = unit(V(kx - hx, J['knee'][1] - J['hip'][1], 0))
    ax = frame(down, (0, 0, 1))
    thigh = Loft([R(.012, .030), R(.010, .044, .046, .005), R(.022, .0535, .055, .007), R(.055, .0535, .0555, AUTO), R(.088, .0465, .0485, AUTO), R(.103, .0405, .042, .004), R(.1055, .034, .036, .002), R(.10, .026)], at=j('hip'), axis=ax,
                 warp=lambda q, u, v: q + np.stack([q[..., 0] * 0, q[..., 0] * 0, -s * q[..., 0] * .38 * np.clip(1 - q[..., 2] / .07, 0, 1)], -1))

    def plates(T):
        T.groove(np.where(np.abs(T.t) < 9, T.t - .080, 1), width=.0026)
        T.groove(np.where(T.t < .080, T.y - .012 - .25 * (T.t - .02), 1) if False else np.where((T.t < .080) & (T.x * s > 0), T.y - .006, 1), width=.0024)
    b.add(f'udo_{k}', f'Thigh_{k}', thigh, 'orange', plates, density=1.05, finer=1.3)
    for i, (y, a) in enumerate(((.095, 60), (.095, 120), (.045, 25))):
        t = math.radians(a)
        d = V(math.cos(t) * s, 0, math.sin(t))
        q, n = hit(thigh, j('hip') + down * y + d * .1, -d)
        screw(b, f'śruba_uda_{k}{i}', f'Thigh_{k}', q, n, .0032)
    # Kolano: kula z pierścieniem po zewnętrznej, jak na grafice.
    b.add(f'kolano_{k}', f'Thigh_{k}', Loft([R(-.030, .010), R(-.024, .0225, f=AUTO), R(0, .0335, f=AUTO), R(.024, .0225, f=AUTO), R(.030, .010)], at=j('knee'), axis=ax), 'steel', chart='kolano', density=1.1)
    drum(b, f'kolano_oś_{k}', f'Knee_{k}', j('knee') + V(0, 0, -.002), .0185, .078, 'gunmetal', 'steel', cap='steel')
    x = kx
    b.add(f'kolano_szyjka_{k}', f'Knee_{k}', Loft([R(.022, .018), R(.032, .0215, f=.002), R(.036, .027, f=.002), R(.05, .026)], at=j('knee'), axis=DOWN), 'gunmetal', chart='kolano_szyjka')
    shin = Loft([R(0, .024), R(0, .0335, .0345, .004), R(.009, .0405, .0415, .006), R(.060, .0475, .0495, AUTO), R(.104, .0560, .0585, AUTO), R(.124, .0590, .0615, .004), R(.129, .0545, .057, .003), R(.124, .050, .052, .002), R(.09, .04)], at=V(x, .280, -.002), axis=DOWN)

    def calf(T):
        o = T.v < _v_at(T, T.t.max())
        T.groove(np.where(o, T.t - .108, 1), width=.0024)
        T.groove(np.where(o & (T.t < .108), np.abs(((T.th - 90 + 180) % 360 - 180)) - 58, 90), width=.0024)
        T.groove(np.where(o, T.t - .014, 1), width=.002)
    b.add(f'łydka_{k}', f'LowerLeg_{k}', shin, 'orange', calf, density=1.0, finer=1.3)
    for i, a in enumerate((20, 160, 270)):
        t = math.radians(a)
        d = V(math.cos(t), 0, math.sin(t))
        q, n = hit(shin, V(x, .186, 0) + d * .1, -d)
        screw(b, f'śruba_łydki_{k}{i}', f'LowerLeg_{k}', q, n, .0032)
    b.add(f'kostka_{k}', f'Ankle_{k}', Loft([R(-.034, .020), R(-.026, .027, f=AUTO), R(0, .0325, f=AUTO), R(.03, .031, f=AUTO), R(.05, .03)], at=j('ankle'), axis=DOWN), 'gunmetal', chart='kostka', density=.8)
    drum(b, f'kostka_oś_{k}', f'Ankle_{k}', j('ankle') + V(0, .004, -.002), .0205, .086, 'gunmetal', 'steel', cap='steel')
    shoe(b, s, k, x)


def shoe(b, s, k, x):
    c = V(x + s * .008, 0, 0)
    upper = Loft([
        R(.030, .058, .100, p=2.6, c=(0, .030)), R(.033, .0715, .1135, .004, p=2.6, c=(0, .030)), R(.056, .0735, .1150, AUTO, p=2.5, c=(0, .029)), R(.086, .0665, .1010, AUTO, p=2.4, c=(0, .019)),
        R(.112, .0565, .0765, AUTO, p=2.3, c=(0, .003)), R(.136, .0480, .0545, .008, p=2.2, c=(0, -.010)), R(.143, .0430, .0480, .003, p=2.2, c=(0, -.010)), R(.137, .0385, .0435, .002, c=(0, -.010)), R(.10, .035, .04, c=(0, -.010))], at=c)

    def paint(T):
        o = T.v < _v_at(T, T.t.max())
        # Pomarańczowy nosek i kremowa cholewka z klinem na podbiciu.
        toe = T.y - .052 - .75 * np.abs(T.x) * (T.t < 9) + 0
        nose = .083 - np.hypot(T.x * .98, (T.y - .124) * .98)
        T.zone(np.where(o, nose, -.05), 'orange', width=.0028)
        T.groove(np.where(o & (nose < 0) & (T.y > -.02), np.abs(T.x) - .030 - .22 * np.clip(T.t - .09, 0, 1), 1), width=.0024)
        T.groove(np.where(o & (T.y < .0) & (nose < 0), T.y + .040 + .35 * (T.t - .08), 1), width=.0024)
        _ = toe
    b.add(f'but_{k}', f'Foot_{k}', upper, 'cream', paint, density=1.05, finer=1.4)
    tread(b, f'podeszwa_{k}', f'Foot_{k}', c + V(0, 0, .030), .0745, .1170, .036, 2.6, 'soot', teeth=20, depth=.006)
    for i, (px, py, pz) in enumerate(((s, .055, -.40), (-s, .055, -.40), (s, .02, .30))):
        q, n = hit(upper, c + V(px * .3, .045 + py, pz * .3), V(-px, 0, -pz))
        screw(b, f'śruba_buta_{k}{i}', f'Foot_{k}', q, n, .0034)


def tail(b):
    path = Path(TAIL, up=(1, 0, 0), dense=1800)
    n = path.length
    joints = [0, .085, .165, .250, .340, .435, .535, .640, .750, .860]
    radius = lambda s: np.interp(s, (0, .08, .17, .25, .34, .44, .54, .64, .75, .86, .93, .975, 1), (.030, .048, .066, .083, .100, .112, .116, .110, .093, .062, .036, .0155, .004))
    parent = 'Pelvis'
    b.bone('Socket_Tail', 'Pelvis', path.at(0), True)
    # Harmonijka u nasady.
    b.add('ogon_nasada', 'Pelvis', Loft([R(-.03, .030), *sum(([R(t, .029, f=.001), R(t + .003, .0345, f=.002), R(t + .009, .0345, f=.002), R(t + .012, .029, f=.001)] for t in (-.012, .002, .016, .030)), []), R(.06, .028)], path=path), 'gunmetal', density=.8)
    for i, start in enumerate(joints):
        name = f'Tail_{i + 1:02d}'
        at = path.at(start * n)
        b.bone(name, parent, at)
        parent = name
        last = i == len(joints) - 1
        end = 1.0 if last else joints[i + 1]
        s0, s1 = start * n + (.034 if i == 0 else .0016), end * n
        r0, r1 = radius(start), radius(end)
        L = s1 - s0
        lip = .012 + .05 * r0
        wave = .16 * r0

        def scallop(q, u, v, s0=s0, L=L, wave=wave, last=last, first=i == 0, r0=r0, r1=r1):
            # Krawędzie łusek wybrzuszają się po zewnętrznej stronie ogona.
            t = np.clip((q[..., 2] - s0) / L, -.2, 1.25)
            a = np.arctan2(q[..., 0], np.where(np.abs(q[..., 1]) + np.abs(q[..., 0]) < 1e-9, 1e-9, q[..., 1]))
            shape = np.cos(a * 2) * .55 + .45 * np.cos(a * 4) * .5
            front = 0 if first else 1
            edge = (front * (1 - t) + (0 if last else 1) * t)
            out = q.copy()
            out[..., 2] += wave * shape * edge * np.clip(np.hypot(q[..., 0], q[..., 1]) / max(r0, r1) * 1.5, 0, 1)
            return out
        mids = [R(s0 + L * f, float(radius(start + (end - start) * f)) * (1.035 - .035 * f), f=AUTO) for f in (.22, .45, .68, .88)]
        big = r0 * 1.075
        rows = [R(s0 + .024, r0 * .72), R(s0 + .001, r0 * .84, f=.004), R(s0 - .004, big * .97, f=.004), R(s0 + .004, big, f=.005), R(s0 + lip, big * .995 if not last else big * .98, f=.008)]
        if last:
            tip = [R(s0 + L * f, float(radius(start + (end - start) * f)), f=AUTO) for f in (.35, .55, .74, .88, .97)]
            rows += tip + [R(s1, 0)]
        else:
            rows += [q for q in mids if q.q[0] > s0 + lip * 1.4] + [R(s1 + .010, r1 * .93, f=.004), R(s1 + .012, r1 * .80, f=.003), R(s1 + .012, 0)]
        shell = Loft(rows, path=path, warp=scallop)

        def plates(T, i=i, s0=s0, L=L, last=last):
            shell_side = T.t > s0 + .002
            offset = 45 * (i % 2)
            a = (T.th - offset + 45) % 90 - 45
            seam = np.radians(a) * np.hypot(T.x, T.y) + .012 * np.sin(np.clip((T.t - s0) / L, 0, 1) * math.pi) * (1 if i % 2 else -1)
            if i < 8:
                T.groove(np.where(shell_side & (np.abs(a) < 30), seam, 1), width=.0026)
            if last:
                T.groove(np.where(shell_side, T.t - s0 - L * .30 - .010 * np.cos(np.radians(T.th * 3)), 1), width=.0024)
        color = 'cream' if i >= 8 else 'orange'
        b.add(f'ogon{i}', name, shell, color, plates, density=.92, finer=1.0)
        if i < 9:
            for q in range(4):
                a = math.radians(q * 90 + 45 * (i % 2) + 14)
                d = path.at(s0 + L * .30, path.a) * math.cos(a) + path.at(s0 + L * .30, path.b) * math.sin(a)
                p, m = hit(shell, path.at(s0 + L * .34) + d * .3, -d)
                screw(b, f'śruba_ogona{i}{q}', name, p, m, .0036, lods=(0,))


CLOSE = {'glowa': ((0, CY + .04, .02), .60), 'tulow': ((0, .56, 0), .36), 'nogi': ((0, .22, 0), .50), 'ogon': ((0, .60, -.3), .85), 'dlon': ((.116, .36, .0), .2)}


def pictures(body, folder):
    import os
    import faces
    import paint
    os.makedirs(folder, exist_ok=True)
    picture = paint.write_image(os.path.join(folder, 'Merchant_face_1024.png'), paint.srgb(faces.draw('merchant', color=(.10, 1, .52))))
    body.extra['Display'] = {'emissiveFactor': [1, 1, 1], '_emission': picture, 'extensions': {'KHR_materials_emissive_strength': {'emissiveStrength': 1.6}},
                             'pbrMetallicRoughness': {'baseColorFactor': [.004, .005, .007, 1], 'metallicFactor': 0.0, 'roughnessFactor': .10}}
_ = _flip

VIEW = 1.27
