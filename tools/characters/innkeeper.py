"""Host, karczmarz: brzuch z prawdziwej beczki z kranem, fartuch, ścierka na ramieniu i kufel."""
from robot import *
from body import Body
from echo import tread, _v_at

H = 1.055
J = {'pelvis': V(0, .335, 0), 'spine': V(0, .365, 0), 'chest': V(0, .46, 0), 'neck': V(0, .735, 0), 'head': V(0, .758, 0),
     'top': V(0, 1.10, 0), 'front': V(0, .56, .18), 'back': V(0, .56, -.18),
     'shoulder': V(.165, .652, 0), 'arm': V(.228, .652, 0), 'elbow': V(.236, .484, 0), 'wrist': V(.236, .306, 0),
     'hip': V(.092, .305, 0), 'knee': V(.106, .212, 0), 'ankle': V(.110, .118, -.012)}
HAND = .158
AMBER = (1, .40, .035)
SPOUT = V(0, .500, .262)
MUG = {'height': .150, 'top': .0485, 'floor': .012}


def build():
    b = Body('Innkeeper', sole=(.125, -.080), knee_out=.35)
    skeleton(b, J)
    b.extra = {'Amber': light_material(AMBER, 1.25), 'Display': {'_face': 'innkeeper'},
               'Beer': {'pbrMetallicRoughness': {'baseColorFactor': [.78, .30, .022, 1], 'metallicFactor': 0., 'roughnessFactor': .10}, 'emissiveFactor': [.10, .035, .002]},
               'Foam': {'pbrMetallicRoughness': {'baseColorFactor': [.90, .84, .70, 1], 'metallicFactor': 0., 'roughnessFactor': .72}}}
    head(b)
    barrel(b)
    tap(b)
    for s in (1, -1):
        arm(b, s)
        leg(b, s)
    apron(b)
    towel(b)
    mug(b)
    b.ao_pose = {
        **{f'UpperArm_{k}': (rot('z', s * 38), None, None) for k, s in (('L', 1), ('R', -1))},
        **{f'Thigh_{k}': (rot('z', s * 10), None, None) for k, s in (('L', 1), ('R', -1))}}
    return b


CY = .905


def head(b):
    c = V(0, CY, .004)
    up = (0, .020)
    shell = Loft([
        R(-.150, 0), R(-.150, .100, .070, AUTO, p=3), R(-.118, .172, .120, AUTO, p=3.3), R(-.030, .208, .149, AUTO, p=3.5), R(.060, .208, .149, AUTO, p=3.6),
        R(.125, .188, .131, AUTO, p=3.6), R(.151, .160, .100, .020, p=3.8, c=(0, .010)), R(.1575, .1495, .0835, .006, p=4.2, c=up), R(.1555, .1435, .0775, .004, p=4.2, c=up),
        R(.1455, .1405, .0745, .003, p=4.2, c=up), R(.1455, 0, p=4, c=up)], at=c, axis=FRONT, start=-90)

    def paint(T):
        outer = T.v < _v_at(T, T.t.max())
        T.groove(np.where(outer, T.t - .086, 1), width=.0026)
        T.groove(np.where(outer & (T.t < .086), T.t + .070, 1), width=.0024)
        T.groove(np.where(outer & (T.t < -.070), np.abs(T.x) - .070, 1), width=.0024)
        T.groove(np.where(outer & (T.t < .086) & (T.t > -.070) & (T.y < 0), T.y + .105, 1), width=.0022)
        rim = (T.v > _v_at(T, T.t.max())) & (T.t < .1545)
        T.fill(rim.astype('f4'), 'black')
        for y in (-.030, -.015, 0, .015, .030):
            f = np.where(T.t < -.11, np.minimum(.0026 - np.abs(T.y - y), .044 - np.abs(T.x)), -1)
            T.groove(f, width=.0026, depth=.004)
            T.fill(T.inside(f), 'black')
    b.add('głowa', 'Head', shell, 'green', paint, density=1.15, finer=1.5)
    b.bone('FaceScreen', 'Head', c + V(0, .020, .150))
    flat = lambda p, uv: np.stack([.5 + (p[:, 0] - c[0]) / .284, .5 - (p[:, 1] - c[1] - .020) / .284], 1)
    b.add('ekran', 'FaceScreen', Loft([R(.142, .1415, .0755, p=4.2, c=up), R(.1475, .1405, .0745, .002, p=4.2, c=up), R(.1545, .108, .056, AUTO, p=3.6, c=up), R(.1590, .055, .028, AUTO, p=2.8, c=up), R(.1598, 0, p=2.4, c=up)], at=c, axis=FRONT, start=-90),
          'Display', uv=flat, finer=1.3)
    whiskers(b, shell, c)
    # Stalowa płytka z lampką na czubku, z czterema nitami.
    top = conform(shell, 1)

    def lay(q, u, v):
        out = q.copy()
        out[..., 2] = q[..., 2] + top(q[..., 0], q[..., 1] + .022)
        return out
    b.add('płytka', 'Head', Loft([R(-.008, .064, .066, p=6), R(.0035, .063, .065, .002, p=6), R(.0055, .060, .062, .0015, p=6), R(.0055, .03, .03, p=6), R(.0055, 0, p=6)], at=V(0, 0, .022), axis=UPRIGHT, warp=lay), 'steel', density=1.1, finer=1.4)
    for i, (x, z) in enumerate(((-.050, -.052), (.050, -.052), (-.050, .052), (.050, .052))):
        p, n = hit(shell, V(x, CY + .4, z + .022), (0, -1, 0))
        screw(b, f'nit_płytki{i}', 'Head', p + n * .0052, n, .0052, 'iron', lods=(0, 1))
    p, n = hit(shell, V(0, CY + .4, .036), (0, -1, 0))
    ax = frame(n, (0, 0, 1))
    b.add('lampka_podstawa', 'Head', Loft([R(.0, .047, .022, p=3), R(.012, .045, .020, .004, p=3), R(.017, .038, .0145, .003, p=3), R(.017, 0)], at=p + n * .003, axis=ax), 'steel')
    lamp(b, 'lampka', 'Head', p + n * .0205, ax, .031, .0080, 'iron', 'Amber', p=3.6, rim=.0038, depth=.004)
    b.add('obejma', 'Head', Loft([R(-.012, .05), R(-.012, .070, f=.004), R(.006, .080, f=.005), R(.022, .070, f=.004), R(.03, .05)], at=V(0, .757, 0)), 'gunmetal')
    for s in (1, -1):
        k = mirrored(s)
        b.add(f'ucho_{k}', 'Head', Loft([
            R(-.03, .066), R(.004, .066, f=.004), R(.011, .062, f=.003), R(.012, .060, f=.001), R(.026, .059, f=.005), R(.032, .052, f=.003), R(.029, .0485, f=.0015), R(.029, .0445, f=.0015),
            R(.036, .042, f=.003), R(.038, .030, f=.003), R(.036, .0285, f=.001), R(.036, .0265, f=.001), R(.041, .024, f=.003), R(.042, 0)], at=V(s * .194, CY - .012, -.014), axis=LEFT if s > 0 else RIGHT),
            'copper', lambda T: (T.fill(((T.t < .0115) & (T.v < .4)).astype('f4'), 'gunmetal'), T.fill(((np.hypot(T.x, T.y) < .0465) & (T.v > .5)).astype('f4'), 'gunmetal')), density=1.05)
    for i, d in enumerate(((.85, .55, .55), (-.85, .55, .55), (.75, .75, -.6), (-.75, .75, -.6), (.80, -.62, -.4), (-.80, -.62, -.4))):
        p, n = hit(shell, c + V(*d) * .5, -V(*d))
        rivet(b, f'nit_głowy{i}', 'Head', p, n, .0046, 'copper', lods=(0, 1))


UPRIGHT = np.stack([V(1, 0, 0), V(0, 0, 1), V(0, 1, 0)], 1)


def whiskers(b, shell, c):
    """Dwie kratki wentylacyjne wygięte jak podkręcone wąsy."""
    front = conform(shell, 2)
    for s in (1, -1):
        def bend(q, u, v, s=s):
            x, y = q[..., 0], q[..., 1]
            f = (x + .062) / .124                       # 0 przy środku twarzy, 1 na zewnątrz
            narrow = np.interp(f, (-.1, .12, .4, .8, 1.1), (.75, 1.0, 1.05, .74, .30))
            wx = s * (.082 + x * (1 - .06 * f))
            wy = CY - .101 + y * narrow + .052 * np.clip(f - .12, 0, 2) ** 1.7 - .007 * (1 - f)
            return np.stack([wx, wy, front(wx, wy) + q[..., 2]], -1)

        def slats(T):
            inner = T.v > _v_at(T, T.t.max() - .0002)
            f = (T.x + .062) / .124
            stripe = np.sin((T.x * 1.0 + T.y * .75) * 2 * math.pi / .0125)
            slot = inner & (T.t < .0035) & (stripe < .15)
            T.fill((inner & (T.t < .0035)).astype('f4'), 'gunmetal')
            T.fill(slot.astype('f4'), 'black')
            T.height -= (slot * .002).astype('f4')
            T.cavity = np.maximum(T.cavity, slot.astype('f4') * .9)
            _ = f
        b.add(f'wąs_{mirrored(s)}', 'Head', Loft([R(-.008, .0635, .0185, p=3.4), R(.0045, .0620, .0172, .003, p=3.4), R(.0070, .0590, .0142, .002, p=3.4), R(.0045, .0565, .0118, .0015, p=3.4), R(.0010, .0560, .0112, .001, p=3.4), R(.0010, 0, p=3)],
                                                  axis=np.eye(3), warp=bend), 'copper', slats, density=1.6, finer=1.5)


# --- beczka ---
PROFILE = ((.332, .150, .130), (.420, .186, .158), (.530, .204, .172), (.640, .192, .163), (.735, .158, .138))


def girth(y):
    ys = np.linspace(.332, .735, 200)
    # Łuk klepek: gładka krzywa przez punkty profilu.
    a = np.polyval(np.polyfit([p[0] for p in PROFILE], [p[1] for p in PROFILE], 3), ys)
    d = np.polyval(np.polyfit([p[0] for p in PROFILE], [p[2] for p in PROFILE], 3), ys)
    return np.interp(y, ys, a), np.interp(y, ys, d)


STAVES = 20


def barrel(b):
    b.bone('Barrel', 'Torso', J['chest'])
    rings = [R(.345, 0), R(.345, .128, .110, f=.002), R(.332, .134, .115, f=.002), R(.332, .150, .130, f=.004)]
    rings += [R(y, *girth(y), f=AUTO) for y in np.linspace(.352, .716, 9)]
    rings += [R(.736, girth(.736)[0], girth(.736)[1], f=.004), R(.736, .140, .121, f=.002), R(.722, .134, .115, f=.002), R(.722, 0)]
    body = Loft(rings, start=90 + 180 / STAVES)

    def wood(T):
        side = (T.v > _v_at(T, .3335)) & (T.t > .3325) & (T.v < _v_at(T, .7355))
        T.stave = np.floor((T.u % 1.0) * STAVES)
        f = (T.u * STAVES) % 1 - .5
        width = 2 * math.pi * np.hypot(T.x, T.y) / STAVES
        T.across, T.along = f * width, T.t.copy()
        # Dna beczki z prostych desek.
        ends = ~side
        T.stave = np.where(ends, 40 + np.floor(T.x / .045), T.stave)
        T.across = np.where(ends, T.x, T.across)
        T.along = np.where(ends, T.y, T.along)
        gap = np.where(side, .5 - np.abs(f), 1)
        T.groove(np.where(side, gap, 1), width=.0030, depth=.0024)
        T.height += (np.where(side, np.sqrt(np.clip(1 - (2 * f) ** 2 * .6, 0, 1)), 0) * .0016).astype('f4')
        T.groove(np.where(ends, (T.x / .045 + .5) % 1 - .5, 1), width=.0026)
        # Wilgoć pod kranem i przy dolnej obręczy.
        under = np.clip(1 - np.abs(T.x) / .045, 0, 1) * np.clip((.545 - T.t) / .03, 0, 1) * (T.y > 0)
        T.damp = np.clip(under * .9 + np.clip((.40 - T.t) / .06, 0, 1) * .6 + np.clip((T.t - .70) / .04, 0, 1) * .25, 0, 1)
    b.add('beczka', 'Barrel', body, 'oak', wood, density=1.25, finer=1.4)
    for i, (y, h) in enumerate(((.690, .030), (.462, .036), (.372, .030))):
        a0, d0 = girth(y - h / 2)
        a1, d1 = girth(y + h / 2)
        am, dm = girth(y)
        e = .0052
        hoop = Loft([R(y - h / 2, a0 - .004, d0 - .004), R(y - h / 2, a0 + e, d0 + e, f=.0015), R(y, am + e, dm + e, f=AUTO), R(y + h / 2, a1 + e, d1 + e, f=.0015), R(y + h / 2, a1 - .004, d1 - .004)])
        b.add(f'obręcz{i}', 'Barrel', hoop, 'iron', lambda T, y=y, h=h: (T.groove(np.where(np.abs(T.v - .5) < .5, T.t - y - h * .34, 1), width=.0016, depth=.0006), T.groove(T.t - y + h * .34, width=.0016, depth=.0006)), density=1.0, finer=1.2)
        for q in range(14):
            t = 2 * math.pi * (q + .5) / 14
            p, n = hit(hoop, V(math.cos(t) * .5, y, math.sin(t) * .5), -V(math.cos(t), 0, math.sin(t)))
            rivet(b, f'nit_obręczy{i}{q}', 'Barrel', p, n, .0058, 'copper', lods=(0, 1))
    # Szkielet: kołnierz szyi, wsporniki barków i listwy na plecach.
    b.add('szyja', 'Neck', Loft([R(-.02, .044), *sum(([R(y, .046, f=.002), R(y + .004, .053, f=.003), R(y + .011, .053, f=.003), R(y + .015, .046, f=.002)] for y in (-.012, .004)), []), R(.03, .044)], at=V(0, .748, 0)), 'gunmetal')
    b.add('kołnierz', 'Torso', Loft([R(.716, .105, .095), R(.744, .102, .092, .004), R(.750, .086, .078, .004), R(.746, .064, .060, .003), R(.73, .060, .056)]), 'iron')
    for s in (1, -1):
        k = mirrored(s)
        side = LEFT if s > 0 else RIGHT
        b.add(f'wspornik_{k}', 'Torso', Loft([R(-.04, .056, .062, p=5), R(.010, .053, .059, .004, p=5), R(.015, .046, .052, .003, p=5), R(.015, 0, p=5)], at=V(s * .172, .640, 0), axis=side), 'iron', chart='wspornik')
        for q, (z, y) in enumerate(((-.040, .045), (.040, .045), (-.040, -.045), (.040, -.045))):
            rivet(b, f'nit_wspornika_{k}{q}', 'Torso', V(s * .186, .640 + y, z), (s, 0, 0), .0055, 'copper', lods=(0,))
        # Listwa kręgosłupa.
        path = Path([V(s * .052, y, -girth(y)[1] * math.sqrt(1 - (.052 / girth(y)[0]) ** 2) - .009) for y in np.linspace(.345, .728, 9)], up=(0, 0, -1))
        b.add(f'listwa_{k}', 'Barrel', Loft([R(0, .012, .0045, p=5), R(path.length, .012, .0045, p=5)], path=path), 'gunmetal', chart='listwa', density=.8)
    # Czop wlewu na plecach.
    p, n = hit(body, V(0, .575, -.5), (0, 0, 1))
    b.add('czop', 'Barrel', Loft([R(-.004, .026), R(.005, .026, f=.002), R(.007, .022, f=.002), R(.007, .017, f=.001), R(.016, .0155, f=.003), R(.017, 0)], at=p, axis=frame(n)), 'brass', lambda T: T.fill((T.t > .0075).astype('f4'), 'oak'))
    b.add('biodra', 'Pelvis', Loft([R(.262, 0), R(.262, .060, .055, AUTO, p=2.6), R(.285, .115, .090, AUTO, p=3), R(.322, .135, .108, .008, p=2.8), R(.338, .128, .102, .004, p=2.6), R(.338, 0)]), 'gunmetal', lambda T: T.groove(T.t - .300, width=.0026), density=.7)


# --- kran ---
def tap(b):
    z0 = girth(.565)[1]
    o = V(0, .565, z0)
    b.add('kran_kołnierz', 'Barrel', Loft([R(-.006, .046), R(.004, .046, f=.002), R(.007, .0425, f=.002), R(.007, .030, f=.002), R(.013, .0265, f=.003), R(.015, .020, f=.002), R(.028, .0165, f=.002), R(.029, .0195, f=.0015), R(.034, .0195, f=.0015), R(.035, .0145, f=.001), R(.058, .0145)],
                                          at=o, axis=FRONT), 'gold', density=1.4, finer=1.2)
    for i in range(6):
        a = math.radians(60 * i + 30)
        screw(b, f'śruba_kranu{i}', 'Barrel', o + V(.0365 * math.cos(a), .0365 * math.sin(a), .007), (0, 0, 1), .0046, 'brass', lods=(0, 1))
    c = o + V(0, 0, .054)
    spout = Path([c + V(0, 0, -.012), c + V(0, .001, .008), c + V(0, -.004, .022), c + V(0, -.018, .033), c + V(0, -.038, .036), V(0, SPOUT[1], c[2] + .036)])
    n = spout.length
    b.add('kran_wylewka', 'Barrel', Loft([R(0, .0150), R(.02, .0155, f=AUTO), R(n - .022, .0130, f=AUTO), R(n - .012, .0130, f=.001), R(n - .010, .0158, f=.0015), R(n - .002, .0158, f=.0015), R(n, .0142, f=.001), R(n, .0105, f=.001), R(n - .012, .0100), R(n - .012, 0)], path=spout), 'gold',
          lambda T: T.fill(((T.v > .9) & (np.hypot(T.x, T.y) < .0098)).astype('f4'), 'black'), density=1.4, finer=1.2)
    b.add('kran_zawór', 'Barrel', Loft([R(-.020, .006), R(-.019, .013, f=.003), R(-.013, .0165, f=.003), R(.012, .0175, f=.003), R(.016, .0215, f=.002), R(.023, .0215, f=.002), R(.025, .0165, f=.0015), R(.034, .0150, f=.002), R(.035, .0125, f=.001), R(.044, .0105)], at=c), 'gold', density=1.4)
    b.bone('Socket_Tap', 'Barrel', V(0, SPOUT[1], c[2] + .036), True)
    pivot = c + V(0, .052, 0)
    b.bone('Tap_Lever', 'Barrel', pivot)
    b.add('dźwignia_gałka', 'Tap_Lever', Loft([R(-.012, .009), R(-.009, .0150, f=.002), R(-.002, .0165, f=AUTO), R(.008, .0145, f=AUTO), R(.013, .008, f=.002), R(.017, .0065, f=.002), R(.020, .003, f=.002), R(.0205, 0)], at=pivot), 'gold', density=1.4)
    aim = unit(V(.97, .16, .06))
    b.add('dźwignia', 'Tap_Lever', Loft([R(.006, .0072), R(.018, .0072, f=.002), R(.020, .0115, f=.0015), R(.025, .0115, f=.0015), R(.027, .0095, f=.0015), R(.040, .0125, f=AUTO), R(.075, .0155, f=AUTO), R(.094, .0140, f=.006), R(.098, .007, f=.004), R(.098, 0)], at=pivot, axis=frame(aim)),
          'red', lambda T: T.fill((T.t < .0262).astype('f4'), 'gold'), density=1.5, finer=1.2)
    b.bone('Socket_Lever', 'Tap_Lever', pivot + aim * .062, True)


# --- kończyny ---
def arm(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    side = LEFT if s > 0 else RIGHT
    j = lambda n: J[n] * m
    x, y, z = j('arm')
    b.add(f'bark_wał_{k}', f'Shoulder_{k}', Loft([R(-.02, .040), *sum(([R(t, .040, f=.001), R(t + .004, .046, f=.003), R(t + .010, .040, f=.001)] for t in (0, .011, .022)), []), R(.07, .036)], at=V(s * .176, y, 0), axis=side), 'gunmetal', density=.6, chart='bark_wał')
    # Naramiennik: skorupa z podwiniętym brzegiem, przykręcona do barku.
    pad = Loft([R(-.030, .064, .076), R(-.034, .078, .088, .003), R(-.030, .0855, .0955, .004), R(.004, .0885, .0980, AUTO), R(.045, .073, .080, AUTO), R(.066, .040, .044, AUTO), R(.0705, 0)],
               at=V(s * .222, .668, 0), axis=frame(unit(V(s * .56, .83, 0)), (0, 0, 1)))

    def shield(T):
        o = T.v > _v_at(T, -.0335)
        T.groove(np.where(T.t > -.029, T.t + .012, 1), width=.0028)
        T.groove(np.where(T.t > -.012, T.t - .046, 1), width=.0026)
        _ = o
    b.add(f'naramiennik_{k}', f'Shoulder_{k}', pad, 'green', shield, density=1.05, finer=1.4)
    for i, a in enumerate((60, 120, 240, 300)):
        t = math.radians(a)
        ax = frame(unit(V(s * .56, .83, 0)), (0, 0, 1))
        d = ax[:, 0] * math.cos(t) + ax[:, 1] * math.sin(t)
        p, n = hit(pad, V(s * .222, .668, 0) - ax[:, 2] * .021 + d * .3, -d)
        rivet(b, f'nit_naramiennika_{k}{i}', f'Shoulder_{k}', p, n, .0060, 'copper', lods=(0, 1))
    b.add(f'ramię_{k}', f'UpperArm_{k}', Loft([R(-.034, .012), R(-.022, .040, f=AUTO), R(.004, .048, f=AUTO), *sum(([R(t, .043, f=.002), R(t + .004, .0525, f=.004), R(t + .022, .0535, f=.005), R(t + .026, .043, f=.002)] for t in (.022, .051, .080)), []), R(.110, .041, f=.003), R(.13, .036)],
                                              at=V(x, y, z), axis=frame((J['elbow'][0] * s - x, J['elbow'][1] - y, 0), (0, 0, 1))), 'gunmetal', density=.95, chart='ramię', finer=1.2)
    drum(b, f'łokieć_{k}', f'UpperArm_{k}', j('elbow'), .0455, .096, 'copper', 'steel', cap='gunmetal')
    b.add(f'łokieć_rdzeń_{k}', f'Elbow_{k}', Loft([R(-.026, 0), R(-.026, .040, f=.003), R(.026, .040, f=.003), R(.026, 0)], at=j('elbow'), axis=LEFT), 'gunmetal', chart='łokieć_rdzeń', density=.7)
    b.add(f'łokieć_szyjka_{k}', f'Elbow_{k}', Loft([R(.020, .032), R(.040, .035, f=.003), R(.05, .035)], at=j('elbow'), axis=DOWN), 'gunmetal', chart='łokieć_szyjka', density=.7)
    x = j('elbow')[0]
    fore = Loft([R(0, .032), R(0, .046, .048, .004), R(.008, .0560, .058, .007), R(.050, .0665, .0675, AUTO), R(.088, .0655, .0665, AUTO), R(.112, .0585, .0595, .003), R(.112, .04)], at=V(x, .452, z), axis=DOWN)

    def plates(T):
        T.groove(np.where(T.t < .111, T.t - .020, 1), width=.0026)
        T.groove(np.where((T.t > .020) & (T.x * s < 0) & (T.t < .111), T.y, 1), width=.0026)
        T.groove(np.where((T.t > .020) & (T.x * s > 0) & (T.t < .111), np.abs(T.y) - .034, 1), width=.0024)
    b.add(f'przedramię_{k}', f'Forearm_{k}', fore, 'green', plates, density=1.05, finer=1.4)
    b.add(f'mankiet_{k}', f'Forearm_{k}', Loft([R(.106, .050), R(.108, .0625, f=.002), R(.131, .0590, f=.002), R(.133, .054, f=.002), R(.128, .046, f=.002), R(.11, .04)], at=V(x, .452, z), axis=DOWN), 'copper', density=1.0, chart='mankiet', finer=1.2)
    for i, a in enumerate((40, 140, 270)):
        t = math.radians(a)
        d = V(math.cos(t) * s, 0, math.sin(t))
        p, n = hit(fore, V(x, .441, z) + d * .2, -d)
        rivet(b, f'nit_ręki_{k}{i}', f'Forearm_{k}', p, n, .0050, 'copper', lods=(0, 1))
    b.add(f'nadgarstek_{k}', f'Wrist_{k}', Loft([R(-.026, .010), R(-.018, .030, f=AUTO), R(0, .036, f=AUTO), *sum(([R(t, .031, f=.001), R(t + .003, .036, f=.002), R(t + .008, .036, f=.002), R(t + .011, .031, f=.001)] for t in (.006,)), []), R(.024, .028)], at=j('wrist'), axis=DOWN), 'gunmetal', chart='nadgarstek', density=.8)

    def knuckles(T):
        T.groove(np.where(np.hypot(T.x, T.y) > .001, T.t - HAND * .30, 1), width=.0024)
    hand(b, s, J['wrist'] + V(0, -.012, 0), HAND, 'green', 'gunmetal', 'steel', 3, 2.30, palm_paint=knuckles, finger='steel')


def leg(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    j = lambda n: J[n] * m
    b.add(f'biodro_{k}', f'Thigh_{k}', Loft([R(-.052, .012), R(-.040, .040, f=AUTO), R(-.006, .056, f=AUTO), R(.025, .050, f=AUTO), R(.05, .045)], at=j('hip'), axis=DOWN), 'gunmetal', chart='biodro', density=.7)
    hx, kx = j('hip')[0], j('knee')[0]
    ax = frame((kx - hx, J['knee'][1] - J['hip'][1], 0), (0, 0, 1))
    thigh = Loft([R(.018, .045), R(.016, .058, .060, .004), R(.026, .0685, .0705, .007), R(.060, .0735, .0755, AUTO), R(.076, .0720, .0740, .004), R(.080, .066, .068, .003), R(.07, .05)], at=j('hip'), axis=ax)
    b.add(f'udo_{k}', f'Thigh_{k}', thigh, 'green', lambda T: T.groove(np.where(T.t > .02, T.y - .01, 1), width=.0026), finer=1.3)
    b.add(f'kolano_{k}', f'Knee_{k}', Loft([R(-.050, .02), R(-.036, .044, f=AUTO), R(0, .056, f=AUTO), R(.036, .052, f=AUTO), R(.07, .046)], at=j('knee'), axis=DOWN), 'gunmetal', chart='kolano', density=.7)
    x = kx
    shin = Loft([R(.0, .046), R(-.002, .0625, .0645, .004), R(.008, .0720, .0745, .006), R(.040, .0775, .081, AUTO), R(.062, .0770, .081, .004), R(.066, .070, .074, .003), R(.05, .06)], at=V(x, .206, -.004), axis=DOWN)
    b.add(f'łydka_{k}', f'LowerLeg_{k}', shin, 'green', lambda T: T.groove(np.where(T.t > .004, np.abs(T.x) - .030, 1), width=.0026), finer=1.3)
    b.add(f'łydka_obręcz_{k}', f'LowerLeg_{k}', Loft([R(.046, .072, .075), R(.046, .0805, .0842, .002), R(.060, .0805, .0842, .002), R(.060, .070, .074)], at=V(x, .206, -.004), axis=DOWN), 'copper', chart='łydka_obręcz', density=.9)
    b.add(f'kostka_{k}', f'Ankle_{k}', Loft([R(-.050, .030), R(-.034, .050, f=AUTO), R(0, .060, f=AUTO), R(.04, .058)], at=j('ankle'), axis=DOWN), 'gunmetal', chart='kostka', density=.6)
    c = V(x + s * .012, 0, 0)
    boot = Loft([
        R(.040, .070, .104, p=2.7, c=(0, .032)), R(.043, .0865, .1260, .004, p=2.7, c=(0, .032)), R(.070, .0890, .1275, AUTO, p=2.6, c=(0, .031)), R(.104, .0835, .1130, AUTO, p=2.5, c=(0, .022)),
        R(.132, .0750, .0880, AUTO, p=2.3, c=(-s * .004, .006)), R(.150, .0680, .0720, .008, p=2.2, c=(-s * .010, -.006)), R(.155, .062, .066, .003, p=2.2, c=(-s * .010, -.008)), R(.146, .057, .061, .002, c=(-s * .010, -.008)), R(.12, .05, .055, c=(-s * .010, -.008))], at=c)

    def paint(T):
        o = T.v < _v_at(T, T.t.max())
        toe = np.hypot(T.x * .95, T.y - .165) - .118
        T.groove(np.where(o & (T.y > .0), toe, 1), width=.0028)
        T.groove(np.where(o & (toe > 0), T.t - .098 + .20 * (T.y - .02), 1), width=.0026)
        T.groove(np.where(o & (T.y < -.02) & (T.t > .04), T.x, 1), width=.0026)
    b.add(f'but_{k}', f'Foot_{k}', boot, 'green', paint, density=1.05, finer=1.4)
    b.add(f'but_listwa_{k}', f'Foot_{k}', Loft([R(.038, .080, .118, p=2.7), R(.040, .0925, .1315, .002, p=2.7), R(.053, .0925, .1315, .002, p=2.7), R(.055, .084, .122, p=2.7)], at=c + V(0, 0, .032)), 'copper', density=.85)
    tread(b, f'podeszwa_{k}', f'Foot_{k}', c + V(0, 0, .032), .0925, .1325, .041, 2.7, 'rubber', teeth=20, depth=.008)
    # Pasek z okrągłą nakrętką po zewnętrznej stronie kostki.
    outside = V(s, 0, .12)
    p, n = hit(boot, c + V(s * .3, .108, -.006), -unit(outside))
    b.add(f'but_śruba_{k}', f'Foot_{k}', Loft([R(-.010, .021), R(.004, .021, f=.002), R(.006, .017, f=.002), R(.005, .0135, f=.001), R(.009, .012, f=.002), R(.010, 0)], at=p, axis=frame(n)), 'copper', chart='but_śruba', density=1.1)
    for i, (px, y, pz) in enumerate(((s, .080, .55), (-s, .080, .55), (s, .080, -.6), (-s, .080, -.6))):
        d = unit(V(px, 0, pz))
        p, n = hit(boot, c + V(0, y, .02) + d * .4, -d)
        rivet(b, f'nit_buta_{k}{i}', f'Foot_{k}', p, n, .0052, 'copper', lods=(0,))


# --- tkaniny ---
def apron(b):
    """Lniany fartuch: pas pod kranem, fałdy schodzące od wiązania i sześć kości ruchu."""
    top, low = .372, .178
    for i, (n, a) in enumerate((('R', -52), ('C', 0), ('L', 52))):
        t = math.radians(a)
        for q, y in ((1, .335), (2, .235)):
            b.bone(f'Apron_{n}{q}', 'Pelvis' if q == 1 else f'Apron_{n}1', V(.182 * math.sin(t), y, .165 * math.cos(t)))

    def mid(s, t):
        s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
        a = np.radians((s - .5) * 2 * (88 - 14 * t))
        y = top + (low - top) * t - .010 * np.cos(np.pi * (s - .5) * 2) * t + .012 * np.abs(s - .5) * 2 * (1 - t)
        ga, gd = girth(np.clip(y, .345, .7))
        flare = .0135 + .020 * t
        fold = (np.sin(s * 21 + 1.1) * .0062 + np.sin(s * 37 + 2.2) * .0026) * np.clip(t * 1.5, 0, 1) ** .8 * (1 - .45 * np.exp(-((s - .5) / .15) ** 2))
        # Fałdy od supła po lewej stronie postaci biegną ukośnie w dół.
        drag = .0045 * np.sin((s * 1.0 + t * .55) * 34) * np.exp(-((s - 1) ** 2 + (t - .05) ** 2) / .10)
        r = flare + fold + drag
        ra, rd = np.maximum(ga, .176) + r, np.maximum(gd, .150) + r
        return np.stack([ra * np.sin(a), y, rd * np.cos(a)], -1)

    def bind(p, u, v):
        a = np.degrees(np.arctan2(p[:, 0] / .182, p[:, 2] / .165))
        col = {'R': np.clip(-a / 52, 0, 1), 'C': np.clip(1 - np.abs(a) / 52, 0, 1), 'L': np.clip(a / 52, 0, 1)}
        down = np.clip((.345 - p[:, 1]) / .05, 0, 1)
        second = np.clip((.262 - p[:, 1]) / .07, 0, 1)
        # Cztery najsilniejsze wpływy: pas, a potem dwie sąsiednie kolumny.
        near = np.where(a < 0, 0, 1)
        left, right = np.where(near == 0, col['R'], col['L']), col['C']
        out = [('Pelvis', 1 - down)]
        _ = (left, right)
        for n in 'RCL':
            out.append((f'Apron_{n}1', col[n] * down * (1 - second)))
            out.append((f'Apron_{n}2', col[n] * down * second))
        return out

    def cloth(T):
        s, turn = T.part.surface.parts(T.u)
        T.weave = .0036
        T.stains = .75
        edge = np.minimum(np.minimum(s, 1 - s) * .47, (1 - T.v) * .215)
        seam = np.abs(edge - .010)
        dash = (np.sin(np.where(edge == (1 - T.v) * .215, s * .47, T.v * .215) * 2 * math.pi / .0085) > -.2)
        stitch = np.clip(1 - seam / .0011, 0, 1) * dash
        T.height -= (stitch * .0011).astype('f4')
        T.tint(stitch, '9a7c4e', .8)
        T.groove(np.where(T.v < .985, edge - .0165, 1), width=.0024, depth=.0007)
    b.add('fartuch', bind, Slab(mid, (.50, .215), .0058), 'linen', cloth, density=1.15, finer=.62)
    # Pas dookoła i supeł z dwoma końcami po lewej stronie postaci.
    ga, gd = girth(.372)
    band = lambda t: V((ga + .015) * math.sin(t), .372 + .010 * abs(math.sin(t)), (gd + .015) * math.cos(t))
    path = Path([band(t) for t in np.linspace(0, 2 * math.pi, 33)], up=(0, 1, 0))
    ribbed = lambda T: (setattr(T, 'weave', .0032), T.groove(np.sin(T.th * math.pi / 180 * 4), width=.002, depth=.0008))
    b.add('pas', 'Pelvis', Loft([R(0, .0062, .0135, p=2.6), R(path.length, .0062, .0135, p=2.6)], path=path), 'linen', ribbed, density=.9)
    kt = math.radians(63)
    knot = band(kt) + V(math.sin(kt), 0, math.cos(kt)) * .012
    out = unit(V(math.sin(kt), 0, math.cos(kt)))
    b.add('supeł', 'Pelvis', Loft([R(-.020, .006), R(-.012, .017, .014, AUTO), R(.006, .021, .017, AUTO), R(.018, .012, .010, AUTO), R(.021, 0)], at=knot, axis=frame(unit(V(out[0] * .3, 1, out[2] * .3)), out)), 'linen', ribbed)
    b.bone('Apron_Knot', 'Pelvis', knot)
    side = np.cross((0, 1, 0), out)
    for i, (lean, length) in enumerate(((.030, .110), (-.018, .085))):
        p = Path([knot, knot + out * .013 + side * lean * .4 + V(0, -.012, 0), knot + out * .012 + side * lean * .9 + V(0, -length * .5, 0), knot + out * .010 + side * lean * 1.25 + V(0, -length, 0)], up=out)
        b.add(f'troczek{i}', 'Apron_Knot', Loft([R(0, .007, .005), R(.02, .0115, .0036, AUTO, p=3), R(p.length - .004, .0165, .0032, AUTO, p=4), R(p.length, .0160, .002, p=4), R(p.length, 0)], path=p), 'linen', ribbed)


TOWEL = [V(0, .452, .1160), V(0, .530, .1200), V(0, .610, .1190), V(0, .690, .1020), V(0, .748, .0560), V(0, .766, -.002), V(0, .752, -.066), V(0, .694, -.1130), V(0, .608, -.1240), V(0, .530, -.1230)]


def towel(b):
    """Ścierka przerzucona przez lewe ramię. Pięć kości pozwala ją zdjąć, trzymać i odłożyć."""
    x = .236
    path = Path([p + V(x, 0, 0) for p in TOWEL], up=(1, 0, 0))
    b.bone('Towel', 'Shoulder_L', V(x, .766, -.002))
    for n, i, parent in (('F1', 3, 'Towel'), ('F2', 1, 'Towel_F1'), ('B1', 7, 'Towel'), ('B2', 8, 'Towel_B1')):
        b.bone(f'Towel_{n}', parent, TOWEL[i] + V(x, 0, 0))
    half = .050

    def mid(s, t):
        s, t = np.broadcast_arrays(np.asarray(s, float), np.asarray(t, float))
        at = t * path.length
        a = (s - .5) * 2
        center = path.at(at)
        out = -path.at(at, path.a)      # na zewnątrz od ramienia
        gather = 1 - .16 * np.exp(-((t - .52) / .20) ** 2)
        fold = (np.sin(a * 6.2 + .6) * .0058 + np.sin(a * 11.5 + 2) * .0024) * (.45 + .75 * np.abs(t - .52) * 2)
        crown = -.030 * a ** 2 * np.exp(-((t - .52) / .17) ** 2)
        wobble = np.sin(t * 17 + a * 2) * .0016
        return center + np.stack([a * half * gather + .006 * np.sin(t * 5), 0 * a, 0 * a], -1) + out * (fold + wobble + .0075)[..., None] + np.stack([0 * a, crown, 0 * a], -1)

    def bind(p, u, v):
        t = v
        front, back = np.clip((.44 - t) / .12, 0, 1), np.clip((t - .60) / .12, 0, 1)
        f2, b2 = np.clip((.26 - t) / .10, 0, 1), np.clip((t - .78) / .10, 0, 1)
        return [('Towel', np.clip(1 - front - back, 0, 1)), ('Towel_F1', front * (1 - f2)), ('Towel_F2', front * f2), ('Towel_B1', back * (1 - b2)), ('Towel_B2', back * b2)]

    def stripes(T):
        T.weave = .0040
        T.stains = .35
        s, _ = T.part.surface.parts(T.u)
        for base in (.075, .925):
            for off in (-.022, .012):
                f = .0075 - np.abs(T.v - base - off)
                T.tint(np.clip(f / .0012, 0, 1), '9c2520', .88)
        edge = np.minimum(s, 1 - s) * .10
        T.groove(edge - .005, width=.002, depth=.0006)
        T.groove(np.minimum(T.v, 1 - T.v) - .018, width=.002, depth=.0006)
    surface = Slab(mid, (.100, path.length), .0062)
    b.add('ścierka', bind, surface, 'linen', stripes, density=1.15, finer=.62)


# --- kufel ---
def mug(b):
    """Osobny rekwizyt z własnymi kośćmi: kufel, piwo, piana, strumień i ostatnia kropla."""
    o = V(0, SPOUT[1] - .030 - MUG['height'], SPOUT[2])
    g = {'group': 'Mug'}
    b.bone('Mug', 'Root', o)
    h, r = MUG['height'], MUG['top']
    wall = Loft([
        R(.003, 0), R(.003, .050, f=.002), R(0, .055, f=.002), R(0, .063, f=.002), R(.006, .0660, f=.003), R(.012, .0645, f=.002), R(.015, .0595, f=.002), R(.020, .0600, f=.002), R(.024, .0565, f=.003), R(.070, .0520, f=AUTO),
        R(h - .018, r + .0015, f=AUTO), R(h - .014, r + .0035, f=.002), R(h - .004, r + .0040, f=.002), R(h, r + .0015, f=.0015), R(h, r - .002, f=.0015), R(h - .012, r - .004, f=.003), R(MUG['floor'] + .006, .0480, f=.004), R(MUG['floor'], .042, f=.004), R(MUG['floor'], 0)], at=o)

    def dents(T):
        # Kute wgłębienia i krople rosy.
        import paint
        outside = T.v < _v_at(T, h - .001)
        big = paint.noise(T.p, .013, 5)
        T.height += (np.where(outside, (big - .5) * .0011, 0)).astype('f4')
        d = paint.noise(T.p, .0056, 9) * .6 + paint.noise(T.p, .0036, 12) * .4
        drop = paint.smooth(.68, .76, d) * outside * (T.t > .03)
        T.height += (drop * .0008).astype('f4')
        T.gloss -= (drop * .22).astype('f4')
        for y in (.036, .118):
            T.groove(np.where(outside, T.t - y, 1), width=.0022, depth=.0010)
    b.add('kufel', 'Mug', wall, 'pewter', dents, density=1.2, finer=1.2, **g)
    grip = Path([o + V(-(.049 + a), y, 0) for a, y in ((0, .122), (.018, .132), (.038, .122), (.043, .092), (.038, .060), (.022, .040), (.004, .036))], up=(0, 0, 1))
    b.add('kufel_ucho', 'Mug', Loft([R(0, .0075, .0085), R(.02, .0055, .0080, AUTO), R(grip.length - .03, .0050, .0075, AUTO), R(grip.length, .0065, .0080)], path=grip), 'pewter', density=1.1, finer=1.2, **g)
    b.bone('Socket_Mug_Handle', 'Mug', o + V(-.090, .088, 0), True)
    b.bone('Socket_Mug_Top', 'Mug', o + V(0, h, 0), True)
    floor = o + V(0, MUG['floor'] + .001, 0)
    b.bone('Beer', 'Mug', floor)
    fill = h - MUG['floor'] - .022
    b.add('piwo', 'Beer', Loft([R(0, .040), R(fill - .001, r - .0035, f=.001), R(fill, r - .0045, f=.001), R(fill, 0)], at=floor), 'Beer', **g)
    b.bone('Foam', 'Mug', floor + V(0, fill, 0))

    def bubbles(q, u, v):
        out = q.copy()
        d = np.hypot(q[..., 0], q[..., 1])
        a = np.arctan2(q[..., 1], q[..., 0])
        out[..., 2] += .0030 * np.sin(a * 5 + 1) * np.clip(d / .03, 0, 1) * (q[..., 2] > .004) + .0022 * np.sin(q[..., 0] * 190) * np.sin(q[..., 1] * 170) * (q[..., 2] > .004)
        return out
    b.add('piana', 'Foam', Loft([R(-.004, r - .006), R(.012, r - .0032, f=.003), R(.022, r + .0005, f=.005), R(.031, .038, f=AUTO), R(.034, .018, f=AUTO), R(.0345, 0)], at=floor + V(0, fill, 0), warp=bubbles), 'Foam', **g)
    # Strumień rośnie w dół od wylewki, więc jego kość leży dokładnie przy niej.
    s = b.bones['Socket_Tap'].at
    b.bone('Stream', 'Barrel', s)

    def swirl(q, u, v):
        t = q[..., 2]
        out = q.copy()
        a = t * 95
        out[..., 0] += np.cos(a) * .0011
        out[..., 1] += np.sin(a) * .0011
        return out
    b.add('strumień', 'Stream', Loft([R(-.004, .0070), R(.02, .0062, f=AUTO), R(.08, .0046, f=AUTO), R(.15, .0052)], at=s, axis=DOWN, warp=swirl), 'Beer', group='Stream')
    b.bone('Drop', 'Barrel', s)
    b.add('kropla', 'Drop', Loft([R(-.010, 0), R(-.006, .0016, f=AUTO), R(.0, .0044, f=AUTO), R(.005, .0036, f=AUTO), R(.0065, 0)], at=s, axis=DOWN), 'Beer', group='Drop', lods=(0, 1))


CLOSE = {'glowa': ((0, CY, .02), .56), 'tulow': ((0, .54, .05), .56), 'nogi': ((0, .18, 0), .50), 'kran': ((.02, .52, .2), .32), 'dlon': ((.236, .25, .0), .24)}


def pictures(body, folder):
    import os
    import faces
    import paint
    os.makedirs(folder, exist_ok=True)
    picture = paint.write_image(os.path.join(folder, 'Innkeeper_face_1024.png'), paint.srgb(faces.draw('innkeeper', color=(1, .40, .035))))
    body.extra['Display'] = {'emissiveFactor': [1, 1, 1], '_emission': picture, 'extensions': {'KHR_materials_emissive_strength': {'emissiveStrength': 1.25}},
                             'pbrMetallicRoughness': {'baseColorFactor': [.005, .005, .006, 1], 'metallicFactor': 0.0, 'roughnessFactor': .10}}
