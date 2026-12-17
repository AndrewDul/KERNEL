import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { HandPose } from '../animation/bodyPose.js';
import { during, ease, mix, type Puppet, type Script } from '../animation/script.js';
import { letGo, reachFor } from '../home/deskScripts.js';
import { GAME_SCALE } from '../gameScale.js';
import { shortestAngle, type Vec2 } from '../movement.js';

const SIZE = GAME_SCALE.pix;
/** Położenie bloku niesionego przed sobą, w układzie Pixa, w metrach świata. */
const CARRY = { y: 0.3 * SIZE, z: 0.235 * SIZE };
/** Połowa szerokości bloku i wysokość uchwytu nad jego spodem. */
const BLOCK_HALF = 0.13 * GAME_SCALE.items;
const GRIP_HEIGHT = 0.09 * GAME_SCALE.items;

/** Kierunek podany w układzie postaci: x w jej lewo, y w górę, z do przodu. */
function direction({ walker }: Puppet, x: number, y: number, z: number): Vector3 {
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  return new Vector3(x * cos + z * sin, y, -x * sin + z * cos).normalize();
}

/** Układa obie dłonie po bokach bloku, którego spód jest w `bottom`. */
export function holdBlock(puppet: Puppet, bottom: Vector3, weight: number): void {
  const { pose } = puppet;
  const side = direction(puppet, 1, 0, 0);
  for (const [hand, sign] of [
    [pose.left, 1],
    [pose.right, -1],
  ] as const) {
    hand.weight = weight;
    hand.point = bottom.add(side.scale(sign * BLOCK_HALF));
    hand.point.y += GRIP_HEIGHT;
    hand.fingers = direction(puppet, -sign * 0.25, -0.1, 1);
    hand.thumb = direction(puppet, 0, 1, 0);
    hand.curl = 0.2;
  }
}

export function carriedBlockPoint({ walker, lift }: Puppet): Vector3 {
  return new Vector3(
    walker.x + Math.sin(walker.yaw) * CARRY.z,
    walker.y + lift + CARRY.y,
    walker.z + Math.cos(walker.yaw) * CARRY.z,
  );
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

/** Przenosi blok między podłożem a rękami. `move` ustawia położenie jego spodu. */
export function* liftBlock(
  puppet: Puppet,
  ground: Vector3,
  isUp: boolean,
  move: (bottom: Vector3) => void,
): Script {
  if (isUp) {
    yield* turnTo(puppet, ground);
  }
  const { pose } = puppet;
  const bend = (amount: number): void => {
    pose.crouch = 0.13 * amount;
    pose.lean = 0.55 * amount;
  };
  if (isUp) {
    yield* during(0.4, (share) => {
      bend(ease(share));
      holdBlock(puppet, ground, ease(share));
    });
  }
  const place = (raised: number): void => {
    const bottom = Vector3.Lerp(ground, carriedBlockPoint(puppet), raised);
    move(bottom);
    holdBlock(puppet, bottom, 1);
    bend(1 - raised);
  };
  yield* during(0.5, (share) => {
    place(isUp ? ease(share) : 1 - ease(share));
  });
  if (!isUp) {
    yield* during(0.4, (share) => {
      bend(1 - ease(share));
      holdBlock(puppet, ground, 1 - ease(share));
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
