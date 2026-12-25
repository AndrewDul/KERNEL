import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { mergePieces, type Piece } from '../scrap/mergePieces.js';

/** Dane z tools/salvage/kit.py zapisane przy węźle. */
export interface NodeInfo {
  /** Część, do której należy ten element: znika razem z nią. */
  of?: string;
  /** Przewód: punkt stały, promień i kafel atlasu. */
  wire?: readonly [number, number, number, number, number];
  size?: readonly [number, number, number];
  /** Obrót zatrzasku po zwolnieniu, w stopniach wokół lokalnej osi X. */
  turn?: number;
  cover?: boolean;
  /** Klapa na zawiasie: punkt i oś w układzie węzła oraz kąt otwarcia w stopniach. */
  hinge?: readonly [number, number, number, number, number, number, number];
  /** Wygląd tylko dla tej rzeczy, gdy w jedno miejsce pasują różne: stara i nowa noga Patcha. */
  fits?: string;
  /** Kierunek wyjmowania w układzie urządzenia, gdy nie jest to góra. */
  out?: readonly [number, number, number];
}

export function infoOf(node: TransformNode): NodeInfo {
  const { gltf } = (node.metadata ?? {}) as { gltf?: { extras?: NodeInfo } };
  return gltf?.extras ?? {};
}

/** `ram`, `panelScrews_2` i `board/ramClips_1` należą do kroków `ram`, `panelScrews` i `board/ramClips`. */
export const stepOf = (node: string): string => node.replace(/_\d+$/, '');

/** Miejsce kafla w atlasie Quality Lab, takie samo jak w narzędziach modeli. */
function tileUv(tile: number, u: number, v: number): [number, number] {
  const [size, column, row] =
    tile >= 64 ? [4, tile % 4, Math.floor((tile - 64) / 4)] : [8, tile % 8, Math.floor(tile / 8)];
  return [(column + 0.027 + 0.946 * u) / size, (row + 0.027 + 0.946 * v) / size];
}

const RINGS = 14;
const SIDES = 7;

/** Miękki przewód między stałym końcem a wtyczką. */
export class Wire {
  readonly mesh: Mesh;
  readonly start: Vector3;
  readonly #radius: number;
  readonly #positions = new Float32Array((RINGS + 1) * (SIDES + 1) * 3);
  readonly #normals = new Float32Array(this.#positions.length);
  readonly #tangents = new Float32Array((RINGS + 1) * (SIDES + 1) * 4);

  constructor(
    name: string,
    [x, y, z, radius, tile]: NonNullable<NodeInfo['wire']>,
    parent: TransformNode | null,
    material: Material,
    scene: Scene,
  ) {
    this.start = new Vector3(x, y, z);
    this.#radius = radius;
    this.mesh = new Mesh(name, scene);
    this.mesh.parent = parent;
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let ring = 0; ring <= RINGS; ring++) {
      for (let side = 0; side <= SIDES; side++) {
        uvs.push(...tileUv(tile, ring / RINGS, side / SIDES));
        if (ring < RINGS && side < SIDES) {
          const a = ring * (SIDES + 1) + side;
          const b = a + SIDES + 1;
          indices.push(a, a + 1, b + 1, a, b + 1, b);
        }
      }
    }
    this.mesh.setVerticesData(VertexBuffer.PositionKind, this.#positions, true);
    this.mesh.setVerticesData(VertexBuffer.NormalKind, this.#normals, true);
    this.mesh.setVerticesData(VertexBuffer.TangentKind, this.#tangents, true, 4);
    this.mesh.setVerticesData(VertexBuffer.UVKind, new Float32Array(uvs));
    this.mesh.setIndices(indices);
    this.mesh.material = material;
    this.mesh.isPickable = false;
    this.mesh.receiveShadows = true;
    this.mesh.alwaysSelectAsActiveMesh = true;
  }

  /** `end` i `out` to koniec wtyczki i kierunek, w którym przewód z niej wychodzi. */
  update(end: Vector3, out: Vector3): void {
    const { start } = this;
    const distance = Vector3.Distance(start, end);
    // Przewód lekko się unosi i wchodzi we wtyczkę wzdłuż jej osi, ale nie wystaje z płaskiej obudowy.
    const from = end.subtract(start).scaleInPlace(0.7).addInPlaceFromFloats(0, distance * 0.3, 0);
    const to = out.scale(-Math.min(0.11, distance * 0.55));
    let normal = new Vector3(1, 0, 0);
    const at = (t: number): Vector3 => {
      const t2 = t * t;
      const t3 = t2 * t;
      return start
        .scale(2 * t3 - 3 * t2 + 1)
        .addInPlace(from.scale(t3 - 2 * t2 + t))
        .addInPlace(end.scale(3 * t2 - 2 * t3))
        .addInPlace(to.scale(t3 - t2));
    };
    for (let ring = 0; ring <= RINGS; ring++) {
      const t = ring / RINGS;
      const center = at(t);
      const along = at(Math.min(1, t + 0.01)).subtract(at(Math.max(0, t - 0.01))).normalize();
      normal = normal.subtract(along.scale(Vector3.Dot(normal, along)));
      if (normal.lengthSquared() < 1e-4) {
        normal = new Vector3(0, 0, 1).subtract(along.scale(along.z));
      }
      normal.normalize();
      const binormal = Vector3.Cross(along, normal);
      for (let side = 0; side <= SIDES; side++) {
        const angle = (side / SIDES) * 2 * Math.PI;
        const out3 = normal.scale(Math.cos(angle)).addInPlace(binormal.scale(Math.sin(angle)));
        const index = ring * (SIDES + 1) + side;
        this.#positions.set(center.add(out3.scale(this.#radius)).asArray(), index * 3);
        this.#normals.set(out3.asArray(), index * 3);
        this.#tangents.set([along.x, along.y, along.z, 1], index * 4);
      }
    }
    this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.#positions);
    this.mesh.updateVerticesData(VertexBuffer.NormalKind, this.#normals);
    this.mesh.updateVerticesData(VertexBuffer.TangentKind, this.#tangents);
  }
}

export interface ModelNode {
  name: string;
  step: string;
  node: TransformNode;
  info: NodeInfo;
  rest: { position: Vector3; rotation: Quaternion };
  wire?: Wire;
}

/** Urządzenie na stole: każdy element grafu jest osobnym węzłem, który można wziąć do ręki. */
export class SalvageModel {
  readonly root: TransformNode;
  readonly nodes: ReadonlyMap<string, ModelNode>;
  readonly meshes: Mesh[] = [];

  constructor(name: string, source: AssetContainer, material: Material, scene: Scene) {
    this.root = new TransformNode(name, scene);
    const nodes = new Map<string, ModelNode>();
    const [top] = source.rootNodes[0]?.name === '__root__' ? source.rootNodes[0].getChildren() : source.rootNodes;
    const copy = (from: TransformNode, parent: TransformNode): void => {
      const node = new TransformNode(from.name, scene);
      node.parent = parent;
      node.position.copyFrom(from.position);
      node.rotationQuaternion = from.rotationQuaternion?.clone() ?? Quaternion.Identity();
      node.metadata = from.metadata as unknown;
      const info = infoOf(from);
      if (from !== top) {
        nodes.set(from.name, {
          name: from.name,
          step: stepOf(from.name),
          node,
          info,
          rest: { position: node.position.clone(), rotation: node.rotationQuaternion.clone() },
          ...(info.wire === undefined
            ? {}
            : { wire: new Wire(`${from.name} wire`, info.wire, parent, material, scene) }),
        });
      }
      if (from instanceof Mesh && from.getTotalVertices() > 0) {
        this.#addMesh(from, node, material);
      }
      for (const child of from.getChildren()) {
        if (child instanceof Mesh && child.name.includes('_primitive')) {
          this.#addMesh(child, node, material);
        } else if (child instanceof TransformNode) {
          copy(child, node);
        }
      }
    };
    if (top instanceof TransformNode) {
      copy(top, this.root);
    }
    this.nodes = nodes;
    for (const { wire } of nodes.values()) {
      if (wire !== undefined) {
        this.meshes.push(wire.mesh);
      }
    }
    this.updateWires();
  }

  #addMesh(source: Mesh, node: TransformNode, material: Material): void {
    const mesh = source.clone(source.name, node, true);
    mesh.position.setAll(0);
    mesh.rotationQuaternion = Quaternion.Identity();
    mesh.scaling.setAll(1);
    mesh.material = material;
    mesh.receiveShadows = true;
    mesh.hasVertexAlpha = false;
    mesh.isPickable = false;
    mesh.setEnabled(true);
    this.meshes.push(mesh);
  }

  /** Węzły jednego kroku: jeden podzespół albo kilka śrub. */
  nodesOf(step: string): ModelNode[] {
    return [...this.nodes.values()].filter((node) => node.step === step);
  }

  /** Przewody idą za wtyczkami, także wtedy, gdy trzyma je dłoń. */
  updateWires(only?: ModelNode): void {
    for (const { wire, node, info } of only === undefined ? this.nodes.values() : [only]) {
      if (wire === undefined) {
        continue;
      }
      const depth = (info.size?.[2] ?? 0.02) + 0.012;
      const rotation = node.rotationQuaternion ?? Quaternion.Identity();
      const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(rotation);
      wire.update(node.position.add(out.scale(depth)), out);
      wire.mesh.setEnabled(node.isEnabled(false));
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) {
      mesh.dispose(false, false);
    }
    this.root.dispose(false, false);
  }
}

/**
 * Jedna siatka z widocznych elementów: do noszenia, na ziemię i na tackę. `isShown` dostaje nazwę
 * kroku, a `only` zawęża model do jednego podzespołu.
 */
export function mergeSalvage(
  name: string,
  source: AssetContainer,
  material: Material,
  scene: Scene,
  isShown: (step: string, info: NodeInfo) => boolean,
  only?: string,
): Mesh | undefined {
  const pieces: Piece[] = [];
  const wires: Wire[] = [];
  const origin =
    only === undefined
      ? undefined
      : source.getNodes().find((node): node is TransformNode => node.name === only);
  const toOrigin = origin === undefined ? undefined : Matrix.Invert(origin.computeWorldMatrix(true));
  const visit = (node: TransformNode, isInside: boolean, isTop: boolean): void => {
    const inside = isInside || node === origin;
    const isPrimitive = node.name.includes('_primitive');
    if (!isTop && !isPrimitive && node !== origin && !isShown(stepOf(node.name), infoOf(node))) {
      return;
    }
    if (inside && node instanceof Mesh && node.getTotalVertices() > 0) {
      const world = node.computeWorldMatrix(true);
      pieces.push({ mesh: node, matrix: toOrigin === undefined ? world.clone() : world.multiply(toOrigin) });
    }
    const { wire, size } = infoOf(node);
    if (inside && wire !== undefined && origin === undefined) {
      const line = new Wire('wire', wire, null, material, scene);
      const rotation = node.rotationQuaternion ?? Quaternion.Identity();
      const out = new Vector3(0, 0, 1).applyRotationQuaternionInPlace(rotation);
      line.update(node.position.add(out.scale((size?.[2] ?? 0.02) + 0.012)), out);
      const parent = node.parent;
      pieces.push({
        mesh: line.mesh,
        matrix: parent instanceof TransformNode ? parent.computeWorldMatrix(true).clone() : Matrix.Identity(),
      });
      wires.push(line);
    }
    for (const child of node.getChildren()) {
      if (child instanceof TransformNode) {
        visit(child, inside, false);
      }
    }
  };
  for (const node of source.rootNodes) {
    if (node instanceof TransformNode) {
      const isWrapper = node.name === '__root__';
      for (const top of isWrapper ? node.getChildren() : [node]) {
        if (top instanceof TransformNode) {
          visit(top, origin === undefined, true);
        }
      }
    }
  }
  const mesh = pieces.length === 0 ? undefined : mergePieces(name, pieces, material, scene);
  for (const { mesh: line } of wires) {
    line.dispose(false, false);
  }
  return mesh;
}
