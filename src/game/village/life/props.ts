import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Material } from '@babylonjs/core/Materials/material.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import '@babylonjs/core/Meshes/instancedMesh.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { ItemPose } from '../../home/gestures.js';
import { buildBoneMesh, vanish } from '../boneMesh.js';
import { buildPart, loadModel, type ModelPart } from '../villageGlb.js';

/**
 * Rzecz, którą postać bierze do ręki. Położenie zawsze jest w świecie i ustawia je jeden właściciel:
 * dłoń, taca, blat albo gra. Dzięki temu przekazanie nie powoduje skoku.
 */
export class Prop {
  readonly node: TransformNode;
  readonly meshes: AbstractMesh[];
  readonly #parts: ReadonlyMap<string, AbstractMesh>;

  constructor(name: string, meshes: ReadonlyMap<string, AbstractMesh>, scene: Scene) {
    this.node = new TransformNode(name, scene);
    this.node.rotationQuaternion = Quaternion.Identity();
    this.#parts = meshes;
    this.meshes = [...meshes.values()];
    for (const mesh of this.meshes) {
      mesh.parent = this.node;
    }
  }

  part(name: string): AbstractMesh | undefined {
    return this.#parts.get(name);
  }

  get pose(): ItemPose {
    return { position: this.node.position.clone(), rotation: (this.node.rotationQuaternion ?? Quaternion.Identity()).clone() };
  }

  put({ position, rotation }: ItemPose): void {
    this.node.position.copyFrom(position);
    (this.node.rotationQuaternion ??= new Quaternion()).copyFrom(rotation);
  }

  at(position: Vector3, yaw = 0): void {
    this.put({ position, rotation: Quaternion.RotationYawPitchRoll(yaw, 0, 0) });
  }

  set isShown(isShown: boolean) {
    this.node.setEnabled(isShown);
  }
}

/** Wspólne modele rekwizytów. Każdy kształt leży w pamięci karty raz. */
export class Props {
  readonly #sources = new Map<string, Mesh>();
  readonly #scene: Scene;
  readonly all = new Set<Prop>();
  readonly #models = new Map<string, ModelPart>();

  constructor(scene: Scene) {
    this.#scene = scene;
  }

  async load(material: Material): Promise<void> {
    const model = await loadModel('rekwizyty_LOD0');
    for (const part of model.parts) {
      const mesh = buildPart(`rekwizyt/${part.name}`, part, this.#scene, material);
      mesh.setEnabled(false);
      mesh.position.fromArray(part.pivot);
      mesh.metadata = { pivot: part.pivot };
      this.#sources.set(part.name, mesh);
      this.#models.set(part.name, part);
    }
  }

  has(name: string): boolean {
    return this.#sources.has(name);
  }

  /** Składa rzecz z podanych części. */
  make(...names: string[]): Prop {
    const meshes = new Map<string, AbstractMesh>();
    for (const name of names) {
      const source = this.#sources.get(name);
      if (source === undefined) {
        throw new Error(`Nie ma rekwizytu ${name}.`);
      }
      // Egzemplarze tego samego kształtu rysują się razem jednym poleceniem.
      const copy = source.createInstance(`${name} ${String(this.all.size)}`);
      copy.position.copyFrom(source.position);
      copy.metadata = source.metadata as unknown;
      copy.setEnabled(true);
      copy.isPickable = false;
      meshes.set(name, copy);
    }
    const prop = new Prop(names.join('+'), meshes, this.#scene);
    this.all.add(prop);
    return prop;
  }

  /**
   * Rysuje podane rzeczy razem, jednym poleceniem. Każdą dalej ustawia się osobno. Zwracana funkcja
   * przesyła ich nowe miejsca, a wywołana z `false` chowa cały komplet.
   */
  merge(name: string, props: readonly Prop[], material: Material): { show: (isShown: boolean) => void; mesh: Mesh } {
    const own = props.flatMap(({ meshes }) => meshes);
    const parts = own.map((mesh) => {
      const part = this.#models.get(mesh.name.replace(/ \d+$/, ''));
      if (part === undefined) {
        throw new Error(`Nie ma modelu ${mesh.name}.`);
      }
      return part;
    });
    const matrices = new Float32Array(parts.length * 16);
    const { mesh: body, send } = buildBoneMesh(name, parts, 1, matrices, this.#scene, material);
    for (const mesh of own) {
      mesh.setEnabled(false);
    }
    return {
      mesh: body,
      show: (isShown) => {
        body.setEnabled(isShown);
        if (!isShown) {
          return;
        }
        props.forEach(({ node, meshes }) => {
          for (const mesh of meshes) {
            const at = own.indexOf(mesh) * 16;
            if (node.isEnabled()) {
              mesh.computeWorldMatrix(true).copyToArray(matrices, at);
            } else {
              vanish(matrices.subarray(at, at + 16));
            }
          }
        });
        send();
      },
    };
  }

  drop(prop: Prop | undefined): void {
    if (prop !== undefined && this.all.delete(prop)) {
      // Kształt zostaje w pamięci dla następnych kopii, znika tylko ten egzemplarz.
      for (const mesh of prop.meshes) {
        mesh.dispose(false, false);
      }
      prop.node.dispose();
    }
  }

  readonly casters = (): AbstractMesh[] =>
    [...this.all].flatMap(({ node, meshes }) => (node.isEnabled() ? meshes.filter((mesh) => mesh.isEnabled()) : []));
}
