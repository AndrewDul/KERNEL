import { azimuthOf, elevationOf, moonAt, sunAt, type Direction } from './celestial.js';
import { Curve, smoothstep } from './curve.js';

/** Liniowy kolor RGB. */
export type Rgb = [number, number, number];

/**
 * Wspólny stan pory dnia. Czytają go światła, cienie, materiały, woda, lampy, efekty i obróbka
 * obrazu, więc wszystko zmienia się razem.
 */
export interface SkyState {
  /** Godzina od 0 do 24 i ta sama wartość od 0 do 1. */
  localTime: number;
  normalizedTime: number;
  sunDirection: Direction;
  sunElevation: number;
  sunAzimuth: number;
  /** Siła światła względem letniego południa. */
  sunIntensity: number;
  sunColor: Rgb;
  moonDirection: Direction;
  moonElevation: number;
  moonIntensity: number;
  moonColor: Rgb;
  skyColor: Rgb;
  horizonColor: Rgb;
  /** Łuna po stronie słońca. */
  glowColor: Rgb;
  ambientColor: Rgb;
  ambientIntensity: number;
  groundColor: Rgb;
  fogColor: Rgb;
  fogDensity: number;
  haze: number;
  exposure: number;
  contrast: number;
  saturation: number;
  bloomStrength: number;
  shadowTint: number;
  highlightTint: number;
  vignette: number;
  shadowStrength: number;
  /** Kierunek do słońca albo księżyca. Nisko nad ziemią jest podniesiony, żeby cienie miały kres. */
  lightDirection: Direction;
  /** Światło bezpośrednie i ogólna jasność względem letniego południa. */
  sunshine: Rgb;
  level: Rgb;
  /** Jak bardzo pora sprzyja światłu lamp, od 0 do 1. Każda lampa ma jeszcze własną chwilę. */
  artificialLightFactor: number;
  nightFactor: number;
  dawnFactor: number;
  duskFactor: number;
  dewFactor: number;
  fireflyFactor: number;
  /** Godziny od osiemnastej. Domownicy gaszą według nich światła w oknach. */
  lateHours: number;
}

/** Barwa ciała rozgrzanego do danej temperatury, liniowo, z czerwienią równą 1. */
const KELVIN = new Curve([
  [2000, [1, 0.25, 0.01]],
  [2500, [1, 0.36, 0.055]],
  [3000, [1, 0.456, 0.147]],
  [3500, [1, 0.55, 0.25]],
  [4000, [1, 0.635, 0.37]],
  [4500, [1, 0.71, 0.49]],
  [5000, [1, 0.775, 0.617]],
  [5500, [1, 0.85, 0.75]],
  [6000, [1, 0.92, 0.88]],
  [6500, [1, 0.98, 1]],
]);

/** Temperatura barwowa słońca zależnie od jego wysokości w stopniach. */
const SUN_KELVIN = new Curve([
  [-1, [2250]],
  [3, [2900]],
  [8, [3900]],
  [15, [4350]],
  [26, [4800]],
  [41, [5150]],
  [61, [5700]],
]);

export function kelvinColor(kelvin: number, out: Rgb = [0, 0, 0]): Rgb {
  KELVIN.read(kelvin, out);
  return out;
}

export function sunKelvin(elevation: number): number {
  const out = [0];
  SUN_KELVIN.read(elevation, out);
  return out[0] ?? 0;
}

interface Key {
  sky: Rgb;
  horizon: Rgb;
  glow: Rgb;
  ground: Rgb;
  /** Światło rozproszone z góry. */
  ambient: Rgb;
  exposure: number;
  contrast: number;
  saturation: number;
  bloom: number;
  /** Siła chłodnego odcienia cieni i ciepłego odcienia świateł. */
  tints: [number, number];
  vignette: number;
  fog: number;
  haze: number;
}

const NIGHT: Key = {
  sky: [0.016, 0.034, 0.1],
  horizon: [0.045, 0.075, 0.17],
  glow: [0, 0, 0],
  ground: [0.018, 0.024, 0.034],
  ambient: [0.125, 0.165, 0.38],
  exposure: 1.62,
  contrast: 1.07,
  saturation: -32,
  bloom: 0.34,
  tints: [26, 5],
  vignette: 0.95,
  fog: 0.16,
  haze: 0.1,
};

const NOON: Key = {
  sky: [0.22, 0.46, 0.88],
  horizon: [0.72, 0.88, 1],
  glow: [0.6, 0.52, 0.36],
  ground: [0.17, 0.23, 0.11],
  ambient: [0.47, 0.5, 0.56],
  exposure: 1.17,
  contrast: 1.07,
  saturation: 4,
  bloom: 0.16,
  tints: [12, 8],
  vignette: 0.45,
  fog: 0,
  haze: 0.12,
};

/** Charakter pór doby. Pomiędzy nimi wszystko płynie gładko, bez progów i przełączeń. */
const KEYS: readonly (readonly [number, Partial<Key>, Key])[] = [
  [0, {}, NIGHT],
  [2.5, { fog: 0.26 }, NIGHT],
  [
    3.75,
    {
      sky: [0.024, 0.045, 0.125],
      horizon: [0.075, 0.115, 0.23],
      glow: [0.02, 0.022, 0.035],
      ambient: [0.12, 0.185, 0.41],
      fog: 0.55,
      haze: 0.13,
    },
    NIGHT,
  ],
  [
    4.4,
    {
      sky: [0.075, 0.125, 0.29],
      horizon: [0.27, 0.28, 0.42],
      glow: [0.3, 0.16, 0.13],
      ground: [0.04, 0.045, 0.055],
      ambient: [0.22, 0.27, 0.5],
      exposure: 1.6,
      contrast: 1.05,
      bloom: 0.28,
      tints: [18, 12],
      vignette: 0.8,
      fog: 0.62,
      haze: 0.18,
    },
    NIGHT,
  ],
  [
    5,
    {
      sky: [0.17, 0.24, 0.46],
      horizon: [0.85, 0.52, 0.47],
      glow: [1.5, 0.64, 0.36],
      ground: [0.085, 0.08, 0.075],
      ambient: [0.42, 0.39, 0.6],
      exposure: 1.6,
      contrast: 1.05,
      saturation: 6,
      bloom: 0.26,
      tints: [16, 14],
      vignette: 0.65,
      fog: 0.68,
      haze: 0.22,
    },
    NOON,
  ],
  [
    5.75,
    {
      sky: [0.22, 0.34, 0.62],
      horizon: [1, 0.74, 0.56],
      glow: [1.5, 0.85, 0.42],
      ground: [0.13, 0.13, 0.085],
      ambient: [0.43, 0.43, 0.54],
      exposure: 1.38,
      saturation: 5,
      bloom: 0.24,
      tints: [15, 14],
      vignette: 0.55,
      fog: 0.62,
      haze: 0.2,
    },
    NOON,
  ],
  [
    7,
    {
      sky: [0.23, 0.41, 0.76],
      horizon: [0.86, 0.83, 0.76],
      glow: [1.2, 0.86, 0.5],
      ambient: [0.46, 0.47, 0.5],
      bloom: 0.2,
      tints: [14, 12],
      fog: 0.24,
      haze: 0.16,
    },
    NOON,
  ],
  [9.5, { horizon: [0.78, 0.87, 0.93], fog: 0.03 }, NOON],
  [13, {}, NOON],
  [16, { glow: [0.75, 0.6, 0.38], tints: [12, 10] }, NOON],
  [
    18.25,
    {
      sky: [0.23, 0.42, 0.77],
      horizon: [0.85, 0.8, 0.7],
      glow: [1.15, 0.78, 0.42],
      ambient: [0.45, 0.46, 0.51],
      bloom: 0.2,
      tints: [14, 13],
      haze: 0.15,
    },
    NOON,
  ],
  [
    19.6,
    {
      sky: [0.22, 0.35, 0.66],
      horizon: [0.95, 0.7, 0.46],
      glow: [1.75, 0.92, 0.36],
      ground: [0.15, 0.14, 0.08],
      ambient: [0.37, 0.42, 0.57],
      exposure: 1.32,
      saturation: 5,
      bloom: 0.25,
      tints: [16, 15],
      vignette: 0.55,
      fog: 0.04,
      haze: 0.19,
    },
    NOON,
  ],
  [
    20.6,
    {
      sky: [0.18, 0.22, 0.47],
      horizon: [0.92, 0.48, 0.36],
      glow: [1.7, 0.62, 0.24],
      ground: [0.1, 0.085, 0.075],
      ambient: [0.38, 0.37, 0.6],
      exposure: 1.42,
      saturation: 6,
      bloom: 0.28,
      tints: [18, 15],
      vignette: 0.65,
      fog: 0.08,
      haze: 0.22,
    },
    NOON,
  ],
  [
    21.2,
    {
      sky: [0.1, 0.125, 0.33],
      horizon: [0.52, 0.29, 0.4],
      glow: [0.85, 0.3, 0.24],
      ground: [0.055, 0.052, 0.062],
      ambient: [0.27, 0.27, 0.48],
      exposure: 1.55,
      contrast: 1.06,
      bloom: 0.31,
      vignette: 0.75,
      fog: 0.12,
      haze: 0.2,
    },
    NIGHT,
  ],
  [
    22,
    {
      sky: [0.042, 0.072, 0.225],
      horizon: [0.15, 0.17, 0.37],
      glow: [0.14, 0.08, 0.13],
      ground: [0.028, 0.034, 0.05],
      ambient: [0.15, 0.21, 0.46],
      exposure: 1.62,
      contrast: 1.07,
      fog: 0.14,
      haze: 0.15,
    },
    NIGHT,
  ],
  [22.9, { sky: [0.02, 0.038, 0.115], horizon: [0.06, 0.09, 0.21] }, NIGHT],
];

function toRow(key: Key): number[] {
  return [
    ...key.sky,
    ...key.horizon,
    ...key.glow,
    ...key.ground,
    ...key.ambient,
    key.exposure,
    key.contrast,
    key.saturation,
    key.bloom,
    ...key.tints,
    key.vignette,
    key.fog,
    key.haze,
  ];
}

const LOOK = new Curve(
  KEYS.map(([hour, change, base]) => [hour, toRow({ ...base, ...change })] as const),
  24,
);

const SUN_NOON = 12.75;
/** Najniższa wysokość światła w stopniach i łagodność dojścia do niej. */
const LOWEST_LIGHT = 17;
const LOWEST_EASE = 4;
const RADIANS = Math.PI / 180;
/** Barwa południowego słońca. Względem niej liczą się materiały i efekty. */
const NOON_SUN = kelvinColor(5650);

const MOON_COLOR: Rgb = [0.42, 0.66, 1];

export function createSky(): SkyState {
  const colour = (): Rgb => [0, 0, 0];
  return {
    localTime: 0,
    normalizedTime: 0,
    sunDirection: [0, 1, 0],
    sunElevation: 0,
    sunAzimuth: 0,
    sunIntensity: 0,
    sunColor: colour(),
    moonDirection: [0, 1, 0],
    moonElevation: 0,
    moonIntensity: 0,
    moonColor: [...MOON_COLOR],
    skyColor: colour(),
    horizonColor: colour(),
    glowColor: colour(),
    ambientColor: colour(),
    ambientIntensity: 0,
    groundColor: colour(),
    fogColor: colour(),
    fogDensity: 0,
    haze: 0,
    exposure: 1,
    contrast: 1,
    saturation: 0,
    bloomStrength: 0,
    shadowTint: 0,
    highlightTint: 0,
    vignette: 0,
    shadowStrength: 1,
    lightDirection: [0, 1, 0],
    sunshine: colour(),
    level: colour(),
    artificialLightFactor: 0,
    nightFactor: 0,
    dawnFactor: 0,
    duskFactor: 0,
    dewFactor: 0,
    fireflyFactor: 0,
    lateHours: 0,
  };
}

const row = new Float64Array(24);
const at = (index: number): number => row[index] ?? 0;
function setColour(out: Rgb, from: number): void {
  out[0] = at(from);
  out[1] = at(from + 1);
  out[2] = at(from + 2);
}

/** Oblicza całą porę dnia dla godziny świata i wpisuje ją do `sky`, bez nowych obiektów. */
export function computeSky(hour: number, sky: SkyState): SkyState {
  LOOK.read(hour, row);
  sky.localTime = hour;
  sky.normalizedTime = hour / 24;
  sunAt(hour, sky.sunDirection);
  moonAt(hour, sky.moonDirection);
  const elevation = elevationOf(sky.sunDirection);
  sky.sunElevation = elevation;
  sky.sunAzimuth = azimuthOf(sky.sunDirection);
  sky.moonElevation = elevationOf(sky.moonDirection);
  sky.sunIntensity =
    2.35 * smoothstep(-1.5, 6, elevation) - 1.35 * smoothstep(9, 42, elevation);
  kelvinColor(sunKelvin(elevation), sky.sunColor);
  // Tuż nad horyzontem do promieni dochodzi różowa łuna. Bez niej zieleń robi się oliwkowa.
  const rosy = smoothstep(16, 1, elevation);
  sky.sunColor[1] += 0.03 * rosy;
  sky.sunColor[2] += 0.2 * rosy;
  // Księżyc zapala się dopiero, gdy słońca już nie ma, więc światła nigdy się nie mieszają.
  sky.moonIntensity =
    0.34 * smoothstep(-2.5, -7, elevation) * smoothstep(0, 7, sky.moonElevation);
  setColour(sky.skyColor, 0);
  setColour(sky.horizonColor, 3);
  setColour(sky.glowColor, 6);
  setColour(sky.groundColor, 9);
  sky.ambientIntensity = Math.max(at(12), at(13), at(14));
  for (let i = 0; i < 3; i++) {
    sky.ambientColor[i] = at(12 + i) / sky.ambientIntensity;
    // Mgła rozprasza światło całego nieba, najwięcej znad horyzontu i z łuny.
    sky.fogColor[i] = at(3 + i) * 0.55 + at(i) * 0.45 + at(6 + i) * 0.1;
  }
  sky.exposure = at(15);
  sky.contrast = at(16);
  sky.saturation = at(17);
  sky.bloomStrength = at(18);
  sky.shadowTint = at(19);
  sky.highlightTint = at(20);
  sky.vignette = at(21);
  sky.fogDensity = at(22);
  sky.haze = at(23);
  const isMorning = hour < SUN_NOON;
  sky.nightFactor = smoothstep(-0.5, -9, elevation);
  const low = smoothstep(-9, -1, elevation) * smoothstep(24, 5, elevation);
  sky.dawnFactor = isMorning ? low : 0;
  sky.duskFactor = isMorning ? 0 : low;
  sky.artificialLightFactor = smoothstep(9, -3, elevation);
  // W nocy księżyc rzuca słabszy, ale czytelny cień.
  sky.shadowStrength = 1 - 0.28 * sky.nightFactor;
  sky.dewFactor = isMorning
    ? smoothstep(-2, 5, elevation) * smoothstep(34, 16, elevation)
    : 0;
  sky.fireflyFactor = isMorning
    ? smoothstep(3, -5, elevation)
    : smoothstep(2, -6, elevation);
  sky.lateHours = (hour + 6) % 24;
  setLight(sky);
  return sky;
}

/** Jedno światło gry: w dzień słońce, a po zmroku księżyc. Zmieniają się, gdy oba są zgaszone. */
function setLight(sky: SkyState): void {
  const isSun = sky.sunElevation > -1.75;
  const from = isSun ? sky.sunDirection : sky.moonDirection;
  const elevation = isSun ? sky.sunElevation : sky.moonElevation;
  const raised =
    LOWEST_LIGHT +
    LOWEST_EASE * Math.log(1 + Math.exp((elevation - LOWEST_LIGHT) / LOWEST_EASE));
  const flat = Math.cos(raised * RADIANS) / Math.max(1e-6, Math.hypot(from[0], from[2]));
  sky.lightDirection[0] = from[0] * flat;
  sky.lightDirection[1] = Math.sin(raised * RADIANS);
  sky.lightDirection[2] = from[2] * flat;
  const strength = isSun ? sky.sunIntensity : sky.moonIntensity;
  const colour = isSun ? sky.sunColor : sky.moonColor;
  for (let i = 0; i < 3; i++) {
    const direct = ((colour[i] ?? 0) * strength) / (NOON_SUN[i] ?? 1);
    const ambient = ((sky.ambientColor[i] ?? 0) * sky.ambientIntensity) / 0.53;
    sky.sunshine[i] = direct;
    // Niskie słońce muska poziome powierzchnie, więc oświetla je słabiej.
    sky.level[i] = 0.68 * direct * (0.3 + (0.8 * from[1]) / 0.86) + 0.32 * ambient;
  }
}
