import type { Vec2, WalkGrid } from '../movement.js';
import { distanceToBox, type BoxFootprint, type Structure } from '../structures.js';
import { loadWorldFile, type WorldFile } from './worldFile.js';

/** Bok samej wsi w metrach. Jej środek leży w punkcie (0, 0). */
export const VILLAGE_SIZE = 192;
/** Mapa ruchu sięga dalej na wschód i południe, bo obejmuje jezioro z wyspą. */
const SECTORS = 4;
export const WALK_SIZE = 256;
/** Najmniejsze x i z mapy ruchu. */
export const WALK_ORIGIN = -VILLAGE_SIZE / 2;
const FLOOR_UNIT = 1 / 500;

interface WalkMeta {
  step: number;
}

/**
 * Mapa ruchu całej wsi złożona z plików sektorów. Zostaje w pamięci na stałe, więc trasy
 * prowadzą też do miejsc, których modele nie są akurat wczytane.
 */
export class VillageGrid implements WalkGrid {
  readonly #floor: Int16Array;
  readonly #clearance: Uint8Array;
  readonly #cells: number;
  readonly #step: number;
  readonly #structures: Structure[] = [];

  constructor(files: readonly WorldFile<WalkMeta>[]) {
    const [first] = files;
    if (first === undefined || files.length !== SECTORS * SECTORS) {
      throw new Error('Brakuje plików mapy ruchu.');
    }
    this.#step = first.meta.step;
    this.#cells = Math.round(WALK_SIZE / this.#step);
    const side = this.#cells / SECTORS;
    this.#floor = new Int16Array(this.#cells * this.#cells);
    this.#clearance = new Uint8Array(this.#cells * this.#cells);
    for (const [index, file] of files.entries()) {
      const floor = file.get('floor', 'Int16');
      const clearance = file.get('clearance', 'Uint8');
      const start = Math.floor(index / SECTORS) * side * this.#cells + (index % SECTORS) * side;
      for (let row = 0; row < side; row++) {
        const to = start + row * this.#cells;
        this.#floor.set(floor.subarray(row * side, (row + 1) * side), to);
        this.#clearance.set(clearance.subarray(row * side, (row + 1) * side), to);
      }
    }
  }

  /** Pliki mapy ruchu w kolejności, której oczekuje konstruktor. */
  static readonly files: readonly string[] = Array.from(
    { length: SECTORS * SECTORS },
    (_, i) => `sektory/ruch_${String(i % SECTORS)}_${String(Math.floor(i / SECTORS))}.dat`,
  );

  static async load(onLoaded: () => void): Promise<VillageGrid> {
    return new VillageGrid(
      await Promise.all(
        VillageGrid.files.map(async (name) => {
          const file = await loadWorldFile<WalkMeta>(name);
          onLoaded();
          return file;
        }),
      ),
    );
  }

  /** Dodaje przeszkodę, której kolizje mogą się zmieniać, na przykład furtkę. */
  addStructure(structure: Structure): void {
    this.#structures.push(structure);
  }

  /**
   * Wpisuje na stałe nieruchome bryły, na przykład meble. W odróżnieniu od `addStructure` nie
   * spowalnia tras, bo pole odległości liczy się tylko raz. Trzeba to zrobić przed Pathfinderem.
   */
  carve(solids: readonly BoxFootprint[]): void {
    const reach = 2.55;
    for (const solid of solids) {
      const size = Math.hypot(solid.halfX, solid.halfZ) + reach;
      const cell = (value: number): number =>
        Math.max(0, Math.min(this.#cells - 1, Math.floor((value - WALK_ORIGIN) / this.#step)));
      for (let row = cell(solid.z - size); row <= cell(solid.z + size); row++) {
        for (let column = cell(solid.x - size); column <= cell(solid.x + size); column++) {
          const x = (column + 0.5) * this.#step + WALK_ORIGIN;
          const z = (row + 0.5) * this.#step + WALK_ORIGIN;
          const free = Math.max(0, Math.round(distanceToBox(solid, x, z) * 100));
          const index = row * this.#cells + column;
          if (free < (this.#clearance[index] ?? 0)) {
            this.#clearance[index] = free;
          }
        }
      }
    }
  }

  clearance(x: number, z: number): number {
    let free = this.#sample(this.#clearance, x, z) / 100;
    for (const structure of this.#structures) {
      const dx = x - structure.x;
      const dz = z - structure.z;
      const reach = structure.radius + free;
      if (dx * dx + dz * dz < reach * reach) {
        for (const solid of structure.solids) {
          free = Math.min(free, distanceToBox(solid, x, z));
        }
      }
    }
    return Math.max(0, free);
  }

  awayFromObstacle(x: number, z: number): Vec2 {
    const step = this.#step;
    const dx = this.clearance(x + step, z) - this.clearance(x - step, z);
    const dz = this.clearance(x, z + step) - this.clearance(x, z - step);
    const length = Math.hypot(dx, dz);
    return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
  }

  floorHeight(x: number, z: number): number | undefined {
    const end = WALK_ORIGIN + WALK_SIZE;
    if (x <= WALK_ORIGIN || z <= WALK_ORIGIN || x >= end || z >= end) {
      return undefined;
    }
    return this.#sample(this.#floor, x, z) * FLOOR_UNIT;
  }

  /** Średnia czterech sąsiednich pól ważona odległością. */
  #sample(data: Int16Array | Uint8Array, x: number, z: number): number {
    const last = this.#cells - 1;
    const u = Math.max(0, Math.min(last, (x - WALK_ORIGIN) / this.#step - 0.5));
    const v = Math.max(0, Math.min(last, (z - WALK_ORIGIN) / this.#step - 0.5));
    const column = Math.min(last - 1, Math.floor(u));
    const row = Math.min(last - 1, Math.floor(v));
    const fx = u - column;
    const fz = v - row;
    const index = row * this.#cells + column;
    const north = (data[index] ?? 0) * (1 - fx) + (data[index + 1] ?? 0) * fx;
    const below = index + this.#cells;
    const south = (data[below] ?? 0) * (1 - fx) + (data[below + 1] ?? 0) * fx;
    return north * (1 - fz) + south * fz;
  }
}
