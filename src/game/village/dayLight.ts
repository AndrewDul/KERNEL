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
import { SkyEnvironment } from '../daytime/skyEnvironment.js';
import type { SkyState } from '../daytime/skyState.js';
import type { ImageLook } from '../postprocess.js';
import type { Quality } from '../quality.js';
import { floorHalfDepth, type ViewArea } from '../view.js';
import type { VillageQuality } from './villageQuality.js';

/** Obróbka obrazu na początek. Potem co chwilę ustawia ją `lookOf` według pory dnia. */
export const DAY_LOOK: ImageLook = {
  // Łagodne mapowanie zachowuje odcień i nasycenie zieleni. Filmowe z rozdziału 1 je wypłukuje.
  tones: 'neutral',
  clearColor: new Color4(0.36, 0.52, 0.62, 1),
  exposure: 1.2,
  contrast: 1.07,
  bloom: { threshold: 1.05, weight: 0.16 },
  vignette: 0.45,
  saturation: 4,
  shadows: { hue: 215, density: 12 },
  highlights: { hue: 42, density: 10 },
};

/** Naświetlenie i barwy obrazu dla pory dnia, wpisane do `look`. */
export function lookOf(sky: SkyState, look: ImageLook): ImageLook {
  const [r, g, b] = sky.fogColor;
  look.clearColor.set(r * 0.6, g * 0.6, b * 0.6, 1);
  look.exposure = sky.exposure;
  look.contrast = sky.contrast;
  look.bloom.weight = sky.bloomStrength;
  look.vignette = sky.vignette;
  look.saturation = sky.saturation;
  look.shadows.density = sky.shadowTint;
  look.highlights.density = sky.highlightTint;
  return look;
}

const SHADOW_DISTANCE = 90;
/** Od 18 m, bo mniejszy obszar dawałby z bliska cienie ostre jak nożyczki. */
const SHADOW_AREAS = [18, 18, 18, 26, 38, 52] as const;
/** Drzewa mają do 14 m, więc rzucają cień spoza kadru. */
const SHADOW_MARGIN = 7;
/** Siła światła, przy której letnie południe wygląda naturalnie. */
const SUN_POWER = 4.4;
/** Cień rusza się skokami o ułamek tekselu zamiast drgać w każdej klatce. */
const TURN_STEP = 0.0005;

/** Słońce albo księżyc z miękkimi cieniami i światło nieba. Niezależne od świateł The Bin. */
export class DayLight {
  /** Siatki rzucające cień. Właściciele odświeżają swoje listy w miejscu. */
  readonly casters: (() => readonly AbstractMesh[])[] = [];
  readonly #sky: HemisphericLight;
  readonly #sun: DirectionalLight;
  readonly #shadows: ShadowGenerator;
  readonly #list: AbstractMesh[] = [];
  readonly #right = new Vector3();
  readonly #up = new Vector3();
  readonly #center = new Vector3();
  #size: number;
  /** Mnożnik zasięgu cieni względem kadru. */
  shadowReach = 1;
  readonly #every: number;
  #environment: SkyEnvironment | undefined;
  #frame = 0;

  private constructor(
    scene: Scene,
    quality: Quality,
    village: VillageQuality,
    sky: SkyState,
  ) {
    this.#size = village.shadowSize;
    this.#every = quality.shadowEvery;
    this.#sky = new HemisphericLight('niebo', new Vector3(-0.2, 1, 0.2), scene);
    this.#sky.specular = Color3.Black();

    this.#sun = new DirectionalLight('słońce', Vector3.Down(), scene);
    this.#sun.autoUpdateExtends = false;
    this.#sun.autoCalcShadowZBounds = false;
    this.#sun.shadowMinZ = 1;
    this.#sun.shadowMaxZ = SHADOW_DISTANCE * 2;

    this.#shadows = new ShadowGenerator(village.shadowSize, this.#sun);
    this.#shadows.usePercentageCloserFiltering = true;
    this.#shadows.filteringQuality =
      quality.name === 'high'
        ? ShadowGenerator.QUALITY_HIGH
        : ShadowGenerator.QUALITY_MEDIUM;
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
          for (const mesh of read()) {
            this.#list.push(mesh);
          }
        }
        return this.#list;
      };
    }
    this.#shine(sky);
  }

  static async create(
    scene: Scene,
    quality: Quality,
    village: VillageQuality,
    sky: SkyState,
  ): Promise<DayLight> {
    const light = new DayLight(scene, quality, village, sky);
    light.#environment = await SkyEnvironment.create(scene, sky);
    scene.environmentTexture = light.#environment.texture;
    scene.environmentIntensity = 0.85;
    return light;
  }

  /** Studio graficzne wyłącza nimi cienie i zmienia ich mapę. */
  set hasShadows(isOn: boolean) {
    this.#sun.shadowEnabled = isOn;
  }

  set shadowSize(size: number) {
    if (size !== this.#size) {
      this.#size = size;
      this.#shadows.getShadowMap()?.resize(size);
    }
  }

  get shadowSize(): number {
    return this.#size;
  }

  /** Ile siatek było ostatnio w mapie cieni. */
  get casterCount(): number {
    return this.#list.length;
  }

  update(view: ViewArea, sky: SkyState): void {
    this.#environment?.update(sky);
    this.#shine(sky);
    if (this.#frame++ % this.#every === this.#every - 1 || this.#frame <= 2) {
      this.#follow(view);
      this.#shadows.getShadowMap()?.resetRefreshCounter();
    }
  }

  /** Barwa, siła i kierunek światła dla pory dnia. */
  #shine(sky: SkyState): void {
    const [x, y, z] = sky.lightDirection;
    const { direction } = this.#sun;
    if (Math.hypot(direction.x + x, direction.y + y, direction.z + z) > TURN_STEP) {
      this.#sun.direction = direction.set(-x, -y, -z);
      Vector3.CrossToRef(Vector3.UpReadOnly, direction, this.#right);
      this.#right.normalize();
      Vector3.CrossToRef(direction, this.#right, this.#up);
      this.#up.normalize();
      // Przy niskim słońcu powierzchnie leżą prawie wzdłuż promieni i łatwiej o fałszywy cień.
      this.#shadows.normalBias = 0.018 + 0.03 * Math.max(0, 0.6 - y);
    }
    const isMoon = sky.sunIntensity <= 0;
    const colour = isMoon ? sky.moonColor : sky.sunColor;
    this.#sun.diffuse.set(...colour);
    this.#sun.specular.set(...colour);
    this.#sun.intensity = SUN_POWER * (isMoon ? sky.moonIntensity : sky.sunIntensity);
    this.#shadows.darkness = 1 - sky.shadowStrength;
    const [r, g, b] = sky.ambientColor;
    this.#sky.intensity = sky.ambientIntensity;
    this.#sky.diffuse.set(r, g, b);
    this.#sky.groundColor.set(r * 0.66, g * 0.56, b * 0.37);
  }

  #follow(view: ViewArea): void {
    const needed = Math.hypot(view.halfWidth, floorHalfDepth(view)) * 0.8 * this.shadowReach + SHADOW_MARGIN;
    const half = SHADOW_AREAS.find((area) => area >= needed) ?? SHADOW_AREAS[5];
    this.#sun.orthoLeft = -half;
    this.#sun.orthoRight = half;
    this.#sun.orthoBottom = -half;
    this.#sun.orthoTop = half;
    // Przesuwanie o całe teksele mapy cienia zapobiega migotaniu krawędzi. Osie idą za światłem.
    const texel = (half * 2) / this.#size;
    const center = this.#center.set(view.x, view.y, view.z);
    for (const axis of [this.#right, this.#up]) {
      const along = Vector3.Dot(center, axis);
      const shift = Math.round(along / texel) * texel - along;
      center.addInPlaceFromFloats(axis.x * shift, axis.y * shift, axis.z * shift);
    }
    const { x, y, z } = this.#sun.direction;
    this.#sun.position = center.addInPlaceFromFloats(
      -x * SHADOW_DISTANCE,
      -y * SHADOW_DISTANCE,
      -z * SHADOW_DISTANCE,
    );
  }
}
