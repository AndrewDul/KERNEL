import type { ProfileName, QualityName } from '../quality.js';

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

const DESKTOP: VillageQuality = {
  textures: 1024,
  firstLod: 0,
  flora: 1,
  detiling: true,
  fullShadows: true,
  shadowSize: 3072,
  particles: 1,
  mirror: { ratio: 0.5, every: 2 },
};

const MOBILE: VillageQuality = {
  textures: 1024,
  firstLod: 0,
  flora: 0.75,
  detiling: true,
  fullShadows: true,
  shadowSize: 2048,
  particles: 0.6,
  mirror: { ratio: 0.35, every: 3 },
};

const BALANCED: VillageQuality = {
  textures: 512,
  firstLod: 1,
  flora: 0.5,
  detiling: false,
  fullShadows: true,
  shadowSize: 1536,
  particles: 0.3,
  mirror: { ratio: 0, every: 1 },
};

export const VILLAGE_PROFILES: Readonly<Record<ProfileName, VillageQuality>> = {
  eco: { ...BALANCED, flora: 0.35, fullShadows: false, shadowSize: 1024 },
  balanced: BALANCED,
  mobile: MOBILE,
  desktop: DESKTOP,
  ultra: { ...DESKTOP, shadowSize: 4096, mirror: { ratio: 0.75, every: 1 } },
};

/** Podstawowy profil każdego zestawu plików, dla narzędzi. */
export const VILLAGE_QUALITY: Readonly<Record<QualityName, VillageQuality>> = {
  high: DESKTOP,
  medium: MOBILE,
  low: BALANCED,
};
