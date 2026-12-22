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
  medusas: readonly MapPoint[];
}

export type PlaceId = 'home' | 'edge' | 'corner' | 'container';

/** Stałe miejsca, które mapa podpisuje. Podaje je gra, bo zna ich położenie. */
export type MapPlaces = Readonly<Record<PlaceId, MapPoint>>;

/** Miejsce, w którym leży cel misji. */
export const PLACE_OF_GOAL: Readonly<Record<GoalId, PlaceId>> = {
  mol: 'home',
  note: 'edge',
  guardian: 'corner',
  plate: 'corner',
  block: 'corner',
  container: 'container',
  module: 'container',
};

export function metresBetween(a: MapPoint, b: MapPoint): number {
  return Math.round(Math.hypot(a.x - b.x, a.z - b.z));
}

/** Adres pliku z katalogu assets/map. */
export function mapFile(name: string): string {
  return `${import.meta.env.BASE_URL}assets/map/${name}`;
}
