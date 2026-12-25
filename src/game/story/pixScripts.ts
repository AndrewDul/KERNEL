import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { HandPose } from '../animation/bodyPose.js';
import { during, ease, mix, type Puppet, type Script } from '../animation/script.js';
import { letGo, reachFor } from '../home/deskScripts.js';
import { GAME_SCALE } from '../gameScale.js';
import { shortestAngle, type Vec2 } from '../movement.js';

const SIZE = GAME_SCALE.pix;
/** Kierunek podany w układzie postaci: x w jej lewo, y w górę, z do przodu. */
function direction({ walker }: Puppet, x: number, y: number, z: number): Vector3 {
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  return new Vector3(x * cos + z * sin, y, -x * sin + z * cos).normalize();
}

/** Obraca postać w miejscu w stronę punktu. */
function* turnTo({ walker }: Puppet, target: Vec2): Script {
  const from = walker.yaw;
  const turn = shortestAngle(from, Math.atan2(target.x - walker.x, target.z - walker.z));
  if (Math.abs(turn) > 0.05) {
    yield* during(Math.abs(turn) / 7, (share) => {
      walker.yaw = from + turn * ease(share);
    });
  }
}

/** Sięga prawą dłonią do punktu, wywołuje `touch` i wraca do zwykłej postawy. */
export function* touchPoint(puppet: Puppet, target: Vector3, touch: () => void): Script {
  yield* turnTo(puppet, target);
  const hand: HandPose = puppet.pose.right;
  const height = (target.y - puppet.walker.y) / SIZE;
  const low = Math.max(0, Math.min(1, (0.42 - height) / 0.4));
  const aim = (): void => {
    hand.point = target;
    hand.fingers = direction(puppet, 0.1, mix(0.1, -0.8, low), 1);
    hand.thumb = direction(puppet, 1, 0.3, 0);
    hand.curl = 0.35;
  };
  yield* reachFor(puppet, hand, 0.4, 0.12 + 0.45 * low, aim, 0.13 * low);
  touch();
  yield* during(0.2, aim);
  yield* letGo(puppet, hand, 0.35);
}

/** Głaszcze kota: dłoń przesuwa się dwa razy wzdłuż grzbietu. */
export function* petCat(puppet: Puppet, cat: () => Vector3): Script {
  yield* turnTo(puppet, cat());
  const hand = puppet.pose.right;
  const side = direction(puppet, 1, 0, 0);
  const aim = (sweep: number): void => {
    hand.point = cat().add(side.scale(sweep * 0.06 * GAME_SCALE.cats));
    hand.fingers = direction(puppet, 0.1, -0.5, 1);
    hand.thumb = direction(puppet, 1, 0.2, 0);
    hand.curl = 0.3;
  };
  const start = (): void => {
    aim(0);
  };
  yield* reachFor(puppet, hand, 0.45, 0.4, start, 0.12);
  yield* during(1.1, (share) => {
    aim(Math.sin(share * 4 * Math.PI));
  });
  yield* letGo(puppet, hand, 0.35);
}
