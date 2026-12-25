import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, type Puppet, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import { before, facing, orient } from '../home/gestures.js';
import type { DeviceKind, ItemId } from '../items/defs.js';
import { shortestAngle, type Gait, type Vec2 } from '../movement.js';
import type { LooseItem } from './library.js';

/** Najdalszy chwyt od osi ciała. Szerszą rzecz Pix trzyma od spodu, a węższą za boki. */
const WIDEST_GRIP = 0.3;
/** Odległość przedniej ściany tułowia od osi Pixa. */
const BODY = 0.22;
/** Wysokość środka niesionej rzeczy i najniższe miejsce jej spodu nad podłogą. */
const HOLD = { middle: 0.72, lowest: 0.3 } as const;

/** Ciężki sprzęt spowalnia marsz. Liczba to część zwykłej prędkości. */
const PACE: Readonly<Partial<Record<DeviceKind | ItemId, number>>> = {
  tv: 0.7,
  server: 0.68,
  robotWreck: 0.68,
  pc: 0.74,
  printer: 0.76,
};

export function carryGait(gait: Gait, def: ItemId): Gait {
  return { ...gait, speed: gait.speed * (PACE[def] ?? 0.82), acceleration: 5, turnRate: 8, maxTurn: 5 };
}

/** Miejsce spodu niesionej rzeczy względem Pixa: wysokość i odległość przed nim. */
export function carryPlace({ half }: LooseItem): { y: number; z: number } {
  return { y: Math.max(HOLD.lowest, HOLD.middle - half.y), z: BODY + half.z };
}

/** Stawia rzecz przed Pixem i układa na niej obie dłonie. `sway` kołysze ją w rytm kroków. */
export function holdCarried(puppet: Puppet, item: LooseItem, sway = 0): void {
  const { y, z } = carryPlace(item);
  item.node.parent = null;
  item.node.position.copyFrom(before(puppet, sway * 0.012, y + Math.abs(sway) * 0.01, z));
  item.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), puppet.walker.yaw);
  gripBoth(puppet, item, 1);
}

/** Obie dłonie na rzeczy w jej bieżącym położeniu, z siłą chwytu od 0 do 1. */
export function gripBoth(puppet: Puppet, { node, half }: LooseItem, weight: number): void {
  const rotation = node.rotationQuaternion ?? Quaternion.Identity();
  const at = (x: number, y: number, z: number): Vector3 =>
    new Vector3(x, y, z).applyRotationQuaternionInPlace(rotation).addInPlace(node.position);
  const isWide = half.x > WIDEST_GRIP;
  for (const [hand, sign] of [
    [puppet.pose.left, 1],
    [puppet.pose.right, -1],
  ] as const) {
    hand.weight = weight;
    if (isWide) {
      hand.point.copyFrom(at(sign * WIDEST_GRIP, 0.012, -half.z * 0.55));
      hand.fingers.copyFrom(facing(puppet, -sign * 0.15, 0.12, 1));
      hand.thumb.copyFrom(facing(puppet, sign, 0.25, 0.1));
      hand.curl = 0.35;
    } else {
      hand.point.copyFrom(at(sign * half.x, Math.min(half.y * 0.8, 0.2), -half.z * 0.45));
      hand.fingers.copyFrom(facing(puppet, -sign * 0.3, -0.12, 1));
      hand.thumb.copyFrom(facing(puppet, 0, 1, 0.1));
      hand.curl = 0.25;
    }
  }
}

function* turnTo({ walker }: Puppet, target: Vec2): Script {
  const from = walker.yaw;
  const turn = shortestAngle(from, Math.atan2(target.x - walker.x, target.z - walker.z));
  if (Math.abs(turn) > 0.04) {
    yield* during(Math.abs(turn) / 5, (share) => {
      walker.yaw = from + turn * ease(share);
    });
  }
}

/** Pochyla Pixa nad ziemią. `amount` 1 to najniższy przysiad. */
function bend({ pose }: Puppet, amount: number): void {
  pose.crouch = 0.13 * amount;
  pose.lean = 0.5 * amount;
  pose.headPitch = 0.25 * amount;
}

/** Podnosi rzecz z ziemi: przysiad, chwyt, dźwignięcie z ugiętych nóg i wyprostowanie. */
export function* liftItem(puppet: Puppet, item: LooseItem): Script {
  const ground = item.node.position.clone();
  yield* turnTo(puppet, ground);
  yield* during(0.55, (share) => {
    bend(puppet, ease(share));
    gripBoth(puppet, item, ease(share));
  });
  cue('carry.lift', ground);
  const turn = (item.node.rotationQuaternion ?? Quaternion.Identity()).clone();
  yield* during(0.85, (share) => {
    // Ciężar odrywa się od ziemi dopiero po chwili, gdy napną się nogi.
    const part = ease(Math.max(0, (share - 0.12) / 0.88));
    const { y, z } = carryPlace(item);
    const goal = before(puppet, 0, y, z);
    Vector3.LerpToRef(ground, goal, part, item.node.position);
    item.node.rotationQuaternion = Quaternion.Slerp(
      turn,
      Quaternion.RotationAxis(Vector3.Up(), puppet.walker.yaw),
      part,
    );
    gripBoth(puppet, item, 1);
    bend(puppet, 1 - part);
  });
  bend(puppet, 0);
}

/** Stawia niesioną rzecz w podanym miejscu na ziemi. */
export function* lowerItem(puppet: Puppet, item: LooseItem, place: Vector3): Script {
  yield* turnTo(puppet, place);
  const from = item.node.position.clone();
  yield* during(0.75, (share) => {
    const part = ease(share);
    Vector3.LerpToRef(from, place, part, item.node.position);
    gripBoth(puppet, item, 1);
    bend(puppet, part);
  });
  cue('carry.drop', place);
  yield* during(0.4, (share) => {
    gripBoth(puppet, item, 1 - ease(share));
    bend(puppet, 1 - ease(share));
  });
  puppet.pose.left.weight = 0;
  puppet.pose.right.weight = 0;
  bend(puppet, 0);
}

/** Pix schyla się i włącza urządzenie na ziemi. `onPress` następuje, gdy palec dotyka obudowy. */
export function* pressItem(puppet: Puppet, item: LooseItem, onPress: () => void): Script {
  const { pose } = puppet;
  const { position } = item.node;
  yield* turnTo(puppet, position);
  const target = position.add(new Vector3(0, item.half.y * 1.5, 0));
  const hand = pose.right;
  const touch = (share: number): void => {
    const way = target.subtract(new Vector3(puppet.walker.x, target.y, puppet.walker.z));
    const reach = Math.max(0, way.length() - item.half.z);
    hand.weight = share;
    hand.point.copyFrom(before(puppet, -0.08, target.y - puppet.walker.y, Math.min(reach, 0.75)));
    hand.fingers.copyFrom(facing(puppet, 0.1, -0.35, 1));
    hand.thumb.copyFrom(facing(puppet, 1, 0.4, 0));
    hand.curl = 0.5;
    bend(puppet, 0.75 * share);
  };
  yield* during(0.5, (share) => {
    touch(ease(share));
  });
  onPress();
  yield* during(0.2, () => {
    touch(1);
  });
  yield* during(0.45, (share) => {
    touch(1 - ease(share));
  });
  hand.weight = 0;
  bend(puppet, 0);
}

/** Kawałek złomu, który Pix odrzuca na bok. */
export interface Debris {
  item: LooseItem;
  from: Vector3;
  speed: Vector3;
  spin: Vector3;
  age: number;
}

/**
 * Szukanie w stercie: Pix kuca, trzy razy zagarnia złom na boki, a potem wyciąga znalezisko.
 * `toss` odrzuca kolejny kawałek z podanego miejsca.
 */
export function* digInHeap(
  puppet: Puppet,
  target: Vector3,
  toss: (from: Vector3, side: number) => void,
): Script {
  yield* turnTo(puppet, target);
  const { pose } = puppet;
  yield* during(0.45, (share) => {
    bend(puppet, 0.8 * ease(share));
  });
  for (let round = 0; round < 3; round++) {
    const side = round % 2 === 0 ? 1 : -1;
    const hand = side > 0 ? pose.left : pose.right;
    const other = side > 0 ? pose.right : pose.left;
    const reach = 0.68 + 0.05 * round;
    let isTossed = false;
    yield* during(0.75, (share) => {
      const dive = Math.sin(Math.PI * Math.min(1, share * 1.25));
      const sweep = ease(Math.max(0, (share - 0.35) / 0.65));
      hand.weight = Math.min(1, share * 6) * Math.min(1, (1 - share) * 5);
      hand.point.copyFrom(before(puppet, side * (0.02 + 0.42 * sweep), 0.55 - 0.16 * dive, reach - 0.1 * sweep));
      hand.fingers.copyFrom(facing(puppet, side * (0.2 + 0.7 * sweep), -0.7 + 0.5 * sweep, 0.8));
      hand.thumb.copyFrom(facing(puppet, -side, 0.3, 0.2));
      hand.curl = 0.9 - 0.4 * sweep;
      // Druga dłoń opiera się o stertę, więc Pix nie traci równowagi.
      other.weight = Math.min(1, share * 6);
      other.point.copyFrom(before(puppet, -side * 0.26, 0.5, 0.62));
      other.fingers.copyFrom(facing(puppet, side * 0.15, -0.3, 1));
      other.thumb.copyFrom(facing(puppet, side, 0.3, 0));
      other.curl = 0.4;
      pose.twist = side * 0.22 * sweep;
      pose.headYaw = side * 0.18 * (1 - sweep);
      if (!isTossed && share > 0.55) {
        isTossed = true;
        cue('search.dig', target);
        toss(hand.point.clone(), side);
      }
    });
  }
  yield* during(0.25, (share) => {
    pose.twist *= 1 - share;
    pose.headYaw *= 1 - share;
    pose.left.weight *= 1 - share;
    pose.right.weight *= 1 - share;
  });
}

/** Wyciąga małą rzecz ze sterty, ogląda ją z bliska i chowa do plecaka. */
export function* pocket(puppet: Puppet, item: LooseItem, from: Vector3): Script {
  const { pose } = puppet;
  const hand = pose.right;
  item.node.setEnabled(true);
  const show = (position: Vector3, turn: number): void => {
    item.node.position.copyFrom(position).addInPlaceFromFloats(0, -item.half.y, 0);
    item.node.rotationQuaternion = orient(facing(puppet, Math.sin(turn), 0.25, Math.cos(turn)), Vector3.Up());
    hand.point.copyFrom(position).addInPlace(facing(puppet, -1, 0, 0).scaleInPlace(Math.min(0.16, item.half.x)));
    hand.fingers.copyFrom(facing(puppet, 0.45, 0.15, 1));
    hand.thumb.copyFrom(facing(puppet, 0.4, 1, 0));
    hand.curl = 0.45;
  };
  const start = { lean: pose.lean, crouch: pose.crouch, pitch: pose.headPitch };
  const straighten = (part: number): void => {
    pose.lean = start.lean * (1 - part);
    pose.crouch = start.crouch * (1 - part);
  };
  yield* during(0.6, (share) => {
    const part = ease(share);
    const eye = before(puppet, -0.06, 1.0, 0.46);
    show(Vector3.Lerp(from, eye, part), 0.4 * part);
    hand.weight = Math.min(1, share * 4);
    straighten(part);
    pose.headPitch = start.pitch * (1 - part) + 0.18 * part;
  });
  yield* during(0.75, (share) => {
    show(before(puppet, -0.06, 1.0, 0.46), 0.4 + 2.2 * ease(share));
    pose.headYaw = 0.1 * Math.sin(share * Math.PI);
  });
  // Plecak jest na plecach, więc rzecz znika za ramieniem.
  yield* during(0.55, (share) => {
    const part = ease(share);
    const eye = before(puppet, -0.06, 1.0, 0.46);
    const back = before(puppet, -0.24, 0.95, -0.2);
    const way = Vector3.Lerp(eye, back, part);
    way.y += 0.22 * Math.sin(Math.PI * part);
    show(way, 2.6);
    item.node.scaling.setAll(1 - 0.6 * part);
    pose.headPitch = 0.18 * (1 - part);
  });
  item.node.setEnabled(false);
  item.node.scaling.setAll(1);
  yield* during(0.3, (share) => {
    hand.weight = 1 - ease(share);
  });
  hand.weight = 0;
}
