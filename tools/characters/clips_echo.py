"""Ruch Echo: spokojny i ostrożny. Laska jest trzecim punktem podparcia, a latarnia dogania ciało."""
from acting import *
from motion import drift, spring
from echo import J, STAFF

GRIP = STAFF + np.array([0, .866, 0])
# Dłoń od zewnątrz trzonu, palce owijają go z przodu.
FD, PD, POLE = (.55, .10, .83), (-.83, 0, .55), (.35, -1, -.55)
UPPER, LOWER = 40, 20        # powieki w spokoju, w stopniach domknięcia
LEFT_FOOT, RIGHT_FOOT = (.010, 0, .016, 0, 13, 0), (-.010, 0, -.012, 0, -13, 0)

STANCE = {
    'cog': (0, -.0075, -.002), 'pelvis': (0, 0, 0), 'spine': (1, 0, 0), 'chest': (2, 0, 0), 'neck': (5, 0, 0), 'head': (1, 0, 0),
    'foot_L': LEFT_FOOT, 'foot_R': RIGHT_FOOT,
    'arm_R': (5, 9, 4), 'elbow_R': 17, 'fore_R': 0, 'wrist_R': (4, 0, 0), 'grip_R': 'relaxed',
    'arm_L': (5, 9, 4), 'elbow_L': 17, 'grip_L': 'rod',
    'ik_L': 1, 'on_L': 'Staff', 'reach_L': GRIP, 'fingers_dir_L': FD, 'palm_dir_L': PD, 'pole_L': POLE,
    **{f'bone:Lid_Upper_{k}': (UPPER, 0, 0) for k in 'LR'}, **{f'bone:Lid_Lower_{k}': (-LOWER, 0, 0) for k in 'LR'},
}


def after(r):
    r.hang('Lantern_Ring', .125, .34)
    r.hang('Lantern', .060, .42)


reel = Reel(STANCE, after)
clip = reel.clip


def eyes(t, gaze=(0, 0), blink=(), upper=UPPER, lower=LOWER, iris=1.0, slant=0.0, focus=0.0):
    """Spojrzenie (góra-dół, bok), mrugnięcia w podanych chwilach, powieki i przesłona."""
    n = len(t)
    up, low = np.broadcast_to(upper, n).astype(float), np.broadcast_to(lower, n).astype(float)
    shut = np.zeros(n)
    for b in blink:
        shut = np.maximum(shut, bump(t, b, b + .09, b + .13, b + .27))
    up, low = up + (93 - up) * shut, low + (93 - low) * shut
    gaze = np.asarray(gaze, float)
    gx, gy = (gaze[:, 0], gaze[:, 1]) if gaze.ndim == 2 else (gaze[0], gaze[1])
    out = {}
    for k, s in (('L', 1), ('R', -1)):
        out[f'bone:Eye_{k}'] = vec(np.broadcast_to(gx, n), gy, 0)
        out[f'bone:Lid_Upper_{k}'] = vec(up, 0, np.broadcast_to(slant, n) * s)
        out[f'bone:Lid_Lower_{k}'] = vec(-low, 0, 0)
        out[f'scale:Iris_{k}'] = np.repeat(np.broadcast_to(iris, n)[:, None], 3, 1)
        out[f'bone:Focus_{k}'] = vec(np.zeros(n), 0, np.broadcast_to(focus, n) * s)
        out[f'move:Focus_{k}'] = vec(np.zeros(n), 0, np.broadcast_to(focus, n) * .00010)
    return out


def breathe(t, T, count=1, amount=1.0):
    """Oddech: klatka, barki i ciężar ciała. Zwraca przesunięcia do dodania."""
    b = wave(t, T / count, -.25)
    return {'cog': vec(.0022 * wave(t, T, .1) * amount, -.0075 + .0016 * b * amount, -.002), 'chest': vec(2 - 1.3 * b * amount, 0, .6 * wave(t, T, .1)),
            'spine': vec(1 - .5 * b * amount, 0, 0), 'pelvis': vec(0 * t, 0, -.7 * wave(t, T, .1)),
            'shoulder_R': vec(0 * t, 0, -1.4 * b * amount), 'arm_R': vec(5 + .8 * b, 9 + .8 * b, 4)}


@clip('Echo_Idle', 6.0, True, emotion='Neutral')
def idle(t, T):
    c = breathe(t, T, 2)
    c['neck'] = vec(5 + .8 * wave(t, T / 2, -.1), 0, 0)
    c['head'] = vec(1 + drift(t, T, 3), 2.2 * drift(t, T, 5), 2.2 + 1.6 * wave(t, T, .3))
    c.update(eyes(t, vec(drift(t, T, 8) * 1.5, drift(t, T, 9) * 3), (1.35, 4.65), iris=1 + .03 * wave(t, T, .4)))
    return c


@clip('Echo_Idle_LookAround', 7.0, emotion='Curious')
def look_around(t, T):
    c = breathe(t, T, 2)
    yaw = keys(t, (0, 0), (.5, 0), (1.5, 30), (2.7, 32), (4.0, -30), (5.3, -31), (6.4, 0), (7, 0))
    lead = keys(t, (0, 0), (.3, 0), (.9, 13), (1.7, 3), (2.7, 0), (3.2, -14), (4.2, -3), (5.3, 0), (5.7, 10), (6.4, 0), (7, 0))
    c['chest'] = add(c['chest'], vec(0 * t, yaw * .22, 0))
    c['neck'] = vec(5 + 0 * t, yaw * .35, 0)
    c['head'] = vec(keys(t, (0, 1), (1.6, -3), (2.7, -3), (4.1, 5), (5.3, 5), (7, 1)), yaw * .65, keys(t, (0, 2), (1.8, 7), (2.7, 6), (4.3, -7), (5.3, -6), (7, 2)))
    c.update(eyes(t, vec(-2 + 0 * t, lead), (.45, 2.95, 5.45), upper=keys(t, (0, UPPER), (1.5, 28), (5.3, 28), (7, UPPER)), iris=keys(t, (0, 1), (1.7, .86), (2.6, .86), (4.2, 1.1), (5.3, 1.1), (7, 1))))
    return c


@clip('Echo_Idle_AdjustLantern', 6.4, emotion='Neutral')
def adjust(t, T):
    """Prawa dłoń sięga do latarni, uspokaja ją i delikatnie obraca."""
    c = breathe(t, T, 2, .6)
    w = bump(t, .7, 1.8, 4.6, 5.8)
    lamp = STAFF + np.array([.075, 1.004, .062])
    # Echo przysuwa latarnię do siebie, więc trzon obraca się i pochyla.
    turn = w * -112
    c['bone:Staff'] = vec(w * 3, turn, w * 5)
    c['reach_L'] = GRIP
    c['fingers_dir_L'] = _turned(FD, -turn)
    c['palm_dir_L'] = _turned(PD, -turn)
    c['pole_L'] = _turned(POLE, -turn)
    nudge = keys(t, (0, 0), (2.2, 0), (2.7, 1), (3.1, .2), (3.6, .9), (4.1, 0), (T, 0))
    c['ik_R'] = w
    c['reach_R'] = vec(.150 + .006 * nudge, .986 + .010 * nudge, .205 + 0 * t)
    c['fingers_dir_R'], c['palm_dir_R'], c['pole_R'] = (.35, .92, .1), (.75, -.1, .25), (-.7, -1, .1)
    c['grip_R'] = hands(t, (0, 'relaxed'), (1.5, 'open'), (2.1, 'cup'), (4.3, 'cup'), (4.9, 'open'), (T, 'relaxed'))
    c['chest'] = add(c['chest'], vec(3 * w, 16 * w, 0))
    c['neck'] = vec(5 + 2 * w, 14 * w, 0)
    c['head'] = vec(1 - 7 * w, 9 * w, 2 + 8 * w)
    c.update(eyes(t, vec(-6 * w, 5 * w), (.6, 3.3, 5.5), iris=1 - .16 * w, focus=nudge * 14 * w))
    _ = lamp
    return c


def _turned(v, angle):
    m = ry(angle)
    return np.einsum('nij,j->ni', m, np.asarray(v, float))


@clip('Echo_Idle_LookAtSky', 7.0, emotion='Thinking')
def sky(t, T):
    c = breathe(t, T, 2)
    w = bump(t, .6, 2.2, 5.0, 6.5)
    c['spine'] = vec(1 - 4 * w, 0, 0)
    c['chest'] = add(c['chest'], vec(-7 * w, -6 * w, 0))
    c['neck'] = vec(5 - 16 * w, -8 * w, 0)
    c['head'] = vec(1 - 17 * w + drift(t, T, 4) * w, -9 * w + keys(t, (0, 0), (3, 0), (4.4, 7), (T, 0)) * w, 2 + 5 * w)
    c['cog'] = add(c['cog'], vec(0 * t, 0, -.004 * w))
    c.update(eyes(t, vec(-9 * w, keys(t, (0, 0), (2.4, -5), (3, -4), (4.4, 8), (T, 0))), (.5, 2.9, 6.2), upper=UPPER - 26 * w, iris=1 + .20 * w))
    return c


def _gait(t, T, planted):
    stride, lift = .56, .052
    c = walk_feet(t, T, stride, lift, width=.006, toe_up=15, heel_up=36, stance=.61, yaw=6)
    # Lewa stopa dotyka ziemi w t = 0; w połowie kroku ciało jest najwyżej.
    c['cog'] = vec(.010 * wave(t, T, -.055), -.020 + .0085 * np.cos(4 * np.pi * (t / T - .33)), .004)
    c['pelvis'] = vec(2 + 0 * t, -7 * np.cos(2 * np.pi * t / T), -2.6 * wave(t, T, -.02))
    c['spine'] = vec(2 + 0 * t, 5 * np.cos(2 * np.pi * (t / T - .03)), 1.6 * wave(t, T, -.05))
    c['chest'] = vec(3 + 1.0 * np.cos(4 * np.pi * (t / T - .08)), 6.5 * np.cos(2 * np.pi * (t / T - .05)), 1.0 * wave(t, T, -.08))
    c['neck'] = vec(4 - .8 * np.cos(4 * np.pi * (t / T - .14)), -3 * np.cos(2 * np.pi * (t / T - .07)), 0)
    c['head'] = vec(0 - 1.6 * np.cos(4 * np.pi * (t / T - .17)), -2.2 * np.cos(2 * np.pi * (t / T - .10)), -1.6 * wave(t, T, -.12))
    swing = np.cos(2 * np.pi * (t / T - .02))
    c['arm_R'] = vec(5 + 19 * swing, 8 + 1.5 * wave(t, T, .1), 4)
    c['elbow_R'] = 20 + 9 * np.cos(2 * np.pi * (t / T - .10))
    c['wrist_R'] = vec(4 + 6 * np.cos(2 * np.pi * (t / T - .20)), 0, 0)
    c['shoulder_R'] = vec(0 * t, -4 * swing, 0)
    if planted:
        # Laska dotyka ziemi razem z prawą stopą i cofa się z prędkością marszu.
        p = (t / T + .5) % 1.0
        on = .56
        half = stride * on / 2
        h = np.clip((p - on) / (1 - on), 0, 1)
        v = -stride * (1 - on)
        air = -half * (1 + 2 * h) * (1 - h) ** 2 + v * h * (1 - h) ** 2 + half * h ** 2 * (3 - 2 * h) + v * h ** 2 * (h - 1)
        z = np.where(p < on, half - stride * p, air)
        up = np.where(p < on, 0, .040 * np.sin(np.pi * h) ** 1.4)
        # Górna część trzonu zostaje przy dłoni, więc laska kołysze się wokół uchwytu.
        hand = -.028 + .32 * z
        tilt = np.degrees(np.arctan2(hand - z, .866))
        c['move:Staff'] = vec(.012 + 0 * t, up, z + .010)
        c['bone:Staff'] = vec(tilt, 0, -1.5 + 0 * t)
    else:
        # Laska niesiona nad ziemią, lekko pochylona do przodu.
        c['move:Staff'] = vec(.010 + .004 * wave(t, T, .1), .046 + .006 * np.cos(4 * np.pi * (t / T - .36)), .018 - .020 * swing)
        c['bone:Staff'] = vec(9 - 3.5 * swing, 0, -3 + 1.0 * wave(t, T, .1))
    c.update(eyes(t, vec(1 + 0 * t, 0), (), iris=1.0))
    return c


@clip('Echo_Walk', 1.2, True, emotion='Neutral', speed=.56 / 1.2)
def walk(t, T):
    return _gait(t, T, False)


@clip('Echo_WalkWithStaff', 1.2, True, emotion='Neutral', speed=.56 / 1.2, markers=((.60, 'staff'),))
def walk_staff(t, T):
    return _gait(t, T, True)


@clip('Echo_FollowPlayer', 32 / 30, True, emotion='Curious', speed=.58 / (32 / 30))
def follow(t, T):
    c = _gait(t, T, False)
    c.update(walk_feet(t, T, .58, .056, width=.006, toe_up=16, heel_up=38, stance=.60, yaw=6))
    c['neck'] = add(c['neck'], (5, 0, 0))
    c['head'] = add(c['head'], (4, 0, 3))
    c.update(eyes(t, vec(5 + 0 * t, 0), (), upper=32, iris=1.06))
    return c


def _turn(t, T, angle):
    body, c = turning(J['ankle'][0], t, T, angle, 2, .034, LEFT_FOOT, RIGHT_FOOT)
    s = np.sign(angle)
    ahead = keys(t, (0, 0), (.22 * T, 1), (.62 * T, .45), (T, 0)) * s
    c['neck'] = vec(5 + 0 * t, 13 * ahead, 0)
    c['head'] = vec(1 + 3 * np.abs(ahead), 20 * ahead, 2 - 3 * ahead)
    c['chest'] = vec(2 + 0 * t, 9 * ahead, 0)
    c['cog'] = vec(-.010 * wave(t, T) * s, -.0075 - .007 * np.sin(np.pi * t / T), -.002)
    # Laska stoi, dopóki ciało się nie obróci, potem robi jeden krok.
    move = bump(t, .34 * T, .74 * T)
    rel = angle * move - body
    a = np.radians(rel)
    x, z = STAFF[0], STAFF[2]
    c['move:Staff'] = vec(x * np.cos(a) + z * np.sin(a) - x, .05 * np.sin(np.pi * np.clip((t - .34 * T) / (.40 * T), 0, 1)) ** 1.3, -x * np.sin(a) + z * np.cos(a) - z)
    c['bone:Staff'] = vec(0 * t, rel * .4, 0)
    c.update(eyes(t, vec(0 * t, 12 * keys(t, (0, 0), (.12 * T, 1), (.5 * T, 0), (T, 0)) * s), (.10 * T,)))
    return c


@clip('Echo_TurnLeft', 1.7, emotion='Neutral', turn=90)
def turn_left(t, T):
    return _turn(t, T, 90)


@clip('Echo_TurnRight', 1.7, emotion='Neutral', turn=-90)
def turn_right(t, T):
    return _turn(t, T, -90)


@clip('Echo_Talk', 6.0, True, emotion='Talking')
def talk(t, T):
    c = breathe(t, T, 2, .8)
    a = keys(t, (0, 0), (.5, 1), (1.5, .75), (2.1, 0.05), (2.6, .1), (3.2, 1), (3.8, .7), (4.4, .95), (5.3, 0), (T, 0), loop=T)
    b = keys(t, (0, 0), (.55, .2), (1.3, 1), (2.1, 0), (3.2, 0), (4.4, 1), (5.3, 0), (T, 0), loop=T)
    c['arm_R'] = vec(5 + 26 * a, 9 + 9 * a + 8 * b, 4 - 30 * a)
    c['elbow_R'] = 17 + 62 * a - 14 * b
    c['fore_R'] = -46 * a - 14 * b
    c['wrist_R'] = vec(4 - 16 * b, 8 * a, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.6, 'cup'), (1.3, 'open'), (2.2, 'relaxed'), (3.2, 'pinch'), (4.4, 'open'), (5.4, 'relaxed'), (T, 'relaxed'), loop=T)
    c['chest'] = add(c['chest'], vec(2 * a, 5 * b - 3 * a, 0))
    nod = keys(t, (0, 0), (.45, 4), (.8, -1), (1.3, 3), (1.7, 0), (3.1, 0), (3.4, 5), (3.8, 0), (4.4, 4), (4.9, 0), (T, 0), loop=T)
    c['neck'] = vec(7 + nod * .5, 0, 0)
    c['head'] = vec(4 + nod, 5 * wave(t, T, .1), 3 + 5 * wave(t, T, .45))
    c.update(eyes(t, vec(5 + 0 * t, 2 * drift(t, T, 6)), (.95, 2.95, 5.2), upper=UPPER - 8 * a, iris=1 + .07 * a))
    return c


@clip('Echo_Listen', 5.0, True, emotion='Listening')
def listen(t, T):
    c = breathe(t, T, 2, .7)
    nod = keys(t, (0, 0), (1.5, 0), (1.85, 7), (2.2, 1), (2.5, 5), (2.95, 0), (T, 0), loop=T)
    c['spine'] = vec(4 + 0 * t, 0, 0)
    c['chest'] = add(c['chest'], (4, 0, 0))
    c['neck'] = vec(10 + nod * .4, 0, 0)
    c['head'] = vec(7 + nod, 3, 11 + 1.2 * wave(t, T))
    c.update(eyes(t, vec(6 + 0 * t, -2), (.9, 3.4), upper=30, lower=16, iris=1.10 + .02 * wave(t, T / 2)))
    return c


@clip('Echo_Greet', 3.4, emotion='Happy')
def greet(t, T):
    """Ręka do serca i lekki ukłon."""
    c = {}
    w = bump(t, .15, .85, 2.3, 3.1)
    bow = bump(t, .75, 1.35, 1.7, 2.4)
    c['ik_R'] = w
    c['on_R'] = 'Torso'
    c['reach_R'] = (-.012, .872, .098)
    c['fingers_dir_R'], c['palm_dir_R'], c['pole_R'] = (.90, .32, .10), (.05, 0, -1), (-1, -.55, .15)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.8, 'flat'), (2.4, 'flat'), (T, 'relaxed'))
    c['cog'] = vec(0 * t, -.0075 - .003 * bow, -.002 - .012 * bow)
    c['pelvis'] = vec(5 * bow, 0, 0)
    c['spine'] = vec(1 + 9 * bow, 0, 0)
    c['chest'] = vec(2 - 3 * bump(t, .1, .5, .6, 1.1) + 9 * bow, 5 * w, 0)
    c['neck'] = vec(5 + 5 * bow, 0, 0)
    c['head'] = vec(1 - 3 * bump(t, .1, .5, .6, 1.0) + 5 * bow, -3 * w, 2 + 6 * w)
    c.update(eyes(t, vec(3 * w - 5 * bow, 0), (1.1,), upper=UPPER - 6 * w, lower=LOWER + 24 * w, iris=1 + .12 * w))
    return c


@clip('Echo_PointDirection', 3.6, emotion='Neutral', markers=((1.1, 'point'),))
def point(t, T):
    w = bump(t, .35, 1.05, 2.5, 3.3)
    wind = bump(t, .05, .35, .40, .8)
    c = {'ik_R': bump(t, .15, .9, 2.6, 3.4)}
    c['reach_R'] = vec(-.200 - .075 * w + .06 * wind, .760 + .165 * w, .120 + .085 * w - .05 * wind)
    c['fingers_dir_R'] = vec(-.45 - .3 * w, -.55 + .62 * w, .75 + 0 * t)
    c['palm_dir_R'], c['pole_R'] = vec(.75 - .3 * w, -.30 - .7 * w, .3 + 0 * t), (-.5, -1, -.2)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.5, 'cup'), (1.0, 'point'), (2.6, 'point'), (T, 'relaxed'))
    c['chest'] = vec(2 - 2 * w, 9 * wind - 13 * w, 0)
    look = keys(t, (0, 0), (.3, 0), (.95, 1), (1.55, 1), (2.0, .05), (2.7, .05), (T, 0))
    c['neck'] = vec(5 - 3 * look, -14 * look, 0)
    c['head'] = vec(1 - 3 * look, -26 * look, 2 + 3 * w)
    c['pelvis'] = vec(0 * t, -4 * w, 0)
    c.update(eyes(t, vec(-1 * look, -12 * keys(t, (0, 0), (.2, 0), (.5, 1), (1.2, .2), (1.6, .2), (1.8, -.4), (2.3, 0), (T, 0))), (.35, 1.75), upper=UPPER - 8 * w))
    return c


@clip('Echo_InviteFollow', 3.4, emotion='Happy', markers=((1.3, 'invite'),))
def invite(t, T):
    w = bump(t, .2, .8, 2.4, 3.2)
    pull = keys(t, (0, 0), (.9, 0), (1.3, 1), (1.65, .1), (2.05, 1), (2.5, .3), (T, 0))
    c = {'arm_R': vec(5 + 40 * w - 8 * pull, 9 + 24 * w, 4 - 22 * w), 'elbow_R': 17 + 34 * w + 40 * pull * w, 'fore_R': -70 * w, 'wrist_R': vec(4 + 30 * pull * w, 0, 0)}
    c['grip_R'] = hands(t, (0, 'relaxed'), (.9, 'open'), (1.3, 'cup'), (1.65, 'open'), (2.05, 'cup'), (2.5, 'open'), (T, 'relaxed'))
    c['chest'] = vec(2 - 3 * w, 14 * w, -2 * w)
    c['pelvis'] = vec(0 * t, 6 * w, 0)
    c['neck'] = vec(5 + 0 * t, -8 * w, 0)
    c['head'] = vec(1 + 3 * w + 2 * pull, -6 * w, 2 + 9 * w)
    c.update(eyes(t, vec(4 * w, 0), (.7, 2.2), upper=UPPER - 8 * w, lower=LOWER + 20 * w, iris=1 + .1 * w))
    return c


@clip('Echo_RaiseLantern', 4.4, emotion='Curious', markers=((1.4, 'lantern_up'), (3.3, 'lantern_down')))
def raise_lantern(t, T):
    w = bump(t, .35, 1.4, 3.1, 4.2)
    dip = bump(t, .05, .32, .38, .8)
    c = {'move:Staff': vec(-.030 * w, .135 * w - .0 * dip, .120 * w), 'bone:Staff': vec(17 * w, -62 * w, 4 * w)}
    c['fingers_dir_L'] = _turned(FD, 62 * w)
    c['palm_dir_L'] = _turned(PD, 62 * w)
    c['pole_L'] = _turned(POLE, 62 * w)
    c['cog'] = vec(0 * t, -.0075 - .010 * dip + .003 * w, -.002 + .006 * w)
    c['chest'] = vec(2 + 3 * dip - 5 * w, -11 * w, 0)
    c['shoulder_L'] = vec(0 * t, 0, 10 * w)
    c['arm_R'] = vec(5 + 4 * w, 9 + 9 * w, 4)
    c['neck'] = vec(5 - 5 * w, 7 * w, 0)
    scan = keys(t, (0, 0), (1.5, 0), (2.1, 9), (2.8, -7), (3.4, 0), (T, 0))
    c['head'] = vec(1 - 4 * w, 5 * w + scan, 2 + 3 * w)
    c.update(eyes(t, vec(-2 * w, scan * .7), (.3, 2.45), upper=UPPER - 18 * w, iris=1 - .14 * w, focus=10 * w))
    return c


@clip('Echo_InspectObject', 5.6, emotion='Curious')
def inspect(t, T):
    """Pochyla się nad czymś przed sobą, a obiektywy szukają ostrości."""
    w = bump(t, .3, 1.4, 4.0, 5.2)
    c = {'cog': vec(0 * t, -.0075 - .030 * w, -.002 - .034 * w), 'pelvis': vec(15 * w, 0, 0), 'spine': vec(1 + 12 * w, 0, 0), 'chest': vec(2 + 10 * w, -5 * w, 0)}
    side = keys(t, (0, 0), (1.6, 0), (2.3, 1), (3.2, -1), (4.0, 0), (T, 0))
    c['neck'] = vec(5 - 5 * w, 0, 0)
    c['head'] = vec(1 + 3 * w, 5 * side, 2 + 11 * side)
    c['arm_R'] = vec(5 + 30 * w, 9 + 4 * w, 4 - 14 * w)
    c['elbow_R'] = 17 + 52 * w
    c['fore_R'] = -28 * w
    c['grip_R'] = hands(t, (0, 'relaxed'), (1.5, 'cup'), (4.0, 'cup'), (T, 'relaxed'))
    seek = keys(t, (0, 0), (1.4, 0), (1.8, 34), (2.1, 12), (2.45, 26), (3.2, 26), (3.5, 8), (3.8, 20), (4.6, 0), (T, 0))
    c.update(eyes(t, vec(8 * w, 4 * side), (.4, 2.75, 4.5), upper=UPPER - 14 * w, iris=1 - .30 * w + .10 * wave(t, 1.3) * w, focus=seek))
    return c


@clip('Echo_Think', 6.0, True, emotion='Thinking')
def think(t, T):
    c = breathe(t, T, 2, .7)
    c['ik_R'] = np.ones(len(t))
    c['on_R'] = 'Head'
    tap = keys(t, (0, 0), (2.0, 0), (2.18, 1), (2.36, 0), (2.54, 1), (2.75, 0), (T, 0), loop=T)
    c['reach_R'] = vec(-.052 + 0 * t, .948 - .004 * tap, .128 + 0 * t)
    c['fingers_dir_R'], c['palm_dir_R'], c['pole_R'] = (.30, .86, .20), (.55, .05, -.75), (-.6, -1, .25)
    c['grip_R'] = HANDS['point'] * .55 + HANDS['cup'] * .45 + tap[:, None] * np.eye(16)[0] * 14
    c['neck'] = vec(3 + 0 * t, 9, 0)
    c['head'] = vec(-4 + 1.5 * wave(t, T, .2), 9 + 3 * wave(t, T), -7 + 1.5 * wave(t, T, .4))
    c['chest'] = add(c['chest'], (1, 5, 0))
    c.update(eyes(t, vec(-9 + 2 * drift(t, T, 2), 10 + 5 * wave(t, T, .1)), (1.6, 4.4), upper=UPPER + 6, iris=.86 + .04 * wave(t, T / 2), focus=9 * wave(t, T)))
    return c


@clip('Echo_Surprised', 2.6, emotion='Surprised')
def surprised(t, T):
    hit = keys(t, (0, 0), (.08, -.25), (.26, 1.12), (.42, .94), (.6, 1), (1.5, .85), (T, 0))
    c = {'cog': vec(0 * t, -.0075 + .006 * hit, -.002 - .016 * hit), 'spine': vec(1 - 5 * hit, 0, 0), 'chest': vec(2 - 6 * hit, 0, 0), 'neck': vec(5 - 9 * hit, 0, 0), 'head': vec(1 - 5 * hit, 0, 2 - 2 * hit)}
    c['arm_R'] = vec(5 + 34 * hit, 9 + 20 * hit, 4)
    c['elbow_R'] = 17 + 78 * hit
    c['fore_R'] = -50 * hit
    c['grip_R'] = hands(t, (0, 'relaxed'), (.28, 'open'), (1.6, 'open'), (T, 'relaxed'))
    c['shoulder_R'] = vec(0 * t, 0, -9 * hit)
    c['shoulder_L'] = vec(0 * t, 0, 5 * hit)
    c.update(eyes(t, vec(2 * hit, 0), (1.05, 1.42), upper=UPPER * (1 - .95 * np.clip(hit, 0, 1)), lower=LOWER * (1 - .9 * np.clip(hit, 0, 1)), iris=1 - .38 * np.clip(hit, 0, 1.1), focus=16 * hit))
    return c


@clip('Echo_Sad', 5.0, True, emotion='Sad')
def sad(t, T):
    c = breathe(t, T, 1, 1.2)
    c['cog'] = add(c['cog'], (0, -.010, 0))
    c['spine'] = add(c['spine'], (6, 0, 0))
    c['chest'] = add(c['chest'], (9, 0, 0))
    c['neck'] = vec(10 + 1.5 * wave(t, T), 0, 0)
    c['head'] = vec(5 + 1.2 * wave(t, T, .1), -4 + 3 * wave(t, T, .3), -8)
    c['shoulder_R'] = add(c['shoulder_R'], (6, 6, 7))
    c['arm_R'] = vec(9 + 0 * t, 4, 8)
    c['elbow_R'] = 9
    c.update(eyes(t, vec(7 + 0 * t, -2 + 2 * wave(t, T, .2)), (1.2, 3.9), upper=50, lower=4, iris=1.16, slant=-15))
    return c


@clip('Echo_Happy', 4.0, True, emotion='Happy')
def happy(t, T):
    c = breathe(t, T, 2, .8)
    b = np.abs(wave(t, T / 2))
    c['cog'] = vec(.006 * wave(t, T / 2), -.011 + .009 * b, -.002)
    c['pelvis'] = vec(0 * t, 3 * wave(t, T / 2), -2 * wave(t, T / 2))
    c['chest'] = vec(-2 + 1.5 * b, 4 * wave(t, T / 2, -.05), 2.4 * wave(t, T / 2, -.06))
    c['neck'] = vec(3 + 0 * t, 0, -2 * wave(t, T / 2, -.1))
    c['head'] = vec(0 - 2 * b, 3 * wave(t, T, .2), 8 * wave(t, T / 2, -.13))
    c['arm_R'] = vec(24 + 5 * b, 17 + 4 * b, -10)
    c['elbow_R'] = 66 + 9 * b
    c['fore_R'] = -36
    c['grip_R'] = HANDS['open']
    c.update(eyes(t, vec(2 + 0 * t, 0), (1.0, 3.2), upper=22, lower=30, iris=1.2))
    return c


@clip('Echo_WaveGoodbye', 3.8, emotion='Happy')
def goodbye(t, T):
    w = bump(t, .15, .85, 2.9, 3.7)
    f = wave(t, .62) * bump(t, .7, 1.0, 2.6, 3.0)
    # Dłoń obok głowy, wnętrzem do Pixa. Kołysze się głównie nadgarstek, a przedramię tylko trochę.
    c = {'ik_R': w, 'reach_R': vec(-.268 - .020 * f, 1.030 - .004 * np.abs(f), .105),
         'fingers_dir_R': vec(-.10 - .42 * f, .97, .10), 'palm_dir_R': (.18, -.08, .97), 'pole_R': (-1, -.9, -.30)}
    c['grip_R'] = hands(t, (0, 'relaxed'), (.7, 'open'), (3.0, 'open'), (T, 'relaxed'))
    c['chest'] = vec(2 - 2 * w, -4 * w, 2 * w + 1.2 * f)
    c['shoulder_R'] = vec(0 * t, 0, -8 * w)
    c['neck'] = vec(5 + 0 * t, 0, 0)
    c['head'] = vec(1 + 3 * w, 0, 2 + 8 * w + 1.5 * f)
    c.update(eyes(t, vec(3 * w, 0), (.5, 2.0, 3.3), upper=UPPER - 6 * w, lower=LOWER + 26 * w, iris=1 + .12 * w))
    return c


@clip('Echo_Blink', .4, layer='eyes')
def blink(t, T):
    return eyes(t, blink=(.03,))


@clip('Echo_FocusEyes', 1.8, layer='eyes')
def focus(t, T):
    seek = keys(t, (0, 0), (.3, 40), (.6, 14), (.9, 30), (1.3, 24), (T, 0))
    return eyes(t, upper=UPPER - 8 * bump(t, .1, .4, 1.3, 1.7), iris=keys(t, (0, 1), (.35, .62), (.65, .9), (.95, .74), (1.3, .78), (T, 1)), focus=seek)


_ = spring
