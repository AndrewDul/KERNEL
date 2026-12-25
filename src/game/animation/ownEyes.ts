import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';

/** Kości, które widać oczami Pixa: od ramienia do palców. */
const ARM_BONES = /^(UpperArm|Elbow|Forearm|Wrist|Hand|Index_\d|Middle_\d|Ring_\d|Thumb_\d)_[LR]$/;

interface Cut {
  mesh: Mesh;
  whole: Uint32Array;
  arms: Uint32Array;
}

/**
 * Widok oczami Pixa. Jego model ma jedną siatkę ze szkieletem, więc głowa, tułów i nogi znikają przez
 * pominięcie ich trójkątów, a przedramiona i dłonie zostają prawdziwe i ruszają się jak zawsze.
 */
export class OwnEyes {
  readonly #meshes: readonly AbstractMesh[];
  #cuts: Cut[] | undefined;
  isOn = false;

  constructor(meshes: readonly AbstractMesh[]) {
    this.#meshes = meshes;
  }

  set(isOn: boolean): void {
    if (isOn === this.isOn) {
      return;
    }
    this.isOn = isOn;
    this.#cuts ??= this.#meshes.flatMap((mesh) => (mesh instanceof Mesh ? cutArms(mesh) : []));
    for (const mesh of this.#meshes) {
      // Wymienne części Pixa ze wsi wiszą na kościach bez szkieletu. Zostają tylko ręce.
      if (/^Pix cialo_(glowa|tulow|udo|lydka)/.test(mesh.name)) {
        mesh.setEnabled(!isOn);
      }
    }
    for (const { mesh, whole, arms } of this.#cuts) {
      mesh.setIndices(isOn ? arms : whole);
    }
  }
}

function cutArms(mesh: Mesh): Cut[] {
  const bones = mesh.getVerticesData(VertexBuffer.MatricesIndicesKind);
  const indices = mesh.getIndices();
  if (mesh.skeleton === null || bones === null || indices === null) {
    return [];
  }
  const isArm = mesh.skeleton.bones.map(({ name }) => ARM_BONES.test(name));
  const whole = Uint32Array.from(indices);
  const arms: number[] = [];
  for (let i = 0; i < whole.length; i += 3) {
    const face = [whole[i] ?? 0, whole[i + 1] ?? 0, whole[i + 2] ?? 0];
    if (face.every((vertex) => isArm[bones[vertex * 4] ?? 0] === true)) {
      arms.push(...face);
    }
  }
  return [{ mesh, whole, arms: Uint32Array.from(arms) }];
}
