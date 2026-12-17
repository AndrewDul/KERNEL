import type { Vec2 } from '../movement.js';
import type { Pathfinder } from '../pathfinder.js';

/** Połowa odcinka, na którym uśrednia się położenie. Zaokrągla zakręty łamanej. */
const SMOOTHING = 1.3;
const SAMPLES = 6;

/** Zamknięta pętla patrolu o łagodnych zakrętach, opisana drogą w metrach. */
export class PatrolRoute {
  readonly length: number;
  readonly #points: readonly Vec2[];
  /** Droga od początku pętli do każdego punktu. */
  readonly #along: readonly number[];

  constructor(points: readonly Vec2[]) {
    const closed = [...points];
    const [first] = points;
    if (first !== undefined) {
      closed.push(first);
    }
    const along = [0];
    let total = 0;
    for (let i = 1; i < closed.length; i++) {
      const a = closed[i - 1];
      const b = closed[i];
      total += a === undefined || b === undefined ? 0 : Math.hypot(b.x - a.x, b.z - a.z);
      along.push(total);
    }
    this.#points = closed;
    this.#along = along;
    this.length = total;
  }

  /** Łączy miejsca z konfiguracji drogą omijającą przeszkody. */
  static plan(stops: readonly (readonly [number, number])[], paths: Pathfinder): PatrolRoute {
    const points: Vec2[] = [];
    for (const [index, [x, z]] of stops.entries()) {
      const next = stops[(index + 1) % stops.length];
      if (next === undefined) {
        continue;
      }
      const route = paths.find({ x, z }, { x: next[0], z: next[1] });
      if (route?.exact !== true) {
        throw new Error(
          `Trasa MEDUSY z (${String(x)}, ${String(z)}) do (${next.join(', ')}) jest zablokowana.`,
        );
      }
      points.push({ x, z }, ...route.points.slice(0, -1));
    }
    return new PatrolRoute(points);
  }

  /** Położenie po przebyciu `distance` metrów. Pętla nie ma początku ani końca. */
  at(distance: number, out: Vec2): void {
    let x = 0;
    let z = 0;
    for (let i = -SAMPLES; i <= SAMPLES; i++) {
      const point = this.#raw(distance + (i / SAMPLES) * SMOOTHING);
      x += point.x;
      z += point.z;
    }
    out.x = x / (2 * SAMPLES + 1);
    out.z = z / (2 * SAMPLES + 1);
  }

  #raw(distance: number): Vec2 {
    const wrapped = ((distance % this.length) + this.length) % this.length;
    let index = 1;
    while (index < this.#along.length - 1 && (this.#along[index] ?? 0) < wrapped) {
      index++;
    }
    const a = this.#points[index - 1] ?? { x: 0, z: 0 };
    const b = this.#points[index] ?? a;
    const from = this.#along[index - 1] ?? 0;
    const share = (wrapped - from) / Math.max(1e-6, (this.#along[index] ?? 0) - from);
    return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share };
  }
}
