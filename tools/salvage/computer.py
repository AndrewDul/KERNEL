"""Komputer stacjonarny, płyta główna, zasilacz, dysk, serwer i klawiatura."""
from kit import *


def ram_stick(s, length=.135, height=.046, tile=pcb):
    """Pamięć stojąca w gnieździe, wzdłuż X. Początek w dolnej krawędzi."""
    case(s, (0, height / 2, 0), (length, height, .0055), tile, .003, .0012, 2)
    for side in (-1, 1):
        for i in range(4):
            x = (i - 1.5) * length * .225
            case(s, (x, height * .56, side * .0046), (length * .165, height * .5, .0042), ink, .002, .001, 2, lim=1)
            s.box((x - length * .05, height * .72, side * .0069), (length * .04, .0025, .0006), iv, limit=0)
        for i in range(16):
            s.box(((i - 7.5) * length * .058, .0042, side * .003), (length * .036, .0075, .0008), gold, limit=0)
    case(s, (0, height * .985, 0), (length * .96, .005, .0085), teal, .002, .001, 2, lim=1)


def cpu_chip(s, w=.062):
    """Procesor: zielona podstawka, metalowa pokrywa i złote styki od spodu."""
    plate(s, (0, .003, 0), (w, .005, w), pcb, .004, .001, 3)
    plate(s, (0, .0085, 0), (w * .76, .007, w * .76), al, .007, .0025, 4, face=label)
    for i in (-1, 1):
        s.box((i * w * .43, .0065, 0), (w * .05, .002, w * .5), gold, limit=1)
    with s.at((0, -.0002, 0), DOWN):
        for i in range(7):
            for j in range(7):
                if max(abs(i - 3), abs(j - 3)) > 1:
                    s.cyl(((i - 3) * w * .125, (j - 3) * w * .125, .001), .0018, .0025, gold, segs=6, limit=0)


def cooler_block(s, w=.118, h=.092):
    """Chłodzenie: miedziana stopa, żebra, rurki i wentylator na wierzchu."""
    plate(s, (0, .005, 0), (w * .6, .010, w * .6), brass, .006, .002, 3)
    n = [13, 7][s.l]
    for i in range(n):
        z = ((i + .5) / n - .5) * w * .96
        s.box((0, .012 + h * .30, z), (w * .97, h * .56, w * .26 / n), al)
    for x in (-.3, .3):
        for z in (-.18, .18):
            s.tube([(x * w * .5, .006, z * w), (x * w * 1.1, .012 + h * .2, z * w), (x * w * 1.1, h * .62, z * w)], .0045, brass, segs=9, curve=14, limit=1)
    y = .012 + h * .6
    fan_unit(s, (0, y, 0), w, h * .3)


def fan_unit(s, p, w, t, tile=ink, blades=7, hub=teal):
    """Wentylator w kwadratowej ramce, wieje w górę."""
    x, y, z = p
    with up(s, (x, y + t / 2, z)):
        n = [28, 16][s.l]
        q = np.arange(n) * 2 * pi / n
        inner = np.stack([np.cos(q), np.sin(q)], 1) * w * .455
        k = np.max(np.abs(inner), 1) / (w * .5)
        outer = inner / k[:, None]
        m = np.stack([np.cos(q), np.sin(q)], 1)
        for zz, sign in ((t / 2, 1), (-t / 2, -1)):
            pts = np.vstack([np.column_stack([inner, np.full(n, zz)]), np.column_stack([outer, np.full(n, zz)])])
            tri = [(i, n + i, n + (i + sign) % n, i, n + (i + sign) % n, (i + sign) % n) for i in range(n)]
            s.add(pts, tri, tile, pts[:, :2] / w + .5, np.tile([0, 0, sign], (2 * n, 1)))
        side = np.stack([np.cos(q), np.sin(q)], 1)
        a, b = np.column_stack([outer, np.full(n, -t / 2)]), np.column_stack([outer, np.full(n, t / 2)])
        skin(s, a, b, tile, np.column_stack([side, 0 * q]), np.column_stack([side, 0 * q]))
        a, b = np.column_stack([inner, np.full(n, t / 2)]), np.column_stack([inner, np.full(n, -t / 2)])
        skin(s, a, b, seal, np.column_stack([-side, 0 * q]), np.column_stack([-side, 0 * q]))
        for i in range(blades):
            with s.at((0, 0, 0), (0, 0, i * 360 / blades)):
                with s.at((w * .27, 0, 0), (32, 0, 8)):
                    s.box((0, 0, 0), (w * .30, w * .15, .0022), steel)
        s.cyl((0, 0, 0), w * .15, t * .92, hub, segs=20, cap=tag)
        for i in (-1, 1):
            for j in (-1, 1):
                s.cyl((i * w * .43, j * w * .43, t / 2 + .0008), .006, .002, al, segs=10, limit=1)


def gpu_card(s, length=.27, height=.108):
    """Karta stojąca w gnieździe: długość wzdłuż Z, złocone styki na dole, wentylatory z boku −X."""
    with s.at((0, 0, 0), (0, 90, 0)):
        case(s, (0, height * .54, 0), (length, height * .9, .006), pcb, .005, .0014, 3)
        for i in range(18):
            s.box(((i - 8.5) * .0062 + .03, height * .062, .0034), (.004, .013, .001), gold, limit=0)
        case(s, (0, height * .58, -.021), (length * .97, height * .84, .034), petrol, .012, .006, 5)
        for x in (-.24, .24):
            with s.at((x * length, height * .58, -.0345), (90, 0, 0)):
                fan_unit(s, (0, -.0075, 0), height * .74, .012, hub=brass)
        case(s, (0, height * 1.0, -.018), (length * .5, .007, .02), hot, .003, .001, 2, lim=1)
        case(s, (length * .505, height * .56, -.012), (.006, height * 1.08, .052), al, .004, .0015, 3)
        for i in range(2):
            case(s, (length * .511, height * (.4 + .34 * i), -.012), (.006, .022, .034), ink, .003, .001, 2, lim=1)
        case(s, (-length * .34, height * .52, .005), (.045, .045, .006), ink, .003, .001, 2)


def gpu_slot(s, p, length=.19):
    x, y, z = p
    case(s, (x, y + .008, z), (.012, .016, length), ink, .003, .001, 2)
    s.box((x, y + .0165, z), (.004, .001, length * .94), gold, limit=0)


def mainboard(s, pre=''):
    """Płyta główna leżąca na stole. Początek w środku spodu, tył z gniazdami po stronie −Z."""
    w, d = .40, .36
    board(s, (0, .004, 0), (w, .007, d))
    top = .0075
    with s.node(f'{pre}ports', (.105, top, -d / 2 + .018)):
        for i, (tile, kind) in enumerate(((al, 0), (petrol, 1), (al, 0), (brass, 1))):
            x = (i - 1.5) * .043
            case(s, (x, .021, 0), (.039, .042, .042), tile, .003, .0015, 3)
            for k in (0, 1) if kind == 0 else (0,):
                s.box((x, .014 + k * .016 + kind * .008, -.0213), (.028, .009 + kind * .012, .002), ink, limit=1)
            s.box((x, .0425, .004), (.02, .001, .02), seal, limit=0)
    blobs(s, f'{pre}portSolder', [((i - 7.5) * .0108 + .105, top, -d / 2 + .044) for i in range(16)], .0034)
    with s.node(f'{pre}chips', (-.095, top, .085)):
        chip_block(s, (0, 0, 0), (.062, .058, .012), ink, 9, tag)
        chip_block(s, (.064, 0, .022), (.034, .026, .008), ink, 6)
        chip_block(s, (-.055, 0, .038), (.026, .022, .008), ink, 5)
    blobs(s, f'{pre}chipSolder', [(-.095 + sx * (.012 + .012 * i), top, .085 + side * .037) for i in range(3) for sx in (-1, 1) for side in (-1, 1)], .0036)
    caps = [(.012, -.128), (.012, -.103), (.012, -.078), (.040, -.142), (.062, -.142)]
    with s.node(f'{pre}caps', (.03, top, -.115)):
        for x, z in caps:
            capacitor(s, (x - .03, 0, z + .115), .0088, .027, petrol)
    blobs(s, f'{pre}capSolder', [(x + dx, top, z + .0105) for x, z in caps for dx in (-.004, .004)], .003)
    # Gniazdo procesora z ramką, dźwignią i otworami pod chłodzenie.
    cx, cz = .115, -.055
    case_at = (cx, top + .004, cz)
    plate(s, case_at, (.088, .008, .088), ink, .006, .002, 3)
    plate(s, (cx, top + .0075, cz), (.07, .003, .07), bone, .003, .001, 2)
    for i in range(8):
        for j in range(8):
            if max(abs(i - 3.5), abs(j - 3.5)) > 1.6:
                with up(s, (cx + (i - 3.5) * .0072, top + .0092, cz + (j - 3.5) * .0072)):
                    s.cyl((0, 0, 0), .0016, .001, gold, segs=6, limit=0)
    with s.node(f'{pre}cpuLever', (cx + .048, top + .009, cz + .034), UP, turn=-74, spin='x'):
        s.tube([(0, 0, 0), (0, .066, 0), (.005, .074, 0), (.013, .074, 0)], .0022, al, segs=8)
        s.cyl((0, 0, 0), .004, .012, steel, 0, segs=10)
        case(s, (.013, .074, 0), (.012, .010, .006), red, .003, .001, 2)
    with s.node(f'{pre}cpu', (cx, top + .009, cz)):
        cpu_chip(s)
    with s.node(f'{pre}cooler', (cx, top + .021, cz)):
        cooler_block(s)
        for x in (-1, 1):
            for z in (-1, 1):
                case_arm = [(x * .03, .006, z * .03), (x * .062, .004, z * .062)]
                s.tube(case_arm, .0058, steel, segs=8)
                with up(s, (x * .064, .003, z * .064)):
                    s.cyl((0, 0, 0), .0095, .007, steel, segs=14)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (cx + x * .064, top + .009, cz + z * .064)):
                s.cyl((0, 0, 0), .0055, .018, brass, segs=12)
    screws(s, f'{pre}coolerScrews', [(cx + x * .064, top + .029, cz + z * .064) for x in (-1, 1) for z in (-1, 1)], .0078)
    plug(s, f'{pre}coolerPlug', (cx - .075, top, cz + .065), (cx - .04, top + .078, cz + .05), f'{pre}cooler', (.026, .015, .018), iv, hot, .0036)
    # Pamięć: dwa gniazda, w bliższym siedzi kość.
    for i, z in enumerate((.058, .082)):
        case(s, (cx - .01, top + .006, z), (.152, .013, .011), [ink, violet][i], .003, .001, 2)
        s.box((cx - .01, top + .0128, z), (.132, .001, .003), seal, limit=1)
    with s.node(f'{pre}ram', (cx - .01, top + .010, .058)):
        ram_stick(s)
    latch(s, f'{pre}ramClips', [(cx - .01 + side * .079, top + .012, .058, rot(*UP) @ rot(0, 0, side * -90)) for side in (-1, 1)], (.009, .010, .026), iv, -52)
    # Stałe drobiazgi: cewki, gniazda i opisy.
    for i in range(4):
        case(s, (.055 + i * .0, top + .009, -.03 + i * .021 - .035), (.017, .018, .017), steel, .003, .0015, 2, lim=1)
    gpu_slot(s, (-.075, top, -.045))
    for z, tile in ((.125, iv), (.152, ink)):
        case(s, (-.02, top + .004, z), (.11, .009, .008), tile, .002, .001, 2, lim=1)
    for i in range(9):
        s.box((-.165 + (i % 3) * .016, top + .0015, -.12 + (i // 3) * .02), (.008, .003, .005), [bone, seal, brass][i % 3], limit=0)
    with up(s, (-.16, top + .002, -.02)):
        s.cyl((0, 0, .002), .014, .005, al, segs=20, cap=tag)
        s.cyl((0, 0, -.001), .0165, .004, ink, segs=20, limit=1)
    s.cyl((-.182, top + .002, .162), .003, .004, green, 1, segs=8, limit=1)


def psu_box(s, pre='', closed=True):
    """Zasilacz: otwierana pokrywa, a pod nią wentylator, radiatory, kondensatory i przewody."""
    w, d, h = .17, .185, .115
    rim(s, w, d, h - .012, .006, steel, seal, .010)
    grille(s, (0, h * .5, -d / 2 - .001), .10, .066, 6, BACK)
    case(s, (.055, h * .56, -d / 2 - .003), (.03, .034, .008), ink, .003, .001, 2)
    case(s, (.055, h * .27, -d / 2 - .003), (.022, .014, .008), red, .003, .001, 2)
    board(s, (0, .016, 0), (w - .02, .004, d - .02), olive, False)
    for x in (-.05, .02):
        for i in range(5):
            s.box((x + (i - 2) * .007, .044, .035), (.0028, .05, .075), al, limit=1)
        s.box((x, .042, .035), (.036, .046, .004), al)
    coil(s, (.055, .018, .055), .017, .03)
    coil(s, (-.05, .018, -.055), .014, .026, tile=hot)
    caps = [(.055, -.035), (.055, .0), (.018, -.06)]
    with s.node(f'{pre}caps', (.043, .018, -.032)):
        for x, z in caps:
            capacitor(s, (x - .043, 0, z + .032), .0145, .042, violet)
    blobs(s, f'{pre}capSolder', [(x + dx, .018, z + .017) for x, z in caps for dx in (-.006, .006)], .0038)
    with s.node(f'{pre}wires', (-.02, .022, -.012)):
        tiles = [red, hot, ink, sun, violet, iv]
        for i, tile in enumerate(tiles):
            x = (i - 2.5) * .0095
            harness(s, [(x, 0, .02), (x, .018, .045), (x * .7 + .01, .042, .078), (x * .4 + .02, .05, .112)], .0042, tile, 18, 7)
        with s.at((.022, .05, .108)):
            case(s, (0, 0, 0), (.042, .026, .012), ink, .006, .003, 3)
    blobs(s, f'{pre}wireSolder', [(-.02 + (i - 2.5) * .0095, .019, .004) for i in range(6)], .0036)
    with s.node(f'{pre}fan', (0, h - .038, -.004)):
        fan_unit(s, (0, 0, 0), .136, .024)
    screws(s, f'{pre}fanScrews', [(x * .0585, h - .0128, -.004 + z * .0585) for x in (-1, 1) for z in (-1, 1)], .006)
    plug(s, f'{pre}fanPlug', (-.07, .019, -.068), (-.058, h - .03, -.05), f'{pre}fan', (.018, .012, .015), iv, red, .003)
    with s.node(f'{pre}case', (0, h - .016, 0), cover=True):
        lid(s, w + .004, d + .004, .018, .005, steel, seal, .012, .005)
        with up(s, (0, .0185, -.004)):
            for i in range(5):
                r = .012 + i * .0125
                q = np.linspace(0, 2 * pi, 33)
                s.tube([(r * cos(t), r * sin(t), .001) for t in q], .0018, al, segs=5, closed=False, limit=1)
            s.box((0, 0, .001), (.13, .005, .003), al)
            s.box((0, 0, .001), (.005, .13, .003), al)
            s.cyl((0, 0, .001), .066, .0012, ink, segs=30)
        with s.at((w / 2 + .0025, .009, 0), RIGHT):
            case(s, (0, 0, 0), (.09, .012, .002), warn, .002, .0006, 2, lim=1)
    screws(s, f'{pre}caseScrews', [(x * .074, h + .0025, z * .082) for x in (-1, 1) for z in (-1, 1)], .0062)


def psu(s):
    psu_box(s)


def hdd_body(s, pre=''):
    """Dysk: pokrywa, talerze, ramię z magnesami i silnik pod talerzami."""
    w, d, h = .20, .145, .044
    rim(s, w, d, h - .006, .009, al, steel, .010, .010)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (x * .086, h - .012, z * .059)):
                s.cyl((0, 0, 0), .0085, .014, al, segs=14)
    c = (.032, 0, 0)
    with s.node(f'{pre}motor', (c[0], .010, c[2])):
        with up(s, (0, 0, 0)):
            s.cyl((0, 0, .004), .031, .008, steel, segs=26)
            s.cyl((0, 0, .011), .024, .008, brass, segs=26)
            s.cyl((0, 0, .019), .0135, .012, al, segs=22, cap=al)
            for i in range(9):
                a = i * 2 * pi / 9
                s.cyl((.0215 * cos(a), .0215 * sin(a), .0148), .0038, .003, hot, segs=8, limit=0)
    screws(s, f'{pre}motorScrews', [(c[0] + x * .036, .013, c[2] + x * .012) for x in (-1, 1)], .0052)
    with s.node(f'{pre}platters', (c[0], .020, c[2])):
        for y in (0, .0065):
            with up(s, (0, y, 0)):
                disk(s, (0, 0, 0), .060, .0135, al, 56, .0018)
        with up(s, (0, .0095, 0)):
            disk(s, (0, 0, 0), .0195, .008, brass, 28, .004)
    screws(s, f'{pre}clampScrews', [(c[0] + .0145 * cos(a), .0322, c[2] + .0145 * sin(a)) for a in (0, 2.1, 4.2)], .0036)
    m = (-.062, 0, .036)
    with s.node(f'{pre}magnets', (m[0], .013, m[2])):
        for y, tile in ((0, steel), (.014, al)):
            with up(s, (0, y, 0)):
                q = np.linspace(-.9, 1.25, [15, 8][s.l])
                inner = np.stack([np.cos(q), np.sin(q)], 1) * .013
                outer = np.stack([np.cos(q), np.sin(q)], 1) * .038
                xy = np.vstack([outer, inner[::-1]]) - [.016, .006]
                e = np.roll(xy, -1, 0) - np.roll(xy, 1, 0)
                n = unit(np.stack([e[:, 1], -e[:, 0]], 1))
                extrude(s, xy, n, .006, tile, .0012, 'Shell')
        with up(s, (.004, .007, -.004)):
            s.cyl((0, 0, 0), .009, .012, brass, segs=16)
        # Ramię głowicy sięga nad talerz i wychodzi razem z magnesami.
        s.tube([(.004, .012, -.004), (.034, .012, -.022), (.062, .012, -.030)], .0032, al, segs=8, curve=10)
        case(s, (.062, .0115, -.030), (.012, .003, .006), gold, .001, .0008, 2, lim=1)
    screws(s, f'{pre}armScrew', [(m[0] + .004, .0325, m[2] - .004)], .0058)
    with up(s, (-.07, .012, -.03)):
        chip_block(s, (0, 0, 0), (.026, .02, .005), ink, 5, a=(0, 0, 0))
    case(s, (-w / 2 - .001, .014, 0), (.006, .014, .1), ink, .002, .001, 2)
    for i in range(12):
        s.box((-w / 2 - .0045, .014, (i - 5.5) * .0072), (.002, .007, .0032), gold, limit=0)
    with s.node(f'{pre}lid', (0, h - .006, 0), cover=True):
        plate(s, (0, .003, 0), (w - .002, .006, d - .002), al, .012, .0025, 5)
        plate(s, (.032, .0065, 0), (.115, .003, .115), al, .055, .001, 8)
        plate(s, (-.052, .0066, .012), (.062, .0016, .078), label, .004, .0005, 2, face=label)
        with up(s, (.032, .0083, 0)):
            s.cyl((0, 0, 0), .010, .002, steel, segs=20, cap=steel)
        plate(s, (-.052, .0066, -.048), (.05, .0014, .02), warn, .003, .0005, 2, lim=1)
    screws(s, f'{pre}lidScrews', [(x * .086, h + .001, z * .059) for x in (-1, 1) for z in (-1, 1)], .0058)


def hdd(s):
    hdd_body(s)


def hdd_case(s):
    """Zamknięty dysk wewnątrz większego urządzenia. Rozbiera się go dopiero osobno na stole."""
    w, d, h = .20, .145, .044
    plate(s, (0, h * .42, 0), (w, h * .84, d), al, .010, .004, 4)
    plate(s, (0, h * .9, 0), (w - .004, .007, d - .004), al, .012, .0025, 5)
    plate(s, (.032, h * .985, 0), (.115, .003, .115), al, .055, .001, 8)
    plate(s, (-.052, h * .99, .012), (.062, .0016, .078), label, .004, .0005, 2, face=label)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (x * .086, h + .001, z * .059)):
                head(s, .0052)
    case(s, (-w / 2 - .001, .014, 0), (.006, .014, .1), ink, .002, .001, 2)


def psu_closed(s):
    w, d, h = .17, .185, .115
    plate(s, (0, h / 2, 0), (w, h, d), steel, .012, .004, 4)
    with up(s, (0, h + .0005, -.004)):
        s.cyl((0, 0, 0), .066, .002, ink, segs=30)
        for i in range(5):
            r = .012 + i * .0125
            q = np.linspace(0, 2 * pi, 33)
            s.tube([(r * cos(t), r * sin(t), .002) for t in q], .0018, al, segs=5, closed=False, limit=1)
        s.box((0, 0, .002), (.13, .005, .003), al)
        s.box((0, 0, .002), (.005, .13, .003), al)
    with s.at((0, h * .5, d / 2 + .001), FRONT):
        case(s, (0, 0, 0), (.11, .055, .002), warn, .003, .0006, 2)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (x * .074, h + .001, z * .082)):
                head(s, .0058)


def pc(s):
    """Wieża leżąca na boku. +X to jej góra, +Z to przód z przyciskiem, a panel otwiera się do góry."""
    w, d, h = .72, .56, .27
    rim(s, w, d, h - .012, .010, iv, steel, .022, .012)
    # Przód: maskownica, kieszeń napędu, przycisk i diody.
    with s.at((0, h / 2 - .004, d / 2)):
        case(s, (0, 0, .012), (w - .012, h - .022, .026), iv, .026, .009, 6)
        case(s, (.235, 0, .026), (.13, h * .62, .006), steel, .010, .002, 4)
        case(s, (.235, .035, .030), (.112, .03, .005), ink, .005, .0015, 3)
        s.box((.235, .035, .034), (.10, .003, .003), al, limit=1)
        grille(s, (-.14, 0, .026), .26, h * .58, 9)
        with s.at((.085, .052, .027)):
            s.cyl((0, 0, 0), .017, .008, brass, segs=24)
            s.cyl((0, 0, .004), .0125, .006, green, segs=22, cap=green)
        for i, tile in enumerate((hot, red)):
            s.cyl((.085, -.005 - i * .026, .027), .0042, .005, tile, segs=10)
        case(s, (.085, -.068, .0265), (.05, .02, .004), tag, .003, .001, 2, tag)
    # Tył z gniazdami i kratką.
    for i in range(4):
        case(s, (-.16 + i * .036, h * .5, -d / 2 - .001), (.024, h * .42, .004), steel, .004, .001, 2, lim=1)
    grille(s, (.21, h * .62, -d / 2 - .0015), .10, .08, 7, BACK)
    for x in (-w / 2 - .003, w / 2 + .003):
        for z in (-.18, .18):
            with s.at((x, h * .5, z), RIGHT if x > 0 else LEFT):
                case(s, (0, 0, .002), (.09, .05, .012), rubber if x < 0 else iv, .012, .004, 4)
    # Klatka na dysk.
    dx, dz = .205, .178
    for x in (-1, 1):
        s.box((dx + x * .114, .046, dz), (.004, .068, .15), steel)
        for z in (-1, 1):
            with up(s, (dx + x * .108, .032, dz + z * .055)):
                s.cyl((0, 0, 0), .006, .04, brass, segs=10, limit=1)
    # Słupki pod płytę.
    bx, bz = .055, -.085
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (bx + x * .184, .020, bz + z * .164)):
                s.cyl((0, 0, 0), .0065, .018, brass, segs=12)
    with s.node('board', (bx, .028, bz)):
        mainboard(s, 'board/')
    screws(s, 'boardScrews', [(bx + x * .184, .037, bz + z * .164) for x in (-1, 1) for z in (-1, 1)], .0082)
    top = .036
    with s.node('gpu', (bx - .075, top + .012, bz - .005)):
        gpu_card(s)
    latch(s, 'gpuLatch', [(bx - .075, top + .012, bz + .062)], (.012, .012, .020), red, -48)
    screws(s, 'gpuScrew', [(bx - .055, top + .118, bz - .148)], .0075)
    psx, psz = -.262, -.168
    with s.node('psu', (psx, .013, psz)):
        psu_closed(s)
    screws(s, 'psuScrews', [(psx + x * .068, .118, psz + .1) for x in (-1, 1)], .0078)
    for x in (-1, 1):
        case(s, (psx + x * .068, .062, psz + .1), (.02, .112, .012), steel, .003, .0015, 2)
    with s.node('disk', (dx, .028, dz)):
        hdd_case(s)
    screws(s, 'diskScrews', [(dx + x * .103, .079, dz - .064) for x in (-1, 1)], .007)
    for x in (-1, 1):
        case(s, (dx + x * .103, .052, dz - .078), (.018, .05, .010), steel, .003, .0015, 2)
    # Przewody zasilacza wychodzą z jego boku.
    out = (psx + .02, .085, psz + .094)
    plug(s, 'boardPower', (bx - .02, top, bz + .145), out, 'psu', (.075, .020, .028), iv, hot, .0085, on='board')
    plug(s, 'cpuPower', (bx + .185, top, bz - .13), out, 'psu', (.034, .020, .026), ink, sun, .0065, on='board')
    plug(s, 'gpuPower', (bx - .064, top + .116, bz + .085), out, 'psu', (.030, .018, .020), ink, red, .0062, on='gpu')
    plug(s, 'diskPower', (dx - .102, .044, dz + .028), out, 'psu', (.042, .014, .020), iv, red, .0058, LEFT, on='disk')
    # Wiązka z przewodem danych i kablem przedniego panelu, spięta opaską przy klatce dysku.
    with s.node('wires', (.0, .022, .205)):
        for i, tile in enumerate((teal, violet, sun, red)):
            harness(s, [(-.05, .004 + .004 * i, (i - 1.5) * .008), (-.005, .012, (i - 1.5) * .007), (.045, .006, (1.5 - i) * .008)], .0046, tile, 14, 7)
        for x in (-.028, .028):
            case(s, (x, .010, 0), (.010, .022, .042), ink, .004, .002, 3)
        for i in range(2):
            coil(s, (-.075, 0, (i - .5) * .03), .011, .014, turns=3, tile=[teal, sun][i])
    plug(s, 'diskData', (dx - .102, .044, dz - .024), (.045, .034, .2), 'wires', (.026, .012, .018), red, teal, .006, LEFT, on='disk')
    plug(s, 'frontCable', (bx - .155, top, bz + .150), (-.05, .032, .205), 'wires', (.04, .014, .018), ink, sun, .0048, on='board')
    # Panel.
    with s.node('panel', (0, h - .014, 0), cover=True):
        lid(s, w + .004, d + .002, .020, .006, iv, steel, .024, .006)
        for i in (-1, 1):
            plate(s, (i * .19, .0205, .02), (.24, .004, .36), iv, .03, .0018, 5)
        grille(s, (.19, .0232, -.08), .16, .11, 7, UP)
        plate(s, (-.19, .023, .1), (.15, .0016, .10), warn, .006, .0005, 2, face=warn)
        case(s, (0, .024, -.2), (.12, .010, .022), brass, .004, .002, 3)
    screws(s, 'panelScrews', [(x * .31, h + .0065, -.245) for x in (-1, 1)], .0115, tile=brass)


def motherboard(s):
    mainboard(s)


def server(s):
    """Szuflada serwerowa. Dyski wysuwają się z przodu, reszta siedzi pod pokrywą."""
    w, d, h = .74, .60, .135
    rim(s, w, d, h - .01, .010, steel, seal, .012, .010)
    for x in (-1, 1):
        case(s, (x * (w / 2 + .012), h * .5, d / 2 - .012), (.026, h * 1.02, .03), teal, .008, .004, 4)
        with s.at((x * (w / 2 + .012), h * .5, d / 2 + .012)):
            s.tube([(0, -.036, 0), (0, -.030, .03), (0, .030, .03), (0, .036, 0)], .0062, al, segs=10, curve=18)
    grille(s, (.21, h * .5, d / 2 + .002), .27, .088, 7)
    for i, tile in enumerate((green, green, hot)):
        s.cyl((.0, h * .72 - i * .024, d / 2 + .003), .0045, .004, tile, segs=10)
    case(s, (.03, h * .5, d / 2 + .001), (.02, .09, .004), ink, .003, .001, 2)
    for k, x in ((1, -.255), (2, -.115)):
        with s.node(f'disk{k}', (x, .055, d / 2 - .055), FRONT, out=[0, 0, 1]):
            with s.at((0, -.022, -.03), (0, 90, 0)):
                hdd_case(s)
            case(s, (0, .002, .058), (.124, .098, .014), petrol, .007, .003, 4)
            grille(s, (-.012, -.018, .0655), .08, .04, 4)
            s.cyl((.045, -.034, .066), .0042, .004, green, segs=10, limit=1)
        latch(s, f'diskLatch{k}', [(x + .01, .09, d / 2 + .013, FRONT)], (.07, .016, .018), al, 58)
    # Płyta serwera pod całą tylną częścią.
    board(s, (.02, .016, -.085), (w - .10, .007, d - .27))
    y = .0195
    for k, x in ((1, -.055), (2, .055)):
        plate(s, (x, y + .004, -.10), (.09, .008, .09), ink, .006, .002, 3)
        with s.node(f'cpu{k}', (x, y + .008, -.10)):
            cpu_chip(s, .064)
        with s.node(f'cpuLever{k}', (x + .048, y + .008, -.066), UP, turn=-74, spin='x'):
            s.tube([(0, 0, 0), (0, .066, 0), (.004, .074, 0)], .0022, al, segs=8)
            case(s, (.004, .076, 0), (.013, .010, .006), red, .003, .001, 2)
    with s.node('sink', (0, y + .020, -.10)):
        plate(s, (0, .004, 0), (.22, .009, .10), brass, .005, .002, 3)
        for i in range([23, 12][s.l]):
            n = [23, 12][s.l]
            s.box((((i + .5) / n - .5) * .232, .034, 0), (.0032, .052, .112), al)
        for x in (-1, 1):
            for z in (-1, 1):
                with up(s, (x * .118, .006, z * .06)):
                    s.cyl((0, 0, 0), .010, .009, steel, segs=14)
        for z in (-.035, .035):
            s.tube([(-.105, .03, z), (.105, .03, z)], .0048, brass, segs=9)
    screws(s, 'sinkScrews', [(x * .118, y + .033, -.10 + z * .06) for x in (-1, 1) for z in (-1, 1)], .0082)
    for i, z in enumerate((.018, .040, .062)):
        case(s, (-.02, y + .006, z), (.15, .013, .011), [ink, violet, ink][i], .003, .001, 2)
    for k, z in ((1, .018), (2, .040)):
        with s.node(f'ram{k}', (-.02, y + .010, z)):
            ram_stick(s)
    latch(s, 'ramClips', [(-.02 + side * .079, y + .012, .029, rot(*UP) @ rot(0, 0, side * -90)) for side in (-1, 1)], (.030, .010, .026), iv, -52)
    # Karta kontrolera na stojąco i jej przewód.
    gpu_slot(s, (.215, y, -.08), .15)
    with s.node('controller', (.215, y + .010, -.08)):
        with s.at((0, 0, 0), (0, 90, 0)):
            case(s, (0, .040, 0), (.21, .074, .005), pcb, .004, .0012, 2)
            for i in range(3):
                case(s, (-.055 + i * .055, .044, .0052), (.036, .032, .006), [ink, steel, ink][i], .002, .001, 2, tag if i == 1 else None)
            for i in range(14):
                s.box(((i - 6.5) * .0072, .004, .003), (.0045, .010, .001), gold, limit=0)
            case(s, (.107, .042, 0), (.005, .09, .026), al, .003, .001, 2)
    screws(s, 'controllerScrew', [(.215, y + .102, -.18)], .0075)
    case(s, (.215, .055, -.196), (.03, .10, .008), steel, .003, .001, 2)
    plug(s, 'controllerCable', (.226, y + .074, -.035), (-.10, .03, .11), 'controller', (.040, .014, .016), ink, teal, .0055, RIGHT, on='controller')
    for x in (-.24, -.24 + .062):
        with up(s, (x, y, -.17)):
            capacitor(s, (0, 0, 0), .013, .036, violet, (0, 0, 0))
    chip_block(s, (-.25, y, -.06), (.06, .06, .012), ink, 9, tag)
    fan = -.235
    for i in range(3):
        with s.at((.30, .058, -.21 + i * .105), (0, 0, 90)):
            fan_unit(s, (0, -.012, 0), .082, .024)
    _ = fan
    with s.node('lid', (0, h - .012, 0), cover=True):
        lid(s, w + .004, d + .002, .018, .006, steel, seal, .014, .006)
        plate(s, (-.16, .0186, .06), (.26, .0016, .13), tag, .006, .0005, 2, face=tag)
        grille(s, (.2, .0188, -.12), .22, .16, 9, UP)
        case(s, (0, .019, .24), (.16, .006, .03), hot, .006, .002, 3)
        rivets(s, [(x * .33, .0185, z * .26) for x in (-1, 1) for z in (-1, 1)], .008)
    latch(s, 'lidLatch', [(0, h + .010, -.24)], (.09, .022, .022), brass, -60)


def keyboard(s):
    """Klawiatura: zdejmowane klawisze, płytka z przełącznikami i kontroler pod nimi."""
    w, d = .60, .22
    rim(s, w, d, .034, .010, bone, steel, .018, .008)
    case(s, (.0, .024, d / 2 + .001), (.16, .014, .004), tag, .003, .001, 2)
    rows, cols = 4, 13
    px, pz = .0415, .043
    at = lambda i, j: ((i - (cols - 1) / 2) * px, (j - (rows - 1) / 2) * pz - .004)
    keys = [(i, j, 1) for j in range(rows) for i in range(cols) if not (j == rows - 1 and 3 < i < 9)] + [(6, rows - 1, 5)]
    # Dno z kontrolerem.
    board(s, (0, .010, 0), (w - .05, .003, d - .05), olive, False)
    with s.node('controller', (.17, .0125, -.02)):
        board(s, (0, .003, 0), (.11, .004, .062), pcb, False)
        chip_block(s, (-.01, .005, 0), (.036, .036, .008), ink, 7, tag)
        for i in range(4):
            capacitor(s, (.036, .005, (i - 1.5) * .013), .0042, .009, hot)
        case(s, (-.045, .008, 0), (.014, .008, .046), ink, .002, .001, 2)
    screws(s, 'controllerScrews', [(.17 + x * .048, .019, -.02 + .024 * x) for x in (-1, 1)], .0052)
    plug(s, 'controllerPlug', (.085, .013, -.02), (-.05, .014, -.03), 'controller', (.040, .012, .008), iv, teal, .0036)
    with s.node('switches', (0, .022, 0)):
        plate(s, (0, .001, 0), (w - .026, .003, d - .026), steel, .010, .001, 4)
        for i, j, wide in keys:
            x, z = at(i, j)
            plate(s, (x, .0065, z), (.024, .010, .024), ink, .003, .0015, 2)
            plate(s, (x, .0125, z), (.009, .006, .009), [teal, violet, red][(i + j) % 3], .002, .001, 2, lim=1)
    blobs(s, 'switchSolder', [(at(i, j)[0] + .016, .0248, at(i, j)[1] + .016) for i, j, _ in keys if (i + j) % 2 == 0], .003)
    screws(s, 'plateScrews', [(x * .272, .0262, z * .084) for x in (-1, 1) for z in (-1, 1)], .0058)
    with s.node('keycaps', (0, .036, 0), cover=True):
        for i, j, wide in keys:
            x, z = at(i, j)
            tile = red if (i, j) == (cols - 1, 0) else teal if i in (0, cols - 1) or wide > 1 else iv
            with up(s, (x, .006, z)):
                s.form([(-.008, px * wide * .47, pz * .455, .004), (.004, px * wide * .43, pz * .41, .005), (.007, px * wide * .39, pz * .37, .005)], tile)
        if s.l == 0:
            for n, k in enumerate(range(48, 56)):
                x, z = at(n + 2, 1)
                plate(s, (x, .0135, z), (.022, .0012, .022), 56 + n, .003, .0004, 2, face=56 + n)
    s.tube([(-.2, .018, -d / 2 + .004), (-.21, .02, -d / 2 - .03), (-.26, .008, -d / 2 - .06), (-.20, .007, -d / 2 - .075), (-.12, .007, -d / 2 - .05)], .0062, rubber, segs=9, curve=26)
