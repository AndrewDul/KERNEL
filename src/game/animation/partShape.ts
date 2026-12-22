import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { type Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';

/** Liczba kierunków, w których szukane są skrajne punkty części. */
const DIRECTIONS = 160;

/** Skrajne punkty części ciała w układzie jej głównej kości. Wystarczą, by położyć ją na podłodze. */
export class PartShape {
  readonly #points: readonly Vector3[];

  constructor(meshes: readonly AbstractMesh[], root: TransformNode) {
    const vertices = meshes.flatMap((mesh) => verticesOf(mesh, root));
    const extremes = new Set<Vector3>();
    for (let i = 0; i < DIRECTIONS; i++) {
      // Kierunki rozłożone równo na kuli (spirala Fibonacciego).
      const y = 1 - (2 * (i + 0.5)) / DIRECTIONS;
      const ring = Math.sqrt(1 - y * y);
      const angle = i * Math.PI * (3 - Math.sqrt(5));
      const direction = new Vector3(Math.cos(angle) * ring, y, Math.sin(angle) * ring);
      let best: Vector3 | undefined;
      let farthest = -Infinity;
      for (const vertex of vertices) {
        const distance = Vector3.Dot(vertex, direction);
        if (distance > farthest) {
          farthest = distance;
          best = vertex;
        }
      }
      if (best !== undefined) {
        extremes.add(best);
      }
    }
    this.#points = [...extremes];
  }

  /** Środek części w układzie kości. */
  get center(): Vector3 {
    const low = new Vector3(Infinity, Infinity, Infinity);
    const high = low.negate();
    for (const point of this.#points) {
      low.minimizeInPlace(point);
      high.maximizeInPlace(point);
    }
    return Vector3.Center(low, high);
  }

  /** Jak nisko sięga część obrócona o `rotation`, licząc od podanego środka. */
  lowest(rotation: Quaternion, center: Vector3): number {
    let lowest = Infinity;
    for (const point of this.#points) {
      lowest = Math.min(lowest, point.subtract(center).applyRotationQuaternion(rotation).y);
    }
    return lowest;
  }
}

/** Wierzchołki przypisane do kości `root` i jej potomnych, w metrach i w układzie `root`. */
function verticesOf(mesh: AbstractMesh, root: TransformNode): Vector3[] {
  const positions = mesh.getVerticesData(VertexBuffer.PositionKind);
  const indices = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
  const { skeleton } = mesh;
  if (positions === null || indices === null || skeleton === null) {
    return [];
  }
  const matrices = skeleton.bones.map((bone) => {
    const node = bone.getTransformNode();
    const isInside = node !== null && (node === root || node.isDescendantOf(root));
    return isInside
      ? bone.getAbsoluteInverseBindMatrix().multiply(node.getWorldMatrix())
      : undefined;
  });
  const origin = root.getAbsolutePosition();
  const back = root.absoluteRotationQuaternion.conjugate();
  const found: Vector3[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    // Każdy wierzchołek Pixa należy do jednej kości, zapisanej jako pierwsza z czterech.
    const matrix = matrices[indices[i * 4] ?? -1];
    if (matrix !== undefined) {
      const point = Vector3.TransformCoordinates(Vector3.FromArray(positions, i * 3), matrix);
      found.push(point.subtractInPlace(origin).applyRotationQuaternion(back));
    }
  }
  return found;
}
