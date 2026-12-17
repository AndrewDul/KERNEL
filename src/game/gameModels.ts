import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { downloadModels, parseModel } from './files.js';
import { batchLinks } from './glbBatch.js';
import { MODEL_FILES } from './models.js';
import type { PopulationModels } from './population.js';
import type { Quality } from './quality.js';

export interface GameModels {
  map: AssetContainer;
  /** Macierze kopii powtarzanych elementów mapy według nazwy węzła. */
  mapCopies: ReadonlyMap<string, Float32Array>;
  collision: AssetContainer;
  pix: AssetContainer;
  population: PopulationModels;
  container: AssetContainer;
  restoreModule: AssetContainer;
}

/** Pobiera i przygotowuje wszystkie modele dla wybranej jakości. Każdy plik tylko raz. */
export async function loadGameModels(
  scene: Scene,
  quality: Quality,
  onProgress: (fraction: number) => void,
): Promise<GameModels> {
  const { medusa, cat, guardian } = MODEL_FILES[quality.name];
  const names = [
    quality.map,
    'The_Bin_Collision.glb',
    'Pix.glb',
    'Mol.glb',
    cat,
    guardian,
    'Restore_Container.glb',
    'Restore_Module.glb',
    ...medusa,
  ] as const;
  const [mapFile, ...files] = await downloadModels(names, onProgress);
  const { bytes, copies } = batchLinks(mapFile ?? new ArrayBuffer(0));
  const parsed = await Promise.all(
    [bytes, ...files.map((file) => new Uint8Array(file))].map((file) =>
      parseModel(file, scene),
    ),
  );
  const take = (index: number): AssetContainer => {
    const model = parsed[index];
    if (model === undefined) {
      throw new Error(`Brakuje modelu ${names[index] ?? ''}.`);
    }
    return model;
  };
  return {
    map: take(0),
    mapCopies: copies,
    collision: take(1),
    pix: take(2),
    population: { mol: take(3), cat: take(4), guardian: take(5), medusa: parsed.slice(8) },
    container: take(6),
    restoreModule: take(7),
  };
}
