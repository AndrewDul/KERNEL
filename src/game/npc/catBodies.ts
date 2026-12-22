import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips, type ClipLibrary } from '../animation/clips.js';
import { prepareMaterial, type AtmosphereSource } from '../models.js';
import type { CatId } from '../population.config.js';
import { createSharedBody } from '../sharedBody.js';

export interface CatModels {
  /** Kształty od najdokładniejszego. Pierwszy ma też ruchy i pełne materiały CAT_02. */
  shapes: readonly [AssetContainer, ...AssetContainer[]];
  /** Te same kształty z innym ułożeniem łat na pancerzu. */
  patchedShapes: readonly AssetContainer[];
  /** Barwy pozostałych kotów. */
  colours: ReadonlyMap<CatId, AssetContainer>;
}

/** Koty z drugim ułożeniem łat. Ze złym kształtem pancerz dostałby kolory z innych miejsc. */
export const PATCHED_CATS: ReadonlySet<CatId> = new Set<CatId>(['CAT_04', 'CAT_05']);

/** Tekstury wspólne dla wszystkich kotów oraz te, które nadają każdemu własny wygląd. */
const SHARED_TEXTURES = ['bumpTexture', 'metallicTexture', 'ambientTexture'] as const;
const OWN_TEXTURES = ['albedoTexture', 'emissiveTexture'] as const;

/**
 * Tworzy ciała kotów. Wszystkie mają ten sam kształt, więc geometria, ruchy i tekstury
 * powierzchni są w pamięci raz, a każdy kot ma własny szkielet, kolory i świecenie.
 */
export class CatBodies {
  readonly clips: ClipLibrary;
  readonly #models: CatModels;
  readonly #atmosphere: AtmosphereSource;

  /** `nestClips` to ruchy w legowisku z pliku mebli, zrobione na ten sam szkielet. */
  constructor(
    models: CatModels,
    scene: Scene,
    atmosphere: AtmosphereSource,
    nestClips: ClipLibrary,
  ) {
    this.#models = models;
    this.#atmosphere = atmosphere;
    this.clips = new Map([...takeClips(models.shapes[0]), ...nestClips]);
    for (const { textures } of [models.shapes[0], ...models.colours.values()]) {
      for (const texture of textures) {
        scene.addTexture(texture);
      }
    }
  }

  /** Dodaje ciało do węzła i zwraca siatki wariantów LOD od najdokładniejszego. */
  create(id: CatId, node: TransformNode): AbstractMesh[][] {
    const { shapes, patchedShapes } = this.#models;
    const materials = this.#createMaterials(id);
    const levels = createSharedBody(PATCHED_CATS.has(id) ? patchedShapes : shapes, node);
    for (const mesh of levels.flat()) {
      const material = materials.get(mesh.material?.name ?? '');
      if (material === undefined) {
        throw new Error(`Kot ${id} nie ma materiału ${mesh.material?.name ?? ''}.`);
      }
      // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      mesh.material = material;
    }
    return levels;
  }

  #createMaterials(id: CatId): Map<string, PBRMaterial> {
    const colours = this.#models.colours.get(id);
    if (colours === undefined && id !== 'CAT_02') {
      throw new Error(`Brakuje barw kota ${id}.`);
    }
    const materials = new Map<string, PBRMaterial>();
    const base = this.#models.shapes[0];
    for (const source of base.materials) {
      if (!(source instanceof PBRMaterial)) {
        continue;
      }
      const look = (colours ?? base).materials.find(({ name }) => name === source.name);
      if (!(look instanceof PBRMaterial)) {
        throw new Error(`Materiał ${source.name} kota ${id} nie jest typu PBR.`);
      }
      const material = cloneWithoutTextures(source, `${id} ${source.name}`);
      for (const slot of SHARED_TEXTURES) {
        material[slot] = source[slot];
      }
      for (const slot of OWN_TEXTURES) {
        material[slot] = look[slot];
      }
      material.albedoColor = look.albedoColor.clone();
      material.emissiveColor = look.emissiveColor.clone();
      material.emissiveIntensity = look.emissiveIntensity;
      prepareMaterial(material, this.#atmosphere);
      materials.set(source.name, material);
    }
    return materials;
  }
}

/** Zwykłe klonowanie powiela tekstury w pamięci karty graficznej, dlatego są na chwilę odpięte. */
function cloneWithoutTextures(source: PBRMaterial, name: string): PBRMaterial {
  const slots = [...SHARED_TEXTURES, ...OWN_TEXTURES];
  const textures = slots.map((slot) => source[slot]);
  for (const slot of slots) {
    source[slot] = null;
  }
  const copy = source.clone(name);
  for (const [index, slot] of slots.entries()) {
    source[slot] = textures[index] ?? null;
  }
  return copy;
}
