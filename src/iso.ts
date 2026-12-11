import { HALF_W, HALF_H } from './config';

/** Convert map coordinates (in tiles, may be fractional) to world pixels. */
export function toScreen(i: number, j: number): { x: number; y: number } {
  return { x: (i - j) * HALF_W, y: (i + j) * HALF_H };
}

/** Convert world pixels back to map coordinates. */
export function toMap(x: number, y: number): { i: number; j: number } {
  return { i: (x / HALF_W + y / HALF_H) / 2, j: (y / HALF_H - x / HALF_W) / 2 };
}

/**
 * Depth for something standing on the ground at (i, j).
 * Objects further "down" the screen (larger i + j) are drawn on top.
 */
export function groundDepth(i: number, j: number): number {
  return (i + j) * 10;
}

/** Depth for a block covering tiles [ti, ti + w) x [tj, tj + d). */
export function blockDepth(ti: number, tj: number, w = 1, d = 1): number {
  return (ti + w + tj + d - 0.5) * 10;
}

/** Turn a screen-space direction (joystick / arrow keys) into a map-space direction. */
export function screenDirToMap(dx: number, dy: number): { di: number; dj: number } {
  const di = (dx / HALF_W + dy / HALF_H) / 2;
  const dj = (dy / HALF_H - dx / HALF_W) / 2;
  const len = Math.hypot(di, dj);
  if (len < 1e-6) return { di: 0, dj: 0 };
  return { di: di / len, dj: dj / len };
}
