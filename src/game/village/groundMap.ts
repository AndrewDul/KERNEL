import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import { ToHalfFloat } from '@babylonjs/core/Misc/halfFloat.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { WalkGrid } from '../movement.js';
import { WATER_LEVEL } from './climate.js';
import { VILLAGE_SIZE } from './villageGrid.js';

/** Punkty na bok: jeden na metr. */
const SIDE = VILLAGE_SIZE;
/** Zasięg wilgoci znad wody w metrach. */
const DAMP = 7;
/** Połowa szerokości mostu w metrach. */
const BRIDGE = 3;

/**
 * Wysokość ziemi i wilgotność okolicy: przy strumieniu i jeziorze 1, dalej od wody 0. Mgła
 * wie dzięki temu, gdzie jest grunt, a świetliki, gdzie się trzymać.
 */
export function measureGround(grid: WalkGrid): {
  height: Float32Array;
  damp: Float32Array;
} {
  let height = new Float32Array(SIDE * SIDE);
  let damp = new Float32Array(SIDE * SIDE);
  for (let row = 0; row < SIDE; row++) {
    for (let column = 0; column < SIDE; column++) {
      const x = column + 0.5 - SIDE / 2;
      const z = row + 0.5 - SIDE / 2;
      const floor = grid.floorHeight(x, z) ?? 0;
      height[row * SIDE + column] = Math.max(WATER_LEVEL, floor);
      damp[row * SIDE + column] = floor < WATER_LEVEL ? 1 : 0;
    }
  }
  // Most i pomost to nie grunt: najniższy punkt w promieniu trzech metrów je pomija.
  for (const step of [1, SIDE]) {
    const next = new Float32Array(SIDE * SIDE);
    for (let i = 0; i < SIDE * SIDE; i++) {
      let lowest = Infinity;
      const at = step === 1 ? i % SIDE : Math.floor(i / SIDE);
      for (
        let shift = -Math.min(BRIDGE, at);
        shift <= Math.min(BRIDGE, SIDE - 1 - at);
        shift++
      ) {
        lowest = Math.min(lowest, height[i + shift * step] ?? Infinity);
      }
      next[i] = lowest;
    }
    height = next;
  }
  // Dwa rozmycia w każdej osi dają miękki brzeg.
  for (const step of [1, SIDE, 1, SIDE]) {
    const next = new Float32Array(SIDE * SIDE);
    for (let line = 0; line < SIDE; line++) {
      const start = step === 1 ? line * SIDE : line;
      let sum = 0;
      for (let i = -DAMP; i < SIDE; i++) {
        sum += damp[start + Math.min(SIDE - 1, i + DAMP) * step] ?? 0;
        if (i >= 0) {
          next[start + i * step] = sum / (2 * DAMP + 1);
        }
        if (i - DAMP >= 0) {
          sum -= damp[start + (i - DAMP) * step] ?? 0;
        }
      }
    }
    damp = next;
  }
  return { height, damp: damp.map((value) => Math.min(1, value * 1.8)) };
}

/** `rooms` to prostokąty wnętrz: minX, minZ, maxX, maxZ. Mgła do nich nie wchodzi. */
export function createGroundMap(
  scene: Scene,
  grid: WalkGrid,
  rooms: readonly (readonly [number, number, number, number])[],
): RawTexture {
  const { height, damp } = measureGround(grid);
  const data = new Uint16Array(SIDE * SIDE * 4);
  for (let i = 0; i < SIDE * SIDE; i++) {
    data[i * 4] = ToHalfFloat(height[i] ?? 0);
    data[i * 4 + 1] = ToHalfFloat(damp[i] ?? 0);
    const x = (i % SIDE) + 0.5 - SIDE / 2;
    const z = Math.floor(i / SIDE) + 0.5 - SIDE / 2;
    const isRoom = rooms.some(
      ([minX, minZ, maxX, maxZ]) => x > minX && x < maxX && z > minZ && z < maxZ,
    );
    data[i * 4 + 2] = ToHalfFloat(isRoom ? 0 : 1);
  }
  const texture = RawTexture.CreateRGBATexture(
    data,
    SIDE,
    SIDE,
    scene,
    false,
    false,
    Constants.TEXTURE_BILINEAR_SAMPLINGMODE,
    Constants.TEXTURETYPE_HALF_FLOAT,
  );
  texture.wrapU = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  texture.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
  return texture;
}
