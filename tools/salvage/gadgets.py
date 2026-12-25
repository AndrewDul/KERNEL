"""Kamera, radio, drukarka oraz wraki robota i drona."""
from kit import *
from computer import fan_unit


def lens_unit(s, r=.055, length=.085):
    """Obiektyw wzdłuż +Z: karbowany pierścień, stopnie i szkło."""
    s.cyl((0, 0, .006), r * .92, .014, steel, segs=36)
    s.cyl((0, 0, length * .36), r, length * .46, ink, segs=36)
    n = [30, 16][s.l]
    for i in range(n):
        a = i * 2 * pi / n
        with s.at((r * cos(a), r * sin(a), length * .36), (0, 0, a * 180 / pi)):
            s.box((0, 0, 0), (.005, r * .09, length * .3), rubber, limit=1)
    s.cyl((0, 0, length * .68), r * .9, length * .2, brass, segs=36)
    s.cyl((0, 0, length * .86), r * .96, length * .2, ink, segs=36)
    s.cyl((0, 0, length * .965), r * .80, .003, violet, segs=32)
    s.cyl((0, 0, length * .985), r * .62, .004, seal, segs=30)
    s.cyl((0, 0, length * 1.0), r * .34, .004, petrol, segs=24)
    s.cyl((-r * .3, r * .34, length * 1.0), r * .11, .002, iv, segs=12, limit=1)


def camera(s):
    """Kamera przemysłowa leżąca na podstawce. Obiektyw patrzy w bok, a korpus otwiera się od góry."""
    w, d, h = .30, .20, .15
    rim(s, w, d, h - .04, .008, iv, steel, .020, .010)
    for x in (-1, 1):
        case(s, (x * .09, -.004, 0), (.05, .016, .16), rubber, .008, .004, 3)
    c = (-w / 2, .062, 0)
    with s.at(c, LEFT):
        s.cyl((0, 0, .002), .064, .012, brass, segs=36)
        s.cyl((0, 0, .007), .050, .008, ink, segs=30)
    with s.node('lens', (c[0] - .008, c[1], 0), LEFT, out=[-1, 0, 0]):
        lens_unit(s)
    latch(s, 'lensLock', [(-w / 2 + .004, h - .028, .0, rot(*UP) @ rot(0, 0, 90))], (.034, .013, .02), red, -58)
    with s.node('sensor', (-.095, .062, 0), RIGHT):
        case(s, (0, 0, 0), (.088, .078, .005), pcb, .004, .001, 2)
        case(s, (0, 0, -.006), (.05, .042, .008), al, .003, .0015, 3)
        case(s, (0, 0, -.0105), (.042, .034, .002), violet, .002, .0006, 2)
        for i in range(4):
            case(s, ((i - 1.5) * .018, .028, .0045), (.012, .010, .005), ink, .001, .0008, 1)
    screws(s, 'sensorScrews', [(-.089, .062 + x * .031, x * .036) for x in (-1, 1)], .0048, RIGHT)
    board(s, (.055, .018, 0), (.13, .005, .15))
    y = .0205
    chip_block(s, (.05, y, -.02), (.04, .04, .009), ink, 7, tag)
    battery = (.085, y, .048)
    case(s, (battery[0], y + .018, battery[2]), (.055, .036, .036), hot, .008, .004, 4)
    for i in range(3):
        capacitor(s, (.018 + i * .018, y, -.058), .0066, .018, petrol)
    with s.node('wires', (-.02, .026, .0)):
        for i, tile in enumerate((red, sun, teal)):
            harness(s, [(.0, 0, .035 - i * .008), (-.012, .010, .008 - i * .006), (.004, .002, -.03 - i * .006)], .0036, tile, 16, 7)
        case(s, (-.008, .010, 0), (.012, .016, .03), ink, .004, .002, 3)
    plug(s, 'sensorPlug', (-.091, .042, .016), (-.03, .034, .006), 'wires', (.026, .011, .010), iv, teal, .0036, RIGHT, on='sensor')
    plug(s, 'batteryPlug', (.052, y + .024, .048), (-.016, .032, .03), 'wires', (.020, .014, .012), red, red, .0036, LEFT)
    with s.node('body', (0, h - .044, 0), cover=True):
        lid(s, w + .003, d + .003, .044, .005, iv, steel, .022, .006, b=.014)
        case(s, (.03, .046, 0), (.14, .008, .06), teal, .008, .003, 4)
        for x in (-.05, .11):
            case(s, (x, .056, 0), (.018, .022, .03), steel, .004, .002, 3)
        s.tube([(-.05, .066, 0), (-.03, .084, 0), (.09, .084, 0), (.11, .066, 0)], .0085, rubber, segs=11, curve=22)
        s.cyl((-.11, .045, .05), .006, .004, red, 1, segs=14, cap=red)
        plate(s, (-.105, .0445, -.03), (.05, .001, .05), label, .003, .0004, 2, face=label)
    screws(s, 'bodyScrews', [(x * .125, h + .0015, z * .08) for x in (-1, 1) for z in (-1, 1)], .0068)


def speaker_unit(s, r=.062):
    """Głośnik stożkiem w dół, magnesem do góry."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .004), r, .008, steel, segs=34)
        for z, k in ((.012, .86), (.020, .66), (.028, .5)):
            s.cyl((0, 0, z), r * k, .009, al, segs=30)
        s.cyl((0, 0, .044), r * .54, .024, ink, segs=30)
        s.cyl((0, 0, .058), r * .40, .006, brass, segs=26, cap=tag)
        s.cyl((0, 0, -.001), r * .84, .003, rubber, segs=30)
        s.cyl((0, 0, -.003), r * .3, .004, violet, segs=22)
        for i in range(3):
            a = i * 2 * pi / 3 + .5
            s.cyl((r * 1.02 * cos(a), r * 1.02 * sin(a), .004), .012, .006, steel, segs=14)


def radio(s):
    """Radio przodem do stołu, z odkręcanymi plecami."""
    w, d, h = .40, .25, .13
    rim(s, w, d, h - .02, .010, teal, seal, .030, .010)
    with s.at((0, h * .45, d / 2 + .004)):
        for i, x in enumerate((-.13, -.06)):
            s.cyl((x, 0, .006), .020, .016, brass, segs=26)
            s.box((x, .011, .015), (.003, .014, .002), ink)
        case(s, (.07, 0, .002), (.17, .045, .006), ink, .006, .002, 3)
        s.box((.07, .004, .0055), (.15, .003, .002), sun)
        s.box((.04, 0, .006), (.003, .03, .002), red)
    s.tube([(-.11, h * .45, -d / 2 - .002), (-.11, h * .45, -d / 2 - .035), (.11, h * .45, -d / 2 - .035), (.11, h * .45, -d / 2 - .002)], .009, brass, segs=12, curve=26)
    # Przód od strony stołu: kratka głośnika, okno skali i dwie gałki.
    with s.at((0, 0, 0), DOWN):
        s.cyl((-.105, 0, .001), .082, .006, brass, segs=38)
        s.cyl((-.105, 0, .003), .074, .006, grid, segs=36, cap=grid)
        case(s, (.085, .045, .002), (.17, .075, .006), ink, .010, .002, 4)
        case(s, (.085, .045, .0055), (.15, .055, .002), sun, .006, .0006, 3)
        for i in range(9):
            s.box((.085 + (i - 4) * .016, .045 + (i % 2) * .006, .007), (.002, .018, .001), ink, limit=1)
        s.box((.062, .045, .0078), (.003, .05, .0014), red)
        for x in (.035, .135):
            s.cyl((x, -.055, .006), .024, .018, brass, segs=28)
            s.box((x, -.043, .0155), (.004, .016, .002), ink)
    board(s, (.075, .016, .0), (.18, .005, .19), olive, False)
    y = .0185
    with s.node('speaker', (-.105, .012, .0)):
        speaker_unit(s)
    screws(s, 'speakerScrews', [(-.105 + .063 * cos(-(i * 2 * pi / 3 + .5)), .0225, .063 * sin(-(i * 2 * pi / 3 + .5))) for i in range(3)], .0056)
    with s.node('receiver', (.075, y, -.03)):
        board(s, (0, .006, 0), (.15, .005, .10), pcb)
        case(s, (-.042, .024, .018), (.045, .030, .036), al, .004, .002, 3)
        s.cyl((-.042, .041, .018), .009, .008, brass, 1, segs=16, cap=screw)
        coil(s, (.012, .0085, .02), .013, .022, tile=hot)
        chip_block(s, (.035, .0085, -.022), (.036, .022, .007), ink, 6)
        for i in range(3):
            capacitor(s, (-.05 + i * .016, .0085, -.028), .0056, .014, [petrol, violet, petrol][i])
        s.cyl((.054, .014, .025), .012, .006, brass, 1, segs=18)
    screws(s, 'receiverScrews', [(.075 + x * .059, y + .0095, -.03 + x * .034) for x in (-1, 1)], .0058)
    plug(s, 'speakerPlug', (.02, y + .0085, -.068), (-.09, .058, -.03), 'speaker', (.022, .012, .012), iv, red, .0036, on='receiver')
    for i in range(3):
        with s.at((.11, y + .014, .062 + i * .0), (0, 0, 0)):
            pass
    case(s, (.075, y + .016, .068), (.13, .032, .034), ink, .006, .003, 3)
    for x in (.035, .115):
        s.cyl((x, y + .018, .068), .0145, .055, [hot, petrol][x > .1], 0, segs=20)
    with s.node('antenna', (.155, h * .55, -d / 2 - .012), out=[0, 0, -1]):
        s.cyl((0, 0, 0), .0105, .02, brass, segs=18)
        s.tube([(0, 0, 0), (-.05, .03, -.005), (-.16, .096, -.012)], .0052, al, segs=10)
        s.tube([(-.16, .096, -.012), (-.27, .162, -.019)], .0036, al, segs=9)
        s.cyl((-.273, .164, -.019), .0065, .010, al, 0, segs=12)
    screws(s, 'antennaScrew', [(.155, h * .55, -d / 2 - .025)], .0075, BACK)
    with s.node('back', (0, h - .022, 0), cover=True):
        lid(s, w + .003, d + .003, .022, .006, iv, seal, .032, .006, b=.009)
        grille(s, (-.09, .0224, 0), .13, .13, 9, UP)
        plate(s, (.09, .0224, .05), (.12, .001, .06), warn, .004, .0004, 2, face=warn)
        plate(s, (.09, .024, -.05), (.12, .004, .05), teal, .008, .0015, 4)
    screws(s, 'backScrews', [(x * .172, h + .001, z * .098) for x in (-1, 1) for z in (-1, 1)], .0076)


def stepper_unit(s):
    """Silnik krokowy z osią w górę i zębatką."""
    with up(s, (0, 0, 0)):
        case(s, (0, 0, .024), (.062, .062, .020), ink, .010, .003, 4)
        for z in (.008, .040):
            case(s, (0, 0, z), (.062, .062, .014), al, .010, .003, 4)
        s.cyl((0, 0, .050), .018, .006, al, segs=22)
        s.cyl((0, 0, .062), .005, .024, steel, segs=12)
        s.cyl((0, 0, .068), .012, .014, brass, segs=20)
        for i in range(12):
            a = i * pi / 6
            s.box((.0125 * cos(a), .0125 * sin(a), .068), (.003, .003, .013), brass, limit=0)


def printer(s):
    """Zwykła, martwa drukarka biurowa. Inna bryła i kolor niż mówiąca drukarka z zadania."""
    w, d, h = .56, .38, .20
    rim(s, w, d, h - .05, .012, steel, seal, .030, .012)
    with s.at((0, .05, d / 2 + .002)):
        case(s, (0, 0, .006), (.40, .05, .018), ink, .010, .004, 4)
        case(s, (0, -.018, .03), (.38, .010, .06), bone, .004, .003, 3)
    with s.at((.225, .10, d / 2 + .002)):
        case(s, (0, 0, .003), (.07, .05, .010), petrol, .008, .003, 4)
        for i, tile in enumerate((red, hot, green)):
            s.cyl(((i - 1) * .02, 0, .009), .0052, .004, tile, segs=12)
    case(s, (0, .020, .02), (w - .06, .016, .20), rubber, .008, .004, 3)
    for z in (.10, -.03):
        s.cyl((0, .040, z), .017, w - .09, [rubber, al][z < 0], 0, segs=22)
    # Prowadnica z wózkiem i paskiem.
    for x in (-1, 1):
        case(s, (x * .235, .075, -.075), (.016, .11, .06), al, .004, .002, 3)
    with s.node('rail', (0, .115, -.075)):
        s.cyl((0, 0, 0), .0098, .455, al, 0, segs=18)
        for x in (-.219, .219):
            case(s, (x, -.002, 0), (.020, .026, .030), steel, .004, .002, 3)
        case(s, (-.06, .0, .004), (.085, .046, .060), petrol, .008, .004, 5)
        case(s, (-.06, .026, .004), (.060, .010, .042), ink, .004, .002, 3)
        for i, tile in enumerate((red, sun, cyan, ink)):
            case(s, (-.087 + i * .018, .033, .004), (.013, .006, .032), tile, .002, .001, 2)
    screws(s, 'railScrews', [(x * .219, .131, -.075) for x in (-1, 1)], .0068)
    with s.node('motor', (.185, .016, -.145)):
        stepper_unit(s)
    screws(s, 'motorScrews', [(.185 + x * .024, .066, -.145 + x * .024) for x in (-1, 1)], .0058)
    plug(s, 'motorPlug', (.10, .015, -.152), (.152, .036, -.145), 'motor', (.028, .012, .014), iv, violet, .004)
    with s.node('belt', (0, .084, -.145)):
        # Pętla paska między zębatką silnika a kołem z lewej.
        n = [40, 20][s.l]
        pts = []
        for i in range(n + 1):
            t = i / n * 4
            if t < 1:
                pts.append((.185 - .37 * t, 0, -.0145))
            elif t < 2:
                a = -pi / 2 - (t - 1) * pi
                pts.append((-.185 + .0145 * cos(a), 0, .0145 * sin(a)))
            elif t < 3:
                pts.append((-.185 + .37 * (t - 2), 0, .0145))
            else:
                a = pi / 2 - (t - 3) * pi
                pts.append((.185 + .0145 * cos(a), 0, .0145 * sin(a)))
        for y in (-.003, .003):
            s.tube([(x, y, z) for x, _, z in pts], .0032, rubber, segs=6, closed=False)
        if s.l == 0:
            for i in range(44):
                s.box((-.176 + i * .0082, 0, .0112), (.0035, .009, .0028), rubber)
    with up(s, (-.185, .05, -.145)):
        s.cyl((0, 0, 0), .005, .075, steel, segs=12)
        s.cyl((0, 0, .034), .0125, .016, brass, segs=20)
    latch(s, 'beltTension', [(-.215, .078, -.145, rot(*UP) @ rot(0, 0, 90))], (.026, .012, .024), red, -46)
    board(s, (-.10, .020, -.13), (.16, .005, .07), pcb, False)
    with s.node('hood', (0, h - .052, 0), cover=True):
        lid(s, w + .004, d + .004, .052, .006, bone, seal, .034, .007, b=.020)
        plate(s, (0, .054, .035), (.42, .006, .16), steel, .016, .002, 5)
        plate(s, (0, .0575, .035), (.38, .002, .125), ink, .012, .0008, 4)
        grille(s, (0, .0528, -.12), .36, .05, 4, UP)
        plate(s, (-.215, .0525, .12), (.06, .001, .04), tag, .003, .0004, 2, face=tag)
    latch(s, 'hoodLatches', [(x * .20, h - .045, d / 2 + .010, FRONT) for x in (-1, 1)], (.05, .018, .018), brass, 58)


def cell_box(s, w, d, h, tile, trim):
    """Zamknięty pakiet ogniw w komorze wraku. Otwarty ma własny model na stole."""
    plate(s, (0, h / 2, 0), (w, h, d), tile, .010, .005, 5)
    plate(s, (0, h + .001, 0), (w * .62, .004, d * .60), trim, .006, .001, 3)
    plate(s, (0, h + .0035, 0), (w * .34, .001, d * .36), tag, .003, .0003, 2, face=tag)
    for x in (-1, 1):
        case(s, (x * w * .40, h * .72, d / 2 + .001), (w * .10, h * .34, .006), brass, .003, .001, 2)
        case(s, (x * w * .5, h * .5, 0), (.004, h * .5, d * .5), trim, .002, .001, 2)


def limb(s, reach=.40, foot=False):
    """Kończyna robota wzdłuż +X od barku: przegub, osłony, tłok i dłoń albo stopa."""
    s.cyl((0, 0, 0), .042, .062, steel, 1, segs=30)
    s.cyl((0, 0, 0), .034, .070, brass, 1, segs=28)
    s.cyl((0, .037, 0), .012, .006, al, 1, segs=14, cap=screw)
    with s.at((.095, 0, 0)):
        case(s, (0, 0, 0), (.13, .055, .060), iv, .022, .012, 6)
        case(s, (0, .024, 0), (.09, .018, .044), teal, .008, .005, 4)
        s.tube([(-.055, -.020, .024), (.09, -.020, .024)], .0065, al, segs=10)
    s.cyl((.185, 0, 0), .032, .066, steel, 1, segs=26)
    s.cyl((.185, 0, 0), .025, .074, brass, 1, segs=24)
    with s.at((.275, 0, 0)):
        case(s, (0, 0, 0), (.13, .048, .052), iv, .020, .010, 6)
        case(s, (.0, .020, .0), (.05, .016, .036), hot, .006, .004, 3)
    s.cyl((.352, 0, 0), .022, .035, rubber, 0, segs=20)
    if foot:
        with s.at((.40, 0, .02)):
            case(s, (0, 0, .015), (.06, .085, .15), iv, .024, .018, 6)
            case(s, (.030, 0, .015), (.018, .092, .16), rubber, .014, .006, 4)
    else:
        case(s, (.385, 0, 0), (.050, .036, .058), petrol, .012, .008, 5)
        for i in range(3):
            z = (i - 1) * .021
            s.tube([(.405, .002, z), (.44, .010, z), (.462, -.006, z)], .0082, steel, segs=10, curve=10)
            s.cyl((.436, .009, z), .0095, .012, brass, 2, segs=12, limit=1)
        s.tube([(.38, -.004, .030), (.40, -.004, .048), (.425, -.012, .044)], .0082, steel, segs=10, curve=8)
    _ = reach


def robot_wreck(s):
    """Kadłub robota na plecach. Została jedna ręka i jedna noga."""
    # Tułów wzdłuż X, głowa po stronie −X.
    rim(s, .34, .26, .13, .012, iv, seal, .060, .012)
    for x in (-1, 1):
        case(s, (x * .10, .07, .131), (.05, .05, .012), steel, .010, .004, 4)
    s.cyl((-.185, .075, 0), .045, .05, rubber, 0, segs=26)
    s.cyl((-.215, .075, 0), .038, .03, steel, 0, segs=26)
    # Głowa z pustym lewym oczodołem i jednym sensorem.
    with s.at((-.315, .090, 0)):
        case(s, (0, 0, 0), (.17, .16, .23), iv, .055, .045, 9)
        case(s, (0, .068, 0), (.13, .032, .18), steel, .040, .010, 7)
        with up(s, (0, .080, -.045)):
            s.cyl((0, 0, .002), .032, .014, ink, segs=28)
            s.cyl((0, 0, .008), .022, .004, seal, segs=24)
            for i in range(3):
                s.tube([(0, 0, .008), (.012 * cos(i * 2.1), .012 * sin(i * 2.1), .02), (.02 * cos(i * 2.1), .02 * sin(i * 2.1), .017)], .002, [red, sun, teal][i], segs=6, curve=8)
        with up(s, (0, .080, .045)):
            s.cyl((0, 0, .001), .036, .012, brass, segs=30)
            s.cyl((0, 0, .004), .029, .010, ink, segs=28)
        s.tube([(-.07, .05, .0), (-.10, .085, .0), (-.11, .12, .012)], .0045, al, segs=9, curve=10)
        s.cyl((-.11, .124, .012), .010, .014, red, 1, segs=14)
    with s.node('eye', (-.315, .172, .045)):
        with up(s, (0, 0, 0)):
            s.cyl((0, 0, .004), .027, .014, al, segs=30)
            s.cyl((0, 0, .011), .023, .006, ink, segs=28)
            s.cyl((0, 0, .0145), .0165, .003, hot, segs=26, cap=hot)
            s.cyl((0, 0, .0165), .0075, .002, ink, segs=18)
            s.cyl((0, 0, -.012), .014, .02, steel, segs=18)
    screws(s, 'eyeScrews', [(-.315 + x * .0315, .180, .045 + x * .010) for x in (-1, 1)], .0046)
    y = .014
    plug(s, 'eyePlug', (-.115, y, .055), (-.17, .08, .02), 'eye', (.022, .012, .014), iv, sun, .0038)
    board(s, (-.075, y, .0), (.12, .004, .17), pcb, False)
    chip_block(s, (-.075, y + .002, -.02), (.05, .05, .010), ink, 8, tag)
    with s.node('servo', (.085, y, -.035)):
        case(s, (0, .034, 0), (.10, .066, .062), ink, .008, .004, 4)
        case(s, (0, .034, 0), (.104, .020, .066), brass, .008, .003, 4)
        case(s, (0, .044, 0), (.146, .008, .036), steel, .006, .002, 3)
        s.cyl((.022, .074, 0), .017, .018, al, 1, segs=22)
        s.cyl((.022, .086, 0), .025, .008, iv, 1, segs=24, cap=iv)
        plate(s, (-.024, .0678, 0), (.04, .001, .034), label, .002, .0003, 2, face=label)
    for x in (-1, 1):
        with up(s, (.085 + x * .062, y + .018, -.035)):
            s.cyl((0, 0, 0), .010, .046, steel, segs=14)
    screws(s, 'servoScrews', [(.085 + x * .062, y + .0515, -.035) for x in (-1, 1)], .0072)
    plug(s, 'servoPlug', (.0, y + .002, .068), (.045, .04, .0), 'servo', (.022, .012, .014), ink, red, .0038)
    with s.node('pack', (.075, y + .001, .078)):
        cell_box(s, .150, .052, .074, iv, teal)
    with s.node('chest', (0, .118, 0), cover=True):
        lid(s, .345, .265, .034, .008, iv, seal, .064, .008, b=.020)
        plate(s, (.02, .036, 0), (.20, .008, .14), teal, .030, .003, 6)
        with up(s, (-.045, .042, .0)):
            s.cyl((0, 0, 0), .024, .008, brass, segs=26)
            s.cyl((0, 0, .003), .017, .006, seal, segs=24, cap=tag)
        grille(s, (.075, .0405, 0), .07, .09, 6, UP)
    latch(s, 'chestLatches', [(x * .10, .128, .138, FRONT) for x in (-1, 1)], (.045, .016, .018), brass, 58)
    # Bark i biodro po stronie Pixa, druga para jest wyrwana.
    with s.node('arm', (-.115, .075, .180), (0, 0, 0), out=[0, .4, 1]):
        with s.at((0, 0, 0), (0, 8, 0)):
            limb(s)
    nuts(s, 'armBolts', [(-.115 + x * .055, .118, .150) for x in (-1, 1)], .011)
    plug(s, 'armPlug', (-.175, .135, .105), (-.125, .10, .165), 'arm', (.022, .013, .014), red, violet, .0044)
    with s.node('leg', (.205, .070, -.045), out=[1, .4, 0]):
        with s.at((.02, 0, 0), (0, -6, 0)):
            limb(s, foot=True)
    nuts(s, 'legBolts', [(.176, .115, -.045 + x * .055) for x in (-1, 1)], .011)
    plug(s, 'legPlug', (.150, .143, .055), (.215, .09, -.012), 'leg', (.022, .013, .014), red, hot, .0044)
    for i in range(3):
        s.tube([(-.10 + i * .01, .07, -.13), (-.11, .06 - i * .01, -.17), (-.09 + i * .02, .03, -.19 - i * .01)], .0036, [red, teal, sun][i], segs=6, curve=10)


def motor_pod(s):
    """Silnik drona ze śmigłem, oś w górę."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .010), .030, .020, ink, segs=28)
        s.cyl((0, 0, .028), .032, .020, brass, segs=28)
        for i in range(9):
            a = i * 2 * pi / 9
            s.box((.0305 * cos(a), .0305 * sin(a), .028), (.006, .006, .012), ink, limit=1)
        s.cyl((0, 0, .044), .012, .014, al, segs=18)
        s.cyl((0, 0, .053), .008, .008, red, segs=16)
        for side in (0, 180):
            with s.at((0, 0, .046), (0, 0, side + 24)):
                with s.at((.078, 0, 0), (14, 0, 0)):
                    case(s, (0, 0, 0), (.128, .026, .004), petrol, .012, .0015, 4)


def drone_wreck(s):
    """Dron z dwoma ocalałymi silnikami, połamaną ramą i kamerą pod dziobem."""
    rim(s, .30, .20, .075, .010, steel, seal, .045, .010)
    for x, z, broken in ((-1, 1, 0), (1, 1, 0), (-1, -1, 1), (1, -1, 1)):
        k = .62 if broken else 1
        a, b = np.array([x * .13, .045, z * .07]), np.array([x * .30, .050, z * .20])
        e = a + (b - a) * k
        s.tube([a, e], .013, [teal, seal][broken], segs=14)
        if broken:
            for i in range(3):
                s.tube([e - [0, 0, 0], e + [x * .02, .01 * (i - 1), z * (.02 + .008 * i)]], .0024, [red, sun, teal][i], segs=6)
        else:
            s.cyl((b[0], b[1], b[2]), .034, .026, steel, 1, segs=28)
    for k, x in ((1, -.30), (2, .30)):
        with s.node(f'motor{k}', (x, .063, .20)):
            motor_pod(s)
        screws(s, f'motorScrews{k}', [(x + i * .033, .068, .20 + i * .012) for i in (-1, 1)], .0056, of=None)
    y = .012
    board(s, (.055, y, 0), (.13, .004, .15), pcb, False)
    chip_block(s, (.07, y + .002, .03), (.036, .036, .008), ink, 6, tag)
    with s.node('stabilizer', (-.055, y, -.005)):
        case(s, (0, .026, 0), (.080, .048, .080), al, .010, .005, 5)
        with up(s, (0, .050, 0)):
            s.cyl((0, 0, .002), .030, .010, brass, segs=30)
            s.cyl((0, 0, .008), .022, .012, ink, segs=28)
            s.cyl((0, 0, .015), .014, .006, cyan, segs=22, cap=teal)
        for x in (-1, 1):
            case(s, (x * .046, .006, 0), (.022, .008, .034), steel, .004, .002, 3)
    screws(s, 'stabilizerScrews', [(-.055 + x * .048, y + .0125, -.005) for x in (-1, 1)], .0058)
    plug(s, 'stabilizerPlug', (.015, y + .002, -.045), (-.03, .036, -.03), 'stabilizer', (.022, .012, .012), iv, violet, .0036)
    with s.node('camera', (0, .030, .128), out=[0, 0, 1]):
        case(s, (0, 0, .002), (.060, .046, .044), ink, .010, .005, 5)
        with s.at((0, 0, .024)):
            s.cyl((0, 0, .004), .018, .012, al, segs=28)
            s.cyl((0, 0, .010), .0145, .006, ink, segs=26)
            s.cyl((0, 0, .0135), .009, .002, violet, segs=20)
        for x in (-1, 1):
            case(s, (x * .037, .012, -.010), (.016, .008, .022), steel, .003, .0015, 2)
    screws(s, 'cameraScrews', [(x * .037, .0475, .118) for x in (-1, 1)], .005)
    plug(s, 'cameraPlug', (.03, y + .002, .062), (.012, .045, .10), 'camera', (.020, .011, .012), iv, brass, .003)
    with s.node('pack', (.058, y + .012, -.035)):
        cell_box(s, .108, .070, .040, petrol, iv)
    with s.node('hood', (0, .066, 0), cover=True):
        lid(s, .305, .205, .046, .006, petrol, seal, .048, .006, b=.028)
        plate(s, (.02, .049, 0), (.14, .008, .09), iv, .030, .003, 6)
        s.cyl((.02, .054, 0), .012, .005, red, 1, segs=20, cap=red)
        plate(s, (-.085, .0475, 0), (.05, .001, .05), tag, .003, .0004, 2, face=tag)
    latch(s, 'hoodLatches', [(x * .158, .078, 0, rot(0, x * 90, 0)) for x in (-1, 1)], (.04, .016, .016), brass, 58)
