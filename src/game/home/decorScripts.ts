import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, type Script } from '../animation/script.js';
import type { Vec2 } from '../movement.js';
import type { Furniture } from './furniture.js';
import { facing, flat, reach, release, walkUp, type Actor, type Grip } from './gestures.js';

/** Miejsce przed meblem na wprost podanego punktu i kierunek twarzą do niego. */
export function frontSpot(piece: Furniture, x: number, z: number): Vec2 & { yaw: number } {
  return { ...flat(piece.at(x, 0, z)), yaw: piece.yaw + Math.PI };
}

/** Lekkie dotknięcie: włącznik lampy, pokrętło radia albo liść. */
export function* touch(
  actor: Actor,
  spot: Vec2 & { yaw: number },
  target: () => Vector3,
  onTouch: () => void,
  hold = 0.15,
): Script {
  yield* walkUp(actor, spot, spot.yaw);
  const press = { share: 0 };
  // Powyżej barku dłoń sięga od dołu, bo inaczej ręka jest za krótka.
  const { body, puppet } = actor;
  const isHigh = target().y - puppet.walker.y > (body.shoulderY + body.arm * 0.4) * body.size;
  const grip = (): Grip => ({
    point: target().add(facing(actor.puppet, 0, 0.02, -0.05).scale(0.05 * (1 - press.share))),
    fingers: facing(actor.puppet, 0.1, isHigh ? 0.6 : -0.2, 1),
    thumb: facing(actor.puppet, 1, 0.3, 0),
    curl: 0.3,
  });
  yield* reach(actor, 'right', 0.5, grip);
  yield* during(0.12, (share) => {
    press.share = share;
    actor.puppet.pose.right.point.copyFrom(grip().point);
  });
  onTouch();
  yield* during(hold);
  yield* release(actor, 0.4);
}
