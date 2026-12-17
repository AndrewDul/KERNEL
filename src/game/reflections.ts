import { Constants } from '@babylonjs/core/Engines/constants.js';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import type { Quality } from './quality.js';
import { CHARACTER_GROUP } from './character.js';
import { PLATEAU_HEIGHT } from './world.js';
import { floorHalfDepth, planeOffset, type ViewArea } from './view.js';

/** Środek i zasięg platformy z posadzką na wysokości 2,4 m. */
const PLATEAU = { x: 36.5, z: -37, radius: 30 };

/** Ruchome odbicia mapy i postaci w mokrej posadzce na dwóch poziomach. */
export class Reflections {
  readonly mirrors: readonly [MirrorTexture, MirrorTexture];
  readonly #scene: Scene;
  readonly #every: number;
  readonly #characters: AbstractMesh[] = [];
  readonly #visible: AbstractMesh[] = [];
  #frame = 0;

  constructor(scene: Scene, quality: Quality, mapInView: readonly AbstractMesh[]) {
    this.#scene = scene;
    this.#every = quality.mirrorEvery;
    const create = (height: number): MirrorTexture => {
      const mirror = new MirrorTexture(
        `mirror ${String(height)}`,
        { ratio: quality.mirrorRatio },
        scene,
        true,
        Constants.TEXTURETYPE_HALF_FLOAT,
        Constants.TEXTURE_TRILINEAR_SAMPLINGMODE,
      );
      mirror.mirrorPlane = new Plane(0, -1, 0, height + 0.018);
      mirror.clearColor = new Color4(0.014, 0.02, 0.037, 1);
      mirror.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      mirror.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      mirror.setRenderingAutoClearDepthStencil(CHARACTER_GROUP, false);
      mirror.renderList = [];
      mirror.getCustomRenderList = () => {
        this.#visible.length = 0;
        for (const mesh of mapInView) {
          // Posadzka leży w płaszczyźnie odbicia, więc sama się w niej nie odbija.
          if (mesh.material?.name !== 'Deck' && mesh.material?.name !== 'Service') {
            this.#visible.push(mesh);
          }
        }
        this.#visible.push(...this.#characters);
        return this.#visible;
      };
      return mirror;
    };
    this.mirrors = [create(0), create(PLATEAU_HEIGHT)];
  }

  addCharacter(meshes: readonly AbstractMesh[]): void {
    this.#characters.push(...meshes);
  }

  /** Wybiera odbicia do narysowania w tej klatce. Wywoływać po ustawieniu kamery. */
  update(view: ViewArea, atmosphere: Atmosphere): void {
    const targets = this.#scene.customRenderTargets;
    targets.length = 0;
    if (this.#frame++ % this.#every !== 0) {
      return;
    }
    this.#scene.updateTransformMatrix(true);
    const { right, up } = planeOffset(view, PLATEAU.x, PLATEAU_HEIGHT, PLATEAU.z);
    const plateauVisible =
      Math.abs(right) < view.halfWidth + PLATEAU.radius &&
      Math.abs(up) < floorHalfDepth(view) + PLATEAU.radius;
    for (const index of plateauVisible ? ([0, 1] as const) : ([0] as const)) {
      targets.push(this.mirrors[index]);
      // Punkt posadzki wypada w odbiciu w tym samym miejscu co w kadrze z chwili jego rysowania.
      atmosphere.mirrorMatrices[index].copyFrom(this.#scene.getTransformMatrix());
    }
  }
}
