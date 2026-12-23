import { Material } from '@babylonjs/core/Materials/material.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Climate } from './climate.js';
import { VILLAGE_ASSETS } from './worldFile.js';
import type { LayerTextures } from './textures.js';
import { createVillageMaterial } from './villageMaterial.js';
import type { VillageQuality } from './villageQuality.js';

/** Materiały wspólne dla wszystkich modeli wsi. Jeden zestaw oznacza mało zmian stanu GPU. */
export interface VillageMaterials {
  terrain: Material;
  /** Domy: widać też przekroje ścian po odsłonięciu wnętrza. */
  house: Material;
  roof: Material;
  glass: Material;
  solid: Material;
  /** Pnie i gałęzie, które kołysze wiatr. */
  tree: Material;
  leaf: Material;
  /** Trawy, kwiaty i zboża. */
  flora: Material;
}

export function createMaterials(
  scene: Scene,
  climate: Climate,
  quality: VillageQuality,
  solid: LayerTextures,
  ground: LayerTextures,
  leaves: LeafTextures,
): VillageMaterials {
  const samplers = { vSolidColour: solid.colour, vSolidRelief: solid.relief };
  const make = (name: string, kind: 'solid' | 'house', flags: string[] = []): Material =>
    plainMaterial(createVillageMaterial(name, scene, climate, { kind, samplers, flags }));
  return {
    terrain: plainMaterial(
      createVillageMaterial('ziemia', scene, climate, {
        kind: 'terrain',
        samplers: { vGroundColour: ground.colour, vGroundRelief: ground.relief },
        flags: quality.detiling ? ['V_DETILING'] : [],
      }),
    ),
    house: make('domy', 'house', ['V_HOUSE', 'V_WALLS']),
    roof: make('dachy', 'house', ['V_HOUSE', 'V_ROOF']),
    glass: make('szyby', 'house', ['V_GLASS', 'V_WALLS']),
    solid: make('bryły', 'solid'),
    tree: make('drzewa', 'solid', ['V_TREE']),
    leaf: plainMaterial(createLeafMaterial(scene, climate, leaves)),
    flora: plainMaterial(
      createVillageMaterial('rośliny', scene, climate, { kind: 'flora', samplers: {} }),
    ),
  };
}

/** Typy Babylona składają PBRMaterial z domieszek, więc przynależność do Material sprawdza kod. */
function plainMaterial(value: unknown): Material {
  if (!(value instanceof Material)) {
    throw new Error('Oczekiwano materiału Babylona.');
  }
  return value;
}

/** Atlas gałązek z tools/village/leaves.py. */
export interface LeafTextures {
  colour: Texture;
  relief: Texture;
}

export async function loadLeaves(
  scene: Scene,
  size: 4096 | 2048,
  onLoaded: () => void,
): Promise<LeafTextures> {
  const load = (name: string): Promise<Texture> =>
    new Promise((resolve, reject) => {
      const url = `${VILLAGE_ASSETS}materials/liscie/${name}_${String(size)}.webp`;
      const texture = new Texture(url, scene, {
        invertY: false,
        samplingMode: Texture.TRILINEAR_SAMPLINGMODE,
        onLoad: () => {
          onLoaded();
          resolve(texture);
        },
        onError: () => {
          reject(new Error(`Nie udało się wczytać ${url}.`));
        },
      });
      texture.wrapU = Texture.CLAMP_ADDRESSMODE;
      texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 4;
    });
  const [colour, relief] = await Promise.all([load('kolor'), load('relief')]);
  return { colour, relief };
}

function createLeafMaterial(
  scene: Scene,
  climate: Climate,
  { colour, relief }: LeafTextures,
): PBRMaterial {
  const material = createVillageMaterial('liście', scene, climate, {
    kind: 'leaf',
    samplers: { vLeafColour: colour, vLeafRelief: relief },
  });
  // Generator cieni pyta materiał, czy i według której tekstury wycinać kształt liści.
  colour.hasAlpha = true;
  material.alphaCutOff = 0.4;
  material.needAlphaTestingForMesh = () => true;
  material.getAlphaTestTexture = () => colour;
  return material;
}
