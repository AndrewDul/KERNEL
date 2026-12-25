import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Puppet, Script } from '../animation/script.js';
import { during, ease, halt, mix } from '../animation/script.js';
import type { PixParts } from '../animation/pixParts.js';
import { plugAlong } from '../home/bedScripts.js';
import { before, facing, PIX_BODY } from '../home/gestures.js';
import { shortestAngle } from '../movement.js';
import { LOOSE_TIME, LooseParts } from './looseParts.js';

const { hips, size } = PIX_BODY;
/** Odchylenie leżącego. Hełm wystaje za plecy, więc cały Pix nie leży zupełnie płasko. */
const LYING = 1.2;
/** Sam tułów bez głowy leży bardziej płasko. */
export const TORSO_LYING = 1.42;
/** Wysokość bioder leżącego nad podłogą i wynikające z niej przesunięcie całej postaci. */
const LYING_HIPS = 0.15;
export const LYING_LIFT = LYING_HIPS - hips * size;
/** Ekran gaśnie szybciej, niż Pix zaczyna się podnosić. */
export const FADE_TIME = 0.6;

/** Przewód leży na podłodze obok Pixa, po jego lewej stronie. */
export function layTail(puppet: Puppet, share: number): void {
  const { pose, walker, lift } = puppet;
  const { tail } = pose;
  tail.weight = share;
  tail.point.copyFrom(before(puppet, 0.62, 0.06 - lift, 0.5));
  tail.leave.copyFrom(facing(puppet, 0.8, 0.05, -0.4));
  tail.floor = walker.y + 0.05;
  tail.rotation.copyFrom(plugAlong(facing(puppet, 0.25, 0, 1), Vector3.Up()));
}

/**
 * Pix traci siły: odrzuca go trafienie, uginają się pod nim kolana i pada na plecy. Leży, dopóki
 * `isOver` nie zwróci true, i jeszcze przez chwilę, w której gaśnie ekran.
 */
export function* fallDown(
  puppet: Puppet,
  parts: PixParts,
  yaw: number,
  onDown: () => void,
  isOver: () => boolean,
): Script {
  const { pose, walker } = puppet;
  halt(walker);
  const from = walker.yaw;
  const turn = shortestAngle(from, yaw);
  yield* during(0.3, (share) => {
    const part = ease(share);
    walker.yaw = from + turn * part * 0.5;
    pose.lean = -0.22 * part;
    pose.headPitch = -0.3 * part;
    parts.eyes = 1 - 0.4 * part;
  });
  yield* during(0.6, (share) => {
    const part = ease(share);
    walker.yaw = from + turn * mix(0.5, 1, part);
    pose.lean = mix(-0.22, 0.3, part);
    pose.headPitch = mix(-0.3, 0.45, part);
    pose.crouch = 0.12 * part;
    pose.twist = 0.12 * Math.sin(Math.PI * 2 * share);
  });
  yield* during(0.55, (share) => {
    // Ciało przyspiesza jak przy prawdziwym upadku.
    const part = share * share;
    pose.recline = LYING * part;
    pose.crouch = 0.12 * (1 - part);
    pose.lean = 0.3 * (1 - part);
    pose.headPitch = mix(0.45, 0.1, part);
    puppet.lift = LYING_LIFT * part;
    layTail(puppet, part);
  });
  yield* during(0.4, (share) => {
    const bounce = Math.sin(Math.PI * share) * (1 - share);
    puppet.lift = LYING_LIFT + 0.12 * bounce;
    pose.recline = LYING - 0.12 * bounce;
    pose.headPitch = 0.1 + 0.35 * bounce;
  });
  yield* during(0.7, (share) => {
    pose.headYaw = 0.35 * ease(share);
    parts.eyes = 0.6 * (1 - ease(share));
  });
  // Pix leży przez chwilę w całości, a dopiero potem puszczają stawy.
  yield* during(0.45);
  const loose = new LooseParts(puppet, parts);
  yield* during(LOOSE_TIME, (share) => {
    loose.show(share * LOOSE_TIME);
  });
  // Zanim pojawi się okno, widać, że nic się już nie rusza.
  yield* during(0.7);
  onDown();
  while (!isOver()) {
    yield;
  }
  yield* during(FADE_TIME);
}

/** Tułów leży i czeka na resztę ciała. `headShare` rośnie do 1, gdy Patch zakłada głowę. */
export function* waitForParts(
  puppet: Puppet,
  parts: PixParts,
  headShare: () => number,
  isWhole: () => boolean,
): Script {
  const { pose, walker } = puppet;
  while (!isWhole()) {
    halt(walker);
    puppet.lift = LYING_LIFT;
    pose.recline = mix(TORSO_LYING, LYING, ease(headShare()));
    pose.headPitch = 0.1;
    parts.eyes = 0;
    layTail(puppet, 1);
    yield;
  }
}

/** Pix otwiera oczy, siada, podciąga nogi, prostuje się i odwraca w stronę `yaw`. */
export function* getUp(puppet: Puppet, parts: PixParts, yaw: number): Script {
  const { pose, walker } = puppet;
  /** Dłonie opierają się o podłogę za biodrami. */
  const support = (weight: number): void => {
    for (const [hand, sign] of [
      [pose.left, 1],
      [pose.right, -1],
    ] as const) {
      hand.weight = weight;
      hand.point.copyFrom(before(puppet, sign * 0.36, 0.04 - puppet.lift, -0.24));
      hand.fingers.copyFrom(facing(puppet, sign * 0.5, -0.35, -0.6));
      hand.thumb.copyFrom(facing(puppet, -sign * 0.5, 0, 0.6));
      hand.curl = 0.15;
    }
  };
  // Oczy zapalają się, gasną i zapalają na dobre.
  yield* during(0.7, (share) => {
    parts.eyes = share < 0.3 ? share * 2 : share < 0.5 ? 0.1 : ease((share - 0.5) * 2);
  });
  yield* during(0.5, (share) => {
    pose.headYaw = 0.35 * Math.sin(2 * Math.PI * share);
  });
  // Leżący Pix pochyla tułów w pasie, więc nogi zostają na podłodze.
  yield* during(0.95, (share) => {
    const part = ease(share);
    pose.lean = 1.05 * part;
    pose.recline = mix(LYING, 1.1, part);
    pose.headPitch = mix(0.1, 0.92, part);
    support(ease(Math.min(1, share * 1.6)));
    layTail(puppet, 1);
  });
  yield* during(0.75, (share) => {
    pose.headYaw = -0.45 * Math.sin(2 * Math.PI * share);
  });
  const start = { x: walker.x, z: walker.z };
  const ahead = facing(puppet, 0, 0, 1);
  yield* during(0.8, (share) => {
    const part = ease(share);
    walker.x = start.x + ahead.x * 0.3 * part;
    walker.z = start.z + ahead.z * 0.3 * part;
    pose.recline = 1.1 * (1 - part);
    pose.lean = mix(1.05, 0.6, part);
    pose.headPitch = mix(0.92, 0.35, part);
    pose.crouch = 0.17 * part;
    puppet.lift = LYING_LIFT * (1 - part);
    support(1 - ease(Math.min(1, Math.max(0, share * 1.7 - 0.7))));
    layTail(puppet, 1 - part);
  });
  yield* during(0.75, (share) => {
    const part = ease(share);
    pose.crouch = 0.17 * (1 - part);
    pose.lean = 0.6 * (1 - part) - 0.06 * Math.sin(Math.PI * share);
    pose.headPitch = 0.35 * (1 - part);
  });
  const from = walker.yaw;
  const turn = shortestAngle(from, yaw);
  yield* during(0.7, (share) => {
    walker.yaw = from + turn * ease(share);
    pose.headYaw = 0.25 * Math.sin(Math.PI * share) * Math.sign(turn);
  });
}
