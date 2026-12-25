import type { WorldId } from '../../game/chapter.js';
import type { MapPoint } from './mapState.js';

/** Znacznik gracza ma osobny zapis dla każdego świata, bo mapy mają własne współrzędne. */
const KEY = 'kernel-3d-waypoint';
/** Tak blisko w metrach znacznik jest osiągnięty i znika. */
export const REACHED = 2.5;

type Saved = Partial<Record<WorldId, MapPoint>>;

/** Uszkodzony zapis nie daje znacznika, ale nie psuje mapy. */
export function parseWaypoints(text: string | null): Saved {
  try {
    const saved: unknown = JSON.parse(text ?? '{}');
    if (typeof saved !== 'object' || saved === null) {
      return {};
    }
    const result: Saved = {};
    for (const world of ['the-bin', 'pierwszy-oddech'] as const) {
      const point = (saved as Record<string, unknown>)[world];
      const { x, y, z } = (typeof point === 'object' && point !== null ? point : {}) as Record<string, unknown>;
      if ([x, y, z].every((value) => typeof value === 'number' && Number.isFinite(value))) {
        result[world] = { x: x as number, y: y as number, z: z as number };
      }
    }
    return result;
  } catch {
    return {};
  }
}

/** Jeden znacznik, który gracz stawia na dużej mapie. Zapis bez pamięci przeglądarki działa do końca gry. */
export class Waypoint {
  readonly #world: WorldId;
  #point: MapPoint | undefined;

  constructor(world: WorldId) {
    this.#world = world;
    this.#point = this.#load()[world];
  }

  get point(): MapPoint | undefined {
    return this.#point;
  }

  set point(point: MapPoint | undefined) {
    this.#point = point;
    try {
      // Pole undefined znika z JSON, więc usunięty znacznik nie zostawia śladu.
      localStorage.setItem(KEY, JSON.stringify({ ...this.#load(), [this.#world]: point }));
    } catch {
      // Tryb prywatny przeglądarki może nie pozwalać na zapis.
    }
  }

  #load(): Saved {
    try {
      return parseWaypoints(localStorage.getItem(KEY));
    } catch {
      return {};
    }
  }
}
