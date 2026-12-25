/**
 * Fizyka bilarda: toczenie z hamowaniem, zderzenia bil, bandy i łuzy. Układ stołu: środek w (0, 0),
 * x wzdłuż, z w poprzek, w metrach. Krok jest stały, więc wynik nie zależy od liczby klatek.
 */
export const TABLE = { halfX: 1.2, halfZ: 0.6 } as const;
/** Promień bili: prawdziwy powiększony 1,35 raza, tak jak model. */
export const BALL = 0.02857 * 1.35;
/** Promień otworu łuzy i miejsca ich środków. */
const POCKET = { corner: 0.082, side: 0.074 } as const;
/** Od środka łuzy do końca bandy, wzdłuż niej. Tyle samo przerwy ma model stołu. */
const MOUTH = { corner: 0.105, side: 0.079 } as const;
export const POCKETS = [-1, 0, 1].flatMap((x) =>
  [-1, 1].map((z) => ({
    x: x * (TABLE.halfX + 0.012),
    z: z * (TABLE.halfZ + (x === 0 ? 0.034 : 0.012)),
    radius: x === 0 ? POCKET.side : POCKET.corner,
    mouth: x === 0 ? MOUTH.side : MOUTH.corner,
  })),
);
const STEP = 1 / 480;
/** Opór toczenia w m/s², sprężystość bil i band. */
const ROLLING = 0.2;
const DRAG = 0.28;
const BOUNCE = 0.95;
const CUSHION = 0.78;
export const HARDEST = 4.6;

export interface Ball {
  id: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  isDown: boolean;
}

export interface Shot {
  /** Pierwsza trafiona bila. */
  first: number | undefined;
  /** Wbite bile w kolejności. */
  downs: number[];
  /** Czy po trafieniu jakaś bila dotknęła bandy. */
  hasRail: boolean;
}

export const newShot = (): Shot => ({ first: undefined, downs: [], hasRail: false });

/** Trójkąt z ósemką w środku i różnymi rodzajami w rogach. */
const RACK = [1, 9, 2, 10, 8, 3, 11, 4, 12, 5, 6, 13, 7, 14, 15];

export function rack(): Ball[] {
  const balls: Ball[] = [{ id: 0, x: -TABLE.halfX / 2, z: 0, vx: 0, vz: 0, isDown: false }];
  let index = 0;
  for (let row = 0; row < 5; row++) {
    for (let k = 0; k <= row; k++) {
      balls.push({
        id: RACK[index++] ?? 0,
        // Bile leżą o włos od siebie i minimalnie nierówno, jak w prawdziwym trójkącie, więc rozbicie się rozchodzi.
        x: TABLE.halfX / 2 + row * BALL * 1.775 + Math.sin(index * 12.9) * BALL * 0.012,
        z: (k - row / 2) * BALL * 2.05 + Math.sin(index * 7.7) * BALL * 0.012,
        vx: 0,
        vz: 0,
        isDown: false,
      });
    }
  }
  return balls;
}

export const isMoving = (balls: readonly Ball[]): boolean => balls.some(({ vx, vz, isDown }) => !isDown && (vx !== 0 || vz !== 0));

/** W świetle łuzy nie ma bandy. */
function hasCushion(x: number, z: number, axis: 'x' | 'z'): boolean {
  return POCKETS.every((pocket) => {
    const along = axis === 'z' ? Math.abs(x - pocket.x) : Math.abs(z - pocket.z);
    const across = axis === 'z' ? Math.abs(z - pocket.z) : Math.abs(x - pocket.x);
    return along > pocket.mouth || across > 0.2;
  });
}

function stepOnce(balls: Ball[], shot: Shot): void {
  for (const ball of balls) {
    if (ball.isDown || (ball.vx === 0 && ball.vz === 0)) {
      continue;
    }
    const speed = Math.hypot(ball.vx, ball.vz);
    const next = Math.max(0, speed - (ROLLING + DRAG * speed) * STEP);
    const share = next < 0.004 ? 0 : next / speed;
    ball.vx *= share;
    ball.vz *= share;
    ball.x += ball.vx * STEP;
    ball.z += ball.vz * STEP;
    const pocket = POCKETS.find(({ x, z, radius }) => Math.hypot(ball.x - x, ball.z - z) < radius * 0.9);
    if (pocket !== undefined) {
      Object.assign(ball, { x: pocket.x, z: pocket.z, vx: 0, vz: 0, isDown: true });
      shot.downs.push(ball.id);
      continue;
    }
    for (const [axis, half] of [['x', TABLE.halfX], ['z', TABLE.halfZ]] as const) {
      const limit = half - BALL;
      const side = Math.sign(ball[axis]);
      if (Math.abs(ball[axis]) > limit && hasCushion(ball.x, ball.z, axis)) {
        ball[axis] = side * limit;
        const key = axis === 'x' ? 'vx' : 'vz';
        if (ball[key] * side > 0) {
          ball[key] *= -CUSHION;
          shot.hasRail ||= shot.first !== undefined;
        }
      } else if (Math.abs(ball[axis]) > half + 0.05) {
        // Róg wlotu łuzy: bila, która minęła bandę, zawsze wpada.
        const near = POCKETS.reduce((a, b) => (Math.hypot(ball.x - a.x, ball.z - a.z) < Math.hypot(ball.x - b.x, ball.z - b.z) ? a : b));
        Object.assign(ball, { x: near.x, z: near.z, vx: 0, vz: 0, isDown: true });
        shot.downs.push(ball.id);
        break;
      }
    }
  }
  for (let i = 0; i < balls.length; i++) {
    const a = balls[i];
    for (let k = i + 1; k < balls.length; k++) {
      const b = balls[k];
      if (a === undefined || b === undefined || a.isDown || b.isDown) {
        continue;
      }
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const gap = dx * dx + dz * dz;
      if (gap >= 4 * BALL * BALL || gap === 0) {
        continue;
      }
      const distance = Math.sqrt(gap);
      const nx = dx / distance;
      const nz = dz / distance;
      const overlap = (2 * BALL - distance) / 2;
      a.x -= nx * overlap;
      a.z -= nz * overlap;
      b.x += nx * overlap;
      b.z += nz * overlap;
      const closing = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      if (closing <= 0) {
        continue;
      }
      const push = (closing * (1 + BOUNCE)) / 2;
      a.vx -= push * nx;
      a.vz -= push * nz;
      b.vx += push * nx;
      b.vz += push * nz;
      if (shot.first === undefined && (a.id === 0 || b.id === 0)) {
        shot.first = a.id === 0 ? b.id : a.id;
      }
    }
  }
}

/** Symulacja z zapasem czasu. Długa klatka dzieli się na te same kroki. */
export class PoolPhysics {
  balls: Ball[];
  #rest = 0;

  constructor(balls: Ball[] = rack()) {
    this.balls = balls;
  }

  update(elapsed: number, shot: Shot): void {
    this.#rest += Math.min(elapsed, 0.25);
    while (this.#rest >= STEP) {
      this.#rest -= STEP;
      stepOnce(this.balls, shot);
    }
  }

  /** Liczy uderzenie do końca od razu. */
  settle(shot: Shot): void {
    for (let i = 0; i < 480 * 40 && isMoving(this.balls); i++) {
      stepOnce(this.balls, shot);
    }
  }

  strike(angle: number, power: number): void {
    const cue = this.balls[0];
    if (cue !== undefined) {
      const speed = 0.35 + (HARDEST - 0.35) * Math.max(0, Math.min(1, power)) ** 1.4;
      cue.vx = Math.cos(angle) * speed;
      cue.vz = Math.sin(angle) * speed;
    }
  }
}

export type Group = 'full' | 'half';
export type Side = 0 | 1;

/** Uproszczona ósemka: po rozbiciu pierwsza wbita bila wybiera grupę, na końcu wchodzi czarna. */
export interface PoolGame {
  turn: Side;
  groups: [Group | undefined, Group | undefined];
  /** Po faulu przeciwnik ustawia białą za linią. */
  isBallInHand: boolean;
  winner: Side | undefined;
  last: 'break' | 'turn' | 'again' | 'foul' | 'won' | 'lost';
}

export const newGame = (): PoolGame => ({ turn: 0, groups: [undefined, undefined], isBallInHand: false, winner: undefined, last: 'break' });

export const groupOf = (id: number): Group | undefined => (id === 0 || id === 8 ? undefined : id < 8 ? 'full' : 'half');

export function left(balls: readonly Ball[], group: Group | undefined): number {
  return balls.filter(({ id, isDown }) => !isDown && groupOf(id) === group && group !== undefined).length;
}

/** Rozstrzyga uderzenie. Zmienia stan partii i ustawia białą po faulu. */
export function judge(game: PoolGame, balls: Ball[], shot: Shot, before: number): void {
  const { turn } = game;
  const rival: Side = turn === 0 ? 1 : 0;
  const own = game.groups[turn];
  const cue = balls.find(({ id }) => id === 0);
  const isScratch = shot.downs.includes(0);
  const isFree = own === undefined;
  const wrongFirst =
    shot.first === undefined || (isFree ? shot.first === 8 : before > 0 ? groupOf(shot.first) !== own : shot.first !== 8);
  const isFoul = isScratch || wrongFirst || (shot.downs.length === 0 && !shot.hasRail);
  if (isScratch && cue !== undefined) {
    Object.assign(cue, freeSpot(balls), { vx: 0, vz: 0, isDown: false });
  }
  if (shot.downs.includes(8)) {
    game.winner = before === 0 && !isFree && !isFoul ? turn : rival;
    game.last = game.winner === turn ? 'won' : 'lost';
    return;
  }
  const scored = shot.downs.filter((id) => groupOf(id) !== undefined);
  if (isFree && !isFoul && scored[0] !== undefined) {
    const group = groupOf(scored[0]);
    game.groups[turn] = group;
    game.groups[rival] = group === 'full' ? 'half' : 'full';
  }
  const mine = game.groups[turn];
  const isAgain = !isFoul && scored.some((id) => groupOf(id) === mine);
  game.isBallInHand = isFoul;
  game.last = isFoul ? 'foul' : isAgain ? 'again' : 'turn';
  if (!isAgain) {
    game.turn = rival;
  }
}

/** Wolne miejsce białej za linią rozbicia. */
export function freeSpot(balls: readonly Ball[]): { x: number; z: number } {
  for (let ring = 0; ring < 40; ring++) {
    for (const side of [1, -1]) {
      const spot = { x: -TABLE.halfX / 2 - Math.floor(ring / 12) * 0.09, z: side * (ring % 12) * 0.045 };
      if (balls.every(({ id, x, z, isDown }) => id === 0 || isDown || Math.hypot(x - spot.x, z - spot.z) > 2.1 * BALL)) {
        return spot;
      }
    }
  }
  return { x: -TABLE.halfX / 2, z: 0 };
}

export const canPlace = (balls: readonly Ball[], x: number, z: number): boolean =>
  Math.abs(z) < TABLE.halfZ - BALL && x > -TABLE.halfX + BALL && x < -TABLE.halfX / 2 + 0.02 &&
  balls.every((ball) => ball.id === 0 || ball.isDown || Math.hypot(ball.x - x, ball.z - z) > 2.05 * BALL);

/** Droga białej do pierwszej przeszkody i kierunek trafionej bili, do rysowania celownika. */
export function aimLine(balls: readonly Ball[], angle: number): { x: number; z: number; hit?: { id: number; x: number; z: number; dx: number; dz: number } } {
  const cue = balls.find(({ id }) => id === 0);
  if (cue === undefined) {
    return { x: 0, z: 0 };
  }
  const dx = Math.cos(angle);
  const dz = Math.sin(angle);
  let length = Infinity;
  let target: Ball | undefined;
  for (const ball of balls) {
    if (ball.id === 0 || ball.isDown) {
      continue;
    }
    const rx = ball.x - cue.x;
    const rz = ball.z - cue.z;
    const along = rx * dx + rz * dz;
    const aside = Math.abs(rx * dz - rz * dx);
    if (along > 0 && aside < 2 * BALL) {
      const reach = along - Math.sqrt(4 * BALL * BALL - aside * aside);
      if (reach < length) {
        length = reach;
        target = ball;
      }
    }
  }
  const wall = Math.min(
    dx === 0 ? Infinity : (Math.sign(dx) * (TABLE.halfX - BALL) - cue.x) / dx,
    dz === 0 ? Infinity : (Math.sign(dz) * (TABLE.halfZ - BALL) - cue.z) / dz,
  );
  if (wall < length || target === undefined) {
    return { x: cue.x + dx * Math.max(0, wall), z: cue.z + dz * Math.max(0, wall) };
  }
  const x = cue.x + dx * Math.max(0, length);
  const z = cue.z + dz * Math.max(0, length);
  return { x, z, hit: { id: target.id, x: target.x, z: target.z, dx: (target.x - x) / (2 * BALL), dz: (target.z - z) / (2 * BALL) } };
}

/** Prosty przeciwnik: najłatwiejsza bila do łuzy, z niewielkim błędem ręki. */
export function planShot(game: PoolGame, balls: readonly Ball[], random: () => number): { angle: number; power: number } {
  const cue = balls.find(({ id }) => id === 0);
  const own = game.groups[game.turn];
  const rest = left(balls, own);
  const wanted = balls.filter(({ id, isDown }) =>
    !isDown && id !== 0 && (own === undefined ? id !== 8 : rest > 0 ? groupOf(id) === own : id === 8));
  let best = { angle: random() * 6.28, power: 0.45, cost: Infinity };
  for (const ball of wanted) {
    for (const pocket of POCKETS) {
      if (cue === undefined) {
        break;
      }
      const toPocket = Math.hypot(pocket.x - ball.x, pocket.z - ball.z);
      const ghostX = ball.x - ((pocket.x - ball.x) / toPocket) * 2 * BALL;
      const ghostZ = ball.z - ((pocket.z - ball.z) / toPocket) * 2 * BALL;
      const reach = Math.hypot(ghostX - cue.x, ghostZ - cue.z);
      const cut = ((ghostX - cue.x) * (pocket.x - ball.x) + (ghostZ - cue.z) * (pocket.z - ball.z)) / (reach * toPocket);
      const angle = Math.atan2(ghostZ - cue.z, ghostX - cue.x);
      const line = aimLine(balls, angle);
      const isClear = line.hit?.id === ball.id;
      const cost = reach + toPocket * 1.4 + (1 - cut) * 3 + (cut < 0.25 ? 9 : 0) + (isClear ? 0 : 12);
      if (cost < best.cost) {
        best = { angle, power: Math.min(0.85, 0.22 + (reach + toPocket / Math.max(0.3, cut)) * 0.17), cost };
      }
    }
  }
  return { angle: best.angle + (random() - 0.5) * 0.045, power: best.power * (0.94 + random() * 0.12) };
}
