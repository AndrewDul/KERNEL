import type { Root, Skeleton, Turn } from './skeleton.js';

/** Otoczenie, które zwierzęta czytają. Nie zna silnika graficznego, więc działa też w testach. */
export interface Surroundings {
  floor: (x: number, z: number) => number;
  clearance: (x: number, z: number) => number;
  water: number;
  /** Godzina od 0 do 24, noc od 0 do 1 i siła wiatru. */
  hour: number;
  night: number;
  time: number;
  pix: { x: number; y: number; z: number; speed: number };
  /** Łódka i spławik płoszą albo wabią ryby. */
  boat: { x: number; z: number; speed: number };
  bait: { x: number; z: number } | undefined;
  ripple: (x: number, z: number, size: number, power: number) => void;
  random: () => number;
}

/** Jedno zwierzę. Gatunki dziedziczą po nim i ustawiają kąty części w `pose`. */
export abstract class Creature implements Root {
  readonly pose: Turn[];
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  roll = 0;
  size = 1;
  speed = 0;
  /** Promień, którym Pix omija duże zwierzę. Zero oznacza, że zwierzę samo ustępuje. */
  space = 0;
  /** Nazwa bieżącej czynności, do testów i panelu deweloperskiego. */
  mood = 'spokój';
  readonly #parts: Map<string, Turn>;

  constructor(skeleton: Skeleton) {
    this.pose = skeleton.newPose();
    this.#parts = new Map(skeleton.names.map((name, index) => [name, this.pose[index] ?? { x: 0, y: 0, z: 0, size: 1 }]));
  }

  part(name: string): Turn {
    const turn = this.#parts.get(name);
    if (turn === undefined) {
      throw new Error(`Zwierzę nie ma części ${name}.`);
    }
    return turn;
  }

  /** Czy zwierzę jest teraz na zewnątrz. Zmiana następuje tylko poza kadrem. */
  isActive(around: Surroundings): boolean {
    return around.hour >= 0;
  }

  abstract update(dt: number, around: Surroundings): void;

  distanceTo({ x, z }: { x: number; z: number }): number {
    return Math.hypot(x - this.x, z - this.z);
  }
}

/** Płynne dojście do wartości, niezależne od liczby klatek. */
export const toward = (value: number, goal: number, rate: number, dt: number): number =>
  goal + (value - goal) * Math.exp(-rate * dt);

export const turnToward = (yaw: number, goal: number, most: number): number => {
  const left = Math.atan2(Math.sin(goal - yaw), Math.cos(goal - yaw));
  return yaw + Math.max(-most, Math.min(most, left));
};

export interface Home {
  x: number;
  z: number;
  r: number;
}

export interface Pace {
  /** Najszybszy obrót w radianach na sekundę, przyspieszenie i hamowanie. */
  turn: number;
  gain: number;
  brake: number;
  /** Odstęp od przeszkód. */
  radius: number;
}

/** Chód po ziemi: cel, płynna prędkość, hamowanie przed celem i omijanie przeszkód wzrokiem. */
export class Walk {
  readonly #body: Creature;
  readonly #pace: Pace;
  goal: { x: number; z: number } | undefined;
  #stuck = 0;

  constructor(body: Creature, pace: Pace) {
    this.#body = body;
    this.#pace = pace;
  }

  /** Losowy, osiągalny wzrokiem punkt w siedlisku. */
  pick({ x, z, r }: Home, around: Surroundings, far = r): void {
    for (let tries = 0; tries < 14; tries++) {
      const angle = around.random() * 2 * Math.PI;
      const reach = Math.sqrt(around.random()) * r;
      const goal = { x: x + Math.sin(angle) * reach, z: z + Math.cos(angle) * reach };
      if (Math.hypot(goal.x - this.#body.x, goal.z - this.#body.z) < far && this.#isFree(goal.x, goal.z, around) && this.#sees(goal, around)) {
        this.goal = goal;
        return;
      }
    }
    this.goal = undefined;
  }

  #isFree(x: number, z: number, around: Surroundings): boolean {
    return around.clearance(x, z) > this.#pace.radius && around.floor(x, z) > around.water + 0.06;
  }

  #sees({ x, z }: { x: number; z: number }, around: Surroundings): boolean {
    const far = Math.hypot(x - this.#body.x, z - this.#body.z);
    for (let d = 0.4; d < far; d += 0.4) {
      const share = d / far;
      if (!this.#isFree(this.#body.x + (x - this.#body.x) * share, this.#body.z + (z - this.#body.z) * share, around)) {
        return false;
      }
    }
    return true;
  }

  /** Jeden krok w stronę celu. Zwraca true, gdy zwierzę dotarło albo nie ma celu. */
  step(dt: number, top: number, around: Surroundings): boolean {
    const body = this.#body;
    const { turn, gain, brake, radius } = this.#pace;
    const { goal } = this;
    const far = goal === undefined ? 0 : Math.hypot(goal.x - body.x, goal.z - body.z);
    // Prędkość, z której da się jeszcze wyhamować przed celem.
    const safe = goal === undefined || far < 0.06 ? 0 : Math.min(top, Math.sqrt(2 * brake * far) + 0.04);
    let heading = body.yaw;
    if (goal !== undefined && far > 0.06) {
      const direct = Math.atan2(goal.x - body.x, goal.z - body.z);
      const ahead = radius + 0.25 + body.speed * 0.45;
      heading = direct;
      for (const bend of [0, 0.45, -0.45, 0.9, -0.9, 1.5, -1.5]) {
        const way = direct + bend;
        if (this.#isFree(body.x + Math.sin(way) * ahead, body.z + Math.cos(way) * ahead, around)) {
          heading = way;
          break;
        }
      }
    }
    const off = Math.abs(Math.atan2(Math.sin(heading - body.yaw), Math.cos(heading - body.yaw)));
    const wanted = safe * Math.max(0.12, 1 - off * 0.75);
    body.speed += Math.max(-brake * dt, Math.min(gain * dt, wanted - body.speed));
    if (safe > 0) {
      body.yaw = turnToward(body.yaw, heading, turn * dt);
    }
    const x = body.x + Math.sin(body.yaw) * body.speed * dt;
    const z = body.z + Math.cos(body.yaw) * body.speed * dt;
    if (this.#isFree(x, z, around) || around.clearance(x, z) > around.clearance(body.x, body.z)) {
      body.x = x;
      body.z = z;
      this.#stuck = 0;
    } else {
      body.speed = 0;
      this.#stuck += dt;
    }
    if (this.#stuck > 0.8) {
      this.#stuck = 0;
      this.goal = undefined;
    }
    body.y = around.floor(body.x, body.z);
    if (goal === undefined || far < 0.08 + body.speed * 0.03) {
      this.goal = undefined;
      return true;
    }
    return false;
  }

  /** Ucieczka od punktu: najdalsze wolne miejsce w siedlisku po przeciwnej stronie. */
  flee(from: { x: number; z: number }, { x, z, r }: Home, around: Surroundings, far = 3.2): void {
    const body = this.#body;
    const away = Math.atan2(body.x - from.x, body.z - from.z);
    let best: { x: number; z: number; value: number } | undefined;
    for (const bend of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3]) {
      for (const reach of [far, far * 0.6]) {
        const goal = { x: body.x + Math.sin(away + bend) * reach, z: body.z + Math.cos(away + bend) * reach };
        const outside = Math.max(0, Math.hypot(goal.x - x, goal.z - z) - r);
        const value = Math.hypot(goal.x - from.x, goal.z - from.z) - outside * 2;
        if ((best === undefined || value > best.value) && this.#isFree(goal.x, goal.z, around) && this.#sees(goal, around)) {
          best = { ...goal, value };
        }
      }
    }
    this.goal = best;
  }
}

/** Równomierny rozkład pór: czy godzina leży między początkiem a końcem, także przez północ. */
export const isBetween = (hour: number, from: number, to: number): boolean => (from <= to ? hour >= from && hour < to : hour >= from || hour < to);
