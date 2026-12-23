"""Ruch Handlarki (Szóstki): sprężysty, pewny siebie, z ogonem i uszami, które zawsze coś dopowiadają."""
from acting import *
from motion import T_, _about, drift, spring
from merchant import J, TAIL
from shapes import Path, unit

LEFT_FOOT, RIGHT_FOOT = (.016, 0, .020, 0, 16, 0), (-.006, 0, -.014, 0, -12, 0)
STANCE = {
    'cog': (.006, -.010, 0), 'pelvis': (0, -4, 3), 'spine': (-2, 2, -2), 'chest': (0, 4, -2.5), 'neck': (0, 0, 1), 'head': (2, 0, 2),
    'foot_L': LEFT_FOOT, 'foot_R': RIGHT_FOOT,
    'arm_L': (4, 17, 6), 'elbow_L': 26, 'wrist_L': (6, 0, 0), 'grip_L': 'relaxed',
    'arm_R': (4, 17, 6), 'elbow_R': 26, 'wrist_R': (6, 0, 0), 'grip_R': 'relaxed',
    'tail_sway': 0, 'tail_lift': 0, 'tail_curl': 0, 'tail_drag': 0, 'ear_L': (0, 0, 0), 'ear_R': (0, 0, 0),
}
AXES = []
_path = Path(TAIL, up=(1, 0, 0), dense=1800)
for _s in (0, .085, .165, .250, .340, .435, .535, .640, .750, .860):
    _a, _b = _path.at((_s + .01) * _path.length), _path.at((_s + .05) * _path.length)
    AXES.append(unit(np.cross(unit(_b - _a), (1, 0, 0))))
SHARE = np.array([.5, .7, .9, 1, 1, 1.05, 1.1, 1.15, 1.2, 1.2]) / 9.8
CURL = np.array([0, 0, .1, .3, .6, 1, 1.4, 1.7, 1.9, 2.0]) / 9.0
LAG = .042


def after(r):
    """Fala biegnie wzdłuż ogona z opóźnieniem, a obrót bioder zostawia koniec ogona z tyłu."""
    n, t = r.n, np.arange(r.n) / FPS
    T = t[-1]
    yaw = np.degrees(np.arctan2(r.R['Pelvis'][:, 0, 2], r.R['Pelvis'][:, 2, 2]))
    side = r.P['Pelvis'][:, 0] * 260
    pull = yaw * .9 + side
    late = spring(pull, 1.5, .32, r.loop) - pull
    sway = r.get('tail_sway') + late
    drag = spring(r.get('tail_drag'), 1.7, .34, r.loop)
    lift, curl = r.get('tail_lift'), r.get('tail_curl')
    delayed = lambda x, d: np.interp((t - d) % T if r.loop else np.maximum(t - d, 0), t, x)
    for i in range(10):
        d = i * LAG
        a = (delayed(sway, d) + delayed(drag, d * .6)) * SHARE[i] * 1.6
        up = delayed(lift, d) * SHARE[i] * (1.7 if i < 4 else .55) + delayed(curl, d) * CURL[i]
        r.refresh(f'Tail_{i + 1:02d}', _about(AXES[i], a) @ rx(up))
    for k, s in (('L', 1), ('R', -1)):
        e = r.get(f'ear_{k}', 3)      # skręt na zewnątrz, położenie do tyłu, odchylenie na bok
        nod = r.R['Head'][:, 2, 1] * 40
        shake = (nod - spring(nod, 3.2, .3, r.loop)) * .5
        r.refresh(f'Ear_Base_{k}', ry(s * e[:, 0]))
        r.refresh(f'Ear_{k}', rz(-s * e[:, 2]) @ rx(-e[:, 1] - shake))


reel = Reel(STANCE, after)
clip = reel.clip
_foot = np.asarray


def flick(t, a, strength=1.0):
    """Szybkie strzepnięcie uchem."""
    return strength * keys(t, (a, 0), (a + .06, 34), (a + .13, -12), (a + .20, 20), (a + .30, 0))


def base(t, T, count=2, amount=1.0):
    b = wave(t, T / count, -.25)
    s = wave(t, T, .1)
    return {'cog': vec(.006 + .004 * s * amount, -.010 + .0018 * b * amount, 0), 'pelvis': vec(0 * t, -4, 3 + 1.4 * s * amount),
            'spine': vec(-2 - .6 * b * amount, 2, -2 - .8 * s * amount), 'chest': vec(-1.3 * b * amount, 4, -2.5 - .8 * s * amount),
            'arm_L': vec(4 + .8 * b, 17 + 1.0 * b, 6), 'arm_R': vec(4 + .8 * b, 17 + 1.0 * b, 6),
            'tail_sway': 22 + 16 * wave(t, T / count, .1) * amount, 'tail_curl': 6 * wave(t, T, .3) * amount, 'tail_lift': 2 * wave(t, T, .6)}


def hip(k, w=1.0, dy=0.0):
    """Dłoń oparta na biodrze, łokieć na zewnątrz."""
    s = 1 if k == 'L' else -1
    return {f'ik_{k}': w, f'on_{k}': 'Pelvis', f'reach_{k}': (s * .102, .478 + dy, .022), f'fingers_dir_{k}': (-s * .30, -.42, .86), f'palm_dir_{k}': (-s * .92, -.2, -.35), f'pole_{k}': (s * 1, .05, -.75)}


@clip('Merchant_Idle', 6.0, True, emotion='Neutral')
def idle(t, T):
    c = base(t, T, 2)
    c['neck'] = vec(.8 * wave(t, T / 2, -.1), 0, 1)
    c['head'] = vec(2 + drift(t, T, 2), 3 * drift(t, T, 4), 2 + 2 * wave(t, T, .3))
    c['ear_L'] = vec(3 * drift(t, T, 5), 0 * t, flick(t, 1.6, .5))
    c['ear_R'] = vec(3 * drift(t, T, 7), 0 * t, flick(t, 4.3, .5))
    return c


@clip('Merchant_Idle_TailSwing', 5.0, emotion='Neutral')
def tail_swing(t, T):
    c = base(t, T, 2, .6)
    w = bump(t, .2, .8, 3.9, 4.8)
    c['tail_sway'] = keys(t, (0, 0), (.45, -14), (1.05, 70), (1.85, -72), (2.6, 58), (3.35, -46), (4.1, 14), (T, 0))
    c['tail_curl'], c['tail_lift'] = 30 * w, 16 * w
    c['pelvis'] = add(c['pelvis'], vec(0 * t, -c['tail_sway'] * .05, c['tail_sway'] * .045))
    c['chest'] = add(c['chest'], vec(0 * t, c['tail_sway'] * .05, -c['tail_sway'] * .04))
    look = bump(t, .7, 1.2, 2.5, 3.1)
    c['neck'] = vec(0 * t, 12 * look, 1)
    c['head'] = vec(2 + 4 * look, 24 * look, 2 + 5 * look)
    c['ear_L'] = vec(16 * look, 0 * t, 4 * look)
    return c


@clip('Merchant_Idle_EarTwitch', 3.4, emotion='Curious')
def ear_twitch(t, T):
    c = base(t, T, 1, .7)
    w = bump(t, .85, 1.15, 2.4, 3.0)
    c['ear_L'] = vec(58 * w, 0 * t, flick(t, .3) + 5 * w)
    c['ear_R'] = vec(-10 * w, 6 * w, flick(t, .52, .6))
    c['head'] = vec(2 - 2 * w, 13 * w, 2 - 8 * w)
    c['neck'] = vec(0 * t, 6 * w, 1)
    return c


@clip('Merchant_Idle_LookAround', 5.6, emotion='Curious')
def look_around(t, T):
    c = base(t, T, 2, .8)
    yaw = keys(t, (0, 0), (.35, -3), (.95, 36), (1.9, 38), (2.55, -32), (3.4, -36), (3.7, -22), (4.4, -22), (5.1, 0), (T, 0))
    c['chest'] = add(c['chest'], vec(0 * t, yaw * .22, 0))
    c['neck'] = vec(2 * np.abs(yaw) / 36, yaw * .32, 1)
    c['head'] = vec(2 - 4 * bump(t, .8, 1.1, 1.8, 2.3), yaw * .62, 2 + yaw * .20)
    c['ear_L'] = vec(np.clip(yaw, 0, 40) * .9, 0 * t, flick(t, 1.3, .6))
    c['ear_R'] = vec(np.clip(-yaw, 0, 40) * .9, 0 * t, flick(t, 2.95, .6))
    c['tail_sway'] = -yaw * .9
    return c


@clip('Merchant_Walk', 25 / 30, True, emotion='Neutral', speed=.42 / (25 / 30))
def walk(t, T):
    stride = .42
    c = walk_feet(t, T, stride, .050, width=.016, toe_up=17, heel_up=38, stance=.58, yaw=5)
    s = lambda q: np.cos(2 * np.pi * (t / T - q))
    d = lambda q: np.cos(4 * np.pi * (t / T - q))
    c['cog'] = vec(.013 * wave(t, T, -.06), -.028 + .011 * d(.33), .004)
    c['pelvis'] = vec(3 + 0 * t, -11 * s(0), -6 * wave(t, T, -.03))
    c['spine'] = vec(0 + 0 * t, 8 * s(.02), 4 * wave(t, T, -.05))
    c['chest'] = vec(-1 + 1.5 * d(.08), 10 * s(.05), 3 * wave(t, T, -.08))
    c['neck'] = vec(1 - 1.2 * d(.13), -4 * s(.06), 0)
    c['head'] = vec(1 - 2 * d(.17), -3 * s(.1), -3 * wave(t, T, -.12))
    for k, q in (('L', 1), ('R', -1)):
        c[f'arm_{k}'] = vec(4 - q * 27 * s(.02), 17 + 3 * wave(t, T, .1) * q, 8)
        c[f'elbow_{k}'] = 40 - q * 13 * s(.10)
        c[f'wrist_{k}'] = vec(8 - q * 10 * s(.20), 0, 0)
        c[f'shoulder_{k}'] = vec(0 * t, -q * -5 * s(0), 0)
    c['tail_sway'], c['tail_lift'], c['tail_curl'] = 34 * wave(t, T, .12), 10 + 4 * d(.2), 10
    c['ear_L'] = c['ear_R'] = vec(0 * t, 5 + 4 * d(.22), 0)
    return c


def _turn(t, T, angle):
    body, c = turning(J['ankle'][0], t, T, angle, 2, .034, LEFT_FOOT, RIGHT_FOOT)
    s = np.sign(angle)
    ahead = keys(t, (0, 0), (.20 * T, 1), (.60 * T, .5), (T, 0)) * s
    c['cog'] = vec(.006 - .008 * wave(t, T) * s, -.010 - .012 * np.sin(np.pi * t / T), 0)
    c['pelvis'] = vec(0 * t, -4 + 6 * ahead, 3)
    c['chest'] = vec(0 * t, 4 + 10 * ahead, -2.5 - 3 * ahead)
    c['neck'] = vec(0 * t, 12 * ahead, 1)
    c['head'] = vec(2 + 0 * t, 20 * ahead, 2 - 5 * ahead)
    spin = np.gradient(body, 1 / FPS)
    c['tail_drag'] = -spin * .42
    c['tail_lift'] = 14 * np.sin(np.pi * t / T)
    for k, q in (('L', 1), ('R', -1)):
        c[f'arm_{k}'] = vec(4 + 0 * t, 17 + 14 * np.sin(np.pi * t / T), 6)
        c[f'ear_{k}'] = vec(np.clip(ahead * q, 0, 1) * 30, 6 * np.abs(ahead), 0)
    return c


@clip('Merchant_TurnLeft', 1.2, emotion='Neutral', turn=90)
def turn_left(t, T):
    return _turn(t, T, 90)


@clip('Merchant_TurnRight', 1.2, emotion='Neutral', turn=-90)
def turn_right(t, T):
    return _turn(t, T, -90)


@clip('Merchant_Greet', 2.8, emotion='Excited', face=((0, 'Neutral'), (.35, 'Happy'), (1.25, 'Wink'), (1.75, 'Happy'), (2.8, 'Neutral')))
def greet(t, T):
    """Dwa palce do czoła i zamaszysty gest, druga dłoń na biodrze."""
    w = bump(t, .1, .5, 1.9, 2.6)
    out = bump(t, .72, 1.0, 1.9, 2.6)
    c = {**hip('L', bump(t, .05, .5, 2.1, 2.7))}
    c['arm_R'] = vec(4 + 78 * w - 14 * out, 17 + 26 * w + 22 * out, 6 - 34 * w)
    c['elbow_R'] = 26 + 92 * w - 58 * out
    c['fore_R'] = -34 * w - 30 * out
    c['wrist_R'] = vec(6 + 12 * w - 34 * out, 0, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.45, HANDS['point'] * .7 + HANDS['open'] * .3), (.9, 'open'), (2.0, 'open'), (T, 'relaxed'))
    dip = keys(t, (0, 0), (.18, 1), (.5, -.4), (.9, .1), (T, 0))
    c['cog'] = vec(.006 + .008 * w, -.012 - .010 * dip, .002 * w)
    c['pelvis'] = vec(0 * t, -4 - 5 * w, 3 + 5 * w)
    c['chest'] = vec(-4 * w, 4 + 9 * out, -2.5 - 5 * w)
    c['head'] = vec(2 - 3 * w + 5 * bump(t, .5, .7, .75, 1.0), 6 * out, 2 + 9 * w)
    c['tail_sway'] = keys(t, (0, 0), (.4, -22), (.9, 46), (1.5, -40), (2.1, 24), (T, 0))
    c['tail_lift'], c['tail_curl'] = 24 * w, 26 * w
    c['ear_L'] = c['ear_R'] = vec(6 * w, -6 * w, 4 * w)
    return c


@clip('Merchant_Talk', 4.8, True, emotion='Talking')
def talk(t, T):
    c = base(t, T, 2, .8)
    a = keys(t, (0, 0), (.35, 1), (.85, .7), (1.25, 1), (1.8, .1), (2.5, .1), (2.9, .9), (3.5, .75), (4.0, .2), (T, 0), loop=T)
    b = keys(t, (0, 0), (1.5, 0), (1.9, 1), (2.45, .75), (2.8, 1), (3.4, .1), (T, 0), loop=T)
    c['arm_R'] = vec(4 + 30 * a, 17 + 14 * a, 6 - 30 * a)
    c['elbow_R'] = 26 + 66 * a
    c['fore_R'] = -58 * a
    c['wrist_R'] = vec(6 - 22 * keys(t, (0, 0), (.4, 1), (.8, -.4), (1.25, 1), (1.8, 0), (3.0, .9), (3.5, 0), (T, 0), loop=T), 0, 0)
    c['arm_L'] = vec(4 + 24 * b, 17 + 10 * b, 6 - 26 * b)
    c['elbow_L'] = 26 + 60 * b
    c['fore_L'] = -52 * b
    c['grip_R'] = hands(t, (0, 'relaxed'), (.4, 'open'), (.9, 'pinch'), (1.3, 'open'), (1.9, 'relaxed'), (2.9, 'point'), (3.5, 'cup'), (T, 'relaxed'), loop=T)
    c['grip_L'] = hands(t, (0, 'relaxed'), (1.6, 'relaxed'), (1.95, 'open'), (2.5, 'cup'), (2.85, 'open'), (3.6, 'relaxed'), (T, 'relaxed'), loop=T)
    nod = keys(t, (0, 0), (.35, 5), (.65, -1), (1.2, 5), (1.6, 0), (1.95, 4), (2.4, 0), (2.9, 6), (3.4, 0), (T, 0), loop=T)
    c['chest'] = add(c['chest'], vec(nod * .4, -5 * a + 7 * b, 0))
    c['head'] = vec(2 + nod * .8, 4 * b - 4 * a, 2 + 7 * wave(t, T, .1))
    c['tail_sway'] = 26 * wave(t, T / 3)
    c['ear_L'], c['ear_R'] = vec(6 * b, 0 * t, flick(t, 2.0, .3)), vec(6 * a, 0 * t, flick(t, .5, .3))
    return c


@clip('Merchant_Listen', 4.0, True, emotion='Listening')
def listen(t, T):
    c = {**base(t, T, 2, .7), **hip('R')}
    nod = keys(t, (0, 0), (1.2, 0), (1.45, 6), (1.7, 0), (1.95, 5), (2.3, 0), (T, 0), loop=T)
    c['chest'] = add(c['chest'], (5, -5, 0))
    c['head'] = vec(5 + nod, -4, 12 + 1.5 * wave(t, T))
    c['ear_L'], c['ear_R'] = vec(22 + 4 * wave(t, T), -6, 0), vec(18 - 4 * wave(t, T), -6, flick(t, 2.8, .5))
    c['tail_sway'], c['tail_curl'] = 12 * wave(t, T / 2), 16
    return c


@clip('Merchant_Smile', 2.4, emotion='Happy', face=((0, 'Neutral'), (.4, 'Happy'), (1.9, 'Happy'), (2.4, 'Neutral')))
def smile(t, T):
    c = base(t, T, 1, .6)
    w = bump(t, .15, .6, 1.7, 2.3)
    c['head'] = vec(2 - 3 * w, -5 * w, 2 + 11 * w)
    c['chest'] = add(c['chest'], vec(-2 * w, -3 * w, -2 * w))
    c['shoulder_L'] = c['shoulder_R'] = vec(0 * t, 0, 0)
    c['shrug_L'] = c['shrug_R'] = vec(0 * t, .006 * w, 0)
    c['ear_L'] = c['ear_R'] = vec(4 * w, 5 * w, 9 * w)
    c['tail_sway'], c['tail_curl'] = 26 * w * wave(t, .9), 30 * w
    return c


@clip('Merchant_Wink', 1.6, emotion='Happy', face=((0, 'Neutral'), (.28, 'Happy'), (.45, 'Wink'), (.85, 'Wink'), (1.1, 'Happy'), (1.6, 'Neutral')))
def wink(t, T):
    c = base(t, T, 1, .4)
    w = bump(t, .12, .45, .9, 1.45)
    c['head'] = vec(2 + 4 * w, 6 * w, 2 + 13 * w)
    c['pelvis'] = vec(0 * t, -4, 3 + 5 * w)
    c['ear_L'] = vec(0 * t, 0, 0) + vec(10 * w, 0, 14 * w)
    c['arm_R'] = vec(4 + 34 * w, 17 + 12 * w, 6 - 20 * w)
    c['elbow_R'] = 26 + 74 * w
    c['fore_R'] = -20 * w
    c['grip_R'] = hands(t, (0, 'relaxed'), (.45, 'point'), (.9, 'point'), (T, 'relaxed'))
    c['tail_sway'] = 24 * keys(t, (0, 0), (.4, 1), (.8, -1), (1.2, .3), (T, 0))
    return c


@clip('Merchant_Laugh', 3.2, emotion='Excited', face=((0, 'Neutral'), (.3, 'Laughing'), (2.4, 'Laughing'), (2.8, 'Happy'), (3.2, 'Neutral')))
def laugh(t, T):
    w = bump(t, .12, .5, 2.2, 3.0)
    ha = np.abs(wave(t, .44)) * bump(t, .3, .6, 1.9, 2.5)
    c = {'ik_L': w, 'on_L': 'Torso', 'reach_L': (.030, .545, .082), 'fingers_dir_L': (-.95, -.1, .1), 'palm_dir_L': (-.05, .05, -1), 'pole_L': (1, -.5, 0)}
    c['cog'] = vec(.006 + 0 * t, -.010 - .007 * w - .006 * ha, -.006 * w)
    c['spine'] = vec(-2 - 6 * w + 7 * ha, 2, -2)
    c['chest'] = vec(-6 * w + 7 * ha, 4, -2.5)
    c['neck'] = vec(-4 * w + 2 * ha, 0, 1)
    c['head'] = vec(2 - 10 * w + 6 * ha, 0, 2 + 4 * w)
    c['shrug_L'] = c['shrug_R'] = vec(0 * t, .008 * ha, 0)
    c['arm_R'] = vec(4 + 16 * w, 17 + 22 * w, 6)
    c['elbow_R'] = 26 + 58 * w + 10 * ha
    c['grip_R'] = hands(t, (0, 'relaxed'), (.5, 'open'), (2.3, 'open'), (T, 'relaxed'))
    c['ear_L'] = c['ear_R'] = vec(0 * t, 16 * w + 8 * ha, 8 * w)
    c['tail_sway'], c['tail_lift'], c['tail_curl'] = 34 * wave(t, .88) * w, 18 * w, 20 * w
    return c


@clip('Merchant_Think', 4.8, True, emotion='Thinking')
def think(t, T):
    c = base(t, T, 2, .6)
    tap = keys(t, (0, 0), (1.5, 0), (1.65, 1), (1.8, 0), (1.95, 1), (2.15, 0), (T, 0), loop=T)
    c.update({'ik_R': 1, 'on_R': 'Head', 'reach_R': vec(-.066 + 0 * t, .706 - .004 * tap, .128), 'fingers_dir_R': (.35, .88, .10), 'palm_dir_R': (.55, .05, -.80), 'pole_R': (-.5, -1, .2)})
    c['grip_R'] = HANDS['point'] * .6 + HANDS['cup'] * .4 + tap[:, None] * np.eye(16)[0] * 16
    c.update({'ik_L': 1, 'on_L': 'Torso', 'reach_L': (-.040, .560, .098), 'fingers_dir_L': (-1, .10, .05), 'palm_dir_L': (0, .1, -1), 'pole_L': (.9, -.8, .1)})
    c['neck'] = vec(0 * t, -5, 1)
    c['head'] = vec(-3 + 1.5 * wave(t, T, .2), -8 + 3 * wave(t, T), 2 - 8)
    c['ear_L'], c['ear_R'] = vec(10 * wave(t, T, .1), 4, 0), vec(-8 * wave(t, T, .3), 4, flick(t, 3.2, .4))
    c['tail_sway'], c['tail_curl'] = 18 * wave(t, T / 2), 24 + 10 * wave(t, T, .2)
    return c


@clip('Merchant_Suspicious', 3.6, True, emotion='Suspicious')
def suspicious(t, T):
    c = {**base(t, T, 1, .6), **hip('L'), **hip('R')}
    c['chest'] = add(c['chest'], (6, 9, 0))
    c['neck'] = vec(6 + 0 * t, -4, 0)
    c['head'] = vec(5 + 0 * t, -10 + 4 * wave(t, T), -9 + 2 * wave(t, T, .2))
    c['ear_L'], c['ear_R'] = vec(0 * t, 20 + 3 * wave(t, T / 2), 10), vec(26 + 0 * t, -4, 0)
    c['tail_sway'] = 14 * wave(t, T / 2) + 5 * wave(t, T / 6)
    c['tail_curl'], c['tail_lift'] = 8, -6
    return c


@clip('Merchant_Annoyed', 3.2, True, emotion='Annoyed')
def annoyed(t, T):
    c = {**base(t, T, 1, .6), **hip('L'), **hip('R')}
    tap = np.maximum(wave(t, .8), 0) * bump(t % 1.6, .0, .1, 1.45, 1.6)
    c['foot_R'] = vec(-.020 + 0 * t, 0, .022, -15 * tap, -18, 0)
    c['head'] = vec(4 + 0 * t, 9 * keys(t, (0, 0), (.7, 0), (1.0, 1), (1.9, 1), (2.3, 0), (T, 0), loop=T), -7)
    c['chest'] = add(c['chest'], (-2, -4, 0))
    c['ear_L'] = c['ear_R'] = vec(0 * t, 34 + 3 * wave(t, .8), 16)
    c['tail_sway'], c['tail_curl'] = 40 * keys(t, (0, -1), (.35, 1), (.8, 1), (1.15, -1), (1.6, -1), (1.95, 1), (2.4, 1), (2.75, -1), (T, -1), loop=T), -4
    return c


@clip('Merchant_Surprised', 2.0, emotion='Surprised')
def surprised(t, T):
    hit = keys(t, (0, 0), (.06, -.3), (.20, 1.15), (.34, .92), (.5, 1), (1.2, .8), (T, 0))
    c = {'cog': vec(.006 + 0 * t, -.010 + .004 * hit, -.010 * hit), 'spine': vec(-2 - 5 * hit, 2, -2), 'chest': vec(-7 * hit, 4, -2.5), 'neck': vec(-4 * hit, 0, 1), 'head': vec(2 - 7 * hit, 0, 2 - 2 * hit)}
    for k in 'LR':
        c[f'arm_{k}'] = vec(4 + 30 * hit, 17 + 24 * hit, 6)
        c[f'elbow_{k}'] = 26 + 82 * hit
        c[f'fore_{k}'] = -46 * hit
        c[f'grip_{k}'] = hands(t, (0, 'relaxed'), (.22, 'open'), (1.2, 'open'), (T, 'relaxed'))
        c[f'ear_{k}'] = vec(14 * hit, -12 * hit, -4 * hit)
        c[f'shrug_{k}'] = vec(0 * t, .010 * hit, 0)
    c['tail_lift'], c['tail_curl'] = 34 * hit, 44 * hit
    return c


@clip('Merchant_HandsOnHips', 4.0, True, emotion='Neutral')
def hands_on_hips(t, T):
    c = {**base(t, T, 2), **hip('L'), **hip('R')}
    c['chest'] = add(c['chest'], (-4, 0, 0))
    c['head'] = vec(0 + drift(t, T, 3), 3 * wave(t, T, .1), 6 + 1.5 * wave(t, T, .3))
    c['tail_sway'], c['tail_curl'] = 24 * wave(t, T / 2), 14
    c['ear_L'] = vec(0 * t, 0, flick(t, 2.4, .5))
    return c


# --- handel: towar pojawia się w gnieździe dłoni, gdy klip minie znacznik ---
CHEST = (-.095, .560, .185)


def carry(w, out=0.0, up=0.0, k='R'):
    """Dłoń z towarem przed piersią; `out` wysuwa ją do klienta, `up` podnosi."""
    s = 1 if k == 'L' else -1
    out, up, w = np.broadcast_arrays(np.asarray(out, float), up, w)
    return {f'ik_{k}': w, f'reach_{k}': vec(s * (.095 - .045 * out), .560 + .045 * out + up, .185 + .115 * out),
            f'fingers_dir_{k}': vec(-s * (.55 - .4 * out), .12, .75 + .2 * out), f'palm_dir_{k}': vec(-s * .30, .92, -.10), f'pole_{k}': (s * .75, -1, -.35)}


@clip('Merchant_ShowItem', 3.4, emotion='Happy', markers=((.55, 'item_show'), (2.75, 'item_hide')), hand='R', pinch=True, face=((0, 'Neutral'), (.5, 'Happy'), (1.5, 'Wink'), (1.95, 'Happy'), (3.4, 'Neutral')))
def show_item(t, T):
    """Wyjmuje towar zza pleców i kręci nim w świetle."""
    c = base(t, T, 1, .5)
    w = bump(t, .1, .45, 2.8, 3.3)
    f = bump(t, .50, 1.0, 2.35, 2.8)
    s = -1
    c['ik_R'] = w
    c['fingers_dir_R'] = keys(t, (0, (0, -1, 0)), (.45, (.30, -.80, -.45)), (.75, (-.15, -.25, .95)), (1.05, (-.12, .97, .12)), (2.3, (-.12, .97, .12)), (2.55, (-.15, -.25, .95)), (2.85, (.30, -.80, -.45)), (T, (0, -1, 0)))
    c['palm_dir_R'] = keys(t, (0, (1, 0, 0)), (.45, (.95, .1, .2)), (.75, (.95, .25, .1)), (1.05, (.38, -.06, .92)), (2.3, (.38, -.06, .92)), (2.55, (.95, .25, .1)), (2.85, (.95, .1, .2)), (T, (1, 0, 0)))
    c['reach_R'] = keys(t, (0, (-.130, .40, .02)), (.45, (-.150, .470, -.075)), (.75, (-.200, .520, .100)), (1.05, (-.262, .700, .150)), (2.3, (-.262, .700, .150)), (2.55, (-.200, .520, .100)), (2.85, (-.150, .470, -.075)), (T, (-.130, .40, .02)))
    c['pole_R'] = (-1, -.7, -.45)
    c['wrist_R'] = (0, 0, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.4, 'cup'), (.6, 'pinch'), (2.7, 'pinch'), (3.0, 'cup'), (T, 'relaxed'))
    c.update(hip('L', bump(t, .5, 1.0, 2.6, 3.2)))
    c['chest'] = add(c['chest'], vec(0 * t, -14 * bump(t, .1, .4, .55, .95) + 9 * f, 0))
    c['head'] = vec(2 + 1 * f, -14 * bump(t, .7, 1.0, 1.15, 1.5), 2 + 9 * f)
    c['tail_sway'], c['tail_curl'] = 28 * wave(t, 1.1) * w, 24 * w
    c['ear_L'] = c['ear_R'] = vec(6 * f, -5 * f, 0)
    _ = s
    return c


@clip('Merchant_OfferItem', 2.8, emotion='Happy', markers=((.05, 'item_show'), (1.5, 'item_give')), hand='R')
def offer(t, T):
    w = bump(t, .05, .45, 2.1, 2.7)
    out = bump(t, .35, .95, 1.9, 2.4)
    c = {**base(t, T, 1, .5), **carry(w, out)}
    c['grip_R'] = hands(t, (0, 'cup'), (.4, 'cup'), (.95, 'open'), (1.9, 'open'), (T, 'relaxed'))
    c['cog'] = vec(.006 + 0 * t, -.010 - .006 * out, .016 * out)
    c['spine'] = vec(-2 + 7 * out, 2, -2)
    c['chest'] = vec(5 * out, 4 + 10 * out, -2.5)
    c['head'] = vec(2 - 3 * out, -4 * out, 2 + 9 * out)
    c['tail_sway'], c['tail_curl'] = 22 * wave(t, 1.0) * w, 20 * w
    return c


@clip('Merchant_ReceiveItem', 2.8, emotion='Curious', markers=((1.0, 'item_take'), (2.3, 'item_hide')), hand='R')
def receive(t, T):
    w = bump(t, .05, .5, 2.2, 2.75)
    out = bump(t, .3, .85, 1.1, 1.65)
    c = {**base(t, T, 1, .5), **carry(w, out)}
    c['grip_R'] = hands(t, (0, 'relaxed'), (.7, 'open'), (.95, 'open'), (1.15, 'cup'), (2.2, 'cup'), (T, 'relaxed'))
    look = bump(t, 1.1, 1.5, 2.0, 2.5)
    c['spine'] = vec(-2 + 6 * out, 2, -2)
    c['chest'] = vec(5 * out + 3 * look, 4 + 9 * out, -2.5)
    c['neck'] = vec(5 * look, -3 * look, 1)
    c['head'] = vec(2 + 13 * look, -7 * look, 2 + 5 * look)
    c['ear_L'] = c['ear_R'] = vec(10 * look, -6 * look, 0)
    c['tail_sway'] = 24 * wave(t, 1.1) * w
    return c


@clip('Merchant_InspectItem', 4.0, emotion='Thinking', markers=((.05, 'item_show'), (3.7, 'item_hide')), hand='R', pinch=True, face=((0, 'Neutral'), (.6, 'Suspicious'), (2.6, 'Suspicious'), (3.0, 'Happy'), (4.0, 'Neutral')))
def inspect(t, T):
    w = bump(t, .05, .6, 3.2, 3.85)
    roll = keys(t, (0, 0), (.9, 0), (1.5, 1), (2.1, -.6), (2.7, .4), (3.1, 0), (T, 0))
    c = base(t, T, 1, .5)
    c.update({'ik_R': w, 'reach_R': vec(-.045 + .012 * roll, .660 + .012 * np.abs(roll), .215 + 0 * t), 'fingers_dir_R': vec(.35 + .25 * roll, .85, .25), 'palm_dir_R': vec(.35 + .5 * roll, .05, -.85), 'pole_R': (-.9, -1, .0)})
    c['grip_R'] = hands(t, (0, 'cup'), (.6, 'pinch'), (3.1, 'pinch'), (T, 'relaxed'))
    c.update({'ik_L': w, 'reach_L': vec(.030 + 0 * t, .565, .165), 'fingers_dir_L': (-.8, .25, .3), 'palm_dir_L': (-.2, .9, -.3), 'pole_L': (.9, -1, 0), 'grip_L': 'cup'})
    c['chest'] = add(c['chest'], vec(5 * w, -4 * w, 0))
    c['neck'] = vec(6 * w, 0, 1)
    c['head'] = vec(2 + 7 * w, 3 * roll, 2 + 9 * roll - 4 * w)
    c['ear_L'], c['ear_R'] = vec(12 * w, 0, flick(t, 1.7, .5)), vec(20 * w, 4 * w, 0)
    c['tail_curl'], c['tail_sway'] = 26 * w, 10 * wave(t, 1.6) * w
    return c


@clip('Merchant_CountBits', 3.6, True, emotion='Thinking', markers=((.0, 'item_show'), *(((.45 + .6 * i, 'count')) for i in range(5))), hand='L')
def count(t, T):
    """Palec prawej dłoni stuka kolejne bity na lewej, uszy liczą razem z nią."""
    c = {**base(t, T, 1, .5), **carry(1., .0, .010, 'L')}
    beat = sum(bump(t, .30 + .6 * i, .45 + .6 * i, .47 + .6 * i, .66 + .6 * i) for i in range(5))
    step = keys(t, (0, 0), (.45, 0), (2.85, 1), (3.3, 1), (T, 0), loop=T)
    c['grip_L'] = HANDS['open'] * .5 + HANDS['cup'] * .5
    c.update({'ik_R': 1, 'reach_R': vec(.022 + .022 * step, .628 - .022 * beat, .160 + .018 * wave(t, .6, .25) * .4), 'fingers_dir_R': vec(.72 + 0 * t, -.45, .38), 'palm_dir_R': (.1, -.9, -.35), 'pole_R': (-1, -.5, 0), 'grip_R': 'point'})
    c['neck'] = vec(6 + 0 * t, 4, 1)
    c['head'] = vec(13 + 3 * beat, 5 + 3 * step, 4)
    c['ear_L'], c['ear_R'] = vec(5 + 0 * t, 8 * beat, 0), vec(5 + 0 * t, 8 * beat, 0)
    c['tail_sway'], c['tail_curl'] = 24 * wave(t, 1.2), 22
    return c


@clip('Merchant_ReceiveBits', 2.6, emotion='Excited', markers=((.8, 'bits_take'), (1.9, 'bits_hide')), hand='R', face=((0, 'Neutral'), (.7, 'Excited'), (2.0, 'Happy'), (2.6, 'Neutral')))
def receive_bits(t, T):
    w = bump(t, .05, .4, 2.0, 2.5)
    out = bump(t, .2, .65, .85, 1.2)
    toss = keys(t, (0, 0), (1.15, 0), (1.27, -.022), (1.42, .040), (1.62, -.010), (1.8, 0), (T, 0))
    c = {**base(t, T, 1, .5), **carry(w, out, toss)}
    c['grip_R'] = hands(t, (0, 'relaxed'), (.6, 'open'), (.8, 'open'), (.95, 'fist'), (1.2, 'cup'), (1.42, 'open'), (1.68, 'fist'), (2.0, 'fist'), (T, 'relaxed'))
    c['spine'] = vec(-2 + 6 * out, 2, -2)
    c['chest'] = vec(5 * out, 4 + 9 * out, -2.5)
    joy = bump(t, 1.0, 1.4, 1.9, 2.5)
    c['cog'] = vec(.006 + 0 * t, -.010 + .15 * np.clip(toss, 0, 1), 0)
    c['head'] = vec(2 - 5 * joy, -4 * joy, 2 + 8 * joy)
    c['tail_sway'], c['tail_lift'], c['tail_curl'] = 40 * wave(t, .8) * joy, 18 * joy, 26 * joy
    c['ear_L'] = c['ear_R'] = vec(0 * t, -8 * joy, 0)
    return c


@clip('Merchant_RejectOffer', 2.6, emotion='Annoyed', face=((0, 'Neutral'), (.3, 'Annoyed'), (2.0, 'Annoyed'), (2.6, 'Neutral')))
def reject(t, T):
    w = bump(t, .1, .5, 1.8, 2.5)
    shake = wave(t, .55) * bump(t, .4, .65, 1.4, 1.8)
    c = {**base(t, T, 1, .4), **hip('L', w)}
    c['arm_R'] = vec(4 + 46 * w, 17 + 12 * w, 6 - 16 * w)
    c['elbow_R'] = 26 + 78 * w
    c['fore_R'] = -72 * w
    c['wrist_R'] = vec(6 - 12 * w, 20 * shake, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.45, 'point'), (1.8, 'point'), (T, 'relaxed'))
    c['chest'] = add(c['chest'], vec(-4 * w, -7 * w, 0))
    c['neck'] = vec(0 * t, -5 * w, 1)
    c['head'] = vec(2 - 4 * w, -7 * w + 11 * shake, 2 - 6 * w)
    c['ear_L'] = c['ear_R'] = vec(0 * t, 28 * w, 12 * w)
    c['tail_sway'], c['tail_lift'] = 30 * wave(t, .7) * w, -5 * w
    return c


@clip('Merchant_AcceptOffer', 2.4, emotion='Happy', face=((0, 'Neutral'), (.3, 'Happy'), (.95, 'Wink'), (1.35, 'Happy'), (2.4, 'Neutral')))
def accept(t, T):
    """Zaciśnięta pięść, zdecydowane skinienie, wyciągnięta dłoń: umowa stoi."""
    c = base(t, T, 1, .4)
    fist = bump(t, .08, .34, .60, .9)
    w = bump(t, .60, 1.0, 1.75, 2.3)
    c['arm_R'] = vec(4 + 38 * fist, 17 + 6 * fist, 6)
    c['elbow_R'] = 26 + 92 * fist - 18 * bump(t, .3, .42, .46, .6)
    c['ik_R'] = w
    c['reach_R'], c['fingers_dir_R'], c['palm_dir_R'], c['pole_R'] = (-.075, .555, .275), (.15, -.05, 1), (.95, .2, 0), (-.6, -1, -.4)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.3, 'fist'), (.62, 'fist'), (1.0, 'flat'), (1.75, 'flat'), (T, 'relaxed'))
    nod = bump(t, .28, .45, .5, .75) + .5 * bump(t, .95, 1.1, 1.15, 1.35)
    c['spine'] = vec(-2 + 5 * w, 2, -2)
    c['chest'] = vec(4 * w, 4 + 8 * w, -2.5)
    c['head'] = vec(2 + 11 * nod - 3 * w, -4 * w, 2 + 6 * w)
    c['tail_sway'], c['tail_curl'] = 34 * wave(t, .8) * bump(t, .2, .6, 1.8, 2.3), 20 * bump(t, .2, .6, 1.8, 2.3)
    return c


@clip('Merchant_WaveGoodbye', 2.8, emotion='Happy', face=((0, 'Neutral'), (.4, 'Happy'), (2.3, 'Happy'), (2.8, 'Neutral')))
def goodbye(t, T):
    w = bump(t, .1, .55, 2.1, 2.7)
    f = wave(t, .46) * bump(t, .45, .7, 1.8, 2.2)
    c = {**base(t, T, 1, .4), **hip('L', w)}
    c['arm_R'] = vec(4 + 58 * w, 17 + 50 * w + 5 * f, 6 - 26 * w)
    c['elbow_R'] = 26 + 62 * w + 6 * f
    c['fore_R'] = -66 * w
    c['wrist_R'] = vec(6 - 6 * w, 26 * f, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.5, 'open'), (2.1, 'open'), (T, 'relaxed'))
    c['chest'] = add(c['chest'], vec(0 * t, -3 * w, 3 * w + 1.5 * f))
    c['head'] = vec(2 + 0 * t, 0, 2 + 10 * w + 2 * f)
    c['tail_sway'], c['tail_lift'], c['tail_curl'] = 36 * wave(t, .92) * w, 14 * w, 16 * w
    c['ear_L'] = c['ear_R'] = vec(0 * t, 0, 6 * w)
    return c


_ = (T_, _foot)
