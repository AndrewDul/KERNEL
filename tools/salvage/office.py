"""Korytarz serwisowy i dawny gabinet diagnostyczny. Metry gry, przód urządzeń to +Z.

Korytarz: środek układu w jego północnym końcu, bieg w +Z. Gabinet: środek układu w narożniku −X −Z.
Ściany od strony kamery (+X, +Z) są niskie, bo pełne i tak znikałyby po wejściu.
"""
from kit import *

HALL_W, HALL_L = 2.4, 28.8
ROOM_W, ROOM_D = 12.5, 12.0
TALL = 3.1


def panel(s, p, w, h, tile, trim=steel, a=FRONT, kind=0):
    """Zużyty panel ścienny: płyta, listwa i cztery śruby. Środek dołu w `p`."""
    with s.at(p, a):
        case(s, (0, h / 2, .025), (w - .02, h - .02, .05), tile, .03, .010, 3)
        if kind == 1:
            case(s, (0, h * .62, .055), (w * .7, h * .22, .02), trim, .02, .006, 3)
            for i in range(5):
                s.box((0, h * .62 + (i - 2) * h * .036, .068), (w * .6, h * .014, .01), ink, limit=1)
        elif kind == 2:
            case(s, (0, h * .5, .055), (w * .5, h * .34, .02), trim, .03, .008, 4)
            case(s, (w * .16, h * .5, .070), (.05, .14, .02), brass, .012, .004, 3, lim=1)
        for i in (-1, 1):
            for j in (.06, .94):
                s.cyl((i * w * .44, h * j, .054), .016, .010, al, 2, segs=8, limit=0)


def floor_grid(s, x0, z0, w, d, step=1.2):
    nx, nz = max(1, round(w / step)), max(1, round(d / step))
    for i in range(nx):
        for j in range(nz):
            tile = [steel, steel, seal, steel][(i * 7 + j * 5) % 4]
            plate(s, (x0 + (i + .5) * w / nx, -.03, z0 + (j + .5) * d / nz), (w / nx - .012, .06, d / nz - .012), tile, .02, .008, 2)


def lamp(s, p, length, tile, a=FRONT):
    with s.at(p, a):
        case(s, (0, 0, .03), (length + .08, .12, .06), ink, .02, .008, 3)
        case(s, (0, 0, .062), (length, .055, .02), tile, .02, .006, 3)


def rib(s, z, w):
    """Stalowe wzmocnienie: słup przy głębokiej ścianie i krótka stopa po stronie kamery."""
    case(s, (.10, TALL / 2, z), (.20, TALL, .26), steel, .03, .012, 3)
    case(s, (.21, TALL / 2, z), (.05, TALL * .96, .12), hot if round(z) % 3 == 0 else seal, .012, .005, 2)
    case(s, (w - .06, .16, z), (.12, .32, .26), steel, .03, .010, 3)


def hall(s):
    """Korytarz: przy wejściu goła skała przechodzi w panele, a kable prowadzą do gabinetu."""
    w, l = HALL_W, HALL_L
    floor_grid(s, 0, 0, w, l)
    n = 12
    for i in range(n):
        z = (i + .5) * l / n
        kind = (0, 1, 0, 2, 0, 1)[i % 6]
        panel(s, (0, 0, z), l / n - .24, 1.30, [petrol, seal, petrol][i % 3], a=RIGHT, kind=kind)
        panel(s, (-.02, 1.32, z), l / n - .24, TALL - 1.34, [seal, steel][i % 2], a=RIGHT)
        # Od strony kamery zostaje tylko niski próg.
        case(s, (w + .06, .11, z), (.14, .22, l / n - .05), steel, .03, .010, 3)
    for i in range(n + 1):
        rib(s, min(l - .13, max(.13, i * l / n)), w)
    # Korytko i trzy grube wiązki biegną przez całą długość.
    case(s, (.20, 2.30, l / 2), (.30, .05, l - .4), steel, .012, .005, 2)
    for k, (tile, r) in enumerate(((violet, .050), (ink, .042), (hot, .030))):
        s.tube([(.13 + k * .075, 2.36 + .02 * sin(j * 1.3 + k), .3 + j * (l - .6) / 14) for j in range(15)], r, tile, segs=8, curve=44)
    for i, z in enumerate(np.arange(1.6, l - .5, 4.6)):
        lamp(s, (.30, 1.95, z), .9, [sun, hot, sun, sun, hot, sun, sun][i % 7], RIGHT)
    # Wytarta strzałka na podłodze prowadzi do gabinetu.
    for z in (3.4, 11.0, 19.0, 25.4):
        for side in (-1, 1):
            with s.at((w * .56 + side * .13, .002, z), (0, side * -38, 0)):
                plate(s, (0, 0, 0), (.11, .006, .46), sun, .02, .002, 2)
    # Próg: podłoga pod wyciętą ścianą jaskini, świecąca listwa i strzałka jeszcze przed wejściem.
    plate(s, (w * .52, .004, -.10), (w - .44, .012, .34), seal, .008, .003, 2)
    plate(s, (w * .52, .014, -.18), (w - .60, .010, .06), sun, .006, .002, 2)
    for z in (-.62, -1.02):
        for side in (-1, 1):
            with s.at((w * .52 + side * .13, .006, z), (0, side * -38, 0)):
                plate(s, (0, 0, 0), (.11, .008, .46), sun, .02, .002, 2)
    # Drobny gruz tylko przy ścianach, żeby środek został wolny.
    for i in range(26):
        z = s.r.uniform(.4, l - .4)
        x = s.r.choice([s.r.uniform(.26, .40), s.r.uniform(w - .26, w - .12)])
        with s.at((x, .03, z), (0, s.r.uniform(0, 180), 0)):
            case(s, (0, 0, 0), (s.r.uniform(.05, .14), .05, s.r.uniform(.05, .12)), s.r.choice([seal, pcb, steel, ink]), .008, .004, 2, lim=1)


def hall_roof(s):
    w, l = HALL_W, HALL_L
    n = 12
    for i in range(n):
        z = (i + .5) * l / n
        plate(s, (w / 2 + .1, TALL + .08, z), (w + .7, .16, l / n - .03), [seal, steel, ink][i % 3], .04, .02, 3)
        if i % 3 == 1:
            grille(s, (w / 2, TALL + .165, z), 1.1, .9, 6, UP)
    case(s, (w + .16, TALL / 2 + .1, l / 2), (.14, TALL - .2, l), steel, .03, .012, 2)
    for i in range(14):
        z = s.r.uniform(.5, l - .5)
        with s.at((s.r.uniform(.1, w), TALL + .20, z), (0, s.r.uniform(0, 180), 0)):
            case(s, (0, 0, 0), (s.r.uniform(.3, .8), .16, s.r.uniform(.2, .6)), s.r.choice([seal, steel, ink]), .03, .012, 2)


def room(s):
    """Gabinet: podłoga, dwie pełne ściany w głębi, niskie progi od strony kamery i oznaczenia."""
    w, d = ROOM_W, ROOM_D
    floor_grid(s, 0, 0, w, d, 1.5)
    plate(s, (6.6, .012, 6.0), (4.4, .024, 4.4), petrol, .30, .008, 5)
    plate(s, (6.6, .026, 6.0), (4.0, .010, 4.0), rubber, .26, .003, 5)
    n = 8
    for i in range(n):
        z = (i + .5) * d / n
        panel(s, (0, 0, z), d / n - .04, 1.15, petrol, a=RIGHT, kind=(0, 2, 0, 1)[i % 4])
        panel(s, (-.02, 1.17, z), d / n - .04, TALL - 1.19, iv if i % 4 else seal, a=RIGHT)
    m = 7
    span = w - HALL_W - .1
    for i in range(m):
        x = HALL_W + .1 + (i + .5) * span / m
        panel(s, (x, 0, 0), span / m - .04, 1.15, petrol, kind=(1, 0, 0, 2)[i % 4])
        panel(s, (x, 1.17, -.02), span / m - .04, TALL - 1.19, iv if i % 3 else seal)
    case(s, (.08, 1.16, d / 2), (.12, .07, d), brass, .015, .006, 2)
    case(s, (HALL_W + .1 + span / 2, 1.16, .08), (span, .07, .12), brass, .015, .006, 2)
    # Futryna wejścia z korytarza.
    case(s, (HALL_W + .06, TALL / 2, .0), (.20, TALL, .34), steel, .03, .012, 3)
    case(s, (.10, TALL / 2, .0), (.20, TALL, .34), steel, .03, .012, 3)
    for x, z, a, b in ((w + .06, d / 2, .14, d), (w / 2, d + .06, w, .14)):
        case(s, (x, .11, z), (a, .22, b), steel, .03, .010, 3)
    # Kable z korytka schodzą za konsolę.
    for k, tile in enumerate((violet, ink, hot)):
        harness(s, [(.14 + k * .08, 2.36, -.3), (.6 + k * .05, 2.40, .12), (2.9, 2.44 - k * .07, .14), (4.4 + k * .2, 1.9, .13), (4.9 + k * .22, .6, .16)], .046 - k * .006, tile, 40, 9)
    lamp(s, (8.9, 2.55, .06), 1.5, sun)
    lamp(s, (.06, 2.55, 8.6), 1.5, sun, RIGHT)
    # Uszkodzona dokumentacja: puste karty z przetartymi wierszami.
    for i, (x, y) in enumerate(((8.6, 1.75), (9.0, 1.62), (9.5, 1.80))):
        with s.at((x, y, .045), (0, 0, (-4, 5, -2)[i])):
            case(s, (0, 0, 0), (.26, .34, .006), linen, .01, .002, 2)
            for j in range(4):
                s.box((-.01 * j, .10 - j * .06, .004), (.18 - .03 * j, .012, .002), seal, limit=1)


def room_roof(s):
    w, d = ROOM_W, ROOM_D
    for i in range(6):
        for j in range(6):
            plate(s, ((i + .5) * w / 6, TALL + .10, (j + .5) * d / 6), (w / 6 - .03, .20, d / 6 - .03), [seal, steel, ink, seal][(i * 3 + j) % 4], .05, .02, 3)
    case(s, (w + .14, TALL / 2, d / 2), (.14, TALL, d + .2), steel, .03, .012, 2)
    case(s, (w / 2, TALL / 2, d + .14), (w + .2, TALL, .14), steel, .03, .012, 2)
    for _ in range(26):
        with s.at((s.r.uniform(.4, w - .4), TALL + .30, s.r.uniform(.4, d - .4)), (0, s.r.uniform(0, 180), 0)):
            case(s, (0, 0, 0), (s.r.uniform(.4, 1.3), .22, s.r.uniform(.3, .9)), s.r.choice([seal, pcb, ink, petrol, steel]), .04, .015, 2)


def chair(s):
    """Fotel diagnostyczny na miarę Pixa: siedzisko 0,55 m nad podłogą, szeroki zagłówek i miejsce na ogon."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .03), .52, .06, steel, segs=48)
        s.cyl((0, 0, .075), .42, .04, ink, segs=48)
        s.cyl((0, 0, .20), .13, .24, al, segs=32)
        s.cyl((0, 0, .31), .20, .05, steel, segs=32)
    case(s, (0, .37, .02), (.60, .08, .62), steel, .05, .02, 5)
    for x in (-1, 1):
        case(s, (x * .30, .36, .02), (.05, .07, .66), brass, .015, .006, 3)
        s.cyl((x * .22, .29, -.14), .030, .22, petrol, 2, segs=20)
    # Siedzisko z trzech poduszek.
    for i, x in enumerate((-.20, 0, .20)):
        plate(s, (x, .47, .06), (.19, .13, .60), violet if i == 1 else plum, .05, .035, 6)
    plate(s, (0, .455, .35), (.58, .12, .10), plum, .04, .03, 5)
    # Oparcie z przerwą w dole na przewód Pixa.
    with s.at((0, .50, -.26), (-16, 0, 0)):
        case(s, (0, .52, -.09), (.62, .80, .06), steel, .10, .02, 6)
        for i in range(3):
            with s.at((0, .30 + i * .21, -.01)):
                case(s, (0, 0, 0), (.54, .185, .12), violet if i == 1 else plum, .07, .045, 6)
        for x in (-1, 1):
            case(s, (x * .31, .54, -.03), (.07, .66, .14), iv, .03, .02, 5)
            s.cyl((x * .20, .96, -.09), .018, .30, al, 1, segs=14)
        # Zagłówek w kształcie siodła: dwa boczne skrzydła obejmują szeroką głowę.
        case(s, (0, 1.17, -.10), (.70, .30, .10), steel, .10, .03, 6)
        case(s, (0, 1.17, -.045), (.60, .24, .10), plum, .09, .045, 6)
        for x in (-1, 1):
            with s.at((x * .40, 1.17, .02), (0, x * -34, 0)):
                case(s, (0, 0, 0), (.16, .24, .09), violet, .06, .04, 5)
    for x in (-1, 1):
        case(s, (x * .40, .56, -.02), (.07, .34, .09), steel, .02, .010, 4)
        case(s, (x * .40, .735, .10), (.13, .06, .50), iv, .05, .025, 5)
        case(s, (x * .40, .772, .10), (.10, .03, .44), rubber, .04, .014, 5)
        case(s, (x * .40, .79, .32), (.07, .012, .05), cyan if x > 0 else hot, .012, .004, 3)
    with s.node('footrest', (0, .36, .36), (34, 0, 0)):
        for x in (-1, 1):
            case(s, (x * .18, -.02, .16), (.04, .035, .34), al, .012, .005, 3)
        case(s, (0, .0, .34), (.54, .06, .22), rubber, .05, .02, 5)
        for i in range(4):
            case(s, (0, .034, .27 + i * .045), (.46, .010, .016), steel, .005, .003, 2)


def arm(s):
    """Ramię z czujnikiem: obrotnica na podstawie i trzy przeguby. Osie obrotu to lokalne X i Y."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .05), .24, .10, steel, segs=40)
        s.cyl((0, 0, .11), .19, .03, brass, segs=36)
        s.cyl((0, 0, .50), .085, .80, iv, segs=28)
        s.cyl((0, 0, .90), .11, .05, steel, segs=28)
    with s.node('turn', (0, .95, 0)):
        with up(s, (0, 0, 0)):
            s.cyl((0, 0, .02), .10, .08, ink, segs=28)
        s.cyl((0, .13, 0), .075, .20, steel, 0, segs=28)
        with s.node('lift', (0, .13, 0)):
            s.cyl((0, 0, 0), .058, .24, brass, 0, segs=26)
            for x in (-1, 1):
                case(s, (x * .075, .36, 0), (.035, .72, .09), iv, .018, .010, 4)
            s.cyl((0, .34, -.05), .022, .46, al, 1, segs=16)
            harness(s, [(.03, .05, .07), (.05, .30, .11), (.03, .68, .08)], .014, violet, 18, 8)
            with s.node('fold', (0, .72, 0)):
                s.cyl((0, 0, 0), .066, .22, steel, 0, segs=26)
                case(s, (0, 0, .30), (.075, .085, .56), iv, .022, .014, 5)
                case(s, (0, .046, .30), (.04, .012, .44), hot, .010, .004, 3)
                with s.node('head', (0, 0, .62)):
                    s.cyl((0, 0, 0), .050, .13, brass, 0, segs=24)
                    case(s, (0, -.02, .10), (.20, .13, .14), ink, .040, .020, 5)
                    s.cyl((0, -.02, .18), .050, .03, al, 2, segs=30)
                    s.cyl((0, -.02, .197), .040, .012, cyan, 2, segs=28, cap=teal)
                    for x in (-1, 1):
                        s.cyl((x * .074, .015, .172), .012, .012, hot, 2, segs=14)


def gantry(s):
    """Skaner: dwie szyny po bokach fotela i łuk, który jedzie wzdłuż ciała (węzeł `bar`)."""
    for x in (-1, 1):
        case(s, (x * .92, .07, .10), (.12, .14, 2.10), steel, .03, .012, 4)
        case(s, (x * .92, .150, .10), (.05, .03, 2.00), al, .010, .004, 3)
    with s.node('bar', (0, .16, -.80)):
        for x in (-1, 1):
            case(s, (x * .92, .06, 0), (.15, .12, .20), ink, .03, .012, 4)
            case(s, (x * .92, 1.12, 0), (.08, 2.04, .11), iv, .03, .014, 5)
            case(s, (x * .872, 1.10, .0), (.016, 1.80, .035), cyan, .006, .003, 3)
        case(s, (0, 2.18, 0), (1.92, .12, .13), iv, .05, .018, 5)
        case(s, (0, 2.112, 0), (1.62, .016, .040), cyan, .006, .003, 3)


def desk(s):
    """Konsola: szeroka podstawa z pochyłym blatem na panel serwisowy, klawiatura obok i wsporniki ekranów."""
    w = 3.2
    # Pod panelem podstawa jest niższa, żeby nic nie wystawało przez jego wnętrze.
    case(s, (.77, .28, -.05), (w - 1.54, .56, .62), petrol, .05, .018, 4)
    case(s, (-.80, .13, -.05), (1.60, .26, .62), petrol, .04, .014, 4)
    case(s, (0, .05, .0), (w + .06, .10, .74), steel, .04, .012, 4)
    # Lewa, pochyła część: tu leży model `terminal`.
    with s.at((-.72, .58, .02), (-62, 0, 0)):
        case(s, (0, 0, -.225), (1.24, .98, .10), steel, .04, .014, 4)
    case(s, (-.72, .33, -.20), (1.22, .18, .28), steel, .03, .010, 3)
    # Prawa część z klawiaturą i pokrętłami.
    with s.at((.86, .64, .06), (-72, 0, 0)):
        case(s, (0, 0, 0), (1.34, .56, .08), iv, .05, .018, 5)
        case(s, (-.18, -.06, .046), (.80, .28, .02), ink, .02, .006, 3)
        for i in range(12):
            for j in range(4):
                case(s, (-.18 + (i - 5.5) * .062, -.06 + (j - 1.5) * .060, .062), (.050, .048, .022), bone if (i + j) % 7 else hot, .008, .005, 2, lim=1)
        for i in range(3):
            s.cyl((.40 + (i % 2) * .12, .10 - i * .11, .052), .034, .03, brass, 2, segs=22)
            s.box((.40 + (i % 2) * .12, .10 - i * .11 + .014, .069), (.006, .024, .003), ink)
    for x in (-1, 1):
        case(s, (x * (w / 2 - .07), .46, -.02), (.12, .92, .64), iv, .04, .016, 4)
    case(s, (.55, 1.05, -.24), (.16, 1.0, .10), steel, .03, .010, 4)


def monitor(w, h, stand=False):
    """Ekran w grubej ramie. Obraz to osobna płaszczyzna, którą dokłada gra: środek w (0, 0, 0.062)."""
    def build(s):
        case(s, (0, 0, 0), (w + .16, h + .16, .10), iv, .05, .020, 5)
        case(s, (0, 0, .046), (w + .06, h + .06, .02), ink, .03, .006, 4)
        case(s, (0, 0, -.08), (w * .6, h * .6, .10), steel, .05, .02, 4)
        grille(s, (0, 0, -.133), w * .5, h * .4, 5, BACK)
        for i in range(3):
            s.cyl((w / 2 - .02 - i * .05, -h / 2 - .045, .052), .010, .010, [green, sun, seal][i], 2, segs=12)
        if stand:
            s.cyl((0, 0, -.16), .045, .10, steel, 2, segs=20)
            case(s, (0, -.02, -.24), (.09, .09, .12), brass, .02, .008, 3)
            s.tube([(0, -.02, -.26), (.0, -.10, -.42), (0, -.18, -.60)], .035, steel, segs=14, curve=14)
    return build


def rack(s):
    """Szafa elektroniki z trzema kasetami i pękiem przewodów."""
    case(s, (0, 1.05, 0), (1.0, 2.10, .62), petrol, .04, .016, 4)
    case(s, (0, 1.05, .30), (.88, 1.96, .04), ink, .03, .008, 3)
    for i in range(6):
        y = .30 + i * .30
        case(s, (0, y, .325), (.80, .25, .03), [steel, seal, steel][i % 3], .02, .006, 3)
        for j in range(5):
            s.cyl((-.32 + j * .055, y + .05, .343), .012, .008, [green, sun, red, seal, seal][(i + j) % 5], 2, segs=10, limit=1)
        for j in range(3):
            case(s, (.18 + j * .09, y, .345), (.06, .12, .02), ink, .008, .004, 2, lim=1)
    for k, tile in enumerate((violet, red, teal)):
        harness(s, [(.38, 1.75 - k * .1, .34), (.46, 1.5 - k * .2, .44), (.38, .9 - k * .2, .35)], .020, tile, 18, 8)


def drawers(s):
    """Szafka z szufladami, a na niej tacka i lampka dokumentów."""
    case(s, (0, .44, 0), (1.3, .88, .60), iv, .05, .018, 5)
    for i in range(2):
        for j in range(3):
            with s.at(((i - .5) * .62, .17 + j * .27, .305)):
                case(s, (0, 0, 0), (.57, .235, .03), petrol, .03, .010, 4)
                case(s, (0, .03, .028), (.20, .030, .03), brass, .012, .006, 3)
    plate(s, (0, .90, 0), (1.36, .05, .66), steel, .04, .014, 4)
    rim(s, .52, .34, .035, .008, al, steel, .03, .008, y=.925)
    for x, t in ((-.12, red), (.02, teal), (.12, sun)):
        s.cyl((x, .955, .02), .016, .22, t, 2, segs=14)


def surgery_lamp(s):
    """Lampa zabiegowa na dwuczęściowym ramieniu ze ściany."""
    s.tube([(0, 0, 0), (0, .06, .7), (.10, .02, 1.5)], .035, iv, segs=14, curve=20)
    s.cyl((0, 0, 0), .10, .06, steel, 2, segs=24)
    s.cyl((.10, .02, 1.5), .06, .16, brass, 1, segs=22)
    with s.at((.10, -.10, 1.5), DOWN):
        s.cyl((0, 0, 0), .36, .09, iv, segs=48)
        s.cyl((0, 0, .05), .31, .03, ink, segs=46)
        for i in range(6):
            q = i * pi / 3
            s.cyl((.19 * cos(q), .19 * sin(q), .067), .060, .012, sun, segs=24)
        s.cyl((0, 0, .067), .065, .012, sun, segs=24)


ITEMS = {'wingHall': hall, 'wingHallRoof': hall_roof, 'wingRoom': room, 'wingRoomRoof': room_roof, 'scanChair': chair, 'scanArm': arm, 'scanGantry': gantry, 'officeDesk': desk,
         'officeScreen': monitor(1.70, 1.00), 'officeScreenSmall': monitor(.82, .60, True), 'officeRack': rack, 'officeDrawers': drawers, 'officeLamp': surgery_lamp}
