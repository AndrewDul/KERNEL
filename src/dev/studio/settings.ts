import { NO_TUNING } from '../../game/village/climate.js';
import type { Detail } from '../../game/quality.js';
import type { PostProcessing } from '../../game/postprocess.js';
import type { VillageTools } from './villageTools.js';

/** Wszystko, co studio potrafi przestawić. Puste ustawienia to obraz gry. */
export interface StudioSettings {
  /** Ułamek rozdzielczości świata. `null` zostawia automat gry. */
  scale: number | null;
  detail: Detail;
  /** `null` zostawia próbki z profilu. */
  samples: number | null;
  fxaa: boolean;
  exposure: number;
  contrast: number;
  saturation: number;
  bloom: number;
  sun: number;
  ambient: number;
  foliage: number;
  leaves: number;
  grass: number;
  flowers: number;
  wind: number;
  lod: number | null;
  shadows: boolean;
  shadowSize: number | null;
  shadowReach: number;
  reflections: boolean;
  wireframe: boolean;
}

export const GAME_SETTINGS: Readonly<StudioSettings> = {
  scale: null,
  detail: 'full',
  samples: null,
  fxaa: true,
  exposure: 1,
  contrast: 0,
  saturation: 0,
  bloom: 1,
  sun: NO_TUNING.sun,
  ambient: NO_TUNING.ambient,
  foliage: NO_TUNING.foliage,
  leaves: NO_TUNING.leaves,
  grass: 1,
  flowers: 1,
  wind: 0.55,
  lod: null,
  shadows: true,
  shadowSize: null,
  shadowReach: 1,
  reflections: true,
  wireframe: false,
};

const KEY = 'kernel-3d-studio-ustawienia';

export function loadPreset(): StudioSettings | undefined {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    return typeof saved === 'object' && saved !== null
      ? { ...GAME_SETTINGS, ...saved }
      : undefined;
  } catch {
    return undefined;
  }
}

export function savePreset(settings: StudioSettings): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Bez pamięci ustawienia działają do zamknięcia strony.
  }
}

/** Wartości, które zależą od profilu, więc trzeba je zapamiętać przed pierwszą zmianą. */
export interface Defaults {
  samples: number;
  shadowSize: number | undefined;
}

export function applySettings(
  settings: StudioSettings,
  defaults: Defaults,
  image: PostProcessing,
  village: VillageTools | undefined,
): void {
  image.setAntialiasing(settings.samples ?? defaults.samples, settings.fxaa);
  const { exposure, contrast, saturation, bloom } = settings;
  Object.assign(image.grade, { exposure, contrast, saturation, bloom });
  if (village === undefined) {
    return;
  }
  const { climate, flora, instances, light, mirror, scene } = village;
  const { sun, ambient, foliage, leaves } = settings;
  Object.assign(climate.tuning, { sun, ambient, foliage, leaves });
  climate.wind = settings.wind;
  flora.grass = settings.grass;
  flora.flowers = settings.flowers;
  instances.forcedLod = settings.lod ?? undefined;
  light.hasShadows = settings.shadows;
  light.shadowReach = settings.shadowReach;
  light.shadowSize = settings.shadowSize ?? defaults.shadowSize ?? light.shadowSize;
  if (mirror !== undefined) {
    mirror.isOn = settings.reflections;
  }
  scene.forceWireframe = settings.wireframe;
}
