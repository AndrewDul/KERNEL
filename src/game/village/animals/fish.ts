import { Creature, toward, turnToward, type Surroundings } from './creature.js';
import type { Skeleton } from './skeleton.js';

export interface Pond {
  x: number;
  z: number;
  r: number;
}

/** Ławica: wspólny cel wędruje po łowisku, a ryby trzymają się go z odstępami. */
export class School {
  readonly pond: Pond;
  readonly fish: Fish[] = [];
  x: number;
  z: number;
  readonly #seed: number;

  constructor(pond: Pond, seed: number) {
    this.pond = pond;
    this.x = pond.x;
    this.z = pond.z;
    this.#seed = seed;
  }

  update(around: Surroundings): void {
    const { bait } = around;
    const t = around.time * 0.11 + this.#seed;
    let x = this.pond.x + (Math.sin(t) * 0.7 + Math.sin(t * 2.7) * 0.3) * this.pond.r;
    let z = this.pond.z + (Math.cos(t * 0.8) * 0.7 + Math.cos(t * 2.1) * 0.3) * this.pond.r;
    if (bait !== undefined && Math.hypot(bait.x - this.pond.x, bait.z - this.pond.z) < this.pond.r + 5) {
      x = bait.x;
      z = bait.z;
    }
    this.x = x;
    this.z = z;
  }
}

/** Najmniejsza głębokość, w której ryba pływa. */
const DEEP = 0.34;

/** Ryba: fala idzie od tułowia do płetwy ogonowej, a zwroty omijają dno, brzeg i łódkę. */
export class Fish extends Creature {
  readonly #school: School;
  readonly #seed: number;
  #beat = 0;
  #bend = 0;
  #scare = 0;

  constructor(skeleton: Skeleton, school: School, seed: number) {
    super(skeleton);
    this.#school = school;
    this.#seed = seed;
    this.x = school.x + Math.sin(seed * 40) * 1.4;
    this.z = school.z + Math.cos(seed * 40) * 1.4;
    this.y = -1.1;
    school.fish.push(this);
  }

  update(dt: number, around: Surroundings): void {
    const { boat, water, time } = around;
    const school = this.#school;
    let dx = school.x + Math.sin(this.#seed * 60 + time * 0.3) * 1.5 - this.x;
    let dz = school.z + Math.cos(this.#seed * 47 + time * 0.23) * 1.5 - this.z;
    // Odstępy w ławicy.
    for (const other of school.fish) {
      const far = this.distanceTo(other);
      if (other !== this && far < 0.95 && far > 1e-3) {
        dx += ((this.x - other.x) / far) * (0.95 - far) * 5;
        dz += ((this.z - other.z) / far) * (0.95 - far) * 5;
      }
    }
    const toBoat = this.distanceTo(boat);
    if (toBoat < 3.4 && (boat.speed > 0.5 || toBoat < 1.9)) {
      this.#scare = 1.2;
    }
    this.#scare = Math.max(0, this.#scare - dt);
    if (this.#scare > 0) {
      dx = (this.x - boat.x) * 3;
      dz = (this.z - boat.z) * 3;
    }
    let yaw = Math.atan2(dx, dz);
    // Szuka kierunku, w którym jest dość wody.
    for (const bend of [0, 0.6, -0.6, 1.2, -1.2, 2, -2, 3]) {
      const way = yaw + bend;
      if (around.floor(this.x + Math.sin(way) * 0.9, this.z + Math.cos(way) * 0.9) < water - DEEP - 0.1) {
        yaw = way;
        break;
      }
    }
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.mood = this.#scare > 0 ? 'ucieka' : around.bait === undefined ? 'pływa' : 'krąży przy przynęcie';
    this.yaw = turnToward(this.yaw, yaw, dt * (this.#scare > 0 ? 5 : 1.9));
    this.speed = toward(this.speed, this.#scare > 0 ? 2.8 : 0.4 + Math.min(0.9, Math.hypot(dx, dz) * 0.22), this.#scare > 0 ? 9 : 2, dt);
    const x = this.x + Math.sin(this.yaw) * this.speed * dt;
    const z = this.z + Math.cos(this.yaw) * this.speed * dt;
    if (around.floor(x, z) < water - DEEP) {
      this.x = x;
      this.z = z;
    } else {
      this.speed *= 0.6;
      this.yaw = turnToward(this.yaw, Math.atan2(school.pond.x - this.x, school.pond.z - this.z), dt * 6);
    }
    // Każda trzyma swoją głębokość, ale nigdy pod dnem.
    const floor = around.floor(this.x, this.z);
    const depth = 0.16 + 0.42 * this.#seed + Math.sin(time * 0.5 + this.#seed * 30) * 0.06;
    this.y = toward(this.y, Math.max(floor + 0.14, water - depth), 2, dt);
    this.#beat += dt * (3.5 + this.speed * 6);
    this.#bend = toward(this.#bend, Math.max(-0.5, Math.min(0.5, -turn * 0.6)), 5, dt);
    const strong = 0.1 + Math.min(0.22, this.speed * 0.13);
    this.part('tulow').y = Math.sin(this.#beat) * strong * 0.45;
    this.part('ogon').y = Math.sin(this.#beat - 0.9) * strong * 1.2 + this.#bend * 0.6;
    this.part('ogon_2').y = Math.sin(this.#beat - 1.8) * strong * 1.6 + this.#bend * 0.6;
    this.part('pletwa').y = Math.sin(this.#beat - 2.7) * strong * 2 + this.#bend * 0.5;
    const paddle = Math.sin(time * 4 + this.#seed * 9) * 0.3;
    this.part('pletwa_L').z = paddle - 0.2;
    this.part('pletwa_P').z = -paddle + 0.2;
    this.roll = this.#bend * 0.35;
  }
}
