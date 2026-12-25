import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';

const ROWS = 18;
const COLUMNS = 4;

/** Kartka, która wygina się wzdłuż dowolnej drogi: na wałku, w dłoniach i w szczelinie drukarki. */
export class SoftSheet {
  readonly mesh: Mesh;
  readonly #width: number;
  readonly length: number;
  readonly #positions = new Float32Array((ROWS + 1) * (COLUMNS + 1) * 3);
  readonly #normals = new Float32Array(this.#positions.length);

  constructor(name: string, width: number, length: number, material: Material, scene: Scene) {
    this.#width = width;
    this.length = length;
    this.mesh = new Mesh(name, scene);
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let row = 0; row <= ROWS; row++) {
      for (let column = 0; column <= COLUMNS; column++) {
        uvs.push(column / COLUMNS, row / ROWS);
        if (row < ROWS && column < COLUMNS) {
          const a = row * (COLUMNS + 1) + column;
          const b = a + COLUMNS + 1;
          indices.push(a, b + 1, b, a, a + 1, b + 1);
        }
      }
    }
    this.mesh.setVerticesData(VertexBuffer.PositionKind, this.#positions, true);
    this.mesh.setVerticesData(VertexBuffer.NormalKind, this.#normals, true);
    this.mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(uvs));
    this.mesh.setIndices(indices);
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
    this.mesh.setEnabled(false);
  }

  /**
   * Układa kartkę wzdłuż drogi. `along` podaje punkt w odległości 0–1 od górnego brzegu, a `right`
   * to kierunek prawego brzegu, gdy patrzy się na zadrukowaną stronę.
   */
  lay(along: (share: number) => Vector3, right: Vector3): void {
    const side = right.normalizeToNew();
    const points = Array.from({ length: ROWS + 1 }, (_, row) => along(row / ROWS));
    for (const [row, point] of points.entries()) {
      const next = points[Math.min(ROWS, row + 1)] ?? point;
      const last = points[Math.max(0, row - 1)] ?? point;
      const down = next.subtract(last);
      const normal = Vector3.Cross(down, side);
      if (normal.lengthSquared() < 1e-10) {
        normal.set(0, 1, 0);
      }
      normal.normalize();
      for (let column = 0; column <= COLUMNS; column++) {
        const index = (row * (COLUMNS + 1) + column) * 3;
        const x = (column / COLUMNS - 0.5) * this.#width;
        // Papier lekko zwija się przy bokach.
        const curl = 0.012 * (Math.abs(column / COLUMNS - 0.5) * 2) ** 2;
        this.#positions[index] = point.x + side.x * x + normal.x * curl;
        this.#positions[index + 1] = point.y + side.y * x + normal.y * curl;
        this.#positions[index + 2] = point.z + side.z * x + normal.z * curl;
        this.#normals.set([normal.x, normal.y, normal.z], index);
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.#positions);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.#normals);
    this.mesh.setEnabled(true);
  }

  hide(): void {
    this.mesh.setEnabled(false);
  }
}

/** Punkt na łamanej w odległości `distance` metrów od jej początku. Poza końcem zostaje na końcu. */
export function alongPath(path: readonly Vector3[], distance: number): Vector3 {
  let left = Math.max(0, distance);
  for (let index = 1; index < path.length; index++) {
    const [from, to] = [path[index - 1], path[index]];
    if (from === undefined || to === undefined) {
      break;
    }
    const length = Vector3.Distance(from, to);
    if (left <= length) {
      return Vector3.Lerp(from, to, length === 0 ? 0 : left / length);
    }
    left -= length;
  }
  return (path.at(-1) ?? Vector3.Zero()).clone();
}

/** Wygładza łamaną do równych, krótkich odcinków. */
export function smoothPath(points: readonly Vector3[], steps = 10): Vector3[] {
  const path: Vector3[] = [];
  for (let index = 0; index < points.length - 1; index++) {
    const [a, b, c, d] = [index - 1, index, index + 1, index + 2].map(
      (at) => points[Math.max(0, Math.min(points.length - 1, at))] ?? Vector3.Zero(),
    ) as [Vector3, Vector3, Vector3, Vector3];
    for (let step = 0; step < steps; step++) {
      path.push(Vector3.CatmullRom(a, b, c, d, step / steps));
    }
  }
  path.push((points.at(-1) ?? Vector3.Zero()).clone());
  return path;
}
