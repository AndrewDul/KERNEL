import { isInsideCave, type Cave } from './layout.js';
import type { Vec2 } from './movement.js';
import type { Navigator } from './navigator.js';

/** Kliknięcie tak blisko progu zamkniętej jaskini znaczy, że Pix ma do niej wejść. */
const DOORWAY = 2.5;

/** Jaskinia, przy której progu leży punkt. */
export function caveByDoorway(caves: readonly Cave[], { x, z }: Vec2): Cave | undefined {
  return caves.find(
    ({ threshold }) => Math.hypot(threshold.x - x, threshold.z - z) <= DOORWAY,
  );
}

/**
 * Prowadzi Pixa do środka jaskini, jak najbliżej `target`. Gdy nie da się tam stanąć,
 * na przykład w ścianie, Pix wchodzi do korytarza. Zwraca false, gdy nie ma drogi.
 */
export function enterCave(
  navigator: Navigator,
  walker: Vec2,
  cave: Cave,
  target: Vec2,
): boolean {
  const { threshold } = cave;
  const [hall] = cave.areas
    .map(({ minX, maxX, minZ, maxZ }) => ({ x: (minX + maxX) / 2, z: (minZ + maxZ) / 2 }))
    .sort(
      (a, b) =>
        Math.hypot(a.x - threshold.x, a.z - threshold.z) -
        Math.hypot(b.x - threshold.x, b.z - threshold.z),
    );
  for (const spot of hall === undefined ? [target] : [target, hall]) {
    navigator.goTo(walker, spot);
    const { goal } = navigator;
    if (goal !== undefined && isInsideCave(cave, goal.x, goal.z, 0)) {
      return true;
    }
  }
  navigator.cancel();
  return false;
}
