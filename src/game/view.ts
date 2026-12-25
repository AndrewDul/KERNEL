/**
 * Matematyka stałego widoku izometrycznego. Kamera stoi po stronie +X, +Y i +Z,
 * więc promień widzenia biegnie wzdłuż (−1, −1, −1).
 */

/** Sinus pochylenia kamery (35,26°). */
export const ELEVATION_SIN = 1 / Math.sqrt(3);

/** Widoczny obszar: środek w metrach i połowy wymiarów kadru. */
export interface ViewArea {
  x: number;
  y: number;
  z: number;
  halfWidth: number;
  halfHeight: number;
}

/**
 * Punkt na poziomie `height` widoczny w miejscu kadru (sx w prawo, sy w górę, od −1 do 1).
 */
export function screenToPlane(
  view: ViewArea,
  sx: number,
  sy: number,
  height: number,
): { x: number; z: number } {
  const right = sx * view.halfWidth * Math.SQRT1_2;
  const up = ((sy * view.halfHeight) / ELEVATION_SIN) * Math.SQRT1_2;
  const lift = height - view.y;
  return { x: view.x + right - up + lift, z: view.z - right - up + lift };
}

/** Położenie w kadrze, w metrach od jego środka: `right` w prawo, `up` wzdłuż podłogi w górę. */
export function planeOffset(
  view: ViewArea,
  x: number,
  y: number,
  z: number,
): { right: number; up: number } {
  const lift = y - view.y;
  const dx = x - lift - view.x;
  const dz = z - lift - view.z;
  return { right: (dx - dz) * Math.SQRT1_2, up: -(dx + dz) * Math.SQRT1_2 };
}

/** Czy kula o podanym promieniu jest w kadrze. */
export function isInFrame(
  view: ViewArea,
  { x, y, z }: { x: number; y: number; z: number },
  radius: number,
): boolean {
  const { right, up } = planeOffset(view, x, y, z);
  return (
    Math.abs(right) < view.halfWidth + radius &&
    Math.abs(up) < floorHalfDepth(view) + radius / ELEVATION_SIN
  );
}

/** Połowa długości podłogi widocznej od dołu do góry kadru. */
export function floorHalfDepth(view: ViewArea): number {
  return view.halfHeight / ELEVATION_SIN;
}

/** Zapas w metrach poza kadrem dla cieni i odbić. */
const CULL_MARGIN = 5;

/** Czy kulę widać w kadrze razem z marginesem albo w odbiciu w mokrej posadzce. */
export function isNearFrame(
  view: ViewArea,
  { x, y, z }: { x: number; y: number; z: number },
  radius: number,
): boolean {
  const { right, up } = planeOffset(view, x, y, z);
  const halfDepth = floorHalfDepth(view) + CULL_MARGIN;
  // W odbiciu przedmiot o wysokości y widać tak, jakby był na wysokości −y.
  const mirrored = up - Math.max(0, y) * 2 * Math.SQRT2;
  return (
    Math.abs(right) < view.halfWidth + CULL_MARGIN + radius &&
    mirrored < halfDepth + radius * 2 &&
    up > -halfDepth - radius * 2
  );
}

/** Punkt świata na ekranie, od −1 do 1 w obu osiach, i jego odległość od Pixa w metrach. */
export function markPoint(
  view: ViewArea,
  pix: { x: number; z: number },
  { x, y, z }: { x: number; y: number; z: number },
): { x: number; y: number; metres: number } {
  const { right, up } = planeOffset(view, x, y, z);
  return { x: right / view.halfWidth, y: up / floorHalfDepth(view), metres: Math.hypot(x - pix.x, z - pix.z) };
}
