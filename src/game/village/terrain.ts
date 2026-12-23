import type { AbstractEngine } from '@babylonjs/core/Engines/abstractEngine.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { BoundingInfo } from '@babylonjs/core/Culling/boundingInfo.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { WATER_LEVEL } from './climate.js';
import type { WorldFile } from './worldFile.js';

export const SECTOR = 64;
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

export interface Ground {
  terrain: Mesh;
  water: Mesh | undefined;
}

export function buildGround(
  scene: Scene,
  file: WorldFile<GroundMeta>,
  terrainMaterial: Material,
  waterMaterial: Material,
): Ground {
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
  const terrain = createMesh(`teren ${id}`, scene, positions, indices);
  const engine = scene.getEngine();
  terrain.setVerticesBuffer(new VertexBuffer(engine, normals, VertexBuffer.NormalKind, false));
  addColours(engine, terrain, 'vSplat0', file.get('splatA', 'Uint8'));
  addColours(engine, terrain, 'vSplat1', file.get('splatB', 'Uint8'));
  setBounds(terrain, [x, low, z], [x + SECTOR, high, z + SECTOR]);
  terrain.material = terrainMaterial;
  terrain.receiveShadows = true;
  return {
    terrain,
    water: low > WATER_LEVEL - 0.02 ? undefined : buildWater(scene, file, at, waterMaterial),
  };
}

/** Tafla wody leży tylko tam, gdzie teren jest poniżej jej poziomu, z niewielkim zapasem. */
function buildWater(
  scene: Scene,
  file: WorldFile<GroundMeta>,
  at: (column: number, row: number) => number,
  material: Material,
): Mesh | undefined {
  const { id, x, z } = file.meta;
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
  const water = createMesh(
    `woda ${id}`,
    scene,
    new Float32Array(positions),
    new Uint16Array(indices),
  );
  water.setVerticesBuffer(
    new VertexBuffer(
      scene.getEngine(),
      new Float32Array(data),
      'wFlow',
      false,
      false,
      4,
      false,
      0,
      4,
    ),
  );
  setBounds(
    water,
    [x, WATER_LEVEL - 0.1, z],
    [x + SECTOR, WATER_LEVEL + 0.1, z + SECTOR],
  );
  water.material = material;
  return water;
}

function createMesh(
  name: string,
  scene: Scene,
  positions: Float32Array,
  indices: Uint16Array,
): Mesh {
  const mesh = new Mesh(name, scene);
  mesh.setVerticesBuffer(
    new VertexBuffer(scene.getEngine(), positions, VertexBuffer.PositionKind, false),
  );
  mesh.setIndices(indices, positions.length / 3);
  mesh.isPickable = false;
  mesh.freezeWorldMatrix();
  return mesh;
}

/** Barwy albo udziały zapisane w bajtach i czytane w shaderze jako 0–1. */
export function addColours(
  engine: AbstractEngine,
  mesh: Mesh,
  kind: string,
  data: Uint8Array,
): void {
  mesh.setVerticesBuffer(
    new VertexBuffer(
      engine,
      data,
      kind,
      false,
      false,
      4,
      false,
      0,
      4,
      VertexBuffer.UNSIGNED_BYTE,
      true,
      true,
    ),
  );
}

export function setBounds(
  mesh: Mesh,
  low: readonly [number, number, number],
  high: readonly [number, number, number],
): void {
  mesh.setBoundingInfo(new BoundingInfo(Vector3.FromArray(low), Vector3.FromArray(high)));
  mesh.doNotSyncBoundingInfo = true;
}
