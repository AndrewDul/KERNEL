import type { CharacterId } from '../game/npc/characters/cast.js';
import type { ViewerState } from './characterViewer.js';

/**
 * Ujęcia, na których reżyser artystyczny zatwierdził Echo, Szóstkę i Hosta. Nowa postać ma być
 * pokazana dokładnie tak samo, żeby dało się ją porównać. Wartości są zapisem tamtych zdjęć,
 * więc nie wolno ich poprawiać. Obrazy robi tools/characters/studio.ts.
 */

type Change = Partial<ViewerState>;
/** Podpis, ustawienia podglądu i czas ruchu przed zdjęciem w sekundach. */
export type Shot = readonly [label: string, change: Change, seconds?: number];

export interface Board {
  columns: number;
  /** Wymiary jednego zdjęcia w pikselach. */
  width: number;
  height: number;
  shots: readonly Shot[];
}

/** Kadry zależne od budowy postaci, w metrach gry. */
export interface Framing {
  /** Wysokość całej postaci z uszami i laską, a nie wysokość z `cast.ts`. */
  tall: number;
  head: { aim: number; zoom: number };
  hand: { aim: number; zoom: number; yaw: number };
  /** Kadr planszy min. */
  mood: { aim: number; zoom: number };
}

export const FRAMING: Readonly<Record<CharacterId, Framing>> = {
  echo: {
    tall: 2.5,
    head: { aim: 2.15, zoom: 0.8 },
    hand: { aim: 1.35, zoom: 1, yaw: 40 },
    mood: { aim: 2.1, zoom: 1.15 },
  },
  merchant: {
    tall: 2.45,
    head: { aim: 1.72, zoom: 1.05 },
    hand: { aim: 1, zoom: 1, yaw: 30 },
    mood: { aim: 1.62, zoom: 1.05 },
  },
  innkeeper: {
    tall: 2.2,
    head: { aim: 1.75, zoom: 1 },
    hand: { aim: 1, zoom: 1.1, yaw: 30 },
    mood: { aim: 1.72, zoom: 1.05 },
  },
};

const CAST_ORDER = ['echo', 'merchant', 'innkeeper'] as const;
const MOODS = [
  'Neutral',
  'Happy',
  'Sad',
  'Curious',
  'Surprised',
  'Thinking',
  'Suspicious',
  'Annoyed',
  'Excited',
  'Talking',
  'Listening',
  'Sleeping',
] as const;

/** Wspólny początek każdej planszy, żeby wynik nie zależał od poprzedniej. */
const CLEAN: Change = {
  withPix: false,
  isPixWalking: false,
  camera: 'orbita',
  light: 'studio',
  view: 'Obraz gry',
  hasSkeleton: false,
  isPaused: false,
  speed: 1,
  emotion: '',
  clip: 'Idle',
  hour: 13,
  turn: 0,
  gaze: false,
  lod: 0,
};

/** Dziesięć ujęć jednej postaci: wszystkie strony, twarz, dłoń, nogi i noc. */
export function controlBoard(who: CharacterId, framing = FRAMING[who]): Board {
  const { tall, head, hand } = framing;
  const shot = (yaw: number, change: Change = {}): Change => ({
    ...CLEAN,
    who,
    tilt: 5,
    yaw,
    zoom: tall * 1.18,
    aim: tall / 2,
    ...change,
  });
  return {
    columns: 5,
    width: 560,
    height: 700,
    shots: [
      ['przód', shot(0)],
      ['tył', shot(180)],
      ['lewa strona', shot(90)],
      ['prawa strona', shot(-90)],
      ['3/4', shot(35, { tilt: 14 })],
      ['góra', shot(0, { tilt: 86, zoom: 2.4, aim: tall * 0.6 })],
      ['twarz', shot(12, head)],
      ['dłoń i staw', shot(hand.yaw, { zoom: hand.zoom, aim: hand.aim })],
      ['nogi', shot(28, { zoom: 1, aim: 0.42 })],
      ['noc 0:30', shot(30, { light: 'pora dnia', hour: 0.5, tilt: 14 })],
    ],
  };
}

const TOGETHER: Change = { ...CLEAN, who: 'all', withPix: true, lod: -1 };

/** Wszyscy obok Pixa, na wprost, w tym samym świetle. */
const LINE_UP: Board = {
  columns: 1,
  width: 2000,
  height: 900,
  shots: [['', { ...TOGETHER, yaw: 0, tilt: 6, zoom: 3.6, aim: 1.3 }]],
};

const IN_GAME: Change = { ...TOGETHER, camera: 'gra', light: 'pora dnia', zoom: 6, aim: 1.1 };

/** Kamera gry o różnych porach oraz kadr startowy i największe oddalenie. */
const GAME: Board = {
  columns: 2,
  width: 1000,
  height: 640,
  shots: [
    ['godz. 13, kadr 6 m', IN_GAME],
    ['godz. 0:30', { ...IN_GAME, hour: 0.5 }],
    ['godz. 5 (świt)', { ...IN_GAME, hour: 5 }],
    ['godz. 20:30 (zachód)', { ...IN_GAME, hour: 20.5 }],
    ['kadr startowy 12,5 m', { ...IN_GAME, zoom: 12.5 }],
    ['największe oddalenie 34 m', { ...IN_GAME, zoom: 34 }],
  ],
};

const POSE: Change = { ...CLEAN, tilt: 8 };

/** Pozy z obrazów referencyjnych i zbliżenia. Druga połowa pary trwa dalej w tym samym ruchu. */
const POSES: Board = {
  columns: 4,
  width: 640,
  height: 800,
  shots: [
    ['Echo', { ...POSE, who: 'echo', yaw: -28, zoom: 2.95, aim: 1.25 }, 2],
    ['Echo, twarz', { yaw: -12, zoom: 0.85, aim: 2.1 }, 0.1],
    [
      'Szóstka z chipem',
      { ...POSE, who: 'merchant', clip: 'ShowItem', yaw: -30, zoom: 2.8, aim: 1.15 },
      2.1,
    ],
    ['z bliska', { yaw: -22, zoom: 1.35, aim: 1.65 }, 0.05],
    [
      'Host nalewa piwo',
      { ...POSE, who: 'innkeeper', clip: 'PourBeer', yaw: -22, tilt: 24, zoom: 2.5, aim: 1.05 },
      4.6,
    ],
    ['strumień i kufel', { yaw: -22, tilt: 40, zoom: 1.1, aim: 1 }, 0.1],
    ['Host podaje piwo', { yaw: -22, tilt: 16, zoom: 2.5, aim: 1.05 }, 4],
    [
      'Szóstka, pewna siebie',
      { ...POSE, who: 'merchant', clip: 'HandsOnHips', yaw: -35, zoom: 2.8, aim: 1.15 },
      1.6,
    ],
  ],
};

/** Te same postacie w trzech wariantach szczegółowości. */
const LEVELS: Board = {
  columns: 9,
  width: 300,
  height: 460,
  shots: CAST_ORDER.flatMap((who) =>
    [0, 1, 2].map((lod): Shot => {
      const { tall } = FRAMING[who];
      return [
        `${who} LOD${String(lod)}`,
        { ...POSE, who, lod, yaw: 25, zoom: tall * 1.15, aim: tall / 2 },
      ];
    }),
  ),
};

/** Dwanaście min każdej postaci. */
const FACES: Board = {
  columns: 6,
  width: 330,
  height: 300,
  shots: CAST_ORDER.flatMap((who) =>
    MOODS.map((emotion): Shot => [
      emotion,
      { ...CLEAN, who, emotion, yaw: 12, tilt: 10, lod: -1, ...FRAMING[who].mood },
      1.5,
    ]),
  ),
};

/** Nazwy plików zatwierdzonych plansz i ich ustawienia. Plansza `wies` powstaje we wsi. */
export const BOARDS: Readonly<Record<string, Board>> = {
  kontrola_echo: controlBoard('echo'),
  kontrola_merchant: controlBoard('merchant'),
  kontrola_innkeeper: controlBoard('innkeeper'),
  wspolne_studio: LINE_UP,
  wspolne_gra: GAME,
  pozy: POSES,
  lod: LEVELS,
  emo: FACES,
};
