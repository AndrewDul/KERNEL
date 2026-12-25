import {
  createWalker,
  shortestAngle,
  stepWalker,
  type Gait,
  type Vec2,
  type Walker,
  type WalkGrid,
} from '../movement.js';
import { Navigator } from '../navigator.js';
import type { Pathfinder } from '../pathfinder.js';

/** Krok symulacji. Długie klatki są dzielone, żeby postać nie przeskoczyła ściany. */
const LONGEST_STEP = 1 / 30;
/** Poniżej tego kąta postać rusza bez wcześniejszego obrotu w miejscu. */
const ALIGNED = 0.35;
/** Najwięcej pól, które postać sprawdza, szukając jednej drogi. To około 500 m². */
const SEARCH_LIMIT = 8000;
/** Co ile metrów trasa jest sprawdzana, czy nie opuszcza dozwolonego obszaru. */
const PROBE = 0.2;

/** Postać NPC, która chodzi po wyznaczonym obszarze tymi samymi zasadami co Pix. */
export class Stroller {
  readonly walker: Walker;
  readonly gait: Gait;
  readonly #grid: WalkGrid;
  readonly #pathfinder: Pathfinder;
  readonly #navigator: Navigator;
  readonly #isInside: (x: number, z: number) => boolean;
  readonly #gap: () => number;
  #isTurning = false;

  constructor(
    grid: WalkGrid,
    pathfinder: Pathfinder,
    start: Vec2 & { yaw: number },
    gait: Gait,
    /** Obszar, którego postać nie opuszcza. */
    isInside: (x: number, z: number) => boolean,
    /** Odstęp trasy od ścian i mebli, gdy ma być większy od zwykłego. */
    gap: () => number = () => 0,
  ) {
    this.#grid = grid;
    this.#pathfinder = pathfinder;
    this.#navigator = new Navigator(pathfinder);
    this.#isInside = isInside;
    this.#gap = gap;
    this.gait = { ...gait };
    this.walker = createWalker(grid, start.x, start.z, start.yaw);
  }

  get isMoving(): boolean {
    return this.#navigator.isActive;
  }

  /** Pozostałe punkty trasy. */
  get route(): readonly Vec2[] {
    return this.#navigator.points;
  }

  get isTurning(): boolean {
    return this.#isTurning;
  }

  get speed(): number {
    return Math.hypot(this.walker.velocityX, this.walker.velocityZ);
  }

  /** Rusza do miejsca, jeśli cała droga leży w dozwolonym obszarze. */
  goTo(target: Vec2, limit = SEARCH_LIMIT): boolean {
    const { walker } = this;
    // Z ciasnego miejsca postać musi móc wyjść, więc start nie może wymagać więcej, niż ma.
    const gap = Math.min(this.#gap(), this.#grid.clearance(walker.x, walker.z) - 0.05);
    const isAllowed = (x: number, z: number): boolean =>
      this.#isInside(x, z) && (gap <= 0 || this.#grid.clearance(x, z) >= gap);
    if (!isAllowed(target.x, target.z)) {
      return false;
    }
    const route = this.#pathfinder.find(walker, target, {
      within: this.#isInside,
      gap,
      limit,
    });
    if (route?.exact !== true || !this.#staysInside(route.points, isAllowed)) {
      return false;
    }
    this.#navigator.follow(route);
    this.#isTurning = true;
    return true;
  }

  stop(): void {
    this.#navigator.cancel();
    this.#isTurning = false;
  }

  /** Poza ekranem wystarczy dłuższy krok, który kosztuje mniej obliczeń. */
  update(elapsed: number, longestStep = LONGEST_STEP): void {
    const steps = Math.max(1, Math.ceil(Math.min(elapsed, 0.1) / longestStep - 1e-6));
    const dt = Math.min(elapsed, 0.1) / steps;
    if (dt <= 0) {
      return;
    }
    for (let i = 0; i < steps; i++) {
      if (this.#turnFirst(dt)) {
        continue;
      }
      const direction = this.#navigator.steer(this.walker, dt);
      stepWalker(this.walker, direction, this.#grid, this.#pathfinder.obstacles, dt, this.gait);
    }
  }

  /** Przed wyruszeniem postać obraca się w miejscu w stronę pierwszego odcinka trasy. */
  #turnFirst(dt: number): boolean {
    const next = this.#navigator.next;
    if (!this.#isTurning || next === undefined) {
      this.#isTurning = false;
      return false;
    }
    const { walker, gait } = this;
    const wanted = Math.atan2(next.x - walker.x, next.z - walker.z);
    const angle = shortestAngle(walker.yaw, wanted);
    if (Math.abs(angle) < ALIGNED) {
      this.#isTurning = false;
      return false;
    }
    const limit = gait.maxTurn * 0.7 * dt;
    walker.yaw += Math.max(-limit, Math.min(limit, angle));
    walker.velocityX = 0;
    walker.velocityZ = 0;
    return true;
  }

  #staysInside(
    points: readonly Vec2[],
    isAllowed: (x: number, z: number) => boolean,
  ): boolean {
    let from: Vec2 = this.walker;
    for (const to of points) {
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      const count = Math.ceil(length / PROBE);
      for (let i = 1; i <= count; i++) {
        const share = i / count;
        if (
          !isAllowed(from.x + (to.x - from.x) * share, from.z + (to.z - from.z) * share)
        ) {
          return false;
        }
      }
      from = to;
    }
    return true;
  }
}
