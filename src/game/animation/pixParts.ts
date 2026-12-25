import { Matrix, Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { setWorldRotation, updateMatrices } from '../legs.js';
import { requireNode } from '../models.js';
import { PartShape } from './partShape.js';

/** Części, na które rozpada się Pix. Każda to kość razem ze wszystkim, co z niej wyrasta. */
const BONES = {
  head: 'Head',
  leftArm: 'UpperArm_L',
  rightArm: 'UpperArm_R',
  leftLeg: 'Thigh_L',
  rightLeg: 'Thigh_R',
} as const;

export type PartName = keyof typeof BONES;

/** Miejsce stawu części i jej obrót w świecie. Lokalna oś +Y biegnie wzdłuż części. */
export interface PartPlace {
  position: Vector3;
  rotation: Quaternion;
}

export interface Part {
  /** 0: część jest na swoim miejscu w ciele, 1: leży tam, gdzie wskazuje `place`. */
  apart: number;
  readonly place: PartPlace;
  /** Gdzie część byłaby w całym ciele i gdzie jest naprawdę, z ostatniej klatki. */
  readonly natural: PartPlace;
  readonly actual: PartPlace;
  /** Kształt części, dzięki któremu leży na podłodze, a nie w niej. */
  readonly shape: PartShape;
}

interface Bone extends Part {
  node: TransformNode;
  rest: Vector3;
}

const createPlace = (): PartPlace => ({
  position: new Vector3(),
  rotation: Quaternion.Identity(),
});

/** Najmniejsze otwarcie oczu. Zamknięte są cienką kreską. */
const SHUT = 0.07;

/**
 * Odłącza od Pixa głowę, ręce i nogi. Każdy wierzchołek jego modelu należy do jednej kości,
 * więc przesunięta część niczego za sobą nie rozciąga.
 */
export class PixParts {
  /** Otwarcie oczu od 0 do 1, nakładane na mruganie z klipu. */
  eyes = 1;
  readonly #bones: Readonly<Record<PartName, Bone>>;
  readonly #eyes: readonly { node: TransformNode; rest: number }[];
  #isChanged = false;

  constructor(nodes: ReadonlyMap<string, TransformNode>, meshes: readonly AbstractMesh[]) {
    const bone = (name: PartName): Bone => {
      const node = requireNode(nodes, BONES[name]);
      let shape: PartShape | undefined;
      return {
        node,
        rest: node.position.clone(),
        apart: 0,
        place: createPlace(),
        natural: createPlace(),
        actual: createPlace(),
        // Kształt jest potrzebny dopiero po śmierci Pixa, więc nie wydłuża wczytywania.
        get shape() {
          shape ??= new PartShape(meshes, node);
          return shape;
        },
      };
    };
    this.#bones = {
      head: bone('head'),
      leftArm: bone('leftArm'),
      rightArm: bone('rightArm'),
      leftLeg: bone('leftLeg'),
      rightLeg: bone('rightLeg'),
    };
    this.#eyes = ['Eye_L', 'Eye_R'].map((name) => {
      const node = requireNode(nodes, name);
      return { node, rest: node.scaling.y };
    });
  }

  get(name: PartName): Part {
    return this.#bones[name];
  }

  /** Cofa zmiany z poprzedniej klatki. Wywoływać przed klipami. */
  restore(): void {
    if (!this.#isChanged) {
      return;
    }
    this.#isChanged = false;
    for (const { node, rest } of Object.values(this.#bones)) {
      node.position.copyFrom(rest);
    }
    for (const { node, rest } of this.#eyes) {
      node.scaling.y = rest;
    }
  }

  /** Wywoływać po ułożeniu całego ciała, a przed rysowaniem. */
  apply(): void {
    for (const bone of Object.values(this.#bones)) {
      const { node, natural, actual, place, apart } = bone;
      natural.position.copyFrom(node.getAbsolutePosition());
      natural.rotation.copyFrom(node.absoluteRotationQuaternion);
      Vector3.LerpToRef(natural.position, place.position, apart, actual.position);
      Quaternion.SlerpToRef(natural.rotation, place.rotation, apart, actual.rotation);
      if (apart > 0) {
        this.#isChanged = true;
        const parent = node.parent as TransformNode;
        const toParent = Matrix.Invert(parent.getWorldMatrix());
        node.position.copyFrom(Vector3.TransformCoordinates(actual.position, toParent));
        setWorldRotation(node, actual.rotation);
      }
    }
    if (this.eyes !== 1) {
      this.#isChanged = true;
      for (const { node } of this.#eyes) {
        node.scaling.y *= Math.max(SHUT, this.eyes);
        updateMatrices(node);
      }
    }
  }
}
