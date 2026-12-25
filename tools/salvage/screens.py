"""Telewizor, monitor, laptop i telefon. Wszystkie leżą ekranem do stołu, więc wnętrze otwiera się do góry."""
from kit import *


def bezel(s, w, d, h, tile, inner, r=.022, wide=.022):
    """Rama ekranu: skrzynka bez dna, przez którą widać matrycę."""
    rim(s, w, d, h, .008, tile, inner, r, .0045)
    plate(s, (0, .0052, 0), (w - .02, .0015, d - .02), ink, r * .6, .0006, 3)


def screen_face(s, w, d, wide=.020):
    """Przód ekranu od strony stołu: czarna szyba z odblaskiem, ramka i dioda."""
    with s.at((0, 0, 0), DOWN):
        case(s, (0, .006, .0012), (w - wide * 2, d - wide * 2 - .012, .003), ink, .008, .0012, 4)
        case(s, (0, .006, .0030), (w - wide * 2 - .012, d - wide * 2 - .024, .0012), seal, .006, .0004, 3)
        for i, (x, k) in enumerate(((-.26, .05), (-.17, .02))):
            a, b = x * w, d * .36
            s.quad([(a - .05, -b, .0042), (a - .05 + k, -b, .0042), (a + .07 + k, b, .0042), (a + .07, b, .0042)], petrol, limit=1)
        s.cyl((w * .44, -d / 2 + .016, .002), .0045, .004, red, segs=12)
        case(s, (0, -d / 2 + .014, .002), (.09, .010, .003), brass, .003, .001, 2, lim=1)


def panel_glass(s, w, d, tile=ink):
    """Matryca: szyba w cienkiej ramce, tasiemki i pasek elektroniki na brzegu."""
    plate(s, (0, .003, 0), (w, .005, d), al, .006, .0014, 3)
    plate(s, (0, .0058, 0), (w * .985, .0012, d * .97), [seal, tile][0], .004, .0005, 2)
    plate(s, (0, .0072, -d / 2 + .016), (w * .9, .003, .02), pcb, .002, .0008, 2)
    n = [8, 5][s.l]
    for i in range(n):
        x = ((i + .5) / n - .5) * w * .84
        plate(s, (x, .0092, -d / 2 + .016), (w * .035, .0025, .011), ink, .001, .0006, 1, lim=1)
        plate(s, (x, .0072, -d / 2 + .036), (w * .05, .0008, .022), brass, .001, .0003, 1, lim=1)
    # Świecąca strona patrzy w stół. Widać ją, gdy Pix odwraca matrycę w dłoniach.
    with s.at((0, .0002, 0), DOWN):
        case(s, (0, 0, .0004), (w * .97, d * .93, .0012), ink, .004, .0004, 2)
        for i in range(3):
            s.quad([(-w * .3 + i * w * .17, -d * .3, .0014), (-w * .22 + i * w * .17, -d * .3, .0014), (-w * .05 + i * w * .17, d * .3, .0014), (-w * .13 + i * w * .17, d * .3, .0014)], petrol, limit=1)


def light_strips(s, w, d, rows):
    """Podświetlenie: biały rozpraszacz i listwy z małymi lampami."""
    plate(s, (0, .002, 0), (w, .003, d), iv, .006, .0008, 3)
    for j in range(rows):
        z = ((j + .5) / rows - .5) * d * .84
        plate(s, (0, .0048, z), (w * .93, .003, d * .09), steel, .003, .0008, 2)
        n = [11, 7][s.l]
        for i in range(n):
            x = ((i + .5) / n - .5) * w * .88
            with up(s, (x, .0064, z)):
                s.cyl((0, 0, 0), .0095, .003, sun, segs=12, cap=sun)
                s.cyl((0, 0, .0022), .0042, .0024, iv, segs=8, limit=0)
    for x in (-1, 1):
        case(s, (x * w * .475, .005, 0), (.014, .006, d * .86), brass, .003, .0014, 2)


def control_board(s, w=.20, d=.13):
    board(s, (0, .005, 0), (w, .005, d))
    chip_block(s, (-w * .16, .0075, .004), (.052, .052, .011), ink, 9, tag)
    plate(s, (-w * .16, .0215, .004), (.04, .010, .04), al, .003, .001, 2)
    for i in range(6):
        s.box((-w * .16 + (i - 2.5) * .0068, .028, .004), (.0025, .010, .038), al, limit=1)
    chip_block(s, (w * .16, .0075, -d * .22), (.034, .022, .007), ink, 6)
    chip_block(s, (w * .16, .0075, d * .04), (.034, .022, .007), ink, 6)
    for i in range(4):
        capacitor(s, (w * .38, .0075, (i - 1.5) * .02), .0052, .012, [petrol, hot][i % 2])
    for i in range(3):
        case(s, (-w * .42, .014, (i - 1) * .034), (.022, .014, .026), [al, ink, brass][i], .002, .001, 2)


def power_board(s, w=.19, d=.15):
    board(s, (0, .005, 0), (w, .005, d), olive)
    coil(s, (-w * .24, .0075, d * .14), .022, .026, turns=5)
    case(s, (-w * .24, .036, d * .14), (.036, .006, .036), ink, .004, .002, 3)
    for x, z, r in ((.02, -.03, .014), (.055, -.03, .014), (.055, .012, .011)):
        capacitor(s, (x, .0075, z), r, .034, violet)
    for i in range(5):
        s.box((.004 + (i - 2) * .007, .028, .045), (.0026, .04, .036), al)
    s.box((.004, .024, .045), (.034, .03, .004), al)
    case(s, (-w * .33, .012, -d * .30), (.034, .012, .012), red, .003, .001, 2)


def tv(s):
    """Telewizor. +Z to dolny brzeg z podstawą, bliżej Pixa."""
    w, d, h = 1.04, .60, .085
    bezel(s, w, d, h - .026, steel, seal)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (x * .487, .030, z * .268)):
                s.cyl((0, 0, 0), .009, .05, brass, segs=12)
    screen_face(s, w, d)
    with s.node('matrix', (0, .0062, 0)):
        panel_glass(s, .95, .51)
    with s.node('light', (0, .017, 0)):
        light_strips(s, .945, .505, 4)
    latch(s, 'frameLatches', [(x * .484, .020, z * .13, rot(*UP) @ rot(0, 0, x * 90)) for x in (-1, 1) for z in (-1, 1)], (.034, .010, .022), brass, 55)
    y = .0265
    with s.node('control', (.24, y, .02)):
        control_board(s)
    screws(s, 'controlScrews', [(.24 + x * .084, y + .0095, .02 - x * .049) for x in (-1, 1)], .0066)
    with s.node('power', (-.25, y, .02)):
        power_board(s)
    screws(s, 'powerScrews', [(-.25 + x * .079, y + .0095, .02 - x * .059) for x in (-1, 1)], .0066)
    # Wiązka spięta na środku, z trzema wtyczkami.
    with s.node('wires', (0, y + .004, .0)):
        for i, tile in enumerate((red, teal, sun, violet)):
            harness(s, [(-.055, 0, (i - 1.5) * .009 + .01), (0, .006, (i - 1.5) * .008), (.055, 0, (1.5 - i) * .009 - .01)], .0045, tile, 16, 7)
        for x in (-.03, .03):
            case(s, (x, .003, 0), (.010, .018, .046), ink, .004, .002, 3)
    hub = (0, y + .012, 0)
    plug(s, 'powerWire', (-.175, y + .0075, .062), (-.05, y + .008, .012), 'wires', (.040, .016, .018), iv, red, .0055, on='power')
    plug(s, 'panelWire', (.155, y + .0075, -.025), (.05, y + .008, -.012), 'wires', (.044, .014, .016), ink, teal, .0052, on='control')
    plug(s, 'lightWire', (-.30, .021, -.17), (-.045, y + .008, -.014), 'wires', (.032, .014, .016), iv, sun, .0046, on='light')
    _ = hub
    with s.node('back', (0, h - .028, 0), cover=True):
        lid(s, w + .004, d + .002, .024, .006, petrol, steel, .024, .006)
        plate(s, (0, .034, .02), (.62, .030, .34), petrol, .05, .014, 6)
        grille(s, (0, .0505, -.06), .44, .12, 8, UP)
        plate(s, (.0, .050, .105), (.16, .002, .075), warn, .005, .0006, 2, face=warn)
        for i in range(4):
            case(s, (-.2 + i * .035, .047, .165), (.022, .012, .010), [al, ink, brass, ink][i], .002, .001, 2)
        for x in (-1, 1):
            grille(s, (x * .41, .0252, .18), .12, .05, 5, UP)
            case(s, (x * .40, .028, -.17), (.09, .012, .03), steel, .006, .003, 4)
        case(s, (0, .030, .245), (.30, .020, .07), steel, .010, .005, 4)
    screws(s, 'backScrews', [(x * .475, h + .001, z * .255) for x in (-1, 1) for z in (-1, 1)], .0098)
    with s.node('stand', (0, h + .012, .275), out=[0, 0, 1]):
        case(s, (0, -.004, -.02), (.20, .018, .075), brass, .010, .005, 4)
        case(s, (0, -.008, .055), (.085, .026, .11), steel, .010, .006, 4)
        case(s, (0, -.024, .125), (.46, .21, .024), steel, .03, .008, 7)
        case(s, (0, -.024, .114), (.42, .17, .008), rubber, .024, .003, 5)
        case(s, (0, -.024, .1385), (.10, .03, .003), tag, .004, .001, 2, tag, lim=1)
    nuts(s, 'standBolts', [(x * .07, h + .018, .252) for x in (-1, 1)], .0135)


def monitor(s):
    """Monitor: mniejszy, kanciasty, z jedną płytką."""
    w, d, h = .68, .46, .10
    bezel(s, w, d, h - .034, bone, steel, .016)
    for x in (-1, 1):
        for z in (-1, 1):
            with up(s, (x * .316, .030, z * .206)):
                s.cyl((0, 0, 0), .0085, .05, brass, segs=12)
    screen_face(s, w, d, .030)
    with s.node('matrix', (0, .0062, 0)):
        panel_glass(s, .60, .39)
    with s.node('light', (0, .017, 0)):
        light_strips(s, .595, .385, 3)
    latch(s, 'frameLatches', [(x * .311, .020, 0, rot(*UP) @ rot(0, 0, x * 90)) for x in (-1, 1)], (.05, .010, .022), brass, 55)
    y = .0265
    with s.node('board', (.04, y, .0)):
        control_board(s, .24, .16)
        coil(s, (.03, .0075, .055), .015, .02, tile=hot)
    screws(s, 'boardScrews', [(.04 + x * .104, y + .0095, -x * .064) for x in (-1, 1)], .0064)
    plug(s, 'panelWire', (-.055, y + .0075, -.056), (-.13, .018, -.17), 'matrix', (.040, .014, .015), ink, teal, .005, on='board')
    plug(s, 'lightWire', (-.055, y + .0075, .056), (-.24, .024, .13), 'light', (.028, .014, .015), iv, sun, .0044, on='board')
    with s.node('back', (0, h - .036, 0), cover=True):
        lid(s, w + .004, d + .002, .024, .006, bone, steel, .018, .006)
        s_ = .30
        plate(s, (0, .042, 0), (.40, .045, s_), bone, .04, .018, 6)
        grille(s, (0, .0655, -.04), .26, .11, 7, UP)
        plate(s, (0, .0652, .085), (.12, .0016, .04), label, .004, .0005, 2, face=label)
        for x in (-1, 1):
            grille(s, (x * .27, .0252, 0), .07, .22, 9, UP)
    screws(s, 'backScrews', [(x * .305, h - .009, z * .195) for x in (-1, 1) for z in (-1, 1)], .0088)
    with s.node('stand', (0, h + .036, .10), out=[0, 0, 1], cover=True):
        case(s, (0, -.004, 0), (.12, .020, .10), petrol, .010, .005, 4)
        case(s, (0, -.010, .10), (.06, .034, .15), petrol, .012, .008, 5)
        with s.at((0, -.03, .185)):
            s.cyl((0, 0, 0), .125, .022, petrol, segs=36)
            s.cyl((0, 0, .008), .100, .014, steel, segs=36)
            s.cyl((0, 0, -.012), .118, .004, rubber, segs=36, limit=1)
    nuts(s, 'standBolts', [(x * .04, h + .043, .085) for x in (-1, 1)], .0115)


def battery_pack(s, w, d, h, cells=3, tile=ink):
    plate(s, (0, h / 2, 0), (w, h, d), tile, .006, h * .32, 3)
    for i in range(cells):
        x = ((i + .5) / cells - .5) * w * .92
        plate(s, (x, h * .98, 0), (w * .86 / cells, h * .12, d * .84), seal, .005, h * .05, 3)
    plate(s, (-w * .2, h * 1.05, d * .12), (w * .42, .0008, d * .42), warn, .003, .0003, 2, face=warn)
    plate(s, (w * .32, h * 1.05, 0), (w * .12, .0008, d * .5), sun, .003, .0003, 2)


def laptop(s):
    """Laptop rozłożony na płasko, spodem do góry. Bliżej Pixa podstawa, dalej ekran."""
    w, d = .56, .33
    z0 = .10
    with s.at((0, 0, z0)):
        rim(s, w, d, .030, .007, steel, seal, .020, .004)
        board(s, (.10, .008, -.05), (.30, .004, .19), pcb, False)
        fan_z = -.085
        with up(s, (.195, .017, fan_z)):
            s.cyl((0, 0, 0), .042, .013, ink, segs=30)
            s.cyl((0, 0, .004), .014, .010, teal, segs=18, cap=tag)
            for i in range(14):
                with s.at((0, 0, 0), (0, 0, i * 360 / 14)):
                    s.box((.027, 0, .005), (.024, .003, .008), steel, limit=1)
        s.tube([(.15, .014, fan_z - .02), (.08, .014, -.10), (.03, .014, -.06)], .0052, brass, segs=9, curve=16)
        chip_block(s, (.03, .010, -.055), (.044, .044, .006), ink, 7)
        for x in (-1, 1):
            grille(s, (x * .20, .016, -d / 2 - .001), .07, .014, 2, BACK)
    y = .010
    with s.node('battery', (-.10, .007, z0 + .085)):
        battery_pack(s, .30, .125, .016)
    plug(s, 'batteryPlug', (.085, y, z0 + .055), (.045, .018, z0 + .075), 'battery', (.030, .012, .010), iv, red, .0036)
    case(s, (.065, y + .003, z0 - .022), (.012, .007, .0), ink) if False else None
    plate(s, (.17, y + .003, z0 + .036), (.120, .006, .010), ink, .002, .001, 2)
    with s.node('memory', (.17, y + .003, z0 + .001)):
        plate(s, (0, .002, 0), (.108, .003, .056), pcb, .002, .0008, 2)
        for i in range(4):
            plate(s, ((i - 1.5) * .026, .0047, -.004), (.020, .003, .030), ink, .0015, .0008, 2)
        for i in range(16):
            plate(s, ((i - 7.5) * .0063, .0036, .025), (.004, .0006, .006), gold, .0004, .0002, 1, lim=0)
    latch(s, 'memoryClips', [(.17 + x * .058, y + .004, z0 - .006, rot(*UP) @ rot(0, 0, x * -90)) for x in (-1, 1)], (.028, .007, .012), al, -50)
    with s.node('disk', (.185, .007, z0 + .096)):
        plate(s, (0, .005, 0), (.15, .009, .085), al, .005, .002, 3)
        plate(s, (-.01, .0100, 0), (.10, .001, .060), label, .003, .0003, 2, face=label)
        plate(s, (.062, .0100, 0), (.012, .001, .06), cyan, .002, .0003, 1, lim=1)
        for i in range(10):
            s.box((-.0765, .005, (i - 4.5) * .0055), (.002, .003, .003), gold, limit=0)
    screws(s, 'diskScrew', [(.250, .019, z0 + .130)], .0055)
    # Podpórka śruby dysku.
    with s.node('bottom', (0, .030, z0), cover=True):
        plate(s, (0, .002, 0), (w - .004, .006, d - .004), teal, .020, .0022, 6)
        for x in (-1, 1):
            for z in (-1, 1):
                plate(s, (x * .22, .0065, z * .105), (.07, .005, .016), rubber, .007, .002, 4)
        grille(s, (.18, .0056, -.06), .12, .08, 7, UP)
        plate(s, (-.12, .0056, .02), (.14, .001, .07), tag, .004, .0004, 2, face=tag)
    screws(s, 'bottomScrews', [(x * .255, .0358, z0 + z * .142) for x in (-1, 1) for z in (-1, 1)], .0066)
    # Ekran za zawiasami, plecami do góry.
    z1 = -.265
    with s.node('display', (0, 0, z1)):
        dz = .325
        rim(s, w - .01, dz, .016, .006, steel, ink, .018, .004)
        plate(s, (0, .006, 0), (w - .035, .004, dz - .03), seal, .006, .001, 3)
        for i in range(7):
            plate(s, ((i - 3) * .07, .0085, .13), (.05, .002, .018), pcb, .001, .0005, 1, lim=1)
        with s.at((0, .0005, 0), DOWN):
            case(s, (0, 0, .001), (w - .05, dz - .05, .002), ink, .006, .0006, 3)
        for x in (-1, 1):
            case(s, (x * .20, .010, dz / 2 + .004), (.055, .014, .03), brass, .005, .003, 3)
            s.cyl((x * .20, .013, dz / 2 + .022), .009, .07, steel, 0, segs=16)
    screws(s, 'hingeScrews', [(x * .20, .0195, z1 + .163) for x in (-1, 1)], .0066)
    plug(s, 'displayCable', (-.03, y, z0 - .13), (-.05, .012, z1 + .12), 'display', (.044, .010, .008), ink, brass, .0042)
    with s.node('camera', (0, .009, z1 - .135)):
        plate(s, (0, .002, 0), (.07, .003, .016), pcb, .002, .0006, 2)
        case(s, (.0, .0065, 0), (.018, .008, .014), ink, .003, .0015, 3)
        with s.at((0, .0025, 0), DOWN):
            s.cyl((0, 0, .003), .006, .004, violet, segs=16)
        s.cyl((.024, .0042, 0), .0022, .002, green, 1, segs=8)
    plug(s, 'cameraPlug', (.075, .009, z1 - .125), (.03, .012, z1 - .13), 'camera', (.020, .009, .006), iv, brass, .003, on='display')
    with s.node('lid', (0, .016, z1), cover=True):
        plate(s, (0, .002, 0), (w - .014, .005, .321), teal, .018, .002, 6)
        with up(s, (0, .0048, 0)):
            s.cyl((0, 0, 0), .036, .002, brass, segs=30, cap=tag)
            s.cyl((0, 0, -.0004), .041, .002, steel, segs=30)
        for x in (-1, 1):
            plate(s, (x * .235, .0048, 0), (.010, .0014, .26), brass, .004, .0005, 3, lim=1)
    latch(s, 'lidLatches', [(x * .15, .019, z1 - .160) for x in (-1, 1)], (.05, .010, .012), brass, -58)


def phone(s):
    """Telefon plecami do góry. Jest powiększony, żeby Pix mógł nim pracować grubymi palcami."""
    w, d = .19, .36
    rim(s, w, d, .026, .006, violet, steel, .034, .005)
    for z in (.03, .075):
        case(s, (w / 2 + .001, .014, -z), (.005, .008, .03), brass, .002, .001, 2)
    board(s, (.0, .007, -.105), (.165, .003, .11), pcb, False)
    y = .0085
    chip_block(s, (.035, y, -.12), (.034, .034, .005), ink, 6)
    chip_block(s, (.052, y, -.078), (.022, .016, .004), ink, 4)
    with s.node('camera', (-.05, y, -.135)):
        plate(s, (0, .003, 0), (.046, .005, .046), ink, .008, .0015, 4)
        with up(s, (0, .0075, 0)):
            s.cyl((0, 0, 0), .017, .007, al, segs=26)
            s.cyl((0, 0, .003), .0125, .004, ink, segs=24)
            s.cyl((0, 0, .0045), .0085, .002, violet, segs=20)
            s.cyl((.003, .003, .0056), .0022, .0008, iv, segs=8, limit=0)
        plate(s, (.0, .0022, .036), (.016, .0012, .03), brass, .002, .0004, 1)
    plug(s, 'cameraPlug', (-.018, y, -.088), (-.046, .012, -.105), 'camera', (.022, .010, .006), ink, brass, .0026)
    with s.node('battery', (.0, .0055, .035)):
        battery_pack(s, .135, .155, .011, 1)
    plug(s, 'batteryPlug', (.024, y, -.064), (.03, .015, -.038), 'battery', (.022, .010, .006), iv, red, .0028)
    with s.node('shield', (.03, y + .002, -.095), cover=True):
        lid(s, .10, .085, .009, .0015, al, steel, .006, .0015, b=.0015)
        plate(s, (.0, .0095, -.01), (.05, .0008, .03), tag, .002, .0002, 1, face=tag)
    screws(s, 'shieldScrews', [(.03 + x * .043, y + .012, -.095 + x * .036) for x in (-1, 1)], .0046)
    with s.node('speaker', (.032, .0055, .143)):
        plate(s, (0, .005, 0), (.07, .009, .034), ink, .006, .002, 4)
        plate(s, (.0, .0098, 0), (.052, .001, .020), grid, .004, .0003, 2, face=grid)
        plate(s, (-.029, .0098, 0), (.006, .001, .016), gold, .001, .0002, 1, lim=1)
    screws(s, 'speakerScrews', [(.032 + x * .031, .0165, .143 + x * .012) for x in (-1, 1)], .0044)
    with s.node('mic', (-.05, .0055, .145)):
        plate(s, (0, .002, 0), (.036, .003, .026), pcb, .003, .0006, 2)
        with up(s, (0, .0055, 0)):
            s.cyl((0, 0, 0), .0085, .006, al, segs=20)
            s.cyl((0, 0, .0032), .0022, .0008, ink, segs=10)
    blobs(s, 'micSolder', [(-.05 + x * .013, .0085, .145 + z * .008) for x in (-1, 1) for z in (-1, 1)], .0032)
    with s.node('back', (0, .024, 0), cover=True):
        plate(s, (0, .003, 0), (w - .002, .006, d - .002), violet, .034, .0026, 8)
        with up(s, (-.05, .0062, -.135)):
            s.cyl((0, 0, 0), .022, .004, brass, segs=28)
            s.cyl((0, 0, .0012), .0185, .003, ink, segs=28)
        s.cyl((-.018, .0062, -.135), .005, .002, sun, 1, segs=12)
        plate(s, (0, .0062, .06), (.07, .0008, .05), tag, .004, .0003, 2, face=tag)
    latch(s, 'backSeal', [(0, .030, .176)], (.06, .010, .010), brass, -55)
