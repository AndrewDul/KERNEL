import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Bok kwadratu terenu w metrach. Mniejsze kwadraty łatwiej pominąć, większych jest mniej. */
const CHUNK = 25;

const KINDS = [
  { kind: VertexBuffer.PositionKind, size: 3 },
  { kind: VertexBuffer.NormalKind, size: 3 },
  { kind: VertexBuffer.TangentKind, size: 4 },
  { kind: VertexBuffer.UVKind, size: 2 },
  { kind: VertexBuffer.UV2Kind, size: 2 },
] as const;

interface Source {
  arrays: (Float32Array | undefined)[];
  indices: Uint32Array;
  vertices: number;
}

interface Piece {
  source: Source;
  matrix: Float32Array;
}

interface Chunk {
  material: Material | null;
  sideOrientation: number | null;
  group: string;
  pieces: Piece[];
}

/**
 * Skleja nieruchome elementy mapy o tym samym materiale w większe siatki. Karta graficzna
 * rysuje te same trójkąty, ale procesor wysyła jej wielokrotnie mniej poleceń.
 */
export class MeshMerger {
  readonly #chunks = new Map<string, Chunk>();
  readonly #sources = new Map<AbstractMesh, Source | undefined>();

  /** `matrices` to kolejne macierze 4×4 kopii siatki, a `group` nazwa grupy odsłaniania. */
  add(mesh: AbstractMesh, matrices: Float32Array, group: string): void {
    let source = this.#sources.get(mesh);
    if (source === undefined) {
      source = read(mesh);
      this.#sources.set(mesh, source);
    }
    if (source === undefined) {
      return;
    }
    const center = mesh.getBoundingInfo().boundingSphere.center;
    for (let i = 0; i < matrices.length; i += 16) {
      const matrix = matrices.subarray(i, i + 16);
      const { x, z } = Vector3.TransformCoordinates(center, Matrix.FromArray(matrix));
      const key = [
        mesh.material?.name ?? '',
        group,
        Math.floor(x / CHUNK),
        Math.floor(z / CHUNK),
        source.arrays.map((array) => (array === undefined ? 0 : 1)).join(''),
      ].join('|');
      let chunk = this.#chunks.get(key);
      if (chunk === undefined) {
        chunk = {
          material: mesh.material,
          sideOrientation: mesh instanceof Mesh ? mesh.sideOrientation : null,
          group,
          pieces: [],
        };
        this.#chunks.set(key, chunk);
      }
      chunk.pieces.push({ source, matrix });
    }
  }

  build(scene: Scene): { mesh: Mesh; group: string }[] {
    const merged = [...this.#chunks].map(([name, chunk]) => ({
      mesh: buildChunk(name, chunk, scene),
      group: chunk.group,
    }));
    this.#chunks.clear();
    this.#sources.clear();
    return merged;
  }
}

function read(mesh: AbstractMesh): Source | undefined {
  const indices = mesh.getIndices();
  const arrays = KINDS.map(({ kind }) => {
    const data = mesh.getVerticesData(kind);
    return data === null ? undefined : new Float32Array(data);
  });
  const positions = arrays[0];
  if (indices === null || positions === undefined) {
    return undefined;
  }
  return { arrays, indices: new Uint32Array(indices), vertices: positions.length / 3 };
}

function buildChunk(name: string, chunk: Chunk, scene: Scene): Mesh {
  let vertices = 0;
  let indexCount = 0;
  for (const { source } of chunk.pieces) {
    vertices += source.vertices;
    indexCount += source.indices.length;
  }
  const has = (index: number): boolean => chunk.pieces[0]?.source.arrays[index] !== undefined;
  const arrays = KINDS.map(({ size }, index) =>
    has(index) ? new Float32Array(vertices * size) : undefined,
  );
  const indices = new Uint32Array(indexCount);
  let vertex = 0;
  let index = 0;
  for (const { source, matrix } of chunk.pieces) {
    const m = Matrix.FromArray(matrix);
    // Normalne przekształca odwrotność transponowana, bo skala bywa różna w osiach.
    const n = Matrix.Transpose(Matrix.Invert(m));
    const flip = m.determinant() < 0;
    for (const [slot, { size }] of KINDS.entries()) {
      const from = source.arrays[slot];
      const to = arrays[slot];
      if (from === undefined || to === undefined) {
        continue;
      }
      const offset = vertex * size;
      if (slot === 0) {
        transform(from, to, offset, size, m.m, true);
      } else if (slot === 1) {
        transform(from, to, offset, size, n.m, false);
      } else if (slot === 2) {
        transform(from, to, offset, size, m.m, false);
      } else {
        to.set(from, offset);
      }
    }
    for (let i = 0; i < source.indices.length; i += 3) {
      const [a = 0, b = 0, c = 0] = source.indices.subarray(i, i + 3);
      indices[index++] = a + vertex;
      indices[index++] = (flip ? c : b) + vertex;
      indices[index++] = (flip ? b : c) + vertex;
    }
    vertex += source.vertices;
  }
  const data = new VertexData();
  data.positions = arrays[0] ?? null;
  data.normals = arrays[1] ?? null;
  data.tangents = arrays[2] ?? null;
  data.uvs = arrays[3] ?? null;
  data.uvs2 = arrays[4] ?? null;
  data.indices = indices;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = chunk.material;
  if (chunk.sideOrientation !== null) {
    mesh.sideOrientation = chunk.sideOrientation;
  }
  return mesh;
}

/** Przekształca punkty albo kierunki. Kierunki normalizuje, a czwartą składową przepisuje. */
function transform(
  from: Float32Array,
  to: Float32Array,
  offset: number,
  size: number,
  m: ArrayLike<number>,
  isPoint: boolean,
): void {
  const at = (index: number): number => m[index] ?? 0;
  const [m0, m1, m2, m4, m5, m6, m8, m9, m10] = [0, 1, 2, 4, 5, 6, 8, 9, 10].map(at) as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const [tx, ty, tz] = isPoint ? [at(12), at(13), at(14)] : [0, 0, 0];
  for (let i = 0; i < from.length; i += size) {
    const x = from[i] ?? 0;
    const y = from[i + 1] ?? 0;
    const z = from[i + 2] ?? 0;
    const rx = x * m0 + y * m4 + z * m8 + tx;
    const ry = x * m1 + y * m5 + z * m9 + ty;
    const rz = x * m2 + y * m6 + z * m10 + tz;
    const scale = isPoint ? 1 : 1 / (Math.sqrt(rx * rx + ry * ry + rz * rz) || 1);
    to[offset + i] = rx * scale;
    to[offset + i + 1] = ry * scale;
    to[offset + i + 2] = rz * scale;
    if (size === 4) {
      to[offset + i + 3] = from[i + 3] ?? 1;
    }
  }
}
