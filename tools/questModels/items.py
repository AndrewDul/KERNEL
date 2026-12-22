"""Przedmioty misji z drukarką. Osie: X w prawo, Y w górę, Z do przodu, wymiary w metrach gry.

Obudowy korzystają z atlasu paczki KERNEL_The_Bin_Quality_Lab, tego samego, który ma drukarka.
Etykiety i kartki mają materiał Print z obrazem z pliku print.py.
"""
from parts import *
import mesh
from print_atlas import AREAS

HOT = 'Locked'
FREE = 'Unlocked'


def on_top(s, p):
    """Układ, w którym lokalna oś Z patrzy w górę, a lokalna Y w głąb."""
    return s.at(p, (-90, 0, 0))


def printed(s, p, size, area, a=(0, 0, 0), limit=2):
    """Płaska etykieta z atlasu wydruków."""
    u0, v0, u1, v1 = AREAS[area]
    w, h = size[0] / 2, size[1] / 2
    with s.at(p, a):
        s.quad([(-w, -h, 0), (w, -h, 0), (w, h, 0), (-w, h, 0)], -1, 'Print', limit,
               tex=((u0, v1), (u1, v1), (u1, v0), (u0, v0)))


def outline(w, h, r, steps):
    q = np.concatenate([np.linspace(i * pi / 2, (i + 1) * pi / 2, steps + 1) for i in range(4)])
    n = np.stack([np.cos(q), np.sin(q)], 1)
    c = np.repeat([[1, 1], [-1, 1], [-1, -1], [1, -1]], steps + 1, 0) * [w / 2 - r, h / 2 - r]
    return c, n, r


def loft(s, w, h, r, profile, steps, mat='Shell'):
    """Ściana wzdłuż zaokrąglonego prostokąta. Profil: (cofnięcie, wysokość, kąt normalnej, kafel)."""
    c, n, _ = outline(w, h, r, max(2, round(steps * [1, .6, .35][s.l])))
    prev = None
    for inset, z, q, tile in profile:
        ring = np.column_stack([c + n * max(.004, r - inset), np.full(len(c), z)])
        normal = np.column_stack([n * cos(q), np.full(len(c), sin(q))])
        if prev is not None:
            skin(s, prev[0], ring, tile, prev[1], normal, mat)
        prev = ring, normal


def shell(s, w, d, h, r, wall, out, inner, lip):
    """Pusta skorupa otwarta do góry: dno, ściana, brzeg i wnętrze."""
    b = .022
    up = pi / 2
    loft(s, w, d, r, [
        (b, 0, -up, out), (b * .3, b * .3, -up / 2, out), (0, b, 0, out),
        (0, h - .035, 0, out),
    ], 7)
    # Metalowy brzeg z uszczelką.
    loft(s, w + .014, d + .014, r + .007, [
        (.012, h - .037, -up, lip), (0, h - .031, 0, lip), (0, h - .006, 0, lip),
        (.006, h, up, lip), (wall + .007, h, up, lip),
        (wall + .013, h - .006, pi, lip), (wall + .013, h - .03, pi, lip),
    ], 7)
    loft(s, w, d, r, [(wall, h - .02, pi, inner), (wall, wall, pi, inner)], 7)
    case(s, (0, 0, .008), (w - b * 2 + .01, d - b * 2 + .01, .016), out, r - b, .003, 5)
    case(s, (0, 0, wall * .6), (w - wall * 1.6, d - wall * 1.6, .012), inner, r * .7, .003, 4)


def digits(s, text, p, size, mat, tile=46):
    """Wyświetlacz siedmiosegmentowy."""
    on = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd',
          '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg', '-': 'g'}
    w = size * .5
    t = size * .115
    bars = dict(a=(0, size / 2, 1), g=(0, 0, 1), d=(0, -size / 2, 1), f=(-w / 2, size / 4, 0),
                b=(w / 2, size / 4, 0), e=(-w / 2, -size / 4, 0), c=(w / 2, -size / 4, 0))
    with s.at(p):
        for i, letter in enumerate(text):
            x = (i - (len(text) - 1) / 2) * size * .82
            for key in on[letter]:
                dx, dy, flat = bars[key]
                box = (w - t * 1.25, t, .004) if flat else (t, size / 2 - t * 1.25, .004)
                s.box((x + dx, dy, 0), box, tile, mat=mat)


def pendrive(s):
    """Leży na boku, wtyczką w stronę +Z. Na wyświetlaczu od góry widać PIN."""
    with on_top(s, (0, .036, 0)):
        # Korpus od y -.17 do .1 (lokalnie), wtyczka dalej w dół.
        case(s, (0, .045, 0), (.128, .262, .058), petrol, .026, .012, 7)
        case(s, (0, .045, 0), (.134, .245, .012), brass, .026, .004, 7)
        case(s, (0, .146, .002), (.138, .052, .066), iv, .024, .012, 6)
        case(s, (0, -.078, 0), (.112, .03, .05), steel, .014, .006, 5)
        for i in range(4):
            case(s, (0, -.052 + i * .0115, .029), (.09, .0055, .006), rubber, .002, .001, 2, lim=1)
        # Okno wyświetlacza w mosiężnej ramce.
        case(s, (0, .062, .028), (.108, .08, .012), brass, .013, .004, 5)
        case(s, (0, .062, .033), (.096, .068, .006), ink, .009, .002, 5)
        digits(s, '7319', (0, .062, .0375), .0275, 'Eyes')
        printed(s, (0, .001, .0296), (.096, .03), 'pin')
        # Wtyczka USB: blacha, wnętrze i cztery styki.
        case(s, (0, -.132, 0), (.077, .088, .031), al, .005, .003, 3)
        for x in (-.017, .017):
            s.box((x, -.142, .0158), (.013, .013, .0012), ink)
        with s.at((0, -.1765, 0), (90, 0, 0)):
            case(s, (0, 0, .0005), (.064, .02, .003), ink, .003, .001, 2)
            for i in range(4):
                s.box(((i - 1.5) * .014, -.004, .002), (.008, .005, .002), gold)
        # Ucho z kółkiem.
        q = np.linspace(0, 2 * pi, 22)
        s.tube([(.026 * sin(a), .19 + .024 * cos(a), 0) for a in q], .0058, brass, segs=9, closed=False)
        for x in (-.052, .052):
            for y in (.146,):
                s.cyl((x, y, .035), .0075, .004, al, cap=screw, segs=10, limit=1)


def ssd(s):
    """Dysk 2,5 cala leżący na podłodze, złączem w stronę +Z."""
    with on_top(s, (0, .026, 0)):
        case(s, (0, 0, 0), (.34, .24, .03), steel, .018, .007, 6)
        case(s, (0, 0, .001), (.348, .246, .009), brass, .02, .003, 6)
        case(s, (0, .008, .014), (.316, .2, .01), al, .013, .003, 5)
        printed(s, (-.036, .008, .0196), (.226, .15), 'ssd')
        case(s, (.115, .046, .019), (.066, .1, .007), ink, .006, .002, 3)
        # Świecący rdzeń pamięci za kratką.
        case(s, (.115, .046, .0215), (.052, .086, .004), cyan, .004, .001, 3, mat='Eyes')
        for i in range(5):
            s.box((.115, .012 + i * .017, .0242), (.056, .004, .003), steel, limit=1)
        for i in range(3):
            case(s, (.115, -.032 - i * .016, .0195), (.05, .008, .006), rubber, .003, .001, 2, lim=1)
        bolts(s, 0, .004, .304, .208, .0165, .0085)
        # Złącze ze złotymi stykami.
        case(s, (-.05, -.121, 0), (.19, .02, .019), ink, .003, .002, 2)
        for i in range(17):
            s.box((-.05 + (i - 8) * .0104, -.1312, .003), (.0058, .003, .009), gold, limit=1)


def cell(s, r=.075, length=.23):
    """Bateria z ikony ekwipunku: czerwony płaszcz, okucia z nitami i błyskawica. Oś wzdłuż X."""
    s.cyl((0, 0, 0), r, length * .74, seal, 0, segs=36)
    n = max(10, int(36 * [1, .6, .4][s.l]))
    u0, v0, u1, v1 = AREAS['cell']
    q = np.arange(n + 1) * 2 * pi / n
    x = length * .36
    ring = np.stack([0 * q, np.cos(q), np.sin(q)], 1)
    p = np.vstack([ring * (r + .0015) + [-x, 0, 0], ring * (r + .0015) + [x, 0, 0]])
    tex = np.vstack([np.stack([np.full(n + 1, u), v0 + (v1 - v0) * np.arange(n + 1) / n], 1) for u in (u0, u1)])
    m = n + 1
    s.add(p, [(i, i + 1, i + m + 1, i, i + m + 1, i + m) for i in range(n)], -1, tex,
          np.vstack([ring, ring]), 'Print')
    for side in (-1, 1):
        s.cyl((side * length * .4, 0, 0), r * 1.07, length * .17, brass, 0, segs=36)
        s.cyl((side * length * .33, 0, 0), r * 1.1, length * .03, steel, 0, segs=36, limit=1)
        s.cyl((side * length * .485, 0, 0), r * .96, length * .03, steel, 0, segs=36)
        for i in range(8):
            a = i * pi / 4 + .2
            s.cyl((side * length * .41, r * 1.07 * cos(a), r * 1.07 * sin(a)), .006, .014, al, 0,
                  segs=8, limit=0)
    s.cyl((-length * .53, 0, 0), r * .52, length * .08, brass, 0, segs=24)
    s.cyl((-length * .58, 0, 0), r * .3, length * .05, al, 0, segs=20)


CASE = dict(w=1.16, d=.76, base=.2, lid=.135, r=.085)


def suitcase(s):
    """Walizka w jaskini. Przód z zamkiem patrzy w +Z, a pokrywa otwiera się do tyłu."""
    w, d, base, lid, r = CASE.values()
    lift = .028
    s.collider('COL_Body', (0, .19, 0), (w, .38, d))
    for x in (-1, 1):
        for z in (-1, 1):
            s.cyl((x * .45, lift / 2, z * .27), .038, lift + .004, rubber, 1, segs=18)
    with on_top(s, (0, lift, 0)):
        shell(s, w, d, base, r, .034, teal, plum, steel)
        # Żebra i pas wokół dna.
        loft(s, w + .01, d + .01, r + .005, [
            (.006, .07, -pi / 2, brass), (0, .073, 0, brass), (0, .087, 0, brass), (.006, .09, pi / 2, brass),
        ], 7)
    # Okucia narożników dna.
    for x in (-1, 1):
        for z in (-1, 1):
            with s.at((x * (w / 2 - r), lift, z * (d / 2 - r))):
                corner(s, x, z, r, base - .045)
    # Pianka z trzema gniazdami: dysk, bity i bateria.
    floor = lift + .05
    with on_top(s, (0, floor, 0)):
        case(s, (0, 0, .018), (w - .1, d - .1, .06), rubber, r * .6, .012, 5)
    top = floor + .048
    for x, width in ((-.335, .4), (.025, .27), (.35, .33)):
        frame(s, (x, top, 0), (width, .56), .038, .05)
    for x in (-.335, .025, .35):
        with on_top(s, (x, top + .003, 0)):
            case(s, (0, 0, 0), ({-.335: .33, .025: .2, .35: .26}[x], .49, .008), violet, .02, .003, 3)
    front(s, w, d, lift, base)
    # Pokrywa.
    hinge = (0, lift + base + .004, -d / 2)
    with s.node('Lid', hinge):
        with s.at((0, lid, d / 2), (90, 0, 0)):
            shell(s, w, d, lid, r, .034, teal, plum, steel)
            loft(s, w + .01, d + .01, r + .005, [
                (.006, .058, -pi / 2, brass), (0, .061, 0, brass), (0, .073, 0, brass), (.006, .076, pi / 2, brass),
            ], 7)
        with on_top(s, (0, lid, d / 2)):
            # Wytłoczenia wierzchu, tabliczka i naklejki.
            for x in (-.42, -.31, .31, .42):
                case(s, (x, 0, .004), (.062, .56, .022), teal, .03, .01, 6)
            case(s, (0, .02, .003), (.42, .4, .016), iv, .045, .006, 6)
            case(s, (0, .02, .007), (.39, .37, .014), steel, .036, .004, 6)
            printed(s, (0, .02, .0146), (.35, .33), 'moth')
            bolts(s, 0, .02, .372, .352, .014, .009)
            printed(s, (.31, -.18, .0156), (.055, .11), 'warn')
        for x in (-1, 1):
            for z in (-1, 1):
                with s.at((x * (w / 2 - r), lid, d / 2 + z * (d / 2 - r)), (180, 0, 0)):
                    corner(s, x, -z, r, lid - .042)
        # Podszewka pokrywy: płytka, siatka i wiązka przewodów.
        with s.at((0, lid - .036, d / 2), (90, 0, 0)):
            case(s, (0, 0, 0), (w - .16, d - .16, .014), pcb, .05, .004, 5)
            for x in (-.32, .02):
                case(s, (x, .02, .014), (.26, .4, .02), steel, .02, .005, 4)
                case(s, (x, .02, .022), (.225, .365, .012), ink, .014, .003, 4)
            for i in range(6):
                case(s, (-.32, -.13 + i * .058, .031), (.17, .026, .012), iv if i % 2 else seal, .005, .003, 3, lim=1)
            printed(s, (.02, .02, .0286), (.2, .33), 'note')
            for i in range(3):
                harness(s, [(.2, -.2 + i * .02, .02), (.3, -.12 + i * .05, .03), (.38, .05 + i * .03, .025), (.42, .22, .015)],
                        .009, [violet, brass, petrol][i], 16, 8, (.4,), 1)
        for x in (-.36, .36):
            s.cyl((x, 0, -.012), .021, .16, brass, 0, segs=18, cap=screw)
        # Zatrzaski schodzą na zamki dna.
        for x in (-.36, .36):
            with s.at((x, -.004, d)):
                case(s, (0, .045, .012), (.1, .05, .024), steel, .009, .005, 4)
                case(s, (0, .008, .022), (.072, .1, .014), brass, .012, .005, 5)
                case(s, (0, -.012, .031), (.04, .028, .01), al, .006, .003, 3)
        s.clip('Open', 'Lid', 1.1, 'rotation', lambda u: [-108 * ease(u) + 5 * sin(pi * max(0, u - .72) / .28), 0., 0.])
    for x in (-.36, .36):
        for dx in (-.055, .055):
            s.cyl((x + dx, lift + base - .012, -d / 2 - .012), .022, .036, steel, 0, segs=18)
    for name, p in (('SlotDisk', (-.335, top + .01, 0)), ('SlotBits', (.025, top + .01, 0)),
                    ('SlotCell', (.35, top + .012 + .06, 0))):
        with s.node(name, p, marker=True):
            pass


def corner(s, x, z, r, h):
    """Zaokrąglone okucie narożnika z nitami."""
    n = [9, 5, 3][s.l]
    q = np.linspace(-.16, pi / 2 + .16, n)
    d = np.stack([np.cos(q) * x, np.sin(q) * z], 1)
    if x * z > 0:
        d = d[::-1]
    prev = None
    for inset, y, slope in ((.02, .002, -1.2), (.002, .016, -.5), (-.009, .026, 0), (-.009, h, 0), (0, h + .008, 1.2)):
        p = np.stack([d[:, 0] * (r - inset), np.full(n, y), d[:, 1] * (r - inset)], 1)
        m = np.stack([d[:, 0] * cos(slope), np.full(n, sin(slope)), d[:, 1] * cos(slope)], 1)
        if prev is not None:
            tex = np.vstack([np.stack([np.linspace(0, .6, n), np.full(n, v)], 1) for v in (prev[2], y / .25)])
            s.add(np.vstack([prev[0], p]), [(i, i + 1, i + n + 1, i, i + n + 1, i + n) for i in range(n - 1)],
                  brass, tex, np.vstack([prev[1], m]))
        prev = p, m, y / .25
    if s.l == 0:
        for a in (.35, pi / 2 - .35):
            for y in (.045, h - .02):
                c = np.array([cos(a) * x, 0, sin(a) * z]) * (r + .011) + [0, y, 0]
                out = np.array([cos(a) * x, 0, sin(a) * z]) * .004
                s.tube([c - out, c + out], .008, al, segs=8, cap=screw)


def frame(s, p, size, height, wall):
    """Ramka z pianki wokół gniazda."""
    x, y, z = p
    w, d = size
    for side in (-1, 1):
        s.box((x + side * (w / 2 - wall * .25), y + height / 2, z), (wall * .5, height, d), rubber, .008)
        s.box((x, y + height / 2, z + side * (d / 2 - wall * .3)), (w, height * .96, wall * .6), rubber, .008)


def front(s, w, d, lift, base):
    """Przód: uchwyt, panel z wyświetlaczem i gniazdem na pendrive."""
    z = d / 2
    y = lift + .098
    for x in (-.36, .36):
        case(s, (x, lift + base - .055, z + .012), (.1, .062, .026), steel, .009, .005, 4)
        case(s, (x, lift + base - .07, z + .026), (.044, .02, .012), brass, .005, .003, 3)
    case(s, (0, y, z + .012), (.46, .15, .036), steel, .024, .009, 6)
    case(s, (0, y, z + .028), (.435, .127, .014), iv, .019, .005, 6)
    bolts(s, 0, y, .405, .097, z + .036, .0085)
    # Wyświetlacz z czterema kreskami.
    case(s, (-.085, y + .012, z + .036), (.2, .078, .014), brass, .012, .004, 5)
    case(s, (-.085, y + .012, z + .041), (.184, .062, .009), ink, .008, .002, 5)
    digits(s, '----', (-.085, y + .012, z + .047), .044, HOT, 39)
    digits(s, '7319', (-.085, y + .012, z + .047), .044, FREE, 44)
    printed(s, (-.085, y - .042, z + .0356), (.16, .022), 'port')
    # Gniazdo USB w gumowej osłonie i dwie diody.
    case(s, (.108, y, z + .037), (.116, .072, .016), rubber, .014, .005, 5)
    case(s, (.108, y, z + .045), (.092, .044, .01), al, .006, .003, 4)
    case(s, (.108, y, z + .0495), (.08, .034, .003), ink, .004, .001, 3)
    s.box((.108, y + .006, z + .0505), (.062, .009, .003), seal)
    s.cyl((.192, y + .03, z + .039), .0095, .012, 39, mat=HOT, segs=14)
    s.cyl((.192, y + .003, z + .039), .0095, .012, 44, mat=FREE, segs=14)
    with s.node('Port', (.108, y, z + .05), marker=True):
        pass
    # Uchwyt pod panelem.
    for x in (-.2, .2):
        case(s, (x, lift + .018, z + .016), (.06, .034, .04), brass, .01, .005, 4)
    s.tube([(-.2, lift + .018, z + .03), (-.19, lift + .02, z + .085), (-.12, lift + .02, z + .112),
            (.12, lift + .02, z + .112), (.19, lift + .02, z + .085), (.2, lift + .018, z + .03)],
           .016, rubber, segs=14, curve=30)
    s.cyl((0, lift + .02, z + .114), .0195, .2, steel, 0, segs=16)


def sheet(area):
    """Kartka składanki lekko wygięta na podłodze, z perforacją po bokach."""
    def build(s):
        w, h = .44, .58
        nx, nz = [(14, 18), (9, 11), (5, 6)][s.l]
        u0, v0, u1, v1 = AREAS[area]
        curl = .05 if area == 'blank' else .034

        def at(u, v):
            x, y = (u - .5) * w, (v - .5) * h
            lift = curl * max(0, abs(v - .5) * 2 - .45) ** 2 / .3 + .018 * max(0, u + v - 1.35) / .65
            return [x, .012 + lift + .004 * sin(u * 7 + v * 4), y]
        p = np.array([at(i / nx, j / nz) for j in range(nz + 1) for i in range(nx + 1)])
        tex = [(u0 + (u1 - u0) * i / nx, v0 + (v1 - v0) * j / nz) for j in range(nz + 1) for i in range(nx + 1)]
        m = nx + 1
        idx = [(a, a + m, a + m + 1, a, a + m + 1, a + 1) for a in (j * m + i for j in range(nz) for i in range(nx))]
        s.add(p, idx, -1, tex, mat='Print')
    return build


def cell_item(s):
    with s.at((0, .082, 0), (0, 180, 0)):
        cell(s)


ITEMS = {
    'Quest_Pendrive': pendrive,
    'Quest_SSD': ssd,
    'Quest_Cell': cell_item,
    'Quest_Case': suitcase,
    'Quest_Sheet': sheet('blank'),
    'Quest_Map': sheet('map'),
}
