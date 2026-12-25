import type { Vec2, WalkGrid } from '../movement.js';
import { WALK_CLEARANCE, type Pathfinder } from '../pathfinder.js';
import type { Guardian } from './guardian.js';
import { Stroller } from './stroller.js';

/** Strażnik jest wielki i ciężki, więc trzyma się dalej od Pixa i chodzi wolniej. */
const FOLLOW = { near: 3.6, far: 5.6 } as const;
const THINK = 0.9;
/** O tyle radianów Strażnik odsuwa się od swojej strony Pixa, gdy tam leży złom. */
const BENDS = [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.3, -2.3, Math.PI] as const;
const SPEED = 1.9;

/** VAULT-07 z mocnym akumulatorem: idzie za Pixem albo czeka tam, gdzie stoi. */
export class WardenWalk {
  readonly #guardian: Guardian;
  readonly #stroller: Stroller;
  readonly #pix: () => Vec2;
  readonly #grid: WalkGrid;
  readonly #pathfinder: Pathfinder;
  isFollowing = true;
  #thinkIn = 0;

  constructor(guardian: Guardian, grid: WalkGrid, pathfinder: Pathfinder, pix: () => Vec2) {
    this.#guardian = guardian;
    this.#pix = pix;
    this.#grid = grid;
    this.#pathfinder = pathfinder;
    const { position, rotation } = guardian.model.node;
    this.#stroller = new Stroller(
      grid,
      pathfinder,
      { x: position.x, z: position.z, yaw: rotation.y },
      { speed: SPEED, radius: 0.7, acceleration: 2.4, turnRate: 3, maxTurn: 1.8 },
      () => true,
    );
  }

  get place(): Vec2 {
    return this.#stroller.walker;
  }

  /** Staje przed Pixem od swojej strony, a nie na nim. Gdy tam nie ma miejsca, wybiera najbliższe obok. */
  #approach(pix: Vec2): void {
    const { walker } = this.#stroller;
    const side = Math.atan2(walker.x - pix.x, walker.z - pix.z);
    for (const bend of BENDS) {
      const spot = { x: pix.x + Math.sin(side + bend) * FOLLOW.near, z: pix.z + Math.cos(side + bend) * FOLLOW.near };
      const isFree = this.#grid.clearance(spot.x, spot.z) >= WALK_CLEARANCE && this.#pathfinder.connects(walker, spot);
      if (isFree && this.#stroller.goTo(spot, 60000)) {
        return;
      }
    }
  }

  update(dt: number): void {
    const { walker } = this.#stroller;
    const pix = this.#pix();
    const apart = Math.hypot(pix.x - walker.x, pix.z - walker.z);
    this.#thinkIn -= dt;
    if (!this.isFollowing || apart < FOLLOW.near) {
      this.#stroller.stop();
    } else if (apart > FOLLOW.far && this.#thinkIn <= 0) {
      this.#thinkIn = THINK;
      this.#approach(pix);
    }
    this.#stroller.update(dt);
    this.#guardian.walk(this.#stroller.speed > 0.25);
    this.#guardian.place(walker.x, walker.y, walker.z, walker.yaw);
  }
}
