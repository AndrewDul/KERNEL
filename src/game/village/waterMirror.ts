import { Constants } from '@babylonjs/core/Engines/constants.js';
import { MirrorTexture } from '@babylonjs/core/Materials/Textures/mirrorTexture.js';
import { Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Plane } from '@babylonjs/core/Maths/math.plane.js';
import { Matrix } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { WalkGrid } from '../movement.js';
import { screenToPlane, type ViewArea } from '../view.js';
import { WATER_LEVEL } from './climate.js';

/** Alfa pustego miejsca w odbiciu. Materiały zapisują w alfie głębię, zawsze dużo większą. */
export const MIRROR_EMPTY = -1000;
/** Najwyższe odbijane rzeczy w metrach nad wodą. Drzewa mają do 16 m. */
const MIRROR_HEIGHT = 30;
/** Odbicie rysuje się odwrócone w poziomie, więc woda czyta je tak samo. */
const FLIP = Matrix.Scaling(-1, 1, 1);
/** Co tyle klatek sprawdza się, czy w kadrze jest woda. */
const LOOK_EVERY = 12;
/** Gęstość punktów kadru, w których szuka się wody. */
const LOOK_SIDE = 7;

/**
 * Odbicie drzew, młyna, mostu, pomostu, łódki i bohaterów w wodzie. Rysuje je na małym
 * obrazie z tych samych uproszczonych modeli co cienie i tylko wtedy, gdy widać wodę.
 */
export class WaterMirror {
  readonly texture: MirrorTexture;
  readonly matrix = Matrix.Identity();
  /** Właściciele odświeżają swoje listy w miejscu. */
  readonly sources: (() => readonly AbstractMesh[])[] = [];
  readonly #scene: Scene;
  readonly #grid: WalkGrid;
  readonly #every: number;
  readonly #list: AbstractMesh[] = [];
  #frame = 0;
  #isSeen = false;
  /** Studio graficzne wyłącza odbicia, żeby zmierzyć ich koszt. */
  isOn = true;

  constructor(scene: Scene, grid: WalkGrid, ratio: number, every: number) {
    this.#scene = scene;
    this.#grid = grid;
    this.#every = every;
    this.texture = new MirrorTexture(
      'odbicie wody',
      { ratio },
      scene,
      false,
      Constants.TEXTURETYPE_HALF_FLOAT,
      Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
    );
    this.texture.mirrorPlane = new Plane(0, -1, 0, WATER_LEVEL);
    this.texture.clearColor = new Color4(0, 0, 0, MIRROR_EMPTY);
    this.texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    this.texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    this.#cutAtWater();
    this.texture.renderList = [];
    this.texture.getCustomRenderList = () => {
      this.#list.length = 0;
      for (const read of this.isOn ? this.sources : []) {
        for (const mesh of read()) {
          this.#list.push(mesh);
        }
      }
      return this.#list;
    };
  }

  /**
   * Ucina to, co leży pod wodą, samą bliską płaszczyzną rzutu. Silnik zrobiłby to płaszczyzną
   * tnącą, która zmienia shadery wszystkich materiałów, więc pierwszy widok wody zatrzymywał grę.
   * Kamera odbicia patrzy w górę, dlatego wysokość nad wodą rośnie razem z głębią. Obraz jest
   * też odwrócony w poziomie: trójkąty zachowują wtedy kierunek i wystarczają zwykłe shadery.
   */
  #cutAtWater(): void {
    const scene = this.#scene;
    const inverse = new Matrix();
    const cut = new Matrix();
    this.texture.onBeforeRenderObservable.add(() => {
      scene.clipPlane = null;
      scene._mirroredCameraPosition = null;
      const view = scene.getViewMatrix();
      view.multiplyToRef(scene.getProjectionMatrix(), cut);
      cut.setRowFromFloats(0, -(cut.m[0] ?? 0), cut.m[1] ?? 0, 0, 0);
      cut.setRowFromFloats(1, -(cut.m[4] ?? 0), cut.m[5] ?? 0, 2 / MIRROR_HEIGHT, 0);
      cut.setRowFromFloats(2, -(cut.m[8] ?? 0), cut.m[9] ?? 0, 0, 0);
      const lowest = (-2 * WATER_LEVEL) / MIRROR_HEIGHT - 1;
      cut.setRowFromFloats(3, -(cut.m[12] ?? 0), cut.m[13] ?? 0, lowest, 1);
      view.invertToRef(inverse);
      inverse.multiplyToRef(cut, cut);
      scene.setTransformMatrix(view, cut);
    });
  }

  /** Czy w tej chwili odbicie jest potrzebne. */
  get isSeen(): boolean {
    return this.#isSeen;
  }

  /** Wymiary obrazu odbicia i liczba siatek, do panelu deweloperskiego. */
  get size(): string {
    const { width, height } = this.texture.getSize();
    return `${String(width)}×${String(height)}, siatki ${String(this.#list.length)}`;
  }

  /** Wywoływać po ustawieniu kamery. */
  update(view: ViewArea): void {
    const targets = this.#scene.customRenderTargets;
    // Na liście bywa też lustro z pracowni, więc znika z niej tylko odbicie wody.
    const own = targets.indexOf(this.texture);
    if (own >= 0) {
      targets.splice(own, 1);
    }
    if (this.#frame % LOOK_EVERY === 0) {
      this.#isSeen = this.#hasWater(view);
    }
    if (this.#frame++ % this.#every !== 0 || !this.#isSeen) {
      return;
    }
    this.#scene.updateTransformMatrix(true);
    this.#scene.getTransformMatrix().multiplyToRef(FLIP, this.matrix);
    targets.push(this.texture);
  }

  #hasWater(view: ViewArea): boolean {
    for (let i = 0; i < LOOK_SIDE * LOOK_SIDE; i++) {
      const sx = ((i % LOOK_SIDE) / (LOOK_SIDE - 1)) * 2.2 - 1.1;
      const sy = (Math.floor(i / LOOK_SIDE) / (LOOK_SIDE - 1)) * 2.2 - 1.1;
      const { x, z } = screenToPlane(view, sx, sy, WATER_LEVEL);
      if ((this.#grid.floorHeight(x, z) ?? -1) < WATER_LEVEL) {
        return true;
      }
    }
    return false;
  }
}
