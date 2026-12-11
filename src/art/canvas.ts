import Phaser from 'phaser';
import { HALF_W, HALF_H } from '../config';

/** Anchor (origin) of every generated texture, used when placing images. */
export const ORIGINS: Record<string, [number, number]> = {};
/** Visual height in pixels of block-like textures (used for occlusion checks). */
export const HEIGHTS: Record<string, number> = {};

export type Ctx = CanvasRenderingContext2D;
type Pt = [number, number];

export function makeCanvas(w: number, h: number): { cv: HTMLCanvasElement; ctx: Ctx } {
  const cv = document.createElement('canvas');
  cv.width = Math.ceil(w);
  cv.height = Math.ceil(h);
  return { cv, ctx: cv.getContext('2d')! };
}

export function register(scene: Phaser.Scene, key: string, cv: HTMLCanvasElement, ox: number, oy: number, height = 0): void {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, cv);
  ORIGINS[key] = [ox / cv.width, oy / cv.height];
  HEIGHTS[key] = height;
}

/** Seeded random generator so the world looks the same on every load. */
export function rng(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function poly(ctx: Ctx, pts: Pt[], fill?: string | CanvasGradient, stroke?: string, glow = 10, lw = 2): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.save();
    ctx.shadowColor = stroke;
    ctx.shadowBlur = glow;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.restore();
  }
}

export interface BoxColors {
  top: string;
  left: string;
  right: string;
  edge?: string;
}

/**
 * Draw an isometric box. (ox, oy) is the canvas position of the footprint's top (T) corner on the ground.
 * w = size along the i axis, d = size along the j axis, h = height in pixels.
 */
export function drawBox(ctx: Ctx, ox: number, oy: number, w: number, d: number, h: number, c: BoxColors, skipTop = false): { L: Pt; B: Pt; R: Pt; T: Pt } {
  const T: Pt = [ox, oy];
  const R: Pt = [ox + w * HALF_W, oy + w * HALF_H];
  const B: Pt = [ox + (w - d) * HALF_W, oy + (w + d) * HALF_H];
  const L: Pt = [ox - d * HALF_W, oy + d * HALF_H];
  const up = (p: Pt): Pt => [p[0], p[1] - h];
  poly(ctx, [L, B, up(B), up(L)], c.left, c.edge);
  poly(ctx, [B, R, up(R), up(B)], c.right, c.edge);
  if (!skipTop) poly(ctx, [up(T), up(R), up(B), up(L)], c.top, c.edge);
  return { L, B, R, T };
}

/** Create a canvas sized for a box texture and return where its T corner sits. */
export function boxCanvas(w: number, d: number, h: number, pad = 14): { cv: HTMLCanvasElement; ctx: Ctx; ox: number; oy: number } {
  const { cv, ctx } = makeCanvas((w + d) * HALF_W + pad * 2, (w + d) * HALF_H + h + pad * 2);
  return { cv, ctx, ox: d * HALF_W + pad, oy: h + pad };
}

export function lerp(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
