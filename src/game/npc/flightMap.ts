import { distanceField } from '../navGrid.js';
import type { ClearanceField } from '../pathfinder.js';

const CELL = 0.5;
/** Przedmioty niższe od tej wysokości nad podłogą nie przeszkadzają w locie. */
const LOW_OBSTACLE = 0.7;

/**
 * Miejsca, nad którymi MEDUSA może bezpiecznie lecieć: dostępna podłoga bez ścian, zwałów,
 * dachów i kontenera. Wartość to odległość do najbliższej przeszkody.
 */
export class FlightMap implements ClearanceField {
  readonly #distance: Float32Array;
  readonly #size: number;
  readonly #origin: number;

  constructor(
    mapSize: number,
    floorHeight: (x: number, z: number) => number | undefined,
    surfaceHeight: (x: number, z: number) => number,
  ) {
    this.#size = Math.ceil(mapSize / CELL);
    this.#origin = -mapSize / 2;
    const blocked = new Uint8Array(this.#size * this.#size);
    for (let row = 0; row < this.#size; row++) {
      for (let column = 0; column < this.#size; column++) {
        const x = this.#origin + (column + 0.5) * CELL;
        const z = this.#origin + (row + 0.5) * CELL;
        const floor = floorHeight(x, z);
        const isFree = floor !== undefined && surfaceHeight(x, z) - floor < LOW_OBSTACLE;
        blocked[row * this.#size + column] = isFree ? 0 : 1;
      }
    }
    this.#distance = distanceField(blocked, this.#size, this.#size, CELL);
  }

  clearance(x: number, z: number): number {
    const column = Math.floor((x - this.#origin) / CELL);
    const row = Math.floor((z - this.#origin) / CELL);
    if (column < 0 || row < 0 || column >= this.#size || row >= this.#size) {
      return 0;
    }
    return this.#distance[row * this.#size + column] ?? 0;
  }
}
