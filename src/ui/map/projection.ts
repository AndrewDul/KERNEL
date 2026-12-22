import type { Vec2 } from '../../game/movement.js';
import { ELEVATION_SIN } from '../../game/view.js';

/**
 * Obraz mapy (assets/map) to jeden kadr kamery gry obejmujący cały Kosz. Kamera gry nigdy się
 * nie obraca, więc ten sam obraz wygląda jak model 3D na dużej mapie i na mini mapce.
 * Zapisuje go src/dev/mapBaker.ts, który korzysta z tych samych liczb.
 */
export const MAP_VIEW = {
  /** Wymiary kadru w metrach. */
  width: 190,
  height: 128,
  /** Punkt w środku kadru leży nad środkiem mapy na tej wysokości. */
  focusY: 6,
} as const;

/** Wysokości zapisane w obrazie wysokości od 1 do 255. Zero oznacza puste miejsce. */
export const MAP_HEIGHTS = { lowest: -6, span: 32 } as const;

/** Makieta jest odcięta na tych liniach, żeby bliższe ściany nie zasłaniały środka. */
export const MAP_EDGES = { near: 62, far: -66, bottom: -5 } as const;

/** Ile metrów w górę kadru daje metr wysokości w świecie. */
export const RISE = Math.sqrt(1 - ELEVATION_SIN * ELEVATION_SIN);

/** Przesunięcie na ekranie w metrach kadru: `x` w prawo, `y` w dół. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** Położenie punktu świata względem punktu (0, 0, 0). */
export function toScreen(x: number, y: number, z: number): ScreenPoint {
  return {
    x: (x - z) * Math.SQRT1_2,
    y: (x + z) * Math.SQRT1_2 * ELEVATION_SIN - y * RISE,
  };
}

/** Położenie punktu świata na obrazie mapy: od 0 do 1 w prawo i w dół. */
export function toMap(x: number, y: number, z: number): ScreenPoint {
  const at = toScreen(x, y - MAP_VIEW.focusY, z);
  return { x: 0.5 + at.x / MAP_VIEW.width, y: 0.5 + at.y / MAP_VIEW.height };
}

/** Kierunek po podłodze jako kąt na ekranie: 0 w prawo, dodatni w dół. */
export function screenAngle({ x, z }: Vec2): number {
  const at = toScreen(x, 0, z);
  return Math.atan2(at.y, at.x);
}
