"""Pakiety ogniw, akumulator Strażnika, wkład z tuszem, drobne części i urządzenia ze stałych miejsc napraw."""
from kit import *
from computer import cooler_block, ram_stick


def cell(s, r=.024, length=.12, wrap=petrol):
    """Ogniwo leżące wzdłuż Z: owinięty walec, izolator, biegun plus i minus."""
    s.cyl((0, 0, 0), r, length * .92, wrap, 2, segs=28, span=(0, .7))
    s.cyl((0, 0, length * .27), r * 1.012, length * .10, sun, 2, segs=28)
    s.cyl((0, 0, -length * .30), r * 1.012, length * .05, iv, 2, segs=28)
    for z in (-1, 1):
        s.cyl((0, 0, z * length * .462), r * .95, length * .02, ink, 2, segs=26)
        s.cyl((0, 0, z * length * .476), r * .80, length * .018, al, 2, segs=26)
    s.cyl((0, 0, length * .498), r * .36, length * .034, al, 2, segs=18)


def spring(s, p, r, side):
    """Styk ze sprężystej blaszki na ścianie gniazda."""
    x, y, z = p
    case(s, (x, y, z), (r * 1.3, r * 1.5, .004), brass, .004, .001, 2)
    s.cyl((x, y, z - side * .005), r * .42, .008, brass, 2, segs=12)


def pack(count, columns, shell, trim, wrap, manager=False, guard=False, name_plate=tag, r=.024, length=.12, deep_wall=.016):
    """Pakiet: skrzynka z gniazdami, pokrywa na zawiasie z tyłu i dwa zatrzaski z przodu."""
    rows = (count + columns - 1) // columns
    pitch_x, pitch_z = r * 2.45, length * 1.26
    extra = .105 if manager else 0
    w = columns * pitch_x + 2 * deep_wall + .022 + extra
    d = rows * pitch_z + 2 * deep_wall + .012 + (.085 if guard else 0)
    h = r * 2 + .034
    left = -extra / 2
    back = -(.085 / 2 if guard else 0)

    def build(s):
        rim(s, w, d, h, .010, shell, seal, .020, .010, b=.004)
        floor = .013
        # Koryto z żebrami między ogniwami i stykami na końcach.
        for row in range(rows):
            z = back + ((rows - 1) / 2 - row) * pitch_z
            for i in range(columns + 1):
                case(s, (left + (i - columns / 2) * pitch_x, floor + r * .55, z), (.005, r * 1.1, length * .86), ink, .002, .001, 2)
            for i in range(columns):
                x = left + (i - (columns - 1) / 2) * pitch_x
                for side in (-1, 1):
                    spring(s, (x, floor + r, z + side * (length * .5 + .010)), r, side)
        for i in range(count):
            row, column = divmod(i, columns)
            x = left + (column - (columns - 1) / 2) * pitch_x
            z = back + ((rows - 1) / 2 - row) * pitch_z
            with s.node(f'cell{i + 1}', (x, floor + r, z), (0, 180 * (i % 2), 0), out=[0, 1, 0]):
                cell(s, r, length, wrap)
        if manager:
            x = w / 2 - .064
            mz = back + (.0 if not guard else -.02)
            with s.node('bms', (x, floor + .002, mz)):
                board(s, (0, .004, 0), (.086, .005, min(d - .06, .17)), pcb)
                chip_block(s, (.010, .0065, -.030), (.034, .030, .008), ink, 6, tag)
                coil(s, (-.018, .0065, .028), .011, .018, turns=5)
                for i in range(3):
                    capacitor(s, (.012 + i * .014, .0065, .038), .0055, .016, petrol)
                for i in range(4):
                    case(s, (-.026, .0095, -.050 + i * .012), (.014, .006, .007), gold, .001, .0006, 1)
            plug(s, 'bmsPlug', (x - .012, floor + .0085, mz - min(d - .06, .17) * .34), (left + columns * pitch_x / 2 - .004, floor + r * 1.2, mz - .05), 'bms', (.034, .013, .014), iv, red, .0042, on='bms')
        if guard:
            z = d / 2 - .052
            for i, (name, tile) in enumerate((('wireA', red), ('wireB', teal))):
                x = left + (-.030 if i == 0 else .045)
                with s.node(name, (x, floor + .010, z - .006)):
                    for k in (-1, 0, 1):
                        harness(s, [(-.055, 0, k * .009), (-.02, .012, k * .008), (.02, .004, k * .009), (.055, .008, k * .008)], .0046, [tile, tile, sun][k + 1], 16, 8)
                    case(s, (0, .008, 0), (.014, .018, .034), ink, .004, .002, 3)
                    for x2 in (-.058, .058):
                        case(s, (x2, .004, 0), (.016, .016, .032), iv, .003, .0015, 3)
            with s.node('guardPlug', (w / 2 - .075, floor + .002, z - .002)):
                case(s, (0, .024, 0), (.096, .044, .058), steel, .012, .005, 5)
                case(s, (0, .024, .034), (.078, .032, .020), brass, .008, .003, 4)
                for i in range(3):
                    s.cyl(((i - 1) * .022, .024, .046), .0072, .016, gold, 2, segs=16)
                for x in (-1, 1):
                    case(s, (x * .054, .006, 0), (.020, .010, .030), steel, .004, .002, 3)
                case(s, (0, .0475, 0), (.050, .004, .028), hot, .004, .001, 3)
            screws(s, 'plugScrews', [(w / 2 - .075 + x * .055, floor + .0145, z - .002) for x in (-1, 1)], .0058)
        with s.node('packLid', (0, h, 0), cover=True, hinge=[0, .004, -d / 2 + .004, 1, 0, 0, -108]):
            lid(s, w, d, .020, .005, shell, seal, .022, .008, b=.006)
            plate(s, (left * .6, .0215, back), (w * .52, .004, d * .44), trim, .010, .0015, 4)
            plate(s, (left * .6, .0240, back), (w * .30, .001, d * .22), name_plate, .004, .0004, 2, face=name_plate)
            for x in (-1, 1):
                case(s, (x * w * .38, .0215, 0), (.018, .008, d * .82), steel, .005, .002, 3)
                s.cyl((x * w * .30, .004, -d / 2 - .001), .0065, .046, steel, 0, segs=14)
            if guard:
                case(s, (0, .026, d * .36), (w * .46, .012, .026), rubber, .008, .003, 4)
        for x in (-1, 1):
            s.cyl((x * w * .30, h + .002, -d / 2 - .001), .0085, .018, brass, 0, segs=14)
        latch(s, 'packLatch', [(x * w * .26, h - .008, d / 2 + .004, FRONT) for x in (-1, 1)], (.036, .018, .018), brass, 62)
        for x in (-1, 1):
            case(s, (x * (w / 2 + .002), h * .5, 0), (.006, h * .4, d * .5), trim, .003, .0015, 2)
    return build


def screw_pile(s):
    """Garść śrubek w pokrywce."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .003), .042, .006, petrol, segs=34)
        n = [34, 20][s.l]
        s.tube([(.042 * cos(a), .042 * sin(a), .007) for a in np.linspace(0, 2 * pi, n)], .0032, petrol, segs=7, closed=False)
    for i in range(9):
        a, k = i * 2.4, .010 * sqrt(i)
        with s.at((k * cos(a), .0125 + (i % 3) * .005, k * sin(a)), (i * 47 % 80 - 40, i * 71, 60 + i * 23 % 60)):
            s.cyl((0, 0, .010), .0074, .006, al, segs=14, cap=screw)
            s.cyl((0, 0, -.004), .0036, .024, steel, segs=10)


def leg_adapter(s):
    """Kołnierz biodrowy: dwa pierścienie z różnym rozstawem śrub."""
    with up(s, (0, 0, 0)):
        s.cyl((0, 0, .010), .062, .020, steel, segs=40)
        s.cyl((0, 0, .022), .055, .008, brass, segs=40)
        s.cyl((0, 0, .036), .044, .026, al, segs=36)
        s.cyl((0, 0, .050), .050, .006, steel, segs=36)
        s.cyl((0, 0, .0535), .030, .004, ink, segs=28)
        s.cyl((0, 0, .0555), .016, .004, brass, segs=22)
        for i in range(6):
            a = i * pi / 3
            with s.at((.054 * cos(a), .054 * sin(a), .026)):
                head(s, .0062)
        for i in range(4):
            a = i * pi / 2 + .4
            with s.at((.040 * cos(a), .040 * sin(a), .053)):
                head(s, .0048)


def ink_cartridge(s):
    """Wkład z tuszem: komora, pomarańczowa taśma, etykieta z kroplą i złote styki."""
    case(s, (0, .048, 0), (.150, .090, .062), ink, .014, .008, 6)
    case(s, (0, .101, 0), (.132, .020, .050), petrol, .008, .005, 5)
    case(s, (-.052, .118, 0), (.024, .022, .034), petrol, .006, .003, 4)
    for side in (-1, 1):
        with s.at((0, .052, side * .0315), FRONT if side > 0 else BACK):
            case(s, (.008, 0, 0), (.108, .062, .003), iv, .008, .001, 4)
            case(s, (.008, -.022, .0018), (.108, .016, .002), cyan if side > 0 else petrol, .004, .0006, 3)
            # Kropla: znak tuszu czytelny bez napisu.
            q = np.linspace(0, 2 * pi, [28, 16][s.l], endpoint=False)
            drop = np.column_stack([.0125 * np.sin(q) * (1 - .52 * np.maximum(0, np.cos(q))), .0175 * np.cos(q) + .004 * (np.cos(q) > .7)])
            normal = unit(np.column_stack([np.sin(q), np.cos(q)]))[::-1]
            with s.at((-.020, .010, .0024)):
                extrude(s, drop[::-1], normal, .002, ink, .0006, 'Shell')
            for i in range(3):
                case(s, (.030, .018 - i * .011, .0022), (.046 - i * .012, .004, .0014), seal, .0015, .0004, 1, lim=1)
    # Zaklejona dysza i taśma, której jeszcze nikt nie zerwał.
    case(s, (.030, .001, 0), (.050, .012, .034), steel, .006, .002, 3)
    case(s, (.030, -.006, 0), (.060, .003, .030), sun, .004, .001, 3)
    case(s, (.078, .034, 0), (.003, .086, .030), sun, .003, .001, 3)
    case(s, (.084, .080, 0), (.016, .003, .028), sun, .006, .001, 3)
    with s.at((-.0765, .040, 0), LEFT):
        case(s, (0, 0, 0), (.040, .036, .003), pcb, .003, .0008, 2)
        for i in range(3):
            for j in range(3):
                case(s, ((i - 1) * .012, (j - 1) * .011, .002), (.008, .007, .0015), gold, .001, .0004, 1)


def old_board(s, w=.36, d=.30):
    """Płyta główna w terminalu, widziana od strony układów. Początek w środku spodu."""
    board(s, (0, .004, 0), (w, .007, d))
    top = .0075
    for i in range(3):
        case(s, (-w * .34 + i * .034, top + .010, -d * .40), (.030, .020, .030), [al, petrol, brass][i], .003, .001, 2)
    chip_block(s, (-w * .24, top, d * .22), (.050, .046, .010), ink, 8, tag)
    chip_block(s, (-w * .06, top, d * .32), (.034, .026, .008), ink, 6)
    for i in range(5):
        capacitor(s, (-w * .38 + i * .022, top, -d * .10), .0076, .022, petrol)
    plate(s, (w * .20, top + .004, -d * .14), (.090, .008, .090), ink, .006, .002, 3)
    case(s, (w * .14, top + .006, d * .20), (.150, .013, .012), violet, .003, .001, 2)
    for i in range(6):
        s.box((-w * .44 + (i % 2) * .016, top + .0015, d * (.02 + .06 * (i // 2))), (.008, .003, .005), [bone, seal, brass][i % 3], limit=0)


def terminal(s):
    """Panel serwisowy konsoli gabinetu: płytka skrzynia w pochyłym blacie, z klapą na zawiasach."""
    w, h, d = .98, .80, .24
    for x in (-1, 1):
        case(s, (x * (w / 2 - .030), h / 2, 0), (.060, h, d), iv, .018, .008, 5)
        case(s, (x * (w / 2 - .030), h / 2, d / 2 + .002), (.034, h * .90, .012), steel, .010, .003, 4)
    for y, tile in ((.030, iv), (h - .030, iv)):
        case(s, (0, y, 0), (w - .02, .060, d - .004), tile, .018, .008, 5)
    case(s, (0, h / 2, -d / 2 + .012), (w - .06, h - .06, .022), seal, .010, .003, 3)
    # Szyny, na których wisi płyta.
    zb = -d / 2 + .040
    for y in (.13, .67):
        case(s, (0, y, zb - .010), (.62, .022, .020), al, .004, .002, 3)
    for x in (-.30, .36):
        harness(s, [(x, .08, zb), (x * 1.02, .26, zb + .015), (x * .98, .50, zb + .008), (x, .72, zb)], .009, violet if x < 0 else ink, 18, 8)
    bx, by = .02, .40
    with s.node('board', (bx, by, zb), DOWN, out=[0, 0, 1]):
        old_board(s)
    turn = rot(*DOWN)

    def on_board(x, y, z):
        return tuple(np.array([bx, by, zb]) + turn @ np.array([x, y, z]))
    screws(s, 'boardScrews', [on_board(x * .160, .0075, z * .130) for x in (-1, 1) for z in (-1, 1)], .0082, FRONT)
    with s.node('sink', on_board(.36 * .20, .0155, -.30 * .14), DOWN, out=[0, 0, 1]):
        cooler_block(s, .104, .084)
    for i, x in enumerate((-1, 1)):
        with s.at(on_board(.072 + x * .062, .0075, -.042), DOWN):
            case(s, (0, .006, 0), (.014, .012, .030), ink, .003, .001, 2)
    latch(s, 'sinkClips', [(*on_board(.072 + x * .062, .020, -.042), rot(*FRONT) @ rot(0, 0, x * -90)) for x in (-1, 1)], (.030, .012, .022), brass, -55)
    with s.node('ram', on_board(.36 * .14, .012, .30 * .20), DOWN, out=[0, 0, 1]):
        ram_stick(s, .135, .044)
    latch(s, 'ramClips', [(*on_board(.36 * .14 + x * .078, .016, .30 * .20), rot(*FRONT) @ rot(0, 0, x * -90)) for x in (-1, 1)], (.010, .010, .024), iv, -52)
    for name, x, tiles in (('wireA', -.235, (red, red, sun)), ('wireB', .275, (teal, teal, iv))):
        with s.node(name, (x, .42, zb + .040), out=[0, 0, 1]):
            for k, tile in enumerate(tiles):
                k -= 1
                harness(s, [(k * .010, -.15, -.02), (k * .012, -.06, .012), (k * .009, .06, .010), (k * .010, .16, -.016)], .0062, tile, 20, 8)
            case(s, (0, 0, .012), (.044, .018, .020), ink, .005, .002, 3)
            for y in (-.155, .165):
                case(s, (0, y, -.020), (.044, .022, .026), iv, .004, .002, 3)
        for y in (.265, .585):
            case(s, (x, y, zb), (.052, .034, .020), ink, .005, .002, 3)
    with s.node('door', (0, h / 2, d / 2 - .010), cover=True, out=[0, 0, 1], hinge=[-.41, 0, .010, 0, 1, 0, -116]):
        case(s, (0, 0, .008), (.84, .66, .020), iv, .026, .006, 6)
        case(s, (0, 0, .020), (.74, .56, .008), petrol, .020, .003, 5)
        grille(s, (0, -.13, .026), .44, .14, 7)
        case(s, (.0, .13, .026), (.30, .11, .006), steel, .010, .002, 4)
        case(s, (-.05, .13, .030), (.17, .070, .003), warn, .006, .0006, 2, warn)
        case(s, (.335, 0, .034), (.026, .16, .026), rubber, .010, .005, 4)
        for y in (-.20, .20):
            s.cyl((-.415, y, .008), .013, .09, steel, 1, segs=16)
    latch(s, 'doorLatch', [(.446, h / 2, d / 2 + .010, rot(*FRONT) @ rot(0, 0, -90))], (.060, .020, .030), hot, -60)


def vault_bay(s):
    """Wnęka zasilania na boku VAULT-07: rama, szyny, styki i drzwiczki. Przód patrzy na Pixa."""
    w, h, d = .62, .50, .30
    for x in (-1, 1):
        case(s, (x * (w / 2 - .022), h / 2, 0), (.044, h, d), steel, .012, .006, 4)
    for y, tile in ((.022, steel), (h - .022, steel)):
        case(s, (0, y, 0), (w, .044, d), tile, .012, .006, 4)
    case(s, (0, h / 2, -d / 2 + .012), (w - .05, h - .05, .022), seal, .008, .003, 3)
    # Gniazdo na złącze i dwie szyny.
    case(s, (.0, .080, -d / 2 + .036), (.13, .060, .030), ink, .008, .003, 4)
    for i in range(3):
        s.cyl(((i - 1) * .030, .080, -d / 2 + .054), .009, .008, gold, 2, segs=16)
    for x in (-1, 1):
        case(s, (x * .215, .060, .0), (.030, .020, d - .06), al, .005, .002, 3)
    for i in range(4):
        harness(s, [(-.24 + i * .012, .40, -.12), (-.10 + i * .02, .43 - i * .012, -.09), (.08, .41 - i * .014, -.10), (.23 - i * .010, .34, -.12)], .0075, [red, teal, sun, ink][i], 18, 8)
    # Akumulator stoi na szynach, pokrywą do Pixa.
    with s.node('pack', (0, .215, -.052), DOWN, out=[0, 0, 1]):
        with s.at((0, 0, 0)):
            guard_shell(s)
    latch(s, 'bayLatch', [(0, .395, .062, rot(*FRONT))], (.090, .024, .034), hot, 66)
    with s.node('bayDoor', (0, h / 2, d / 2), cover=True, out=[0, 0, 1], hinge=[w / 2 - .02, 0, .010, 0, 1, 0, 112]):
        case(s, (0, 0, .010), (w - .01, h - .01, .022), petrol, .030, .008, 6)
        case(s, (0, 0, .023), (w - .10, h - .10, .008), steel, .022, .003, 5)
        case(s, (0, .09, .030), (.24, .10, .006), ink, .010, .002, 4)
        for i in range(4):
            case(s, (-.07 + i * .047, .09, .034), (.032, .058, .004), [red, seal, seal, seal][i], .005, .001, 3)
        grille(s, (0, -.10, .028), .34, .12, 6)
        for y in (-.15, .15):
            s.cyl((w / 2 - .02, y, .010), .013, .08, brass, 1, segs=16)
    screws(s, 'bayScrews', [(-w / 2 + .038, h / 2 + y * .19, d / 2 + .026) for y in (-1, 1)], .0110, FRONT)


def guard_shell(s):
    """Zamknięty akumulator Strażnika we wnęce. Ten sam kształt co `vaultPack` na stole."""
    w, d, h = GUARD
    plate(s, (0, h / 2, 0), (w, h, d), sun, .020, .008, 6)
    plate(s, (0, h + .011, 0), (w, .020, d), sun, .022, .006, 6)
    plate(s, (-.03, h + .0225, -.03), (w * .52, .004, d * .44), ink, .010, .0015, 4)
    plate(s, (-.03, h + .025, -.03), (w * .30, .001, d * .22), warn, .004, .0004, 2, face=warn)
    for x in (-1, 1):
        case(s, (x * w * .38, h + .023, 0), (.018, .008, d * .82), steel, .005, .002, 3)
    case(s, (0, h + .028, d * .36), (w * .46, .012, .026), rubber, .008, .003, 4)


GUARD = (.394, .431, .082)

ITEMS = {
    'laptopBattery': pack(3, 3, ink, petrol, violet),
    'robotPack': pack(4, 2, iv, teal, teal, True),
    'dronePack': pack(2, 2, petrol, iv, hot),
    'oldPowerbank': pack(2, 2, violet, bone, cyan),
    'industrialPack': pack(6, 3, steel, hot, petrol, True, name_plate=warn),
    'upsPack': pack(6, 3, bone, steel, green, True),
    'vaultPack': pack(8, 4, sun, ink, petrol, True, True, warn),
    'strongPack': pack(8, 4, teal, brass, hot, True, True, tag),
    'screws': screw_pile, 'legAdapter': leg_adapter, 'inkCartridge': ink_cartridge, 'terminal': terminal, 'vaultBay': vault_bay,
}
