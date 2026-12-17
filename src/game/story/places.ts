import type { Vec2 } from '../movement.js';

/** Miejsca misji na mapie, w metrach. Zmiana liczby od razu przesuwa przedmiot. */
export const PLACES = {
  /** Kartka z pierwszą cyfrą: Krawędź Kosza, na wschód od domu Móla. */
  note: { x: -5, z: -43.8 },
  /** Płyta zasilania obok strażnika. */
  plate: { x: 45.3, z: -50.6 },
  /** Bloki danych rozrzucone po platformie strażnika. */
  blocks: [
    { x: 30.4, z: -51 },
    { x: 30, z: -42.5 },
    { x: 53, z: -41 },
  ],
  /** Miejsce startu nowej gry w domu Móla. */
  wakeUp: { x: -43.6, z: -56.4, yaw: -Math.PI / 4 },
} as const;

/** Miejsca trzech bloków na płycie, względem jej środka. */
export const PLATE_SLOTS: readonly Vec2[] = [
  { x: -0.2, z: 0.16 },
  { x: 0.2, z: 0.16 },
  { x: 0, z: -0.2 },
];
