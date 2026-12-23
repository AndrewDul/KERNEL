"""Echo: wysoki, spokojny przewodnik z wielkimi oczami-obiektywami i laską z latarnią."""
from robot import *
from body import Body

H = 1.25
J = {'pelvis': V(0, .69, 0), 'spine': V(0, .735, 0), 'chest': V(0, .80, 0), 'neck': V(0, .948, -.004), 'head': V(0, .99, -.004),
     'top': V(0, 1.30, 0), 'front': V(0, .885, .055), 'back': V(0, .885, -.055),
     'shoulder': V(.070, .898, 0), 'arm': V(.104, .898, 0), 'elbow': V(.104, .722, 0), 'wrist': V(.104, .532, 0),
     'hip': V(.064, .682, 0), 'knee': V(.064, .466, 0), 'ankle': V(.064, .200, -.008)}
STAFF = V(.232, 0, .085)
HAND = .166


def build():
    b = Body('Echo', sole=(.105, -.070))
    skeleton(b, J)
    b.extra = {
        'Cyan': light_material((.03, .72, .85), 2.2),
        'Lamp': light_material((1, .50, .13), 5.0),
        'Iris': {**light_material((1, .56, .16), 3.4), '_iris': True},
        'Glint': light_material((1, .97, .9), 1.5),
        'Glass': glass_material(.10, (1, .97, .92)),
    }
    head(b)
    torso(b)
    for s in (1, -1):
        arm(b, s)
        leg(b, s)
    staff(b)
    b.ao_pose = {
        **{f'UpperArm_{k}': (rot('z', s * 38), None, None) for k, s in (('L', 1), ('R', -1))},
        **{f'Thigh_{k}': (rot('z', s * 14), None, None) for k, s in (('L', 1), ('R', -1))},
        'Staff': (None, V(.5, 0, 0), None),
        **{f'Iris_{k}': (None, None, .72) for k in 'LR'},
        }
    return b


# --- głowa ---
CY = 1.108


def head(b):
    c = V(0, CY, 0)
    shell = Loft([
        R(-.122, 0), R(-.122, .092, .052, AUTO, p=2.6), R(-.098, .152, .092, AUTO, p=3), R(-.030, .184, .119, AUTO, p=3.3),
        R(.050, .186, .121, AUTO, p=3.4), R(.100, .176, .111, .012, p=3.4), R(.1125, .163, .098, .007, p=3.4),
        R(.106, .1545, .0895, .0045, p=3.4), R(.074, .1525, .0875, .003, p=3.4), R(.074, 0, p=3.4)], at=c, axis=FRONT, start=-90)

    def paint(T):
        # Opaska w kolorze petrolu między przednią ramą a tyłem głowy.
        curve = .030 + .012 * np.cos(np.radians(2 * (T.th - 90)))
        band = np.minimum(curve - T.t, T.t + .062)
        band = np.where(T.v < .55, band, -.05)
        T.zone(band, 'teal', width=.0026)
        # Druga linia podziału na ramie i na tylnej pokrywie.
        out = T.v < .62
        T.groove(np.where(out, T.t - .078, 1), width=.0018, depth=.0011)
        T.groove(np.where(out, T.t + .101, 1), width=.0022)
        rim = T.v > _v_at(T, T.t.max())
        T.fill((rim & (T.t < .104)).astype('f4'), 'black')
        # Kratka wentylacyjna z tyłu.
        for y in (-.024, -.012, 0, .012, .024):
            f = np.minimum(.0022 - np.abs(T.y - y + .004), .040 - np.abs(T.x))
            T.groove(np.where(T.t < -.08, f, -1), width=.0024, depth=.003)
            T.fill(T.inside(np.where(T.t < -.08, f, -1)), 'black')
    b.add('głowa', 'Head', shell, 'ivory', paint, density=1.25, finer=1.5)
    # Śruby na ramie i pokrywie.
    spots = [((x, y, 1), (0, 0, -1)) for x, y in ()]
    for x in (-1, 1):
        for d in ((x * .9, .8, .32), (x * .9, -.72, .32), (x * .8, .75, -.75), (x * .8, -.75, -.75)):
            p, n = hit(shell, c + V(*d) * .3, -V(*d))
            screw(b, f'śruba_głowy{len(spots)}', 'Head', p, n, .0042, 'steel', lods=(0, 1))
            spots.append(None)
    # Dolna obejma szyi.
    b.add('obejma', 'Head', Loft([R(-.006, .020), R(-.006, .041, f=.003), R(.006, .046, f=.003), R(.012, .040, f=.002), R(.02, .03), R(.02, 0)],
                                 at=V(0, .982, -.004)), 'brass')
    # Uszy: mosiężne gniazda z pokrywą.
    for s in (1, -1):
        k = mirrored(s)
        at = V(s * .176, CY - .012, -.018)
        b.add(f'ucho_{k}', 'Head', Loft([
            R(-.02, .050), R(.008, .050, f=.003), R(.014, .046, f=.002), R(.014, .043, f=.0015), R(.026, .043, f=.004), R(.031, .037, f=.002),
            R(.027, .034, f=.0015), R(.027, .030, f=.0015), R(.036, .027, f=.005), R(.039, .012, f=AUTO), R(.039, 0)],
            at=at, axis=LEFT if s > 0 else RIGHT), 'brass',
            lambda T: (T.fill(T.inside(.0318 - np.where(T.v > .5, np.hypot(T.x, T.y), 1)), 'teal'),
                       T.groove(np.where(T.v > .5, np.hypot(T.x, T.y) - .018, 1), width=.0014, depth=.0009)))
        for i in range(6):
            a = math.radians(60 * i + 15)
            rivet(b, f'nit_ucha_{k}{i}', 'Head', at + V(s * .0085, .0465 * math.sin(a), .0465 * math.cos(a)), (s, 0, 0), .0022, 'gold')
    # Lampka na czubku.
    p, n = hit(shell, V(0, CY + .3, .030), (0, -1, 0))
    ax = frame(n, (0, 0, 1))
    b.add('płytka', 'Head', Loft([R(-.012, .062, .033, p=5), R(.004, .060, .031, .003, p=5), R(.0075, .054, .025, .002, p=5), R(.0075, 0, p=5)],
                                 at=p, axis=ax), 'brass')
    lamp(b, 'lampka', 'Head', p + n * .0085, ax, .038, .0105, 'gunmetal', 'Cyan', p=5, rim=.0045)
    for x in (-1, 1):
        screw(b, f'śruba_płytki{x}', 'Head', p + n * .0072 + ax[:, 0] * x * .0505, n, .003, 'steel')
    # Haczyk antenki i oczko z tyłu.
    p, n = hit(shell, V(-.082, CY + .3, -.035), (0, -1, 0))
    b.add('antenka_stopa', 'Head', Loft([R(-.006, .015), R(.003, .014, f=.002), R(.006, .009, f=.002), R(.014, .0068, f=.002), R(.014, 0)], at=p, axis=frame(n)), 'brass')
    hook = Path([p, p + V(0, .020, 0), p + V(.004, .036, 0), p + V(.017, .041, 0), p + V(.026, .031, 0), p + V(.022, .022, 0)])
    b.add('antenka', 'Head', Loft([R(0, .0048), R(hook.length * .8, .0044), R(hook.length, .0052, f=.004), R(hook.length + .004, .003, f=.003), R(hook.length + .005, 0)], path=hook), 'brass')
    p, n = hit(shell, V(-.4, CY + .062, -.075), (1, 0, 0))
    ring = Path([p + V(-.004, .013 * math.cos(a), .013 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 17)])
    b.add('oczko', 'Head', Loft([R(0, .0036), R(ring.length, .0036)], path=ring), 'brass', lods=(0, 1))
    for s in (1, -1):
        eye(b, s)


def _v_at(T, t):
    """Miejsce profilu, w którym oś pierwszy raz osiąga t."""
    column = T.t[:, T.t.shape[1] // 2]
    i = int(np.argmax(column >= t - 3e-4))
    return T.v[i, 0]


EYE = V(.0785, CY, .1130)


def eye(b, s):
    k = mirrored(s)
    c = EYE * V(s, 1, 1)
    b.bone(f'Eye_{k}', 'Head', c)
    b.bone(f'Focus_{k}', f'Eye_{k}', c)
    b.bone(f'Iris_{k}', f'Eye_{k}', c + V(0, 0, .004))
    b.bone(f'Lid_Upper_{k}', f'Eye_{k}', c)
    b.bone(f'Lid_Lower_{k}', f'Eye_{k}', c)

    def ribs(T):
        # Karbowany pierścień ostrości jak w obiektywie: ząbki na mapie normalnych.
        band = np.clip((T.t + .0135) / .001, 0, 1) * np.clip((.0025 - T.t) / .001, 0, 1)
        wave = np.clip(np.cos(T.u * 2 * math.pi * 40) * 1.8 + .5, -1, 1)
        T.height += (band * wave * .0011).astype('f4')
        T.cavity = np.maximum(T.cavity, (band * np.clip(-wave, 0, 1) * .8).astype('f4'))
    # Obudowa stoi w głowie, a pierścień ostrości się obraca.
    b.add(f'oprawa_{k}', f'Eye_{k}', Loft([
        R(-.046, .060), R(-.030, .0665, f=.002), R(-.024, .0665, f=.002), R(-.0225, .0625, f=.001), R(-.018, .0625, f=.001),
        R(-.016, .062), R(.006, .062, f=.001), R(.008, .0665, f=.0015), R(.016, .0665, f=.0025), R(.0215, .062, f=.003), R(.0205, .0575, f=.002),
        R(.0125, .0545, f=.002), R(.0125, .0525, f=.0015), R(-.012, .0525)], at=c, axis=FRONT), 'brass',
        lambda T: T.fill(T.inside(np.where(T.v > .5, .0555 - np.hypot(T.x, T.y), -1)), 'gunmetal'), density=1.5, finer=1.6)
    b.add(f'ostrość_{k}', f'Focus_{k}', Loft([R(-.017, .0605), R(-.016, .0652, f=.0012), R(.0045, .0652, f=.0012), R(.0055, .0605)],
                                             at=c, axis=FRONT), 'brass', ribs, density=1.6, chart='ostrość')
    # Pierścień wewnętrzny z podziałką.
    b.add(f'skala_{k}', f'Focus_{k}', Loft([R(.002, .0522), R(.0145, .0522, f=.001), R(.0165, .0508, f=.001), R(.010, .0498, f=.001), R(.002, .0498)],
                                           at=c, axis=FRONT), 'gunmetal', chart='skala', density=1.3, lods=(0, 1))
    iris = V(0, 0, .002)
    disc = lambda p, uv: np.stack([.5 + (p[:, 0] - c[0]) / .096, .5 - (p[:, 1] - c[1]) / .096], 1)
    b.add(f'tęczówka_{k}', f'Eye_{k}', Loft([R(-.006, .0475), R(0, .0475, f=.001), R(-.001, .040, f=AUTO), R(-.0045, .018, f=AUTO), R(-.005, 0)],
                                            at=c + iris, axis=FRONT), 'Iris', uv=disc, finer=2.6)

    def blades(T):
        # Listki przesłony: osiem łuków zachodzących na siebie.
        r = np.hypot(T.x, T.y)
        a = np.radians(T.th)
        for i in range(8):
            q = a - i * math.pi / 4
            lx, ly = r * np.cos(q), r * np.sin(q)
            f = np.hypot(lx - .013, ly + .010) - .0195
            T.groove(np.where((r > .009) & (T.t > -.0005) & (lx > -.004), f, 1), width=.0008, depth=.0006)
        T.fill(smooth_disc(r, .0095, T.px), 'black')
    b.add(f'przesłona_{k}', f'Iris_{k}', Loft([R(-.004, .0325), R(.0004, .0325, f=.0008), R(.0016, .0310, f=.0008), R(.0004, .012, f=AUTO), R(-.0006, .0095, f=.0006), R(-.0035, .0075, f=.001), R(-.0035, 0)],
                                              at=c + V(0, 0, .004), axis=FRONT), 'soot', blades, chart='przesłona', density=1.6, finer=2.2)
    for name, up in (('Upper', 1), ('Lower', -1)):
        lid(b, f'Lid_{name}_{k}', c, up)
    # Szkło: wypukła soczewka nad powiekami.
    b.add(f'soczewka_{k}', f'Eye_{k}', Loft([_ball(a, .0522) for a in (74, 64, 50, 36, 22, 10, 0)], at=c, axis=FRONT), 'Glass', lods=(0, 1, 2), finer=1.6)
    # Stały odblask w kształcie okna.
    d = unit(V(-.10 * 1, .50, .86))
    b.add(f'odblask_{k}', f'Eye_{k}', Loft([R(0, .0062, .0072, p=3.5), R(.0003, 0, p=3.5)], at=c + d * .0514, axis=frame(d, (.12, 1, 0))), 'Glint')


def _ball(angle, r):
    a = math.radians(angle)
    return R(r * math.cos(a), r * math.sin(a), f=AUTO)


def smooth_disc(r, radius, px):
    return np.clip((radius - r) / px + .5, 0, 1)


#: Obrót, o jaki powieki schowane w obudowie muszą się zamknąć.
LID_OPEN = 92


def lid(b, bone, c, up):
    """Powieka: ćwiartka kuli obracana wokół osi poziomej oka. W spoczynku schowana za tęczówką."""
    ro, ri = .0506, .0494

    def shape(local, u, v):
        # local: a = kąt wzdłuż powieki, b = kąt od krawędzi, oś = grubość.
        lon = local[..., 0]
        lat = local[..., 1]
        r = (ri + ro) / 2 + local[..., 2]
        # Punkt kuli: lat 0 to krawędź w płaszczyźnie poziomej z przodu, 90 stopni to góra.
        x = np.sin(lon)
        z = np.cos(lon) * np.cos(lat)
        y = np.cos(lon) * np.sin(lat) * up
        q = np.stack([x * r, y * r, z * r], -1)
        return q @ rot('x', -LID_OPEN * up).T
    h = (ro - ri) / 2
    top, side = math.radians(43), math.radians(84)
    surface = Loft([R(-h, 0, p=9), R(-h, side, top, .0004, (0, top), p=9), R(h, side, top, .0004, (0, top), p=9), R(h, 0, p=9)],
                   at=c, axis=np.eye(3), warp=shape)
    # Rozmiar kawałka tekstury liczony w kątach trzeba przeliczyć na długość.
    surface.size = (.30, .10)
    b.add(bone.lower(), bone, surface, 'teal' if up > 0 else 'ivory', chart=f'powieka{up}', density=.9, finer=.5)


# --- tułów ---
def torso(b):
    b.add('szyja', 'Neck', Loft([R(-.008, .017), *sum(([R(y, .0165, f=.001), R(y + .0015, .0225, f=.002), R(y + .0065, .0225, f=.002), R(y + .008, .0165, f=.001)]
                                                      for y in (0, .0095, .019, .0285)), []), R(.045, .015)], at=V(0, .944, -.004)), 'brass')
    b.add('kołnierz', 'Torso', Loft([R(-.012, .036), R(.002, .035, f=.002), R(.006, .030, f=.002), R(.002, .024, f=.002), R(-.006, .022)], at=V(0, .944, -.004)), 'brass')
    chest = Loft([
        R(.814, 0), R(.814, .034, .028, .004, p=2.6), R(.822, .043, .036, .008, p=2.7), R(.858, .061, .049, AUTO, p=2.8), R(.905, .0705, .0545, AUTO, p=2.8),
        R(.932, .060, .047, AUTO, p=2.6), R(.947, .036, .032, .006, p=2.2), R(.947, 0)])

    def paint(T):
        # Petrolowy kołnierz schodzi łukiem na boki, jak na grafice.
        line = .896 + .55 * np.abs(T.x) - 3.2 * T.x ** 2
        T.zone(T.t - line, 'teal', width=.0026)
        T.groove(T.t - .838 - .10 * np.abs(T.x), width=.0018, depth=.0012)
        T.groove(np.where((T.y < 0) & (T.t < .925), T.x, 1), width=.002)
        for y in (.855, .864, .873):
            f = .0016 - np.maximum(np.abs(T.t - y), np.abs(np.abs(T.x) - .027) - .010)
            T.groove(np.where(T.y < 0, f, -1), width=.0018, depth=.002)
    b.add('klatka', 'Torso', chest, 'ivory', paint, density=1.1, finer=1.3)
    p, n = hit(chest, V(.0, .884, .3), (0, 0, -1))
    lamp(b, 'serce', 'Torso', p - n * .001, frame(n, (0, 1, 0)), .0105, .0165, 'brass', 'Cyan', p=3.6, rim=.0052, depth=.01)
    for x in (-1, 1):
        q, m = hit(chest, V(x * .043, .846, .3), (0, 0, -1))
        screw(b, f'śruba_klatki{x}', 'Torso', q, m, .0028)
        q, m = hit(chest, V(x * .036, .912, -.3), (0, 0, 1))
        screw(b, f'śruba_pleców{x}', 'Torso', q, m, .0028)
    # Rdzeń kręgosłupa z prążkami, widoczny w szczelinach brzucha.
    core = lambda p, u, v: [('Pelvis', np.clip((.775 - p[:, 1]) / .05, 0, 1)), ('Torso', np.clip((p[:, 1] - .755) / .05, 0, 1)),
                            ('Spine', np.clip(1 - np.abs(p[:, 1] - .765) / .045, 0.001, 1))]
    b.add('rdzeń', core, Loft([R(.68, .018), *sum(([R(y, .0205, f=.0015), R(y + .004, .0235, f=.0015), R(y + .008, .0205, f=.0015)]
                                                    for y in np.arange(.700, .822, .0118)), []), R(.835, .02)]), 'gunmetal', density=.6, lods=(0, 1, 2))
    belly = Loft([R(.766, .020), R(.766, .035, .030, .003, p=2.6), R(.771, .0405, .0345, .004, p=2.7), R(.800, .0455, .0385, .005, p=2.7), R(.806, .041, .034, .003, p=2.6), R(.806, .022)])

    def two_tone(edge):
        def paint(T):
            T.zone(np.where(T.y > -.02, -T.x * 1 - edge, -1) if False else np.abs(T.x) - edge, 'teal', width=.002)
        return paint
    b.add('brzuch_góra', 'Spine', belly, 'ivory', two_tone(.030), finer=1.2)
    waist = Loft([R(.716, .018), R(.716, .030, .026, .003, p=2.6), R(.721, .035, .030, .004, p=2.7), R(.749, .0385, .033, .005, p=2.7), R(.756, .034, .029, .003, p=2.6), R(.756, .018)])
    b.add('brzuch_dół', 'Spine', waist, 'ivory', lambda T: T.groove(T.t - .7345, width=.0018, depth=.001), finer=1.2)
    for i, y in enumerate((.7785, .7285)):
        for x in (-1, 1):
            q, m = hit((belly, waist)[i], V(x * (.020, .016)[i], y, .3), (0, 0, -1))
            screw(b, f'śruba_brzucha{i}{x}', 'Spine', q, m, .0022)
    pelvis = Loft([R(.640, 0), R(.640, .016, .016, AUTO, p=2.3), R(.652, .032, .030, AUTO, p=2.5), R(.684, .043, .037, AUTO, p=2.7), R(.706, .046, .0385, .006, p=2.7), R(.711, .040, .033, .003, p=2.6), R(.711, 0)])

    def bowl(T):
        line = .702 - .034 * np.clip(1 - (T.x / .038) ** 2, 0, 1)
        T.zone(T.t - line, 'teal', width=.0024)
    b.add('miednica', 'Pelvis', pelvis, 'ivory', bowl, finer=1.2)
    b.add('kołnierz_miednicy', 'Pelvis', Loft([R(.703, .030, .026), R(.7135, .0305, .0265, .002), R(.7155, .027, .023, .0015), R(.7155, .018)]), 'brass')
    b.add('oś_bioder', 'Pelvis', Loft([R(-.066, .012), R(.066, .012)], at=J['pelvis'] + V(0, -.008, 0), axis=LEFT), 'gunmetal', density=.4)


# --- ręce ---
def arm(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    side = LEFT if s > 0 else RIGHT
    j = lambda n: J[n] * m
    # Gniazdo barku w klatce: mosiężny pierścień i ciemna harmonijka.
    b.add(f'gniazdo_{k}', 'Torso', Loft([R(-.014, .030), R(.000, .0325, f=.002), R(.007, .0325, f=.002), R(.010, .028, f=.002), R(.006, .022, f=.002), R(-.004, .021)],
                                        at=V(s * .062, .898, 0), axis=side), 'brass')
    b.add(f'bark_wał_{k}', f'Shoulder_{k}', Loft([R(-.012, .0185), *sum(([R(x, .0185, f=.001), R(x + .002, .0215, f=.0015), R(x + .0045, .0185, f=.001)] for x in (0, .005, .010)), []), R(.024, .018)],
                                                 at=V(s * .064, .898, 0), axis=side), 'gunmetal', density=.7)
    pad = Loft([
        R(-.030, .010), R(-.030, .024, f=.003), R(-.022, .0335, f=.006), R(.0, .0385, .040, AUTO), R(.020, .0365, .038, AUTO), R(.034, .024, .025, AUTO), R(.0385, .010, .010, AUTO), R(.0385, 0)],
        at=j('arm') + V(s * .002, .002, 0), axis=frame(unit(V(s * .72, .69, 0)), (0, 0, 1)))

    def bark(T):
        T.groove(T.t - .019, width=.002, depth=.0014)
        T.groove(T.t + .013, width=.0018, depth=.0012)
    b.add(f'bark_{k}', f'UpperArm_{k}', pad, 'ivory', bark, density=1.1, finer=1.2)
    x, _, z = j('arm')
    b.add(f'ramię_wał_{k}', f'UpperArm_{k}', Loft([R(0, .013), *sum(([R(y, .0135, f=.001), R(y + .0025, .017, f=.0015), R(y + .006, .017, f=.0015), R(y + .008, .0135, f=.001)] for y in (.028, .038)), []), R(.056, .012)],
                                                  at=V(x, .898, z), axis=DOWN), 'gunmetal', chart='ramię_wał')
    upper = Loft([R(0, .010), R(0, .0145, f=.002), R(.006, .0165, f=.003), R(.045, .0155, f=AUTO), R(.080, .0182, f=AUTO), R(.0965, .0192, f=.003), R(.100, .015, f=.002), R(.100, .008)], at=V(x, .848, z), axis=DOWN)
    b.add(f'ramię_{k}', f'UpperArm_{k}', upper, 'ivory', lambda T: (T.groove(np.where(np.abs(T.y) < .1, T.t - .086, 1), width=.0018), T.groove(np.where((T.t < .086) & (T.x * s > 0), T.y, 1), width=.0016, depth=.001)))
    drum(b, f'łokieć_{k}', f'UpperArm_{k}', j('elbow'), .0225, .036, 'brass', 'steel', cap='gunmetal')
    # Widełki przedramienia obejmujące bęben.
    b.add(f'łokieć_rdzeń_{k}', f'Elbow_{k}', Loft([R(-.0085, 0), R(-.0085, .0195, f=.002), R(.0085, .0195, f=.002), R(.0085, 0)], at=j('elbow'), axis=LEFT), 'gunmetal', chart='łokieć_rdzeń', density=.7)
    b.add(f'łokieć_szyjka_{k}', f'Elbow_{k}', Loft([R(.012, .0105), R(.020, .0115, f=.002), R(.024, .0155, f=.002), R(.034, .015)], at=j('elbow'), axis=DOWN), 'brass', chart='łokieć_szyjka')
    fore = Loft([R(0, .009), R(0, .0145, f=.002), R(.006, .0175, f=.004), R(.050, .0205, .0195, AUTO), R(.105, .0262, .0245, AUTO), R(.142, .0292, .0272, .004), R(.147, .025, .024, .003), R(.143, .021, .02, .002), R(.13, .018)],
                at=V(x, .694, z), axis=DOWN)

    def cuff(T):
        o = T.v < _v_at(T, .147)
        T.zone(np.where(o, np.minimum(T.t - .098, .131 - T.t), -.05), 'teal', width=.0022)
        T.groove(np.where(o & (T.t < .098) & (T.x * s < 0), T.y, 1), width=.0016, depth=.001)
    b.add(f'przedramię_{k}', f'Forearm_{k}', fore, 'ivory', cuff, density=1.1, finer=1.2)
    for i, a in enumerate((35, 145, 270)):
        d = V(math.cos(math.radians(a)), 0, math.sin(math.radians(a)))
        q, n = hit(fore, V(x, .5795, z) + d * .1, -d)
        screw(b, f'śruba_mankietu_{k}{i}', f'Forearm_{k}', q, n, .0024)
    b.add(f'mankiet_{k}', f'Forearm_{k}', Loft([R(.136, .021), R(.1455, .0268, f=.002), R(.1515, .0262, f=.002), R(.1545, .021, f=.002), R(.150, .014)], at=V(x, .694, z), axis=DOWN), 'brass', chart='mankiet')
    b.add(f'nadgarstek_{k}', f'Wrist_{k}', Loft([R(-.014, .004), R(-.010, .0115, f=AUTO), R(0, .0145, f=AUTO), R(.009, .012, f=.002), R(.013, .0155, f=.0015), R(.017, .0155, f=.0015), R(.018, .008)], at=j('wrist'), axis=DOWN), 'gunmetal', chart='nadgarstek')
    hand(b, s, J['wrist'] + V(0, -.012, 0), HAND, 'ivory', 'brass', 'ivory', 4, 1.0)


# --- nogi ---
def leg(b, s):
    k = mirrored(s)
    m = V(s, 1, 1)
    j = lambda n: J[n] * m
    x = J['hip'][0] * s
    drum(b, f'biodro_{k}', f'Hip_{k}', j('hip') + V(s * .008, 0, 0), .0275, .038, 'brass', 'steel', cap='gunmetal')
    b.add(f'udo_szyjka_{k}', f'Thigh_{k}', Loft([R(.0, .016), R(.026, .0165, f=.002), R(.031, .013, f=.002), R(.04, .013)], at=j('hip'), axis=DOWN), 'gunmetal', chart='udo_szyjka')
    thigh = Loft([R(0, .010), R(0, .0185, .0195, .003), R(.008, .0215, .0225, .005), R(.050, .0198, .0208, AUTO), R(.115, .0195, .0205, AUTO), R(.152, .0225, .0235, .004), R(.157, .019, .020, .002), R(.157, .010)],
                 at=V(x, .652, 0), axis=DOWN)

    def panel(T):
        T.groove(T.t - .124, width=.002)
        T.groove(np.where(T.t < .124, T.y + .002, 1) if s else 1, width=.0016, depth=.001)
    b.add(f'udo_{k}', f'Thigh_{k}', thigh, 'ivory', panel, density=1.0)
    for i, a in enumerate((90, 90)):
        q, n = hit(thigh, V(x, (.640, .521)[i], .2), (0, 0, -1))
        screw(b, f'śruba_uda_{k}{i}', f'Thigh_{k}', q, n, .0026)
    drum(b, f'kolano_{k}', f'Thigh_{k}', j('knee'), .0265, .044, 'brass', 'steel', cap='gunmetal')
    b.add(f'kolano_rdzeń_{k}', f'Knee_{k}', Loft([R(-.0105, 0), R(-.0105, .0232, f=.002), R(.0105, .0232, f=.002), R(.0105, 0)], at=j('knee'), axis=LEFT), 'gunmetal', chart='kolano_rdzeń', density=.7)
    b.add(f'kolano_szyjka_{k}', f'Knee_{k}', Loft([R(.014, .014), R(.024, .0155, f=.002), R(.028, .021, f=.002), R(.036, .0205)], at=j('knee'), axis=DOWN), 'brass', chart='kolano_szyjka')
    # Łydka: lekko wypukła z tyłu, z petrolową płytką po zewnętrznej.
    shin = Loft([R(0, .012), R(0, .0195, .020, .003), R(.007, .0232, .0238, .004), R(.060, .0262, .0275, AUTO, c=(0, -.002)), R(.120, .0258, .027, AUTO, c=(0, -.003)), R(.180, .0242, .0255, AUTO, c=(0, -.002)),
                 R(.196, .0245, .026, .003), R(.200, .021, .0225, .002), R(.196, .017, .018)], at=V(x, .434, -.001), axis=DOWN)

    def calf(T):
        a = (T.th * 1 - (15 if s > 0 else 165) + 180) % 360 - 180
        box = np.minimum(.0165 - np.abs(np.radians(a) * .026), np.minimum(T.t - .012, .092 - T.t))
        T.zone(box, 'teal', width=.0022)
        T.groove(T.t - .176, width=.002)
    b.add(f'łydka_{k}', f'LowerLeg_{k}', shin, 'ivory', calf, density=1.05, finer=1.2)
    for i, (y, a) in enumerate(((.414, 15), (.350, 15), (.250, 90))):
        t = math.radians(a)
        d = V(math.cos(t) * s, 0, math.sin(t))
        q, n = hit(shin, V(x, y, 0) + d * .1, -d)
        screw(b, f'śruba_łydki_{k}{i}', f'LowerLeg_{k}', q, n, .0024)
    drum(b, f'kostka_{k}', f'LowerLeg_{k}', j('ankle'), .0245, .046, 'brass', 'steel', cap='gunmetal')
    b.add(f'kostka_rdzeń_{k}', f'Ankle_{k}', Loft([R(-.014, .013), R(.05, .0165)], at=j('ankle'), axis=DOWN), 'gunmetal', chart='kostka_rdzeń', density=.5)
    boot(b, s, k, x)


def boot(b, s, k, x):
    c = V(x + s * .012, 0, 0)
    shoe = Loft([
        R(.024, .060, .098, p=2.5, c=(0, .026)), R(.027, .0735, .1125, .004, p=2.5, c=(0, .026)), R(.052, .0755, .1145, AUTO, p=2.4, c=(0, .025)), R(.088, .0675, .101, AUTO, p=2.3, c=(0, .016)),
        R(.122, .0535, .0745, AUTO, p=2.2, c=(0, .001)), R(.160, .0435, .0510, AUTO, p=2.1, c=(0, -.010)), R(.196, .0400, .0420, .004, c=(0, -.011)), R(.202, .0365, .0385, .003, c=(0, -.011)),
        R(.198, .0325, .0345, .002, c=(0, -.011)), R(.165, .031, .033, c=(0, -.011))], at=c)

    def paint(T):
        outer = T.v < .80
        # Petrolowa opaska opada od pięty ku przodowi i nosek odcięty łukiem.
        low = .108 + .26 * (T.y - .02) ** 1 * -1 * .55
        band = np.minimum(T.t - low - .006, low + .030 - T.t)
        T.zone(np.where(outer, band, -.05), 'teal', width=.0024)
        toe = np.hypot(T.x * .92, T.y - .150) - .098
        T.groove(np.where(outer & (T.t < low + .004) & (T.y > .02), toe, 1), width=.0024)
        T.groove(np.where(outer & (T.y < -.01) & (T.t < low + .004), T.x, 1), width=.0022)
    b.add(f'but_{k}', f'Foot_{k}', shoe, 'ivory', paint, density=1.05, finer=1.4)
    tread(b, f'podeszwa_{k}', f'Foot_{k}', c + V(0, 0, .026), .0755, .1155, .029, 2.5, 'rubber')
    for i, (px, py, pz) in enumerate(((s, .15, -.35), (s, .07, -.62), (-s, .07, -.62))):
        q, n = hit(shoe, c + V(px * .3, .045 + py, pz * .3), V(-px, 0, -pz))
        screw(b, f'śruba_buta_{k}{i}', f'Foot_{k}', q, n, .0032)


def tread(b, name, bone, at, a, bb, h, p, material, teeth=22, depth=.0055):
    """Warstwowa podeszwa: listwa u góry i bieżnik z wycięciami u dołu."""
    def cut(local, u, v):
        t = local[..., 2]
        wave = np.clip(np.cos(u * 2 * math.pi * teeth) * 4 + 2.6, 0, 1)
        deep = np.clip((h * .50 - t) / (h * .08), 0, 1) * (1 - wave) * (np.hypot(local[..., 0] / a, local[..., 1] / bb) > .5)
        out = local.copy()
        r = 1 - deep * depth / a
        out[..., 0] *= r
        out[..., 1] *= r
        out[..., 2] = t + deep * np.clip((.004 - t) / .004, 0, 1) * h * .22
        return out
    rings = lambda: [R(0, 0, p=p), R(0, a * .93, bb * .95, .003, p=p), R(h * .10, a * .97, bb * .98, .002, p=p), R(h * .52, a * .985, bb * .99, .001, p=p), R(h * .56, a * .955, bb * .972, .001, p=p),
                     R(h * .64, a * .955, bb * .972, .001, p=p), R(h * .68, a, bb, .0015, p=p), R(h * .94, a, bb, .002, p=p), R(h, a * .96, bb * .975, .002, p=p), R(h, a * .7, bb * .7, p=p)]
    sole = Loft(rings(), at=at, warp=cut)
    # Węzły siatki dokładnie na brzegach wycięć bieżnika.
    edges = np.array([-.1845, -.1374, .1374, .1845]) + .5
    sole.knots_u = np.concatenate([[0], np.sort(np.concatenate([(i + .5 + (edges - .5)) / teeth for i in range(teeth)])), [1]])
    b.add(name, bone, sole, material, density=.75, lods=(0,), chart=name)
    b.add(name + '1', bone, Loft(rings(), at=at), material, density=.75, lods=(1, 2), chart=name)


# --- laska ---
def staff(b):
    o = STAFF
    top = 1.10
    b.bone('Staff', 'Root', o)
    g = {'group': 'Staff'}
    path = Path([o + V(0, .05, 0), o + V(0, .5, 0), o + V(0, .95, 0), o + V(0, 1.10, 0), o + V(.004, 1.165, 0), o + V(.028, 1.215, 0), o + V(.066, 1.232, 0),
                 o + V(.104, 1.214, 0), o + V(.119, 1.176, 0), o + V(.103, 1.146, 0), o + V(.080, 1.152, 0), o + V(.078, 1.168, 0)], dense=1600)
    n = path.length
    b.add('trzon', 'Staff', Loft([R(0, .0112), R(.3, .0108), R(1.02, .0108), R(1.06, .0125, f=AUTO), R(1.13, .0165, f=AUTO), R(1.20, .0150, f=AUTO), R(n - .07, .0085, f=AUTO), R(n - .006, .0062, f=.004), R(n, .004, f=.003), R(n, 0)], path=path),
          'iron', density=.75, **g)
    # Okucie dolne i pierścienie.
    b.add('okucie', 'Staff', Loft([R(0, 0), R(0, .0235, f=.002), R(.004, .0275, f=.002), R(.010, .0275, f=.002), R(.0125, .0245, f=.001), R(.045, .0165, f=.003), R(.047, .0195, f=.002), R(.053, .0195, f=.002), R(.055, .0165, f=.001),
                                   R(.060, .0165, f=.001), R(.062, .0190, f=.002), R(.068, .0190, f=.002), R(.071, .0145, f=.001), R(.078, .0135), R(.078, .0108)], at=o), 'brass', **g)
    for i, y in enumerate((.255, .600, .955, top)):
        w = 1.0 if i < 3 else 1.25
        b.add(f'pierścień{i}', 'Staff', Loft([R(-.012, .0105), R(-.011, .0142 * w, f=.001), R(-.006, .0168 * w, f=.002), R(-.002, .0142 * w, f=.001), R(.002, .0142 * w, f=.001), R(.006, .0168 * w, f=.002), R(.011, .0142 * w, f=.001), R(.012, .0105)],
                                             at=o + V(0, y, 0)), 'brass', chart='pierścień', **g)
    # Owijka uchwytu ze skórzanej gumy.
    grip = Loft([R(.795, .0112), R(.797, .0136, f=.001), *[R(y, r, f=.0015) for i in range(17) for y, r in ((.799 + i * .0076, .0132), (.8028 + i * .0076, .0142))], R(.930, .0136, f=.001), R(.932, .0112)], at=o)
    b.add('uchwyt', 'Staff', grip, 'rubber', density=.9, **g)
    lantern(b, o + V(.1125, 1.146, 0), g)


def lantern(b, hang, g):
    b.bone('Lantern_Ring', 'Staff', hang)
    # Oczko na haku.
    ring = Path([hang + V(0, -.0135 + .0165 * math.cos(a), .0165 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 25)])
    b.add('oczko_latarni', 'Lantern_Ring', Loft([R(0, .0030), R(ring.length, .0030)], path=ring), 'brass', **g)
    o = hang + V(0, -.028, 0)
    b.bone('Lantern', 'Lantern_Ring', o)
    b.bone('Socket_Lantern', 'Lantern', o + V(0, -.096, 0), True)
    loop = Path([o + V(.0105 * math.cos(a), -.012 + .0125 * math.sin(a), 0) for a in np.linspace(-1.0, math.pi + 1.0, 17)])
    b.add('ucho_latarni', 'Lantern', Loft([R(0, .0028), R(loop.length, .0028)], path=loop), 'brass', **g)
    at = o + V(0, -.020, 0)

    def holes(T):
        a = (T.u * 12) % 1 - .5
        lu = 2 * math.pi * .036 / 12
        for y, r in ((-.0325, .0030),):
            f = r - np.hypot(a * lu, T.t * 1 - y * -1)
            T.fill(T.inside(f), 'black')
            T.groove(f, width=.0014, depth=.0012)
    b.add('czapa', 'Lantern', Loft([R(-.004, .003), R(-.003, .0075, f=.002), R(.004, .0085, f=.002), R(.0065, .0060, f=.001), R(.010, .0060, f=.001), R(.012, .016, f=.003), R(.018, .023, f=AUTO), R(.0235, .0265, f=.002),
                                    R(.0265, .0365, f=.003), R(.0385, .0375, f=.002), R(.0410, .0480, f=.002), R(.0455, .0490, f=.002), R(.0475, .046, f=.0015), R(.0475, .034), R(.040, .030)], at=at, axis=DOWN), 'brass', holes, density=1.2, **g)
    # Szklany klosz.
    glass = [(.0475, .0375), (.056, .0435), (.074, .0485), (.095, .0470), (.114, .0385), (.126, .0300)]
    b.add('klosz', 'Lantern', Loft([R(t, r, f=AUTO) for t, r in glass], at=at, axis=DOWN), 'Glass', **g)
    # Klatka: osiem prętów z nitami i dwie obręcze.
    for i in range(8):
        a = 2 * math.pi * i / 8 + .2
        d = V(math.cos(a), 0, math.sin(a))
        rod = Path([at + V(0, -t, 0) + d * (r + .0025) for t, r in ((.046, .0400), (.056, .0445), (.074, .0495), (.095, .0480), (.114, .0395), (.1275, .0310))])
        b.add(f'pręt{i}', 'Lantern', Loft([R(0, .0021), R(rod.length, .0021)], path=rod), 'brass', chart='pręt', density=.9, **g)
        rivet(b, f'nit_latarni{i}', 'Lantern', at + V(0, -.0433, 0) + d * .0485, d, .0032, 'gold')
    for i, (t, r) in enumerate(((.074, .0515), (.108, .0445))):
        b.add(f'obręcz{i}', 'Lantern', Loft([R(t - .0026, r - .0014), R(t - .0022, r + .0016, f=.0008), R(t + .0022, r + .0016, f=.0008), R(t + .0026, r - .0014)], at=at, axis=DOWN), 'brass', density=.9, **g)
    b.add('spód', 'Lantern', Loft([R(.124, .024), R(.123, .0325, f=.0015), R(.127, .0345, f=.002), R(.132, .0335, f=.002), R(.135, .026, f=.002), R(.139, .024, f=.002), R(.1415, .012, f=.002), R(.147, .0075, f=.003), R(.151, .004, f=.003), R(.152, 0)],
                                  at=at, axis=DOWN), 'brass', **g)
    b.add('palnik', 'Lantern', Loft([R(.0465, .012), R(.054, .012, f=.002), R(.058, .008, f=.002), R(.058, 0)], at=at, axis=DOWN), 'gunmetal', density=.6, lods=(0, 1), **g)
    b.add('żarówka', 'Lantern', Loft([R(.057, .006), R(.064, .0145, f=AUTO), R(.080, .0225, f=AUTO), R(.098, .0195, f=AUTO), R(.110, .0095, f=AUTO), R(.113, 0)], at=at, axis=DOWN), 'Lamp', **g)


CLOSE = {'glowa': ((0, CY, .02), .46), 'tulow': ((0, .80, 0), .42), 'nogi': ((0, .26, 0), .58), 'latarnia': ((.31, 1.09, .085), .36), 'dlon': ((.105, .47, .0), .24)}


def pictures(body, folder):
    """Obraz tęczówki: bursztynowy pierścień jaśniejszy u dołu, z promieniami jak w soczewce."""
    import os
    import paint
    n = 512
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + .5) / n * 2 - 1, 1 - (y + .5) / n * 2
    r, a = np.hypot(x, y), np.arctan2(y, x)
    ring = paint.smooth(.44, .66, r) * paint.smooth(1.0, .90, r)
    low = .05 + .95 * paint.smooth(.50, -.62, y)
    rays = .84 + .16 * paint.noise(np.stack([np.cos(a) * 9, np.sin(a) * 9, r * 1.2], -1), 1.0, 3) + .10 * (paint.noise(np.stack([np.cos(a) * 34, np.sin(a) * 34, r * .8], -1), 1.0, 5) - .5)
    steps = 1 - .22 * paint.smooth(.012, .004, np.abs((r * 7.2) % 1 - .5) / 7.2)
    e = np.clip(ring * low * rays * steps, 0, 1)
    hot = paint.smooth(.45, .95, e)[..., None]
    color = e[..., None] * (np.array([1, .34, .035]) * (1 - hot) + np.array([1, .60, .17]) * hot)
    os.makedirs(folder, exist_ok=True)
    body.extra['Iris'] = {'emissiveFactor': [1, 1, 1], '_emission': paint.write_image(os.path.join(folder, 'Echo_iris_512.png'), paint.srgb(color)),
                          'extensions': {'KHR_materials_emissive_strength': {'emissiveStrength': 1.7}},
                          'pbrMetallicRoughness': {'baseColorFactor': [.02, .012, .006, 1], 'metallicFactor': 0.0, 'roughnessFactor': .4}}
ALWAYS = ('Staff',)
