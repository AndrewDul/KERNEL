import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight.js';
import { HemisphericLight } from '@babylonjs/core/Lights/hemisphericLight.js';
import { PointLight } from '@babylonjs/core/Lights/pointLight.js';
import { ShadowGenerator } from '@babylonjs/core/Lights/Shadows/shadowGenerator.js';
import '@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent.js';
import { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { createEnvironment } from './environment.js';
import type { LocalLight } from './layout.js';
import type { Quality } from './quality.js';
import { floorHalfDepth, isNearFrame, type ViewArea } from './view.js';

const SHADOW_DISTANCE = 60;
/** Dostępne połowy boku obszaru cienia. Stałe stopnie zapobiegają drganiu krawędzi. */
const SHADOW_AREAS = [9, 14, 22, 34, 52] as const;
/** Ściany o wysokości 13 m rzucają cień z daleka, dlatego obszar jest większy od kadru. */
const SHADOW_MARGIN = 5;
/** Najdłuższy cień rzucany w stronę kadru, w metrach, ponad zapas z isNearFrame. */
const SHADOW_REACH = 4;

const LAMP_INTENSITY = 17;
const LAMP_RANGE = 9;
const LAMP_FADE_RATE = 5;

interface Lamp {
  light: PointLight;
  source: LocalLight | undefined;
  strength: number;
}

/** Nocne światło The Bin: niebo, księżyc z cieniami i neony najbliższe Pixowi. */
export class Lighting {
  readonly #moon: DirectionalLight;
  readonly #shadows: ShadowGenerator;
  readonly #characters: AbstractMesh[] = [];
  readonly #casters: AbstractMesh[] = [];
  readonly #lamps: Lamp[] = [];
  readonly #sources: LocalLight[];
  readonly #right: Vector3;
  readonly #up: Vector3;
  readonly #shadowSize: number;
  readonly #shadowEvery: number;
  #view: ViewArea | undefined;
  #frame = 0;

  private constructor(
    scene: Scene,
    quality: Quality,
    sources: readonly LocalLight[],
    mapInView: readonly (readonly AbstractMesh[])[],
  ) {
    this.#sources = [...sources];
    this.#shadowSize = quality.shadowSize;
    this.#shadowEvery = quality.shadowEvery;

    const sky = new HemisphericLight('sky', new Vector3(-0.21, 1, 0.23), scene);
    sky.intensity = 0.66;
    sky.diffuse = new Color3(0.61, 0.75, 1);
    sky.groundColor = new Color3(0.25, 0.19, 0.33);

    const direction = new Vector3(0.4, -0.62, -0.58).normalize();
    this.#moon = new DirectionalLight('moon', direction, scene);
    this.#moon.diffuse = new Color3(0.88, 0.75, 1);
    this.#moon.intensity = 1.9;
    this.#moon.autoUpdateExtends = false;
    this.#moon.autoCalcShadowZBounds = false;
    this.#moon.shadowMinZ = 1;
    this.#moon.shadowMaxZ = SHADOW_DISTANCE * 2;
    this.#right = Vector3.Cross(Vector3.Up(), direction).normalize();
    this.#up = Vector3.Cross(direction, this.#right).normalize();

    this.#shadows = new ShadowGenerator(quality.shadowSize, this.#moon);
    this.#shadows.usePercentageCloserFiltering = true;
    this.#shadows.filteringQuality =
      quality.name === 'high' ? ShadowGenerator.QUALITY_HIGH : ShadowGenerator.QUALITY_MEDIUM;
    this.#shadows.bias = 0.0012;
    this.#shadows.normalBias = 0.02;
    const shadowMap = this.#shadows.getShadowMap();
    if (shadowMap !== null) {
      shadowMap.renderList = [];
      shadowMap.refreshRate = RenderTargetTexture.REFRESHRATE_RENDER_ONCE;
      shadowMap.getCustomRenderList = () => {
        this.#casters.length = 0;
        for (const mesh of this.#characters) {
          // Zanikający dach kontenera nie zaciemnia odsłoniętego wnętrza.
          if (mesh.visibility > 0.5 && this.#isNear(mesh)) {
            this.#casters.push(mesh);
          }
        }
        if (quality.mapShadows) {
          for (const mesh of mapInView.flat()) {
            if (mesh.material?.name !== 'Deck' && mesh.visibility > 0.5) {
              this.#casters.push(mesh);
            }
          }
        }
        return this.#casters;
      };
    }

    for (let i = 0; i < quality.localLights; i++) {
      const light = new PointLight(`lamp ${String(i)}`, new Vector3(0, 2, 0), scene);
      light.range = LAMP_RANGE;
      light.intensity = 0;
      this.#lamps.push({ light, source: undefined, strength: 0 });
    }
  }

  static async create(
    scene: Scene,
    quality: Quality,
    sources: readonly LocalLight[],
    mapInView: readonly (readonly AbstractMesh[])[],
  ): Promise<Lighting> {
    const lighting = new Lighting(scene, quality, sources, mapInView);
    scene.environmentTexture = await createEnvironment(scene, nightColor);
    scene.environmentIntensity = 0.5;
    return lighting;
  }

  addCharacter(meshes: readonly AbstractMesh[]): void {
    this.#characters.push(...meshes);
    for (const mesh of meshes) {
      mesh.receiveShadows = true;
    }
  }

  /** Dodaje lampę, która włączyła się w trakcie gry. */
  addSource(source: LocalLight): void {
    if (!this.#sources.includes(source)) {
      this.#sources.push(source);
    }
  }

  /** Gasi lampę dodaną wcześniej. Jej światło łagodnie zanika. */
  removeSource(source: LocalLight): void {
    const index = this.#sources.indexOf(source);
    if (index >= 0) {
      this.#sources.splice(index, 1);
    }
  }

  /** Cień rzeczy daleko poza kadrem i tak nie sięga do obrazu. */
  #isNear(mesh: AbstractMesh): boolean {
    if (this.#view === undefined || !mesh.isEnabled()) {
      return this.#view === undefined;
    }
    const { centerWorld, radiusWorld } = mesh.getBoundingInfo().boundingSphere;
    return isNearFrame(this.#view, centerWorld, radiusWorld + SHADOW_REACH);
  }

  update(view: ViewArea, hero: Vector3, elapsed: number): void {
    this.#view = view;
    // Cień korzysta z położenia światła z chwili rysowania, więc oba zmieniają się razem.
    if (this.#frame++ % this.#shadowEvery === this.#shadowEvery - 1 || this.#frame <= 2) {
      this.#followView(view);
      this.#shadows.getShadowMap()?.resetRefreshCounter();
    }
    this.#followLamps(hero, elapsed);
  }

  #followView(view: ViewArea): void {
    const needed = Math.hypot(view.halfWidth, floorHalfDepth(view)) * 0.8 + SHADOW_MARGIN;
    const half = SHADOW_AREAS.find((area) => area >= needed) ?? SHADOW_AREAS[4];
    this.#moon.orthoLeft = -half;
    this.#moon.orthoRight = half;
    this.#moon.orthoBottom = -half;
    this.#moon.orthoTop = half;
    // Przesuwanie o całe teksele mapy cienia zapobiega migotaniu krawędzi.
    const texel = (half * 2) / this.#shadowSize;
    const center = new Vector3(view.x, view.y, view.z);
    const snap = (axis: Vector3): void => {
      const along = Vector3.Dot(center, axis);
      center.addInPlace(axis.scale(Math.round(along / texel) * texel - along));
    };
    snap(this.#right);
    snap(this.#up);
    this.#moon.position = center.subtract(this.#moon.direction.scale(SHADOW_DISTANCE));
  }

  /** Każda lampa gaśnie przed przejściem do innego neonu, więc światło nie przeskakuje. */
  #followLamps(hero: Vector3, elapsed: number): void {
    const distance = (source: LocalLight): number =>
      Math.hypot(source.x - hero.x, source.y - hero.y - 1, source.z - hero.z);
    const wanted: LocalLight[] = [];
    while (wanted.length < this.#lamps.length) {
      let best: LocalLight | undefined;
      for (const source of this.#sources) {
        const isSeparate = wanted.every(
          (other) => Math.hypot(source.x - other.x, source.z - other.z) > 3,
        );
        if (isSeparate && (best === undefined || distance(source) < distance(best))) {
          best = source;
        }
      }
      if (best === undefined) {
        break;
      }
      wanted.push(best);
    }
    for (const lamp of this.#lamps) {
      const keeps = lamp.source !== undefined && wanted.includes(lamp.source);
      const change = 1 - Math.exp(-LAMP_FADE_RATE * elapsed);
      lamp.strength += ((keeps ? 1 : 0) - lamp.strength) * change;
      if (!keeps && lamp.strength < 0.02) {
        lamp.source = wanted.find((source) =>
          this.#lamps.every((other) => other.source !== source),
        );
        if (lamp.source !== undefined) {
          lamp.light.position.set(lamp.source.x, lamp.source.y, lamp.source.z);
          lamp.light.range = lamp.source.range ?? LAMP_RANGE;
          lamp.light.diffuse = Color3.FromArray(lamp.source.rgb);
          lamp.light.specular =
            lamp.source.isEnclosed === true ? Color3.Black() : lamp.light.diffuse;
        }
      }
      lamp.light.intensity = LAMP_INTENSITY * lamp.strength * (lamp.source?.strength ?? 1);
    }
  }
}

interface Glow {
  direction: Vector3;
  color: [number, number, number];
  sharpness: number;
}

const GLOWS: readonly Glow[] = [
  {
    direction: new Vector3(1, 0.35, 0.2).normalize(),
    color: [0.2, 1.5, 2.2],
    sharpness: 14,
  },
  {
    direction: new Vector3(-0.5, 0.3, 1).normalize(),
    color: [1.5, 0.35, 1.2],
    sharpness: 18,
  },
  {
    direction: new Vector3(-1, 0.4, -0.5).normalize(),
    color: [0.3, 0.9, 2.4],
    sharpness: 12,
  },
  {
    direction: new Vector3(0.3, 0.25, -1).normalize(),
    color: [2, 0.9, 0.3],
    sharpness: 18,
  },
  {
    direction: new Vector3(0.3, 1, 0.3).normalize(),
    color: [0.7, 0.85, 1.3],
    sharpness: 5,
  },
];

/**
 * Paczka nie zawiera mapy otoczenia, a metale PBR bez odbić są czarne.
 * Powstaje więc mała mapa HDR: ciemne niebo i barwne plamy neonów przy horyzoncie.
 */
function nightColor(direction: Vector3): [number, number, number, number] {
  const sky = Math.max(0, direction.y) * 0.5 + 0.5;
  const pixel: [number, number, number, number] = [0.07 * sky, 0.1 * sky, 0.22 * sky, 1];
  for (const { direction: toGlow, color, sharpness } of GLOWS) {
    const strength = Math.exp((Vector3.Dot(direction, toGlow) - 1) * sharpness);
    pixel[0] += color[0] * strength;
    pixel[1] += color[1] * strength;
    pixel[2] += color[2] * strength;
  }
  return pixel;
}
