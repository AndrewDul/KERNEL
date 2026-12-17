import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';

export type SurfaceHeight = (x: number, z: number) => number;

const STEP = 0.12;
const REFINEMENTS = 5;

/**
 * Idzie wzdłuż promienia aż do powierzchni mapy i zapisuje punkt trafienia do `hit`.
 * Zwraca false, gdy w zasięgu `reach` metrów niczego nie ma, a `hit` jest końcem zasięgu.
 */
export function castToSurface(
  origin: Vector3,
  direction: Vector3,
  reach: number,
  heightAt: SurfaceHeight,
  hit: Vector3,
): boolean {
  const place = (distance: number): boolean => {
    direction.scaleToRef(distance, hit).addInPlace(origin);
    return hit.y <= heightAt(hit.x, hit.z);
  };
  for (let distance = STEP; distance < reach; distance += STEP) {
    if (!place(distance)) {
      continue;
    }
    // Połowienie odcinka, na którym promień wszedł w powierzchnię.
    let outside = distance - STEP;
    let inside = distance;
    for (let i = 0; i < REFINEMENTS; i++) {
      const middle = (outside + inside) / 2;
      if (place(middle)) {
        inside = middle;
      } else {
        outside = middle;
      }
    }
    place(inside);
    return true;
  }
  place(reach);
  return false;
}

/** Kierunek od powierzchni. Na stromych bokach przedmiotów pozostaje pionowy. */
export function surfaceNormal(
  x: number,
  z: number,
  heightAt: SurfaceHeight,
  out: Vector3,
): void {
  const step = 0.25;
  const dx = heightAt(x - step, z) - heightAt(x + step, z);
  const dz = heightAt(x, z - step) - heightAt(x, z + step);
  if (Math.abs(dx) > step || Math.abs(dz) > step) {
    out.set(0, 1, 0);
  } else {
    out.set(dx, 2 * step, dz).normalize();
  }
}
