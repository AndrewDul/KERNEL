import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { BodyPose, HandPose, Side } from '../animation/bodyPose.js';
import {
  during,
  ease,
  halt,
  mix,
  moveTo,
  stepTo,
  type Puppet,
  type Script,
} from '../animation/script.js';
import { GAME_SCALE } from '../gameScale.js';
import { shortestAngle, type Vec2, type Walker } from '../movement.js';
import type { Furniture, Track } from './furniture.js';

/** Wymiary ciała w modelu w skali 1, zmierzone z kości. Z nich wynika zasięg rąk. */
export interface Body {
  /** Skala postaci (GAME_SCALE). */
  size: number;
  /** Bark: odległość od osi ciała i wysokość nad podłogą. */
  shoulderX: number;
  shoulderY: number;
  /** Wysokość bioder i stawu tułowia, wokół których ciało się pochyla. */
  hips: number;
  waist: number;
  /** Długość ręki od barku do nadgarstka i od nadgarstka do opuszek. */
  arm: number;
  hand: number;
  /** Wysokość spodu bioder nad stopami. */
  seatBase: number;
  /** Czas wskoczenia na siedzisko i wysokość skoku. */
  hopTime: number;
  hopHeight: number;
  walkSpeed: number;
  /** Połowa grubości ciała. Tyle miejsca trzeba między osią postaci a meblem. */
  depth: number;
  /** Odległość osi postaci od uchwytu, za który ciągnie, w metrach świata. */
  gap: number;
  /** Promień, przed którym zatrzymują się drzwi, w metrach świata. */
  doorRadius: number;
}

export const PIX_BODY: Body = {
  size: GAME_SCALE.pix,
  shoulderX: 0.096,
  shoulderY: 0.448,
  hips: 0.326,
  waist: 0.362,
  arm: 0.195,
  hand: 0.096,
  seatBase: 0.27,
  hopTime: 0.85,
  hopHeight: 0.13,
  walkSpeed: 0.85,
  depth: 0.09,
  gap: 0.55,
  doorRadius: 0.26,
};

export const MOL_BODY: Body = {
  size: GAME_SCALE.mol,
  shoulderX: 0.253,
  shoulderY: 0.495,
  hips: 0.232,
  waist: 0.25,
  arm: 0.234,
  hand: 0.137,
  seatBase: 0.16,
  hopTime: 1.35,
  hopHeight: 0.09,
  walkSpeed: 0.45,
  depth: 0.25,
  gap: 0.86,
  doorRadius: 0.5,
};

/** Kto korzysta z mebli. */
export type Who = 'pix' | 'mol';

/** Postać, która wykonuje gesty. */
export interface Actor {
  who: Who;
  puppet: Puppet;
  body: Body;
}

/** Chwyt albo dotyk: miejsce opuszek palców i ułożenie dłoni w świecie. */
export interface Grip {
  point: Vector3;
  fingers: Vector3;
  thumb: Vector3;
  curl: number;
}

/** Ułożenie tułowia, przy którym ręka dosięga celu. */
export interface Stance {
  tilt: number;
  push: number;
  crouch: number;
  lean: number;
  twist: number;
}

export const UPRIGHT: Stance = { tilt: 0, push: 0, crouch: 0, lean: 0, twist: 0 };

const SIDES = ['left', 'right'] as const;
const TILTS = [0, 0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.66, 0.78] as const;
const PUSHES = [0, 0.02, 0.04, 0.06] as const;
const CROUCHES = [0, 0.03, 0.06, 0.09, 0.12] as const;
const TWISTS = [0, 0.18, 0.36, 0.5] as const;

/** Najdalsze oddalenie nadgarstka od barku, przy którym łokieć jest jeszcze lekko zgięty. */
const COMFORT = 0.95;

/** Kierunek podany w układzie postaci: x w jej lewo, y w górę, z do przodu. */
export function facing({ walker }: Puppet, x: number, y: number, z: number): Vector3 {
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  return new Vector3(x * cos + z * sin, y, -x * sin + z * cos).normalize();
}

/** Punkt podany w układzie postaci, w metrach świata. */
export function before({ walker, lift }: Puppet, x: number, y: number, z: number): Vector3 {
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  return new Vector3(
    walker.x + x * cos + z * sin,
    walker.y + lift + y,
    walker.z - x * sin + z * cos,
  );
}

/** Gdzie powinien znaleźć się nadgarstek, żeby palce trafiły w chwyt. */
function wristOf(grip: Grip, body: Body): Vector3 {
  const reach = body.hand * body.size * (0.55 + 0.45 * Math.cos(grip.curl));
  return grip.point.subtract(grip.fingers.normalizeToNew().scale(reach));
}

/** Odległość nadgarstka od barku w długościach ręki dla danego ułożenia ciała. */
export function stretch(
  body: Body,
  side: Side,
  wrist: { x: number; y: number; z: number },
  stance: Stance,
): number {
  const sign = side === 'left' ? 1 : -1;
  // Skręt w lewo wysuwa prawy bark do przodu.
  let x = sign * body.shoulderX * Math.cos(stance.twist);
  let z = -sign * body.shoulderX * Math.sin(stance.twist);
  let y = body.shoulderY;
  [y, z] = turn(y, z, body.waist, stance.lean);
  [y, z] = turn(y, z, body.hips, stance.tilt);
  y -= stance.crouch;
  z += stance.push;
  x -= wrist.x;
  return Math.hypot(x, y - wrist.y, z - wrist.z) / body.arm;
}

function turn(y: number, z: number, pivot: number, angle: number): [number, number] {
  const up = y - pivot;
  return [
    pivot + up * Math.cos(angle) - z * Math.sin(angle),
    up * Math.sin(angle) + z * Math.cos(angle),
  ];
}

/**
 * Najmniejsze pochylenie, przysiad i skręt, przy których dłoń dosięga chwytu bez prostowania
 * łokcia do końca. Gdy celu nie da się dosięgnąć, zwraca ułożenie, które jest najbliżej.
 */
export function fitStance(actor: Actor, side: Side, grip: Grip): Stance {
  return fitHands(actor, { [side]: grip });
}

/** Dłoń, która tylko trzyma, mniej wpływa na ułożenie ciała niż ta, która sięga. */
const HOLDING = 0.4;

/** To samo dla jednej albo obu dłoni. Druga dłoń liczy się też wtedy, gdy już coś trzyma. */
export function fitHands({ puppet, body }: Actor, grips: Partial<Record<Side, Grip>>): Stance {
  const { walker, lift, pose } = puppet;
  const sin = Math.sin(walker.yaw);
  const cos = Math.cos(walker.yaw);
  const wrists = SIDES.flatMap((side) => {
    const holding = pose[side].weight > 0.9 ? pose[side] : undefined;
    const grip = grips[side] ?? holding;
    if (grip === undefined) {
      return [];
    }
    const target = wristOf(grip, body);
    const dx = target.x - walker.x;
    const dz = target.z - walker.z;
    const wrist = {
      x: (dx * cos - dz * sin) / body.size,
      y: (target.y - walker.y - lift) / body.size,
      z: (dx * sin + dz * cos) / body.size,
    };
    return [{ side, wrist, share: grips[side] === undefined ? HOLDING : 1 }];
  });
  const isSeated = pose.sit > 0.5;
  const sign = grips.left === undefined ? 1 : grips.right === undefined ? -1 : 0;
  const twists = sign === 0 ? [0] : TWISTS;
  let best: Stance = UPRIGHT;
  let bestCost = Infinity;
  for (const tilt of TILTS) {
    for (const crouch of isSeated ? [0] : CROUCHES) {
      for (const push of isSeated ? [0] : PUSHES) {
        for (const twist of twists) {
          const stance: Stance = { tilt, crouch, push, lean: tilt * 0.45, twist: sign * twist };
          let cost = tilt + crouch * 5 + push * 4 + twist * 0.7;
          for (const { side, wrist, share } of wrists) {
            const excess = stretch(body, side, wrist, stance) - COMFORT;
            cost += excess > 0 ? share * (100 + excess * 100) : 0;
          }
          if (cost < bestCost) {
            bestCost = cost;
            best = stance;
          }
        }
      }
    }
  }
  return best;
}

export function readStance({ tilt, push, crouch, lean, twist }: BodyPose): Stance {
  return { tilt, push, crouch, lean, twist };
}

/** Miesza ułożenie tułowia. `share` 0 to `from`, a 1 to `to`. */
export function blendStance(pose: BodyPose, from: Stance, to: Stance, share: number): void {
  pose.tilt = mix(from.tilt, to.tilt, share);
  pose.push = mix(from.push, to.push, share);
  pose.crouch = mix(from.crouch, to.crouch, share);
  pose.lean = mix(from.lean, to.lean, share);
  pose.twist = mix(from.twist, to.twist, share);
}

function setGrip(hand: HandPose, grip: Grip): void {
  hand.point.copyFrom(grip.point);
  hand.fingers.copyFrom(grip.fingers);
  hand.thumb.copyFrom(grip.thumb);
  hand.curl = grip.curl;
}

/**
 * Prowadzi dłoń do chwytu z miejsca, w którym jest teraz. Chwyt liczy się w każdej klatce,
 * bo klamka, szuflada albo narzędzie mogą się w tym czasie ruszać.
 */
export function* reach(
  actor: Actor,
  side: Side,
  seconds: number,
  grip: () => Grip,
  {
    stance,
    other,
    isHeadFree = false,
  }: {
    stance?: Stance;
    /** Chwyt drugiej dłoni, gdy obie mają jednocześnie dosięgać. */
    other?: () => Grip;
    isHeadFree?: boolean;
  } = {},
): Script {
  const { pose } = actor.puppet;
  const hand = pose[side];
  const from = {
    weight: hand.weight,
    point: hand.point.clone(),
    fingers: hand.fingers.clone(),
    thumb: hand.thumb.clone(),
    curl: hand.curl,
  };
  const start = readStance(pose);
  const pitch = pose.headPitch;
  const yaw = pose.headYaw;
  const goal =
    stance ??
    fitHands(actor, {
      [side]: grip(),
      ...(other === undefined ? {} : { [side === 'left' ? 'right' : 'left']: other() }),
    });
  yield* during(seconds, (share) => {
    const part = ease(share);
    const now = grip();
    if (from.weight > 0.01) {
      const moved = ease(share);
      hand.point.copyFrom(Vector3.Lerp(from.point, now.point, moved));
      hand.fingers.copyFrom(Vector3.Lerp(from.fingers, now.fingers, moved));
      hand.thumb.copyFrom(Vector3.Lerp(from.thumb, now.thumb, moved));
      hand.curl = mix(from.curl, now.curl, moved);
    } else {
      setGrip(hand, now);
    }
    hand.weight = mix(from.weight, 1, part);
    blendStance(pose, start, goal, part);
    if (!isHeadFree) {
      const look = lookAt(actor, now.point);
      pose.headPitch = mix(pitch, look.pitch, part);
      pose.headYaw = mix(yaw, look.yaw, part);
    }
  });
}

/** Obrót głowy w stronę punktu, w granicach szyi. */
export function lookAt({ puppet, body }: Actor, point: Vector3): { pitch: number; yaw: number } {
  const { walker, lift } = puppet;
  const dx = point.x - walker.x;
  const dz = point.z - walker.z;
  const down = walker.y + lift + body.shoulderY * 1.35 * body.size - point.y;
  const flat = Math.max(0.3, Math.hypot(dx, dz));
  const limit = (value: number, most: number): number => Math.max(-most, Math.min(most, value));
  return {
    pitch: limit(Math.atan2(down, flat) * 0.6, 0.45),
    yaw: limit(shortestAngle(walker.yaw, Math.atan2(dx, dz)), 0.7),
  };
}

/** Trzyma dłoń na poruszającym się chwycie i co klatkę dopasowuje do niego tułów. */
export function follow(actor: Actor, side: Side, grip: Grip, dt: number): void {
  const { pose } = actor.puppet;
  setGrip(pose[side], grip);
  pose[side].weight = 1;
  blendStance(
    pose,
    readStance(pose),
    fitStance(actor, side, grip),
    1 - Math.exp(-9 * Math.max(dt, 0)),
  );
}

/** Opuszcza dłonie i prostuje ciało. */
export function* release(
  { puppet: { pose } }: Actor,
  seconds: number,
  sides: readonly Side[] = ['left', 'right'],
  keepsStance = false,
): Script {
  const hands = sides.map((side) => ({ hand: pose[side], weight: pose[side].weight }));
  const from = { stance: readStance(pose), pitch: pose.headPitch, yaw: pose.headYaw };
  yield* during(seconds, (share) => {
    const part = ease(share);
    for (const { hand, weight } of hands) {
      hand.weight = weight * (1 - part);
    }
    if (!keepsStance) {
      blendStance(pose, from.stance, UPRIGHT, part);
      pose.headPitch = from.pitch * (1 - part);
      pose.headYaw = from.yaw * (1 - part);
    }
  });
}

/** Idzie do miejsca przy meblu i ustawia się przodem do podanego kierunku. */
export function* walkUp(actor: Actor, spot: Vec2, yaw: number): Script {
  yield* stepTo(actor.puppet, spot, yaw, actor.body.walkSpeed);
}

/** Przyspieszenie i zapas prędkości postaci, która idzie po łamanej, w m/s². */
const PATH_ACCELERATION = 2.4;
/** Tyle metrów przed końcem drogi postać zaczyna się obracać do kierunku `yaw`. */
const TURN_BEFORE_END = 0.4;

/** Idzie płynnie przez kolejne punkty, twarzą w stronę ruchu, a na końcu obraca się do `yaw`. */
export function* walkAlong(actor: Actor, points: readonly Vec2[], yaw: number): Script {
  const { walker } = actor.puppet;
  const path: Vec2[] = [{ x: walker.x, z: walker.z }, ...points];
  const at = (travelled: number): Vec2 => {
    let left = travelled;
    for (const [index, to] of path.slice(1).entries()) {
      const from = path[index] ?? to;
      const length = Math.hypot(to.x - from.x, to.z - from.z);
      if (left <= length && length > 0) {
        return { x: mix(from.x, to.x, left / length), z: mix(from.z, to.z, left / length) };
      }
      left -= length;
    }
    return path.at(-1) ?? walker;
  };
  const total = path
    .slice(1)
    .reduce((sum, { x, z }, i) => sum + Math.hypot(x - (path[i]?.x ?? x), z - (path[i]?.z ?? z)), 0);
  let travelled = 0;
  let speed = 0;
  while (travelled < total) {
    const dt = yield;
    const braking = Math.sqrt(2 * PATH_ACCELERATION * (total - travelled)) + 0.02;
    speed = Math.min(actor.body.walkSpeed * 1.2, speed + PATH_ACCELERATION * dt, braking);
    travelled = Math.min(total, travelled + speed * dt);
    const spot = at(travelled);
    const ahead = at(travelled + 0.2);
    moveTo(walker, spot.x, spot.z, dt);
    const isNearEnd = total - travelled < TURN_BEFORE_END;
    turnBy(walker, isNearEnd ? yaw : Math.atan2(ahead.x - spot.x, ahead.z - spot.z), 4.5, dt);
  }
  yield* walkUp(actor, path.at(-1) ?? walker, yaw);
}

export const flat = ({ x, z }: Vector3): Vec2 => ({ x, z });

/** Chwyt od góry za poziomą klamkę albo uchwyt mebla podany węzłem. */
export function handleGrip(piece: Furniture, node: string, hand: Side, rise = -0.12): Grip {
  const handle = piece.find(node);
  const world = handle.getWorldMatrix();
  const along = Vector3.TransformNormal(new Vector3(0, 0, -1), world).normalize();
  const side = Vector3.TransformNormal(
    new Vector3(hand === 'right' ? -1 : 1, 0, 0),
    world,
  ).normalize();
  return {
    point: handle.getAbsolutePosition().add(along.scale(0.012)),
    fingers: along.add(new Vector3(0, rise, 0)).normalize(),
    thumb: side.add(new Vector3(0, 0.25, 0)).normalize(),
    curl: 0.95,
  };
}

/** Skok z podłogi na siedzisko albo z powrotem: przysiad, lot i miękkie lądowanie. */
export function* hop(
  { puppet, body }: Actor,
  seconds: number,
  height: number,
  place: (share: number) => void,
): Script {
  const { pose } = puppet;
  halt(puppet.walker);
  const dip = body.seatBase * 0.2;
  yield* during(seconds * 0.28, (share) => {
    pose.crouch = dip * ease(share) * (1 - pose.sit);
    pose.lean = 0.2 * ease(share);
  });
  const crouch = pose.crouch;
  yield* during(seconds * 0.45, (share) => {
    const part = ease(share);
    place(part);
    puppet.lift += Math.sin(Math.PI * share) * height * body.size;
    pose.crouch = crouch * (1 - Math.min(1, share * 3));
    pose.lean = 0.2 * (1 - part);
  });
  yield* during(seconds * 0.27, (share) => {
    place(1);
    puppet.lift -= Math.sin(Math.PI * share) * 0.012 * body.size;
  });
  place(1);
  pose.crouch = 0;
  pose.lean = 0;
}

/** Czeka na koniec ruchu mebla i w każdej klatce wywołuje `step`. */
export function* whileMoving(
  track: Track,
  step: (dt: number) => void = () => undefined,
  patience = Infinity,
): Script {
  let blocked = 0;
  while (!track.isDone && blocked < patience) {
    const dt = yield;
    blocked = track.isBlocked ? blocked + dt : 0;
    step(dt);
  }
}

/** Przesuwa postać płynnie do miejsca w tej klatce, nie szybciej niż `speed`. */
export function glide(walker: Walker, spot: Vec2, speed: number, dt: number): void {
  const dx = spot.x - walker.x;
  const dz = spot.z - walker.z;
  const distance = Math.hypot(dx, dz);
  const step = Math.min(distance, speed * dt);
  if (distance > 1e-5) {
    moveTo(walker, walker.x + (dx / distance) * step, walker.z + (dz / distance) * step, dt);
  } else {
    halt(walker);
  }
}

/** Obraca postać w stronę kierunku z ograniczoną prędkością. */
export function turnBy(walker: Walker, yaw: number, rate: number, dt: number): void {
  const angle = shortestAngle(walker.yaw, yaw);
  walker.yaw += Math.max(-rate * dt, Math.min(rate * dt, angle));
}

/** Położenie i obrót przedmiotu niesionego w ręku. */
export interface ItemPose {
  position: Vector3;
  rotation: Quaternion;
}

/** Obrót przedmiotu: jego przód (+Z) i góra (+Y) w świecie. */
export function orient(forward: Vector3, up: Vector3): Quaternion {
  const z = forward.normalizeToNew();
  const x = Vector3.Cross(up, z).normalize();
  const y = Vector3.Cross(z, x);
  return Quaternion.RotationQuaternionFromAxis(x, y, z);
}

/** Punkt podany w układzie przedmiotu, w świecie. */
export function onItem({ position, rotation }: ItemPose, x: number, y: number, z: number) {
  return new Vector3(x, y, z).applyRotationQuaternionInPlace(rotation).addInPlace(position);
}

export function itemAxis({ rotation }: ItemPose, x: number, y: number, z: number): Vector3 {
  return new Vector3(x, y, z).applyRotationQuaternionInPlace(rotation);
}

/**
 * Przenosi przedmiot między dwoma położeniami. Dłonie trzymają go przez `grips`, więc nigdy
 * nie odrywają się od niego i on od nich.
 */
export function* carry(
  actor: Actor,
  piece: Furniture,
  seconds: number,
  to: () => ItemPose,
  grips: Partial<Record<Side, (item: ItemPose) => Grip>>,
  arch = 0.06,
): Script {
  const from: ItemPose = {
    position: piece.node.getAbsolutePosition().clone(),
    rotation: piece.node.absoluteRotationQuaternion.clone(),
  };
  yield* during(seconds, (share, dt) => {
    const part = ease(share);
    const goal = to();
    const item: ItemPose = {
      position: Vector3.Lerp(from.position, goal.position, part),
      rotation: Quaternion.Slerp(from.rotation, goal.rotation, part),
    };
    item.position.y += Math.sin(Math.PI * part) * arch;
    piece.hold(item.position, item.rotation);
    holdItem(actor, item, grips, dt);
  });
}

/** Układa dłonie na trzymanym przedmiocie i dopasowuje do nich tułów. */
export function holdItem(
  actor: Actor,
  item: ItemPose,
  grips: Partial<Record<Side, (item: ItemPose) => Grip>>,
  dt: number,
): void {
  const { pose } = actor.puppet;
  const held: Partial<Record<Side, Grip>> = {};
  for (const side of SIDES) {
    const grip = grips[side]?.(item);
    if (grip === undefined) {
      continue;
    }
    setGrip(pose[side], grip);
    pose[side].weight = Math.min(1, pose[side].weight + dt * 5);
    held[side] = grip;
  }
  if (held.left !== undefined || held.right !== undefined) {
    blendStance(pose, readStance(pose), fitHands(actor, held), 1 - Math.exp(-11 * dt));
  }
  const look = lookAt(actor, item.position);
  const share = 1 - Math.exp(-6 * dt);
  pose.headPitch += (look.pitch - pose.headPitch) * share;
  pose.headYaw += (look.yaw - pose.headYaw) * share;
}
