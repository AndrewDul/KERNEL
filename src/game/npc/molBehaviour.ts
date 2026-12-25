import { isInside, type Cave } from '../layout.js';
import type { Vec2 } from '../movement.js';
import type { MolConfig } from '../population.config.js';
import { between, type Random } from '../random.js';
import type { Stroller } from './stroller.js';

/** Odstęp celu od ścian pokoju w metrach. */
const WALL_GAP = 0.7;
const SHORTEST_WALK = 1.2;

/** Obszar, którego Patch nie opuszcza: pokoje jego domu, bez korytarza prowadzącego na zewnątrz. */
export function isInRooms(cave: Cave, x: number, z: number): boolean {
  return cave.rooms.some((room) => isInside(room, x, z, 0));
}

/** Spaceruje między losowymi miejscami obu pokoi i odpoczywa po dojściu. */
export class MolBehaviour {
  readonly #config: MolConfig;
  readonly #random: Random;
  readonly #stroller: Stroller;
  readonly #cave: Cave;
  #rest: number;

  constructor(config: MolConfig, random: Random, stroller: Stroller, cave: Cave) {
    this.#config = config;
    this.#random = random;
    this.#stroller = stroller;
    this.#cave = cave;
    this.#rest = between(random, config.restTime) / 2;
  }

  get isResting(): boolean {
    return !this.#stroller.isMoving;
  }

  update(dt: number): void {
    if (this.#stroller.isMoving) {
      return;
    }
    this.#rest -= dt;
    if (this.#rest > 0) {
      return;
    }
    this.#rest = this.#goSomewhere() ? between(this.#random, this.#config.restTime) : 0.5;
  }

  #goSomewhere(): boolean {
    const { walker } = this.#stroller;
    for (let attempt = 0; attempt < 10; attempt++) {
      const target = this.#randomSpot(walker);
      const distance = Math.hypot(target.x - walker.x, target.z - walker.z);
      if (distance > SHORTEST_WALK && this.#stroller.goTo(target)) {
        return true;
      }
    }
    return false;
  }

  #randomSpot(from: Vec2): Vec2 {
    const { rooms } = this.#cave;
    const here = rooms.find((room) => isInside(room, from.x, from.z, 0)) ?? rooms[0];
    const others = rooms.filter((room) => room !== here);
    const changes = others.length > 0 && this.#random() < this.#config.changeRoom;
    const room = changes ? others[Math.floor(this.#random() * others.length)] : here;
    if (room === undefined) {
      return from;
    }
    return {
      x: between(this.#random, [room.minX + WALL_GAP, room.maxX - WALL_GAP]),
      z: between(this.#random, [room.minZ + WALL_GAP, room.maxZ - WALL_GAP]),
    };
  }
}
