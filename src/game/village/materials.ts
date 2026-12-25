import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneFragment.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneFragmentDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneVertex.js';
import '@babylonjs/core/Shaders/ShadersInclude/clipPlaneVertexDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/instancesDeclaration.js';
import '@babylonjs/core/Shaders/ShadersInclude/instancesVertex.js';
import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Climate } from './climate.js';
import { bindClimate, CLIMATE_UNIFORMS } from './climateUniforms.js';
import { LEAF_DEPTH_FRAGMENT, LEAF_DEPTH_VERTEX } from './villageShader.js';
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
  /** Meble i rekwizyty. Widać je tylko w odsłoniętym domu, więc nic ich nie wycina. */
  room: Material;
  roomGlass: Material;
  /** Pnie i gałęzie, które kołysze wiatr. */
  tree: Material;
  leaf: Material;
  /** Sama głębia liści, rysowana przed wszystkim innym. */
  leafDepth: Material;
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
  // Nieprzezroczyste siatki idą w kolejności powstania materiałów. Głębia liści jest pierwsza,
  // a ziemia ostatnia, bo prawie wszystko ją zasłania.
  const leafDepth = createLeafDepth(scene, climate, leaves.colour);
  const samplers = { vSolidColour: solid.colour, vSolidRelief: solid.relief };
  const make = (name: string, kind: 'solid' | 'house', flags: string[] = []): Material =>
    plainMaterial(createVillageMaterial(name, scene, climate, { kind, samplers, flags }));
  return {
    leafDepth,
    house: make('domy', 'house', ['V_HOUSE', 'V_WALLS']),
    roof: make('dachy', 'house', ['V_HOUSE', 'V_ROOF']),
    glass: make('szyby', 'house', ['V_GLASS', 'V_WALLS']),
    solid: make('bryły', 'solid'),
    room: make('meble', 'solid', ['V_ROOM']),
    roomGlass: make('gabloty', 'house', ['V_GLASS', 'V_WALLS', 'V_ROOM']),
    tree: make('drzewa', 'solid', ['V_TREE']),
    leaf: plainMaterial(createLeafMaterial(scene, climate, leaves)),
    flora: withoutSilhouette(
      plainMaterial(
        createVillageMaterial('rośliny', scene, climate, { kind: 'flora', samplers: {} }),
      ),
    ),
    terrain: plainMaterial(
      createVillageMaterial('ziemia', scene, climate, {
        kind: 'terrain',
        samplers: { vGroundColour: ground.colour, vGroundRelief: ground.relief },
        flags: quality.detiling ? ['V_DETILING'] : [],
      }),
    ),
  };
}

/**
 * Źdźbła przed postacią zasłaniają ją zwyczajnie, bez świecącego zarysu, który pokazuje ją za
 * domami i drzewami. Zarys omija piksele z wartością 1 w szablonie.
 */
function withoutSilhouette(material: Material): Material {
  material.stencil.enabled = true;
  material.stencil.func = Constants.ALWAYS;
  material.stencil.funcRef = 1;
  material.stencil.opStencilDepthPass = Constants.REPLACE;
  return material;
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

function createLeafDepth(scene: Scene, climate: Climate, colour: Texture): Material {
  const material = new ShaderMaterial(
    'głębia liści',
    scene,
    { vertexSource: LEAF_DEPTH_VERTEX, fragmentSource: LEAF_DEPTH_FRAGMENT },
    {
      attributes: ['position', 'vUv', 'vSway', 'vRound', 'vCluster', 'vAxis'],
      uniforms: ['world', 'viewProjection', 'vSamples', ...CLIMATE_UNIFORMS],
      samplers: ['vLeafColour', 'vGroundMap'],
      // Tylko wtedy, gdy scena jest przycięta, czyli przy zapisie mapy.
      useClipPlane: null,
    },
  );
  material.backFaceCulling = false;
  material.disableColorWrite = true;
  material.setTexture('vLeafColour', colour);
  material.onBindObservable.add(() => {
    const effect = material.getEffect();
    bindClimate(effect, climate);
    effect.setFloat('vSamples', climate.samples);
  });
  return material;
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
  // Głębię zapisał już osobny przebieg, więc światło liczy się tylko dla widocznych liści.
  material.depthFunction = Constants.LEQUAL;
  material.disableDepthWrite = true;
  // Generator cieni pyta materiał, czy i według której tekstury wycinać kształt liści.
  colour.hasAlpha = true;
  material.alphaCutOff = 0.4;
  material.needAlphaTestingForMesh = () => true;
  material.getAlphaTestTexture = () => colour;
  return material;
}
