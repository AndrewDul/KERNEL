import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { downloadModels, parseModel, type ModelFile } from './files.js';
import { coloursOnly, shapeOnly } from './glb.js';
import { batchLinks } from './glbBatch.js';
import type { WorkstationModels } from './home/workstation.js';
import { MODEL_FILES } from './models.js';
import type { CatId } from './population.config.js';
import type { PopulationModels } from './population.js';
import type { Quality } from './quality.js';
import { parseTheBin, theBinFiles, type TheBinModels } from './theBinModels.js';

export interface GameModels {
  map: AssetContainer;
  /** Macierze kopii powtarzanych elementów mapy według nazwy węzła. */
  mapCopies: ReadonlyMap<string, Float32Array>;
  collision: AssetContainer;
  pix: AssetContainer;
  population: PopulationModels;
  container: AssetContainer;
  restoreModule: AssetContainer;
  workstation: WorkstationModels;
  /** Meble i przedmioty domu Móla w jednym pliku. */
  home: AssetContainer;
  /** Sterty i urządzenia The Bin. */
  theBin: TheBinModels;
}

/** Pobiera i przygotowuje wszystkie modele dla wybranej jakości. Każdy plik tylko raz. */
export async function loadGameModels(
  scene: Scene,
  quality: Quality,
  onProgress: (fraction: number) => void,
): Promise<GameModels> {
  const { medusa, cats, guardian } = MODEL_FILES[quality.name];
  const colourFiles = Object.entries(cats.colours) as [CatId, ModelFile][];
  const names = new Set<ModelFile>([
    quality.map,
    'The_Bin_Collision.glb',
    'Pix.glb',
    'Mol.glb',
    ...cats.shapes.flat(),
    ...colourFiles.map(([, file]) => file),
    guardian,
    'Restore_Container.glb',
    'Restore_Module.glb',
    'MH_Desk.glb',
    'MH_Chair.glb',
    'MH_Computer.glb',
    'MH_Lamp.glb',
    'MH_Mug.glb',
    quality.home,
    ...medusa,
    ...theBinFiles(quality),
  ]);
  const files = await downloadModels([...names], onProgress);
  const downloaded = new Map([...names].map((name, index) => [name, files[index]]));
  const bytesOf = (name: ModelFile): ArrayBuffer => {
    const bytes = downloaded.get(name);
    if (bytes === undefined) {
      throw new Error(`Brakuje modelu ${name}.`);
    }
    return bytes;
  };
  const parse = (name: ModelFile): Promise<AssetContainer> =>
    parseModel(new Uint8Array(bytesOf(name)), scene);

  const { bytes, copies } = batchLinks(bytesOf(quality.map));
  const [map, collision, pix, mol, guardianModel, container, restoreModule, medusas] =
    await Promise.all([
      parseModel(bytes, scene),
      parse('The_Bin_Collision.glb'),
      parse('Pix.glb'),
      parse('Mol.glb'),
      parse(guardian),
      parse('Restore_Container.glb'),
      parse('Restore_Module.glb'),
      Promise.all(medusa.map(parse)),
    ]);
  const [desk, chair, computer, lamp, mug, home, theBin] = await Promise.all([
    parse('MH_Desk.glb'),
    parse('MH_Chair.glb'),
    parse('MH_Computer.glb'),
    parse('MH_Lamp.glb'),
    parse('MH_Mug.glb'),
    parse(quality.home),
    parseTheBin(scene, quality, bytesOf),
  ]);
  const parseShape = (name: ModelFile): Promise<AssetContainer> =>
    parseModel(shapeOnly(bytesOf(name)), scene);
  const [[first, ...simpler], patched] = cats.shapes;
  const [base, shapes, patchedShapes, colours] = await Promise.all([
    parse(first),
    Promise.all(simpler.map(parseShape)),
    Promise.all(patched.map(parseShape)),
    Promise.all(
      colourFiles.map(
        async ([id, name]) =>
          [id, await parseModel(coloursOnly(bytesOf(name)), scene)] as const,
      ),
    ),
  ]);
  return {
    map,
    mapCopies: copies,
    collision,
    pix,
    population: {
      mol,
      guardian: guardianModel,
      medusa: medusas,
      cats: { shapes: [base, ...shapes], patchedShapes, colours: new Map(colours) },
    },
    container,
    restoreModule,
    workstation: { desk, chair, computer, lamp, mug },
    home,
    theBin,
  };
}
