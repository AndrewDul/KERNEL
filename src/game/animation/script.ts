import { shortestAngle, type Vec2, type Walker } from '../movement.js';
import type { BodyPose } from './bodyPose.js';

/** Scenka rozpisana na klatki. Każde `yield` czeka na następną i zwraca jej czas w sekundach. */
export type Script = Generator<undefined, void, number>;

/** Postać, którą porusza scenka zamiast sterowania gracza albo własnych spacerów. */
export interface Puppet {
  walker: Walker;
  /** Wysokość nad podłogą w metrach, na przykład podczas wskakiwania na krzesło. */
  lift: number;
  pose: BodyPose;
}

export const ease = (share: number): number => share * share * (3 - 2 * share);
export const mix = (from: number, to: number, share: number): number =>
  from + (to - from) * share;

/** Wywołuje `step` w każdej klatce z udziałem czasu od 0 do dokładnie 1. */
export function* during(
  seconds: number,
  step: (share: number, dt: number) => void = () => undefined,
): Script {
  let time = 0;
  while (time < seconds) {
    const dt = yield;
    time += dt;
    step(Math.min(1, time / seconds), dt);
  }
}

/** Przestawia postać w nowe miejsce. Prędkość wynika z drogi, więc stopy same robią kroki. */
export function moveTo(walker: Walker, x: number, z: number, dt: number): void {
  if (dt > 0) {
    walker.velocityX = (x - walker.x) / dt;
    walker.velocityZ = (z - walker.z) / dt;
  }
  walker.x = x;
  walker.z = z;
}

export function halt(walker: Walker): void {
  walker.velocityX = 0;
  walker.velocityZ = 0;
}

/** Podchodzi po prostej w stronę celu i obraca się do kierunku `yaw`, najwyżej o `turning` radianów na sekundę. */
export function* stepTo({ walker }: Puppet, target: Vec2, yaw: number, speed: number, turning = 5): Script {
  const from = { x: walker.x, z: walker.z, yaw: walker.yaw };
  const turn = shortestAngle(from.yaw, yaw);
  const distance = Math.hypot(target.x - from.x, target.z - from.z);
  yield* during(Math.max(distance / speed, Math.abs(turn) / turning, 0.05), (share, dt) => {
    const part = ease(share);
    moveTo(walker, mix(from.x, target.x, part), mix(from.z, target.z, part), dt);
    walker.yaw = from.yaw + turn * part;
  });
  halt(walker);
}
