import type { QualityName } from '../quality.js';

/** Ustawienia zależne od poziomu jakości, które dotyczą tylko świata wsi. */
export interface VillageQuality {
  /**
   * Bok tekstur materiałów w pikselach. Kafelek ma 2 m, więc 1024 daje 512 pikseli na metr,
   * a ekran 1080p przy największym zbliżeniu pokazuje 270. Oryginały 2048 leżą w źródłach.
   */
  textures: 1024 | 512;
  /** Najdokładniejszy używany wariant modeli. */
  firstLod: 0 | 1 | 2;
  /** Część kęp trawy i kwiatów, która się rysuje. */
  flora: number;
  /** Dwie próbki na materiał terenu ukrywają powtarzanie wzoru. */
  detiling: boolean;
  /** Cienie rzucają też rośliny i drobne przedmioty. */
  fullShadows: boolean;
  shadowSize: number;
  particles: number;
  /** Rozdzielczość odbić w wodzie względem obrazu i co ile klatek się odświeżają. Zero je wyłącza. */
  mirror: { ratio: number; every: number };
}

export const VILLAGE_QUALITY: Readonly<Record<QualityName, VillageQuality>> = {
  high: {
    textures: 1024,
    firstLod: 0,
    flora: 1,
    detiling: true,
    fullShadows: true,
    shadowSize: 3072,
    particles: 1,
    mirror: { ratio: 0.5, every: 2 },
  },
  medium: {
    textures: 1024,
    firstLod: 0,
    flora: 0.7,
    detiling: true,
    fullShadows: true,
    shadowSize: 2048,
    particles: 0.6,
    mirror: { ratio: 0.35, every: 3 },
  },
  low: {
    textures: 512,
    firstLod: 1,
    flora: 0.35,
    detiling: false,
    fullShadows: false,
    shadowSize: 1024,
    particles: 0.3,
    mirror: { ratio: 0, every: 1 },
  },
};
