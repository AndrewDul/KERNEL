import { screenToPlane, type ViewArea } from './view.js';

export interface GroundHit {
  x: number;
  y: number;
  z: number;
}

const HIGHEST = 13.5;
const STEP = 0.05;

/**
 * Miejsce mapy wskazane w kadrze. Idzie wzdłuż promienia widzenia od góry, aż trafi
 * w powierzchnię, więc podjazd, platforma i zwały są wskazywane dokładnie.
 */
export function pickGround(
  view: ViewArea,
  sx: number,
  sy: number,
  /** Wysokość widocznej powierzchni w miejscu promienia na wysokości `rayY`. */
  surfaceHeight: (x: number, z: number, rayY: number) => number,
): GroundHit {
  for (let y = HIGHEST; y > 0; y -= STEP) {
    const { x, z } = screenToPlane(view, sx, sy, y);
    const height = surfaceHeight(x, z, y);
    if (height >= y) {
      // Ściana jest wyższa od promienia, więc trafienie leży na jej boku.
      return { x, y: Math.min(height, y + STEP), z };
    }
  }
  return { ...screenToPlane(view, sx, sy, 0), y: 0 };
}
