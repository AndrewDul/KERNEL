import type { Vec2, Walker } from './movement.js';
import type { Pathfinder, Route } from './pathfinder.js';

/** Odległość w metrach, przy której punkt pośredni uznajemy za osiągnięty. */
const CORNER_REACHED = 0.12;
const GOAL_REACHED = 0.05;
/** Od tej odległości od celu Pix łagodnie zwalnia. */
const BRAKING = 0.45;
const SLOWEST = 0.18;
/** Brak postępu przez tyle sekund oznacza, że coś zastawiło drogę. */
const STUCK_TIME = 0.8;

const STILL: Vec2 = { x: 0, z: 0 };

/** Prowadzi postać po wyznaczonej trasie do wskazanego miejsca. */
export class Navigator {
  readonly #pathfinder: Pathfinder;
  #points: Vec2[] = [];
  #onArrive: (() => void) | undefined;
  #stuck = 0;
  #retried = false;
  #lastDistance = Infinity;

  constructor(pathfinder: Pathfinder) {
    this.#pathfinder = pathfinder;
  }

  get goal(): Vec2 | undefined {
    return this.#points.at(-1);
  }

  /** Najbliższy punkt trasy. */
  get next(): Vec2 | undefined {
    return this.#points[0];
  }

  get points(): readonly Vec2[] {
    return this.#points;
  }

  get isActive(): boolean {
    return this.#points.length > 0;
  }

  /** Wyznacza nową trasę. Zwraca undefined, gdy nie da się dojść nigdzie w pobliże. */
  goTo(from: Vec2, target: Vec2, onArrive?: () => void): Route | undefined {
    // Kot w wąskim przejściu zaraz się odsunie, więc klik nie może przez niego przepaść.
    const route =
      this.#pathfinder.find(from, target) ??
      this.#pathfinder.find(from, target, { ignoresMoving: true });
    this.cancel();
    if (route !== undefined) {
      this.follow(route, onArrive);
    }
    return route;
  }

  /** Prowadzi po gotowej trasie. */
  follow(route: Route, onArrive?: () => void): void {
    this.cancel();
    this.#points = [...route.points];
    this.#onArrive = onArrive;
    this.#retried = false;
  }

  cancel(): void {
    this.#points = [];
    this.#onArrive = undefined;
    this.#stuck = 0;
    this.#lastDistance = Infinity;
  }

  /** Kierunek i tempo (długość od 0 do 1) w tym kroku symulacji. */
  steer(walker: Walker, dt: number): Vec2 {
    let next = this.#points[0];
    while (next !== undefined) {
      const after = this.#points[1];
      const distance = Math.hypot(next.x - walker.x, next.z - walker.z);
      if (after === undefined) {
        if (distance > GOAL_REACHED) {
          break;
        }
        const arrived = this.#onArrive;
        this.cancel();
        arrived?.();
        return STILL;
      }
      if (distance > CORNER_REACHED && !this.#pathfinder.isLineFree(walker, after)) {
        break;
      }
      this.#points.shift();
      this.#lastDistance = Infinity;
      next = after;
    }
    if (next === undefined) {
      return STILL;
    }
    const dx = next.x - walker.x;
    const dz = next.z - walker.z;
    const distance = Math.hypot(dx, dz);
    if (this.#isStuck(distance, dt)) {
      const goal = this.goal;
      const onArrive = this.#onArrive;
      if (this.#retried || goal === undefined) {
        this.cancel();
        return STILL;
      }
      this.goTo(walker, goal, onArrive);
      this.#retried = true;
      return STILL;
    }
    const pace =
      this.#points.length === 1 ? Math.max(SLOWEST, Math.min(1, distance / BRAKING)) : 1;
    return { x: (dx / distance) * pace, z: (dz / distance) * pace };
  }

  #isStuck(distance: number, dt: number): boolean {
    if (distance < this.#lastDistance - 0.02) {
      this.#lastDistance = distance;
      this.#stuck = 0;
      return false;
    }
    this.#stuck += dt;
    return this.#stuck > STUCK_TIME;
  }
}
