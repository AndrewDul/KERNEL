import type { Range } from './random.js';

/**
 * Ustawienia mieszkańców mapy. Odległości są w metrach, czasy w sekundach, kąty w stopniach.
 * Układ współrzędnych jest taki jak w modelu mapy: x w prawo i w dół ekranu, z w lewo i w dół,
 * a środek mapy to (0, 0). Punkt planu [u, v] to x = u − 62,5 i z = v − 62,5.
 */

export interface PlacementConfig {
  /** Nazwa punktu z pliku The_Bin_layout.json. */
  anchor: string;
  /** Przesunięcie względem tego punktu. */
  offset: { x: number; z: number };
  /** Obrót: 0 to przód w stronę +Z (lewy dół ekranu), 90 w stronę +X (prawy dół). */
  yawDegrees: number;
}

export interface MedusaConfig {
  /** Wysokość środka kopuły nad podłożem. Ramiona sięgają metr niżej. */
  flightHeight: number;
  /** Najmniejsza odległość środka trasy od ścian, zwałów i kontenera. */
  clearance: number;
  /** Własna prędkość każdej jednostki losowana z tego przedziału. */
  speed: Range;
  acceleration: number;
  /** Największa prędkość obrotu w stopniach na sekundę. */
  turnSpeed: number;
  /** Powolne unoszenie i opadanie dodane do ruchu z animacji. */
  bobHeight: number;
  bobPeriod: Range;
  /** Czas lotu między postojami, zawisu przed skanem i po nim oraz skanowania. */
  flyTime: Range;
  hoverTime: Range;
  scanTime: Range;
  /** Pochylenie oka podczas skanu, żeby czerwony promień sięgał podłoża przed jednostką. */
  eyePitch: number;
  /** Jedna pętla patrolu na jednostkę. Liczba tras to liczba MEDUS. */
  routes: readonly (readonly (readonly [x: number, z: number])[])[];
}

export const MEDUSA: MedusaConfig = {
  flightHeight: 2.35,
  clearance: 1.35,
  speed: [0.85, 1.35],
  acceleration: 0.6,
  turnSpeed: 75,
  bobHeight: 0.1,
  bobPeriod: [4.5, 7.5],
  flyTime: [7, 15],
  hoverTime: [0.8, 2],
  scanTime: [6, 11],
  eyePitch: 30,
  routes: [
    // Północny zachód, na południe od domu Móla.
    [
      [-39, -39],
      [-24, -40],
      [-18, -30],
      [-32, -29],
    ],
    // Środek północy.
    [
      [-8, -33],
      [2, -27],
      [10, -14],
      [-4, -16],
    ],
    // Platforma w prawym górnym rogu.
    [
      [22, -38],
      [36, -40],
      [46, -32],
      [32, -29],
    ],
    // Zachód i środek mapy.
    [
      [-25, -10],
      [-10, -6],
      [-12, 8],
      [-28, 10],
    ],
    // Środek wschodu, okolice startu Pixa.
    [
      [10, 2],
      [25, 1],
      [22, 13],
      [8, 16],
    ],
    // Południe, od zachodniej ściany po otoczenie kontenera.
    [
      [-28, 36],
      [-14, 24],
      [2, 32],
      [-12, 38],
    ],
  ],
};

export interface CatConfig {
  /** Obszar spacerów: koło wokół domu kota. */
  home: { x: number; z: number; radius: number };
  walkSpeed: number;
  runSpeed: number;
  idleTime: Range;
  sitTime: Range;
  sleepTime: Range;
  blinkEvery: Range;
  tailEvery: Range;
}

export const CAT: CatConfig = {
  home: { x: 19, z: 2.5, radius: 5 },
  walkSpeed: 0.2,
  runSpeed: 0.75,
  idleTime: [1.5, 5],
  sitTime: [5, 14],
  sleepTime: [12, 28],
  blinkEvery: [1.8, 6],
  tailEvery: [4, 12],
};

export interface MolConfig {
  /** Identyfikator jaskini z pliku układu, po której pokojach spaceruje. */
  cave: string;
  walkSpeed: number;
  restTime: Range;
  /** Szansa, że kolejne miejsce wypadnie w drugim pokoju. */
  changeRoom: number;
}

export const MOL: MolConfig = {
  cave: 'C01',
  walkSpeed: 0.36,
  restTime: [2.5, 9],
  changeRoom: 0.45,
};

/** VAULT-07 siedzi trzy metry za punktem GUARDIAN, bo tam zwał elektrośmieci podpiera mu plecy. */
export const GUARDIAN: PlacementConfig & { obstacleRadius: number } = {
  anchor: 'GUARDIAN',
  offset: { x: -0.85, z: -3.02 },
  yawDegrees: 8,
  obstacleRadius: 0.75,
};

/** Kontener RESTORE. Drzwi są po stronie przodu, więc yaw 0 kieruje je w lewy dół ekranu. */
export const CONTAINER: PlacementConfig = {
  anchor: 'CHEST',
  offset: { x: 0, z: 1.2 },
  yawDegrees: 0,
};
