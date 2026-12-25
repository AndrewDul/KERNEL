import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Side } from '../animation/bodyPose.js';
import type { PartName, PixParts } from '../animation/pixParts.js';
import { during, ease, mix, moveTo, type Puppet, type Script } from '../animation/script.js';
import {
  blendStance,
  facing,
  fitHands,
  lookAt,
  readStance,
  release,
  walkAlong,
  type Actor,
  type Grip,
} from '../home/gestures.js';
import type { Vec2 } from '../movement.js';

/** Punkt na scenie podany w układzie leżącego Pixa: x w jego lewo, z w stronę stóp. */
export function onStage({ walker }: Puppet, { x, z }: Vec2): Vec2 {
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  return { x: walker.x + x * cos + z * sin, z: walker.z - x * sin + z * cos };
}

/** Jedna runda składania: skąd Patch bierze części i skąd je dokłada. */
interface Round {
  /** Droga do miejsca, w którym leżą części. Ostatni punkt to samo miejsce. */
  path: readonly Vec2[];
  /** Miejsce, z którego Patch wkłada części do stawów. */
  near: Vec2;
  /** Obrót Patcha względem Pixa. */
  turn: number;
  hands: Readonly<Record<Side, PartName>>;
}

/**
 * Najpierw nogi od strony stóp, potem ręce od strony barków, a na końcu głowa. Patch stoi wtedy
 * bokiem do kamery i nie zasłania tego, co składa.
 */
export const ROUNDS: readonly Round[] = [
  {
    path: [{ x: 0, z: 2.05 }],
    near: { x: 0, z: 1.3 },
    turn: Math.PI,
    hands: { left: 'rightLeg', right: 'leftLeg' },
  },
  {
    path: [
      { x: -1.1, z: 0.9 },
      { x: -1.1, z: -1.1 },
      { x: 0, z: -1.65 },
    ],
    near: { x: 0, z: -1.12 },
    turn: 0,
    hands: { left: 'leftArm', right: 'rightArm' },
  },
  {
    path: [
      { x: 0.5, z: -2 },
      { x: 1.05, z: -2.05 },
    ],
    near: { x: 0, z: -1.65 },
    turn: 0,
    hands: { left: 'head', right: 'head' },
  },
];

/** Skąd Patch zaczyna. */
export const MOL_START: Vec2 = { x: 0.15, z: 2.5 };

/** Gdzie leżą rozsypane części: przesunięcie od swojego miejsca w ciele i skręt na podłodze. */
const SCATTER: Readonly<Record<Exclude<PartName, 'head'>, Vec2 & { twist: number }>> = {
  leftLeg: { x: 0.2, z: 0.82, twist: 0.5 },
  rightLeg: { x: -0.22, z: 0.95, twist: -0.65 },
  leftArm: { x: 0.25, z: -0.65, twist: 0.45 },
  rightArm: { x: -0.3, z: -0.72, twist: -0.6 },
};
const HEAD_SPOT: Vec2 = { x: 1.05, z: -1.2 };

/** Rozkłada części na podłodze wokół leżącego tułowia. */
export function scatterParts(puppet: Puppet, parts: PixParts): void {
  for (const [name, { x, z, twist }] of Object.entries(SCATTER)) {
    const part = parts.get(name as PartName);
    const { position, rotation } = part.natural;
    const shift = onStage(puppet, { x, z });
    part.place.position.set(
      position.x + shift.x - puppet.walker.x,
      Math.min(position.y, puppet.walker.y + 0.14),
      position.z + shift.z - puppet.walker.z,
    );
    part.place.rotation.copyFrom(
      Quaternion.RotationAxis(Vector3.Up(), twist).multiply(rotation),
    );
    part.apart = 1;
  }
  const head = parts.get('head');
  const spot = onStage(puppet, HEAD_SPOT);
  head.place.position.set(spot.x, puppet.walker.y + 0.03, spot.z);
  // Głowa stoi lekko przechylona i patrzy w stronę kamery.
  const up = facing(puppet, 0.2, 1, -0.12);
  const front = facing(puppet, 0.85, 0, 0.5);
  const across = Vector3.Cross(up, front).normalize();
  head.place.rotation.copyFrom(
    Quaternion.RotationQuaternionFromAxis(across, up, Vector3.Cross(across, up)),
  );
  head.apart = 1;
}

/** Odległość chwytu od stawu wzdłuż części i od środka głowy do dłoni, w metrach. */
const HOLD = { leg: 0.24, arm: 0.2, head: 0.32, cheek: 0.36 } as const;

function gripOf(actor: Actor, side: Side, name: PartName, parts: PixParts): Grip {
  const { position, rotation } = parts.get(name).actual;
  const along = Vector3.Up().applyRotationQuaternion(rotation);
  const outward = side === 'left' ? 1 : -1;
  if (name === 'head') {
    return {
      point: position
        .add(along.scale(HOLD.head))
        .addInPlace(facing(actor.puppet, outward, 0, 0).scale(HOLD.cheek)),
      fingers: facing(actor.puppet, -outward * 0.15, -0.35, 0.9),
      thumb: Vector3.Up(),
      curl: 0.25,
    };
  }
  return {
    point: position
      .add(along.scale(name.endsWith('Leg') ? HOLD.leg : HOLD.arm))
      .addInPlaceFromFloats(0, 0.05, 0),
    fingers: facing(actor.puppet, 0, -0.55, 0.8),
    thumb: facing(actor.puppet, -outward, 0, 0.1),
    curl: 0.7,
  };
}

/** Prowadzi obie dłonie razem z częściami, które trzymają. */
function* handle(
  actor: Actor,
  { hands }: Round,
  parts: PixParts,
  seconds: number,
  step: (share: number, dt: number) => void = () => undefined,
): Script {
  const { pose } = actor.puppet;
  const from = { left: pose.left.weight, right: pose.right.weight };
  yield* during(seconds, (share, dt) => {
    step(share, dt);
    const grips = {
      left: gripOf(actor, 'left', hands.left, parts),
      right: gripOf(actor, 'right', hands.right, parts),
    };
    for (const side of ['left', 'right'] as const) {
      Object.assign(pose[side], grips[side], { weight: mix(from[side], 1, ease(share)) });
    }
    const pace = 1 - Math.exp(-9 * dt);
    blendStance(pose, readStance(pose), fitHands(actor, grips), pace);
    const look = lookAt(actor, Vector3.Center(grips.left.point, grips.right.point));
    pose.headPitch += (look.pitch - pose.headPitch) * pace;
    pose.headYaw += (look.yaw - pose.headYaw) * pace;
  });
}

export interface AssemblyEvents {
  /** Części z tej rundy są już na miejscu. */
  onJoined: (points: Vector3[]) => void;
  /** Postęp zakładania głowy od 0 do 1. */
  onHead: (share: number) => void;
  /** Pix jest cały i Patch go puścił. */
  onWhole: () => void;
}

/** Patch zbiera części z podłogi i po kolei łączy z tułowiem nogi, ręce i głowę. */
export function* assemblePix(
  actor: Actor,
  pix: Puppet,
  parts: PixParts,
  { onJoined, onHead, onWhole }: AssemblyEvents,
): Script {
  const { walker } = actor.puppet;
  for (const round of ROUNDS) {
    const yaw = pix.walker.yaw + round.turn;
    yield* walkAlong(
      actor,
      round.path.map((point) => onStage(pix, point)),
      yaw,
    );
    const names = [...new Set([round.hands.left, round.hands.right])];
    const held = names.map((name) => {
      const part = parts.get(name);
      return {
        part,
        from: part.place.position.clone(),
        turned: part.place.rotation.clone(),
      };
    });
    yield* handle(actor, round, parts, 0.6);
    const start = { x: walker.x, z: walker.z };
    const near = onStage(pix, round.near);
    // Patch unosi części i robi z nimi krok w stronę tułowia.
    const back = facing(actor.puppet, 0, 0, -1).scale(0.3);
    yield* handle(actor, round, parts, 0.95, (share, dt) => {
      const part = ease(share);
      const lifted = ease(Math.min(1, share * 1.6));
      moveTo(walker, mix(start.x, near.x, part), mix(start.z, near.z, part), dt);
      for (const { part: item, from, turned } of held) {
        const above = item.natural.position.add(back);
        above.y = pix.walker.y + 0.55;
        item.place.position.set(
          mix(from.x, above.x, part),
          mix(from.y, above.y, lifted),
          mix(from.z, above.z, part),
        );
        Quaternion.SlerpToRef(turned, item.natural.rotation, part, item.place.rotation);
      }
    });
    walker.velocityX = 0;
    walker.velocityZ = 0;
    yield* handle(actor, round, parts, 0.6, (share) => {
      for (const { part } of held) {
        part.apart = 1 - ease(share);
      }
      if (names[0] === 'head') {
        onHead(share);
      }
    });
    onJoined(held.map(({ part }) => part.natural.position.clone()));
    yield* handle(actor, round, parts, 0.25);
    yield* release(actor, 0.35);
  }
  onWhole();
  // Patch odsuwa się, żeby Pix miał miejsce na wstanie.
  yield* walkAlong(actor, [onStage(pix, { x: -0.7, z: -2 })], pix.walker.yaw + 0.5);
}
