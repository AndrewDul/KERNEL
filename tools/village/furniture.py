"""Meble i sprzęty wnętrz wsi. Każdy mebel stoi na Y = 0, przodem do +Z, plecami w stronę −Z.

Drewno ma słoje i okucia, a elektronika jest częścią konstrukcji: płyty w lada, radiatory przy piecu,
siłowniki w krzesłach. Ruchome części trafiają do osobnych węzłów (`m.on(nazwa, oś)`).
"""
import numpy as np

from digital import ALU, BOARDS, CABLES, CU, DARK_IC, braid, circuit, glyphs, keycaps, lin, plates
from kit import copper, insulator
from mesh import *

OAK_, DARK_, LIGHT_ = (.98, .72, .5), (.6, .43, .32), (1.12, .88, .62)
GREEN_, CREAM_, RED_, BLUE_ = lin(.03, .11, .06), lin(.62, .54, .4), lin(.4, .05, .035), lin(.03, .1, .2)
WARMTH = np.array((1., .5, .14))
STEEL = lin(.36, .37, .39)
RUBBER = lin(.02, .02, .022)


def bolts(m, points, r=.012, axis=2, tint=BRASS):
    if m.level:
        return
    d = np.eye(3)[axis] * .008
    for p in np.atleast_2d(points):
        m.tube([p - d, p + d], r, METAL, 7, tint=tint)


def rounded(m, o, size, layer, r=.03, **kw):
    m.box(o, size, layer, r, **kw)


def leds(m, points, tint=TEAL, r=.012, power=.8):
    for p in np.atleast_2d(points):
        m.box(p, (r * 2, r * 2, r), GLOW, r * .4, tint=np.asarray(tint) * power)


def chair(m, name, yaw=0.):
    """Mechaniczne krzesło: drewniane siedzisko na stalowym siłowniku, cztery nogi z gumowymi stopkami."""
    with m.on(name, (0, 0, 0)), m.at((0, 0, 0), (0, yaw, 0)):
        for sx in (-1, 1):
            for sz in (-1, 1):
                m.beam((sx * .23, .03, sz * .22), (sx * .17, .5, sz * .16), .05, .05, METAL, .012, tint=IRON)
                m.tube([(sx * .23, 0, sz * .22), (sx * .23, .045, sz * .22)], .036, PLASTIC, 8, tint=RUBBER)
            m.beam((sx * .215, .2, -.2), (sx * .215, .2, .2), .03, .03, METAL, .008, tint=BRASS)
        m.tube([(0, .24, 0), (0, .54, 0)], .045, CHROME, 12, tint=ALU)
        m.tube([(0, .2, 0), (0, .34, 0)], .065, METAL, 12, tint=IRON)
        m.beam((-.21, .22, 0), (.21, .22, 0), .035, .035, METAL, .008, tint=IRON)
        m.box((0, .54, 0), (.46, .05, .44), METAL, .014, tint=IRON)
        n = 4
        for k in range(n):
            m.box(((k - 1.5) * .135, .592, .01), (.13, .055, .5), WOOD, .016, tint=OAK_, vary=.12, grain=2)
        for s in (-1, 1):
            m.beam((s * .22, .5, -.2), (s * .235, 1.2, -.31), .055, .045, WOOD, .014, tint=DARK_)
            m.tube([(s * .222 - .035, .6, -.215), (s * .222 + .035, .6, -.215)], .045, METAL, 10, tint=BRASS)
        for y, z in ((1.14, -.3), (.96, -.272)):
            m.box((0, y, z), (.44, .115 if y > 1 else .08, .032), WOOD, .014, a=(-9, 0, 0), tint=OAK_, vary=.1)
        leds(m, [(.0, .54, .222)], TEAL, .014, .7)


def stool(m, name):
    with m.on(name, (0, 0, 0)):
        m.lathe([(0, 0), (.24, 0), (.25, .03), (.2, .06), (.06, .09), (0, .09)], METAL, 20, tint=IRON)
        m.tube([(0, .06, 0), (0, .66, 0)], .04, CHROME, 12, tint=ALU)
        m.lathe([(0, .66), (.2, .66), (.225, .69), (.22, .73), (.19, .75), (0, .752)], FABRIC, 22, tint=(.62, .2, .14))
        a = np.linspace(0, 2 * np.pi, 25)
        m.tube(np.c_[.17 * np.cos(a), np.full(25, .27), .17 * np.sin(a)], .014, METAL, 6, tint=BRASS, cap=False)


def leg_base(m, x=0., z=0., h=.88, r=.3):
    """Żeliwna noga stołu z kablem w środku."""
    with m.at((x, 0, z)):
        for k in range(4):
            a = k * np.pi / 2 + np.pi / 4
            m.beam((.05 * np.cos(a), .1, .05 * np.sin(a)), (r * np.cos(a), .035, r * np.sin(a)), .06, .06, METAL, .014, tint=IRON)
            m.tube([(r * np.cos(a), 0, r * np.sin(a)), (r * np.cos(a), .05, r * np.sin(a))], .045, PLASTIC, 8, tint=RUBBER)
        m.lathe([(.08, .05), (.085, .16), (.05, .22), (.045, h - .16), (.09, h - .06), (.16, h)], METAL, 14, tint=IRON)
        braid(m, [(0, .16, 0), (0, h * .5, 0), (0, h - .1, 0)], .062, [CABLES['copper'], CABLES['black'], CABLES['teal']], 2.4, .02, 5) if m.level == 0 else None


def top_board(m, w, d, y=.94, tint=OAK_, t=.055):
    n = max(3, round(d / .19))
    z = (np.arange(n) + .5) * d / n - d / 2
    m.boxes(np.c_[np.zeros(n), np.full(n, y - t / 2), z], (w, t, d / n - .004), WOOD, .008, tint=tint, vary=.13, grain=0)
    for s in (-1, 1):
        m.box((s * (w / 2 + .012), y - t / 2, 0), (.03, t + .012, d + .03), METAL, .008, tint=BRASS)


def table_round(m, r=.62, y=.94):
    leg_base(m, h=y - .05, r=.34)
    m.lathe([(0, y - .055), (r - .02, y - .055), (r, y - .045), (r, y - .008), (r - .012, y), (0, y)], WOOD, 34, tint=OAK_)
    m.lathe([(r - .002, y - .05), (r + .012, y - .03), (r - .002, y - .008)], METAL, 34, tint=BRASS)
    leds(m, [(r * .55 * np.cos(a), y + .001, r * .55 * np.sin(a)) for a in (.6, 2.7, 4.8)], TEAL, .01, .5)
    m.solid((0, .5, 0), (r * 1.62, .94, r * 1.62), tag='table')
    m.solid((0, .5, 0), (r * 1.62, .94, r * 1.62), yaw=45, tag='table')


def table_rect(m, w, d, y=.94):
    for s in (-1, 1):
        leg_base(m, s * (w / 2 - .32), 0, y - .05, .26)
    m.beam((-w / 2 + .32, .3, 0), (w / 2 - .32, .3, 0), .05, .06, WOOD, .012, tint=DARK_)
    top_board(m, w, d, y)
    m.solid((0, .5, 0), (w, .94, d), tag='table')


def cabinet_front(m, w, h, y0, z, doors, tint, name=None, knob=BRASS):
    """Rząd drzwiczek szafki."""
    n = doors
    for k in range(n):
        x = -w / 2 + (k + .5) * w / n
        ww = w / n - .025
        m.box((x, y0 + h / 2, z + .012), (ww, h - .03, .026), WOOD, .008, tint=tint, vary=.08, grain=1)
        m.box((x, y0 + h / 2, z + .03), (ww - .13, h - .17, .014), WOOD, .006, tint=np.array(tint) * 1.1, vary=.05, grain=1)
        s = 1 if k % 2 == 0 else -1
        m.tube([(x + s * (ww / 2 - .05), y0 + h * .55, z + .03), (x + s * (ww / 2 - .05), y0 + h * .55, z + .06)], .018, METAL, 8, tint=knob)


def counter(m, w, d=.8, y=.94):
    """Drewniana lada: z przodu deski i pas żywej płyty drukowanej, z tyłu półki dla karczmarza."""
    m.box((0, .06, 0), (w - .1, .12, d - .14), METAL, .01, tint=IRON)
    m.box((0, .5, -.02), (w - .04, .78, d - .2), WOOD, .01, tint=DARK_, grain=0)
    n = round(w / .24)
    x = (np.arange(n) + .5) * w / n - w / 2
    m.boxes(np.c_[x, np.full(n, .4), np.full(n, d / 2 - .1)], (w / n - .008, .56, .035), WOOD, .01, tint=OAK_, vary=.16, grain=1)
    with m.at((0, 0, d / 2 - .085)):
        circuit(m, w - .1, .69, .85, .004, [], BOARDS['green'])
        plates(m, [(k, .77, .006) for k in np.arange(-w / 2 + .5, w / 2 - .3, .9)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .16, .1, .022, 'chip')
        leds(m, [(k, .77, .02) for k in np.arange(-w / 2 + .95, w / 2 - .3, .9)], AMBER, .012, .9)
    for yy in (.67, .87):
        m.box((0, yy, d / 2 - .08), (w, .03, .06), METAL, .008, tint=BRASS)
    m.tube([(-w / 2 + .1, .17, d / 2 + .06), (w / 2 - .1, .17, d / 2 + .06)], .024, METAL, 9, tint=BRASS)
    for k in np.linspace(-w / 2 + .3, w / 2 - .3, 4):
        m.tube([(k, .17, d / 2 + .06), (k, .17, d / 2 - .1)], .014, METAL, 6, tint=BRASS)
    top_board(m, w, d, y, LIGHT_, .06)
    for s in (-1, 1):
        m.box((s * (w / 2 - .02), .5, 0), (.05, .84, d - .1), WOOD, .012, tint=OAK_, grain=1)
    m.solid((0, .5, 0), (w, .94, d), tag='counter')


def low_cabinet(m, w, d=.6, y=.94, doors=4, tint=OAK_, top=LIGHT_):
    m.box((0, .05, -.02), (w - .06, .1, d - .1), METAL, .008, tint=IRON)
    m.box((0, .5, -.01), (w, .8, d - .06), WOOD, .01, tint=DARK_, grain=0)
    cabinet_front(m, w - .04, .74, .12, d / 2 - .04, doors, tint)
    top_board(m, w, d, y, top, .05)
    m.solid((0, .5, 0), (w, .94, d), tag='cabinet')


BOTTLES = [lin(.03, .16, .05), lin(.32, .1, .015), lin(.02, .12, .2), lin(.42, .3, .06), lin(.24, .02, .04), lin(.3, .32, .3)]


def bottle(m, o, kind=0, s=1.):
    """Trzy kształty butelek z pierścieniem na szyjce i etykietą."""
    x, y, z = o
    prof = [[(.0, 0), (.042, 0), (.046, .01), (.046, .17), (.038, .21), (.016, .245), (.015, .3), (.019, .305), (.019, .32), (0, .32)],
            [(.0, 0), (.055, 0), (.06, .012), (.06, .1), (.05, .15), (.018, .185), (.017, .235), (.022, .24), (.022, .255), (0, .255)],
            [(.0, 0), (.036, 0), (.038, .01), (.038, .25), (.02, .285), (.014, .3), (.014, .36), (.018, .365), (.018, .38), (0, .38)]][kind % 3]
    c = BOTTLES[(kind * 5 + 1) % 6]
    with m.at((x, y, z)):
        m.lathe(np.array(prof) * s, CHROME, 11, tint=c)
        h, r = prof[3][1] * s, prof[3][0] * s
        if m.level == 0:
            m.lathe([(r + .001, h * .3), (r + .002, h * .32), (r + .002, h * .78), (r + .001, h * .8)], PLASTIC, 11, tint=[CREAM_, lin(.5, .3, .1), lin(.5, .48, .42)][kind % 3])
        top = prof[-1][1] * s
        m.lathe([(.019 * s, top - .02 * s), (.021 * s, top), (0, top + .004)], METAL, 9, tint=[BRASS, COPPER, IRON][kind % 3])


def wall_shelf(m, w, y, d=.26, bottles=True, seed=0, tint=OAK_, back=True):
    """Półka na mosiężnych wspornikach, plecami do ściany."""
    m.box((0, y, d / 2), (w, .04, d), WOOD, .01, tint=tint, grain=0)
    for x in np.linspace(-w / 2 + .15, w / 2 - .15, max(2, round(w / .9))):
        m.beam((x, y - .02, d - .04), (x, y - .2, .015), .022, .022, METAL, .005, tint=BRASS)
        m.box((x, y - .11, .012), (.03, .22, .02), METAL, .005, tint=BRASS)
    if bottles:
        r = np.random.default_rng(seed)
        x = -w / 2 + .1
        while x < w / 2 - .08:
            bottle(m, (x, y + .02, d * .5 + r.uniform(-.03, .03)), int(r.integers(9)), r.uniform(.92, 1.1))
            x += r.uniform(.13, .2)


def barrel_tap(m, name):
    """Leżąca beczka na koźle z mosiężnym kranem. Kurek jest osobną, ruchomą częścią."""
    for z in (-.22, .22):
        m.box((0, .13, z), (.74, .1, .09), WOOD, .012, tint=DARK_)
        for s in (-1, 1):
            m.beam((s * .32, .02, z), (s * .3, .36, z), .08, .07, WOOD, .012, tint=DARK_)
    n = 18
    q = np.linspace(-.42, .42, 7)
    r = .3 + .06 * np.cos(q / .42 * 1.3)
    for k in range(n):
        a0, a1 = k / n * 2 * np.pi, (k + .93) / n * 2 * np.pi
        P = np.array([[(rr * np.cos(a), .56 + rr * np.sin(a), zz) for a in np.linspace(a0, a1, 3)] for zz, rr in zip(q, r)])
        m.grid(P, WOOD, np.array(OAK_) * (.86 + .22 * ((k * 7) % 5) / 4), flip=True)
    for z, rr in ((-.34, .322), (-.17, .352), (.17, .352), (.34, .322)):
        a = np.linspace(0, 2 * np.pi, 31)
        m.tube(np.c_[rr * np.cos(a), .56 + rr * np.sin(a), np.full(31, z)], .016, METAL, 6, tint=COPPER, cap=False)
    for s in (-1, 1):
        m.tube([(0, .56, s * .385), (0, .56, s * .4)], .3, WOOD, 26, tint=LIGHT_, caplayer=WOOD)
    m.tube([(0, .38, .39), (0, .38, .52), (0, .33, .55)], .022, METAL, 9, tint=BRASS, spline=8)
    m.tube([(0, .38, .39), (0, .38, .43)], .042, METAL, 10, tint=BRASS)
    leds(m, [(.14, .66, .405)], AMBER, .016, 1.)
    m.solid((0, .5, 0), (.76, 1, .9), tag='barrel')
    with m.on(name, (0, .4, .48)):
        m.tube([(0, .38, .48), (0, .47, .48)], .014, METAL, 7, tint=BRASS)
        m.box((0, .48, .48), (.12, .022, .026), WOOD, .008, tint=RED_)


def espresso(m):
    """Ekspres: miedziany kocioł, dwie grupy, taca ociekowa i manometr. Dysza ma punkt pary."""
    m.box((0, .05, 0), (.62, .07, .4), METAL, .014, tint=IRON)
    m.box((0, .09, .07), (.54, .014, .24), CHROME, .004, tint=ALU)
    m.box((0, .27, -.1), (.6, .36, .2), PLASTIC, .03, tint=RED_)
    m.box((0, .42, .02), (.62, .13, .42), PLASTIC, .035, tint=CREAM_)
    m.tube([(-.26, .55, -.02), (.26, .55, -.02)], .085, METAL, 16, tint=COPPER)
    for s in (-1, 1):
        m.tube([(s * .26, .55, -.02), (s * .285, .55, -.02)], .092, METAL, 16, tint=BRASS)
        m.tube([(s * .14, .36, .1), (s * .14, .31, .1)], .045, CHROME, 12, tint=ALU)
        m.tube([(s * .14, .31, .12), (s * .14, .3, .3)], .017, PLASTIC, 8, tint=RUBBER)
        m.tube([(s * .14, .3, .1), (s * .14, .275, .1)], .014, METAL, 6, tint=BRASS)
    m.tube([(0, .43, .232), (0, .43, .25)], .045, METAL, 14, tint=BRASS)
    m.tube([(0, .43, .25), (0, .43, .254)], .037, PLASTIC, 14, tint=lin(.7, .68, .6))
    m.tube([(.29, .42, .1), (.35, .4, .16), (.35, .2, .18)], .011, CHROME, 7, tint=ALU, spline=10)
    leds(m, [(-.2, .43, .234), (.2, .43, .234)], TEAL, .012, .9)


def stove(m, name):
    """Piec kaflowy z płytą, radiatorem i drzwiczkami paleniska."""
    m.box((0, .48, 0), (1.5, .84, .68), CLAY, .02, tint=lin(.5, .46, .36))
    q = [(x, y) for x in np.linspace(-.6, .6, 5) for y in (.26, .52, .76)]
    m.boxes([(x, y, .345) for x, y in q if abs(x + .3) > .16 or y > .7], (.27, .22, .03), LIME, .014, tint=lin(.12, .3, .2), vary=.16)
    m.box((0, .93, 0), (1.56, .045, .74), METAL, .014, tint=IRON)
    for x in (-.4, .3):
        for r in (.19, .12):
            a = np.linspace(0, 2 * np.pi, 27)
            m.tube(np.c_[x + r * np.cos(a), np.full(27, .955), .02 + r * np.sin(a)], .009, METAL, 5, tint=IRON, cap=False)
        m.tube([(x, .945, .02), (x, .957, .02)], .1, GLOW, 14, tint=WARMTH * .55)
    m.box((-.3, .3, .35), (.4, .34, .012), GLOW, .004, tint=WARMTH * .75)
    with m.on(name, (-.5, .3, .37)):
        m.box((-.3, .3, .375), (.4, .34, .03), METAL, .012, tint=IRON)
        m.boxes([(-.3, .3 + k * .07, .392) for k in (-1, 0, 1)], (.26, .025, .012), GLOW, .004, tint=WARMTH * .8)
        m.box((-.15, .3, .405), (.03, .12, .03), METAL, .008, tint=BRASS)
    m.box((.62, 1.7, -.2), (.24, 1.5, .24), METAL, .02, tint=IRON)
    for y in np.arange(1.1, 1.7, .09):
        m.box((.62, y, -.2), (.4, .02, .36), CHROME, .004, tint=ALU)
    m.solid((0, .5, 0), (1.56, 1, .74), tag='stove')


def pot(m, o, r=.13, h=.15, tint=COPPER):
    with m.at(o):
        m.lathe([(0, 0), (r - .01, 0), (r, .012), (r, h), (r + .008, h + .004), (r - .008, h + .004), (r - .012, .02), (0, .018)], METAL, 18, tint=tint)
        for s in (-1, 1):
            m.tube([(s * r, h * .75, -.03), (s * (r + .045), h * .8, 0), (s * r, h * .75, .03)], .009, METAL, 6, tint=BRASS, spline=8)


def fridge(m, name):
    """Lodówka z zaokrągloną obudową. Drzwi są osobną częścią, a w środku świeci światło i stoją półki."""
    c = lin(.42, .6, .56)
    w, h, d = .92, 1.9, .66
    for s in (-1, 1):
        m.box((s * (w / 2 - .035), h / 2 + .05, 0), (.07, h, d), PLASTIC, .025, tint=c)
    m.box((0, h + .02, 0), (w, .07, d), PLASTIC, .025, tint=c)
    m.box((0, .1, 0), (w, .1, d), PLASTIC, .02, tint=c)
    m.box((0, h / 2 + .05, -d / 2 + .03), (w - .1, h - .05, .05), PLASTIC, .006, tint=lin(.7, .72, .7))
    m.box((0, h - .03, .05), (.4, .02, .1), GLOW, .006, tint=(.85, .95, 1.))
    for y in (.5, .88, 1.26, 1.58):
        m.box((0, y, -.02), (w - .14, .016, d - .12), CHROME, .004, tint=ALU)
    for k, (x, y) in enumerate(((-.25, .508), (-.1, .508), (.1, .508), (.26, .508), (-.22, 1.268), (.22, 1.268))):
        bottle(m, (x, y, .05), k * 2 + 1, .85)
    for x, y, t in ((-.2, .89, RED_), (.05, .89, CREAM_), (.24, .89, GREEN_), (0., 1.59, lin(.6, .4, .1))):
        m.box((x, y + .06, .04), (.17, .11, .2), PLASTIC, .014, tint=t)
    for s in (-1, 1):
        m.tube([(s * .36, 0, .22), (s * .36, .06, .22)], .03, METAL, 7, tint=IRON)
    m.solid((0, 1, 0), (w, 2, d), tag='fridge')
    with m.on(name, (-w / 2 + .02, 0, d / 2)):
        m.box((0, h / 2 + .06, d / 2 + .04), (w, h - .06, .07), PLASTIC, .03, tint=c)
        m.box((0, h / 2 + .06, d / 2), (w - .1, h - .2, .014), PLASTIC, .004, tint=lin(.66, .68, .66))
        m.boxes([(0, y, d / 2 - .045) for y in (.55, .95, 1.35)], (w - .2, .05, .08), CHROME, .008, tint=ALU)
        m.tube([(w / 2 - .09, .95, d / 2 + .11), (w / 2 - .09, 1.35, d / 2 + .11)], .017, CHROME, 9, tint=ALU)
        for y in (.97, 1.33):
            m.tube([(w / 2 - .09, y, d / 2 + .07), (w / 2 - .09, y, d / 2 + .11)], .012, METAL, 6, tint=BRASS)
        leds(m, [(-.3, 1.72, d / 2 + .078)], TEAL, .014, .9)


def sink(m):
    m.box((0, .955, 0), (.6, .02, .44), CHROME, .008, tint=ALU)
    m.box((0, .962, .01), (.48, .012, .32), PLASTIC, .004, tint=lin(.05, .06, .065))
    m.tube([(0, .96, -.16), (0, 1.2, -.16), (0, 1.24, -.08), (0, 1.17, -.02)], .016, METAL, 8, tint=BRASS, spline=12)
    for s in (-1, 1):
        m.tube([(s * .1, .96, -.16), (s * .1, 1.01, -.16)], .018, METAL, 8, tint=COPPER)


def fireplace(m, name, w=1.9):
    """Kominek przed trzonem komina: kamienna rama, ruszt, żar i drewniany gzyms. Płomień jest osobną częścią."""
    d = .46
    r = np.random.default_rng(4)
    for s in (-1, 1):
        for k in range(5):
            m.rock((s * (w / 2 - .2), .14 + k * .25, .0), (.46, .28, .5), 900 + k + (s > 0) * 9, STONE, r.uniform(.86, 1.12), 6)
    for k in range(4):
        m.rock(((k - 1.5) * .42, 1.36, .0), (.46, .3, .5), 930 + k, STONE, r.uniform(.86, 1.12), 6)
    m.box((0, 1.56, .04), (w + .24, .1, .62), WOOD, .02, tint=DARK_)
    m.box((0, .04, .3), (w + .1, .08, .9), LIME, .02, tint=(.8, .76, .7))
    m.box((0, .7, -.2), (w - .6, 1.2, .04), BRICK, .004, tint=(.42, .32, .28))
    for x in np.linspace(-.42, .42, 7):
        m.tube([(x, .16, -.14), (x, .16, .2)], .014, METAL, 6, tint=IRON)
    for z in (-.12, .18):
        m.tube([(-.48, .16, z), (.48, .16, z)], .016, METAL, 6, tint=IRON)
        for s in (-1, 1):
            m.tube([(s * .48, .08, z), (s * .48, .3, z)], .02, METAL, 7, tint=IRON)
    for k in range(3):
        m.tube([(-.36, .2 + .07 * (k == 2), -.06 + k * .1 - .12 * (k == 2)), (.36, .22 + .07 * (k == 2), -.02 + k * .1 - .12 * (k == 2))], .05, OAK, 9, tint=(.5, .4, .34), caplayer=RINGS)
    n = 26
    m.boxes(np.c_[r.uniform(-.4, .4, n), r.uniform(.1, .15, n), r.uniform(-.14, .18, n)], (.07, .05, .06), GLOW, .012, np.array([rot(*r.uniform(0, 90, 3)) for _ in range(n)]), tint=WARMTH * .9, vary=.4)
    m.solid((0, .7, .2), (w + .1, 1.6, .9), tag='fireplace')
    with m.on(name, (0, .22, .02)):
        for k, (x, h, z) in enumerate(((-.2, .34, .02), (.02, .5, 0), (.2, .38, .03), (-.08, .27, .08), (.12, .25, .09))):
            q = np.linspace(0, 1, 7)
            m.tube(np.c_[x + .03 * np.sin(q * 4 + k), .22 + h * q, np.full(7, z)], .068 * np.sin(np.pi * (.22 + .78 * q)) + .002, GLOW, 7, tint=np.array((1., .46 + .08 * (k % 3), .08)) * (.9 + .1 * (k % 2)), cap=False)


def clock(m, hour, minute):
    """Zegar ścienny: tarcza z dwunastoma lampkami i dwie wskazówki, które przestawia gra."""
    a = np.linspace(0, 2 * np.pi, 33)
    m.tube([(0, 0, .0), (0, 0, .05)], .34, WOOD, 30, tint=DARK_)
    m.tube([(0, 0, .05), (0, 0, .056)], .3, PLASTIC, 30, tint=lin(.7, .64, .5))
    m.tube(np.c_[.32 * np.cos(a), .32 * np.sin(a), np.full(33, .056)], .026, METAL, 8, tint=BRASS, cap=False)
    for k in range(12):
        q = k * np.pi / 6
        big = k % 3 == 0
        m.box((.245 * np.sin(q), .245 * np.cos(q), .06), (.024 if big else .014, .06 if big else .034, .008), PLASTIC, .002, a=(0, 0, -30 * k), tint=RUBBER)
    with m.on(hour, (0, 0, .066)):
        m.box((0, .07, .068), (.026, .17, .008), METAL, .003, tint=IRON)
    with m.on(minute, (0, 0, .076)):
        m.box((0, .1, .078), (.018, .25, .008), METAL, .003, tint=IRON)
        m.tube([(0, 0, .07), (0, 0, .092)], .022, METAL, 9, tint=BRASS)


def radio(m, knob):
    """Radio lampowe: drewniana skrzynka, siatka głośnika, skala i fizyczny włącznik."""
    m.box((0, .2, 0), (.62, .38, .26), WOOD, .05, tint=OAK_)
    m.box((-.12, .22, .132), (.3, .26, .012), FABRIC, .01, tint=(.8, .66, .42))
    m.boxes([(-.12, y, .14) for y in (.13, .19, .25, .31)], (.29, .012, .01), METAL, .003, tint=BRASS)
    m.box((.17, .28, .134), (.17, .1, .014), PLASTIC, .006, tint=lin(.05, .04, .02))
    for x in (.12, .22):
        m.tube([(x, .11, .13), (x, .11, .165)], .03 if x < .2 else .001, METAL, 10, tint=BRASS)
    for s in (-1, 1):
        m.box((s * .24, .01, 0), (.05, .03, .2), PLASTIC, .006, tint=RUBBER)
    m.tube([(.24, .38, -.08), (.36, .86, -.12)], .006, CHROME, 5, tint=ALU)
    with m.on(knob, (.225, .11, .13)):
        m.tube([(.225, .11, .13), (.225, .11, .172)], .034, PLASTIC, 12, tint=RUBBER)
        m.box((.225, .13, .174), (.008, .026, .006), PLASTIC, .001, tint=CREAM_)


def television(m, screen):
    """Telewizor z lat sześćdziesiątych: fornirowana skrzynia, kineskop w mosiężnej ramie, głośnik, pokrętła i antena.
    Ekran jest osobną płaszczyzną dla obrazu z gry, więc jego środek i wymiary znają też television.ts i inn.ts."""
    front = .235
    # Podstawa: skośne nogi z mosiężnymi końcówkami i półka na gazety.
    for sx in (-1, 1):
        for sz in (-1, 1):
            top, foot = np.array([sx * .44, .5, sz * .15]), np.array([sx * .55, .0, sz * .23])
            m.tube([top, top + (foot - top) * .82], [.03, .02], WOOD, 10, tint=DARK_)
            m.tube([top + (foot - top) * .8, foot], [.021, .015], METAL, 10, tint=BRASS)
        m.beam((sx * .5, .22, -.18), (sx * .5, .22, .18), .025, .025, WOOD, .006, tint=DARK_)
    m.box((0, .22, 0), (1.0, .02, .32), WOOD, .006, tint=OAK_, grain=0)
    for k, tone in enumerate(((.5, .12, .08), (.08, .22, .34), (.5, .42, .2))):
        m.box((-.22 + k * .012, .238 + k * .013, .01), (.3, .012, .22), PAINT, .003, a=(0, 6 * k - 5, 0), tint=lin(*tone))
    # Skrzynia: korpus, jaśniejszy front w listwach i zaokrąglone krawędzie z mosiężną żyłką.
    m.box((0, .93, -.03), (1.3, .92, .46), WOOD, .05, tint=OAK_, grain=0)
    m.box((0, 1.4, -.03), (1.34, .035, .5), WOOD, .014, tint=DARK_, grain=0)
    m.box((0, .465, -.03), (1.34, .035, .5), WOOD, .014, tint=DARK_, grain=0)
    m.box((0, .93, .2), (1.22, .84, .03), WOOD, .012, tint=(.98, .72, .48), grain=0)
    for y in (.512, 1.348):
        m.box((0, y, .218), (1.24, .012, .012), METAL, .003, tint=BRASS)
    for x in (-.62, .62):
        m.box((x, .93, .218), (.012, .848, .012), METAL, .003, tint=BRASS)
    # Kineskop: ciemna maska, zaokrąglona rama z mosiądzu i gumowa uszczelka wokół szkła.
    cx, cy, hw, hh = -.12, .95, .47, .36
    q = np.linspace(0, 2 * np.pi, (49, 33, 17)[m.level])
    ring = lambda w, h, z: np.stack([cx + w * np.sign(np.cos(q)) * np.abs(np.cos(q)) ** .32, cy + h * np.sign(np.sin(q)) * np.abs(np.sin(q)) ** .32, np.full(len(q), z)], -1)
    m.grid(np.array([ring(hw + .035, hh + .035, front - .005), ring(hw + .02, hh + .02, front + .03)]), METAL, BRASS)
    m.grid(np.array([ring(hw + .02, hh + .02, front + .03), ring(hw - .005, hh - .005, front + .028)]), METAL, BRASS)
    m.grid(np.array([ring(hw - .005, hh - .005, front + .028), ring(.435, .325, front + .012)]), PLASTIC, RUBBER)
    m.box((cx, cy, front - .012), (.93, .71, .02), PLASTIC, .004, tint=lin(.012, .016, .016))
    # Kolumna po prawej: skala programów, dwa pokrętła, klawisze i tkanina głośnika za listwami.
    px = .485
    m.box((px, .93, front - .008), (.215, .8, .016), PLASTIC, .012, tint=lin(.03, .028, .026))
    m.box((px, .93, front - .004), (.2, .785, .012), METAL, .008, tint=lin(.3, .27, .22))
    for y, r in ((1.22, .062), (1.045, .05)):
        m.tube([(px, y, front), (px, y, front + .012)], r + .014, METAL, 24, tint=BRASS)
        m.tube([(px, y, front + .01), (px, y, front + .045)], [r, r * .86], PLASTIC, 24, tint=lin(.05, .035, .025))
        m.tube([(px, y, front + .044), (px, y, front + .049)], r * .62, METAL, 20, tint=BRASS)
        m.box((px + r * .42, y + r * .42, front + .05), (.008, r * .7, .006), GLOW, .001, a=(0, 0, -45), tint=np.array(AMBER) * .6)
        if m.level < 2:
            for k in range(12):
                a = np.radians(210 - k * 240 / 11)
                m.box((px + np.cos(a) * (r + .026), y + np.sin(a) * (r + .026), front + .004), (.005, .014, .004), METAL, .001, a=(0, 0, np.degrees(a) - 90), tint=(.95, .92, .84))
    for k in range(4):
        m.box((px - .066 + k * .044, .93, front + .012), (.034, .05, .026), PLASTIC, .006, tint=lin(.62, .56, .44) if k else lin(.4, .06, .03))
    m.box((px + .078, .975, front + .006), (.012, .012, .008), GLOW, .003, tint=np.array(TEAL) * .9)
    m.box((px, .715, front + .002), (.17, .3, .006), FABRIC, .002, tint=(.62, .5, .32))
    for x in np.linspace(-.078, .078, (9, 5, 3)[m.level]):
        m.box((px + x, .715, front + .01), (.007, .3, .014), WOOD, .002, tint=DARK_, grain=1)
    m.box((px, .872, front + .008), (.18, .01, .012), METAL, .002, tint=BRASS)
    m.box((px, .558, front + .008), (.18, .01, .012), METAL, .002, tint=BRASS)
    # Tabliczka stacji pod ekranem.
    m.box((cx, .548, front - .008), (.2, .036, .012), METAL, .004, tint=BRASS)
    if m.level < 2:
        for k, x in enumerate((-.06, -.03, 0, .03, .06)):
            m.box((cx + x, .548, front), (.012 if k % 2 else .006, .018, .006), PLASTIC, .001, tint=lin(.05, .03, .02))
    # Wierzch: serwetka, podstawka anteny z dwoma teleskopami i mała doniczka.
    if m.level < 2:
        c = np.linspace(0, 2 * np.pi, 33)
        lace = np.stack([.24 * np.cos(c) * (1 + .06 * np.cos(c * 12)), np.full(33, 1.4205), -.03 + .17 * np.sin(c) * (1 + .06 * np.cos(c * 12))], -1)
        m.add(np.r_[[[0, 1.4215, -.03]], lace], [(0, i + 1, i) for i in range(1, 33)], np.r_[[[0, 0]], lace[:, [0, 2]]] * 2, FABRIC, None, (1.05, 1.0, .9))
    m.lathe_at((0, 0, -.03), [(.1, 1.42), (.105, 1.435), (.07, 1.465), (.03, 1.475), (0, 1.476)], PLASTIC, 20, RUBBER)
    m.tube([(0, 1.44, -.03), (0, 1.446, -.03)], .107, METAL, 20, tint=BRASS)
    for s in (-1, 1):
        a, b = np.array([s * .03, 1.465, -.03]), np.array([s * .42, 2.03, -.1])
        for k, r in enumerate((.0085, .0065, .0045)):
            m.tube([a + (b - a) * k / 3, a + (b - a) * (k + 1) / 3], r, CHROME, 8, tint=ALU)
        m.lathe_at(tuple(b), [(0, -.014), (.012, -.008), (.014, 0), (.012, .008), (0, .014)], METAL, 10, BRASS)
    m.lathe_at((.45, 1.418, -.05), [(0, 0), (.05, 0), (.066, .085), (.07, .1), (.058, .1), (.054, .08), (0, .08)], CLAY, 16, (.95, .62, .45))
    r = np.random.default_rng(8)
    for k in range((11, 7, 4)[m.level]):
        a, tilt = k * 2.4, r.uniform(.35, .85)
        d = np.array([np.cos(a) * tilt, 1, np.sin(a) * tilt])
        base = np.array([.45, 1.5, -.05])
        m.tube([base, base + d * .07, base + d * np.array([1.5, .9, 1.5]) * .11], [.012, .013, .002], PLASTIC, 6, tint=lin(.06, .3 * r.uniform(.7, 1.2), .08))
    # Tył: wypukła osłona kineskopu ze szczelinami i przewód do gniazdka.
    m.box((-.05, .95, -.285), (.86, .62, .07), PLASTIC, .03, tint=lin(.06, .055, .05))
    for y in np.arange(.74, 1.18, .055):
        m.box((-.05, y, -.322), (.6, .014, .006), PLASTIC, .002, tint=lin(.008, .008, .008))
    m.tube([(.4, .6, -.27), (.44, .3, -.33), (.42, .05, -.34), (.3, .02, -.36)], .011, PLASTIC, 7, tint=RUBBER, spline=14)
    m.solid((0, .7, 0), (1.3, 1.4, .56), tag='tv')
    with m.on(screen, (-.12, .95, .256)):
        n = 9
        u, v = np.meshgrid(np.linspace(-1, 1, n), np.linspace(-1, 1, n))
        P = np.stack([-.12 + u * .44, .95 + v * .33, .252 + .016 * (1 - (u ** 2 + v ** 2) / 2)], -1)
        m.grid(P, PLASTIC, lin(.02, .03, .03), uv=np.stack([(u + 1) / 2, (1 - v) / 2], -1))


POOL = dict(w=2.4, d=1.2, y=.88)


def pool_table(m):
    """Stół bilardowy: sukno, gumowe bandy, sześć łuz i mosiężne narożniki. Wymiary pola zna też gra."""
    w, d, y = POOL['w'], POOL['d'], POOL['y']
    felt = lin(.02, .16, .1)
    for sx in (-1, 0, 1):
        for sz in (-1, 1):
            m.lathe_at((sx * (w / 2 - .12), 0, sz * (d / 2 - .1)), [(0, 0), (.07, 0), (.08, .03), (.05, .1), (.085, .4), (.06, .5), (.09, y - .22), (.1, y - .16)], WOOD, 14, DARK_)
    m.box((0, y - .13, 0), (w + .18, .18, d + .18), WOOD, .02, tint=OAK_)
    m.box((0, y - .02, 0), (w + .04, .04, d + .04), FABRIC, .002, tint=felt, vary=0)
    p = .075
    # Bandy między łuzami, a na nich drewniana rama.
    for s in (-1, 1):
        for q in (-1, 1):
            x0, x1 = q * p, q * (w / 2 - p)
            m.box(((x0 + x1) / 2, y + .02, s * (d / 2 + .02)), (abs(x1 - x0), .045, .05), FABRIC, .012, tint=felt * 1.1, vary=0, grain=0)
        m.box((s * (w / 2 + .02), y + .02, 0), (.05, .045, d - 2 * p), FABRIC, .012, tint=felt * 1.1, vary=0, grain=2)
    for s in (-1, 1):
        m.box((0, y + .022, s * (d / 2 + .115)), (w + .1, .07, .14), WOOD, .016, tint=DARK_, grain=0)
        m.box((s * (w / 2 + .115), y + .022, 0), (.14, .07, d + .1), WOOD, .016, tint=DARK_, grain=2)
        for k in (-3, -2, -1, 1, 2, 3):
            m.box((k * w / 8, y + .059, s * (d / 2 + .115)), (.022, .004, .022), GLOW, .001, a=(0, 45, 0), tint=np.array(TEAL) * .6)
    for x in (-w / 2, 0, w / 2):
        for z in (-d / 2, d / 2):
            c = (x + np.sign(x) * .028, z + np.sign(z) * (.028 if x else .055))
            with m.at((c[0], 0, c[1])):
                m.lathe([(0, y + .001), (.062, y + .001), (.066, y + .06), (.078, y + .064), (.084, y + .05)], METAL, 18, tint=BRASS, flip=False)
                m.lathe([(.0, y + .003), (.06, y + .003)], PLASTIC, 16, tint=lin(.004, .004, .005), flip=False)
                m.lathe([(.07, y - .02), (.075, y - .12), (.05, y - .24), (0, y - .26)], ROPE, 12, tint=(.7, .5, .3), flip=False)
    m.solid((0, .5, 0), (w + .38, 1, d + .38), tag='pool')


def cue_rack(m, cues):
    m.box((0, 1.1, .03), (.8, 1.6, .05), WOOD, .014, tint=DARK_)
    for y in (.5, 1.55):
        m.box((0, y, .09), (.74, .06, .1), WOOD, .012, tint=OAK_)
    for k in range(cues):
        cue(m, (-.28 + k * .14, .42, .1))


def cue(m, o=(0, 0, 0), L=1.42):
    """Kij stoi czubkiem w górę."""
    x, y, z = o
    m.tube([(x, y, z), (x, y + .03, z)], .016, PLASTIC, 9, tint=RUBBER)
    m.tube([(x, y + .03, z), (x, y + .42, z)], [.016, .014], PLASTIC, 9, tint=lin(.12, .02, .02))
    m.tube([(x, y + .42, z), (x, y + .46, z)], .0145, METAL, 9, tint=BRASS)
    m.tube([(x, y + .46, z), (x, y + L - .02, z)], [.0135, .0065], WOOD, 9, tint=LIGHT_)
    m.tube([(x, y + L - .02, z), (x, y + L, z)], .0065, PLASTIC, 8, tint=lin(.1, .25, .5))


DARTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]
#: Promienie pól: środek, zewnętrzny środek, potrójne i podwójne.
RINGS_ = [.0085, .021, .13, .142, .213, .225]
DART_SCALE = 1.35


def dartboard(m):
    """Tarcza o prawdziwych proporcjach, 1,35 raza większa, w drewnianej szafce z numerami."""
    k = DART_SCALE
    m.box((0, 0, .02), (.92, .92, .04), WOOD, .02, tint=DARK_)
    m.tube([(0, 0, .04), (0, 0, .06)], .29 * k, PLASTIC, 40, tint=RUBBER)
    seg = lambda a0, a1, r0, r1, t, z=.0615: m.grid(np.array([[(r * np.sin(a), r * np.cos(a), z) for a in np.linspace(a0, a1, 4)] for r in (r0 * k, r1 * k)]), PLASTIC, t, flip=False)
    dark, pale, red, green = lin(.012, .012, .014), lin(.6, .5, .32), lin(.45, .03, .03), lin(.02, .2, .08)
    for i in range(20):
        a0, a1 = (i - .5) * np.pi / 10, (i + .5) * np.pi / 10
        even = i % 2 == 0
        for r0, r1, t in ((.021, .13, dark if even else pale), (.13, .142, red if even else green), (.142, .213, dark if even else pale), (.213, .225, red if even else green)):
            seg(a0, a1, r0, r1, t)
        n = str(DARTS[i])
        a = i * np.pi / 10
        c = np.array([.258 * k * np.sin(a), .258 * k * np.cos(a), .063])
        if all(ch in '01' for ch in n) or m.level == 0:
            digits_flat(m, n, c, .034 * k)
    m.lathe_z(.021 * k, .0622, green)
    m.lathe_z(.0085 * k, .063, red)
    for r in (.13, .142, .213, .225):
        a = np.linspace(0, 2 * np.pi, 41)
        m.tube(np.c_[r * k * np.sin(a), r * k * np.cos(a), np.full(41, .0625)], .0016, CHROME, 4, tint=ALU, cap=False)


SEG7 = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgedc', '7': 'abc', '8': 'abcdefg', '9': 'abcdfg'}


def digits_flat(m, text, c, h, tint=None, layer=PLASTIC):
    """Cyfry z siedmiu kresek, czytelne w każdym wariancie."""
    tint = lin(.75, .72, .65) if tint is None else tint
    w = h * .55
    t = h * .13
    for i, ch in enumerate(text):
        x = c[0] + (i - (len(text) - 1) / 2) * w * 1.5
        for s in SEG7[ch]:
            dx, dy, hor = dict(a=(0, .5, 1), b=(.5, .25, 0), c=(.5, -.25, 0), d=(0, -.5, 1), e=(-.5, -.25, 0), f=(-.5, .25, 0), g=(0, 0, 1))[s]
            m.box((x + dx * w, c[1] + dy * h, c[2]), (w if hor else t, t if hor else h * .5, .002), layer, 0, tint=tint, vary=0)


CHESS = dict(square=.092, y=.965)


def chess_table(m):
    q, y = CHESS['square'], CHESS['y']
    leg_base(m, h=.88, r=.34)
    m.box((0, .915, 0), (1.06, .05, 1.06), WOOD, .016, tint=DARK_)
    m.box((0, .95, 0), (q * 8 + .07, .028, q * 8 + .07), WOOD, .008, tint=OAK_)
    for i in range(8):
        for k in range(8):
            light = (i + k) % 2 == 1
            m.box(((i - 3.5) * q, y - .003, (k - 3.5) * q), (q - .002, .006, q - .002), WOOD, 0, tint=(1.3, 1.08, .8) if light else (.42, .27, .2), vary=.05)
    leds(m, [(s * (q * 4 + .06), .952, t * (q * 4 + .06)) for s in (-1, 1) for t in (-1, 1)], TEAL, .009, .6)
    m.solid((0, .5, 0), (1.06, .96, 1.06), tag='chess')


def crate(m, o, s=(.6, .4, .44), tint=OAK_):
    with m.at(o):
        w, h, d = s
        for y in np.linspace(h * .17, h * .83, 3):
            for z in (-1, 1):
                m.box((0, y, z * (d / 2 - .012)), (w, h / 3 - .02, .022), WOOD, .006, tint=tint, vary=.15)
            for x in (-1, 1):
                m.box((x * (w / 2 - .012), y, 0), (.022, h / 3 - .02, d - .05), WOOD, .006, tint=tint, vary=.15, grain=2)
        m.box((0, .015, 0), (w - .03, .025, d - .03), WOOD, .004, tint=tint)
        for x in (-1, 1):
            for z in (-1, 1):
                m.box((x * (w / 2 - .035), h / 2, z * (d / 2 - .035)), (.05, h, .05), WOOD, .008, tint=DARK_, grain=1)


def rug(m, w, d, tint=(.62, .2, .14), edge=(.9, .74, .46)):
    m.box((0, .008, 0), (w, .016, d), FABRIC, .006, tint=edge, vary=0)
    m.box((0, .014, 0), (w - .16, .014, d - .16), FABRIC, .004, tint=tint, vary=0)
    n = round((w - .5) / .32)
    m.boxes([((k + .5) * (w - .5) / n - (w - .5) / 2, .02, 0) for k in range(n)], (.1, .008, .1), FABRIC, .001, np.array([rot(0, 45, 0)] * n), tint=edge, vary=.05)


def notice_board(m):
    """Tablica z obrazkami okolicy. Nie rozdaje zadań."""
    m.box((0, 0, .02), (1.3, .85, .04), WOOD, .012, tint=DARK_)
    m.box((0, 0, .042), (1.18, .73, .01), FABRIC, .002, tint=(.72, .56, .38))
    plates(m, [(-.32, .1, .048)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .42, .4, .006, 'photo', flat=True)
    plates(m, [(.16, .14, .048)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .32, .28, .006, 'solar', flat=True)
    plates(m, [(.36, -.18, .05)], (1, 0, 0), (0, 1, 0), (0, 0, 1), .3, .22, .006, 'window', flat=True)
    bolts(m, [(-.32, .28, .058), (.16, .27, .058), (.36, -.09, .058)], .014, tint=RED_)


def shelf_unit(m, w, h=2., d=.42, rows=4, tint=OAK_):
    """Otwarty regał. Zwraca wysokości półek."""
    for s in (-1, 1):
        for z in (-1, 1):
            m.box((s * (w / 2 - .03), h / 2, z * (d / 2 - .03)), (.06, h, .06), METAL, .01, tint=IRON, grain=1)
    ys = np.linspace(.12, h - .3, rows)
    for y in ys:
        m.box((0, y, 0), (w - .02, .035, d), WOOD, .008, tint=tint, grain=0)
        m.box((0, y, d / 2 - .008), (w - .1, .045, .02), METAL, .005, tint=BRASS)
    m.box((0, h / 2, -d / 2 + .01), (w - .08, h - .1, .015), WOOD, .003, tint=DARK_, grain=0)
    m.solid((0, h / 2, 0), (w, h, d), tag='shelf')
    return ys + .018


def _lathe_at(self, o, prof, layer, segs, tint):
    with self.at(o):
        self.lathe(prof, layer, segs, tint=tint)


def _lathe_z(self, r, z, tint):
    a = np.linspace(0, 2 * np.pi, 19)
    self.grid(np.array([[(q * np.sin(t), q * np.cos(t), z) for t in a] for q in (0, r)]), PLASTIC, tint)


Model.lathe_at, Model.lathe_z = _lathe_at, _lathe_z
