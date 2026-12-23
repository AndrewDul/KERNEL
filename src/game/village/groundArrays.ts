import { WATER_LEVEL } from './climate.js';
import { SECTOR, type WorldFile } from './worldFile.js';

/** Bok komórki terenu w metrach i liczba komórek na bok sektora. */
export const CELL = 0.5;
const CELLS = SECTOR / CELL;
const ROW = CELLS + 1;
/** Wysokości mają po jednym wierszu zapasu z każdej strony, żeby normalne zgadzały się na szwach. */
const PADDED = CELLS + 3;
const HEIGHT_UNIT = 1 / 500;

export interface GroundMeta {
  id: string;
  /** Północno-zachodni róg sektora w metrach. */
  x: number;
  z: number;
}

export interface WaterArrays {
  positions: Float32Array;
  /** Głębokość, kierunek i siła nurtu. */
  flow: Float32Array;
  indices: Uint16Array;
}

/** Gotowe tablice siatki terenu. Liczy je osobny wątek. */
export interface GroundArrays extends GroundMeta {
  low: number;
  high: number;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint16Array;
  splatA: Uint8Array;
  splatB: Uint8Array;
  water: WaterArrays | undefined;
}

export function groundArrays(file: WorldFile<GroundMeta>): GroundArrays {
  const { id, x, z } = file.meta;
  const heights = file.get('height', 'Int16');
  const at = (column: number, row: number): number =>
    (heights[(row + 1) * PADDED + column + 1] ?? 0) * HEIGHT_UNIT;
  const count = ROW * ROW;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  let low = Infinity;
  let high = -Infinity;
  for (let row = 0; row < ROW; row++) {
    for (let column = 0; column < ROW; column++) {
      const i = (row * ROW + column) * 3;
      const y = at(column, row);
      low = Math.min(low, y);
      high = Math.max(high, y);
      positions[i] = x + column * CELL;
      positions[i + 1] = y;
      positions[i + 2] = z + row * CELL;
      const nx = at(column - 1, row) - at(column + 1, row);
      const nz = at(column, row - 1) - at(column, row + 1);
      const length = Math.hypot(nx, 2 * CELL, nz);
      normals[i] = nx / length;
      normals[i + 1] = (2 * CELL) / length;
      normals[i + 2] = nz / length;
    }
  }
  const indices = new Uint16Array(CELLS * CELLS * 6);
  let next = 0;
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const a = row * ROW + column;
      const b = a + 1;
      const c = a + ROW;
      const d = c + 1;
      // Przekątna biegnie wzdłuż mniejszej różnicy wysokości, więc brzegi nie są ząbkowane.
      const isMain =
        Math.abs(at(column, row) - at(column + 1, row + 1)) <
        Math.abs(at(column + 1, row) - at(column, row + 1));
      indices.set(isMain ? [a, d, b, a, c, d] : [a, c, b, b, c, d], next);
      next += 6;
    }
  }
  return {
    id,
    x,
    z,
    low,
    high,
    positions,
    normals,
    indices,
    splatA: file.get('splatA', 'Uint8').slice(),
    splatB: file.get('splatB', 'Uint8').slice(),
    water: low > WATER_LEVEL - 0.02 ? undefined : waterArrays(file, at),
  };
}

/** Tafla wody leży tylko tam, gdzie teren jest poniżej jej poziomu, z niewielkim zapasem. */
function waterArrays(
  file: WorldFile<GroundMeta>,
  at: (column: number, row: number) => number,
): WaterArrays | undefined {
  const { x, z } = file.meta;
  const flow = file.get('water', 'Uint8');
  const index = new Int32Array(ROW * ROW).fill(-1);
  const positions: number[] = [];
  const data: number[] = [];
  const indices: number[] = [];
  const vertex = (column: number, row: number): number => {
    const key = row * ROW + column;
    const known = index[key] ?? -1;
    if (known >= 0) {
      return known;
    }
    const created = positions.length / 3;
    index[key] = created;
    positions.push(x + column * CELL, WATER_LEVEL, z + row * CELL);
    data.push(
      WATER_LEVEL - at(column, row),
      ((flow[key * 3] ?? 128) - 128) / 127,
      ((flow[key * 3 + 1] ?? 128) - 128) / 127,
      (flow[key * 3 + 2] ?? 0) / 255,
    );
    return created;
  };
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const lowest = Math.min(
        at(column, row),
        at(column + 1, row),
        at(column, row + 1),
        at(column + 1, row + 1),
      );
      if (lowest < WATER_LEVEL + 0.03) {
        const a = vertex(column, row);
        const b = vertex(column + 1, row);
        const c = vertex(column, row + 1);
        const d = vertex(column + 1, row + 1);
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  if (indices.length === 0) {
    return undefined;
  }
  return {
    positions: new Float32Array(positions),
    flow: new Float32Array(data),
    indices: new Uint16Array(indices),
  };
}
