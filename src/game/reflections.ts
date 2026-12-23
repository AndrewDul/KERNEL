import { Constants } from '@babylonjs/core/Engines/constants.js';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Atmosphere } from './atmosphere.js';
import type { Quality } from './quality.js';
import { CHARACTER_GROUP } from './character.js';
import { EMPTY_DEPTH, ReflectionBase } from './reflectionBase.js';
import { PLATEAU_HEIGHT } from './world.js';
import { floorHalfDepth, isNearFrame, planeOffset, type ViewArea } from './view.js';

/** Środek i zasięg platformy z posadzką na wysokości 2,4 m. */
const PLATEAU = { x: 36.5, z: -37, radius: 30 };
/** Odbicie przedmiotu o wysokości h wypada najwyżej 1,42 h od niego. Najwyższe ściany mają 13 m. */
const REFLECTION_SHIFT = 16;

/** To samo dla postaci. MEDUSY latają najwyżej, a czubek ich kopuły jest 6 m nad posadzką. */
const CHARACTER_SHIFT = 9;
/** Kończyny wystają poza kulę zmierzoną w spoczynku. */
const CHARACTER_MARGIN = 2;

/** Odległość brzegu siatki od środka platformy. */
function plateauDistance(mesh: AbstractMesh): number {
  const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
  return Math.hypot(centerWorld.x - PLATEAU.x, centerWorld.z - PLATEAU.z) - radiusWorld;
}

/** Jeden poziom posadzki: odbicie samej mapy i gotowy obraz, w którym są też postacie. */
interface Level {
  map: MirrorTexture;
  mirror: MirrorTexture;
  base: ReflectionBase;
}

/**
 * Ruchome odbicia mapy i postaci w mokrej posadzce na dwóch poziomach. Mapa jest droga i stoi,
 * więc odświeża się co kilka klatek. Postacie rysują się na niej w każdej klatce, bo inaczej
 * ich odbicia skakałyby za nimi.
 */
export class Reflections {
  readonly mirrors: readonly [MirrorTexture, MirrorTexture];
  readonly #levels: readonly [Level, Level];
  readonly #scene: Scene;
  readonly #every: number;
  readonly #map: (readonly AbstractMesh[])[] = [];
  readonly #characters: AbstractMesh[] = [];
  readonly #visible: AbstractMesh[] = [];
  #frame = 0;
  #turn = 0;
  #hasPlateau = false;
  #view: ViewArea | undefined;
  /** Odświeża mapę w dwóch odbiciach na przemian zamiast razem, więc klatki trwają równo. */
  isLight = false;

  constructor(scene: Scene, quality: Quality) {
    this.#scene = scene;
    this.#every = quality.mirrorEvery;
    const create = (name: string, height: number, hasMipmaps: boolean): MirrorTexture => {
      const mirror = new MirrorTexture(
        `${name} ${String(height)}`,
        { ratio: quality.mirrorRatio },
        scene,
        hasMipmaps,
        Constants.TEXTURETYPE_HALF_FLOAT,
        hasMipmaps
          ? Constants.TEXTURE_TRILINEAR_SAMPLINGMODE
          : Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
      );
      mirror.mirrorPlane = new Plane(0, -1, 0, height + 0.018);
      mirror.clearColor = new Color4(0.014, 0.02, 0.037, EMPTY_DEPTH);
      mirror.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      mirror.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
      mirror.setRenderingAutoClearDepthStencil(CHARACTER_GROUP, false);
      mirror.renderList = [];
      return mirror;
    };
    const createLevel = (
      height: number,
      isUseful: (mesh: AbstractMesh, shift: number) => boolean,
    ): Level => {
      const map = create('map mirror', height, false);
      map.getCustomRenderList = () => {
        this.#visible.length = 0;
        for (const mesh of this.#map.flat()) {
          // Posadzka leży w płaszczyźnie odbicia, więc sama się w niej nie odbija.
          const name = mesh.material?.name;
          if (name !== 'Deck' && name !== 'Service' && isUseful(mesh, REFLECTION_SHIFT)) {
            this.#visible.push(mesh);
          }
        }
        return this.#visible;
      };
      const mirror = create('mirror', height, true);
      const base = new ReflectionBase(scene, map, height);
      mirror.getCustomRenderList = () => {
        this.#visible.length = 0;
        this.#visible.push(base.mesh);
        for (const mesh of this.#characters) {
          if (mesh.isEnabled() && isUseful(mesh, CHARACTER_SHIFT) && this.#isNear(mesh)) {
            this.#visible.push(mesh);
          }
        }
        return this.#visible;
      };
      return { map, mirror, base };
    };
    this.#levels = [
      createLevel(0, () => true),
      createLevel(
        PLATEAU_HEIGHT,
        (mesh, shift) => plateauDistance(mesh) < PLATEAU.radius + shift,
      ),
    ];
    this.mirrors = [this.#levels[0].mirror, this.#levels[1].mirror];
  }

  /** Dodaje listę nieruchomych siatek w kadrze. Jej właściciel odświeża ją w miejscu. */
  addMap(meshes: readonly AbstractMesh[]): void {
    this.#map.push(meshes);
  }

  addCharacter(meshes: readonly AbstractMesh[]): void {
    this.#characters.push(...meshes);
  }

  /** Postać poza kadrem i jego odbiciem nie musi się rysować. */
  #isNear(mesh: AbstractMesh): boolean {
    const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
    return (
      this.#view === undefined ||
      isNearFrame(this.#view, centerWorld, radiusWorld + CHARACTER_MARGIN)
    );
  }

  /** Wybiera odbicia do narysowania w tej klatce. Wywoływać po ustawieniu kamery. */
  update(view: ViewArea, atmosphere: Atmosphere): void {
    const targets = this.#scene.customRenderTargets;
    const camera = this.#scene.activeCamera;
    targets.length = 0;
    this.#view = view;
    if (camera === null) {
      return;
    }
    this.#scene.updateTransformMatrix(true);
    const transform = this.#scene.getTransformMatrix();
    const { right, up } = planeOffset(view, PLATEAU.x, PLATEAU_HEIGHT, PLATEAU.z);
    const hasPlateau =
      Math.abs(right) < view.halfWidth + PLATEAU.radius &&
      Math.abs(up) < floorHalfDepth(view) + PLATEAU.radius;
    const isTurn = this.#frame++ % this.#every === 0;
    const turn = isTurn ? this.#turn++ : 0;
    const range = {
      eye: Vector3.Distance(camera.globalPosition, new Vector3(view.x, view.y, view.z)),
      near: camera.minZ,
      far: camera.maxZ,
    };
    for (const index of hasPlateau ? ([0, 1] as const) : ([0] as const)) {
      const { map, mirror, base } = this.#levels[index];
      // Platforma, która dopiero wchodzi w kadr, nie ma jeszcze aktualnego obrazu mapy.
      const isNew = index === 1 && !this.#hasPlateau;
      if (isNew || (isTurn && !(this.isLight && hasPlateau && turn % 2 !== index))) {
        targets.push(map);
        base.remember(view, transform);
      }
      base.align(view, transform, range);
      targets.push(mirror);
      atmosphere.mirrorMatrices[index].copyFrom(transform);
    }
    this.#hasPlateau = hasPlateau;
  }
}
