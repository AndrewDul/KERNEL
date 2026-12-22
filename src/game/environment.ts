import { Constants } from '@babylonjs/core/Engines/constants.js';
import { HDRFiltering } from '@babylonjs/core/Materials/Textures/Filtering/hdrFiltering.js';
import { RawCubeTexture } from '@babylonjs/core/Materials/Textures/rawCubeTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { CubeMapToSphericalPolynomialTools } from '@babylonjs/core/Misc/HighDynamicRange/cubemapToSphericalPolynomial.js';
import type { Scene } from '@babylonjs/core/scene.js';

/** Liniowy kolor RGBA. Może być jaśniejszy od 1. */
export type LinearColor = [number, number, number, number];

/** Mała mapa otoczenia HDR do odbić w materiałach PBR, policzona z podanej funkcji koloru. */
export async function createEnvironment(
  scene: Scene,
  colorOf: (direction: Vector3) => LinearColor,
): Promise<RawCubeTexture> {
  const size = 64;
  const face = (toDirection: (s: number, t: number) => Vector3): Float32Array => {
    const data = new Float32Array(size * size * 4);
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        const s = ((column + 0.5) / size) * 2 - 1;
        const t = ((row + 0.5) / size) * 2 - 1;
        data.set(colorOf(toDirection(s, t).normalize()), (row * size + column) * 4);
      }
    }
    return data;
  };
  const right = face((s, t) => new Vector3(1, -t, -s));
  const left = face((s, t) => new Vector3(-1, -t, s));
  const up = face((s, t) => new Vector3(s, 1, t));
  const down = face((s, t) => new Vector3(s, -1, -t));
  const front = face((s, t) => new Vector3(s, -t, 1));
  const back = face((s, t) => new Vector3(-s, -t, -1));

  const format = Constants.TEXTUREFORMAT_RGBA;
  const type = Constants.TEXTURETYPE_FLOAT;
  const texture = new RawCubeTexture(
    scene,
    [right, left, up, down, front, back],
    size,
    format,
    type,
    true,
    false,
    Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
  );
  texture.gammaSpace = false;
  texture.sphericalPolynomial =
    CubeMapToSphericalPolynomialTools.ConvertCubeMapToSphericalPolynomial({
      size,
      right,
      left,
      up,
      down,
      front,
      back,
      format,
      type,
      gammaSpace: false,
    });
  await new HDRFiltering(scene.getEngine()).prefilter(texture);
  return texture;
}
