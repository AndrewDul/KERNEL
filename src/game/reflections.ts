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
/** Odbicie przedmiotu o wysokości h wypada najwyżej 1,42 h od niego. Najwyższe ściany mają 13 m. */
const REFLECTION_SHIFT = 16;

/** Czy odbicie siatki może wypaść na platformie. */
function touchesPlateau(mesh: AbstractMesh): boolean {
  const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
  return (
    Math.hypot(centerWorld.x - PLATEAU.x, centerWorld.z - PLATEAU.z) <
    PLATEAU.radius + REFLECTION_SHIFT + radiusWorld
  );
}

/** Ruchome odbicia mapy i postaci w mokrej posadzce na dwóch poziomach. */
export class Reflections {
  readonly mirrors: readonly [MirrorTexture, MirrorTexture];
  readonly #scene: Scene;
  readonly #every: number;
  readonly #map: (readonly AbstractMesh[])[] = [];
  readonly #characters: AbstractMesh[] = [];
  readonly #visible: AbstractMesh[] = [];
  #frame = 0;
  #turn = 0;
  /** Rysuje dwa odbicia na przemian zamiast razem, więc klatki trwają równo. */
  isLight = false;

  constructor(scene: Scene, quality: Quality) {
    this.#scene = scene;
    this.#every = quality.mirrorEvery;
    const create = (
      height: number,
      isUseful: (mesh: AbstractMesh) => boolean,
    ): MirrorTexture => {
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
        for (const meshes of this.#map) {
          for (const mesh of meshes) {
            // Posadzka leży w płaszczyźnie odbicia, więc sama się w niej nie odbija.
            const name = mesh.material?.name;
            if (name !== 'Deck' && name !== 'Service' && isUseful(mesh)) {
              this.#visible.push(mesh);
            }
          }
        }
        for (const mesh of this.#characters) {
          if (mesh.isEnabled() && isUseful(mesh)) {
            this.#visible.push(mesh);
          }
        }
        return this.#visible;
      };
      return mirror;
    };
    this.mirrors = [create(0, () => true), create(PLATEAU_HEIGHT, touchesPlateau)];
  }

  /** Dodaje listę nieruchomych siatek w kadrze. Jej właściciel odświeża ją w miejscu. */
  addMap(meshes: readonly AbstractMesh[]): void {
    this.#map.push(meshes);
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
    const visible = plateauVisible ? ([0, 1] as const) : ([0] as const);
    const turn = this.#turn++;
    for (const index of visible) {
      if (this.isLight && turn % 2 !== index) {
        continue;
      }
      targets.push(this.mirrors[index]);
      // Punkt posadzki wypada w odbiciu w tym samym miejscu co w kadrze z chwili jego rysowania.
      atmosphere.mirrorMatrices[index].copyFrom(this.#scene.getTransformMatrix());
    }
  }
}
