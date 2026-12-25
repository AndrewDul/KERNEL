import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { downloadModels, parseModel, parsePix, type ModelFile } from './files.js';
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
  pix: AssetContainer;
  population: PopulationModels;
  container: AssetContainer;
  restoreModule: AssetContainer;
  workstation: WorkstationModels;
  /** Meble i przedmioty domu Patcha w jednym pliku. */
  /** Meble Patcha i jego rośliny. */
  home: readonly AssetContainer[];
  /** Sterty i urządzenia The Bin. */
  theBin: TheBinModels;
}

export interface LoadingModels {
  /** Kolizje są małe i przychodzą pierwsze, więc siatka ruchu liczy się podczas pobierania. */
  collision: Promise<AssetContainer>;
  all: Promise<GameModels>;
}

/**
 * Pobiera i przygotowuje wszystkie modele dla wybranej jakości. Każdy plik tylko raz i od razu
 * po pobraniu, bez czekania na pozostałe.
 */
export function loadGameModels(
  scene: Scene,
  quality: Quality,
  onProgress: (fraction: number) => void,
): LoadingModels {
  const { medusa, cats, guardian } = MODEL_FILES[quality.name];
  const colourFiles = Object.entries(cats.colours) as [CatId, ModelFile][];
  const bytesOf = downloadModels(
    [
      'The_Bin_Collision.glb',
      quality.map,
      quality.pix,
      quality.mol,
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
      quality.plants,
      ...medusa,
      ...theBinFiles(quality),
    ],
    onProgress,
  );
  const parse = async (name: ModelFile): Promise<AssetContainer> =>
    parseModel(new Uint8Array(await bytesOf(name)), scene);
  const parseMap = async (): Promise<Pick<GameModels, 'map' | 'mapCopies'>> => {
    const { bytes, copies } = batchLinks(await bytesOf(quality.map));
    return { map: await parseModel(bytes, scene), mapCopies: copies };
  };
  const parseCats = async (): Promise<PopulationModels['cats']> => {
    const parseShape = async (name: ModelFile): Promise<AssetContainer> =>
      parseModel(shapeOnly(await bytesOf(name)), scene);
    const [[first, ...simpler], patched] = cats.shapes;
    const [base, shapes, patchedShapes, colours] = await Promise.all([
      parse(first),
      Promise.all(simpler.map(parseShape)),
      Promise.all(patched.map(parseShape)),
      Promise.all(
        colourFiles.map(
          async ([id, name]) =>
            [id, await parseModel(coloursOnly(await bytesOf(name)), scene)] as const,
        ),
      ),
    ]);
    return { shapes: [base, ...shapes], patchedShapes, colours: new Map(colours) };
  };
  const parseAll = async (): Promise<GameModels> => {
    const [map, pix, mol, guardianModel, container, restoreModule, medusas, catModels] =
      await Promise.all([
        parseMap(),
        bytesOf(quality.pix).then((bytes) => parsePix(bytes, scene)),
        parse(quality.mol),
        parse(guardian),
        parse('Restore_Container.glb'),
        parse('Restore_Module.glb'),
        Promise.all(medusa.map(parse)),
        parseCats(),
      ]);
    const [desk, chair, computer, lamp, mug, home, theBin] = await Promise.all([
      parse('MH_Desk.glb'),
      parse('MH_Chair.glb'),
      parse('MH_Computer.glb'),
      parse('MH_Lamp.glb'),
      parse('MH_Mug.glb'),
      Promise.all([parse(quality.home), parse(quality.plants)]),
      parseTheBin(scene, quality, bytesOf),
    ]);
    return {
      ...map,
      pix,
      population: {
        mol,
        guardian: guardianModel,
        medusa: medusas,
        cats: catModels,
      },
      container,
      restoreModule,
      workstation: { desk, chair, computer, lamp, mug },
      home,
      theBin,
    };
  };
  const collision = parse('The_Bin_Collision.glb');
  const all = parseAll();
  // Oba wyniki odbiera createGame, ale dopiero po kolei.
  all.catch(() => undefined);
  return { collision, all };
}
