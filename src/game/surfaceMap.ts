import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';

export interface SurfaceArea {
  minX: number;
  minZ: number;
  size: number;
  cells: number;
}

/**
 * Wysokość najwyższej powierzchni mapy widziana z góry. Wyznacza, gdzie pada deszcz,
 * a gdzie jest dach, oraz w co trafia kliknięcie.
 */
export class SurfaceMap {
  readonly data: Float32Array;

  constructor(readonly area: SurfaceArea) {
    this.data = new Float32Array(area.cells * area.cells);
  }

  height(x: number, z: number): number {
    const { minX, minZ, size, cells } = this.area;
    const column = Math.floor(((x - minX) / size) * cells);
    const row = Math.floor(((z - minZ) / size) * cells);
    if (column < 0 || row < 0 || column >= cells || row >= cells) {
      return 0;
    }
    return this.data[row * cells + column] ?? 0;
  }

  addMesh(mesh: AbstractMesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
    const indices = mesh.getIndices();
    if (positions === null || indices === null) {
      return;
    }
    const matrix = mesh.computeWorldMatrix(true);
    const world = new Float32Array(positions.length);
    const point = new Vector3();
    for (let i = 0; i < positions.length; i += 3) {
      Vector3.TransformCoordinatesFromFloatsToRef(
        positions[i] ?? 0,
        positions[i + 1] ?? 0,
        positions[i + 2] ?? 0,
        matrix,
        point,
      );
      world[i] = point.x;
      world[i + 1] = point.y;
      world[i + 2] = point.z;
    }
    for (let i = 0; i + 2 < indices.length; i += 3) {
      this.#addTriangle(
        world,
        (indices[i] ?? 0) * 3,
        (indices[i + 1] ?? 0) * 3,
        (indices[i + 2] ?? 0) * 3,
      );
    }
  }

  #addTriangle(world: Float32Array, a: number, b: number, c: number): void {
    const { minX, minZ, size, cells } = this.area;
    const scale = cells / size;
    const at = (index: number): number => world[index] ?? 0;
    const ax = (at(a) - minX) * scale;
    const az = (at(a + 2) - minZ) * scale;
    const bx = (at(b) - minX) * scale;
    const bz = (at(b + 2) - minZ) * scale;
    const cx = (at(c) - minX) * scale;
    const cz = (at(c + 2) - minZ) * scale;
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-9) {
      return;
    }
    const firstColumn = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const lastColumn = Math.min(cells - 1, Math.ceil(Math.max(ax, bx, cx)));
    const firstRow = Math.max(0, Math.floor(Math.min(az, bz, cz)));
    const lastRow = Math.min(cells - 1, Math.ceil(Math.max(az, bz, cz)));
    for (let row = firstRow; row <= lastRow; row++) {
      const z = row + 0.5;
      for (let column = firstColumn; column <= lastColumn; column++) {
        const x = column + 0.5;
        const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
        const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v >= -1e-4 && w >= -1e-4 && v + w <= 1 + 1e-4) {
          const height = at(a + 1) + v * (at(b + 1) - at(a + 1)) + w * (at(c + 1) - at(a + 1));
          const index = row * cells + column;
          if (height > (this.data[index] ?? 0)) {
            this.data[index] = height;
          }
        }
      }
    }
  }
}
