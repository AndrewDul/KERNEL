import { Bone } from '@babylonjs/core/Bones/bone.js';
import { Skeleton } from '@babylonjs/core/Bones/skeleton.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { MorphTarget } from '@babylonjs/core/Morph/morphTarget.js';
import { MorphTargetManager } from '@babylonjs/core/Morph/morphTargetManager.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Sztywna część mebla: węzeł, który nią porusza, i jej siatki od najdokładniejszej. */
export interface RoomPart {
  node: TransformNode;
  shapes: readonly AbstractMesh[];
}

/** Siła jednego ugięcia tkaniny we wszystkich wariantach siatki naraz. */
export interface Influence {
  influence: number;
}

interface Arrays {
  positions: number[];
  normals: number[];
  tangents: number[];
  uvs: number[];
  indices: number[];
}

const emptyArrays = (): Arrays => ({
  positions: [],
  normals: [],
  tangents: [],
  uvs: [],
  indices: [],
});

/** Dopisuje siatkę do wspólnych tablic i zwraca numery jej użytych wierzchołków w źródle. */
function append(target: Arrays, mesh: AbstractMesh): number[] {
  const read = (kind: string): ArrayLike<number> => {
    const data = mesh.getVerticesData(kind);
    if (data === null) {
      throw new Error(`Siatka ${mesh.name} nie ma danych ${kind}.`);
    }
    return data;
  };
  const positions = read('position');
  const normals = read('normal');
  // Klosze i ekrany nie mają mapy normalnych, więc w pliku nie ma ich stycznych ani UV.
  const tangents = mesh.getVerticesData('tangent') ?? [];
  const uvs = mesh.getVerticesData('uv') ?? [];
  const known = new Map<number, number>();
  const used: number[] = [];
  const base = target.positions.length / 3;
  const copy = (from: ArrayLike<number>, to: number[], index: number, size: number): void => {
    for (let i = 0; i < size; i++) {
      to.push(from[index * size + i] ?? 0);
    }
  };
  for (const index of mesh.getIndices() ?? []) {
    let own = known.get(index);
    if (own === undefined) {
      own = base + used.length;
      known.set(index, own);
      used.push(index);
      copy(positions, target.positions, index, 3);
      copy(normals, target.normals, index, 3);
      copy(tangents, target.tangents, index, 4);
      copy(uvs, target.uvs, index, 2);
    }
    target.indices.push(own);
  }
  return used;
}

function createMesh(name: string, scene: Scene, arrays: Arrays, material: Material): Mesh {
  const data = new VertexData();
  data.positions = arrays.positions;
  data.normals = arrays.normals;
  data.tangents = arrays.tangents;
  data.uvs = arrays.uvs;
  data.indices = arrays.indices;
  const mesh = new Mesh(name, scene);
  data.applyToMesh(mesh);
  mesh.material = material;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  // O rysowaniu decyduje gra, bo zakres siatki nie uwzględnia ruchu części.
  mesh.alwaysSelectAsActiveMesh = true;
  return mesh;
}

/**
 * Wszystkie sztywne części mebli o jednym materiale jako jedna siatka. Każda część jest
 * osobną kością, więc drzwi, szuflady i przedmioty ruszają się niezależnie, a karta graficzna
 * dostaje jedno polecenie rysowania zamiast kilkudziesięciu.
 */
export class RoomMesh {
  /** Siatki od najdokładniejszego wariantu. */
  readonly levels: readonly Mesh[];
  readonly #bones = new Map<TransformNode, Bone>();

  constructor(name: string, scene: Scene, parts: readonly RoomPart[], material: Material) {
    const skeleton = new Skeleton(name, name, scene);
    for (const { node } of parts) {
      if (!this.#bones.has(node)) {
        this.#bones.set(node, new Bone(node.name, skeleton, null, Matrix.Identity()));
      }
    }
    const order = [...this.#bones.keys()];
    const count = Math.max(...parts.map(({ shapes }) => shapes.length));
    this.levels = Array.from({ length: count }, (_, level) => {
      const arrays = emptyArrays();
      const joints: number[] = [];
      const weights: number[] = [];
      for (const { node, shapes } of parts) {
        const shape = shapes[Math.min(level, shapes.length - 1)];
        if (shape === undefined) {
          continue;
        }
        const bone = order.indexOf(node);
        for (let i = append(arrays, shape).length; i > 0; i--) {
          joints.push(bone, 0, 0, 0);
          weights.push(1, 0, 0, 0);
        }
      }
      const mesh = createMesh(`${name} ${String(level)}`, scene, arrays, material);
      mesh.setVerticesData('matricesIndices', new Float32Array(joints), false, 4);
      mesh.setVerticesData('matricesWeights', new Float32Array(weights), false, 4);
      mesh.numBoneInfluencers = 1;
      mesh.skeleton = skeleton;
      return mesh;
    });
    for (const node of order) {
      this.move(node);
    }
  }

  /** Przepisuje położenie węzła do kości. Wywoływać po ruchu części. */
  move(node: TransformNode): void {
    this.#bones.get(node)?.updateMatrix(node.computeWorldMatrix(true), false);
  }
}

/** Nieruchoma tkanina, która się tylko ugina: materac, koc, poduszka, wkład legowiska, dywan. */
export interface SoftPart {
  /** Początek nazwy ugięcia, na przykład `bed Mattress`. */
  key: string;
  node: TransformNode;
  shapes: readonly AbstractMesh[];
}

/** Wszystkie tkaniny pokoju jako jedna siatka z osobnym ugięciem dla każdego mebla. */
export class SoftMesh {
  readonly levels: readonly Mesh[];
  /** Ugięcia według nazwy części i numeru, na przykład `bed Mattress#0`. */
  readonly influences: ReadonlyMap<string, Influence>;

  constructor(name: string, scene: Scene, parts: readonly SoftPart[], material: Material) {
    const targets = new Map<string, MorphTarget[]>();
    const count = Math.max(...parts.map(({ shapes }) => shapes.length));
    this.levels = Array.from({ length: count }, (_, level) => {
      const arrays = emptyArrays();
      const placed: { part: SoftPart; shape: AbstractMesh; used: number[]; first: number }[] = [];
      for (const part of parts) {
        const shape = part.shapes[Math.min(level, part.shapes.length - 1)];
        if (shape !== undefined) {
          const first = arrays.positions.length / 3;
          const used = append(arrays, shape);
          bake(arrays, first, part.node.computeWorldMatrix(true));
          placed.push({ part, shape, used, first });
        }
      }
      const mesh = createMesh(`${name} ${String(level)}`, scene, arrays, material);
      const manager = new MorphTargetManager(scene);
      for (const { part, shape, used, first } of placed) {
        const own = shape.morphTargetManager;
        for (let index = 0; index < (own?.numTargets ?? 0); index++) {
          const source = own?.getTarget(index);
          const key = `${part.key}#${String(index)}`;
          const target = new MorphTarget(key, 0, scene);
          const bent = source?.getPositions();
          const normals = source?.getNormals();
          const moved = { ...arrays, positions: [...arrays.positions] };
          moved.normals = [...arrays.normals];
          for (const [i, from] of used.entries()) {
            for (let axis = 0; axis < 3; axis++) {
              const to = (first + i) * 3 + axis;
              moved.positions[to] = bent?.[from * 3 + axis] ?? moved.positions[to] ?? 0;
              moved.normals[to] = normals?.[from * 3 + axis] ?? moved.normals[to] ?? 0;
            }
          }
          bake(moved, first, part.node.getWorldMatrix(), used.length, false);
          target.setPositions(new Float32Array(moved.positions));
          target.setNormals(new Float32Array(moved.normals));
          manager.addTarget(target);
          targets.set(key, [...(targets.get(key) ?? []), target]);
        }
      }
      // Stała liczba ugięć w shaderze: siadanie na łóżku nie wymaga kompilacji w trakcie gry.
      manager.numMaxInfluencers = MOST_INFLUENCES;
      mesh.morphTargetManager = manager;
      return mesh;
    });
    this.influences = new Map([...targets].map(([key, list]) => [key, shareInfluence(list)]));
  }
}

/** Najwięcej tkanin ugiętych naraz: trzy części łóżka po dwa ugięcia, sześć legowisk i dywan. */
const MOST_INFLUENCES = 12;

function shareInfluence(targets: readonly MorphTarget[]): Influence {
  return {
    get influence() {
      return targets[0]?.influence ?? 0;
    },
    set influence(value: number) {
      for (const target of targets) {
        target.influence = value;
      }
    },
  };
}

/** Przenosi wierzchołki od `first` do świata, bo tkanina nie ma własnej kości. */
function bake(
  arrays: Pick<Arrays, 'positions' | 'normals' | 'tangents'>,
  first: number,
  world: Matrix,
  count = arrays.positions.length / 3 - first,
  withTangents = true,
): void {
  const point = new Vector3();
  const turn = (values: number[], at: number, isPoint: boolean): void => {
    Vector3.FromArrayToRef(values, at, point);
    if (isPoint) {
      Vector3.TransformCoordinatesToRef(point, world, point);
    } else {
      Vector3.TransformNormalToRef(point, world, point);
    }
    values[at] = point.x;
    values[at + 1] = point.y;
    values[at + 2] = point.z;
  };
  for (let i = first; i < first + count; i++) {
    turn(arrays.positions, i * 3, true);
    turn(arrays.normals, i * 3, false);
    if (withTangents) {
      turn(arrays.tangents, i * 4, false);
    }
  }
}
