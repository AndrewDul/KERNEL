import '@babylonjs/core/Shaders/ShadersInclude/bonesDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/bonesVertex.js';
import { Bone } from '@babylonjs/core/Bones/bone.js';
import { Skeleton as BoneSet } from '@babylonjs/core/Bones/skeleton.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { buildPart, type ModelPart } from './villageGlb.js';

/**
 * Kości z macierzami policzonymi już wcześniej. Silnik ma tylko przesłać je na kartę, więc nie
 * przechodzi po drzewie kości.
 */
class ReadyBones extends BoneSet {
  readonly #matrices: Float32Array;

  constructor(name: string, scene: Scene, matrices: Float32Array) {
    super(name, name, scene);
    this.#matrices = matrices;
    for (let i = 0; i < matrices.length / 16; i++) {
      new Bone(String(i), this, null, Matrix.Identity());
    }
    Reflect.set(this, '_computeTransformMatrices', (target: Float32Array) => {
      target.set(this.#matrices);
      Matrix.IdentityReadOnly.copyToArray(target, this.#matrices.length);
    });
  }
}

export interface BoneMesh {
  mesh: Mesh;
  /** Macierze się zmieniły i trzeba je przesłać. */
  send: () => void;
}

/** Część, której nie widać, kurczy się do punktu, więc karta od razu odrzuca jej trójkąty. */
export function vanish(matrices: Float32Array): void {
  matrices.fill(0);
  for (let i = 15; i < matrices.length; i += 16) {
    matrices[i] = 1;
  }
}

/**
 * Jedna siatka z wielu ruchomych części: stado zwierząt, meble domu albo komplet bil. Każda część każdego
 * egzemplarza ma własną kość, więc całość rysuje się jednym poleceniem.
 */
export function buildBoneMesh(name: string, parts: readonly ModelPart[], members: number, matrices: Float32Array, scene: Scene, material: Material): BoneMesh {
  const [first] = parts;
  if (first === undefined) {
    throw new Error(`Siatka ${name} nie ma części.`);
  }
  const vertices = parts.reduce((sum, { positions }) => sum + positions.length / 3, 0);
  const repeat = <T extends Float32Array | Int8Array | Uint8Array | Uint16Array>(read: (part: ModelPart) => T | undefined, make: (length: number) => T): T => {
    const lists = parts.map((part) => read(part) ?? make((part.positions.length / 3) * 2));
    const length = lists.reduce((sum, list) => sum + list.length, 0);
    const all = make(length * members);
    let at = 0;
    for (let m = 0; m < members; m++) {
      for (const list of lists) {
        all.set(list, at);
        at += list.length;
      }
    }
    return all;
  };
  const triangles = parts.reduce((sum, { indices }) => sum + indices.length, 0);
  const indices = new Uint32Array(triangles * members);
  const bones = new Float32Array(vertices * members * 4);
  const weights = new Float32Array(vertices * members * 4);
  let vertex = 0;
  let index = 0;
  for (let m = 0; m < members; m++) {
    parts.forEach((part, p) => {
      const count = part.positions.length / 3;
      for (const corner of part.indices) {
        indices[index++] = corner + vertex;
      }
      for (let i = 0; i < count; i++) {
        bones[(vertex + i) * 4] = m * parts.length + p;
        weights[(vertex + i) * 4] = 1;
      }
      vertex += count;
    });
  }
  const mesh = buildPart(
    name,
    {
      ...first,
      pivot: [0, 0, 0],
      positions: repeat((part) => part.positions, (length) => new Float32Array(length)),
      normals: repeat((part) => part.normals, (length) => new Int8Array(length)),
      uvs: repeat((part) => part.uvs, (length) => new Uint16Array(length)),
      tints: repeat((part) => part.tints, (length) => new Uint8Array(length)),
      codes: repeat((part) => part.codes, (length) => new Uint16Array(length)),
      indices,
    },
    scene,
    material,
  );
  const engine = scene.getEngine();
  mesh.setVerticesBuffer(new VertexBuffer(engine, bones, VertexBuffer.MatricesIndicesKind, false, false, 4));
  mesh.setVerticesBuffer(new VertexBuffer(engine, weights, VertexBuffer.MatricesWeightsKind, false, false, 4));
  mesh.numBoneInfluencers = 1;
  const skeleton = new ReadyBones(`${name} kości`, scene, matrices);
  mesh.skeleton = skeleton;
  mesh.alwaysSelectAsActiveMesh = true;
  mesh.doNotSyncBoundingInfo = true;
  mesh.freezeWorldMatrix();
  mesh.setEnabled(false);
  return {
    mesh,
    send: () => {
      skeleton._markAsDirty();
    },
  };
}
