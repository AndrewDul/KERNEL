import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Atmosphere } from '../../atmosphere.js';
import { HOME_LIGHTS } from '../../home/homeLights.js';
import type { StoryCharacter } from './storyCharacter.js';

/** Barwa i zasięg latarni Echo. Tyle samo światła daje niewielka lampa naftowa. */
export const LANTERN = { range: 6.5, colour: [1.5, 0.72, 0.22] } as const;

const AT = new Vector3();

/**
 * Dopisuje światło w pierwszym wolnym miejscu tablicy lamp, z której korzystają materiały
 * postaci. Zwraca false, gdy wszystkie miejsca są zajęte.
 */
export function addLight(
  { homeLights, homeColours }: Atmosphere,
  { x, y, z }: { x: number; y: number; z: number },
  range: number,
  [r, g, b]: readonly [number, number, number],
  level: number,
): boolean {
  for (let slot = 0; slot < HOME_LIGHTS; slot++) {
    if ((homeLights[slot * 4 + 3] ?? 0) <= 0) {
      homeLights.set([x, y, z, range], slot * 4);
      homeColours.set([r * level, g * level, b * level], slot * 4);
      return true;
    }
  }
  return false;
}

/** Latarnia Echo oświetla jego samego i stojących obok. `level` rośnie po zmroku. */
export function shineLantern(
  echo: StoryCharacter,
  states: readonly Atmosphere[],
  level: number,
  time: number,
): Vector3 {
  const at = echo.positionOf('Lantern', AT);
  at.y -= 0.12;
  // Płomień lekko drży, ale nie miga.
  const flame = level * (1 + 0.035 * Math.sin(time * 7.3) + 0.025 * Math.sin(time * 11.9 + 2));
  if (flame > 0.01) {
    for (const state of states) {
      addLight(state, at, LANTERN.range, LANTERN.colour, flame);
    }
  }
  return at;
}
