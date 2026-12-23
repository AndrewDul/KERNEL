import type { ModelFile } from '../../files.js';
import type { Quality } from '../../quality.js';
import type { FaceKind } from './expressions.js';
import type { GazeStyle } from './gaze.js';

export type CharacterId = 'echo' | 'merchant' | 'innkeeper';

export interface CastMember {
  id: CharacterId;
  /** Początek nazw plików, siatek i klipów, na przykład `Echo_Idle`. */
  model: 'Echo' | 'Merchant' | 'Innkeeper';
  /** Wysokość modelu w jednostkach pliku, bez uszu i laski. */
  height: number;
  /** Miejsce zajmowane na podłodze, w jednostkach pliku. */
  radius: number;
  /** Twarz na wyświetlaczu. Echo ma zamiast niej obiektywy. */
  face?: { kind: FaceKind; colour: readonly [number, number, number] };
  gaze: GazeStyle;
  /** Średni odstęp między mrugnięciami w sekundach. */
  blink: number;
  /** Szybkość zmiany miny na sekundę. */
  mood: number;
  /** Warianty spoczynku i przerwa między nimi w sekundach. */
  idles: readonly string[];
  /** Dodatkowe przerywniki, gdy Pix stoi blisko. */
  near: readonly string[];
  pause: readonly [number, number];
  /** Przejście między ruchami w sekundach. */
  fade: number;
}

/** Osobowości: Echo jest spokojny, Szóstka bystra i szybka, Host serdeczny i ciężki. */
export const CAST: Readonly<Record<CharacterId, CastMember>> = {
  echo: {
    id: 'echo',
    model: 'Echo',
    height: 1.25,
    radius: 0.2,
    gaze: { side: 0.95, height: 0.5, reach: 6.5, rate: 3.2, hold: [4, 9], rest: [3, 7] },
    blink: 5.2,
    mood: 2.6,
    idles: ['Echo_Idle_LookAround', 'Echo_Idle_AdjustLantern', 'Echo_Idle_LookAtSky'],
    near: ['Echo_InspectObject', 'Echo_RaiseLantern'],
    pause: [7, 16],
    fade: 0.55,
  },
  merchant: {
    id: 'merchant',
    model: 'Merchant',
    height: 0.995,
    radius: 0.2,
    face: { kind: 'merchant', colour: [0.035, 0.9, 0.36] },
    gaze: { side: 1.05, height: 0.45, reach: 6, rate: 6.5, hold: [3, 7], rest: [1.5, 4] },
    blink: 3.4,
    mood: 7,
    idles: ['Merchant_Idle_TailSwing', 'Merchant_Idle_EarTwitch', 'Merchant_Idle_LookAround'],
    near: ['Merchant_ShowItem', 'Merchant_Wink', 'Merchant_Smile', 'Merchant_InspectItem'],
    pause: [4, 10],
    fade: 0.28,
  },
  innkeeper: {
    id: 'innkeeper',
    model: 'Innkeeper',
    height: 1.055,
    radius: 0.27,
    face: { kind: 'innkeeper', colour: [1, 0.4, 0.035] },
    gaze: { side: 0.9, height: 0.4, reach: 6, rate: 4, hold: [4, 8], rest: [2.5, 6] },
    blink: 4.4,
    mood: 4,
    idles: ['Innkeeper_Idle_LookAround', 'Innkeeper_CheckTap'],
    near: ['Innkeeper_Laugh', 'Innkeeper_FixLeakingTap'],
    pause: [6, 14],
    fade: 0.4,
  },
};

type Model = CastMember['model'];

/**
 * Pliki od najdokładniejszego kształtu. Tekstury pochodzą z pierwszego, bo wszystkie warianty
 * mają wspólny atlas: 2048 w pełnym modelu i 1024 w LOD1.
 */
export function modelFiles(model: Model, quality: Quality['name']): ModelFile[] {
  const folder = 'characters/' as const;
  const small: ModelFile[] = [
    `${folder}${model}_LOD1.glb`,
    `${folder}${model}_LOD2.glb`,
  ];
  return quality === 'low' ? small : [`${folder}${model}.glb`, ...small];
}

export function clipFile(model: Model): ModelFile {
  return `characters/${model}_Clips.glb`;
}

/** Najmniejsza wysokość postaci na ekranie w pikselach dla dokładniejszych wariantów. */
export const LOD_PIXELS = [430, 150] as const;
