import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { SCRAP_KIND } from './scrapPlugin.js';

/** Jedna siatka ustawiona w świecie albo w układzie urządzenia. Macierz nie zmienia skali. */
export interface Piece {
  mesh: AbstractMesh;
  matrix: Matrix;
  /** Dane efektu bez położenia na przewodzie, które pochodzi z UV. */
  effect?: { kind: number; phase: number; time: number };
}

/** Miejsce atlasu bez cieniowania. Przewody nie mają tekstur, więc czytają z niego okluzję. */
type Neutral = readonly [u: number, v: number];

/**
 * Skleja siatki z teksturami jednego atlasu. Karta graficzna rysuje te same trójkąty, ale
 * dostaje jedno polecenie zamiast kilkudziesięciu.
 */
export function mergePieces(
  name: string,
  pieces: readonly Piece[],
  material: Material,
  scene: Scene,
  neutral?: Neutral,
): Mesh {
  let vertices = 0;
  let indexCount = 0;
  for (const { mesh } of pieces) {
    vertices += mesh.getTotalVertices();
    indexCount += mesh.getTotalIndices();
  }
  const positions = new Float32Array(vertices * 3);
  const normals = new Float32Array(vertices * 3);
  const tangents = new Float32Array(vertices * 4);
  const uvs = new Float32Array(vertices * 2);
  const hasColors = pieces.some(({ mesh }) => mesh.isVerticesDataPresent('color'));
  const colors = hasColors ? new Float32Array(vertices * 4).fill(1) : undefined;
  const effects = neutral === undefined ? undefined : new Float32Array(vertices * 4);
  const indices = new Uint32Array(indexCount);
  let vertex = 0;
  let index = 0;
  for (const { mesh, matrix, effect } of pieces) {
    const read = (kind: string): Float32Array => {
      const data = mesh.getVerticesData(kind);
      if (data === null) {
        throw new Error(`Siatka ${mesh.name} nie ma danych ${kind}.`);
      }
      return data instanceof Float32Array ? data : new Float32Array(data);
    };
    place(read(VertexBuffer.PositionKind), positions, vertex, 3, matrix, true);
    place(read(VertexBuffer.NormalKind), normals, vertex, 3, matrix, false);
    place(read(VertexBuffer.TangentKind), tangents, vertex, 4, matrix, false);
    const uv = read(VertexBuffer.UVKind);
    const isWire = effect !== undefined && effect.kind < 3;
    const count = mesh.getTotalVertices();
    if (isWire && neutral !== undefined) {
      for (let i = 0; i < count; i++) {
        uvs.set(neutral, (vertex + i) * 2);
      }
    } else {
      uvs.set(uv, vertex * 2);
    }
    if (colors !== undefined && mesh.isVerticesDataPresent('color')) {
      colors.set(read(VertexBuffer.ColorKind), vertex * 4);
    }
    if (effects !== undefined && effect !== undefined) {
      const { kind, phase, time } = effect;
      for (let i = 0; i < count; i++) {
        effects.set([kind, phase, time, uv[i * 2] ?? 0], (vertex + i) * 4);
      }
    }
    for (const value of mesh.getIndices() ?? []) {
      indices[index++] = value + vertex;
    }
    vertex += count;
  }
  const merged = new Mesh(name, scene);
  merged.setVerticesData(VertexBuffer.PositionKind, positions);
  merged.setVerticesData(VertexBuffer.NormalKind, normals);
  merged.setVerticesData(VertexBuffer.TangentKind, tangents);
  merged.setVerticesData(VertexBuffer.UVKind, uvs);
  if (colors !== undefined) {
    merged.setVerticesData(VertexBuffer.ColorKind, colors);
    merged.hasVertexAlpha = false;
  }
  if (effects !== undefined) {
    merged.setVerticesData(SCRAP_KIND, effects, false, 4);
  }
  merged.setIndices(indices);
  const [first] = pieces;
  if (first !== undefined && first.mesh instanceof Mesh) {
    merged.sideOrientation = first.mesh.sideOrientation;
  }
  merged.material = material;
  merged.isPickable = false;
  merged.receiveShadows = true;
  return merged;
}

function place(
  from: Float32Array,
  to: Float32Array,
  vertex: number,
  size: 3 | 4,
  matrix: Matrix,
  isPoint: boolean,
): void {
  const [a, b, c, , d, e, f, , g, h, i, , x, y, z] =
    matrix.asArray();
  const [tx = 0, ty = 0, tz = 0] = isPoint ? [x, y, z] : [];
  let out = vertex * size;
  for (let at = 0; at < from.length; at += size) {
    const px = from[at] ?? 0;
    const py = from[at + 1] ?? 0;
    const pz = from[at + 2] ?? 0;
    to[out] = px * a + py * d + pz * g + tx;
    to[out + 1] = px * b + py * e + pz * h + ty;
    to[out + 2] = px * c + py * f + pz * i + tz;
    if (size === 4) {
      to[out + 3] = from[at + 3] ?? 1;
    }
    out += size;
  }
}
