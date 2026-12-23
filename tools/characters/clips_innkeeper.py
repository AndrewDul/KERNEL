"""Ruch Karczmarza (Host): ciężki, serdeczny, bez pośpiechu. Tu jest też cała sekwencja nalewania piwa."""
from acting import *
from motion import T_, drift, mv, mix, spring
from innkeeper import J, MUG, SPOUT, TOWEL
from shapes import V

LEFT_FOOT, RIGHT_FOOT = (.018, 0, .010, 0, 22, 0), (-.018, 0, -.004, 0, -22, 0)
STANCE = {
    'cog': (0, -.007, 0), 'pelvis': (0, 0, 0), 'spine': (-1, 0, 0), 'chest': (-1, 0, 0), 'neck': (2, 0, 0), 'head': (2, 0, 0),
    'foot_L': LEFT_FOOT, 'foot_R': RIGHT_FOOT,
    'arm_L': (6, 15, 10), 'elbow_L': 30, 'wrist_L': (6, 0, 0), 'grip_L': 'relaxed',
    'arm_R': (6, 15, 10), 'elbow_R': 30, 'wrist_R': (6, 0, 0), 'grip_R': 'relaxed',
    'towel': 0,
}
#: Lada, do której pasują klipy z kuflem: blat na tej wysokości, krawędź w tej odległości od stóp.
COUNTER, EDGE = .470, .345
MUG_REST = V(0, SPOUT[1] - .030 - MUG['height'], SPOUT[2])
HANDLE = MUG_REST + V(-.090, .088, 0)
ON_COUNTER = V(-.165, COUNTER, .425) - MUG_REST          # przesunięcie kufla względem miejsca pod kranem
FILL = MUG['height'] - MUG['floor'] - .022
HOLD = {'on_R': 'Mug', 'reach_R': HANDLE, 'fingers_dir_R': (.30, -.05, .95), 'palm_dir_R': (.95, 0, -.30), 'pole_R': (-1, -.75, -.35)}


def after(r):
    t = np.arange(r.n) / FPS
    # Fartuch: dół dogania biodra i ustępuje przed kolanami.
    for q, k in (('R', 'R'), ('C', ''), ('L', 'L')):
        if k:
            knee = r.P[f'Knee_{k}'] - r.P['Pelvis']
            ahead = np.degrees(np.arctan2(knee[:, 2] - (r.rest[f'Knee_{k}'] - r.rest['Pelvis'])[2], .12))
        else:
            ahead = .5 * sum(np.degrees(np.arctan2((r.P[f'Knee_{m}'] - r.P['Pelvis'])[:, 2], .12)) for m in 'LR')
        push = -np.clip(ahead, 0, 40) * .75
        lean = -np.degrees(np.arcsin(np.clip(r.R['Pelvis'][:, 2, 1], -1, 1)))
        z = r.P['Pelvis'][:, 2] * 700 + r.P['Pelvis'][:, 0] * (300 if k == 'L' else -300 if k == 'R' else 0)
        loose = spring(z, 2.0, .35, r.loop) - z
        a = np.minimum(spring(push, 4.5, .6, r.loop) + loose * .35 - 0 * lean, 3)
        b = spring(a, 3.0, .4, r.loop) - a * .4
        yaw = {'R': -52, 'C': 0, 'L': 52}[q]
        turned = lambda x: ry(np.full(r.n, yaw)) @ rx(x) @ ry(np.full(r.n, -yaw))
        r.refresh(f'Apron_{q}1', turned(a))
        r.refresh(f'Apron_{q}2', turned(np.minimum(b, 4)))
    r.hang('Apron_Knot', .07, .22)
    # Ścierka: leży na ramieniu albo zwisa z lewej dłoni.
    w = r.get('towel')
    if w.max() > 0:
        parent, hand = 'Shoulder_L', 'Socket_Hand_L'
        offset = r.rest['Towel'] - r.rest[parent]
        held = r.P[hand]
        facing = r.R['Torso'] @ ry(np.full(r.n, 30.0))
        local = mix(np.broadcast_to(np.eye(3), (r.n, 3, 3)), T_(r.R[parent]) @ facing, w)
        lying = r.P[parent] + mv(r.R[parent], offset)
        arc = np.sin(np.pi * np.clip(w, 0, 1))[:, None] * np.array([.035, .070, .030])
        at = lying * (1 - w[:, None]) + held * w[:, None] + arc
        size = np.stack([1 - .30 * w, 0 * w + 1, 1 - .62 * w], 1)
        r.refresh('Towel', local, mv(T_(r.R[parent]), at - lying), size)
        for bone in ('Towel_F1', 'Towel_F2', 'Towel_B1', 'Towel_B2'):
            up = r.parent[bone]
            s = -1 if '_F' in bone else 1
            still = r.local[bone].copy()
            r.hang(bone, .09, .45, limit=38)
            swing = r.local[bone]
            # Na ramieniu materiał trzyma się pancerza, w dłoni wisi swobodnie.
            r.refresh(bone, mix(still, swing, np.clip(w, 0, 1) * .9))
            _ = (up, s)
    else:
        lag = r.R['Torso'][:, 2, 1] * 60
        s = spring(lag, 2.4, .35, r.loop) - lag
        r.refresh('Towel_F1', rx(np.minimum(s * .8, 0)))
        r.refresh('Towel_B1', rx(np.maximum(s * .8, 0)))
    _ = t


reel = Reel(STANCE, after)
clip = reel.clip


def base(t, T, count=2, amount=1.0):
    """Oddech unosi beczkę i ramiona, ciężar przechodzi z nogi na nogę."""
    b, s = wave(t, T / count, -.25), wave(t, T, .1)
    out = {'cog': vec(.007 * s * amount, -.007 + .0018 * b * amount, 0), 'pelvis': vec(0 * t, 0, -1.6 * s * amount), 'spine': vec(-1 - .8 * b * amount, 0, .9 * s * amount),
           'chest': vec(-1 - 1.2 * b * amount, 0, 1.0 * s * amount), 'neck': vec(2 + .8 * b, 0, 0)}
    for k in 'LR':
        out[f'arm_{k}'] = vec(6 + 0 * t, 15 + 1.3 * b * amount, 10)
        out[f'shrug_{k}'] = vec(0 * t, .0022 * b * amount, 0)
    return out


def nod_wave(t, period, w):
    return np.abs(wave(t, period)) * w


@clip('Innkeeper_Idle', 6.0, True, emotion='Neutral')
def idle(t, T):
    c = base(t, T, 2)
    c['head'] = vec(2 + 1.5 * drift(t, T, 2), 3 * drift(t, T, 6), 2.0 * wave(t, T, .35))
    c['grip_R'] = hands(t, (0, 'relaxed'), (2.2, 'relaxed'), (2.7, 'cup'), (3.3, 'relaxed'), (T, 'relaxed'), loop=T)
    return c


@clip('Innkeeper_Idle_LookAround', 6.4, emotion='Happy')
def look_around(t, T):
    """Gospodarz ogląda salę i sprawdza, czy nikomu niczego nie brakuje."""
    c = base(t, T, 2, .8)
    yaw = keys(t, (0, 0), (.5, 0), (1.4, 32), (2.5, 34), (3.7, -30), (4.8, -32), (5.8, 0), (T, 0))
    c['pelvis'] = add(c['pelvis'], vec(0 * t, yaw * .10, 0))
    c['chest'] = add(c['chest'], vec(0 * t, yaw * .25, 0))
    c['neck'] = vec(2 + 0 * t, yaw * .25, 0)
    c['head'] = vec(2 + 5 * bump(t, 1.7, 1.95, 2.0, 2.3) - 2 * bump(t, 3.6, 4, 4.6, 5.2), yaw * .55, yaw * .10)
    return c


@clip('Innkeeper_Walk', .90, True, emotion='Neutral', speed=.27 / .90)
def walk(t, T):
    c = walk_feet(t, T, .27, .036, width=-.004, toe_up=14, heel_up=24, stance=.62, yaw=17)
    s = lambda q: np.cos(2 * np.pi * (t / T - q))
    d = lambda q: np.cos(4 * np.pi * (t / T - q))
    c['cog'] = vec(.021 * wave(t, T, -.06), -.019 + .009 * d(.33), 0)
    c['pelvis'] = vec(0 * t, -8 * s(0), 4.5 * wave(t, T, -.04))
    c['spine'] = vec(-1 + 0 * t, 5 * s(.03), -2 * wave(t, T, -.06))
    c['chest'] = vec(-2 + 1.6 * d(.10), 7 * s(.06), 2.5 * wave(t, T, -.07))
    c['neck'] = vec(3 - 1.2 * d(.16), -3 * s(.07), -1.5 * wave(t, T, -.09))
    c['head'] = vec(1 - 1.8 * d(.20), -2 * s(.1), -3 * wave(t, T, -.12))
    for k, q in (('L', 1), ('R', -1)):
        c[f'arm_{k}'] = vec(6 - q * 20 * s(.02), 17 + 2 * d(.1), 14)
        c[f'elbow_{k}'] = 38 - q * 9 * s(.11)
        c[f'wrist_{k}'] = vec(8 - q * 6 * s(.2), 0, 0)
        c[f'shrug_{k}'] = vec(0 * t, .004 * d(.12), 0)
    return c


def _turn(t, T, angle):
    _, c = turning(J['ankle'][0], t, T, angle, 3, .026, LEFT_FOOT, RIGHT_FOOT)
    s = np.sign(angle)
    ahead = keys(t, (0, 0), (.22 * T, 1), (.62 * T, .5), (T, 0)) * s
    c['cog'] = vec(.013 * wave(t, T / 3) * bump(t, 0, .1 * T, .85 * T, T), -.007 - .009 * np.sin(np.pi * t / T), 0)
    c['pelvis'] = vec(0 * t, 0, 2.5 * wave(t, T / 3, .1) * bump(t, 0, .1 * T, .85 * T, T))
    c['chest'] = vec(-1 + 0 * t, 8 * ahead, 0)
    c['neck'] = vec(2 + 0 * t, 10 * ahead, 0)
    c['head'] = vec(2 + 0 * t, 18 * ahead, -3 * ahead)
    for k in 'LR':
        c[f'arm_{k}'] = vec(6 + 0 * t, 15 + 8 * np.sin(np.pi * t / T), 10)
    return c


@clip('Innkeeper_TurnLeft', 1.6, emotion='Neutral', turn=90)
def turn_left(t, T):
    return _turn(t, T, 90)


@clip('Innkeeper_TurnRight', 1.6, emotion='Neutral', turn=-90)
def turn_right(t, T):
    return _turn(t, T, -90)


@clip('Innkeeper_Greet', 3.2, emotion='Happy')
def greet(t, T):
    """Szeroko rozkłada ramiona i kłania się z nich całym ciężarem."""
    w = bump(t, .2, .85, 2.0, 3.0)
    wind = bump(t, .02, .22, .30, .7)
    bow = bump(t, 1.0, 1.4, 1.7, 2.3)
    c = {}
    for k in 'LR':
        c[f'arm_{k}'] = vec(6 + 34 * w - 8 * wind, 15 + 40 * w - 5 * wind, 10 - 34 * w)
        c[f'elbow_{k}'] = 30 + 26 * w + 20 * wind
        c[f'fore_{k}'] = -64 * w
        c[f'wrist_{k}'] = vec(6 - 16 * w, 0, 0)
        c[f'grip_{k}'] = hands(t, (0, 'relaxed'), (.8, 'open'), (2.1, 'open'), (T, 'relaxed'))
        c[f'shrug_{k}'] = vec(0 * t, .008 * w, 0)
    c['cog'] = vec(0 * t, -.007 - .008 * wind - .006 * bow, 0)
    c['spine'] = vec(-1 - 4 * w + 7 * bow, 0, 0)
    c['chest'] = vec(-1 - 4 * w + 7 * bow, 0, 0)
    c['head'] = vec(2 - 5 * w + 9 * bow, 0, 7 * w)
    return c


@clip('Innkeeper_Talk', 5.6, True, emotion='Talking')
def talk(t, T):
    c = base(t, T, 2, .8)
    a = keys(t, (0, 0), (.5, 1), (1.3, .8), (1.9, .1), (2.6, 0), (3.2, .9), (4.4, .8), (5.0, 0), (T, 0), loop=T)
    b = keys(t, (0, 0), (1.7, 0), (2.2, 1), (2.8, .7), (3.3, 1), (4.4, .8), (5.0, 0), (T, 0), loop=T)
    for k, q in (('R', a), ('L', b)):
        c[f'arm_{k}'] = vec(6 + 26 * q, 15 + 14 * q, 10 - 24 * q)
        c[f'elbow_{k}'] = 30 + 48 * q
        c[f'fore_{k}'] = -50 * q
    c['wrist_R'] = vec(6 - 18 * keys(t, (0, 0), (.5, 1), (1.0, 0), (1.4, .8), (2, 0), (3.3, 1), (3.9, 0), (T, 0), loop=T), 0, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.5, 'open'), (1.0, 'cup'), (1.4, 'open'), (2.1, 'relaxed'), (3.2, 'open'), (4.4, 'cup'), (T, 'relaxed'), loop=T)
    c['grip_L'] = hands(t, (0, 'relaxed'), (1.7, 'relaxed'), (2.2, 'open'), (4.4, 'open'), (T, 'relaxed'), loop=T)
    nod = keys(t, (0, 0), (.5, 5), (.9, 0), (1.4, 4), (1.9, 0), (2.3, 4), (2.9, 0), (3.3, 6), (3.9, 0), (T, 0), loop=T)
    c['chest'] = add(c['chest'], vec(nod * .3, 5 * b - 5 * a, 0))
    c['head'] = vec(2 + nod, 5 * wave(t, T, .1), 4 * wave(t, T, .4))
    return c


@clip('Innkeeper_Listen', 4.6, True, emotion='Listening')
def listen(t, T):
    """Dłonie splecione na beczce, głowa przechylona, dobroduszne potakiwanie."""
    c = base(t, T, 2, .8)
    for k, s in (('L', 1), ('R', -1)):
        c.update({f'ik_{k}': 1, f'on_{k}': 'Torso', f'reach_{k}': (s * .125, .455 + (.006 if s > 0 else 0), .222), f'fingers_dir_{k}': (-s * .93, -.06, .36), f'palm_dir_{k}': (-s * .36, 0, -.93), f'pole_{k}': (s, -.6, -.2), f'grip_{k}': 'cup'})
    nod = keys(t, (0, 0), (1.3, 0), (1.65, 8), (2.0, 1), (2.35, 7), (2.8, 0), (T, 0), loop=T)
    c['head'] = vec(4 + nod, -3, 9 + 1.5 * wave(t, T))
    return c


@clip('Innkeeper_Laugh', 3.6, emotion='Excited')
def laugh(t, T):
    """Śmiech idzie z brzucha: beczka podskakuje, barki za nią."""
    w = bump(t, .15, .65, 2.5, 3.4)
    ha = nod_wave(t, .56, bump(t, .4, .7, 2.1, 2.8))
    late = nod_wave(t - .07, .56, bump(t, .45, .75, 2.1, 2.8))
    c = {}
    for k, s in (('L', 1), ('R', -1)):
        c.update({f'ik_{k}': w, f'on_{k}': 'Torso', f'reach_{k}': (s * .190, .500, .165), f'fingers_dir_{k}': (-s * .70, -.12, .70), f'palm_dir_{k}': (-s * .7, 0, -.7), f'pole_{k}': (s, -.15, -.5), f'grip_{k}': hands(t, (0, 'relaxed'), (.6, 'open'), (2.6, 'open'), (T, 'relaxed'))})
        c[f'shrug_{k}'] = vec(0 * t, .010 * late + .004 * w, 0)
    c['cog'] = vec(0 * t, -.007 - .003 * w - .008 * ha, -.006 * w)
    c['spine'] = vec(-1 - 5 * w + 3 * ha, 0, 0)
    c['chest'] = vec(-1 - 6 * w + 4 * late, 0, 1.5 * wave(t, 1.12) * w)
    c['neck'] = vec(2 - 5 * w, 0, 0)
    c['head'] = vec(2 - 10 * w + 5 * late, 0, 3 * wave(t, 1.12, .1) * w)
    return c


@clip('Innkeeper_Think', 5.0, True, emotion='Thinking')
def think(t, T):
    c = base(t, T, 2, .7)
    rub = wave(t, T / 4)
    c.update({'ik_R': 1, 'on_R': 'Head', 'reach_R': vec(-.075 + .007 * rub, .776 + 0 * t, .160), 'fingers_dir_R': (.42, .80, .15), 'palm_dir_R': (.45, .05, -.85), 'pole_R': (-.8, -1, .3), 'grip_R': 'cup'})
    c.update({'ik_L': 1, 'on_L': 'Torso', 'reach_L': (.105, .470, .222), 'fingers_dir_L': (-.93, .05, .36), 'palm_dir_L': (-.36, 0, -.93), 'pole_L': (1, -.6, -.2), 'grip_L': 'cup'})
    c['head'] = vec(-5 + 1.5 * wave(t, T, .2), 9 + 3 * wave(t, T), -7)
    c['neck'] = vec(0 * t, 4, 0)
    return c


@clip('Innkeeper_LeanOnCounter', 5.0, True, emotion='Happy', counter=True)
def lean(t, T):
    """Obie dłonie na blacie, ciężar na rękach, pogawędka z gościem."""
    c = base(t, T, 2, .7)
    c['cog'] = vec(.004 * wave(t, T), -.010 + .0015 * wave(t, T / 2), .030)
    c['pelvis'] = vec(4 + 0 * t, 0, -1.5 * wave(t, T))
    c['spine'] = vec(5 + 0 * t, 0, 0)
    c['chest'] = vec(5 - 1.0 * wave(t, T / 2, -.25), 0, 1.2 * wave(t, T))
    for k, s in (('L', 1), ('R', -1)):
        c.update({f'ik_{k}': 1, f'reach_{k}': (s * .245, COUNTER + .022, EDGE + .030), f'fingers_dir_{k}': (s * .12, -.02, 1), f'palm_dir_{k}': (0, -1, 0), f'pole_{k}': (s, -.25, -.55), f'grip_{k}': 'flat'})
        c[f'shrug_{k}'] = vec(0 * t, .010, 0)
    c['neck'] = vec(-2 + 0 * t, 0, 0)
    c['head'] = vec(-6 + 3 * keys(t, (0, 0), (1.9, 0), (2.2, 1), (2.6, 0), (T, 0), loop=T), 8 * keys(t, (0, 0), (.8, 1), (2.0, 1), (3.0, -1), (4.2, -1), (T, 0), loop=T), 3 * wave(t, T, .2))
    return c


# --- kufel, kran, ścierka ---
def mug_at(t, *path, turn=None):
    """Droga kufla: (czas, przesunięcie od miejsca pod kranem)."""
    out = {'move:Mug': keys(t, *path)}
    if turn is not None:
        out['bone:Mug'] = turn
    return out


def beer(t, level, foam):
    """Poziom piwa 0–1 i piana 0–1. Pianę niesie powierzchnia piwa."""
    level = np.broadcast_to(np.asarray(level, float), len(t))
    foam = np.broadcast_to(np.asarray(foam, float), len(t))
    y = np.maximum(level, .004)
    wide = .90 + .10 * np.clip((level - .82) / .18, 0, 1)
    size = np.maximum(foam, .004)
    return {'scale:Beer': vec(1 + 0 * t, y, 1), 'move:Foam': vec(0 * t, (y - 1) * FILL, 0), 'scale:Foam': vec(wide * np.minimum(size * 4, 1), size, wide * np.minimum(size * 4, 1))}


def stream(t, start, stop, level):
    """Strumień zaczyna się w wylewce, dochodzi do powierzchni piwa i odrywa się na końcu."""
    top = SPOUT[1]
    surface = MUG_REST[1] + MUG['floor'] + np.maximum(level, .004) * FILL
    room = top - surface
    front = np.minimum(.4 * np.maximum(t - start, 0) + .5 * 4.9 * np.maximum(t - start, 0) ** 2, room)
    back = np.minimum(.25 * np.maximum(t - stop, 0) + .5 * 4.9 * np.maximum(t - stop, 0) ** 2, room)
    long = np.maximum(front - back, .0002)
    thin = np.clip((t - start) / .15, .25, 1) * (1 - .62 * np.clip((t - stop + .55) / .55, 0, 1))
    live = (long > .001).astype(float)
    pulse = 1 + .05 * np.sin(t * 31)
    out = {'move:Stream': vec(0 * t, -back, 0), 'scale:Stream': vec(thin * live * pulse + 1e-4, long / .15, thin * live * pulse + 1e-4)}
    return out, live


def drop(t, hang, fall, level):
    """Ostatnia kropla: rośnie na krawędzi wylewki, odrywa się i wpada do kufla."""
    room = SPOUT[1] - (MUG_REST[1] + MUG['floor'] + FILL * level) - .030
    y = np.minimum(.5 * 4.9 * np.maximum(t - fall, 0) ** 2, room)
    size = np.clip((t - hang) / max(fall - hang, .01), 0, 1) ** .6 * (y < room - 1e-6)
    return {'move:Drop': vec(0 * t, -y - .004, 0), 'scale:Drop': np.repeat(np.maximum(size, 1e-4)[:, None], 3, 1)}


LEVER = {'on_L': 'Tap_Lever', 'fingers_dir_L': (-.42, -.18, .88), 'palm_dir_L': (0, -1, -.1), 'pole_L': (1, -.10, -.35)}
OPEN = -58


def lever_grip(w):
    from innkeeper import V as _V
    return {**LEVER, 'ik_L': w, 'reach_L': LEVER_AT + _V(0, .006, 0)}


def _lever():
    import innkeeper
    from body import Body
    from robot import skeleton
    b = Body('_')
    skeleton(b, J)
    b.bone('Barrel', 'Torso', J['chest'])
    innkeeper.tap(b)
    return b.bones['Socket_Lever'].at


LEVER_AT = _lever()
PROPS = ('Mug',)
WATCH = (17, 0, 0)


def body_for_mug(t, reachout, low):
    """Ciało pomaga ręce: pochyla się do blatu i zagląda pod kran."""
    return {'cog': vec(0 * t, -.007 - .004 * low, .016 * reachout), 'pelvis': vec(5 * reachout, 0, 0), 'spine': vec(-1 + 4 * reachout, 8 * reachout, 0), 'chest': vec(-1 + 4 * reachout, 20 * reachout, 0), 'shoulder_R': vec(0 * t, 14 * reachout, 0),
            'neck': vec(2 + 5 * low, -12 * reachout, 0)}


@clip('Innkeeper_PickUpMug', 1.6, emotion='Neutral', counter=True, shows=PROPS, markers=((.62, 'grab'),))
def pick_up(t, T):
    w, out = bump(t, .05, .55), bump(t, .05, .55, .8, 1.5)
    c = {**body_for_mug(t, out, 0 * t), **HOLD, 'ik_R': w, **beer(t, 0, 0)}
    c.update(mug_at(t, (0, ON_COUNTER), (.68, ON_COUNTER), (1.05, ON_COUNTER * .8 + V(-.02, .085, -.02)), (T, CARRY)))
    c['grip_R'] = hands(t, (0, 'relaxed'), (.42, 'open'), (.64, 'handle'), (T, 'handle'))
    c['head'] = vec(2 + 12 * out, -14 * out, 0)
    return c


CARRY = V(-.150, .135, .090)       # kufel uniesiony przed piersią


@clip('Innkeeper_PutDownMug', 1.6, emotion='Neutral', counter=True, shows=PROPS, markers=((.85, 'mug_down'),))
def put_down(t, T):
    out = bump(t, .1, .7, 1.0, 1.6)
    c = {**body_for_mug(t, out, 0 * t), **HOLD, 'ik_R': bump(-t, -1.5, -.98), **beer(t, 0, 0)}
    c.update(mug_at(t, (0, CARRY), (.55, ON_COUNTER + V(0, .05, 0)), (.85, ON_COUNTER), (T, ON_COUNTER)))
    c['grip_R'] = hands(t, (0, 'handle'), (.9, 'handle'), (1.08, 'open'), (T, 'relaxed'))
    c['head'] = vec(2 + 11 * out, -13 * out, 0)
    return c


def towel_reach(t, a, b, c, d):
    """Lewa dłoń sięga do ścierki na własnym ramieniu."""
    return {'ik_L': bump(t, a, b, c, d), 'on_L': 'Torso', 'reach_L': (.232, .700, .128), 'fingers_dir_L': (-.05, .75, -.60), 'palm_dir_L': (0, -.55, -.80), 'pole_L': (1, -1, .4)}


@clip('Innkeeper_RemoveTowel', 1.6, emotion='Neutral', markers=((.55, 'towel_grab'),), end='towel')
def remove_towel(t, T):
    c = {**towel_reach(t, .05, .5, .62, 1.15), 'towel': bump(t, .55, 1.05)}
    w = bump(t, .75, 1.35)
    c['arm_L'] = vec(6 + 30 * w, 15 + 6 * w, 10 - 20 * w)
    c['elbow_L'] = 30 + 54 * w
    c['fore_L'] = -10 * w
    c['grip_L'] = hands(t, (0, 'relaxed'), (.4, 'open'), (.58, 'cloth'), (T, 'cloth'))
    look = bump(t, .1, .4, .8, 1.4)
    c['head'] = vec(2 + 4 * look, 20 * look, 4 * look)
    c['chest'] = vec(-1 + 0 * t, 6 * bump(t, .6, .9, 1.0, 1.5), 0)
    return c


WIPE_ARM = {'arm_L': (36, 21, -10), 'elbow_L': 84, 'fore_L': -10, 'grip_L': 'cloth', 'towel': 1}


@clip('Innkeeper_ReturnTowel', 1.7, emotion='Happy', markers=((1.0, 'towel_down'),), start='towel')
def return_towel(t, T):
    c = {**towel_reach(t, .15, .75, 1.05, 1.55), 'towel': 1 - bump(t, .55, 1.0)}
    w = 1 - bump(t, .1, .7)
    c['arm_L'] = vec(6 + 30 * w, 15 + 6 * w, 10 - 20 * w)
    c['elbow_L'] = 30 + 54 * w
    c['fore_L'] = -10 * w
    c['grip_L'] = hands(t, (0, 'cloth'), (.98, 'cloth'), (1.12, 'open'), (T, 'relaxed'))
    pat = bump(t, 1.05, 1.15, 1.18, 1.3)
    c['head'] = vec(2 + 3 * pat, 13 * bump(t, .3, .7, 1.0, 1.5), 6 * bump(t, .9, 1.2, 1.3, 1.65))
    c['chest'] = vec(-1 + 0 * t, -5 * bump(t, .5, .8, .95, 1.4), 0)
    return c


@clip('Innkeeper_CleanMug', 4.0, True, emotion='Happy', shows=PROPS, start='towel', end='towel')
def clean_mug(t, T):
    """Prawa trzyma kufel za ucho, lewa krąży ścierką po jego brzegu."""
    c = base(t, T, 1, .5)
    spin = 2 * np.pi * t / T * 4
    tilt = 16 + 4 * wave(t, T)
    c.update({**HOLD, 'ik_R': 1, 'grip_R': 'handle', **beer(t, 0, 0)})
    c['move:Mug'] = vec(-.030 + .004 * np.sin(spin), .165 + .004 * wave(t, T, .2), .012)
    c['bone:Mug'] = vec(8 + 0 * t, 10 * wave(t, T, .1), -tilt)
    c.update({'ik_L': 1, 'on_L': 'Mug', 'towel': 1, 'reach_L': vec(.052 + .012 * np.cos(spin) + MUG_REST[0], MUG_REST[1] + MUG['height'] - .012 + .016 * np.sin(spin / 2), MUG_REST[2] + .030 * np.sin(spin)),
              'fingers_dir_L': (-.72, .08, .60), 'palm_dir_L': (-.60, -.55, -.55), 'pole_L': (1, -.6, -.1), 'grip_L': 'cloth'})
    look = keys(t, (0, 1), (1.6, 1), (2.0, .2), (3.0, .2), (3.5, 1), (T, 1), loop=T)
    c['head'] = vec(2 + 15 * look, -4 * look, 5 + 2 * wave(t, T, .3))
    c['neck'] = vec(2 + 5 * look, 0, 0)
    return c


# Nalewanie. Czasy znaczników są wspólne dla pełnej sekwencji i dla dźwięku w grze.
POUR = {'grab': .70, 'look': 1.45, 'under': 2.35, 'lever': 2.75, 'open': 3.05, 'flow': 3.12, 'foam': 4.2, 'close': 6.35, 'stop': 6.62, 'drop': 7.15, 'lift': 7.75, 'nod': 8.4, 'serve': 9.35, 'end': 9.9}


@clip('Innkeeper_PourBeer', 9.9, emotion='Happy', counter=True, shows=('Mug', 'Stream', 'Drop'),
      markers=((.70, 'grab'), (2.35, 'mug_under_tap'), (2.75, 'lever_grip'), (3.05, 'tap_open'), (3.12, 'stream_start'), (3.30, 'beer_in_mug'), (4.2, 'foam'), (6.35, 'tap_close'), (6.72, 'stream_stop'), (7.15, 'last_drop'), (7.75, 'mug_lift'), (9.35, 'serve')),
      face=((0, 'Neutral'), (1.1, 'Curious'), (2.3, 'Neutral'), (4.2, 'Happy'), (6.3, 'Neutral'), (8.2, 'Happy'), (9.9, 'Happy')))
def pour(t, T):
    p = POUR
    level = keys(t, (0, 0), (3.30, 0), (3.9, .16), (6.4, .94), (6.85, 1.0), (T, 1))
    foam = keys(t, (0, 0), (3.6, 0), (4.4, .28), (6.7, 1.0), (7.6, .92), (T, .84))
    c = {**HOLD, **beer(t, level, foam)}
    c['ik_R'] = bump(t, .10, .62)
    lift = V(-.110, .185, .105)
    show = V(-.095, .225, .085)
    low = V(-.130, -.014, .006)
    c['move:Mug'] = keys(t, (0, ON_COUNTER), (.76, ON_COUNTER), (1.15, lift), (1.45, show), (1.70, show), (2.05, low), (2.35, (0, 0, 0)), (7.45, (0, 0, 0)), (7.75, (-.130, -.012, .008)), (8.10, lift * V(1, .72, 1.1)), (8.65, lift * V(1, .78, 1.1)), (9.05, ON_COUNTER + V(.05, .035, .02)), (9.35, ON_COUNTER + V(.06, 0, .02)), (T, ON_COUNTER + V(.06, 0, .02)))
    tip = bump(t, 1.15, 1.5, 1.62, 2.0)
    c['bone:Mug'] = vec(20 * tip, 0, -14 * tip)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.45, 'open'), (.70, 'handle'), (9.42, 'handle'), (9.6, 'open'), (T, 'open'))
    c['ik_R'] = c['ik_R'] * bump(-t, -T - .35, -9.50) if False else c['ik_R']
    turn = OPEN * bump(t, 2.95, 3.30, p['close'] - .12, p['stop'] + .08)
    c['bone:Tap_Lever'] = vec(0 * t, turn, 0)
    c.update(lever_grip(bump(t, 2.15, 2.72, 6.85, 7.45)))
    c['grip_L'] = hands(t, (0, 'relaxed'), (2.45, 'open'), (2.78, 'lever'), (6.8, 'lever'), (7.0, 'open'), (7.6, 'relaxed'), (T, 'relaxed'))
    flow, _ = stream(t, p['flow'], p['stop'], level)
    c.update(flow)
    c.update(drop(t, 6.85, p['drop'], 1.0))
    out = bump(t, .05, .6, .85, 1.35) + bump(t, 8.7, 9.25)
    watch = bump(t, 1.95, 2.5, 7.1, 7.8)
    nod = bump(t, 8.05, 8.35, 8.5, 8.8)
    c['cog'] = vec(.004 * wave(t, 3.3) * watch, -.007 - .003 * watch + .0015 * wave(t, 2.6), .016 * out)
    c['pelvis'] = vec(5 * out, 0, 0)
    c['spine'] = vec(-1 + 4 * out - 1.0 * watch, 8 * out, 0)
    c['chest'] = vec(-1 + 4 * out + .8 * wave(t, 2.6, .2), 20 * out + 3 * tip, 0)
    c['shoulder_R'] = vec(0 * t, 14 * out, 0)
    c['neck'] = vec(2 + 7 * watch + 3 * out, -12 * out, 0)
    c['head'] = vec(2 + 12 * watch + 10 * out - 3 * tip + 9 * nod, -12 * out - 7 * tip, 5 * tip + 4 * watch * wave(t, 3.3, .2) - 9 * nod)
    c['shrug_L'] = vec(0 * t, .008 * bump(t, 2.9, 3.2, 3.4, 3.8), 0)
    return c


@clip('Innkeeper_PositionMug', 1.4, emotion='Neutral', shows=PROPS, markers=((1.0, 'mug_under_tap'),))
def position_mug(t, T):
    w = bump(t, .1, .9)
    c = {**HOLD, 'ik_R': 1, 'grip_R': 'handle', **beer(t, 0, 0)}
    c['move:Mug'] = keys(t, (0, CARRY), (.55, (-.130, -.014, .006)), (1.0, (0, 0, 0)), (T, (0, 0, 0)))
    c['neck'], c['head'] = vec(2 + 7 * w, 0, 0), vec(2 + 12 * w, 0, 0)
    return c


def _at_tap(t):
    return {**HOLD, 'ik_R': 1, 'grip_R': 'handle', 'neck': vec(9 + 0 * t, 0, 0), 'head': vec(14 + 0 * t, 0, 1.5 * wave(t, 2.6))}


@clip('Innkeeper_OpenTap', 1.4, emotion='Neutral', shows=('Mug', 'Stream'), markers=((.55, 'lever_grip'), (.85, 'tap_open'), (.95, 'stream_start')))
def open_tap(t, T):
    level = keys(t, (0, 0), (1.12, 0), (T, .06))
    c = {**_at_tap(t), **beer(t, level, 0), **lever_grip(bump(t, 0, .5)), 'bone:Tap_Lever': vec(0 * t, OPEN * bump(t, .75, 1.10), 0)}
    c['grip_L'] = hands(t, (0, 'relaxed'), (.3, 'open'), (.56, 'lever'), (T, 'lever'))
    c.update(stream(t, .95, 99, level)[0])
    return c


@clip('Innkeeper_CloseTap', 1.8, emotion='Neutral', shows=('Mug', 'Stream', 'Drop'), markers=((.35, 'tap_close'), (.62, 'stream_stop'), (1.15, 'last_drop')))
def close_tap(t, T):
    c = {**_at_tap(t), **beer(t, 1, 1), **lever_grip(bump(t, -1, -.5, 1.0, 1.6)), 'bone:Tap_Lever': vec(0 * t, OPEN * (1 - bump(t, .20, .60)), 0)}
    c['grip_L'] = hands(t, (0, 'lever'), (.95, 'lever'), (1.2, 'open'), (T, 'relaxed'))
    c.update(stream(t, -1, .52, 1.0)[0])
    c.update(drop(t, .75, 1.15, 1.0))
    return c


@clip('Innkeeper_ServeBeer', 2.6, emotion='Happy', counter=True, shows=PROPS, markers=((1.25, 'serve'),))
def serve(t, T):
    """Przesuwa pełny kufel w stronę gościa i zaprasza otwartą dłonią."""
    out = bump(t, .2, 1.0, 1.5, 2.3)
    goal = V(-.120, COUNTER, .440) - MUG_REST
    c = {**body_for_mug(t, out, 0 * t), **HOLD, 'ik_R': 1 - bump(t, 1.42, 2.1), **beer(t, 1, .85)}
    c['move:Mug'] = keys(t, (0, CARRY), (.45, CARRY + V(.02, .02, .03)), (1.0, goal + V(0, .030, 0)), (1.25, goal), (T, goal))
    c['grip_R'] = hands(t, (0, 'handle'), (1.32, 'handle'), (1.5, 'open'), (T, 'relaxed'))
    c['arm_L'] = vec(6 + 24 * out, 15 + 22 * out, 10 - 24 * out)
    c['elbow_L'], c['fore_L'] = 30 + 34 * out, -56 * out
    c['grip_L'] = hands(t, (0, 'relaxed'), (.9, 'open'), (1.6, 'open'), (T, 'relaxed'))
    c['head'] = vec(2 + 5 * out, 0, 10 * bump(t, .9, 1.4, 1.8, 2.5))
    return c


@clip('Innkeeper_CleanCounter', 3.6, True, emotion='Neutral', counter=True, start='towel', end='towel')
def clean_counter(t, T):
    a = 2 * np.pi * t / T * 3
    c = {'towel': 1, 'grip_L': 'flat', 'ik_L': 1, 'reach_L': vec(.170 + .075 * np.cos(a) + .02 * wave(t, T), COUNTER + .030, EDGE + .045 + .030 * np.sin(a)), 'fingers_dir_L': vec(-.15 + .1 * np.cos(a), -.05, 1), 'palm_dir_L': (0, -1, 0), 'pole_L': (1, -.1, -.5)}
    c.update({'ik_R': 1, 'reach_R': (-.245, COUNTER + .022, EDGE + .030), 'fingers_dir_R': (-.12, -.02, 1), 'palm_dir_R': (0, -1, 0), 'pole_R': (-1, -.25, -.55), 'grip_R': 'flat'})
    c['cog'] = vec(.008 * np.cos(a), -.010, .032 + .005 * np.sin(a))
    c['pelvis'] = vec(4 + 0 * t, 0, 0)
    c['spine'] = vec(6 + 0 * t, 0, 0)
    c['chest'] = vec(7 + 1.5 * np.sin(a), 4 * np.cos(a), 0)
    c['neck'], c['head'] = vec(5 + 0 * t, 0, 0), vec(8 + 0 * t, 9 + 4 * np.cos(a - .5), 3)
    return c


@clip('Innkeeper_CheckTap', 3.0, emotion='Curious', markers=((1.2, 'tap_knock'), (1.45, 'tap_knock')))
def check_tap(t, T):
    """Zagląda na własny kran i puka w niego palcem."""
    w = bump(t, .15, .8, 2.1, 2.8)
    knock = bump(t, 1.05, 1.2, 1.22, 1.34) + bump(t, 1.34, 1.45, 1.47, 1.62)
    c = {'ik_R': w, 'on_R': 'Torso', 'reach_R': vec(-.082 + .014 * knock, .590 + 0 * t, .325), 'fingers_dir_R': (.80, -.05, .55), 'palm_dir_R': (.45, -.55, -.65), 'pole_R': (-1, -.35, -.2)}
    c['grip_R'] = hands(t, (0, 'relaxed'), (.7, 'point'), (2.1, 'point'), (T, 'relaxed'))
    c['spine'] = vec(-1 - 3 * w, 0, 0)
    c['neck'] = vec(2 + 12 * w, 0, 0)
    c['head'] = vec(2 + 13 * w, 0, 9 * bump(t, .7, 1.1, 1.3, 1.7) - 9 * bump(t, 1.6, 1.9, 2.1, 2.6))
    return c


@clip('Innkeeper_FixLeakingTap', 5.0, emotion='Annoyed', shows=('Drop',), markers=((.7, 'drip'), (1.5, 'drip'), (2.0, 'lever_grip'), (3.1, 'tap_tight')),
      face=((0, 'Neutral'), (.8, 'Surprised'), (1.5, 'Annoyed'), (3.2, 'Annoyed'), (3.7, 'Happy'), (5.0, 'Neutral')))
def fix_tap(t, T):
    """Kapie. Dokręca kurek z wysiłkiem, czeka chwilę i kiwa głową z ulgą."""
    y = np.zeros(len(t))
    size = np.zeros(len(t))
    for a in (.7, 1.5, 2.3):
        fall = np.maximum(t - a, 0)
        d = .5 * 4.9 * fall ** 2
        on = (t > a - .45) & (d < SPOUT[1] - .01)
        y = np.where(on, d, y)
        size = np.where(on, np.clip((t - a + .45) / .45, 0, 1) ** .6, size)
    c = {'move:Drop': vec(0 * t, -y - .004, 0), 'scale:Drop': np.repeat(np.maximum(size, 1e-4)[:, None], 3, 1)}
    strain = bump(t, 2.3, 2.6, 3.0, 3.2)
    c['bone:Tap_Lever'] = vec(0 * t, 13 * bump(t, 2.3, 2.9, 3.3, 3.6) + 1.5 * np.sin(t * 60) * strain, 0)
    c.update(lever_grip(bump(t, 1.4, 1.95, 3.4, 4.0)))
    c['grip_L'] = hands(t, (0, 'relaxed'), (1.6, 'open'), (2.0, 'lever'), (3.35, 'lever'), (3.6, 'open'), (T, 'relaxed'))
    look = bump(t, .25, .75, 3.9, 4.6)
    c['chest'] = vec(-1 - 3 * strain, -6 * strain, 1.2 * np.sin(t * 60) * strain * .4)
    c['shrug_L'] = vec(0 * t, .012 * strain, 0)
    c['shrug_R'] = vec(0 * t, .006 * strain, 0)
    c['arm_R'] = vec(6 + 10 * strain, 15 + 16 * strain, 10)
    c['grip_R'] = hands(t, (0, 'relaxed'), (2.2, 'relaxed'), (2.6, 'fist'), (3.0, 'fist'), (3.4, 'relaxed'), (T, 'relaxed'))
    nod = bump(t, 3.7, 3.9, 3.95, 4.2)
    c['neck'] = vec(2 + 10 * look, 0, 0)
    c['head'] = vec(2 + 12 * look + 6 * nod, 0, 7 * bump(t, .8, 1.1, 1.3, 1.7) + 5 * nod)
    return c


@clip('Innkeeper_WaveGoodbye', 3.4, emotion='Happy')
def goodbye(t, T):
    w = bump(t, .15, .8, 2.5, 3.3)
    f = wave(t, .60) * bump(t, .65, .95, 2.2, 2.7)
    c = base(t, T, 1, .4)
    c['arm_R'] = vec(6 + 56 * w, 15 + 52 * w + 5 * f, 10 - 24 * w)
    c['elbow_R'] = 30 + 58 * w + 5 * f
    c['fore_R'] = -60 * w
    c['wrist_R'] = vec(6 - 6 * w, 20 * f, 0)
    c['grip_R'] = hands(t, (0, 'relaxed'), (.75, 'open'), (2.5, 'open'), (T, 'relaxed'))
    c['chest'] = add(c['chest'], vec(-2 * w, 0, 3 * w + 1.5 * f))
    c['head'] = vec(2 + 0 * t, 0, 8 * w + 1.5 * f)
    return c


_ = (V, TOWEL, WATCH, WIPE_ARM)
