import type { Area, Cave, LocalLight } from '../layout.js';

/**
 * Skrzydło drugiej dolnej jaskini (C03): korytarz w lewo od wejścia i gabinet na jego końcu. Nie ma
 * go w paczce mapy, więc żyje obok niej i przetrwa ponowny import. Metry w układzie mapy.
 */
export const HALL: Area = { minX: 44.5, maxX: 46.9, minZ: 16.2, maxZ: 45 };
export const ROOM: Area = { minX: 44.5, maxX: 57, minZ: 45, maxZ: 57 };
export const WING_FLOOR = 0;
/** Wysokość dachu. Wyżej zostaje hałda z mapy, która przykrywa skrzydło z zewnątrz. */
export const WING_TOP = 3.1;

export const HALL_CAVE = 'C03-hall';
export const ROOM_CAVE = 'C03-office';

/** Bryły, z których gra wycina hałdy i ścianę mapy. Te same liczby zna shader i siatka ruchu. */
export const CUTS: readonly (Area & { top: number; bottom?: number })[] = [
  // Próg: tu ściana jaskini zasłaniała wejście do korytarza.
  { minX: 44.72, maxX: 46.8, minZ: 15.95, maxZ: 16.6, top: 3, bottom: 0.03 },
  { minX: 44.1, maxX: 47.2, minZ: 16.45, maxZ: 45.1, top: 3.34 },
  { minX: 44.1, maxX: 57.35, minZ: 44.6, maxZ: 57.35, top: 3.44 },
];

const cave = (id: string, name: string, area: Area, threshold: Cave['threshold'], reveal?: Area): Cave => ({
  ...(reveal === undefined ? {} : { reveal }),
  id,
  groups: new Set(),
  areas: [area],
  rooms: [{ ...area, name }],
  threshold,
});

/** Korytarz i gabinet odsłaniają się osobno, tak jak sąsiednie jaskinie. */
export const WING_CAVES: readonly Cave[] = [
  // Skręt w lewo widać już z progu jaskini.
  cave(HALL_CAVE, 'K', HALL, { x: 45.7, z: 16.4 }, { minX: 43.2, maxX: 47.6, minZ: 13.4, maxZ: 16.4 }),
  // Gabinet odsłania się, zanim Pix przejdzie próg.
  cave(ROOM_CAVE, 'G', ROOM, { x: 45.7, z: 45.2 }, { minX: HALL.minX, maxX: HALL.maxX, minZ: 38, maxZ: 45.2 }),
];

/** Podłoga skrzydła dla siatki ruchu. Korytarz zachodzi na przedsionek jaskini i na gabinet. */
export function wingFloor(): number[] {
  const y = WING_FLOOR;
  return [
    { ...HALL, minZ: 15.9, maxZ: 45.2, maxX: HALL.maxX, minX: HALL.minX + 0.22 },
    { ...ROOM, minX: ROOM.minX + 0.1, minZ: ROOM.minZ + 0.08 },
  ].flatMap(({ minX, maxX, minZ, maxZ }) => [
    ...[minX, y, minZ, minX, y, maxZ, maxX, y, maxZ],
    ...[minX, y, minZ, maxX, y, maxZ, maxX, y, minZ],
  ]);
}

/** Tyle miejsca zostaje Pixowi od osi korytarza do ścian. */
const HALL_LANE = { minX: 45.35, maxX: 46.1 } as const;

/** Kliknięcie przy ścianie albo na progu wąskiego korytarza prowadzi na jego środek. */
export function intoHall<P extends { x: number; z: number }>(point: P): P {
  const { x, z } = point;
  const isInHall = x > HALL.minX - 0.3 && x < HALL.maxX + 0.5 && z > HALL.minZ && z < HALL.maxZ;
  return isInHall ? { ...point, x: Math.max(HALL_LANE.minX, Math.min(HALL_LANE.maxX, x)) } : point;
}

export const isCut = (x: number, z: number): boolean =>
  CUTS.some(({ minX, maxX, minZ, maxZ }) => x > minX && x < maxX && z > minZ && z < maxZ);

/** Awaryjne lampy korytarza i gabinetu. Gabinet dostaje jasne światło dopiero po naprawie. */
export const WING_LIGHTS: readonly LocalLight[] = [
  { x: 45.4, y: 2, z: 22, rgb: [1, 0.55, 0.24], range: 6, isEnclosed: true, strength: 0.7 },
  { x: 45.4, y: 2, z: 31, rgb: [1, 0.55, 0.24], range: 6, isEnclosed: true, strength: 0.55 },
  { x: 45.4, y: 2, z: 40, rgb: [1, 0.55, 0.24], range: 6, isEnclosed: true, strength: 0.7 },
  { x: 48.5, y: 2.2, z: 47.5, rgb: [1, 0.5, 0.22], range: 8, isEnclosed: true, strength: 0.6 },
];
