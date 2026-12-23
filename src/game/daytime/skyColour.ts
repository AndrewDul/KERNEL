import type { Effect } from '@babylonjs/core/Materials/effect.js';
import { smoothstep } from './curve.js';
import type { Rgb, SkyState } from './skyState.js';

/** Światło nieba z kierunku (x, y, z), liczone tak samo jak `vSkyAt` w skyShader.ts. */
export function skyAt(sky: SkyState, x: number, y: number, z: number, out: Rgb): Rgb {
  const up = Math.max(y, 0);
  const high = Math.sqrt(Math.min(up, 1));
  const [sunX, , sunZ] = sky.sunDirection;
  const flat = Math.max(1e-6, Math.hypot(x, z) * Math.hypot(sunX, sunZ));
  const azimuth = (x * sunX + z * sunZ) / flat / 2 + 0.5;
  const glow = azimuth ** 3 * Math.exp(-up * 3.2) * 0.45;
  const cloud =
    Math.max(
      0,
      Math.sin(x * 5.1 + z * 2.3) * Math.sin(z * 4.3 - x * 1.7 + y * 6) - 0.25,
    ) * 0.55;
  const [lightX, lightY, lightZ] = sky.lightDirection;
  const disc = Math.exp((x * lightX + y * lightY + z * lightZ - 1) * 26) * 2.6;
  const depth = Math.min(1, Math.max(-y, 0) * 3);
  const above = smoothstep(-0.02, 0.02, y);
  for (let i = 0; i < 3; i++) {
    const top = sky.skyColor[i] ?? 0;
    const horizon = sky.horizonColor[i] ?? 0;
    const side = sky.glowColor[i] ?? 0;
    const below = sky.groundColor[i] ?? 0;
    const bright =
      horizon +
      (top - horizon) * high +
      side * glow +
      (horizon * 0.6 + side * 0.25) * cloud +
      (sky.sunshine[i] ?? 0) * disc;
    const edge = horizon * 0.52 + below * 0.3;
    out[i] = (edge + (below - edge) * depth) * (1 - above) + bright * above;
  }
  return out;
}

/** Wysyła porę dnia do programu karty. */
export function bindSky(effect: Effect, sky: SkyState): void {
  const { lightDirection: d, sunshine, level, skyColor, horizonColor } = sky;
  const { glowColor, fogColor, sunDirection, groundColor } = sky;
  effect.setFloat4('vSun', -d[0], -d[1], -d[2], sky.nightFactor);
  effect.setFloat4('vSunshine', ...sunshine, sky.artificialLightFactor);
  effect.setFloat4('vLevel', ...level, sky.lateHours);
  effect.setFloat4('vSkyTop', ...skyColor, sky.dewFactor);
  effect.setFloat4('vHorizon', ...horizonColor, sky.fogDensity);
  effect.setFloat4('vSide', ...glowColor, sky.haze);
  effect.setFloat4('vMist', ...fogColor, sky.fireflyFactor);
  effect.setFloat4('vSunAt', ...sunDirection, sky.sunIntensity);
  effect.setFloat4('vBelow', ...groundColor, 1);
}
