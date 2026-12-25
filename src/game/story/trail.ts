import type { Vec2 } from '../movement.js';

const SPACING = 0.2;
/** Długość zapamiętanej drogi. Wystarcza dla sześciu kotów w szeregu i dla sowy. */
const LONGEST = 8;

/** Ostatni odcinek drogi Pixa. Koty idą po nim, więc zawsze mają pewne przejście. */
export class Trail {
  #points: Vec2[] = [];

  reset({ x, z }: Vec2): void {
    this.#points = [{ x, z }];
  }

  record({ x, z }: Vec2): void {
    const last = this.#points[0];
    if (last !== undefined && Math.hypot(x - last.x, z - last.z) < SPACING) {
      return;
    }
    this.#points.unshift({ x, z });
    this.#points.length = Math.min(this.#points.length, LONGEST / SPACING);
  }

  /** Punkt oddalony o `distance` metrów za Pixem, mierząc wzdłuż jego drogi. */
  behind(from: Vec2, distance: number): Vec2 {
    let previous = from;
    let left = distance;
    for (const point of this.#points) {
      const length = Math.hypot(point.x - previous.x, point.z - previous.z);
      if (length >= left && length > 0) {
        const share = left / length;
        return {
          x: previous.x + (point.x - previous.x) * share,
          z: previous.z + (point.z - previous.z) * share,
        };
      }
      left -= length;
      previous = point;
    }
    return { x: previous.x, z: previous.z };
  }
}
