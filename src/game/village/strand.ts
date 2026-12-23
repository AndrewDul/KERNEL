import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { SOLID_LAYERS } from './textures.js';
import { addColours, setBounds } from './terrain.js';
import type { Spot } from './world.js';

const SIDES = 6;
/** Metry liny na jedno powtórzenie tekstury podzielone przez zakres 16-bitowych UV. */
const ALONG = 65535 / 32;

/** Lina albo przewód: cienka rurka wzdłuż punktów, których położenie można zmieniać. */
export class Strand {
  readonly mesh: Mesh;
  readonly #radius: number;
  readonly #positions: Float32Array;
  readonly #normals: Float32Array;
  readonly #count: number;

  constructor(
    name: string,
    scene: Scene,
    material: Material,
    look: { layer: (typeof SOLID_LAYERS)[number]; tint: Readonly<Spot>; radius: number },
    points: readonly Spot[],
    isMoving = false,
  ) {
    const engine = scene.getEngine();
    this.#radius = look.radius;
    this.#count = points.length;
    const vertices = points.length * (SIDES + 1);
    this.#positions = new Float32Array(vertices * 3);
    this.#normals = new Float32Array(vertices * 3);
    const uvs = new Uint16Array(vertices * 2);
    const codes = new Uint16Array(vertices * 2);
    const tints = new Uint8Array(vertices * 4);
    const tint = look.tint.map((value) => Math.round(Math.sqrt(value) * 127.5));
    const layer = SOLID_LAYERS.indexOf(look.layer);
    let length = 0;
    const indices: number[] = [];
    for (const [i, point] of points.entries()) {
      const before = points[i - 1] ?? point;
      length += Math.hypot(point[0] - before[0], point[1] - before[1], point[2] - before[2]);
      for (let k = 0; k <= SIDES; k++) {
        const v = i * (SIDES + 1) + k;
        uvs.set([(k / SIDES) * 0.2 * ALONG, (length * ALONG) % 65535], v * 2);
        codes[v * 2] = layer;
        tints.set([...tint, 255], v * 4);
        if (i > 0 && k > 0) {
          const low = v - SIDES - 1;
          indices.push(low - 1, v - 1, v, low - 1, v, low);
        }
      }
    }
    const mesh = new Mesh(name, scene);
    this.mesh = mesh;
    this.#shape(points);
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, this.#positions, VertexBuffer.PositionKind, isMoving),
    );
    mesh.setVerticesBuffer(
      new VertexBuffer(engine, this.#normals, VertexBuffer.NormalKind, isMoving),
    );
    const addShorts = (data: Uint16Array, kind: string): void => {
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
          2,
          VertexBuffer.UNSIGNED_SHORT,
          true,
          true,
        ),
      );
    };
    addShorts(uvs, 'vUv');
    addShorts(codes, 'vCode');
    addColours(engine, mesh, 'vTint', tints);
    mesh.setIndices(indices, vertices);
    const low: Spot = [Infinity, Infinity, Infinity];
    const high: Spot = [-Infinity, -Infinity, -Infinity];
    for (const point of points) {
      for (const axis of [0, 1, 2] as const) {
        low[axis] = Math.min(low[axis], point[axis] - 0.3);
        high[axis] = Math.max(high[axis], point[axis] + 0.3);
      }
    }
    setBounds(mesh, low, high);
    mesh.material = material;
    mesh.isPickable = false;
    mesh.receiveShadows = true;
    mesh.freezeWorldMatrix();
  }

  move(points: readonly Spot[]): void {
    this.#shape(points);
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.#positions);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.#normals);
  }

  #shape(points: readonly Spot[]): void {
    for (let i = 0; i < this.#count; i++) {
      const at = points[i] ?? [0, 0, 0];
      const a = points[Math.max(0, i - 1)] ?? at;
      const b = points[Math.min(this.#count - 1, i + 1)] ?? at;
      const d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      const side = unit(Math.abs(d[1]) > 0.95 ? [0, -d[2], d[1]] : [d[2], 0, -d[0]]);
      const up = cross(d, side);
      for (let k = 0; k <= SIDES; k++) {
        const angle = (k / SIDES) * 2 * Math.PI;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        const v = (i * (SIDES + 1) + k) * 3;
        for (const axis of [0, 1, 2] as const) {
          const n = side[axis] * c + up[axis] * s;
          this.#normals[v + axis] = n;
          this.#positions[v + axis] = at[axis] + n * this.#radius;
        }
      }
    }
  }
}

/** Punkty zwisającej liny między dwoma zaczepami. */
export function sagging(from: Spot, to: Spot, sag: number, segments: number): Spot[] {
  return Array.from({ length: segments + 1 }, (_, i): Spot => {
    const t = i / segments;
    return [
      from[0] + (to[0] - from[0]) * t,
      from[1] + (to[1] - from[1]) * t - sag * 4 * t * (1 - t),
      from[2] + (to[2] - from[2]) * t,
    ];
  });
}

function unit([x, y, z]: Spot): Spot {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

function cross(a: Spot, b: Spot): Spot {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
