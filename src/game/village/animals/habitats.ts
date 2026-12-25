import { WATER_LEVEL } from '../climate.js';
import type { Home } from './creature.js';
import type { Hive, Loop, Nest } from './fliers.js';
import type { Pond } from './fish.js';
import type { Paddock, Trunk } from './beasts.js';
import type { Perch } from './poultry.js';

/**
 * Siedliska. Te same liczby ma tools/village/farm.py, które stawia płoty, kurnik i budę.
 * Obejście leży przy stodole C, krowy pasą się na łące obok szafy, a reszta mieszka tam, gdzie ma kwiaty albo wodę.
 */
export const YARD: Home = { x: 49.4, z: 37, r: 3.6 };
export const PERCH: Omit<Perch, 'top'> & { above: number } = { x: 48.6, z: 33.4, above: 1, yaw: 0, from: { x: 48.6, z: 34.35 } };
export const KENNEL: Home = { x: 62.6, z: 30.2, r: 3 };
export const PASTURE: Home = { x: -53, z: 62, r: 8 };
export const PADDOCK: Paddock = { x0: 33.4, z0: 9, x1: 45.4, z1: 27 };
/** Trasa kaczek: łagodny brzeg na północ od pomostu, płytka zatoka i z powrotem. */
export const DUCK_LOOP: readonly (readonly [number, number])[] = [
  [67.6, -21], [69.8, -19.5], [73, -20.5], [76.5, -18], [79, -22], [77, -27], [73, -28.5], [70, -25.5], [67.8, -23.4],
];
export const NEST: Omit<Nest, 'y'> & { above: number } = { x: -3.5, z: -19, above: 6.4, meadows: [[-15, 27], [8, -14], [-22, -14]] };
/** Żaby na brzegu: miejsce i kierunek wody. */
export const FROG_SPOTS: readonly { x: number; z: number; yaw: number }[] = [
  { x: 70.2, z: -11.4, yaw: 1.95 }, { x: 69.5, z: 4, yaw: 1.82 }, { x: 27.4, z: 0.8, yaw: -2 }, { x: 70.8, z: -20.2, yaw: 1.17 },
];
/** Ule stoją rzędem za domem 07. Wylot leży pod pierwszą szufladą. */
export const HIVES: readonly (Omit<Hive, 'y'> & { above: number })[] = [-32.7, -30, -27.3, -24.6].map((x) => ({ x, z: 40.34, yaw: 0, above: 0.42 }));
export const PONDS: readonly Pond[] = [{ x: 74, z: -14.5, r: 3.4 }, { x: 75, z: 1.5, r: 3.6 }];
export const TRUNKS: readonly Pick<Trunk, 'x' | 'z'>[] = [{ x: -32, z: -7 }, { x: 37, z: 30 }, { x: 14, z: 30 }];
export const BURROWS: readonly Home[] = [{ x: -44.5, z: -11, r: 3.5 }, { x: -13, z: 11.5, r: 3.5 }, { x: 55, z: -4, r: 3.5 }];
export const GLADES: readonly Home[] = [{ x: 70.5, z: -4, r: 4.5 }, { x: 17, z: -14.5, r: 3.5 }, { x: -30, z: -10, r: 5 }];
/** Ósemki jaskółek leżą nad łąką i polem, wyżej niż dachy, druty i korony na trasie. */
export const LOOPS: readonly Loop[] = [{ x: -58, z: 52, rx: 17, rz: 9, high: 11.5 }, { x: 46, z: 12, rx: 16, rz: 10, high: 13.5 }];
export const SIZES = {
  kura: 1.05, kogut: 1.05, pies: 1.15, krowa: 1, kon: 1.05, kaczka: 1, bocian: 1, zaba: 1.25, motyl: 1.9, pszczola: 2.1, ryba: 1.1, wiewiorka: 1.7, jez: 1.5, swietlik: 2.4, jaskolka: 1.5,
} as const;
export type Species = keyof typeof SIZES;
export const WATER = WATER_LEVEL;
