"""Sprzęt sklepu, pracowni i drobne rekwizyty trzymane w dłoniach. Zasady jak w furniture.py."""
import numpy as np

from digital import ALU, BOARDS, CABLES, braid, circuit, keycaps, lin, plates
from furniture import (BLUE_, BOTTLES, CREAM_, DARK_, GREEN_, LIGHT_, OAK_, RED_, RUBBER, STEEL, bolts, bottle, crate, cue, leds, low_cabinet, shelf_unit,
                       top_board)
from mesh import *

ENAMEL = lin(.62, .6, .56)
ORANGE = lin(.7, .22, .02)
PURPLE = lin(.2, .09, .36)


# --- naczynia ---
def mug(m, o=(0, 0, 0), beer=False):
    """Cynowy kufel z uchem po stronie +X."""
    with m.at(o):
        m.lathe([(0, 0), (.062, 0), (.066, .008), (.058, .03), (.056, .14), (.062, .152), (.056, .154), (.05, .146), (.05, .02), (0, .018)], METAL, 18, tint=lin(.42, .42, .43))
        for y in (.045, .115):
            m.lathe([(.0575, y - .006), (.062, y), (.0575, y + .006)], METAL, 18, tint=BRASS)
        m.tube([(.055, .125, 0), (.1, .12, 0), (.104, .06, 0), (.056, .04, 0)], .0085, METAL, 7, tint=lin(.42, .42, .43), spline=12)


def cup(m, o=(0, 0, 0)):
    """Filiżanka ze spodkiem, ucho po stronie +X."""
    with m.at(o):
        m.lathe([(0, 0), (.05, 0), (.085, .012), (.088, .016), (.05, .008), (0, .008)], LIME, 20, tint=lin(.75, .72, .66))
        m.lathe([(0, .01), (.03, .01), (.034, .016), (.05, .05), (.054, .078), (.05, .078), (.045, .05), (.028, .018), (0, .018)], LIME, 20, tint=lin(.75, .72, .66))
        m.lathe([(.0515, .064), (.0545, .068), (.054, .073)], GLOW, 20, tint=np.array(TEAL) * .55)
        m.tube([(.048, .066, 0), (.08, .064, 0), (.078, .034, 0), (.043, .032, 0)], .006, LIME, 6, tint=lin(.75, .72, .66), spline=9)


def plate(m, o=(0, 0, 0)):
    with m.at(o):
        m.lathe([(0, 0), (.09, 0), (.145, .014), (.147, .018), (.09, .008), (0, .008)], LIME, 26, tint=lin(.75, .72, .66))
        m.lathe([(.134, .0135), (.14, .0165), (.143, .017)], METAL, 26, tint=COPPER)


# --- sklep ---
def terminal(m, o):
    with m.at(o):
        m.box((0, .02, 0), (.34, .04, .24), PLASTIC, .014, tint=lin(.12, .13, .14))
        m.box((0, .2, .06), (.42, .3, .05), PLASTIC, .02, a=(-14, 0, 0), tint=lin(.12, .13, .14))
        plates(m, [(0, .205, .028)], (-1, 0, 0), (0, .97, .24), (0, .24, -.97), .37, .25, .006, 'code', flat=True)
        m.box((0, .018, -.2), (.36, .025, .13), PLASTIC, .008, tint=lin(.12, .13, .14))
        plates(m, [(0, .031, -.2)], (-1, 0, 0), (0, 0, 1), (0, 1, 0), .34, .115, .006, 'keyboard', flat=True)


def till(m, o):
    """Mechaniczna kasa z klawiszami i świecącą kwotą."""
    with m.at(o):
        m.box((0, .06, 0), (.36, .12, .34), METAL, .016, tint=BRASS)
        m.box((0, .2, .05), (.34, .18, .2), WOOD, .03, tint=DARK_)
        m.box((0, .33, .06), (.3, .1, .08), METAL, .02, tint=BRASS)
        for s in (-1, 1):
            m.box((0, .33, .06 + s * .042), (.24, .06, .004), GLOW, .001, tint=np.array(AMBER) * .7)
        for r in range(3):
            for c in range(5):
                m.tube([(-.11 + c * .055, .15 + r * .035, -.06 - .03 * (2 - r)), (-.11 + c * .055, .165 + r * .035, -.07 - .03 * (2 - r))], .015, PLASTIC, 9, tint=CREAM_)


def scale(m, o):
    with m.at(o):
        m.box((0, .03, 0), (.34, .06, .26), PLASTIC, .02, tint=lin(.12, .14, .15))
        m.lathe([(0, .07), (.15, .07), (.165, .085), (.15, .08), (0, .078)], CHROME, 24, tint=ALU)
        m.tube([(0, .05, 0), (0, .075, 0)], .03, METAL, 10, tint=IRON)
        m.box((0, .035, .132), (.16, .035, .006), GLOW, .002, tint=np.array(TEAL) * .7)


def stock(m, ys, w, seed):
    """Elektronika na półkach. Każda rzecz stoi na desce."""
    r = np.random.default_rng(40 + seed)
    for i, y in enumerate(ys[:4]):
        x = -w / 2 + .16
        while x < w / 2 - .16:
            q = int(r.integers(6))
            c = (x, y, .02)
            with m.at(c):
                if q == 0:
                    m.box((0, .1, 0), (.24, .2, .26), PLASTIC, .012, tint=lin(.1, .12, .13))
                    plates(m, [(0, .1, .13)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .22, .18, .008, 'server', crop=(.03, .02, .97, .7))
                elif q == 1:
                    for k in range(4):
                        m.box((-.09 + k * .06, .075, 0), (.012, .15, .24), PCB, .002, tint=BOARDS[('green', 'blue', 'black', 'teal')[k]])
                        m.box((-.09 + k * .06, .01, 0), (.02, .02, .25), PLASTIC, .002, tint=RUBBER)
                elif q == 2:
                    m.box((0, .11, 0), (.24, .22, .1), PLASTIC, .01, tint=RUBBER)
                    plates(m, [(0, .11, .05)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .21, .21, .01, 'fan', flat=True)
                elif q == 3:
                    for k in range(3):
                        m.tube([(-.07 + k * .075, 0, 0), (-.07 + k * .075, .16, 0)], .03, PLASTIC, 12, tint=[lin(.03, .08, .22), ORANGE, lin(.05, .2, .08)][k])
                        m.tube([(-.07 + k * .075, .16, 0), (-.07 + k * .075, .17, 0)], .026, CHROME, 12, tint=ALU)
                elif q == 4:
                    m.box((0, .06, 0), (.26, .12, .28), WOOD, .01, tint=OAK_)
                    m.boxes(np.c_[r.uniform(-.1, .1, 9), np.full(9, .13), r.uniform(-.1, .1, 9)], (.05, .03, .04), PLASTIC, .006, np.array([rot(0, a, 0) for a in r.uniform(0, 90, 9)]), tint=lin(.3, .3, .32), vary=.6)
                else:
                    a = np.linspace(0, 4 * np.pi, 34)
                    m.tube(np.c_[.1 * np.cos(a), .03 + .035 * a / (2 * np.pi), .1 * np.sin(a)], .018, PLASTIC, 6, tint=CABLES[['teal', 'amber', 'red', 'copper'][int(r.integers(4))]])
            x += .3 + r.uniform(0, .05)


def drawers(m, w, names, h=1.0, d=.42):
    """Komoda na podzespoły: cztery prowadzone szuflady z przegródkami i drobne nieruchome fronty."""
    m.box((0, .05, 0), (w - .06, .1, d - .06), METAL, .008, tint=IRON)
    m.box((0, h / 2 + .05, -d / 2 + .01), (w, h - .06, .02), WOOD, .004, tint=DARK_, grain=0)
    for s in np.linspace(-w / 2, w / 2, 5):
        m.box((s * .995, h / 2 + .05, 0), (.035, h - .06, d), WOOD, .008, tint=DARK_, grain=1)
    for y in (.1, .42, .72, h + .02):
        m.box((0, y, 0), (w, .03, d), WOOD, .008, tint=OAK_ if y > h else DARK_, grain=0)
    ww = w / 4
    for i in range(4):
        x = -w / 2 + (i + .5) * ww
        for j, (y, hh) in enumerate(((.26, .27), (.57, .26))):
            m.box((x, y, d / 2 - .012), (ww - .05, hh, .022), WOOD, .008, tint=OAK_, vary=.1, grain=0)
            m.box((x, y, d / 2 + .012), (.12, .02, .018), METAL, .006, tint=BRASS)
        with m.on(names[i], (x, .87, 0)):
            z = .0
            m.box((x, .87, d / 2 - .012), (ww - .05, .26, .022), WOOD, .008, tint=OAK_, vary=.1, grain=0)
            m.box((x, .87, d / 2 + .012), (.12, .02, .018), METAL, .006, tint=BRASS)
            m.box((x, .75, z), (ww - .07, .012, d - .06), WOOD, .002, tint=LIGHT_)
            for s in (-1, 1):
                m.box((x + s * (ww / 2 - .04), .81, z), (.012, .12, d - .06), WOOD, .002, tint=LIGHT_)
                m.box((x + s * (ww / 2 - .028), .8, z), (.01, .02, d - .05), CHROME, .002, tint=ALU)
            m.box((x, .81, -d / 2 + .04), (ww - .07, .12, .012), WOOD, .002, tint=LIGHT_)
            r = np.random.default_rng(i)
            n = 14
            m.boxes(np.c_[x + r.uniform(-ww / 2 + .08, ww / 2 - .08, n), np.full(n, .775), r.uniform(-.13, .13, n)], (.045, .025, .035), [PLASTIC, METAL, CHROME, PLASTIC][i], .005,
                    np.array([rot(0, a, 0) for a in r.uniform(0, 90, n)]), tint=[BLUE_, COPPER, ALU, ORANGE][i], vary=.4)
    m.solid((0, .5, 0), (w, 1, d), tag='drawers')


def limb(m, kind, tint=ENAMEL, accent=PURPLE):
    """Mechaniczna ręka albo noga wisząca pionowo: bark u góry w punkcie 0, długość około 0,56 m."""
    m.tube([(-.05, 0, 0), (.05, 0, 0)], .042, METAL, 14, tint=IRON)
    for s in (-1, 1):
        m.tube([(s * .05, 0, 0), (s * .058, 0, 0)], .026, METAL, 10, tint=BRASS)
    m.lathe_at((0, 0, 0), [(.022, -.03), (.04, -.06), (.046, -.12), (.036, -.2), (.022, -.22)], PLASTIC, 16, tint)
    m.tube([(-.036, -.26, 0), (.036, -.26, 0)], .034, METAL, 14, tint=IRON)
    m.lathe_at((0, 0, 0), [(.02, -.28), (.036, -.31), (.044, -.38), (.034, -.46), (.02, -.48)], PLASTIC, 16, accent if kind == 'arm' else tint)
    braid(m, [(0, -.03, -.034), (0, -.26, -.05), (0, -.47, -.034)], .012, [CABLES['black'], CABLES['copper']], 3, .006, 4) if m.level == 0 else None
    if kind == 'arm':
        m.box((0, -.52, 0), (.07, .07, .035), METAL, .012, tint=IRON)
        for k in range(4):
            x = -.03 + k * .02
            m.tube([(x, -.55, 0), (x, -.585, .004), (x, -.62, .014)], .009, PLASTIC, 7, tint=RUBBER)
        m.tube([(.036, -.5, .01), (.058, -.535, .02), (.056, -.57, .03)], .01, PLASTIC, 7, tint=RUBBER, spline=6)
    else:
        m.tube([(-.034, -.5, 0), (.034, -.5, 0)], .028, METAL, 12, tint=IRON)
        m.box((0, -.565, .04), (.1, .09, .2), PLASTIC, .03, tint=accent)
        m.box((0, -.618, .04), (.108, .026, .21), PLASTIC, .008, tint=RUBBER)


def limb_rack(m, w):
    """Stojak na kończyny. Każda wisi za oś barku na haku."""
    for s in (-1, 1):
        m.beam((s * (w / 2 - .05), 0, 0), (s * (w / 2 - .05), 1.75, -.12), .07, .07, METAL, .014, tint=IRON)
        m.box((s * (w / 2 - .05), .03, .05), (.09, .06, .52), METAL, .014, tint=IRON)
    for y, z in ((1.68, -.08), (.88, .02)):
        m.tube([(-w / 2 + .05, y, z), (w / 2 - .05, y, z)], .024, CHROME, 10, tint=ALU)
        n = 6
        for k in range(n):
            x = (k - (n - 1) / 2) * (w - .5) / (n - 1)
            m.tube([(x, y, z), (x, y - .03, z + .05), (x, y - .05, z + .1), (x, y - .02, z + .13)], .009, METAL, 6, tint=BRASS, spline=8)
            with m.at((x, y - .035, z + .1), (0, 0, 0)):
                limb(m, 'arm' if y > 1 else 'leg', [ENAMEL, STEEL, CREAM_][k % 3], [PURPLE, GREEN_, ORANGE, BLUE_][(k + (y > 1)) % 4])
    m.solid((0, .8, .05), (w, 1.7, .55), tag='rack')


def mannequin(m, seed):
    """Manekin ze złączami: tułów na stalowej nodze, puste gniazda i jedna założona ręka."""
    m.lathe([(0, 0), (.28, 0), (.29, .03), (.24, .06), (.05, .08), (0, .08)], METAL, 24, tint=IRON)
    m.tube([(0, .06, 0), (0, .7, 0)], .03, CHROME, 12, tint=ALU)
    m.lathe([(.05, .68), (.15, .72), (.2, .86), (.21, 1.02), (.16, 1.14), (.07, 1.17), (.06, 1.2), (0, 1.2)], WOOD, 26, tint=LIGHT_)
    m.box((0, .96, .19), (.16, .14, .05), PCB, .01, tint=BOARDS['green'])
    leds(m, [(-.04, .97, .222), (.04, .97, .222)], TEAL, .012, .9)
    for s in (-1, 1):
        m.tube([(s * .17, 1.04, 0), (s * .25, 1.04, 0)], .045, METAL, 14, tint=BRASS)
        m.tube([(s * .08, .72, 0), (s * .08, .64, 0)], .04, METAL, 12, tint=BRASS)
    with m.at((.3, 1.04, 0)):
        limb(m, 'arm', ENAMEL, PURPLE)
    m.tube([(0, 1.2, 0), (0, 1.26, 0)], .05, METAL, 14, tint=BRASS)
    m.solid((0, .6, 0), (.62, 1.2, .56), tag='mannequin')


def vitrine(m, w, doors):
    """Przeszklona gablota: jedna tafla szkła na skrzydło, widoczne zawiasy i eksponaty na filcu."""
    d, h = .56, 1.42
    m.box((0, .25, 0), (w, .5, d), WOOD, .014, tint=OAK_, grain=0)
    m.box((0, .51, 0), (w + .03, .04, d + .03), WOOD, .01, tint=DARK_, grain=0)
    m.box((0, .536, 0), (w - .06, .012, d - .06), FABRIC, .002, tint=(.16, .3, .34))
    for sx in (-1, 0, 1):
        for sz in (-1, 1):
            m.box((sx * (w / 2 - .02), (h + .53) / 2, sz * (d / 2 - .02)), (.035, h - .53, .035), METAL, .008, tint=BRASS, grain=1)
    m.box((0, h, 0), (w + .03, .05, d + .03), WOOD, .012, tint=DARK_, grain=0)
    m.box((0, h - .035, .1), (w - .2, .016, .04), GLOW, .004, tint=(1., .86, .6))
    m.box((0, .97, -.06), (w - .06, .014, d - .2), CHROME, .003, tint=lin(.4, .5, .52))
    m.box((0, (h + .53) / 2, -d / 2 + .012), (w - .06, h - .55, .012), WOOD, .002, tint=DARK_, grain=0)
    for i, x in enumerate(np.linspace(-w / 2 + .25, w / 2 - .25, 5)):
        for y in (.545, .98):
            with m.at((x, y, .02 if y < .9 else -.06)):
                k = (i + (y > .9) * 3) % 5
                m.box((0, .012, 0), (.2, .024, .16), WOOD, .006, tint=LIGHT_)
                if k == 0:
                    m.lathe([(0, .024), (.06, .024), (.07, .06), (.05, .12), (0, .13)], CHROME, 18, tint=ALU)
                    m.tube([(0, .08, .06), (0, .08, .075)], .03, GLOW, 12, tint=np.array(TEAL) * .8)
                elif k == 1:
                    m.box((0, .05, 0), (.13, .05, .13), PLASTIC, .008, tint=RUBBER)
                    plates(m, [(0, .075, 0)], (1, 0, 0), (0, 0, -1), (0, 1, 0), .11, .11, .008, 'cpu')
                elif k == 2:
                    m.tube([(-.06, .06, 0), (.06, .06, 0)], .036, METAL, 14, tint=COPPER)
                    m.tube([(.06, .06, 0), (.1, .06, 0)], .012, CHROME, 8, tint=ALU)
                elif k == 3:
                    m.box((0, .085, 0), (.16, .12, .012), PCB, .002, tint=BOARDS['blue'])
                    plates(m, [(0, .09, .006)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .08, .07, .01, 'chip')
                else:
                    for q in range(3):
                        m.tube([(-.05 + q * .05, .024, 0), (-.05 + q * .05, .11, 0)], .018, PLASTIC, 10, tint=[ORANGE, GREEN_, BLUE_][q])
    m.solid((0, .7, 0), (w, 1.4, d), tag='vitrine')
    ww = w / 2
    for i, name in enumerate(doors):
        s = -1 if i == 0 else 1
        with m.on(name, (s * (w / 2 - .01), 0, d / 2 + .01)):
            c = s * ww / 2
            for y in (.555, h - .045):
                m.box((c, y, d / 2 + .012), (ww - .02, .03, .022), METAL, .006, tint=BRASS, grain=0)
            for q in (-1, 1):
                m.box((c + q * (ww / 2 - .02), (h + .51) / 2, d / 2 + .012), (.026, h - .57, .022), METAL, .006, tint=BRASS, grain=1)
            m.tube([(c - s * (ww / 2 - .05), .9, d / 2 + .03), (c - s * (ww / 2 - .05), 1.02, d / 2 + .03)], .009, METAL, 7, tint=BRASS)
            for y in (.7, 1.25):
                m.tube([(s * (w / 2 - .012), y - .04, d / 2 + .014), (s * (w / 2 - .012), y + .04, d / 2 + .014)], .014, METAL, 8, tint=IRON)
            q = np.array([[c - ww / 2 + .03, .57, d / 2 + .012], [c + ww / 2 - .03, .57, d / 2 + .012], [c + ww / 2 - .03, h - .06, d / 2 + .012], [c - ww / 2 + .03, h - .06, d / 2 + .012]])
            m.add(q, [(0, 1, 2), (0, 2, 3)], q[:, :2], PLASTIC, None, lin(.3, .45, .5), mat='Glass')


def test_bench(m):
    """Stanowisko prób: zasilacz, oscyloskop, imadło i miernik."""
    low_cabinet(m, 1.7, .72, doors=2, tint=STEEL)
    m.box((-.5, 1.12, -.12), (.5, .34, .34), PLASTIC, .02, tint=lin(.14, .16, .17))
    m.box((-.56, 1.14, .052), (.3, .22, .012), GLOW, .004, tint=lin(.01, .09, .08))
    x = np.linspace(-.13, .13, 25)
    m.tube(np.c_[-.56 + x, 1.14 + .06 * np.sin(x * 48), np.full(25, .062)], .005, GLOW, 5, tint=np.array(TEAL), cap=False)
    for k in range(3):
        m.tube([(-.32, 1.04 + k * .08, .05), (-.32, 1.04 + k * .08, .075)], .02, METAL, 9, tint=BRASS)
    m.box((.45, 1.03, -.14), (.42, .17, .3), METAL, .016, tint=IRON)
    for k in range(4):
        m.tube([(.32 + k * .09, 1.03, .01), (.32 + k * .09, 1.03, .035)], .018, PLASTIC, 9, tint=[RED_, RUBBER, RED_, GREEN_][k])
    m.tube([(.32, 1.03, .035), (.28, .97, .16), (.1, .96, .18)], .008, PLASTIC, 6, tint=CABLES['red'], spline=10)
    m.tube([(.41, 1.03, .035), (.36, .97, .2), (.12, .96, .24)], .008, PLASTIC, 6, tint=CABLES['black'], spline=10)
    m.box((.02, .952, .14), (.3, .02, .24), FABRIC, .004, tint=(.2, .5, .42))
    m.anchor('test', (.02, .965, .14), id='proba')


ROD = dict(L=1.9)


def rod(m, kind=0, reel=None):
    """Wędka wzdłuż osi +Y: rękojeść na dole, przelotki po stronie +Z. Długość 1,9 m."""
    L = ROD['L']
    tone = [lin(.3, .12, .03), lin(.03, .16, .24), lin(.28, .03, .04)][kind]
    m.tube([(0, 0, 0), (0, .3, 0)], [.036, .03], ROPE if kind == 0 else PLASTIC, 10, tint=(.9, .66, .42) if kind == 0 else RUBBER)
    m.tube([(0, .3, 0), (0, .34, 0)], .033, METAL, 10, tint=BRASS)
    for a, b, r0, r1 in ((.34, .9, .026, .02), (.9, 1.42, .019, .0145), (1.42, L, .0135, .009)):
        m.tube([(0, a, 0), (0, b, 0)], [r0, r1], PLASTIC, 9, tint=tone)
        m.tube([(0, a - .015, 0), (0, a + .035, 0)], r0 + .005, METAL, 9, tint=BRASS)
    a = np.linspace(0, 2 * np.pi, 13)
    for y, r in ((.62, .034), (1.0, .03), (1.42, .026), (L, .022)):
        m.tube(np.c_[r * np.cos(a), np.full(13, y), .014 + r + r * np.sin(a)], .006, CHROME, 5, tint=ALU, cap=False)
    m.box((0, .24, .045), (.034, .11, .04), METAL, .006, tint=IRON)
    m.tube([(-.045, .24, .1), (.045, .24, .1)], .062, METAL, 16, tint=[BRASS, STEEL, COPPER][kind])
    m.tube([(-.034, .24, .1), (.034, .24, .1)], .068, PLASTIC, 16, tint=lin(.5, .52, .5))


def reel_handle(m):
    """Korbka kołowrotka obraca się wokół osi X w środku szpuli."""
    m.tube([(.045, 0, 0), (.075, 0, 0)], .014, METAL, 7, tint=BRASS)
    m.box((.075, .04, 0), (.012, .1, .024), METAL, .002, tint=BRASS)
    m.tube([(.075, .08, 0), (.135, .08, 0)], .018, PLASTIC, 8, tint=RUBBER)


def bobber(m):
    m.lathe([(0, -.1), (.012, -.1), (.062, -.03), (.07, .01)], PLASTIC, 16, tint=lin(.75, .73, .66))
    m.lathe([(.07, .01), (.054, .06), (.014, .09), (.012, .17), (0, .17)], PLASTIC, 16, tint=lin(.75, .06, .03))
    m.tube([(0, .165, 0), (0, .195, 0)], .017, GLOW, 8, tint=np.array(AMBER))


def rod_stand(m):
    """Wystawa wędkarska w oknie: trzy wędki w stojaku, pudełka z przynętami i spławiki."""
    m.box((0, .2, 0), (2.5, .4, .52), WOOD, .016, tint=OAK_, grain=0)
    m.box((0, .41, 0), (2.54, .03, .56), WOOD, .01, tint=DARK_, grain=0)
    m.box((-.45, .5, -.05), (1.0, .07, .16), WOOD, .014, tint=DARK_)
    m.box((-.45, 1.3, -.2), (1.0, .05, .06), WOOD, .012, tint=DARK_)
    for s in (-1, 1):
        m.beam((-.45 + s * .47, .42, -.2), (-.45 + s * .47, 1.32, -.2), .05, .05, WOOD, .01, tint=DARK_)
    for k in range(3):
        with m.at((-.75 + k * .3, .5, -.05), (-6, 0, 0)):
            rod(m, k)
    for k in range(3):
        x = .4 + k * .33
        m.box((x, .47, .02), (.28, .09, .22), PLASTIC, .012, tint=[GREEN_, BLUE_, ORANGE][k])
        r = np.random.default_rng(k)
        for q in range(4):
            with m.at((x - .08 + (q % 2) * .15, .54, -.03 + (q // 2) * .1), (70, float(r.uniform(0, 180)), 0)):
                bobber(m) if k == 0 else lure(m, k)
    m.solid((0, .4, 0), (2.5, .9, .54), tag='display')


def lure(m, kind=1):
    """Sztuczna rybka albo świecąca przynęta."""
    m.lathe([(0, -.045), (.006, -.04), (.014, -.01), (.012, .02), (.003, .04), (0, .042)], CHROME if kind == 1 else GLOW, 10, tint=ALU if kind == 1 else np.array(TEAL) * .8)
    m.tube([(0, -.044, 0), (0, -.062, .004), (.008, -.07, .01), (.01, -.058, .014)], .0018, CHROME, 5, tint=ALU, spline=8)


# --- pracownia ---
def floor_channels(m, x0, x1, z0, z1):
    """Kanały kablowe pod kratką: od rozdzielni do stanowisk."""
    for a, b in (((x0 + .9, -.7), (x1 - .9, -.7)), ((0.4, -.7), (.4, z0 + .8))):
        a, b = np.array(a), np.array(b)
        L = np.linalg.norm(b - a)
        yaw = np.degrees(np.arctan2(-(b - a)[1], (b - a)[0]))
        c = (a + b) / 2
        with m.at((c[0], 0, c[1]), (0, yaw, 0)):
            m.box((0, .004, 0), (L, .008, .3), METAL, .002, tint=IRON)
            n = int(L / .09)
            m.boxes(np.c_[(np.arange(n) + .5) * L / n - L / 2, np.full(n, .01), np.zeros(n)], (.022, .008, .26), CHROME, .001, tint=STEEL, vary=.1)
            for s, t in ((-.07, 'teal'), (.0, 'black'), (.07, 'amber')):
                m.box((0, .0085, s), (L - .1, .003, .03), PLASTIC, .001, tint=CABLES[t])


def hanging(m, kind, k):
    """Szkielet stojaka: uchwyt na część. Same części Pixa wiesza gra, bo są z jego prawdziwego modelu."""
    m.tube([(0, 0, 0), (0, 0, .12)], .012, METAL, 8, tint=BRASS)
    m.box((0, -.02, .12), (.1, .02, .05), PLASTIC, .008, tint=RUBBER)


def part_rack(m, kind):
    w = 1.55
    m.box((0, .04, .05), (w, .08, .5), METAL, .014, tint=IRON)
    m.box((0, 1.05, -.2), (w, 1.95, .05), WOOD, .012, tint=DARK_, grain=0)
    for y in np.linspace(.3, 1.85, 8):
        m.box((0, y, -.17), (w - .08, .016, .012), METAL, .003, tint=STEEL)
    for s in (-1, 1):
        m.box((s * (w / 2 - .03), 1.05, -.16), (.06, 1.98, .1), METAL, .012, tint=ORANGE, grain=1)
    m.box((0, 2.04, -.1), (w, .06, .2), METAL, .012, tint=IRON)
    m.box((0, 2.0, -.02), (w - .3, .02, .04), GLOW, .005, tint=(1., .92, .78))
    for i in range(2):
        for j in range(2):
            with m.at(((i - .5) * .76, .62 + j * .78, -.16)):
                hanging(m, kind, i + j * 2)
                m.box((0, -.3, .02), (.24, .05, .012), GLOW, .003, tint=np.array(TEAL) * .45)
    m.solid((0, 1, .05), (w, 2, .56), tag='rack')


def design_desk(m, screen):
    low_cabinet(m, 2.0, .8, doors=3, tint=STEEL)
    m.box((0, .97, -.24), (.4, .04, .2), METAL, .012, tint=IRON)
    m.box((0, 1.1, -.28), (.06, .26, .05), METAL, .01, tint=IRON)
    m.box((0, 1.42, -.27), (1.34, .78, .05), PLASTIC, .02, tint=RUBBER)
    with m.on(screen, (0, 1.42, -.24)):
        q = np.array([[-.63, 1.07, -.242], [.63, 1.07, -.242], [.63, 1.77, -.242], [-.63, 1.77, -.242]])
        m.add(q, [(0, 1, 2), (0, 2, 3)], np.array([[0, 1], [1, 1], [1, 0], [0, 0]]), PLASTIC, None, lin(.01, .05, .07))
    m.box((-.1, .955, .14), (.62, .03, .22), PLASTIC, .01, tint=RUBBER)
    plates(m, [(-.1, .97, .14)], (1, 0, 0), (0, 0, -1), (0, 1, 0), .6, .2, .008, 'keyboard', flat=True)
    m.box((.46, .96, .14), (.08, .04, .12), PLASTIC, .018, tint=CREAM_)
    m.box((-.78, 1.0, .05), (.26, .12, .3), PLASTIC, .02, tint=lin(.14, .16, .17))
    leds(m, [(-.86 + k * .05, 1.0, .205) for k in range(4)], TEAL, .01, .9)


def printer(m, head, beam, bed):
    """Drukarka 3D w ramie: belka jedzie w pionie, głowica po belce, a stół w głąb."""
    w, d, h = 1.1, 1.0, 1.7
    m.box((0, .35, 0), (w, .7, d), METAL, .02, tint=lin(.16, .18, .2))
    m.box((0, .35, d / 2 + .005), (w - .3, .4, .02), PLASTIC, .01, tint=RUBBER)
    leds(m, [(-.42, .55, d / 2 + .01), (-.42, .48, d / 2 + .01)], TEAL, .014, 1.)
    for sx in (-1, 1):
        for sz in (-1, 1):
            m.box((sx * (w / 2 - .04), (h + .7) / 2, sz * (d / 2 - .04)), (.06, h - .7, .06), METAL, .01, tint=ORANGE, grain=1)
        m.tube([(sx * (w / 2 - .1), .72, 0), (sx * (w / 2 - .1), h, 0)], .014, CHROME, 9, tint=ALU)
    for sz in (-1, 1):
        m.box((0, h, sz * (d / 2 - .04)), (w, .06, .06), METAL, .01, tint=ORANGE)
    for sx in (-1, 1):
        m.box((sx * (w / 2 - .04), h, 0), (.06, .06, d), METAL, .01, tint=ORANGE, grain=2)
        m.tube([(sx * .2, .74, -d / 2 + .08), (sx * .2, .74, d / 2 - .08)], .012, CHROME, 8, tint=ALU)
    m.tube([(-.2, h + .16, -d / 2 + .06), (.0, h + .16, -d / 2 + .06)], .15, PLASTIC, 20, tint=PURPLE)
    m.solid((0, .8, 0), (w, 1.7, d), tag='printer')
    m.anchor('print', (0, .79, 0), id='wydruk')
    with m.on(bed, (0, .77, 0)):
        m.box((0, .765, 0), (.62, .03, .56), METAL, .008, tint=IRON)
        m.box((0, .784, 0), (.58, .008, .52), PLASTIC, .002, tint=lin(.05, .06, .07))
    with m.on(beam, (0, 1.2, 0)):
        m.box((0, 1.2, 0), (w - .16, .05, .05), METAL, .01, tint=STEEL)
        for s in (-1, 1):
            m.box((s * (w / 2 - .1), 1.2, 0), (.08, .1, .1), METAL, .014, tint=IRON)
    with m.on(head, (0, 1.2, 0)):
        m.box((0, 1.17, .04), (.14, .16, .12), PLASTIC, .02, tint=lin(.14, .16, .17))
        m.lathe_at((0, 0, .04), [(.028, 1.09), (.026, 1.06), (.006, 1.035), (0, 1.035)], METAL, 12, BRASS)
        leds(m, [(0, 1.2, .102)], AMBER, .014, 1.)


def mirror(m, glass):
    m.box((0, 1.25, -.06), (1.5, 2.3, .05), WOOD, .02, tint=DARK_, grain=1)
    for s in (-1, 1):
        m.box((s * .73, 1.25, -.02), (.08, 2.34, .08), METAL, .02, tint=BRASS, grain=1)
        m.box((0, 1.25 + s * 1.13, -.02), (1.54, .08, .08), METAL, .02, tint=BRASS)
    with m.on(glass, (0, 1.25, -.03)):
        q = np.array([[-.69, .16, -.03], [.69, .16, -.03], [.69, 2.34, -.03], [-.69, 2.34, -.03]])
        m.add(q, [(0, 1, 2), (0, 2, 3)], np.array([[0, 1], [1, 1], [1, 0], [0, 0]]), PLASTIC, None, lin(.1, .14, .16))
    m.solid((0, 1, -.02), (1.6, 2.2, .14), tag='mirror')


def paint_booth(m, nozzle):
    """Lakiernia: otwarta komora z odciągiem, obrotnicą i dyszą na szynie."""
    w, d, h = 2.5, 1.8, 2.3
    m.box((0, .04, 0), (w, .08, d), METAL, .012, tint=IRON)
    m.box((0, h / 2, -d / 2 + .04), (w, h, .07), PLASTIC, .012, tint=lin(.46, .5, .52))
    m.boxes([(x, 1.2, -d / 2 + .08) for x in np.linspace(-w / 2 + .3, w / 2 - .3, 4)], (.44, 1.5, .02), FABRIC, .004, tint=(.7, .74, .72), vary=.05)
    for s in (-1, 1):
        m.box((s * (w / 2 - .03), h / 2, -.1), (.06, h, d - .2), PLASTIC, .012, tint=lin(.46, .5, .52), grain=1)
        m.box((s * (w / 2 - .12), 1.3, .3), (.05, 1.5, .06), GLOW, .012, tint=(.9, .96, 1.))
    m.box((0, h, -.1), (w, .07, d - .2), PLASTIC, .012, tint=lin(.46, .5, .52))
    m.tube([(.0, .08, 0), (0, .16, 0)], .55, METAL, 34, tint=STEEL)
    m.lathe([(.5, .162), (.52, .168), (.54, .162)], PLASTIC, 34, tint=ORANGE)
    for k, t in enumerate((ENAMEL, PURPLE, ORANGE, GREEN_, BLUE_, RED_)):
        m.tube([(-w / 2 + .3 + k * .22, h + .04, .2), (-w / 2 + .3 + k * .22, h + .26, .2)], .075, METAL, 14, tint=t)
    m.box((0, 2.1, .1), (w - .3, .05, .05), CHROME, .01, tint=ALU)
    m.anchor('booth', (0, .165, 0), id='obrotnica')
    m.solid((0, 1, -d / 2 + .1), (w, 2.2, .3), tag='booth')
    for s in (-1, 1):
        m.solid((s * (w / 2 - .03), 1, -.1), (.1, 2.2, d - .2), tag='booth')
    m.solid((0, .3, -.1), (w, .5, d - .3), tag='booth')
    with m.on(nozzle, (0, 2.1, .1)):
        m.box((0, 2.08, .1), (.14, .1, .14), METAL, .02, tint=IRON)
        m.tube([(0, 2.04, .1), (0, 1.75, .16)], .018, CHROME, 8, tint=ALU)
        m.tube([(0, 1.76, .16), (0, 1.7, .06)], [.03, .012], METAL, 10, tint=BRASS)


def workbench(m, w):
    """Stół do składania: gruby blat ze startymi krawędziami, imadło, tablica narzędzi i lampa na ramieniu."""
    for s in (-1, 1):
        m.box((s * (w / 2 - .25), .44, 0), (.44, .86, .64), METAL, .014, tint=ORANGE)
        for y in (.24, .5, .74):
            m.box((s * (w / 2 - .25), y, .325), (.38, .2, .016), METAL, .008, tint=lin(.5, .16, .02))
            m.box((s * (w / 2 - .25), y, .34), (.14, .018, .018), METAL, .005, tint=ALU)
    m.box((0, .2, -.05), (w - .9, .04, .5), WOOD, .008, tint=DARK_, grain=0)
    top_board(m, w, .8, .94, LIGHT_, .08)
    # Niska listwa na narzędzia: stół stoi od strony kamery, więc nic wysokiego nie zasłania pracy.
    m.box((0, 1.08, -.36), (w - .2, .26, .03), PLASTIC, .01, tint=lin(.2, .22, .24))
    for k in range(9):
        x = -w / 2 + .5 + k * (w - 1.0) / 8
        L = .2 + .05 * (k % 3)
        m.box((x, 1.24 - L / 2, -.325), (.02, L, .012), CHROME, .004, tint=ALU)
        m.tube([(x, 1.24, -.325), (x, 1.24 - L * .4, -.325)], .018, PLASTIC, 9, tint=[ORANGE, BLUE_, RED_, GREEN_][k % 4])
    m.box((-w / 2 + .32, 1.0, .22), (.2, .12, .16), METAL, .02, tint=IRON)
    m.box((-w / 2 + .32, 1.08, .32), (.22, .08, .05), METAL, .01, tint=STEEL)
    m.tube([(-w / 2 + .32, 1.0, .3), (-w / 2 + .32, 1.0, .46)], .016, CHROME, 8, tint=ALU)
    m.tube([(-w / 2 + .22, 1.0, .45), (-w / 2 + .42, 1.0, .45)], .009, CHROME, 7, tint=ALU)
    m.tube([(w / 2 - .3, .94, -.2), (w / 2 - .3, 1.02, -.2)], .06, METAL, 14, tint=IRON)
    m.beam((w / 2 - .3, 1.0, -.2), (w / 2 - .5, 1.5, -.1), .03, .03, METAL, .008, tint=BRASS)
    m.beam((w / 2 - .5, 1.5, -.1), (w / 2 - .95, 1.62, .1), .026, .026, METAL, .008, tint=BRASS)
    m.lathe_at((w / 2 - .95, 0, .1), [(.03, 1.64), (.05, 1.62), (.12, 1.52), (.125, 1.51)], METAL, 18, GREEN_)
    m.lathe_at((w / 2 - .95, 0, .1), [(0, 1.535), (.1, 1.53)], GLOW, 16, (1., .9, .7))
    m.box((.1, .946, .06), (.9, .012, .52), FABRIC, .004, tint=(.18, .44, .36))
    m.anchor('bench', (.1, .955, .06), id='mata')
    m.solid((0, .5, 0), (w, .95, .8), tag='bench')


def body_chair(m, names):
    """Fotel serwisowy: stopa, siłownik, siedzisko, oparcie z wycięciem na wtyczkę i zagłówek."""
    seat, back = names
    m.lathe([(0, 0), (.42, 0), (.43, .04), (.36, .09), (.12, .12), (0, .12)], METAL, 30, tint=IRON)
    m.tube([(0, .1, 0), (0, .42, 0)], .09, CHROME, 18, tint=ALU)
    m.tube([(0, .1, 0), (0, .26, 0)], .13, METAL, 18, tint=ORANGE)
    m.tube([(.3, .06, .2), (.6, .02, .5), (.9, .012, .6)], .024, PLASTIC, 8, tint=CABLES['black'], spline=12)
    m.solid((0, .5, 0), (.86, 1, .86), tag='chair')
    leather = (.36, .5, .54)
    with m.on(seat, (0, .42, 0)):
        m.box((0, .44, 0), (.6, .06, .6), METAL, .014, tint=IRON)
        m.box((0, .52, .02), (.62, .12, .62), FABRIC, .05, tint=leather)
        for s in (-1, 1):
            m.box((s * .37, .74, .04), (.09, .06, .46), FABRIC, .026, tint=leather)
            m.beam((s * .36, .46, -.1), (s * .37, .72, -.1), .04, .05, METAL, .01, tint=STEEL)
            m.box((s * .37, .78, .2), (.1, .03, .07), METAL, .01, tint=ORANGE)
        m.box((0, .3, .42), (.4, .05, .2), METAL, .014, tint=STEEL)
        m.beam((0, .44, .28), (0, .3, .4), .08, .04, METAL, .01, tint=STEEL)
    with m.on(back, (0, .54, -.3)):
        for s in (-1, 1):
            m.box((s * .2, .88, -.34), (.2, .66, .1), FABRIC, .04, tint=leather, a=(-8, 0, 0), grain=1)
        m.box((0, 1.12, -.37), (.2, .16, .08), FABRIC, .03, tint=leather, a=(-8, 0, 0))
        m.box((0, .9, -.4), (.52, .7, .03), METAL, .012, tint=IRON, a=(-8, 0, 0), grain=1)
        for s in (-1, 1):
            m.box((s * .2, 1.42, -.42), (.1, .22, .12), FABRIC, .036, tint=leather)
        m.beam((0, 1.2, -.42), (0, 1.44, -.46), .05, .05, METAL, .012, tint=STEEL)
        m.box((0, 1.44, -.47), (.44, .05, .04), METAL, .012, tint=STEEL)
    m.anchor('chair', (0, .58, .02), id='fotel')


ARM = dict(base=.95, upper=.78, fore=.72)


def robot_arm(m, name, s, x):
    """Ramię serwisowe na słupie: obrót podstawy, bark, łokieć i wymienna końcówka to osobne części."""
    x = s * x
    m.box((x, .05, 0), (.5, .1, .5), METAL, .02, tint=IRON)
    m.tube([(x, .1, 0), (x, ARM['base'] - .08, 0)], .1, METAL, 18, tint=lin(.5, .52, .54))
    braid(m, [(x + .12, .06, .05), (x + .13, .5, .05), (x + .1, ARM['base'] - .1, .02)], .03, [CABLES['black'], CABLES['amber'], CABLES['teal']], 2.2, .014, 5)
    m.solid((x, .6, 0), (.5, 1.2, .5), tag='arm')
    y = ARM['base']
    with m.on(f'{name}_0', (x, y, 0)):
        m.tube([(x, y - .1, 0), (x, y + .04, 0)], .13, METAL, 20, tint=ORANGE)
        m.tube([(x - .13, y + .08, 0), (x + .13, y + .08, 0)], .09, METAL, 16, tint=IRON)
    with m.on(f'{name}_1', (x, y + .08, 0)):
        for q in (-1, 1):
            m.box((x + q * .075, y + .08 + ARM['upper'] / 2, 0), (.035, ARM['upper'], .11), METAL, .014, tint=ORANGE, grain=1)
        m.tube([(x, y + .2, 0), (x, y + .62, 0)], .03, CHROME, 10, tint=ALU)
        m.tube([(x - .1, y + .08 + ARM['upper'], 0), (x + .1, y + .08 + ARM['upper'], 0)], .07, METAL, 14, tint=IRON)
    with m.on(f'{name}_2', (x, y + .08 + ARM['upper'], 0)):
        q = y + .08 + ARM['upper']
        m.box((x, q + ARM['fore'] / 2 - .05, 0), (.09, ARM['fore'] - .1, .09), METAL, .02, tint=lin(.5, .52, .54), grain=1)
        m.tube([(x, q + ARM['fore'] - .1, 0), (x, q + ARM['fore'], 0)], .05, CHROME, 12, tint=ALU)
    with m.on(f'{name}_3', (x, y + .08 + ARM['upper'] + ARM['fore'], 0)):
        q = y + .08 + ARM['upper'] + ARM['fore']
        m.tube([(x, q, 0), (x, q + .05, 0)], .062, METAL, 14, tint=ORANGE)
        for a in range(3):
            c, t = np.cos(a * 2.094), np.sin(a * 2.094)
            m.beam((x + .04 * c, q + .05, .04 * t), (x + .085 * c, q + .12, .085 * t), .024, .024, METAL, .006, tint=STEEL)
            m.beam((x + .085 * c, q + .12, .085 * t), (x + .06 * c, q + .2, .06 * t), .024, .02, PLASTIC, .006, tint=RUBBER)


def lift(m, name):
    """Podnośnik serwisowy: dwie kolumny, ruchome widły z gumowymi podkładkami i blokady."""
    for s in (-1, 1):
        m.box((s * .78, 1.1, -.1), (.2, 2.2, .24), METAL, .02, tint=ORANGE, grain=1)
        m.box((s * .78, .04, .1), (.34, .08, .9), METAL, .016, tint=IRON)
        m.tube([(s * .66, .1, -.1), (s * .66, 2.1, -.1)], .02, CHROME, 9, tint=ALU)
        for y in np.arange(.4, 2., .2):
            m.box((s * .78, y, .025), (.05, .09, .014), PLASTIC, .004, tint=RUBBER)
        m.solid((s * .78, 1, 0), (.3, 2.2, .6), tag='lift')
    m.box((0, 2.18, -.1), (1.76, .1, .2), METAL, .02, tint=IRON)
    with m.on(name, (0, .2, 0)):
        for s in (-1, 1):
            m.box((s * .64, .2, -.05), (.16, .26, .2), METAL, .018, tint=IRON)
            m.beam((s * .58, .14, .0), (s * .24, .14, .3), .08, .06, METAL, .012, tint=STEEL)
            m.tube([(s * .24, .1, .3), (s * .24, .2, .3)], .06, PLASTIC, 14, tint=RUBBER)
            m.box((s * .64, .36, .0), (.08, .05, .16), METAL, .012, tint=RED_)
        m.box((0, .14, -.05), (1.2, .06, .08), METAL, .012, tint=STEEL)


def switchboard(m):
    """Rozdzielnia w narożniku: doprowadza kable do kanałów w podłodze."""
    m.box((0, .95, 0), (1.05, 1.9, .42), PLASTIC, .02, tint=lin(.2, .24, .26))
    plates(m, [(-.24, 1.3, .21), (.24, 1.3, .21)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .44, .7, .014, 'server')
    m.box((0, .5, .215), (.9, .6, .02), PLASTIC, .008, tint=lin(.12, .14, .15))
    leds(m, [(-.36 + k * .12, .74, .228) for k in range(7)], TEAL, .014, .9)
    for k, t in enumerate(('teal', 'black', 'amber', 'copper')):
        m.tube([(.2 + k * .06, .3, .22), (.2 + k * .06, .12, .3), (.24 + k * .06, .02, .5)], .02, PLASTIC, 7, tint=CABLES[t], spline=10)
    m.solid((0, .9, 0), (1.05, 1.9, .42), tag='cabinet')


def scanner(m, name):
    """Skaner ciała: podest i pierścień, który jeździ po dwóch prowadnicach."""
    m.tube([(0, 0, 0), (0, .035, 0)], .72, METAL, 40, tint=IRON)
    m.lathe([(.6, .036), (.63, .042), (.66, .036)], GLOW, 40, tint=np.array(TEAL) * .7)
    m.tube([(0, .035, 0), (0, .04, 0)], .56, PLASTIC, 36, tint=lin(.06, .07, .08))
    for s in (-1, 1):
        m.box((s * .8, 1.05, -.2), (.1, 2.1, .12), METAL, .016, tint=lin(.5, .52, .54), grain=1)
        m.solid((s * .8, 1, -.2), (.14, 2.1, .16), tag='scanner')
    with m.on(name, (0, .3, 0)):
        a = np.linspace(0, 2 * np.pi, 45)
        m.tube(np.c_[.74 * np.cos(a), np.full(45, .3), .74 * np.sin(a)], .035, METAL, 9, tint=lin(.5, .52, .54), cap=False)
        m.tube(np.c_[.705 * np.cos(a), np.full(45, .3), .705 * np.sin(a)], .009, GLOW, 6, tint=np.array(TEAL), cap=False)


def test_floor(m, w, d):
    m.box((0, .004, 0), (w, .008, d), PLASTIC, .002, tint=lin(.05, .07, .08))
    for k in range(7):
        m.box((-w / 2 + .3 + k * (w - .6) / 6, .009, 0), (.02, .003, d - .3), GLOW, .001, tint=np.array(TEAL) * (.7 if k % 3 == 0 else .3))
    for s in (-1, 1):
        m.box((0, .009, s * (d / 2 - .1)), (w - .2, .003, .05), PLASTIC, .001, tint=ORANGE)
    # Drążek i gniazdo do próby chwytu i wtyczki.
    m.box((w / 2 + .1, .6, 0), (.1, 1.2, .3), METAL, .02, tint=ORANGE, grain=1)
    m.tube([(w / 2 + .02, .95, 0), (w / 2 - .1, .95, 0)], .02, CHROME, 9, tint=ALU)
    m.box((w / 2 + .04, .62, 0), (.03, .14, .14), PLASTIC, .012, tint=CREAM_)
    leds(m, [(w / 2 + .02, .72, 0)], TEAL, .014, 1.)
    m.solid((w / 2 + .1, .6, 0), (.14, 1.2, .34), tag='post')


# --- rekwizyty ---
CUE_L = 1.42


def ball(m, r=.029, tint=(1, 1, 1), stripe=False):
    n = (12, 8)[min(1, m.level)]
    q = np.linspace(0, np.pi, n + 1)
    prof = np.c_[r * np.sin(q), -r * np.cos(q)]
    if not stripe:
        m.lathe(prof, PLASTIC, 18, tint=tint)
        return
    k = n // 3
    m.lathe(prof[:k + 1], PLASTIC, 18, tint=lin(.75, .72, .62)), m.lathe(prof[k:n - k + 1], PLASTIC, 18, tint=tint), m.lathe(prof[n - k:], PLASTIC, 18, tint=lin(.75, .72, .62))


BALLS = [lin(.8, .78, .7), lin(.75, .45, .02), lin(.02, .06, .4), lin(.6, .03, .02), lin(.14, .03, .28), lin(.7, .2, .02), lin(.02, .22, .08), lin(.24, .03, .03), lin(.01, .01, .012)]
BALL_SCALE = 1.35


def piece(m, kind, tint, accent):
    """Bierki: układy scalone na toczonych cokołach. Sylwetka mówi, co to za figura."""
    s = dict(p=.75, n=.86, b=.92, r=.82, q=1.05, k=1.12)[kind]
    m.lathe(np.array([(0, 0), (.032, 0), (.034, .006), (.026, .016), (.018, .024), (.014, .05), (.019, .058), (0, .06)]) * s, PLASTIC, 16, tint=tint)
    m.lathe(np.array([(.0265, .014), (.03, .018), (.0245, .021)]) * s, METAL, 16, tint=accent)
    y = .058 * s
    if kind == 'p':
        m.lathe([(0, y), (.012, y + .002), (.016, y + .014), (.011, y + .026), (0, y + .03)], PLASTIC, 14, tint=tint)
    elif kind == 'r':
        m.lathe([(.017, y), (.022, y + .012), (.022, y + .034), (0, y + .034)], PLASTIC, 14, tint=tint)
        m.boxes([(.017 * np.cos(a), y + .039, .017 * np.sin(a)) for a in np.arange(4) * np.pi / 2], (.011, .012, .011), PLASTIC, .002, tint=tint)
    elif kind == 'b':
        m.lathe([(0, y), (.014, y + .004), (.018, y + .02), (.009, y + .042), (.004, y + .048), (0, y + .054)], PLASTIC, 14, tint=tint)
        m.box((.006, y + .03, 0), (.022, .004, .03), METAL, .001, a=(0, 0, 38), tint=accent)
    elif kind == 'n':
        m.box((0, y + .02, 0), (.02, .042, .026), PLASTIC, .008, a=(-14, 0, 0), tint=tint)
        m.box((0, y + .038, .016), (.018, .018, .036), PLASTIC, .007, a=(16, 0, 0), tint=tint)
        for q in (-1, 1):
            m.box((q * .006, y + .056, -.004), (.005, .014, .006), METAL, .002, tint=accent)
    elif kind == 'q':
        m.lathe([(0, y), (.014, y + .004), (.012, y + .02), (.021, y + .044), (.014, y + .043), (0, y + .038)], PLASTIC, 16, tint=tint)
        for a in np.arange(6) * np.pi / 3:
            m.tube([(.018 * np.cos(a), y + .042, .018 * np.sin(a)), (.021 * np.cos(a), y + .05, .021 * np.sin(a))], .0036, METAL, 6, tint=accent)
        m.tube([(0, y + .04, 0), (0, y + .052, 0)], .005, METAL, 7, tint=accent)
    else:
        m.lathe([(0, y), (.015, y + .004), (.013, y + .02), (.02, y + .042), (.012, y + .05), (0, y + .052)], PLASTIC, 16, tint=tint)
        m.boxes([(0, y + .066, 0), (0, y + .069, 0)], [(.006, .03, .006), (.02, .006, .006)], METAL, .001, tint=accent)


FISH = (dict(L=.26, h=.075, w=.036, tint=lin(.42, .45, .47), fin=lin(.5, .12, .06)), dict(L=.4, h=.14, w=.075, tint=lin(.55, .24, .09), fin=lin(.3, .14, .05)),
        dict(L=.55, h=.1, w=.06, tint=lin(.3, .42, .3), fin=lin(.4, .3, .08)), dict(L=.7, h=.05, w=.045, tint=lin(.03, .035, .05), fin=lin(.02, .3, .3)))


def fish(m, k, tail):
    """Ryba z nachodzących na siebie pierścieni blachy. Pysk w stronę +Z, tylna połowa ogona to osobna część."""
    f = FISH[k]
    L, h, w = f['L'], f['h'], f['w']
    prof = lambda t: (np.sin(np.pi * np.clip(t, 0, 1) ** .72) ** .7) if k < 3 else .55 + .45 * np.sin(np.pi * min(1, t * 1.2)) if t < .8 else 1.6 * (1 - t) + .1

    def ring(t0, t1, grow, tint):
        a = np.linspace(0, 2 * np.pi, 15)
        P = np.array([[(w * r * np.cos(q), h * r * np.sin(q), L / 2 - L * t) for q in a] for t, r in ((t0, prof(t0) * .5 * grow), (t1, prof(t1) * .5 * grow * 1.05), (t1 + .012, prof(t1) * .5 * grow * .92))])
        m.grid(P, CHROME if k != 1 else METAL, tint, flip=True)
    n = 9
    cut = 5
    for i in range(cut):
        ring(.02 + i * .1, .02 + (i + 1) * .1, 1 + .02 * (i % 2), f['tint'] * (1 + .12 * (i % 2)))
    m.lathe_at((0, 0, 0), [(0, 0)] * 2, PLASTIC, 6, f['tint']) if False else None
    m.tube([(0, 0, L * .5), (0, 0, L * .46)], [.004, w * .3], METAL, 10, tint=IRON)
    for s in (-1, 1):
        r = prof(.14) * .5
        m.tube([(s * w * r * .85, h * .1, L * .36), (s * (w * r * .85 + .008), h * .1, L * .36)], h * .13, GLOW, 12, tint=np.array(TEAL if k != 3 else AMBER) * .9)
        q = np.array([(s * w * .45, -h * .1, L * .2), (s * (w * .45 + h * .5), -h * .32, L * .08), (s * w * .45, -h * .16, L * .08)])
        for o in ((0, 1, 2), (2, 1, 0)):
            m.add(q, [o], q[:, :2], METAL, None, f['fin'], smooth=False)
    if k < 3:
        q = np.array([(0, h * .45, L * .18), (0, h * .95, L * .02), (0, h * .8, -L * .1), (0, h * .4, -L * .06)])
        for o in ([(0, 1, 2), (0, 2, 3)], [(2, 1, 0), (3, 2, 0)]):
            m.add(q, o, q[:, 1:], METAL, None, f['fin'], smooth=False)
    with m.on(tail, (0, 0, L / 2 - L * .52)):
        for i in range(cut, n):
            ring(.02 + i * .1, .02 + (i + 1) * .1, 1 + .02 * (i % 2), f['tint'] * (1 + .12 * (i % 2)))
        z = -L * .42
        q = np.array([(0, 0, z + .03), (0, h * .62, z - L * .13), (0, 0, z - L * .05), (0, -h * .62, z - L * .13)])
        for o in ([(0, 1, 2), (0, 2, 3)], [(2, 1, 0), (3, 2, 0)]):
            m.add(q, o, q[:, 1:], METAL, None, f['fin'], smooth=False)


def body_parts(m):
    """Wymienne części Pixa w jednostkach jego pliku (gra powiększa je dwa razy). Początek leży w stawie."""
    zero = (0, 0, 0)
    shell, dark, accent = ENAMEL, lin(.07, .08, .09), lin(.02, .3, .26)
    with m.on('cialo_glowa', zero):
        # Szeroka osłona z wycięciem na wizjer, który zostaje ten sam.
        m.box((0, .165, -.035), (.40, .31, .27), PLASTIC, .07, tint=shell)
        m.box((0, .305, .10), (.39, .05, .13), PLASTIC, .022, tint=shell)
        m.box((0, .03, .10), (.34, .045, .12), PLASTIC, .02, tint=dark)
        for s in (-1, 1):
            m.box((s * .183, .165, .09), (.045, .26, .13), PLASTIC, .02, tint=shell)
            m.tube([(s * .19, .165, -.02), (s * .235, .165, -.02)], .06, METAL, 22, tint=IRON)
            m.tube([(s * .235, .165, -.02), (s * .247, .165, -.02)], .042, GLOW, 20, tint=np.array(TEAL) * .7)
            m.tube([(s * .15, .32, -.06), (s * .17, .42, -.08)], .006, CHROME, 7, tint=ALU)
            m.tube([(s * .17, .42, -.08), (s * .172, .435, -.083)], .011, GLOW, 8, tint=np.array(AMBER))
        # Daszek.
        m.box((0, .325, .2), (.36, .02, .16), PLASTIC, .009, a=(12, 0, 0), tint=accent)
        m.box((0, .335, -.04), (.09, .03, .24), PLASTIC, .012, tint=accent)
    with m.on('cialo_tulow', zero):
        m.lathe([(0, -.03), (.075, -.028), (.098, .0), (.112, .05), (.108, .1), (.07, .128), (.045, .134), (0, .134)], PLASTIC, 30, tint=shell)
        m.box((0, .052, .1), (.1, .075, .03), PLASTIC, .01, tint=dark)
        m.box((0, .052, .117), (.05, .034, .006), GLOW, .003, tint=np.array(TEAL) * .8)
        for s in (-1, 1):
            m.box((s * .092, .03, .02), (.05, .09, .1), PLASTIC, .016, tint=accent)
            m.box((s * .118, .03, .02), (.006, .05, .06), METAL, .002, tint=IRON)
        # Skrzynka ładunkowa siedzi nad gniazdem przewodu i go nie zasłania.
        m.box((0, .085, -.105), (.15, .075, .06), PLASTIC, .014, tint=accent)
        m.box((0, .085, -.137), (.09, .012, .006), METAL, .002, tint=BRASS)
    for side, s in (('L', 1), ('R', -1)):
        with m.on(f'cialo_ramie_{side}', zero):
            m.tube([(-.026, 0, 0), (.026, 0, 0)], .034, METAL, 18, tint=IRON)
            m.lathe([(.018, .008), (.036, .02), (.034, .06), (.024, .08)], PLASTIC, 18, tint=shell)
        with m.on(f'cialo_przedramie_{side}', zero):
            m.tube([(-.024, 0, 0), (.024, 0, 0)], .028, METAL, 16, tint=IRON)
            m.lathe([(.02, .01), (.04, .026), (.042, .06), (.03, .084), (.02, .09)], PLASTIC, 18, tint=accent)
            m.lathe([(.043, .046), (.0445, .05), (.043, .054)], METAL, 18, tint=BRASS)
        with m.on(f'cialo_udo_{side}', zero):
            m.tube([(-.026, 0, 0), (.026, 0, 0)], .034, METAL, 18, tint=IRON)
            m.lathe([(.02, .01), (.038, .024), (.036, .07), (.024, .094)], PLASTIC, 18, tint=accent)
        with m.on(f'cialo_lydka_{side}', zero):
            m.tube([(-.026, 0, 0), (.026, 0, 0)], .032, METAL, 16, tint=IRON)
            m.tube([(0, .01, 0), (0, .115, 0)], .019, CHROME, 14, tint=ALU)
            a = np.linspace(0, 8 * np.pi, 60)
            m.tube(np.c_[.032 * np.cos(a), np.linspace(.02, .1, 60), .032 * np.sin(a)], .0045, METAL, 6, tint=ORANGE)


def body_model(level):
    m = Model('cialo', level)
    body_parts(m)
    return m


def props(level):
    """Wszystko, co postacie biorą do rąk. Każda rzecz to osobna część z początkiem w punkcie podparcia."""
    m = Model('rekwizyty', level)
    zero = (0, 0, 0)
    with m.on('kufel', zero):
        mug(m)
    with m.on('piwo', zero):
        m.lathe([(0, .134), (.049, .134)], PLASTIC, 16, tint=lin(.62, .26, .02), flip=False)
        m.lathe([(.049, .134), (.05, .148), (.036, .158), (0, .161)], PLASTIC, 16, tint=lin(.8, .74, .6))
    with m.on('filizanka', zero):
        cup(m)
    with m.on('kawa', zero):
        m.lathe([(0, .068), (.049, .068)], PLASTIC, 18, tint=lin(.05, .018, .006), flip=False)
        m.lathe([(.03, .0685), (.046, .0688)], PLASTIC, 18, tint=lin(.4, .2, .07), flip=False)
    with m.on('talerz', zero):
        plate(m)
    # Każdy pieróg jest osobną częścią, więc z talerza ubywa po jednym.
    for k in range(5):
        with m.on(f'pierog_{k}', zero):
            a = k * 1.256
            with m.at((.06 * np.cos(a), .012, .06 * np.sin(a)), (0, float(-np.degrees(a)) + 90, 0)):
                m.lathe_at((0, 0, 0), [(.036, 0), (.034, .012), (.02, .024), (0, .027)], CLAY, 14, lin(.72, .5, .26))
                m.tube([(-.034, .006, .012), (0, .008, .036), (.034, .006, .012)], .005, CLAY, 6, tint=lin(.6, .38, .16), spline=8)
                m.boxes([(-.01, .027, 0), (.012, .025, .008)], (.012, .004, .004), PLASTIC, 0, tint=lin(.05, .24, .04))
    with m.on('widelec', zero):
        m.tube([(0, .004, .07), (0, .006, -.02)], .0036, CHROME, 6, tint=ALU)
        for k in (-1, 0, 1):
            m.tube([(k * .007, .006, -.02), (k * .007, .004, -.06)], .0022, CHROME, 5, tint=ALU)
    with m.on('taca', zero):
        m.lathe([(0, 0), (.25, 0), (.27, .018), (.262, .02), (.245, .008), (0, .008)], METAL, 30, tint=COPPER)
        m.lathe([(0, .0085), (.22, .0085)], WOOD, 26, tint=OAK_, flip=False)
    with m.on('scierka', zero):
        m.box((0, .012, 0), (.2, .024, .16), FABRIC, .01, tint=(1., .92, .78))
    with m.on('butelka', zero):
        bottle(m, (0, 0, 0), 0)
    with m.on('skrzynka', zero):
        crate(m, (0, 0, 0), (.5, .3, .36))
    with m.on('kij', zero):
        cue(m)
    for k in range(16):
        with m.on(f'bila_{k}', zero):
            ball(m, .02857 * BALL_SCALE, BALLS[k if k < 9 else k - 8], k > 8)
    with m.on('rzutka', zero):
        # Grot w punkcie 0, lotki w stronę +Z.
        m.tube([(0, 0, 0), (0, 0, .03)], [.0012, .0028], CHROME, 6, tint=ALU)
        m.tube([(0, 0, .03), (0, 0, .085)], .0066, METAL, 9, tint=BRASS)
        m.tube([(0, 0, .085), (0, 0, .15)], .003, PLASTIC, 6, tint=RUBBER)
        for a in range(4):
            c, s = np.cos(a * np.pi / 2), np.sin(a * np.pi / 2)
            for q in (0, 1):
                p = np.array([(0, 0, .125), (.024 * c, .024 * s, .15), (.024 * c, .024 * s, .175), (0, 0, .178)])
                m.add(p, [(0, 1, 2), (0, 2, 3)] if q else [(2, 1, 0), (3, 2, 0)], p[:, :2], PLASTIC, None, lin(.7, .12, .02))
    for side, tint, accent in (('b', lin(.66, .56, .4), BRASS), ('c', lin(.075, .045, .04), COPPER)):
        for kind in 'pnbrqk':
            with m.on(f'szach_{side}{kind}', zero):
                piece(m, kind, tint, accent)
    for k in range(3):
        with m.on(f'wedka_{k}', zero):
            rod(m, k)
    with m.on('korbka', zero):
        reel_handle(m)
    with m.on('splawik', zero):
        bobber(m)
    for k in (1, 2):
        with m.on(f'przyneta_{k}', zero):
            lure(m, k)
    # Książka: dwie okładki z plikiem stron na wspólnym zawiasie i jedna kartka do przewracania.
    for tag, s in (('L', 1), ('P', -1)):
        with m.on(f'ksiazka_{tag}', zero):
            m.box((s * .1, .006, 0), (.2, .01, .28), FABRIC, .003, tint=(.3, .1, .16))
            m.box((s * .096, .022, 0), (.18, .024, .262), FABRIC, .004, tint=(1.1, 1.05, .9))
            for k in range(6):
                m.box((s * .098, .0346, -.09 + k * .034), (.13 if k % 3 else .09, .0012, .008), PLASTIC, 0, tint=lin(.12, .1, .09))
    with m.on('ksiazka_kartka', zero):
        m.box((.094, .0365, 0), (.176, .0016, .256), FABRIC, 0, tint=(1.15, 1.1, .95))
    # Mapa gór: cztery pola harmonijki z grzbietem, dwoma szczytami i krzyżykiem.
    ridge = [(-.36, -.03), (-.3, .0), (-.24, -.02), (-.17, .1), (-.11, .02), (-.05, .03), (.03, .15), (.1, .04), (.17, .02), (.25, -.02), (.36, -.05)]
    for k in range(4):
        x0 = -.36 + k * .18
        with m.on(f'mapa_{k}', zero):
            m.box((0, 0, 0), (.178, .004, .42), FABRIC, 0, tint=(1.05, .92, .66))
            line = []
            for (ax, az), (bx, bz) in zip(ridge, ridge[1:]):
                u, v = max(ax, x0), min(bx, x0 + .18)
                if v > u:
                    f = lambda x: az + (bz - az) * (x - ax) / (bx - ax)
                    line += [(u - x0 - .09, .004, -f(u)), (v - x0 - .09, .004, -f(v))]
            m.tube(line, .0045, PLASTIC, 5, tint=GREEN_, cap=False)
            m.tube([(-.085, .003, .12 + .01 * k), (0, .003, .14 - .012 * k), (.085, .003, .13 + .01 * k)], .003, PLASTIC, 5, tint=BLUE_, cap=False)
            if k == 2:
                for d in (-1, 1):
                    m.tube([(-.025 + .0, .005, .055 - d * .025), (.025, .005, .055 + d * .025)], .005, PLASTIC, 5, tint=RED_)
    with m.on('laptop_spod', zero):
        m.box((0, .014, 0), (.46, .024, .32), PLASTIC, .009, tint=lin(.14, .15, .17))
        plates(m, [(0, .0265, -.03)], (1, 0, 0), (0, 0, -1), (0, 1, 0), .42, .18, .006, 'keyboard', flat=True)
        m.box((0, .027, .11), (.13, .002, .07), METAL, 0, tint=STEEL)
    with m.on('laptop_ekran', (0, .026, -.16)):
        m.box((0, .176, -.16), (.46, .3, .014), PLASTIC, .007, tint=lin(.14, .15, .17))
        m.box((0, .176, -.152), (.42, .26, .002), PLASTIC, 0, tint=lin(.01, .05, .06))
    body_parts(m)
    for k in range(4):
        with m.on(f'ryba_{k}', zero):
            fish(m, k, f'ryba_{k}_ogon')
    # Gałąź wchodząca na ścieżkę. Oś leży przy pniu, a gałąź biegnie w stronę +Z.
    with m.on('galaz', zero):
        path = [(0, 0, 0), (.03, .1, .45), (-.03, .12, .95), (.02, .02, 1.5)]
        m.tube(path, [.05, .038, .026, .01], PLASTIC, 8, tint=CABLES['brown'], spline=12)
        r = np.random.default_rng(4)
        for k in range(26):
            t = .28 + .72 * k / 25
            z = 1.5 * t
            c = np.array([.03 * np.sin(z * 4), .12 * np.sin(z * 1.9) + .02, z])
            side = (-1) ** k
            tip = c + [side * r.uniform(.14, .24), r.uniform(-.1, .1), r.uniform(.04, .16)]
            m.tube([c, tip], [.008, .004], PLASTIC, 4, tint=CABLES['brown'], cap=False)
            q = [(0, 0), (.05, .05), (.06, .11), (0, .19), (-.06, .11), (-.05, .05)]
            with m.at(tip, (float(r.uniform(50, 100)), float(side * 60 + r.uniform(-30, 30)), 0)):
                m.sheet(q, .006, PLASTIC, tint=lin(.13, .32, .05) * r.uniform(.8, 1.35))
    # Podzespoły z szuflad.
    with m.on('modul_bms', zero):
        m.box((0, .008, 0), (.16, .008, .1), PCB, .001, tint=BOARDS['green'])
        plates(m, [(-.03, .012, 0)], (1, 0, 0), (0, 0, -1), (0, 1, 0), .06, .05, .012, 'chip')
        for k in range(3):
            m.tube([(.04 + k * .018, .012, .02), (.04 + k * .018, .04, .02)], .007, PLASTIC, 9, tint=lin(.03, .08, .22))
        m.box((.05, .02, -.03), (.05, .016, .016), PLASTIC, .002, tint=CREAM_)
    with m.on('modul_ogniwo', zero):
        for k in range(4):
            m.tube([(-.045 + k * .03, .014, -.05), (-.045 + k * .03, .014, .045)], .0135, PLASTIC, 12, tint=[ORANGE, BLUE_][k % 2])
            m.tube([(-.045 + k * .03, .014, .045), (-.045 + k * .03, .014, .052)], .006, CHROME, 8, tint=ALU)
    with m.on('modul_kable', zero):
        a = np.linspace(0, 6 * np.pi, 46)
        m.tube(np.c_[.07 * np.cos(a), .012 + .016 * a / (2 * np.pi), .07 * np.sin(a)], .009, PLASTIC, 6, tint=CABLES['teal'])
        m.tube([(.07, .06, 0), (.12, .05, .03), (.14, .012, .06)], .009, PLASTIC, 6, tint=CABLES['teal'], spline=8)
    with m.on('modul_kondensator', zero):
        for k in range(3):
            m.tube([(-.04 + k * .04, 0, 0), (-.04 + k * .04, .07, 0)], .016, PLASTIC, 12, tint=lin(.03, .08, .22))
            m.tube([(-.04 + k * .04, .07, 0), (-.04 + k * .04, .074, 0)], .014, CHROME, 12, tint=ALU)
    # Osprzęt łódki.
    with m.on('lodz_silnik', zero):
        m.box((0, .28, -.06), (.24, .3, .3), PLASTIC, .07, tint=ORANGE)
        m.box((0, .14, -.06), (.2, .05, .26), METAL, .014, tint=IRON)
        m.box((0, -.4, -.06), (.07, 1.06, .11), METAL, .02, tint=STEEL, grain=1)
        m.tube([(0, -.92, -.18), (0, -.92, .08)], .045, METAL, 14, tint=STEEL)
        m.beam((0, .26, .08), (0, .4, .98), .035, .035, METAL, .01, tint=IRON)
        m.tube([(0, .39, .93), (0, .42, 1.12)], .026, PLASTIC, 10, tint=RUBBER)
        for s in (-1, 1):
            m.box((s * .09, .05, .08), (.05, .2, .06), METAL, .012, tint=IRON)
        leds(m, [(0, .33, .092)], TEAL, .014, 1.)
    with m.on('lodz_sruba', (0, -.92, -.2)):
        for a in range(3):
            m.box((.06 * np.cos(a * 2.094), -.92 + .06 * np.sin(a * 2.094), -.2), (.12, .05, .012), METAL, .005, a=(24, 0, float(np.degrees(a * 2.094))), tint=BRASS)
        m.tube([(0, -.92, -.23), (0, -.92, -.17)], .022, METAL, 10, tint=BRASS)
    with m.on('lodz_akumulator', zero):
        m.box((0, .13, 0), (.36, .26, .24), PLASTIC, .02, tint=lin(.1, .12, .14))
        plates(m, [(0, .13, .12)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .28, .18, .008, 'battery', flat=True)
        for s in (-1, 1):
            m.tube([(s * .1, .26, 0), (s * .1, .29, 0)], .02, METAL, 9, tint=[COPPER, ALU][s > 0])
    with m.on('lodz_reflektor', zero):
        m.tube([(0, 0, 0), (0, .3, 0)], .02, METAL, 9, tint=BRASS)
        m.tube([(0, .36, -.08), (0, .36, .06), (0, .36, .08)], [.06, .1, .105], METAL, 18, tint=BRASS)
        m.tube([(0, .36, .08), (0, .36, .085)], .09, GLOW, 18, tint=(1., .94, .8))
    with m.on('lodz_sonar', zero):
        m.box((0, .16, 0), (.26, .22, .07), PLASTIC, .02, a=(-16, 0, 0), tint=lin(.1, .12, .14))
        m.box((0, .165, .038), (.21, .15, .006), GLOW, .002, a=(-16, 0, 0), tint=lin(.01, .12, .1))
        m.tube([(0, 0, -.02), (0, .1, -.02)], .018, METAL, 8, tint=IRON)
    with m.on('lodz_skrzynia', zero):
        crate(m, (0, 0, 0), (.62, .34, .4))
        m.box((0, .36, 0), (.66, .04, .44), WOOD, .01, tint=DARK_)
        for s in (-1, 1):
            m.box((s * .2, .36, .0), (.05, .05, .46), METAL, .008, tint=BRASS)
    with m.on('lodz_wciagarka', zero):
        m.box((0, .03, 0), (.3, .06, .26), METAL, .012, tint=IRON)
        for s in (-1, 1):
            m.box((s * .12, .16, 0), (.03, .24, .18), METAL, .01, tint=ORANGE, grain=1)
        m.tube([(-.1, .18, 0), (.1, .18, 0)], .07, ROPE, 14, tint=(.9, .74, .5))
        m.beam((0, .26, -.06), (0, .62, .34), .05, .05, METAL, .012, tint=ORANGE)
        m.tube([(-.03, .62, .34), (.03, .62, .34)], .035, METAL, 12, tint=BRASS)
    with m.on('lodz_kadlub', zero):
        for s in (-1, 1):
            m.box((s * .04, 0, 0), (.03, .1, 1.), METAL, .01, tint=COPPER, grain=2)
    with m.on('pakiet', zero):
        m.box((0, .1, 0), (.34, .2, .22), METAL, .02, tint=lin(.14, .17, .2))
        for k in range(4):
            m.tube([(-.12 + k * .08, .2, 0), (-.12 + k * .08, .215, 0)], .03, CHROME, 12, tint=COPPER)
        leds(m, [(-.1 + k * .066, .14, .112) for k in range(4)], TEAL, .014, 1.)
    return m
