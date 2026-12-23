import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Color3, Color4 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { createEnvironment, type LinearColor } from '../environment.js';
import type { ImageLook } from '../postprocess.js';
import type { Quality } from '../quality.js';
import { floorHalfDepth, type ViewArea } from '../view.js';
import { SUN_DIRECTION } from './climate.js';
import type { VillageQuality } from './villageQuality.js';

/** Lipcowe popołudnie: ciepłe słońce, naturalne barwy i delikatna poświata. */
export const DAY_LOOK: ImageLook = {
  clearColor: new Color4(0.36, 0.52, 0.62, 1),
  exposure: 1.2,
  contrast: 1.16,
  bloom: { threshold: 1.05, weight: 0.16 },
  vignette: 0.45,
  saturation: 14,
  shadows: { hue: 215, density: 12 },
  highlights: { hue: 42, density: 14 },
};

const SHADOW_DISTANCE = 70;
const SHADOW_AREAS = [8, 12, 18, 26, 38, 52] as const;
/** Drzewa mają do 14 m, więc rzucają cień spoza kadru. */
const SHADOW_MARGIN = 7;

/** Słońce z miękkimi cieniami i światło błękitnego nieba. Niezależne od świateł The Bin. */
export class DayLight {
  /** Siatki rzucające cień. Właściciele odświeżają swoje listy w miejscu. */
  readonly casters: (() => readonly AbstractMesh[])[] = [];
  readonly #sun: DirectionalLight;
  readonly #shadows: ShadowGenerator;
  readonly #list: AbstractMesh[] = [];
  readonly #right: Vector3;
  readonly #up: Vector3;
  readonly #size: number;
  readonly #every: number;
  #frame = 0;

  private constructor(scene: Scene, quality: Quality, village: VillageQuality) {
    this.#size = village.shadowSize;
    this.#every = quality.shadowEvery;
    const sky = new HemisphericLight('niebo', new Vector3(-0.2, 1, 0.2), scene);
    sky.intensity = 0.55;
    sky.diffuse = new Color3(0.84, 0.9, 1);
    sky.groundColor = new Color3(0.62, 0.54, 0.34);
    sky.specular = Color3.Black();

    const direction = Vector3.FromArray(SUN_DIRECTION).normalize();
    this.#sun = new DirectionalLight('słońce', direction, scene);
    this.#sun.diffuse = new Color3(1, 0.88, 0.67);
    this.#sun.intensity = 4.4;
    this.#sun.autoUpdateExtends = false;
    this.#sun.autoCalcShadowZBounds = false;
    this.#sun.shadowMinZ = 1;
    this.#sun.shadowMaxZ = SHADOW_DISTANCE * 2;
    this.#right = Vector3.Cross(Vector3.Up(), direction).normalize();
    this.#up = Vector3.Cross(direction, this.#right).normalize();

    this.#shadows = new ShadowGenerator(village.shadowSize, this.#sun);
    this.#shadows.usePercentageCloserFiltering = true;
    this.#shadows.filteringQuality =
      quality.name === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
    this.#shadows.bias = 0.0009;
    this.#shadows.normalBias = 0.018;
    const map = this.#shadows.getShadowMap();
    if (map !== null) {
      // Materiały włączają cienie dopiero wtedy, gdy ta lista nie jest pusta.
      map.renderList = [new Mesh('cienie', scene)];
      map.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      map.getCustomRenderList = () => {
        this.#list.length = 0;
        for (const read of this.casters) {
          this.#list.push(...read());
        }
        return this.#list;
      };
    }
  }

  static async create(
    scene: Scene,
    quality: Quality,
    village: VillageQuality,
  ): Promise<DayLight> {
    const light = new DayLight(scene, quality, village);
    scene.environmentTexture = await createEnvironment(scene, dayColor);
    scene.environmentIntensity = 0.85;
    return light;
  }

  update(view: ViewArea): void {
    if (this.#frame++ % this.#every === this.#every - 1 || this.#frame <= 2) {
      this.#follow(view);
      this.#shadows.getShadowMap()?.resetRefreshCounter();
    }
  }

  #follow(view: ViewArea): void {
    const needed = Math.hypot(view.halfWidth, floorHalfDepth(view)) * 0.8 + SHADOW_MARGIN;
    const half = SHADOW_AREAS.find((area) => area >= needed) ?? SHADOW_AREAS[5];
    this.#sun.orthoLeft = -half;
    this.#sun.orthoRight = half;
    this.#sun.orthoBottom = -half;
    this.#sun.orthoTop = half;
    // Przesuwanie o całe teksele mapy cienia zapobiega migotaniu krawędzi.
    const texel = (half * 2) / this.#size;
    const center = new Vector3(view.x, view.y, view.z);
    for (const axis of [this.#right, this.#up]) {
      const along = Vector3.Dot(center, axis);
      center.addInPlace(axis.scale(Math.round(along / texel) * texel - along));
    }
    this.#sun.position = center.subtract(this.#sun.direction.scale(SHADOW_DISTANCE));
  }
}

const TO_SUN = Vector3.FromArray(SUN_DIRECTION).normalize().scale(-1);

/** Niebo do odbić i światła rozproszonego: błękit, jasny horyzont, obłoki i zieleń łąk. */
function dayColor(direction: Vector3): LinearColor {
  const { x, y, z } = direction;
  if (y < 0) {
    const share = Math.min(1, -y * 3);
    return [0.42 - 0.25 * share, 0.5 - 0.27 * share, 0.44 - 0.33 * share, 1];
  }
  const high = Math.sqrt(y);
  const cloud =
    Math.max(0, Math.sin(x * 5.1 + z * 2.3) * Math.sin(z * 4.3 - x * 1.7 + y * 6) - 0.25) * 0.8;
  const sun = Math.exp((Vector3.Dot(direction, TO_SUN) - 1) * 26) * 2.6;
  return [
    0.72 - 0.5 * high + cloud * 0.5 + sun,
    0.88 - 0.42 * high + cloud * 0.36 + sun * 0.88,
    1.0 - 0.12 * high + cloud * 0.15 + sun * 0.62,
    1,
  ];
}
