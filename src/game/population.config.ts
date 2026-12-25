import { GAME_SCALE } from './gameScale.js';
import type { LaserConfig } from './npc/medusaHunter.js';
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
  /** Wysokość środka kopuły nad podłożem. Ramiona sięgają niżej o 1 m razy skala MEDUSY. */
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
  laser: LaserConfig;
  /** Jedna pętla patrolu na jednostkę. Liczba tras to liczba MEDUS. */
  routes: readonly (readonly (readonly [x: number, z: number])[])[];
}

export const MEDUSA: MedusaConfig = {
  // Wysokość lotu, odstęp i kołysanie rosną z modelem. Prędkość zostaje.
  flightHeight: 2.35 * GAME_SCALE.medusas,
  clearance: 1.35 * GAME_SCALE.medusas,
  speed: [0.85, 1.35],
  acceleration: 0.6,
  turnSpeed: 75,
  bobHeight: 0.1 * GAME_SCALE.medusas,
  bobPeriod: [4.5, 7.5],
  flyTime: [7, 15],
  hoverTime: [0.8, 2],
  scanTime: [6, 11],
  eyePitch: 30,
  // Pix biegnie 3,3 m/s, więc z brzegu zasięgu ucieka przed pierwszym strzałem.
  laser: { detectRange: 6.5, escapeRange: 8, aimTime: 1.4, reloadTime: 1.8, loseTime: 0.5 },
  routes: [
    // Północny zachód, w zatoce sterty Z02.
    [
      [-24.5, -33],
      [-18, -35],
      [-16.5, -24],
      [-20, -28],
    ],
    // Środek północy.
    [
      [-4, -36],
      [-2, -27],
      [10, -14],
      [-4, -16],
    ],
    // Platforma w prawym górnym rogu.
    [
      [27, -32],
      [36, -40],
      [41, -37],
      [33, -27],
    ],
    // Zachód i środek mapy, na północ od sterty Z11.
    [
      [-23.5, -6.5],
      [-10, -8.5],
      [-9, -15],
      [-15, -12.5],
    ],
    // Środek wschodu, okolice startu Pixa.
    [
      [8, 2],
      [25, 1],
      [22.5, 12],
      [20, 4],
    ],
    // Południe, od zachodniej ściany po otoczenie kontenera.
    [
      [-26, 39.5],
      [-9, 26],
      [2, 32],
      [1, 38],
    ],
  ],
};

/** Stałe identyfikatory kotów. Z nich będą korzystać przyszłe misje. */
export type CatId = 'CAT_01' | 'CAT_02' | 'CAT_03' | 'CAT_04' | 'CAT_05' | 'CAT_06';

/** Koło, po którym kot swobodnie chodzi. Jego środek to także miejsce startu. */
export interface Territory {
  x: number;
  z: number;
  radius: number;
}

export interface CatConfig {
  id: CatId;
  home: Territory;
  /** Co kot robi w chwili uruchomienia gry. */
  start: 'idle' | 'walk' | 'run' | 'sit' | 'sleep';
  /** Jak często wybiera dane zajęcie. Liczy się stosunek tych liczb, a nie ich suma. */
  habits: { walk: number; run: number; sit: number; sleep: number };
  /** Przerwa na stojąco między zajęciami oraz czas siedzenia i snu. */
  idleTime: Range;
  sitTime: Range;
  sleepTime: Range;
  /** Odstęp między machnięciami ogonem. */
  tailEvery: Range;
}

/** Ustawienia wspólne dla wszystkich kotów. */
export const CAT_MOTION = {
  walkSpeed: 0.2,
  runSpeed: 0.75,
  blinkEvery: [1.8, 6] as Range,
  /** Kot omija węższe miejsca, żeby Pix zawsze mógł go minąć. Odległość od ścian w metrach. */
  clearance: 1,
  /** Odstęp trasy kota od mebli, Pixa i innych kotów. W domu Patcha koty chodzą między meblami. */
  bodyGap: 0.5,
};

export const CATS: readonly CatConfig[] = [
  {
    // Biały, ciekawski: często spaceruje. Okolice startu Pixa.
    id: 'CAT_01',
    home: { x: 19, z: 2.5, radius: 5 },
    start: 'walk',
    habits: { walk: 64, run: 10, sit: 16, sleep: 10 },
    idleTime: [1.5, 4],
    sitTime: [5, 12],
    sleepTime: [12, 24],
    tailEvery: [4, 12],
  },
  {
    // Czarny, spokojny: częściej siedzi. Północny zachód, przed domem Patcha.
    id: 'CAT_02',
    home: { x: -42, z: -38.5, radius: 4 },
    start: 'sit',
    habits: { walk: 24, run: 4, sit: 58, sleep: 14 },
    idleTime: [2.5, 7],
    sitTime: [35, 80],
    sleepTime: [14, 28],
    tailEvery: [5, 14],
  },
  {
    // Rudy, energiczny: częściej biega. Platforma w prawym górnym rogu.
    id: 'CAT_03',
    home: { x: 38, z: -36, radius: 6 },
    start: 'run',
    habits: { walk: 28, run: 52, sit: 12, sleep: 8 },
    idleTime: [0.8, 2.8],
    sitTime: [4, 9],
    sleepTime: [10, 18],
    tailEvery: [3, 9],
  },
  {
    // Trójkolorowy, często zmienia miejsce. Zachodnia część środka mapy.
    id: 'CAT_04',
    home: { x: -20.5, z: -8.5, radius: 5.5 },
    start: 'idle',
    habits: { walk: 66, run: 22, sit: 8, sleep: 4 },
    idleTime: [0.6, 2],
    sitTime: [3, 7],
    sleepTime: [9, 16],
    tailEvery: [4, 11],
  },
  {
    // Niebieski, spokojny: częściej śpi. Południowy zachód.
    id: 'CAT_05',
    home: { x: -15.2, z: 32, radius: 4 },
    start: 'sleep',
    habits: { walk: 24, run: 4, sit: 14, sleep: 58 },
    idleTime: [2.5, 6],
    sitTime: [7, 16],
    sleepTime: [50, 110],
    tailEvery: [6, 15],
  },
  {
    // Fioletowy, aktywny: często porusza ogonem. Plac przed kontenerem RESTORE.
    id: 'CAT_06',
    home: { x: 31, z: 37.5, radius: 4.5 },
    start: 'idle',
    habits: { walk: 48, run: 26, sit: 18, sleep: 8 },
    idleTime: [2, 5],
    sitTime: [4, 10],
    sleepTime: [10, 20],
    tailEvery: [0.6, 3],
  },
];

export interface MolConfig {
  /** Identyfikator jaskini z pliku układu, po której pokojach spaceruje. */
  cave: string;
  walkSpeed: number;
  restTime: Range;
  /** Szansa, że kolejne miejsce wypadnie w drugim pokoju. */
  changeRoom: number;
  /** Przerwa między pracą przy komputerze i czas pracy. */
  deskEvery: Range;
  deskTime: Range;
}

export const MOL: MolConfig = {
  cave: 'C01',
  walkSpeed: 0.36,
  restTime: [2.5, 9],
  changeRoom: 0.45,
  deskEvery: [35, 75],
  deskTime: [22, 45],
};

/** VAULT-07 siedzi 2,6 metra za punktem GUARDIAN, plecami tuż przed stertą Z01. */
export const GUARDIAN: PlacementConfig & { obstacleRadius: number } = {
  anchor: 'GUARDIAN',
  offset: { x: -0.85, z: -2.6 },
  yawDegrees: 8,
  obstacleRadius: 0.75 * GAME_SCALE.guardian,
};

/** Kontener RESTORE. Drzwi są po stronie przodu, więc yaw 0 kieruje je w lewy dół ekranu. */
export const CONTAINER: PlacementConfig = {
  anchor: 'CHEST',
  offset: { x: 0, z: 1.2 },
  yawDegrees: 0,
};
