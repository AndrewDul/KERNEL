"""Stacja ładowania przy warsztacie Patcha i rama z modułem w kontenerze RESTORE."""
from kit import *

GUARD = (.394, .431, .082)


def charger(s):
    """Szafka z pochyłym gniazdem w kształcie akumulatora VAULT-07, zatrzaskiem, przyciskiem i ekranem."""
    w, d = .74, .56
    case(s, (0, .05, 0), (w + .04, .10, d + .04), steel, .03, .012, 4)
    case(s, (0, .36, 0), (w, .56, d), petrol, .04, .018, 5)
    grille(s, (0, .26, d / 2 + .002), .42, .16, 6)
    for x in (-1, 1):
        case(s, (x * (w / 2 + .004), .36, 0), (.020, .40, d * .7), steel, .010, .004, 3)
        for z in (-.18, .18):
            with s.at((x * (w / 2 + .016), .52, z), RIGHT if x > 0 else LEFT):
                head(s, .011)
    # Pochyły blat: gniazdo z gumowym obrzeżem i trzema złotymi stykami.
    with s.at((0, .70, .02), (24, 0, 0)):
        case(s, (0, 0, 0), (w, .12, d + .02), iv, .035, .016, 6)
        rim(s, GUARD[0] + .070, GUARD[1] + .050, .062, .020, ink, seal, .022, .012, b=.006)
        with s.at((0, .062, 0)):
            for x in (-1, 1):
                case(s, (x * (GUARD[0] / 2 + .024), .020, 0), (.020, .050, GUARD[1] * .7), rubber, .008, .004, 3)
        case(s, (.125, .066, GUARD[1] / 2 + .012), (.120, .026, .022), steel, .006, .003, 3)
        for i in range(3):
            s.cyl((.125 + (i - 1) * .024, .066, GUARD[1] / 2 - .002), .0070, .020, gold, 2, segs=16)
        # Gniazdo na zwykłą baterię po prawej i duży przycisk po lewej.
        with up(s, (.310, .060, .10)):
            s.cyl((0, 0, .015), .044, .032, steel, segs=34)
            s.cyl((0, 0, .033), .035, .006, ink, segs=30)
            s.cyl((0, 0, .037), .012, .006, gold, segs=18)
        with up(s, (-.310, .060, .10)):
            s.cyl((0, 0, .008), .044, .018, steel, segs=34)
        with s.node('button', (-.310, .078, .10)):
            with up(s, (0, 0, 0)):
                s.cyl((0, 0, .008), .033, .018, hot, segs=32)
        with s.node('clamp', (0, .070, -GUARD[1] / 2 - .046)):
            for x in (-1, 1):
                case(s, (x * .10, .024, .010), (.030, .048, .026), steel, .006, .003, 3)
            case(s, (0, .050, .036), (.240, .018, .074), hot, .008, .004, 4)
            case(s, (0, .040, .066), (.200, .010, .016), rubber, .004, .002, 2)
    # Tył z ekranem w grubej ramie. Obraz dokłada gra: środek w (0, 1.12, -0.198), 0,44 na 0,20 m.
    case(s, (0, .92, -d / 2 + .030), (.40, .40, .050), steel, .02, .008, 4)
    case(s, (0, 1.12, -.232), (.54, .30, .060), iv, .035, .016, 5)
    case(s, (0, 1.12, -.206), (.48, .24, .014), ink, .018, .005, 4)
    # Przewody do sieci warsztatu i do gniazda.
    for k, tile in enumerate((red, teal, sun)):
        harness(s, [(.30 + k * .018, .78, -.20), (.36 + k * .012, .92, -.25), (.30 + k * .014, 1.06, -.27), (.22, 1.10, -.262)], .011, tile, 26, 9)
    s.tube([(w / 2 - .06, .16, -d / 2), (w / 2 + .02, .06, -d / 2 - .05), (w / 2 + .26, .035, -d / 2 - .02), (w / 2 + .62, .03, -d / 2 + .03)], .022, ink, segs=12, curve=30)


def module_frame(s):
    """Rama z modułem i dźwignia przy drzwiach, w układzie kontenera: +Z to wejście, podłoga na 0,10 m."""
    floor = .10
    mx, my, mz = .836, .734, -2.11          # gniazdo modułu
    # Dwa słupy po bokach modułu, grube belki i zastrzały.
    for x in (-1, 1):
        case(s, (mx + x * .50, floor + .80, mz - .06), (.12, 1.60, .20), steel, .02, .012, 4)
        case(s, (mx + x * .50, floor + .05, mz + .02), (.20, .10, .46), ink, .02, .010, 4)
        for y in (.35, .95, 1.45):
            with s.at((mx + x * .50, floor + y, mz + .041)):
                head(s, .020)
        # Prowadnica rygla.
        case(s, (mx + x * .445, my + .42, mz - .02), (.11, .16, .24), brass, .02, .008, 4)
    case(s, (mx, floor + 1.56, mz - .06), (1.12, .14, .22), hot, .02, .012, 5)
    case(s, (mx, floor + 1.56, mz + .056), (.50, .08, .012), warn, .008, .002, 2, warn)
    case(s, (mx, my - .03, mz + .30), (.94, .06, .05), steel, .015, .006, 3)
    for x, name in ((-1, 'boltL'), (1, 'boltR')):
        with s.node(name, (mx + x * .40, my + .42, mz - .02)):
            case(s, (0, 0, 0), (.17, .075, .12), al, .012, .006, 4)
            case(s, (-x * .085, 0, 0), (.02, .055, .10), steel, .006, .003, 3)
            for z in (-.035, .035):
                s.cyl((0, .040, z), .010, .008, brass, 2, segs=14)
    # Stanowisko serwisowe: dwa zaczepy i dwa grube wtyki od przodu.
    for x, name in ((-1, 'clampL'), (1, 'clampR')):
        case(s, (mx + x * .30, my + .02, mz + .33), (.09, .05, .05), ink, .01, .004, 3)
        with s.node(name, (mx + x * .30, my + .045, mz + .33)):
            case(s, (0, .075, 0), (.055, .15, .030), hot, .012, .006, 4)
            case(s, (0, .150, -.026), (.055, .026, .070), steel, .008, .004, 3)
            case(s, (0, .015, 0), (.070, .034, .044), steel, .010, .004, 3)
    for x, tile, name in ((-.10, violet, 'plugA'), (.10, cyan, 'plugB')):
        with s.node(name, (mx + x, my + .20, mz + .315)):
            case(s, (0, 0, 0), (.085, .075, .070), ink, .014, .006, 4)
            case(s, (0, 0, .012), (.092, .030, .050), tile, .008, .003, 3)
            s.tube([(0, 0, .03), (0, -.03, .10), (0, -.13, .12), (0, -.24, .06)], .017, tile, segs=12, curve=20)
    # Dźwignia zwolnienia na lewej ścianie, bliżej drzwi.
    lx, lz = -1.30, 1.25
    with s.at((lx, 0, lz), RIGHT):
        case(s, (0, floor + .86, .04), (.46, .66, .10), petrol, .03, .014, 5)
        case(s, (0, floor + .86, .098), (.36, .54, .016), steel, .02, .005, 4)
        case(s, (0, floor + 1.24, .06), (.40, .09, .07), warn, .012, .004, 3, warn)
        for x in (-1, 1):
            case(s, (x * .075, floor + .80, .15), (.030, .16, .12), steel, .012, .006, 4)
            for y in (.62, 1.10):
                with s.at((x * .17, floor + y, .107)):
                    head(s, .014)
        s.cyl((0, floor + .80, .17), .026, .20, brass, 0, segs=26)
    # Węzeł dźwigni obraca się wokół osi Z kontenera: w górze spoczynek, w dole zwolnienie.
    with s.node('lever', (lx + .17, floor + .80, lz)):
        case(s, (.02, .20, 0), (.050, .40, .060), al, .014, .008, 5)
        s.cyl((.02, .42, 0), .030, .30, hot, 2, segs=26)
        for z in (-1, 1):
            s.cyl((.02, .42, z * .155), .034, .012, ink, 2, segs=26)
    # Linka i rury od dźwigni wzdłuż ściany do ramy.
    back = -2.86
    for k, (r, tile) in enumerate(((.030, steel), (.022, hot), (.018, ink))):
        o = k * .062
        s.tube([(lx + .02, floor + .55, lz - .1), (lx + .02, floor + .30 + o, lz - .30), (lx + .02, floor + .24 + o, .2), (lx + .02, floor + .24 + o, -1.6), (lx + .06, floor + .24 + o, back + .06), (-.7, floor + .24 + o, back), (.1, floor + .26 + o, back), (mx - .45, floor + .40 + o, back + .12), (mx - .50, floor + .62 + o, mz - .20)], r, tile, segs=10, curve=70)
    for z in (.5, -.8, -2.1):
        case(s, (lx, floor + .30, z), (.05, .24, .07), steel, .010, .004, 2)
    for x in (-.8, .0):
        case(s, (x, floor + .30, back - .02), (.07, .24, .05), steel, .010, .004, 2)


ITEMS = {'chargeStation': charger, 'moduleFrame': module_frame}
