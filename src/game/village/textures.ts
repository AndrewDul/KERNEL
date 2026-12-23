import { Constants } from '@babylonjs/core/Engines/constants.js';
import { Engine } from '@babylonjs/core/Engines/engine.js';
import '@babylonjs/core/Engines/Extensions/engine.rawTexture.js';
import { RawTexture2DArray } from '@babylonjs/core/Materials/Textures/rawTexture2DArray.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { fetchVillage } from './worldFile.js';

/** Kolejność warstw jest taka sama jak w tools/village/textures.py i mesh.py. */
export const SOLID_LAYERS = [
  'plaster',
  'brick',
  'fieldstone',
  'old_wood',
  'painted_wood',
  'clay',
  'moss',
  'metal',
  'fabric',
  'limestone',
  'rope',
  'oak_bark',
  'birch_bark',
  'pine_bark',
  'rock',
  'end_grain',
  'pcb',
  'parts',
  'printed',
] as const;

export const GROUND_LAYERS = [
  'grass',
  'meadow',
  'path',
  'mud',
  'sand',
  'litter',
  'soil',
  'cobble',
] as const;

export interface LayerTextures {
  colour: RawTexture2DArray;
  relief: RawTexture2DArray;
}

/**
 * Wczytuje warstwy jednego zestawu do dwóch tablic tekstur. Dzięki temu wszystkie budynki,
 * drzewa i przedmioty mają jeden wspólny materiał.
 */
export async function loadLayers(
  scene: Scene,
  set: 'bryly' | 'teren',
  layers: readonly string[],
  size: number,
  onLoaded: () => void,
): Promise<LayerTextures> {
  const colour = createArray(scene, size, layers.length);
  const relief = createArray(scene, size, layers.length);
  await Promise.all([
    fill(scene, colour, set, 'barwa', layers, size, true, onLoaded),
    fill(scene, relief, set, 'relief', layers, size, false, onLoaded),
  ]);
  return { colour, relief };
}

function createArray(scene: Scene, size: number, depth: number): RawTexture2DArray {
  const texture = new RawTexture2DArray(
    null,
    size,
    size,
    depth,
    Constants.TEXTUREFORMAT_RGBA,
    scene,
    false,
    false,
    Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Constants.TEXTURE_WRAP_ADDRESSMODE;
  texture.wrapV = Constants.TEXTURE_WRAP_ADDRESSMODE;
  texture.anisotropicFilteringLevel = 4;
  return texture;
}

/**
 * Wysyła obrazy wprost na kartę. Barwy trafiają do formatu sRGB, więc filtrowanie i mipmapy
 * liczą się na wartościach liniowych.
 */
async function fill(
  scene: Scene,
  texture: RawTexture2DArray,
  set: string,
  map: string,
  layers: readonly string[],
  size: number,
  isColour: boolean,
  onLoaded: () => void,
): Promise<void> {
  const engine = scene.getEngine();
  if (!(engine instanceof Engine)) {
    throw new Error('Tekstury wsi wymagają silnika WebGL2.');
  }
  const internal = texture.getInternalTexture();
  const gl = engine._gl;
  if (internal === null) {
    throw new Error('Karta graficzna nie przyjęła tablicy tekstur.');
  }
  const target = gl.TEXTURE_2D_ARRAY;
  const bind = (): void => {
    engine._bindTextureDirectly(target, internal, true);
    engine._unpackFlipY(false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  };
  const levels = Math.log2(size) + 1;
  const format = isColour ? gl.SRGB8_ALPHA8 : gl.RGBA8;
  bind();
  for (let level = 0; level < levels; level++) {
    const side = size >> level;
    gl.texImage3D(target, level, format, side, side, layers.length, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  engine._bindTextureDirectly(target, null);
  await Promise.all(
    layers.map(async (name, layer) => {
      const bytes = await fetchVillage(`materials/${String(size)}/${set}_${name}_${map}.webp`);
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }), {
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      });
      bind();
      gl.texSubImage3D(target, 0, 0, 0, layer, size, size, 1, gl.RGBA, gl.UNSIGNED_BYTE, image);
      engine._bindTextureDirectly(target, null);
      image.close();
      onLoaded();
    }),
  );
  bind();
  gl.generateMipmap(target);
  engine._bindTextureDirectly(target, null);
  internal.useMipMaps = true;
  texture.updateSamplingMode(Constants.TEXTURE_TRILINEAR_SAMPLINGMODE);
}
