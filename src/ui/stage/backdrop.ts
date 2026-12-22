import { Constants } from '@babylonjs/core/Engines/constants.js';
import { ShaderMaterial } from '@babylonjs/core/Materials/shaderMaterial.js';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Vector4 } from '@babylonjs/core/Maths/math.vector.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { BACKDROP_FRAGMENT, FLAT_VERTEX, MOST_SPOTS } from './shaders.js';

/** Wysokość ekranu w jednostkach wzorca graficznego. */
export const DESIGN_HEIGHT = 941;
/** Linia, na której deszcz cyfr styka się z posadzką, jako ułamek wysokości ekranu. */
const HORIZON = 0.611;

/** Światło projektora na posadzce, w jednostkach wzorca. */
export interface Spot {
  x: number;
  y: number;
  width: number;
  power: number;
  color: readonly [number, number, number];
}

export interface BackdropState {
  aspect: number;
  time: number;
  /** Deszcz cyfr w menu, siatka cyfr w ekwipunku albo samo ciemne tło. */
  look: 'rain' | 'grid' | 'plain';
  pix: { x: number; foot: number; size: number } | undefined;
  spots: readonly Spot[];
}

/** Tło interfejsu rysowane w jednym przebiegu: cyfry, posadzka i odbicia. */
export class Backdrop {
  readonly #plane: Mesh;
  readonly #material: ShaderMaterial;
  readonly #pix = new Vector4();

  constructor(scene: Scene, mirror: RenderTargetTexture) {
    this.#plane = CreatePlane('UI backdrop', { size: 1 }, scene);
    this.#plane.position.z = -6;
    this.#plane.alwaysSelectAsActiveMesh = true;
    this.#plane.isPickable = false;
    this.#material = new ShaderMaterial(
      'UI backdrop',
      scene,
      { vertexSource: FLAT_VERTEX, fragmentSource: BACKDROP_FRAGMENT },
      {
        attributes: ['position', 'uv'],
        uniforms: [
          'worldViewProjection',
          'aspect',
          'time',
          'horizon',
          'rain',
          'grid',
          'pix',
          'spots',
          'spotColors',
        ],
        samplers: ['glyphs', 'mirror'],
      },
    );
    this.#material.backFaceCulling = false;
    this.#material.setTexture('glyphs', createGlyphs(scene));
    this.#material.setTexture('mirror', mirror);
    this.#material.setFloat('horizon', HORIZON * DESIGN_HEIGHT);
    this.#plane.material = this.#material;
  }

  update({ aspect, time, look, pix, spots }: BackdropState): void {
    this.#plane.scaling.x = aspect;
    const places: number[] = [];
    const colors: number[] = [];
    for (let i = 0; i < MOST_SPOTS; i++) {
      const spot = spots[i];
      places.push(spot?.x ?? 0, spot?.y ?? 0, spot?.width ?? 1, spot?.power ?? 0);
      colors.push(...(spot?.color ?? [0, 0, 0]));
    }
    this.#pix.set(
      (pix?.x ?? 0.5) * aspect * DESIGN_HEIGHT,
      (pix?.foot ?? 0) * DESIGN_HEIGHT,
      (pix?.size ?? 1) * DESIGN_HEIGHT,
      pix === undefined ? 0 : 1,
    );
    this.#material
      .setFloat('aspect', aspect)
      .setFloat('time', time)
      .setFloat('rain', look === 'rain' ? 1 : 0)
      .setFloat('grid', look === 'grid' ? 1 : 0)
      .setVector4('pix', this.#pix)
      .setArray4('spots', places)
      .setArray3('spotColors', colors);
  }
}

/** Zero i jedynka obok siebie, narysowane równą kreską jak na wzorcu. */
function createGlyphs(scene: Scene): DynamicTexture {
  const size = 128;
  const texture = new DynamicTexture(
    'UI glyphs',
    { width: size * 2, height: size },
    scene,
    true,
    Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
  );
  texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  const context = texture.getContext() as CanvasRenderingContext2D;
  context.fillStyle = '#000';
  context.fillRect(0, 0, size * 2, size);
  context.strokeStyle = '#fff';
  context.lineWidth = 19;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.beginPath();
  context.roundRect(35, 18, 58, 92, 26);
  context.stroke();
  context.beginPath();
  context.moveTo(size + 44, 34);
  context.lineTo(size + 68, 18);
  context.lineTo(size + 68, 110);
  context.stroke();
  texture.update(true);
  return texture;
}
