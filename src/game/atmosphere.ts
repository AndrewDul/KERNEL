import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Matrix, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { HOME_LIGHTS } from './home/homeLights.js';

/** Trzy jaskinie mapy po dwa prostokąty oraz korytarz i gabinet jaskini C03. */
export const CAVE_AREAS = 8;

/** Kolor mgły w przestrzeni liniowej. */
export const FOG_COLOR: readonly [number, number, number] = [0.022, 0.034, 0.075];

/**
 * Stan wspólny dla wszystkich materiałów mapy i postaci, aktualizowany raz na klatkę.
 * Shadery czytają stąd odsłonięcie jaskiń, deszcz, mgłę i odbicia.
 */
export class Atmosphere {
  time = 0;
  /** Dzień na otwartej przestrzeni: bez nocnej mgły i poświaty neonów. */
  isDay = false;
  /** Siła deszczu od 0 do 1. */
  rain = 1;
  /** Punkt, na który patrzy kamera. Względem niego liczona jest głębia. */
  readonly focus = new Vector3();
  /** Kierunek patrzenia kamery. Zmienia się tylko w zbliżeniach. */
  readonly look = new Vector3(-1, -1, -1).normalize();
  /** Punkt, wokół którego przednie ściany kosza stają się przejrzyste (tułów Pixa). */
  readonly hero = new Vector3();
  heroRadius = 5;
  viewWidth = 10;
  /** Prostokąty jaskiń (pokoje i korytarz): minX, minZ, maxX, maxZ. */
  readonly caveAreas = new Float32Array(CAVE_AREAS * 4);
  /** Odsłonięcie każdego prostokąta od 0 (zamknięty) do 1 (otwarty). */
  readonly caveOpen = new Float32Array(CAVE_AREAS);
  /** Lampy w domu Patcha: położenie i zasięg oraz barwa razem z bieżącą siłą. */
  readonly homeLights = new Float32Array(HOME_LIGHTS * 4);
  readonly homeColours = new Float32Array(HOME_LIGHTS * 4);
  readonly mirrorMatrices = [Matrix.Identity(), Matrix.Identity()] as const;

  constructor(
    /** Barwna poświata neonów zapisana w paczce mapy. */
    readonly spill: BaseTexture,
    /** Wysokość najwyższej powierzchni widzianej z góry. */
    readonly surface: BaseTexture,
    /** Odbicia na poziomach 0 m i 2,4 m. */
    readonly mirrors: readonly [BaseTexture, BaseTexture],
  ) {}
}
