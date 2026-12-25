import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Material } from '@babylonjs/core/Materials/material.js';
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { prepareMaterial, type AtmosphereSource } from '../models.js';

/** Sowa, EMP i automat mają własne tekstury z tools/hero, wspólne dla wszystkich wariantów kształtu. */
export type Hero = 'owl' | 'emp' | 'arcade' | 'molLegs';

export const heroOf = (model: string): Hero | undefined =>
  // Moduł skupiający ma własny kształt, ale te same tekstury co EMP.
  // Nogi Patcha mają tekstury wycięte z jego modelu.
  model === 'empFocus'
    ? 'emp'
    : model.startsWith('molLeg') || model === 'molHips'
      ? 'molLegs'
      : model === 'owl' || model === 'emp' || model === 'arcade' ? model : undefined;

type MapName = 'color' | 'orm' | 'normal' | 'glow';

/** Tekstury jednego bohatera. Materiały śpiącej i obudzonej sowy używają tych samych. */
export class HeroLook {
  readonly #scene: Scene;
  readonly #textures: Record<MapName, Texture>;
  readonly #atmosphere: AtmosphereSource | undefined;
  readonly ready: Promise<void>;

  constructor(scene: Scene, hero: Hero, isSmall: boolean, atmosphere?: AtmosphereSource) {
    this.#scene = scene;
    this.#atmosphere = atmosphere;
    const waits: Promise<void>[] = [];
    const load = (map: MapName): Texture => {
      const url = `${import.meta.env.BASE_URL}assets/models/salvage/${hero}_${map}${isSmall ? '_1K' : ''}.webp`;
      let done = (): void => undefined;
      let fail: (error: Error) => void = () => undefined;
      waits.push(
        new Promise((resolve, reject) => {
          done = resolve;
          fail = reject;
        }),
      );
      const texture = new Texture(url, scene, {
        invertY: false,
        onLoad: () => {
          done();
        },
        onError: (message) => {
          fail(new Error(`Nie udało się wczytać ${url}: ${message ?? ''}`));
        },
      });
      texture.wrapU = Texture.CLAMP_ADDRESSMODE;
      texture.wrapV = Texture.CLAMP_ADDRESSMODE;
      texture.anisotropicFilteringLevel = 8;
      return texture;
    };
    this.#textures = { color: load('color'), orm: load('orm'), normal: load('normal'), glow: load('glow') };
    this.ready = Promise.all(waits).then(() => undefined);
  }

  /** `glow` to siła świecenia oczu i pasków. 0 oznacza wyłączone urządzenie. */
  createMaterial(name: string, glow: number): PBRMaterial {
    const { color, orm, normal, glow: light } = this.#textures;
    const paint = new PBRMaterial(name, this.#scene);
    paint.albedoTexture = color;
    // Jasne pióra pod lampą warsztatu nie mogą prześwietlać obrazu.
    paint.albedoColor = new Color3(0.78, 0.78, 0.78);
    paint.metallicTexture = orm;
    paint.metallic = 1;
    paint.roughness = 1;
    paint.useRoughnessFromMetallicTextureAlpha = false;
    paint.useRoughnessFromMetallicTextureGreen = true;
    paint.useMetallnessFromMetallicTextureBlue = true;
    paint.ambientTexture = orm;
    paint.useAmbientInGrayScale = true;
    paint.ambientTextureStrength = 0.85;
    paint.bumpTexture = normal;
    // Ustawienia takie jak w modelach glTF wczytanych do sceny prawoskrętnej.
    paint.invertNormalMapX = false;
    paint.invertNormalMapY = true;
    paint.sideOrientation = Material.CounterClockWiseSideOrientation;
    paint.emissiveTexture = light;
    paint.emissiveColor = new Color3(glow, glow, glow);
    if (this.#atmosphere !== undefined) {
      prepareMaterial(paint, this.#atmosphere);
    }
    return paint;
  }
}
