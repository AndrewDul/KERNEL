import { screenToPlane, type ViewArea } from './view.js';

export interface GroundHit {
  x: number;
  y: number;
  z: number;
}

/** Zakres wysokości, w którym promień szuka powierzchni. */
export interface PickRange {
  highest: number;
  lowest: number;
}

const BIN_RANGE: PickRange = { highest: 13.5, lowest: 0 };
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
  { highest, lowest }: PickRange = BIN_RANGE,
): GroundHit {
  for (let y = highest; y > lowest; y -= STEP) {
    const { x, z } = screenToPlane(view, sx, sy, y);
    const height = surfaceHeight(x, z, y);
    if (height >= y) {
      // Ściana jest wyższa od promienia, więc trafienie leży na jej boku.
      return { x, y: Math.min(height, y + STEP), z };
    }
  }
  return { ...screenToPlane(view, sx, sy, lowest), y: lowest };
}
