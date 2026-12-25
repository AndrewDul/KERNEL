import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, halt, mix, type Script } from '../animation/script.js';
import { shortestAngle, type Vec2 } from '../movement.js';
import type { Furniture } from './furniture.js';
import {
  before,
  facing,
  flat,
  hop,
  reach,
  release,
  walkUp,
  type Actor,
  type Grip,
  type Who,
} from './gestures.js';

export type BedWish = 'sit' | 'lie' | 'stand';

export interface BedSession {
  onSeated: () => void;
  onLying: () => void;
  /** Czego postać chce teraz. Undefined znaczy: odpoczywaj dalej. */
  next: () => BedWish | undefined;
}

/** Ułożenie ciała dobrane do modelu. Metry w układzie łóżka: +Z to stopy, −X to brzeg. */
interface BedFit {
  /** Miejsce przed łóżkiem i miejsce tuż przy jego brzegu. */
  approach: Vec2;
  edge: Vec2;
  /** Biodra siedzącego na brzegu i wysokość siedzenia po ugięciu materaca. */
  sit: Vec2;
  seat: number;
  /** Biodra leżącego i ich wysokość nad podłogą. */
  lie: Vec2;
  hips: number;
  /** Odchylenie leżącego od pionu. Resztę podpiera poduszka, a u Patcha jego plecak. */
  recline: number;
  /** Ugięcie kolan leżącego i pochylenie głowy do przodu. */
  knees: number;
  nod: number;
}

/**
 * Wysokości wynikają z najniższych punktów modeli. Pix leży na miednicy i tyle głowy, bo hełm
 * wystaje za plecy. Patch opiera się na plecaku, więc jego biodra są wyżej, a nogi zwisają na koc.
 */
const FITS: Readonly<Record<Who, BedFit>> = {
  pix: {
    approach: { x: -1.72, z: 0.25 },
    edge: { x: -1.2, z: 0.17 },
    sit: { x: -0.76, z: 0.17 },
    seat: 0.53,
    lie: { x: 0, z: -0.38 },
    hips: 0.725,
    recline: 1.13,
    knees: 0.12,
    nod: 0.12,
  },
  mol: {
    approach: { x: -1.9, z: 0.35 },
    edge: { x: -1.42, z: 0.25 },
    sit: { x: -0.86, z: 0.25 },
    seat: 0.53,
    lie: { x: 0, z: -0.12 },
    hips: 1.09,
    recline: 1.05,
    knees: 0.1,
    nod: 0.3,
  },
};

export function bedSpot(bed: Furniture, who: Who): Vec2 & { yaw: number } {
  const { x, z } = FITS[who].approach;
  return { ...flat(bed.at(x, 0, z)), yaw: bed.yaw + Math.PI / 2 };
}

/** Odpoczynek w łóżku: siadanie na brzegu, leżenie, powrót do siedzenia i wstanie. */
export function* restInBed(actor: Actor, bed: Furniture, session: BedSession): Script {
  const { puppet, body, who } = actor;
  const { walker, pose } = puppet;
  const fit = FITS[who];
  const outward = bed.yaw - Math.PI / 2;
  const place = ({ x, z }: Vec2): Vector3 => bed.at(x, 0, z);
  const seatLift = fit.seat - body.seatBase * body.size;

  // Najpierw przodem do łóżka, a potem obrót i cofnięcie się do brzegu.
  yield* walkUp(actor, flat(place(fit.approach)), outward);
  yield* walkUp(actor, flat(place(fit.edge)), outward);
  const edge = place(fit.edge);
  const sit = place(fit.sit);
  bed.run('SeatCompress', { speed: 0.4 / body.hopTime });
  yield* hop(actor, body.hopTime, body.hopHeight * 0.5, (share) => {
    walker.x = mix(edge.x, sit.x, share);
    walker.z = mix(edge.z, sit.z, share);
    puppet.lift = seatLift * share;
    pose.sit = share;
  });
  yield* handsOnEdge(actor);
  session.onSeated();

  let isLying = false;
  let time = 0;
  for (;;) {
    const dt = yield;
    time += dt;
    halt(walker);
    // Spokojny oddech: tułów unosi się i opada.
    const breath = Math.sin(time * 1.5);
    pose.lean = (isLying ? 0.015 : 0.05) + breath * 0.012;
    pose.headYaw = Math.sin(time * 0.37) * (isLying ? 0.08 : 0.3);
    const wish = session.next();
    if (wish === 'stand' && !isLying) {
      break;
    }
    if (wish === 'lie' && !isLying) {
      yield* lieDown(actor, bed);
      isLying = true;
      session.onLying();
    } else if ((wish === 'sit' || wish === 'stand') && isLying) {
      yield* sitUp(actor, bed);
      isLying = false;
      session.onSeated();
      if (wish === 'stand') {
        break;
      }
    }
  }

  yield* release(actor, 0.35);
  bed.run('Recover', { speed: 0.6 / body.hopTime });
  yield* hop(actor, body.hopTime, body.hopHeight * 0.4, (share) => {
    walker.x = mix(sit.x, edge.x, share);
    walker.z = mix(sit.z, edge.z, share);
    puppet.lift = seatLift * (1 - share);
    pose.sit = 1 - share;
  });
  puppet.lift = 0;
  yield* walkUp(actor, flat(place(fit.approach)), outward);
}

/** Dłonie oparte o materac po obu stronach bioder. */
function* handsOnEdge(actor: Actor): Script {
  const { puppet, body } = actor;
  const grip = (sign: number) => (): Grip => ({
    point: before(
      puppet,
      sign * (body.shoulderX + 0.07) * body.size,
      body.seatBase * body.size + 0.05,
      0.04 * body.size,
    ),
    fingers: facing(puppet, sign * 0.35, -0.35, 0.85),
    thumb: facing(puppet, -sign, 0, 0.25),
    curl: 0.2,
  });
  yield* reach(actor, 'left', 0.3, grip(1), { isHeadFree: true });
  yield* reach(actor, 'right', 0.3, grip(-1), { isHeadFree: true });
}

/** Dłonie splecione na brzuchu leżącego. Punkt liczy się od bioder wzdłuż położonego tułowia. */
function bellyGrip(actor: Actor, fit: BedFit, sign: number): Grip {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const up = facing(puppet, 0, Math.cos(pose.recline), -Math.sin(pose.recline));
  const out = facing(puppet, 0, Math.sin(pose.recline), Math.cos(pose.recline));
  const hips = new Vector3(walker.x, walker.y + fit.hips, walker.z);
  const front = actor.who === 'pix' ? 0.095 : 0.262;
  return {
    point: hips
      .add(up.scale((body.waist - body.hips + 0.06) * body.size))
      .addInPlace(out.scale(front * body.size))
      .addInPlace(facing(puppet, sign, 0, 0).scale(0.02 * body.size)),
    fingers: facing(puppet, -sign, 0, 0).add(out.scale(-0.12)).normalize(),
    thumb: up,
    curl: 0.25,
  };
}

/** Obrót na plecy z uniesieniem nóg na materac. */
function* lieDown(actor: Actor, bed: Furniture): Script {
  yield* release(actor, 0.25);
  bed.run('LieCompress', { speed: 0.55 });
  yield* turnOver(actor, bed, true);
}

function* sitUp(actor: Actor, bed: Furniture): Script {
  yield* release(actor, 0.35);
  bed.run('ToSeat', { speed: 0.55 });
  yield* turnOver(actor, bed, false);
  yield* handsOnEdge(actor);
}

function* turnOver(actor: Actor, bed: Furniture, isDown: boolean): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const fit = FITS[actor.who];
  const sit = bed.at(fit.sit.x, 0, fit.sit.z);
  const lie = bed.at(fit.lie.x, 0, fit.lie.z);
  const outward = bed.yaw - Math.PI / 2;
  const turn = shortestAngle(outward, bed.yaw);
  const seatLift = fit.seat - body.seatBase * body.size;
  const lieLift = fit.hips - body.hips * body.size;
  /** 0 to siedzenie na brzegu, 1 to leżenie. */
  const show = (at: number): void => {
    // Najpierw nogi wędrują na łóżko razem z obrotem, a potem ciało kładzie się na plecach.
    const spin = ease(Math.min(1, at / 0.6));
    const back = ease(Math.max(0, Math.min(1, (at - 0.3) / 0.7)));
    walker.x = mix(sit.x, lie.x, spin);
    walker.z = mix(sit.z, lie.z, spin);
    walker.yaw = outward + turn * spin;
    puppet.lift = mix(seatLift, lieLift, back) + Math.sin(Math.PI * spin) * 0.05;
    pose.recline = fit.recline * back + 0.25 * Math.sin(Math.PI * spin) * (1 - back);
    pose.sit = mix(1, fit.knees, back);
    pose.headPitch = fit.nod * back;
    layTailBeside(actor, bed, back);
    if (at >= 0.75) {
      for (const [side, sign] of [
        ['left', 1],
        ['right', -1],
      ] as const) {
        Object.assign(pose[side], bellyGrip(actor, fit, sign), {
          weight: ease((at - 0.75) / 0.25),
        });
      }
    } else {
      pose.left.weight = 0;
      pose.right.weight = 0;
    }
  };
  halt(walker);
  yield* during(2.1, (share) => {
    show(isDown ? share : 1 - share);
  });
}

/** Przewód Pixa leży na kocu obok niego, od strony brzegu, a wtyczka przy stopach. */
function layTailBeside(actor: Actor, bed: Furniture, share: number): void {
  if (actor.who !== 'pix') {
    return;
  }
  const { tail } = actor.puppet.pose;
  tail.weight = share;
  tail.point.copyFrom(bed.at(-0.56, 0.64, 0.42));
  tail.leave.copyFrom(bed.direction(-0.9, 0.05, -0.35));
  tail.floor = bed.at(0, 0.635, 0).y;
  // Wtyczka leży płasko i wskazuje stopy.
  const along = bed.direction(0.15, 0, 1);
  const up = Vector3.Up();
  tail.rotation.copyFrom(plugAlong(along, up));
}

/** Obrót wtyczki, której bolce (+Y) wskazują `along`, a grzbiet (+Z) `back`. */
export function plugAlong(along: Vector3, back: Vector3): Quaternion {
  const y = along.normalizeToNew();
  const x = Vector3.Cross(y, back).normalize();
  const z = Vector3.Cross(x, y);
  return Quaternion.RotationQuaternionFromAxis(x, y, z);
}
