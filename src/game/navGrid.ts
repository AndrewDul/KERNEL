/**
 * Siatka ruchu zbudowana z siatek kolizji mapy.
 *
 * Podłogi (COL_Walk) tworzą jednowartościową mapę wysokości. Z niej i ze ścian powstaje
 * pole odległości do najbliższej przeszkody, po którym postać ślizga się bez zacięć.
 */

import { distanceToBox, type Structure } from './structures.js';
import { GAME_SCALE } from './gameScale.js';

export interface NavGridOptions {
  minX: number;
  minZ: number;
  sizeX: number;
  sizeZ: number;
  /** Bok komórki w metrach. */
  cell: number;
  /** Miejsca, z których wycięto ściany i hałdy mapy, więc tam nic nie blokuje. */
  isCut?: (x: number, z: number) => boolean;
}

export interface NavGridInput {
  /** Trójkąty podłóg: 9 liczb (xyz × 3) na trójkąt, metry. */
  walk: Float32Array;
  /** Trójkąty ścian, boków i nasypów w tym samym układzie. */
  solid: Float32Array;
}

/** Różnica wysokości sąsiednich komórek traktowana jako krawędź, nie schodek. */
const MAX_STEP = 0.3;
/**
 * Zakres wysokości nad podłogą, w którym ściana blokuje postać. Górna granica rośnie razem
 * z Pixem, żeby nie przechodził pod niskimi nawisami. Wysokość schodka zostaje, bo od niej
 * zależy, które miejsca mapy są w ogóle dostępne.
 */
const BODY_MIN = 0.25;
const BODY_MAX = 1 * GAME_SCALE.pix;

type Triangle = [number, number, number, number, number, number, number, number, number];

export class NavGrid {
  readonly #height: Float32Array;
  readonly #distance: Float32Array;
  readonly #columns: number;
  readonly #rows: number;
  readonly #options: NavGridOptions;
  readonly #structures: Structure[] = [];

  constructor(input: NavGridInput, options: NavGridOptions) {
    this.#options = options;
    this.#columns = Math.ceil(options.sizeX / options.cell);
    this.#rows = Math.ceil(options.sizeZ / options.cell);
    this.#height = new Float32Array(this.#columns * this.#rows).fill(Number.NaN);
    this.#rasterizeFloor(input.walk);
    const blocked = this.#findBlocked(input.solid);
    this.#distance = distanceField(blocked, this.#columns, this.#rows, options.cell);
  }

  /** Dodaje obiekt o zmiennych kolizjach, na przykład kontener z otwieranymi drzwiami. */
  addStructure(structure: Structure): void {
    this.#structures.push(structure);
  }

  /** Odległość w metrach od punktu do najbliższej przeszkody. Zero i mniej to brak przejścia. */
  clearance(x: number, z: number): number {
    let distance = this.#mapClearance(x, z);
    for (const structure of this.#structures) {
      const dx = x - structure.x;
      const dz = z - structure.z;
      const reach = distance + structure.radius;
      if (reach > 0 && dx * dx + dz * dz < reach * reach) {
        for (const box of structure.solids) {
          distance = Math.min(distance, distanceToBox(box, x, z));
        }
      }
    }
    return distance;
  }

  #mapClearance(x: number, z: number): number {
    const { column, row, fx, fz } = this.#locate(x, z);
    const top =
      this.#distanceAt(column, row) * (1 - fx) + this.#distanceAt(column + 1, row) * fx;
    const bottom =
      this.#distanceAt(column, row + 1) * (1 - fx) + this.#distanceAt(column + 1, row + 1) * fx;
    return top * (1 - fz) + bottom * fz;
  }

  /** Jednostkowy kierunek oddalania się od najbliższej przeszkody. */
  awayFromObstacle(x: number, z: number): { x: number; z: number } {
    const step = this.#options.cell;
    const dx = this.clearance(x + step, z) - this.clearance(x - step, z);
    const dz = this.clearance(x, z + step) - this.clearance(x, z - step);
    const length = Math.hypot(dx, dz);
    return length < 1e-6 ? { x: 0, z: 0 } : { x: dx / length, z: dz / length };
  }

  /** Wysokość podłogi albo undefined poza obszarem chodzenia. */
  floorHeight(x: number, z: number): number | undefined {
    for (const structure of this.#structures) {
      const height = structure.floorAt(x, z);
      if (height !== undefined) {
        return height;
      }
    }
    const { column, row, fx, fz } = this.#locate(x, z);
    let sum = 0;
    let weights = 0;
    for (const [dc, dr, weight] of [
      [0, 0, (1 - fx) * (1 - fz)],
      [1, 0, fx * (1 - fz)],
      [0, 1, (1 - fx) * fz],
      [1, 1, fx * fz],
    ] as const) {
      const value = this.#heightAt(column + dc, row + dr);
      if (!Number.isNaN(value) && weight > 0) {
        sum += value * weight;
        weights += weight;
      }
    }
    return weights > 0 ? sum / weights : undefined;
  }

  #locate(x: number, z: number): { column: number; row: number; fx: number; fz: number } {
    const gx = (x - this.#options.minX) / this.#options.cell - 0.5;
    const gz = (z - this.#options.minZ) / this.#options.cell - 0.5;
    const column = Math.floor(gx);
    const row = Math.floor(gz);
    return { column, row, fx: gx - column, fz: gz - row };
  }

  #heightAt(column: number, row: number): number {
    if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) {
      return Number.NaN;
    }
    return this.#height[row * this.#columns + column] ?? Number.NaN;
  }

  #distanceAt(column: number, row: number): number {
    if (column < 0 || row < 0 || column >= this.#columns || row >= this.#rows) {
      return 0;
    }
    return this.#distance[row * this.#columns + column] ?? 0;
  }

  #rasterizeFloor(triangles: Float32Array): void {
    const { minX, minZ, cell } = this.#options;
    for (let i = 0; i + 8 < triangles.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = readTriangle(triangles, i);
      const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
      if (Math.abs(area) < 1e-9) {
        continue;
      }
      const firstColumn = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / cell));
      const lastColumn = Math.min(
        this.#columns - 1,
        Math.ceil((Math.max(ax, bx, cx) - minX) / cell),
      );
      const firstRow = Math.max(0, Math.floor((Math.min(az, bz, cz) - minZ) / cell));
      const lastRow = Math.min(this.#rows - 1, Math.ceil((Math.max(az, bz, cz) - minZ) / cell));
      for (let row = firstRow; row <= lastRow; row++) {
        const z = minZ + (row + 0.5) * cell;
        for (let column = firstColumn; column <= lastColumn; column++) {
          const x = minX + (column + 0.5) * cell;
          const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
          const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
          if (v >= -1e-4 && w >= -1e-4 && v + w <= 1 + 1e-4) {
            this.#height[row * this.#columns + column] = ay + v * (by - ay) + w * (cy - ay);
          }
        }
      }
    }
  }

  #findBlocked(solid: Float32Array): Uint8Array {
    const columns = this.#columns;
    const blocked = new Uint8Array(columns * this.#rows);
    for (let row = 0; row < this.#rows; row++) {
      for (let column = 0; column < columns; column++) {
        const index = row * columns + column;
        const height = this.#heightAt(column, row);
        if (Number.isNaN(height)) {
          blocked[index] = 1;
          continue;
        }
        if (Math.abs(this.#heightAt(column + 1, row) - height) > MAX_STEP) {
          blocked[index] = 1;
          blocked[index + 1] = 1;
        }
        if (Math.abs(this.#heightAt(column, row + 1) - height) > MAX_STEP) {
          blocked[index] = 1;
          blocked[index + columns] = 1;
        }
      }
    }
    this.#markSolid(solid, blocked);
    return blocked;
  }

  #markSolid(triangles: Float32Array, blocked: Uint8Array): void {
    const { minX, minZ, cell, isCut } = this.#options;
    // Kilka milionów próbek przy wczytywaniu gry, stąd zmienne lokalne zamiast pól klasy.
    const heights = this.#height;
    const columns = this.#columns;
    const rows = this.#rows;
    const spacing = cell * 0.6;
    // Ściany nad głowami postaci nikogo nie blokują, więc nie trzeba ich próbkować.
    let top = -Infinity;
    for (const height of heights) {
      if (height > top) {
        top = height;
      }
    }
    top += BODY_MAX;
    for (let i = 0; i + 8 < triangles.length; i += 9) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = readTriangle(triangles, i);
      if (Math.min(ay, by, cy) > top) {
        continue;
      }
      const longest = Math.max(
        Math.hypot(bx - ax, by - ay, bz - az),
        Math.hypot(cx - ax, cy - ay, cz - az),
        Math.hypot(cx - bx, cy - by, cz - bz),
      );
      const steps = Math.max(1, Math.ceil(longest / spacing));
      for (let p = 0; p <= steps; p++) {
        for (let q = 0; q <= steps - p; q++) {
          const v = p / steps;
          const w = q / steps;
          const column = Math.floor((ax + v * (bx - ax) + w * (cx - ax) - minX) / cell);
          const row = Math.floor((az + v * (bz - az) + w * (cz - az) - minZ) / cell);
          const index = row * columns + column;
          if (column < 0 || column >= columns || row < 0 || row >= rows || blocked[index] === 1) {
            continue;
          }
          if (isCut?.(minX + (column + 0.5) * cell, minZ + (row + 0.5) * cell) === true) {
            continue;
          }
          const above = ay + v * (by - ay) + w * (cy - ay) - (heights[index] ?? Number.NaN);
          // Poza podłogą wysokość to NaN, więc porównania dają fałsz.
          if (above >= BODY_MIN && above <= BODY_MAX) {
            blocked[index] = 1;
          }
        }
      }
    }
  }
}

function readTriangle(data: Float32Array, offset: number): Triangle {
  const at = (index: number): number => data[offset + index] ?? 0;
  return [at(0), at(1), at(2), at(3), at(4), at(5), at(6), at(7), at(8)];
}

/** Dokładna transformata odległości euklidesowej (Felzenszwalb i Huttenlocher), w metrach. */
export function distanceField(
  blocked: Uint8Array,
  columns: number,
  rows: number,
  cell: number,
): Float32Array {
  const far = 1e12;
  const squared = Float64Array.from(blocked, (value) => (value === 1 ? 0 : far));
  const longest = Math.max(columns, rows);
  const line = new Float64Array(longest);
  const sites = new Int32Array(longest);
  const bounds = new Float64Array(longest + 1);

  const transform = (start: number, stride: number, count: number): void => {
    for (let i = 0; i < count; i++) {
      line[i] = squared[start + i * stride] ?? far;
    }
    let last = 0;
    sites[0] = 0;
    bounds[0] = -Infinity;
    bounds[1] = Infinity;
    const crossingWith = (q: number): number => {
      const site = sites[last] ?? 0;
      return (
        ((line[q] ?? far) + q * q - ((line[site] ?? far) + site * site)) / (2 * (q - site))
      );
    };
    for (let q = 1; q < count; q++) {
      let crossing = crossingWith(q);
      while (crossing <= (bounds[last] ?? -Infinity)) {
        last--;
        crossing = crossingWith(q);
      }
      last++;
      sites[last] = q;
      bounds[last] = crossing;
      bounds[last + 1] = Infinity;
    }
    let current = 0;
    for (let q = 0; q < count; q++) {
      while ((bounds[current + 1] ?? Infinity) < q) {
        current++;
      }
      const site = sites[current] ?? 0;
      squared[start + q * stride] = (q - site) * (q - site) + (line[site] ?? far);
    }
  };

  for (let column = 0; column < columns; column++) {
    transform(column, columns, rows);
  }
  for (let row = 0; row < rows; row++) {
    transform(row * columns, 1, columns);
  }
  // Pół komórki mniej, bo odległość liczona jest między środkami pól.
  return Float32Array.from(squared, (value) => Math.max(0, Math.sqrt(value) - 0.5) * cell);
}
