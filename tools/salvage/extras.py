"""Rzeczy bez grafu: narzędzia, powerbank, schematy, nośniki i drobiazgi."""
from kit import *


def multimeter(s):
    plate(s, (0, .018, 0), (.13, .036, .22), hot, .020, .010, 6)
    plate(s, (0, .038, 0), (.112, .008, .20), ink, .014, .003, 5)
    plate(s, (0, .0425, -.055), (.09, .003, .055), green, .005, .001, 3)
    with up(s, (0, .044, .025)):
        s.cyl((0, 0, 0), .030, .010, steel, segs=30)
        s.box((0, .012, .007), (.006, .026, .005), iv)
        for i in range(9):
            a = i * 2 * pi / 9
            s.cyl((.039 * cos(a), .039 * sin(a), 0), .0028, .003, [iv, hot, red][i % 3], segs=8)
    for x, tile in ((-.025, red), (.025, ink)):
        with up(s, (x, .044, .082)):
            s.cyl((0, 0, 0), .009, .008, tile, segs=16)
        s.tube([(x, .046, .082), (x * 1.6, .07, .11), (x * 4.4, .012, .10), (x * 4.6, .010, -.02)], .0036, tile, segs=8, curve=26)
        s.tube([(x * 4.6, .010, -.02), (x * 4.6, .010, -.09)], .0072, tile, segs=12)
        s.tube([(x * 4.6, .010, -.09), (x * 4.6, .010, -.115)], .0022, al, segs=8)


def powerbank(s):
    """Płaski plecak energii: ogniwa w metalowej ramie i dwa zaczepy na plecy Pixa. Leży na plecach."""
    plate(s, (0, .020, 0), (.20, .034, .26), steel, .030, .010, 7)
    plate(s, (0, .040, 0), (.176, .014, .232), sun, .024, .005, 6)
    for i in range(4):
        plate(s, (0, .049, (i - 1.5) * .050), (.150, .010, .040), ink, .008, .004, 4)
        plate(s, (-.052, .0548, (i - 1.5) * .050), (.022, .002, .024), hot, .003, .0006, 2)
        for x in (-.02, .012, .044):
            plate(s, (x, .0548, (i - 1.5) * .050), (.022, .002, .024), brass, .003, .0006, 2, lim=1)
    for x in (-1, 1):
        case(s, (x * .098, .030, 0), (.014, .030, .20), brass, .005, .003, 4)
        for z in (-1, 1):
            with up(s, (x * .078, .046, z * .108)):
                head(s, .0072)
        s.tube([(x * .06, .006, -.10), (x * .08, -.016, -.03), (x * .075, -.016, .05), (x * .055, .006, .10)], .0085, rubber, segs=10, curve=22)
    s.cyl((0, .030, -.137), .013, .022, brass, 2, segs=20)
    s.tube([(0, .03, -.145), (.03, .04, -.17), (.08, .03, -.15), (.098, .03, -.09)], .0055, violet, segs=9, curve=22)


def sheet(fragment=None, tone=linen):
    """Kartka ze schematem. Fragment ma postrzępiony brzeg."""
    def build(s):
        w, d = .22, .30
        nx, nz = [(16, 22), (8, 11)][s.l]
        cut = {None: (0, 1), 'a': (0, .54), 'b': (.46, 1), '1': (0, .38), '2': (.32, .70), '3': (.62, 1)}[fragment]

        def edge(u, v, base, sign):
            return base + sign * (.022 * sin(u * 23) + .015 * sin(u * 51 + 1)) if 0 < base < 1 else base

        def at(u, v):
            lo, hi = edge(u, v, cut[0], 1), edge(u, v, cut[1], 1)
            t = lo + (hi - lo) * v
            x, z = (u - .5) * w, (t - .5) * d
            y = .006 + .010 * max(0, abs(u - .5) * 2 - .5) ** 2 + .003 * sin(t * 9 + u * 5)
            return [x, y, z], (u, t)
        grid_ = [at(i / nx, j / nz) for j in range(nz + 1) for i in range(nx + 1)]
        p, tex = np.array([g[0] for g in grid_]), [g[1] for g in grid_]
        m = nx + 1
        idx = [(a, a + m, a + m + 1, a, a + m + 1, a + 1) for a in (j * m + i for j in range(nz) for i in range(nx))]
        s.add(p, idx, tone, tex)
        s.add(p - [0, .0012, 0], [t[::-1] for q in idx for t in (q[:3], q[3:])], tone, tex)
        # Rysunek schematu z cienkich linii położonych na papierze.
        lo, hi = (cut[0] - .5) * d + .02, (cut[1] - .5) * d - .02
        inside = lambda z: lo < z < hi
        for x0, z0, x1, z1 in ((-.07, -.10, .07, -.10), (.07, -.10, .07, .02), (.07, .02, -.03, .02), (-.03, .02, -.03, .10), (-.03, .10, .07, .10), (-.07, -.10, -.07, .06), (-.07, .06, -.03, .06)):
            if inside(z0) and inside(z1):
                s.tube([(x0, .0125, z0), (x1, .0125, z1)], .0016, petrol, segs=6)
        for x, z, k in ((.02, -.10, 0), (.07, -.04, 1), (-.07, -.02, 0), (.02, .02, 2), (.02, .10, 1), (-.045, .06, 2)):
            if inside(z):
                with up(s, (x, .0125, z)):
                    if k == 0:
                        case(s, (0, 0, 0), (.034, .020, .003), petrol, .003, .0008, 2)
                    elif k == 1:
                        s.cyl((0, 0, 0), .013, .003, red, segs=18)
                        s.cyl((0, 0, .001), .008, .003, linen, segs=16)
                    else:
                        for i in (-1, 1):
                            s.box((i * .004, 0, 0), (.003, .026, .003), petrol)
    return build


def disk_case(s):
    """Obudowa wspólna dla dysku zaszyfrowanego i odszyfrowanego."""
    plate(s, (0, .016, 0), (.15, .030, .20), seal, .014, .006, 5)
    plate(s, (0, .032, 0), (.13, .005, .18), steel, .010, .002, 4)
    for z in (-.055, .055):
        case(s, (0, .034, z), (.156, .010, .016), brass, .004, .003, 3)
    for i in range(12):
        s.box(((i - 5.5) * .0095, .012, .1005), (.0055, .010, .002), gold, limit=1)


def open_disk(s):
    """Ten sam dysk po odszyfrowaniu: zamiast kłódki czysta etykieta."""
    disk_case(s)
    plate(s, (0, .0355, 0), (.092, .003, .070), petrol, .006, .001, 3)
    plate(s, (0, .0375, 0), (.074, .0016, .046), iv, .004, .0005, 2)


def sealed_disk(s):
    disk_case(s)
    # Kłódka na środku.
    with up(s, (0, .036, .004)):
        case(s, (0, -.006, .004), (.040, .032, .010), hot, .006, .003, 4)
        s.tube([(-.012, .008, .004), (-.012, .024, .004), (0, .032, .004), (.012, .024, .004), (.012, .008, .004)], .0036, al, segs=9, curve=18)
        s.cyl((0, -.004, .0095), .0045, .002, ink, segs=12)


def crate(s):
    """Skrzynia transportowa: okute krawędzie, uchwyty po bokach i elektronika w środku. Wieko to osobny węzeł."""
    w, d, h = .62, .44, .34
    rim(s, w, d, h, .020, petrol, ink, .030, .008)
    plate(s, (0, .020, 0), (w - .03, .024, d - .03), ink, .016, .003, 4)
    for x in (-1, 1):
        for z in (-1, 1):
            case(s, (x * (w / 2 - .022), h / 2, z * (d / 2 - .022)), (.062, h * .94, .062), steel, .018, .006, 4)
        case(s, (x * (w / 2 + .012), h * .62, 0), (.024, .022, .16), rubber, .009, .004, 4)
        for z in (-.075, .075):
            case(s, (x * (w / 2 + .006), h * .62, z), (.020, .046, .022), brass, .005, .002, 3)
    for z in (-1, 1):
        for y in (.06, h - .075):
            case(s, (0, y, z * (d / 2 + .002)), (w * .80, .026, .012), steel, .004, .002, 3)
        case(s, (0, h * .47, z * (d / 2 + .003)), (.20, .11, .008), sun, .008, .002, 3)
        case(s, (0, h * .47, z * (d / 2 + .008)), (.15, .070, .004), ink, .005, .001, 2)
    # Warstwa płytek i podzespołów, którą widać po otwarciu.
    plate(s, (0, .20, 0), (w - .06, .020, d - .06), rubber, .010, .003, 3)
    for x, z, a, b in ((-.17, -.08, .17, .13), (.03, .07, .15, .11), (.18, -.07, .14, .16)):
        plate(s, (x, .216, z), (a, .008, b), pcb, .004, .001, 2)
        chip_block(s, (x - a * .18, .220, z), (.048, .048, .012))
        chip_block(s, (x + a * .25, .220, z + b * .2), (.030, .026, .010))
    for i in range(4):
        capacitor(s, (-.23 + i * .032, .212, .125), .012, .040, (petrol, violet, hot, petrol)[i])
    s.tube([(-.05, .216, -.13), (.02, .245, -.15), (.09, .222, -.12), (.10, .216, -.02)], .008, violet, segs=9, curve=20)
    with s.node('lid', (0, h, 0), UP, cover=True):
        case(s, (0, 0, .022), (w + .012, d + .012, .044), petrol, .030, .010, 5)
        for x in (-1, 1):
            case(s, (x * w * .33, 0, .046), (.050, d * .98, .012), steel, .006, .003, 3)
        case(s, (0, 0, .048), (.24, .15, .010), sun, .010, .003, 3)
        case(s, (0, 0, .054), (.18, .10, .005), ink, .006, .001, 2)
        for y in (-1, 1):
            for x in (-.15, .15):
                case(s, (x, y * (d / 2 + .010), .006), (.052, .018, .062), brass, .006, .003, 3)


def firmware(s):
    """Kaseta z programem: petrolowa obudowa, etykieta i złote styki."""
    plate(s, (0, .014, 0), (.15, .026, .17), petrol, .012, .006, 5)
    plate(s, (0, .0275, -.012), (.12, .002, .10), iv, .006, .0006, 3)
    plate(s, (0, .0288, -.012), (.10, .0012, .045), tag, .004, .0004, 2, face=tag)
    for z in (-.05, .026):
        plate(s, (0, .0288, z - .0), (.10, .0012, .006), hot, .002, .0004, 1)
    for i in range(9):
        plate(s, ((i - 4) * .0125, .016, .0815), (.008, .005, .012), gold, .001, .0006, 1)
    for x in (-1, 1):
        case(s, (x * .076, .014, .03), (.004, .014, .06), ink, .002, .001, 2)


def ghost_program(s):
    """Ślad programu: rozsypany blok świecących kostek na małym projektorze."""
    with up(s, (0, .008, 0)):
        s.cyl((0, 0, 0), .05, .016, steel, segs=30)
        s.cyl((0, 0, .009), .038, .004, brass, segs=30)
        s.cyl((0, 0, .012), .026, .004, green, segs=26, cap=green)
    places = [(x, y, z) for x in (-1, 0, 1) for y in (0, 1, 2) for z in (-1, 0, 1)]
    for i, (x, y, z) in enumerate(places):
        if (i * 7) % 5 == 0:
            continue
        away = .012 * ((i * 13) % 7) / 7
        plate(s, (x * (.024 + away), .045 + y * (.025 + away * .5), z * (.024 + away)), (.019, .019, .019), [teal, green, petrol, cyan, iv][i % 5], .003, .002, 2)


def old_disc(s):
    with up(s, (0, .003, 0)):
        disk(s, (0, 0, 0), .075, .011, cd, 60, .003)
        s.cyl((0, 0, 0), .026, .0036, iv, segs=40)
        s.cyl((0, 0, .0002), .012, .004, ink, segs=24)
    s.tube([(-.012, .0062, .052), (.0, .0062, .055), (.016, .0062, .050)], .0016, red, segs=6, curve=10)


ITEMS = {
    'multimeter': multimeter, 'powerbank': powerbank, 'schemBattery': sheet(), 'schemPowerbankA': sheet('a'), 'schemPowerbankB': sheet('b'),
    'schemEmpA': sheet('1'), 'schemEmpB': sheet('2'), 'schemEmpC': sheet('3'), 'schemBody': sheet('b', paper),
    'sealedDisk': sealed_disk, 'openDisk': open_disk, 'crate': crate, 'owlFirmware': firmware, 'ghostProgram': ghost_program, 'oldDisc': old_disc,
}


def wrench(s):
    """Klucz płasko-oczkowy. Szczęki patrzą w +Z, a rękojeść leży w −Z, tak jak w śrubokręcie Patcha."""
    y = .041
    with up(s, (0, y, 0)):
        case(s, (0, .0, 0), (.026, .25, .012), al, .008, .003, 4)
        case(s, (0, .02, .0062), (.012, .15, .002), steel, .004, .0006, 3)
        disk(s, (0, .148, 0), .034, .017, al, 36, .017)
        disk(s, (0, -.150, 0), .030, .015, al, 36, .017)
        for x in (-1, 1):
            case(s, (x * .023, -.182, 0), (.018, .040, .017), al, .006, .003, 3)
    s.tube([(0, y, .03), (0, y, .10)], .0165, red, segs=14)


def tray(s):
    """Tacka na wyjęte części, z gumową matą i przegródką na śruby."""
    rim(s, .46, .40, .032, .008, petrol, steel, .024, .006)
    plate(s, (-.035, .009, 0), (.36, .006, .37), rubber, .014, .002, 4)
    case(s, (.150, .018, 0), (.006, .022, .37), brass, .002, .001, 2)
    for z in (-.06, .06):
        case(s, (.186, .018, z), (.066, .020, .005), brass, .002, .001, 2)


ITEMS.update(wrench=wrench, tray=tray)


def turntable(height):
    """Obrotowa podstawka: gumowana tarcza na stalowej stopie. Wierzch jest na wysokości `height`."""
    def build(s):
        with up(s, (0, 0, 0)):
            s.cyl((0, 0, .006), .20, .012, steel, segs=48)
            if height > .05:
                s.cyl((0, 0, height * .5), .052, height - .02, ink, segs=32)
                s.cyl((0, 0, .022), .085, .020, steel, segs=36)
                s.cyl((0, 0, height - .030), .085, .018, steel, segs=36)
            s.cyl((0, 0, height - .012), .235, .014, al, segs=56)
            s.cyl((0, 0, height - .004), .222, .008, rubber, segs=56)
            for i in range(24):
                a = i * pi / 12
                s.cyl((.229 * cos(a), .229 * sin(a), height - .0045), .0035, .002, brass, segs=8, limit=0)
    return build


def driver(s):
    """Śrubokręt z przenośnego zestawu Pixa. Końcówka w +Z, tak samo jak w śrubokręcie Patcha."""
    y = .041
    s.tube([(0, y, .02), (0, y, .20)], .0062, al, segs=12)
    s.tube([(0, y, .198), (0, y, .220)], .0044, steel, segs=6)
    s.tube([(0, y, .006), (0, y, .034)], .0125, steel, segs=20)
    s.tube([(0, y, -.150), (0, y, .010)], .0205, hot, segs=20)
    for z in (-.125, -.100, -.075, -.050, -.025):
        s.tube([(0, y, z - .006), (0, y, z + .006)], .0226, rubber, segs=20)
    s.tube([(0, y, -.162), (0, y, -.148)], .0150, ink, segs=18)


ITEMS.update(turntable=turntable(.03), turntableTall=turntable(.15), driver=driver)
