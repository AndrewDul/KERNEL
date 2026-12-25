import { WATER_LEVEL } from '../climate.js';
import { bumpOf, isRowed, rangeOf, rowingOf, speedOf, type BoatState } from './boatState.js';

/**
 * Punkty kadłuba w układzie łódki: x w lewo, z do dziobu, i głębokość, której potrzebują. Kolizja sprawdza
 * je wszystkie, także w obrocie. Dziób unosi się nad wodę, więc może wsunąć się na piasek.
 */
export const HULL = [
  [0, 2.45, 0.08], [0.75, 1.5, 0.2], [-0.75, 1.5, 0.2], [1.02, 0, 0.34], [-1.02, 0, 0.34],
  [0.85, -1.9, 0.34], [-0.85, -1.9, 0.34], [0.45, -2.7, 0.34], [-0.45, -2.7, 0.34],
] as const;
/** Pale pomostu z tools/village/structures.py. Są cieńsze niż odstęp punktów kadłuba, więc sprawdza się je osobno. */
const PILES = [
  ...[0.4, 4.3, 8.2, 12.1, 16.7].flatMap((far) => [[69 + far, -9.42], [69 + far, -6.58]] as const),
  [82.5, -4.3], [85.9, -4.3],
] as const;
const PILE = 0.2;
const STEP = 1 / 60;

export interface Motion {
  x: number;
  z: number;
  yaw: number;
  /** Prędkość do przodu, w bok i obrotu. */
  speed: number;
  drift: number;
  spin: number;
}

export type Bottom = (x: number, z: number) => number | undefined;

export function hullPoint({ x, z, yaw }: Pick<Motion, 'x' | 'z' | 'yaw'>, side: number, ahead: number): { x: number; z: number } {
  return { x: x + Math.cos(yaw) * side + Math.sin(yaw) * ahead, z: z - Math.sin(yaw) * side + Math.cos(yaw) * ahead };
}

/** Czy punkt z zapasem leży w obrysie kadłuba. Ten sam kształt burt ma model łódki. */
export function isInHull({ x, z, yaw }: Pick<Motion, 'x' | 'z' | 'yaw'>, px: number, pz: number, slack = 0): boolean {
  const side = (px - x) * Math.cos(yaw) - (pz - z) * Math.sin(yaw);
  const ahead = ((px - x) * Math.sin(yaw) + (pz - z) * Math.cos(yaw)) / (2.8 + slack);
  if (Math.abs(ahead) >= 1) {
    return false;
  }
  const width = 1.18 * (ahead < 0 ? 1 - 0.3 * Math.abs(ahead) ** 2.4 : 1 - ahead ** 2.5);
  return Math.abs(side) < width + slack;
}

/** Czy łódka mieści się tu na wodzie. Pomost i brzeg są w mapie wysokości wyżej niż woda. */
export const isAfloat = (at: Pick<Motion, 'x' | 'z' | 'yaw'>, bottom: Bottom): boolean =>
  !PILES.some(([x, z]) => isInHull(at, x, z, PILE)) &&
  HULL.every(([side, ahead, draft]) => {
    const { x, z } = hullPoint(at, side, ahead);
    const floor = bottom(x, z);
    return floor !== undefined && floor < WATER_LEVEL - draft;
  });

/** Tak szybko łódka zsuwa się z mielizny podczas skrętu, w m/s. */
const SLIDE = 0.9;

/** Kierunek od punktów kadłuba, które dotykają dna albo pala, do środka łódki. */
function shove(at: Pick<Motion, 'x' | 'z' | 'yaw'>, bottom: Bottom): { x: number; z: number } {
  const touching = [
    ...HULL.map(([side, ahead, draft]) => ({ ...hullPoint(at, side, ahead), draft })).filter(({ x, z, draft }) => (bottom(x, z) ?? 9) >= WATER_LEVEL - draft),
    ...PILES.map(([x, z]) => ({ x, z })).filter(({ x, z }) => isInHull(at, x, z, PILE)),
  ];
  const x = touching.reduce((sum, point) => sum + at.x - point.x, 0);
  const z = touching.reduce((sum, point) => sum + at.z - point.z, 0);
  const length = Math.hypot(x, z);
  return length < 1e-6 ? { x: 0, z: 0 } : { x: x / length, z: z / length };
}

/**
 * Jeden krok żeglugi. Skręt zależy od ruchu, boczny dryf gaśnie, a długa klatka dzieli się na małe
 * kroki, więc przy spadku płynności łódka nie przeskoczy brzegu. Zwraca siłę uderzenia.
 */
export function sail(motion: Motion, state: BoatState, gas: number, rudder: number, dt: number, bottom: Bottom): number {
  let bump = 0;
  const hasPower = !isRowed(state);
  const top = hasPower ? speedOf(state) : rowingOf(state);
  let left = Math.min(dt, 0.25);
  while (left > 1e-6) {
    const step = Math.min(STEP, left);
    left -= step;
    const goal = gas > 0 ? gas * top : gas * top * 0.35;
    const rate = Math.abs(goal) > Math.abs(motion.speed) && goal * motion.speed >= 0 ? 0.9 : gas < 0 && motion.speed > 0 ? 1.9 : 0.55;
    motion.speed += (goal - motion.speed) * (1 - Math.exp(-rate * step));
    const grip = Math.max(-1, Math.min(1, motion.speed / 1.6));
    motion.spin += (rudder * 0.85 * (Math.abs(grip) < 0.12 ? 0.22 : grip) - motion.spin) * (1 - Math.exp(-2.4 * step));
    motion.drift += (-motion.spin * motion.speed * 0.22 - motion.drift) * (1 - Math.exp(-1.6 * step));
    const next = {
      yaw: motion.yaw - motion.spin * step,
      x: motion.x + (Math.sin(motion.yaw) * motion.speed + Math.cos(motion.yaw) * motion.drift) * step,
      z: motion.z + (Math.cos(motion.yaw) * motion.speed - Math.sin(motion.yaw) * motion.drift) * step,
    };
    // Oparta o brzeg łódka zsuwa się podczas skrętu na głębszą wodę, więc nigdy nie utyka na stałe.
    const slide = (): Motion | undefined => {
      const off = shove(next, bottom);
      const x = motion.x + off.x * SLIDE * step;
      const z = motion.z + off.z * SLIDE * step;
      return [next.yaw, motion.yaw].map((yaw) => ({ ...motion, x, z, yaw })).find((at) => isAfloat(at, bottom));
    };
    let slid: Motion | undefined;
    if (isAfloat(next, bottom)) {
      Object.assign(motion, next);
    } else if (rudder !== 0 && (slid = slide()) !== undefined) {
      Object.assign(motion, slid);
      motion.speed *= 1 - 3 * step;
      bump = Math.max(bump, Math.abs(motion.speed) * 0.4);
    } else if (isAfloat({ ...next, yaw: motion.yaw }, bottom)) {
      motion.x = next.x;
      motion.z = next.z;
      motion.spin = 0;
    } else {
      const hit = Math.abs(motion.speed);
      const { keeps, costs } = bumpOf(state);
      bump = Math.max(bump, hit);
      if (hit > 0.5) {
        state.charge = Math.max(0, state.charge - costs);
      }
      motion.speed *= -0.25 * keeps;
      motion.drift = 0;
      if (isAfloat({ ...motion, yaw: next.yaw }, bottom)) {
        motion.yaw = next.yaw;
      }
    }
    if (hasPower) {
      state.charge = Math.max(0, state.charge - (Math.abs(gas) * step * 100) / rangeOf(state));
    }
  }
  return bump;
}

/** Wyspa z tools/village/island.py: środek i promienie linii wody. */
export const ISLAND = { x: 114, z: 48, radiusX: 13, radiusZ: 9.5 } as const;
export const isOnIsland = ({ x, z }: { x: number; z: number }): boolean =>
  Math.hypot((x - ISLAND.x) / ISLAND.radiusX, (z - ISLAND.z) / ISLAND.radiusZ) < 1.15;

/** Tu kończy się jezioro, po którym się pływa. Dalej jest już tylko widok. */
export const LAKE = { minZ: -86, maxX: 134, maxZ: 134 } as const;

/** Za granicą jeziora prąd łagodnie zawraca łódkę, zamiast zatrzymywać ją na niewidzialnej ścianie. */
export function turnBack(motion: Motion, dt: number): boolean {
  const east = Math.max(0, motion.x - LAKE.maxX);
  const south = Math.max(0, motion.z - LAKE.maxZ);
  const north = Math.max(0, LAKE.minZ - motion.z);
  const over = Math.max(east, south, north);
  if (over === 0) {
    return false;
  }
  const push = (far: number): number => 5.5 * Math.min(1, far / 3) * dt;
  motion.speed *= Math.exp(-2.4 * Math.min(1, over / 3) * dt);
  motion.x -= push(east);
  motion.z += push(north) - push(south);
  return true;
}

/** Zatopione rzeczy, które podnosi tylko wciągarka. Każda jest na dnie dokładnie raz. */
export const SUNKEN = [{ x: 85.5, z: -24 }, { x: 88, z: 14 }, { x: 84, z: 44 }] as const;

export function nearestSunken(state: BoatState, x: number, z: number): { id: number; distance: number } | undefined {
  return SUNKEN.map((spot, id) => ({ id, distance: Math.hypot(spot.x - x, spot.z - z) }))
    .filter(({ id }) => !state.raised.includes(id))
    .sort((a, b) => a.distance - b.distance)[0];
}
