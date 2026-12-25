import type { TextKey } from '../../i18n/index.js';
import type { GoalId } from '../../game/story/quests.js';

export interface MapPoint {
  x: number;
  y: number;
  z: number;
}

/** Co mapy pokazują w tej chwili. Wysokość `y` to podłoga, a u MEDUS wysokość lotu. */
export interface MapState {
  pix: MapPoint & { yaw: number };
  goal: MapPoint | undefined;
  /** Cel misji drukarki. Mapy pokazują go zawsze, obok celu głównego. */
  quest?: (MapPoint & { name: TextKey }) | undefined;
  /** Medusy wykryte przez sowę. `fade` od 1 do 0 to świeżość znacznika. */
  medusas: readonly (MapPoint & { fade?: number })[];
  /** Znacznik postawiony przez gracza na dużej mapie. */
  waypoint?: MapPoint | undefined;
  /** Wysokość podłogi. Dzięki niej znacznik staje dokładnie tam, gdzie kliknął gracz. */
  floor?: (x: number, z: number) => number;
}

/** Miejsca podpisane na mapie: najpierw z The Bin, potem ze wsi. */
export type PlaceId =
  | 'home'
  | 'edge'
  | 'corner'
  | 'container'
  | 'cabinet'
  | 'linden'
  | 'well'
  | 'inn'
  | 'shop'
  | 'bakery'
  | 'workshop'
  | 'farm'
  | 'boat'
  | 'mill'
  | 'bridge'
  | 'echo'
  | 'pier'
  | 'island';

/** Stałe miejsca, które mapa podpisuje. Podaje je gra, bo zna ich położenie. */
export type MapPlaces = Readonly<Partial<Record<PlaceId, MapPoint>>>;

/** Miejsce, w którym leży cel misji. */
export const PLACE_OF_GOAL: Readonly<Record<GoalId, PlaceId>> = {
  mol: 'home',
  note: 'edge',
  guardian: 'corner',
  bench: 'home',
  container: 'container',
  module: 'container',
  panel: 'home',
};

export function metresBetween(a: MapPoint, b: MapPoint): number {
  return Math.round(Math.hypot(a.x - b.x, a.z - b.z));
}

/** Adres pliku z katalogu assets/map. */
export function mapFile(name: string): string {
  return `${import.meta.env.BASE_URL}assets/map/${name}`;
}
