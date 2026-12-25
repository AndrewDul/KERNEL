import type { Side } from '../animation/bodyPose.js';
import { during, ease, halt, mix, type Script } from '../animation/script.js';
import { benchSpot, pullStool, seatOf, type BenchSet } from './benchScripts.js';
import { before, facing, flat, follow, hop, reach, release, turnBy, walkAlong, walkUp, type Actor, type Body, type Grip } from './gestures.js';

/** Tak daleko przed stołem stoi krzesło podczas wymiany nóg, w metrach układu stołu. */
export const CHAIR_Z = 2.15;
/** Miejsce, w którym Patch wsiada na odsunięte krzesło. */
const BESIDE = { x: 0.98, z: 1.75 } as const;
/** Patch siada tyłem do stołu, więc na wprost ma pokój, a po bokach jest miejsce dla Pixa. */
const TURN_TIME = 1.1;

export interface LegSession {
  /** Patch siedzi, a krzesło ma zablokowane kółka. */
  onSeated: () => void;
  isEnding: () => boolean;
  /** Bok, przy którym pracuje Pix. Patch na niego patrzy. */
  side: () => Side | undefined;
  /** Wymiary ciała, które zmieniają się w czasie siedzenia. */
  body: () => Body;
}

/** Od razu sadza Patcha na krześle przed stołem, na przykład po wczytaniu przerwanej wymiany. */
export function placeChair({ stool }: BenchSet): void {
  stool.shift('Carriage', 'z', CHAIR_Z - 0.55);
}

/** Patch podchodzi do krzesła przy warsztacie, obraca się, siada i czeka, aż Pix skończy. */
export function* sitForLegs(actor: Actor, set: BenchSet, session: LegSession, isSeated: boolean): Script {
  const { puppet } = actor;
  const { walker, pose } = puppet;
  const { bench, stool } = set;
  const outward = bench.yaw;
  const lift = (): number => {
    const { seatBase, size } = session.body();
    return seatOf(set, 'mol').y - walker.y - seatBase * size;
  };
  const ride = (): void => {
    const seat = seatOf(set, 'mol');
    walker.x = seat.x;
    walker.z = seat.z;
    puppet.lift = lift();
    halt(walker);
  };
  if (isSeated) {
    placeChair(set);
    walker.yaw = outward;
    pose.sit = 1;
  } else {
    const spot = benchSpot(set, 'mol');
    yield* walkUp(actor, flat(bench.at(0.85, 0, 1.66)), spot.yaw);
    yield* pullStool(actor, set, 'PullOut');
    const carriage = stool.find('Carriage');
    const from = carriage.position.z;
    yield* walkUp(actor, flat(bench.at(BESIDE.x, 0, BESIDE.z)), outward - Math.PI / 2);
    // Przesuwa krzesło ręką dalej od blatu, żeby z obu stron zmieścił się Pix.
    const grip = (): Grip => ({
      point: seatOf(set, 'mol').add(bench.direction(0.12, -0.03, 0)),
      fingers: facing(puppet, 0.1, -0.3, 1),
      thumb: facing(puppet, 1, 0.2, 0),
      curl: 0.7,
    });
    yield* reach(actor, 'right', 0.5, grip);
    yield* during(0.9, (share, dt) => {
      stool.shift('Carriage', 'z', mix(from, CHAIR_Z - 0.55, ease(share)));
      const goal = bench.at(BESIDE.x, 0, mix(BESIDE.z, CHAIR_Z, ease(share)));
      walker.x = goal.x;
      walker.z = goal.z;
      follow(actor, 'right', grip(), dt);
    });
    yield* release(actor, 0.3);
    const start = { x: walker.x, z: walker.z, yaw: walker.yaw };
    yield* hop(actor, actor.body.hopTime, actor.body.hopHeight, (share) => {
      const seat = seatOf(set, 'mol');
      walker.x = mix(start.x, seat.x, share);
      walker.z = mix(start.z, seat.z, share);
      walker.yaw = mix(start.yaw, outward, share);
      puppet.lift = lift() * share;
      pose.sit = share;
    });
  }
  yield* during(isSeated ? 0.05 : TURN_TIME, (_, dt) => {
    ride();
    turnBy(walker, outward, 3, dt);
  });
  const edge = (side: Side) => (): Grip => {
    const sign = side === 'left' ? 1 : -1;
    // Dłonie leżą na udach, więc nie zasłaniają bioder, przy których pracuje Pix.
    return {
      point: before(puppet, sign * 0.14, session.body().seatBase * session.body().size + 0.27, 0.3),
      fingers: facing(puppet, -sign * 0.35, -0.2, 1),
      thumb: facing(puppet, -sign, 0.2, 0),
      curl: 0.4,
    };
  };
  yield* reach(actor, 'left', 0.4, edge('left'), { other: edge('right') });
  yield* reach(actor, 'right', 0.4, edge('right'), { other: edge('left') });
  session.onSeated();
  let time = 0;
  while (!session.isEnding()) {
    const dt = yield;
    time += dt;
    ride();
    follow(actor, 'left', edge('left')(), dt);
    follow(actor, 'right', edge('right')(), dt);
    const side = session.side();
    const yaw = side === undefined ? 0.25 * Math.sin(time * 0.5) : (side === 'left' ? 0.75 : -0.75) + 0.08 * Math.sin(time * 0.7);
    const pitch = side === undefined ? 0.1 : 0.34 + 0.05 * Math.sin(time * 0.9);
    pose.headYaw = mix(pose.headYaw, yaw, 1 - Math.exp(-3 * dt));
    pose.headPitch = mix(pose.headPitch, pitch, 1 - Math.exp(-3 * dt));
  }
}

/** Patch schodzi z krzesła bez wymiany, bo gracz zrezygnował przed pierwszą śrubą. */
export function* leaveChair(actor: Actor, set: BenchSet): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const { bench } = set;
  yield* release(actor, 0.4);
  const from = { x: walker.x, z: walker.z, lift: puppet.lift, yaw: walker.yaw };
  const to = bench.at(BESIDE.x, 0, CHAIR_Z);
  yield* hop(actor, body.hopTime, body.hopHeight * 0.7, (share) => {
    walker.x = mix(from.x, to.x, share);
    walker.z = mix(from.z, to.z, share);
    walker.yaw = mix(from.yaw, bench.yaw - Math.PI / 2, share);
    puppet.lift = mix(from.lift, 0, share);
    pose.sit = 1 - share;
  });
  puppet.lift = 0;
  yield* stowChair(actor, set);
}

/** Patch odprowadza krzesło dłonią pod blat. */
function* stowChair(actor: Actor, set: BenchSet): Script {
  const { puppet } = actor;
  const { walker } = puppet;
  const { bench, stool } = set;
  const from = stool.find('Carriage').position.z;
  yield* walkUp(actor, flat(bench.at(BESIDE.x, 0, CHAIR_Z)), bench.yaw - Math.PI / 2);
  const push = (): Grip => ({
    point: seatOf(set, 'mol').add(bench.direction(0.12, -0.03, 0)),
    fingers: facing(puppet, 0.1, -0.3, 1),
    thumb: facing(puppet, 1, 0.2, 0),
    curl: 0.6,
  });
  yield* reach(actor, 'right', 0.4, push);
  yield* during(1.1, (share, dt) => {
    stool.shift('Carriage', 'z', mix(from, 0.62, ease(share)));
    const goal = bench.at(BESIDE.x, 0, mix(CHAIR_Z, 1.62, ease(share)));
    walker.x = goal.x;
    walker.z = goal.z;
    follow(actor, 'right', push(), dt);
  });
  yield* release(actor, 0.4);
  yield* during(0.7, (share) => {
    stool.shift('Carriage', 'z', mix(0.62, 0, ease(share)));
  });
  yield* walkUp(actor, benchSpot(set, 'mol'), bench.yaw + Math.PI);
}

export interface StepsCues {
  /** Patch stoi pierwszy raz na nowych nogach. */
  onStand: () => void;
  /** Rozpędza się i nagle jest przy krześle. */
  onNearMiss: () => void;
}

/** Cisza, spojrzenie w dół, niepewne wstanie, podparcie o blat i pierwszy szybki spacer. */
export function* firstSteps(actor: Actor, set: BenchSet, cues: StepsCues): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const { bench, stool } = set;
  const outward = bench.yaw;
  yield* release(actor, 0.5);
  yield* during(1.7, (share) => {
    pose.headPitch = 0.5 * ease(Math.min(1, share * 2));
    pose.headYaw = 0.35 * Math.sin(share * 5);
  });
  const from = { x: walker.x, z: walker.z, lift: puppet.lift };
  const stand = bench.at(0, 0, CHAIR_Z + 0.62);
  // Długie nogi dosięgają podłogi, więc Patch nie zeskakuje, tylko się podnosi.
  yield* during(1.5, (share) => {
    const part = ease(share);
    walker.x = mix(from.x, stand.x, part);
    walker.z = mix(from.z, stand.z, part);
    puppet.lift = mix(from.lift, 0, part);
    pose.sit = 1 - part;
    pose.lean = 0.45 * Math.sin(Math.PI * share);
    pose.headPitch = 0.5 - 0.2 * part;
  });
  puppet.lift = 0;
  halt(walker);
  cues.onStand();
  // Kolana drżą, a ciało szuka równowagi.
  yield* during(1.4, (share) => {
    const wobble = Math.sin(share * 16) * (1 - share);
    pose.crouch = 0.025 + 0.02 * Math.abs(wobble);
    pose.tilt = 0.06 * wobble;
    pose.headYaw = 0.3 * wobble;
    pose.headPitch = 0.35;
  });
  const slow: Actor = { ...actor, body: { ...body, walkSpeed: 0.42 } };
  const rest = bench.at(1.08, 0, 1.5);
  yield* walkAlong(slow, [flat(bench.at(1.05, 0, CHAIR_Z + 0.4)), flat(rest)], outward + Math.PI);
  pose.headPitch = 0.1;
  const grip = (): Grip => ({
    point: bench.at(0.92, 1.045, 0.6),
    fingers: facing(puppet, 0.1, -0.1, 1),
    thumb: facing(puppet, 1, 0.1, 0),
    curl: 0.15,
  });
  yield* reach(actor, 'right', 0.5, grip);
  yield* during(1.1, (share, dt) => {
    follow(actor, 'right', grip(), dt);
    pose.crouch = 0.05 * Math.sin(Math.PI * share);
    pose.headPitch = 0.45 * Math.sin(Math.PI * share);
  });
  yield* release(actor, 0.4);
  const quick: Actor = { ...actor, body: { ...body, walkSpeed: 1.2 } };
  yield* walkAlong(quick, [flat(bench.at(1.9, 0, 2.3)), flat(bench.at(1.7, 0, 3.5)), flat(bench.at(0.2, 0, 3.9))], outward + Math.PI);
  const run: Actor = { ...actor, body: { ...body, walkSpeed: 1.9 } };
  yield* walkAlong(run, [flat(bench.at(0, 0, CHAIR_Z + 0.78))], outward + Math.PI);
  halt(walker);
  cues.onNearMiss();
  // Zatrzymuje się tuż przed krzesłem i łapie je dłonią.
  const save = (): Grip => ({
    point: seatOf(set, 'mol').add(bench.direction(0, 0, 0.18)),
    fingers: facing(puppet, 0, -0.35, 1),
    thumb: facing(puppet, 1, 0.2, 0),
    curl: 0.6,
  });
  yield* during(0.35, (share) => {
    pose.tilt = 0.2 * Math.sin(Math.PI * share);
  });
  yield* reach(actor, 'right', 0.35, save);
  const back = stool.find('Carriage').position.z;
  yield* during(0.6, (share, dt) => {
    stool.shift('Carriage', 'z', back - 0.12 * Math.sin(Math.PI * share));
    follow(actor, 'right', save(), dt);
  });
  yield* release(actor, 0.4);
  yield* walkAlong(actor, [flat(bench.at(0.95, 0, CHAIR_Z + 0.4))], outward + Math.PI);
  yield* stowChair(actor, set);
}
