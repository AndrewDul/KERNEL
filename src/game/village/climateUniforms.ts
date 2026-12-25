import type { Effect } from '@babylonjs/core/Materials/effect.js';
import { bindSky } from '../daytime/skyColour.js';
import { SKY_UNIFORMS } from '../daytime/skyShader.js';
import type { Climate } from './climate.js';

/** Wartości wspólne dla wszystkich shaderów wsi. */
export const CLIMATE_UNIFORMS = [
  'vScene',
  'vFocus',
  'vHero',
  'vHouseArea',
  'vHouseLevel',
  'vDetail',
  'vFriend',
  'vGuest',
  'vHull',
  'vSwap',
  'vLeaves',
  ...SKY_UNIFORMS,
] as const;

export const CLIMATE_SAMPLERS = ['vLampCells', 'vLampData', 'vGroundMap'] as const;

export function bindMaps(effect: Effect, { maps }: Climate): void {
  if (maps !== undefined) {
    effect.setTexture('vLampCells', maps.cells);
    effect.setTexture('vLampData', maps.lamps);
    effect.setTexture('vGroundMap', maps.ground);
  }
}

export function bindClimate(effect: Effect, climate: Climate): void {
  const { focus, hero } = climate;
  effect.setFloat4(
    'vScene',
    climate.time,
    climate.wind,
    climate.viewWidth,
    climate.heroFloor,
  );
  effect.setVector3('vFocus', focus);
  effect.setFloat4('vHero', hero.x, hero.y, hero.z, climate.heroRadius);
  const { calm, plants, samples, friend } = climate;
  effect.setFloat4('vDetail', calm, plants.share, plants.grow, samples);
  effect.setVector3('vFriend', friend);
  effect.setVector3('vGuest', climate.guest);
  effect.setFloat4('vHull', ...climate.boat);
  // Ten sam wzór powiększenia ma `grown` w trees.py.
  effect.setFloat3(
    'vLeaves',
    climate.leaves,
    climate.leaves ** -0.42,
    climate.tuning.foliage,
  );
  effect.setFloatArray4('vHouseArea', climate.houseAreas);
  effect.setFloatArray4('vHouseLevel', climate.houseLevels);
  bindSky(effect, climate.sky);
}
