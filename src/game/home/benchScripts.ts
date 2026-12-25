import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Side } from '../animation/bodyPose.js';
import { during, ease, halt, mix, type Script } from '../animation/script.js';
import type { Vec2 } from '../movement.js';
import type { Furniture } from './furniture.js';
import {
  before,
  carry,
  facing,
  flat,
  follow,
  glide,
  holdItem,
  hop,
  itemAxis,
  onItem,
  orient,
  reach,
  release,
  walkUp,
  whileMoving,
  type Actor,
  type Body,
  type Grip,
  type ItemPose,
  type Who,
} from './gestures.js';

/** Stół warsztatowy z taboretem i narzędziami. */
export interface BenchSet {
  bench: Furniture;
  stool: Furniture;
  iron: Furniture;
  screwdriver: Furniture;
  screw: Furniture;
  pcb: Furniture;
  isViceClosed: boolean;
  isLampLow: boolean;
  /** Pix stoi na taborecie zamiast siedzieć, więc jego nogi są za krawędzią blatu, a nie na nim. */
  stands?: boolean;
}

/** O tyle niżej jest siedzisko, gdy Pix na nim stoi. Barki zostają wtedy na tej samej wysokości. */
export const standDrop = ({ stands = false }: BenchSet, { seatBase, size }: Body): number =>
  stands ? seatBase * size : 0;

export type BenchJob = 'solder' | 'screw' | 'vice' | 'lamp' | 'light' | 'leave';

/** Własna praca na siedząco. `ride` utrzymuje postać na taborecie i trzeba je wołać co klatkę. */
export type BenchTask = (ride: () => void) => Script;

export interface BenchSession {
  onSeated: () => void;
  /** Następne zadanie albo undefined, gdy postać ma chwilę posiedzieć. */
  next: () => BenchJob | BenchTask | undefined;
  /** Zadanie skończone albo przerwane, a narzędzia leżą na swoich miejscach. */
  onDone: () => void;
  /** Prośba o przerwanie. Narzędzie najpierw wraca na podstawkę. */
  isCancelled: () => boolean;
  /** Dym spod grotu. Undefined go gasi. */
  smoke: (from: Vector3 | undefined) => void;
  switchLight: () => void;
  /** Miejsce dłoni przed blatem, gdy leży na nim duży sprzęt. Metry w układzie stołu. */
  edge?: number;
  /** Wysokość dłoni nad blatem, na przykład na brzegu sprzętu. */
  rest?: number;
  /** Miejsce i wysokość taboretu, gdy Pix pracuje nad wyższym sprzętem. */
  seatZ?: number;
  raise?: number;
}

/** Ustawienie taboretu i płytki dobrane do wzrostu. Metry, układ stołu. */
interface BenchFit {
  /** O tyle unosi się siedzisko, żeby barki znalazły się nad blatem. */
  raise: number;
  /** Miejsce osi siedzącej postaci: najbliżej krawędzi, jak pozwalają nogi i brzuch. */
  seatZ: number;
  /** Środek płytki podczas pracy. */
  workZ: number;
  /** Miejsce, z którego postać odsuwa taboret, i bok, z którego siada. */
  pull: Vec2;
  side: Vec2;
  approach: Vec2;
}

const FITS: Readonly<Record<Who, BenchFit>> = {
  pix: {
    raise: 0.28,
    seatZ: 0.99,
    workZ: 0.47,
    pull: { x: 0.5, z: 1.42 },
    side: { x: 0.68, z: 1.62 },
    approach: { x: 0.5, z: 1.75 },
  },
  mol: {
    raise: 0,
    seatZ: 1.12,
    workZ: 0.52,
    pull: { x: 0.85, z: 1.66 },
    side: { x: 0.98, z: 1.75 },
    approach: { x: 0.9, z: 2 },
  },
};

/** Wysokość osi siedziska nad wózkiem taboretu. */
export const SWIVEL = 0.42;
/** Wierzch blatu i płytki. */
export const TOP = 1.034;
const BOARD_TOP = TOP + 0.05;
/** Dodatkowe uniesienie, z którego Pix sięga do klosza lampy. */
const LAMP_RAISE = 0.14;
const VICE_X = 0.72;

export function benchSpot({ bench }: BenchSet, who: Who): Vec2 & { yaw: number } {
  const { x, z } = FITS[who].approach;
  return { ...flat(bench.at(x, 0, z)), yaw: bench.yaw + Math.PI };
}

/** Siedzisko w metrach świata. */
export function seatOf({ stool }: BenchSet, who: Who): Vector3 {
  return stool.point(who === 'pix' ? 'SitPoint_Pix' : 'SitPoint_Mol');
}

/**
 * Cała praca przy warsztacie: odsunięcie taboretu, siadanie, dosunięcie, zadania z `session`,
 * a na koniec odsunięcie, wstanie i wsunięcie taboretu pod blat.
 */
export function* useBench(actor: Actor, set: BenchSet, session: BenchSession): Script {
  const { puppet, body, who } = actor;
  const { walker, pose } = puppet;
  const { bench, stool } = set;
  const fit = FITS[who];
  const inward = bench.yaw + Math.PI;
  const spot = (at: Vec2): Vec2 => flat(bench.at(at.x, 0, at.z));
  const drop = standDrop(set, body);
  const lift = (): number => seatOf(set, who).y - walker.y - body.seatBase * body.size + drop;

  yield* walkUp(actor, spot(fit.pull), inward);
  yield* pullStool(actor, set, 'PullOut');
  const beside = bench.at(fit.side.x, 0, fit.side.z);
  yield* walkUp(actor, flat(beside), inward);
  const start = { x: walker.x, z: walker.z };
  yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
    const seat = seatOf(set, who);
    walker.x = mix(start.x, seat.x, share);
    walker.z = mix(start.z, seat.z, share);
    puppet.lift = lift() * share;
    pose.sit = drop > 0 ? 0 : share;
  });

  const ride = (): void => {
    const seat = seatOf(set, who);
    walker.x = seat.x;
    walker.z = seat.z;
    puppet.lift = lift();
    halt(walker);
  };
  yield* raiseSeat(set, (session.raise ?? fit.raise) - drop, 0.7, ride);
  const seatZ = (): number => seatOf(set, who).z;
  const goalZ = bench.at(0, 0, session.seatZ ?? fit.seatZ).z;
  const roll = stool.run('RollIn', {
    speed: 0.8,
    until: () => (seatZ() - goalZ) * Math.cos(bench.yaw) <= 0,
  });
  yield* whileMoving(roll, ride);
  yield* restHands(actor, set, 0.45, session.edge, session.rest);

  session.onSeated();
  let time = 0;
  for (;;) {
    const dt = yield;
    time += dt;
    ride();
    pose.headPitch = 0.3 + Math.sin(time * 0.8) * 0.05;
    pose.headYaw = Math.sin(time * 0.43) * 0.18;
    const job = session.next();
    if (job === 'leave') {
      break;
    }
    if (typeof job === 'function') {
      yield* job(ride);
      session.onDone();
    } else if (job !== undefined) {
      yield* work(actor, set, session, job, ride);
      yield* restHands(actor, set, 0.4);
      session.onDone();
    }
  }

  yield* release(actor, 0.35);
  yield* whileMoving(stool.run('RollBack', { speed: 0.9, resume: true }), ride);
  yield* raiseSeat(set, 0, 0.6, ride);
  const from = { x: walker.x, z: walker.z, lift: puppet.lift };
  yield* hop(actor, body.hopTime, body.hopHeight * 0.7, (share) => {
    walker.x = mix(from.x, beside.x, share);
    walker.z = mix(from.z, beside.z, share);
    puppet.lift = mix(from.lift, 0, share);
    pose.sit = drop > 0 ? 0 : 1 - share;
  });
  puppet.lift = 0;
  yield* walkUp(actor, spot({ x: fit.pull.x, z: fit.pull.z + 0.85 }), inward);
  yield* pullStool(actor, set, 'Stow');
  yield* walkUp(actor, spot(fit.approach), inward);
}

/** Ręka trzyma brzeg siedziska, a postać idzie razem z taboretem. */
export function* pullStool(actor: Actor, set: BenchSet, clip: 'PullOut' | 'Stow'): Script {
  const { bench, stool } = set;
  const { walker } = actor.puppet;
  const fit = FITS[actor.who];
  const side = actor.who === 'pix' ? 0.2 : 0.3;
  const grip = (): Grip => ({
    point: seatOf(set, actor.who).add(bench.direction(side, -0.04, 0.32).scale(0.38)),
    fingers: facing(actor.puppet, 0.35, -0.35, 0.8),
    thumb: facing(actor.puppet, -0.9, 0.1, 0.3),
    curl: 0.7,
  });
  yield* reach(actor, 'left', 0.55, grip);
  const track = stool.run(clip, { speed: 0.85 });
  const gap = fit.pull.z - 0.55;
  yield* whileMoving(track, (dt) => {
    const seat = seatOf(set, actor.who);
    const spot = bench.at(fit.pull.x, 0, 0);
    glide(walker, { x: spot.x, z: seat.z + gap * Math.cos(bench.yaw) }, 2, dt);
    follow(actor, 'left', grip(), dt);
  });
  halt(walker);
  yield* release(actor, 0.35);
}

function* raiseSeat(
  { stool }: BenchSet,
  raise: number,
  seconds: number,
  ride: () => void,
): Script {
  const from = stool.find('Swivel').position.y;
  if (Math.abs(from - SWIVEL - raise) < 1e-4) {
    return;
  }
  yield* during(seconds, (share) => {
    stool.shift('Swivel', 'y', mix(from, SWIVEL + raise, ease(share)));
    ride();
  });
}

/** Dłonie leżą na brzegu blatu po obu stronach płytki. */
export function* restHands(
  actor: Actor,
  { bench }: BenchSet,
  seconds: number,
  edgeZ = 0.56,
  height = 0.015,
): Script {
  const { puppet, body } = actor;
  const grip = (side: Side) => (): Grip => {
    const sign = side === 'left' ? 1 : -1;
    const shoulder = before(puppet, sign * body.shoulderX * 1.25 * body.size, 0, 0);
    const edge = bench.at(0, TOP, edgeZ);
    return {
      point: new Vector3(shoulder.x, edge.y + height, edge.z),
      fingers: facing(puppet, -sign * 0.25, -0.05, 1),
      thumb: facing(puppet, -sign, 0.1, 0.2),
      curl: 0.25,
    };
  };
  yield* reach(actor, 'left', seconds * 0.5, grip('left'), { other: grip('right') });
  yield* reach(actor, 'right', seconds * 0.5, grip('right'), { other: grip('left') });
}

function* work(
  actor: Actor,
  set: BenchSet,
  session: BenchSession,
  job: Exclude<BenchJob, 'leave'>,
  ride: () => void,
): Script {
  switch (job) {
    case 'solder':
      yield* slideBoard(actor, set, true);
      yield* solder(actor, set, session);
      yield* slideBoard(actor, set, false);
      return;
    case 'screw':
      yield* slideBoard(actor, set, true);
      yield* driveScrew(actor, set, session);
      yield* slideBoard(actor, set, false);
      return;
    case 'vice':
      yield* turnVice(actor, set, ride);
      return;
    case 'lamp':
    case 'light':
      yield* useBenchLamp(actor, set, session, job, ride);
  }
}

/** Chwyt płytki za krótszy brzeg. */
function boardGrip(actor: Actor, side: Side): (item: ItemPose) => Grip {
  const sign = side === 'left' ? 1 : -1;
  return (item) => ({
    // Siedzący patrzy w stronę −Z płytki, więc jego lewa strona to −X.
    point: onItem(item, -sign * 0.2, 0.035, 0.06),
    fingers: facing(actor.puppet, -sign * 0.55, -0.35, 0.75),
    thumb: facing(actor.puppet, -sign * 0.5, 0.5, -0.4),
    curl: 0.35,
  });
}

function boardAt({ bench, pcb }: BenchSet, z: number): ItemPose {
  return { position: bench.at(0, TOP, z), rotation: pcb.homePose().rotation };
}

/** Obie dłonie przysuwają płytkę albo odsuwają ją na miejsce. */
function* slideBoard(actor: Actor, set: BenchSet, isNear: boolean): Script {
  const { pcb } = set;
  const at = (): ItemPose => ({
    position: pcb.node.getAbsolutePosition(),
    rotation: pcb.node.absoluteRotationQuaternion,
  });
  const left = (): Grip => boardGrip(actor, 'left')(at());
  const right = (): Grip => boardGrip(actor, 'right')(at());
  yield* reach(actor, 'left', 0.4, left, { other: right });
  yield* reach(actor, 'right', 0.35, right, { other: left });
  const goal = isNear ? boardAt(set, FITS[actor.who].workZ) : pcb.homePose();
  yield* carry(
    actor,
    pcb,
    0.7,
    () => goal,
    { left: boardGrip(actor, 'left'), right: boardGrip(actor, 'right') },
    0,
  );
  if (!isNear) {
    pcb.putBack();
  }
}

/** Czubek narzędzia i rękojeść w jego układzie, z modelu. */
const TIP = { x: 0, y: 0.041, z: 0.22 };
const HANDLE = { x: 0, y: 0.04, z: -0.07 };

/** Narzędzie z czubkiem w `tip`, skierowane wzdłuż `along`. */
export function toolPose(actor: Actor, tip: Vector3, along: Vector3, spin = 0): ItemPose {
  const upright = orient(along, facing(actor.puppet, 0, 0.35, 1));
  const rotation = upright.multiply(Quaternion.RotationAxis(new Vector3(0, 0, 1), spin));
  const offset = new Vector3(0, 0, TIP.z).applyRotationQuaternionInPlace(rotation);
  // Trzonek leży 4 cm nad spodem modelu, więc obrót idzie wokół niego, a nie wokół spodu.
  const axis = new Vector3(0, TIP.y, 0).applyRotationQuaternionInPlace(rotation);
  return { position: tip.subtract(offset).subtractInPlace(axis), rotation };
}

/** Dłoń zamknięta na rękojeści, z palcami w stronę czubka. */
export function toolGrip(actor: Actor, side: Side): (item: ItemPose) => Grip {
  const sign = side === 'left' ? 1 : -1;
  return (item) => {
    const along = itemAxis(item, 0, 0, 1);
    return {
      point: onItem(item, HANDLE.x, HANDLE.y, HANDLE.z + 0.05),
      fingers: along
        .scale(0.75)
        .add(facing(actor.puppet, -sign * 0.35, -0.3, 0.5).scale(0.6))
        .normalize(),
      thumb: facing(actor.puppet, -sign, 0.35, 0.1),
      curl: 0.8,
    };
  };
}

const POINTS = [
  { x: 0.09, z: 0.03 },
  { x: -0.03, z: -0.02 },
] as const;

/** Bierze lutownicę, dotyka grotem dwóch pól na płytce i odstawia ją na podstawkę. */
function* solder(actor: Actor, set: BenchSet, session: BenchSession): Script {
  const { iron, bench } = set;
  const { workZ } = FITS[actor.who];
  const grip = toolGrip(actor, 'right');
  const along = facing(actor.puppet, 0.22, -0.8, 0.5);
  yield* reach(actor, 'right', 0.6, () => grip(iron.homePose()));
  const target = ({ x, z }: Vec2, height: number): ItemPose =>
    toolPose(actor, bench.at(x, BOARD_TOP + height, workZ + z), along);
  for (const [index, point] of POINTS.entries()) {
    if (session.isCancelled()) {
      break;
    }
    yield* carry(actor, iron, index === 0 ? 0.8 : 0.4, () => target(point, 0.07), {
      right: grip,
    });
    yield* carry(actor, iron, 0.3, () => target(point, 0), { right: grip }, 0);
    let held = 0;
    while (held < 1 && !session.isCancelled()) {
      const dt = yield;
      held += dt;
      if (held > 0.1) {
        session.smoke(bench.at(point.x, BOARD_TOP, workZ + point.z));
      }
      const pose = target(point, 0);
      pose.position.x += Math.sin(held * 23) * 0.0012;
      iron.hold(pose.position, pose.rotation);
      holdItem(actor, pose, { right: grip }, dt);
    }
    session.smoke(undefined);
    yield* carry(actor, iron, 0.3, () => target(point, 0.09), { right: grip }, 0);
  }
  yield* carry(actor, iron, 0.8, () => iron.homePose(), { right: grip });
  iron.putBack();
}

const SCREW_HEIGHT = 0.08;
const SCREW_AT = { x: 0.13, z: 0.07 };

/** Prawa ręka stawia śrubę na płytce, a lewa wkręca ją śrubokrętem. */
function* driveScrew(actor: Actor, set: BenchSet, session: BenchSession): Script {
  const { screw, screwdriver, bench } = set;
  const { workZ } = FITS[actor.who];
  const pinch = (item: ItemPose): Grip => ({
    point: onItem(item, 0, SCREW_HEIGHT * 0.7, 0),
    fingers: facing(actor.puppet, 0.25, -0.75, 0.5),
    thumb: facing(actor.puppet, 1, 0.1, 0.1),
    curl: 0.55,
  });
  const standing = (depth: number, spin: number): ItemPose => ({
    position: bench.at(SCREW_AT.x, BOARD_TOP - 0.01 - depth, workZ + SCREW_AT.z),
    rotation: Quaternion.RotationAxis(Vector3.Up(), spin),
  });
  yield* reach(actor, 'right', 0.5, () => pinch(screw.homePose()));
  yield* carry(actor, screw, 0.6, () => standing(0, 0), { right: pinch });

  const grip = toolGrip(actor, 'left');
  const along = facing(actor.puppet, -0.12, -0.97, 0.12);
  yield* reach(actor, 'left', 0.6, () => grip(screwdriver.homePose()));
  const above = (depth: number, height: number, spin = 0): ItemPose =>
    toolPose(
      actor,
      bench.at(
        SCREW_AT.x,
        BOARD_TOP - 0.01 - depth + SCREW_HEIGHT + height,
        workZ + SCREW_AT.z,
      ),
      along,
      spin,
    );
  yield* carry(actor, screwdriver, 0.8, () => above(0, 0.06), { left: grip });
  yield* carry(actor, screwdriver, 0.25, () => above(0, 0), { left: grip }, 0);
  let depth = 0;
  let turned = 0;
  for (let stroke = 0; stroke < 3 && !session.isCancelled(); stroke++) {
    // Obrót nadgarstka wkręca śrubę o ćwierć obrotu, a powrót zostawia ją w miejscu.
    const from = { depth, turned };
    yield* during(0.42, (share, dt) => {
      const part = ease(share);
      depth = from.depth + 0.012 * part;
      turned = from.turned + 1.5 * part;
      const pose = above(depth, 0, turned);
      screwdriver.hold(pose.position, pose.rotation);
      const item = standing(depth, turned);
      screw.hold(item.position, item.rotation);
      // Dłoń schodzi razem z rękojeścią, więc narzędzie ani na chwilę nie zostaje bez podparcia.
      holdItem(actor, pose, { left: grip }, dt);
    });
    yield* during(0.28, (share, dt) => {
      const pose = above(depth, 0.004, turned - 1.5 * ease(share));
      screwdriver.hold(pose.position, pose.rotation);
      holdItem(actor, pose, { left: grip }, dt);
    });
  }
  yield* carry(actor, screwdriver, 0.8, () => screwdriver.homePose(), { left: grip });
  screwdriver.putBack();
  yield* reach(actor, 'right', 0.3, () => pinch(standing(depth, turned)));
  yield* carry(actor, screw, 0.6, () => screw.homePose(), { right: pinch });
  screw.putBack();
}

/** Podjeżdża taboretem w bok i przesuwa ruchomą szczękę imadła. */
function* turnVice(actor: Actor, set: BenchSet, ride: () => void): Script {
  const { bench, stool } = set;
  const from = {
    x: stool.find('Carriage').position.x,
    z: stool.find('Carriage').position.z,
  };
  const away = { x: VICE_X, z: from.z + 0.04 };
  yield* rollSideways(actor, set, from, away, ride);
  const jaw = bench.find('Jaw');
  const grip = (): Grip => ({
    point: Vector3.TransformCoordinates(new Vector3(0.05, 0.05, 0.19), jaw.getWorldMatrix()),
    fingers: facing(actor.puppet, 0.35, 0.05, 0.9),
    thumb: facing(actor.puppet, 0.9, 0.35, 0),
    curl: 0.55,
  });
  yield* reach(actor, 'right', 0.5, grip);
  yield* whileMoving(bench.run(set.isViceClosed ? 'ViceOpen' : 'ViceClose'), (dt) => {
    follow(actor, 'right', grip(), dt);
  });
  set.isViceClosed = !set.isViceClosed;
  yield* rollSideways(actor, set, away, from, ride);
}

/** Dłonie odpychają się od krawędzi blatu, a kółka jadą w bok. */
function* rollSideways(
  actor: Actor,
  set: BenchSet,
  from: Vec2,
  to: Vec2,
  ride: () => void,
): Script {
  const { stool } = set;
  yield* release(actor, 0.25, ['right', 'left']);
  yield* during(1.1, (share) => {
    const part = ease(share);
    stool.shift('Carriage', 'x', mix(from.x, to.x, part));
    stool.shift('Carriage', 'z', mix(from.z, to.z, part));
    actor.puppet.pose.lean = Math.sin(Math.PI * share) * 0.12;
    ride();
  });
  actor.puppet.pose.lean = 0;
}

/** Przestawia ramię lampy albo naciska włącznik na kloszu. */
function* useBenchLamp(
  actor: Actor,
  set: BenchSet,
  session: BenchSession,
  job: 'lamp' | 'light',
  ride: () => void,
): Script {
  const { bench, stool } = set;
  const { raise } = FITS[actor.who];
  const carriage = stool.find('Carriage').position;
  const from = { x: carriage.x, z: carriage.z };
  const near = { x: -0.42, z: from.z };
  yield* release(actor, 0.25);
  yield* rollSideways(actor, set, from, near, ride);
  yield* raiseSeat(set, raise + LAMP_RAISE, 0.5, ride);
  const head = bench.find('LampHead');
  const grip = (): Grip => ({
    // Przedni brzeg klosza.
    point: Vector3.TransformCoordinates(new Vector3(0.52, -0.2, 0.42), head.getWorldMatrix()),
    fingers: facing(actor.puppet, 0.5, 0.35, 0.8),
    thumb: facing(actor.puppet, -0.4, 0.85, 0),
    curl: 0.5,
  });
  yield* reach(actor, 'left', 0.6, grip);
  if (job === 'lamp') {
    yield* whileMoving(bench.run('LampAdjust', { reverse: set.isLampLow }), (dt) => {
      follow(actor, 'left', grip(), dt);
    });
    set.isLampLow = !set.isLampLow;
  } else {
    yield* during(0.12);
    session.switchLight();
    yield* during(0.2);
  }
  yield* release(actor, 0.35);
  yield* raiseSeat(set, raise, 0.5, ride);
  yield* rollSideways(actor, set, near, from, ride);
}
