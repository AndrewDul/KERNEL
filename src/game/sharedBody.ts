import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import { drawableMeshes } from './models.js';

/** Powrót do prostszego wariantu wymaga wyraźnie mniejszego obrazu, więc nic nie miga. */
const HYSTERESIS = 0.85;

/**
 * Tworzy na węźle ciało jednej postaci z wczytanych raz plików: siatki wszystkich wariantów
 * LOD na jednym, osobnym szkielecie. Geometria jest wspólna, a kości wariantów muszą być takie
 * same. Szkielet pochodzi z pierwszego pliku, a wynik ma tę samą kolejność co `files`.
 */
export function createSharedBody(
  files: readonly AssetContainer[],
  node: TransformNode,
): AbstractMesh[][] {
  const [base] = files;
  if (base === undefined) {
    throw new Error('Postać nie ma żadnego kształtu.');
  }
  const body = base.instantiateModelsToScene((name) => name, false, {
    doNotInstantiate: true,
  });
  for (const root of body.rootNodes) {
    root.parent = node;
  }
  const own = drawableMeshes(body.rootNodes.flatMap((root) => root.getChildMeshes()));
  const skeleton = body.skeletons[0] ?? null;
  return files.map((file) => {
    if (file === base) {
      return own;
    }
    const copies: AbstractMesh[] = [];
    for (const mesh of file.meshes) {
      if (mesh instanceof Mesh && mesh.getTotalVertices() > 0) {
        const copy = mesh.clone(mesh.name, own[0]?.parent ?? node);
        copy.skeleton = skeleton;
        copies.push(copy);
      }
    }
    return drawableMeshes(copies);
  });
}

/** Pokazuje jeden wariant modelu zależnie od wielkości postaci na ekranie. */
export class LodSwitch {
  readonly #levels: readonly (readonly AbstractMesh[])[];
  readonly #limits: readonly number[];
  #level = -1;

  /**
   * `levels` to siatki od najdokładniejszych, a `limits` najmniejsze wielkości w pikselach dla
   * wszystkich wariantów oprócz ostatniego. Na telefonie brakuje najdokładniejszych wariantów,
   * dlatego progi liczy się od końca.
   */
  constructor(levels: readonly (readonly AbstractMesh[])[], limits: readonly number[]) {
    this.#levels = levels;
    this.#limits = levels.length > 1 ? limits.slice(1 - levels.length) : [];
    // Model, który od początku jest poza kadrem, też ma się nie rysować.
    for (const mesh of levels.flat()) {
      mesh.setEnabled(false);
    }
  }

  get level(): number {
    return this.#level;
  }

  /** Bez wielkości (undefined) żaden wariant się nie rysuje, bo model jest poza kadrem. */
  update(pixels: number | undefined): void {
    if (pixels === undefined) {
      this.#show(-1);
      return;
    }
    let wanted = this.#limits.findIndex((limit, index) => {
      const isCurrent = this.#level >= 0 && this.#level <= index;
      return pixels >= (isCurrent ? limit * HYSTERESIS : limit);
    });
    if (wanted < 0) {
      wanted = this.#levels.length - 1;
    }
    this.#show(wanted);
  }

  #show(wanted: number): void {
    if (wanted === this.#level) {
      return;
    }
    this.#level = wanted;
    for (const [index, meshes] of this.#levels.entries()) {
      for (const mesh of meshes) {
        mesh.setEnabled(index === wanted);
      }
    }
  }
}
