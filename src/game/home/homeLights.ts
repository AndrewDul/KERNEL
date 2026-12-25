import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Atmosphere } from '../atmosphere.js';

/**
 * Tyle lamp domu liczy shader. Prawdziwe światła punktowe silnika kosztują osobne przejście
 * przez cały materiał i jest ich najwyżej dwa na całą mapę, dlatego lampy domu Patcha mają
 * własny, tani wzór: samo rozproszone światło bez połysku, tylko wewnątrz jaskini C01.
 */
export const HOME_LIGHTS = 9;

/** Pokoje domu Patcha. Poza tym prostokątem lampy domu niczego nie oświetlają. */
export const HOME_AREA = { minX: -53.7, minZ: -59.7, maxX: -29.3, maxZ: -49.3 } as const;

/** Lampa domu: miejsce, zasięg w metrach i barwa razem z siłą. */
export interface HomeLight {
  at: Vector3;
  range: number;
  rgb: readonly [number, number, number];
  /** Bieżąca jasność od 0 do 1. */
  level: () => number;
}

/** Przepisuje lampy do stanu, z którego czytają materiały. */
export function shineHome(atmosphere: Atmosphere, lights: readonly HomeLight[]): void {
  const { homeLights, homeColours } = atmosphere;
  for (let index = 0; index < HOME_LIGHTS; index++) {
    const light = lights[index];
    const level = light?.level() ?? 0;
    if (light !== undefined) {
      const { x, y, z } = light.at;
      homeLights.set([x, y, z, light.range], index * 4);
    }
    for (let i = 0; i < 3; i++) {
      homeColours[index * 4 + i] = (light?.rgb[i] ?? 0) * level;
    }
  }
}
