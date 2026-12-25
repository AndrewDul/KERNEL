import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, halt, mix, type Script } from '../animation/script.js';
import type { Vec2 } from '../movement.js';
import type { Pins } from './escapeLink.js';
import type { Furniture } from './furniture.js';
import {
  before,
  facing,
  flat,
  follow,
  lookAt,
  reach,
  release,
  walkAlong,
  walkUp,
  whileMoving,
  type Actor,
  type Grip,
} from './gestures.js';

/** Bolce w układzie kości wtyczki, w modelu Pixa w skali 1. Środki końców, z siatki. */
export const PIN_A = new Vector3(-0.0236, 0.1726, -0.0051);
export const PIN_B = new Vector3(0.0236, 0.1726, 0.0051);

/** To, co obie postacie wiedzą o sobie nawzajem przy szafie. */
export interface PanelSession {
  /** Kość wtyczki Pixa: bieżące położenie i obrót w świecie. */
  plug: () => { position: Vector3; rotation: Quaternion };
  canReach: (point: Vector3) => boolean;
  /** Bolce naprawdę siedzą w gnieździe. Mierzone z modeli, a nie z czasu animacji. */
  isPlugged: () => boolean;
  isCrossed: () => boolean;
  /** Pix ma się rozłączyć, a Patch puścić dźwignię. */
  isEnding: () => boolean;
  /** Patch trzyma opuszczoną dźwignię. */
  setLever: (isHeld: boolean) => void;
  onReject: () => void;
  onPlugged: () => void;
  onOutOfReach: () => void;
}

/** Moduł Przywróć w dłoni Patcha i w gnieździe szafy. */
export interface ModuleProp {
  /** Ustawia środek podstawy modułu i jego przód. `size` od 0 do 1 pokazuje go w dłoni. */
  place: (point: Vector3, yaw: number, size: number) => void;
  hide: () => void;
  /** Moduł siedzi w gnieździe. */
  onInserted: () => void;
}

const PIX_PLACE = { x: -0.42, z: 1.36 };
/** Pix stoi prawym bokiem do szafy, bo tam sam układa się jego przewód. */
const PIX_YAW = -2.2;
/** Gniazdo modułu nad dźwignią, w układzie szafy. Moduł wsuwa się w głąb o tyle metrów. */
const MODULE_SLOT = { x: 0.2, y: 1.36, z: 0.33 };
const MODULE_PUSH = 0.24;
const MOL_APPROACH = { x: 1.05, z: 1.62 };
const MOL_PLACE = { x: 0.86, z: 1.02 };
/** Tu Patch odchodzi po wszystkim, żeby Pix miał miejsce na zamknięcie drzwi i odejście. */
const MOL_AWAY = { x: 0.9, z: 3.2 };

/** Miejsce Pixa przy gniazdach i kierunek, w którym stoi. */
export function pixPanelSpot(panel: Furniture): Vec2 & { yaw: number } {
  return { ...flat(panel.at(PIX_PLACE.x, 0, PIX_PLACE.z)), yaw: panel.yaw + PIX_YAW };
}

export function molPanelSpot(panel: Furniture): Vec2 {
  return flat(panel.at(MOL_APPROACH.x, 0, MOL_APPROACH.z));
}

/** Gniazda szafy: styki i kierunek wkładania. */
export function socketPins(panel: Furniture): Pins {
  return {
    a: panel.point('ContactA'),
    b: panel.point('ContactB'),
    into: panel.direction(0, 0, -1),
  };
}

/** Bolce wtyczki o podanym położeniu kości. */
export function plugPins(
  { position, rotation }: { position: Vector3; rotation: Quaternion },
  size: number,
): Pins {
  const at = (pin: Vector3): Vector3 =>
    pin.scale(size).applyRotationQuaternionInPlace(rotation).addInPlace(position);
  return {
    a: at(PIN_A),
    b: at(PIN_B),
    into: new Vector3(0, 1, 0).applyRotationQuaternionInPlace(rotation),
  };
}

/** Położenie wtyczki wpiętej w gniazdo. `isCrossed` odwraca ją o pół obrotu. */
export function pluggedPose(
  panel: Furniture,
  size: number,
  isCrossed: boolean,
): { position: Vector3; rotation: Quaternion } {
  const { a, b, into } = socketPins(panel);
  const across = b.subtract(a).normalize().scaleInPlace(isCrossed ? -1 : 1);
  const pins = PIN_B.subtract(PIN_A).normalize();
  const local = Quaternion.RotationQuaternionFromAxis(
    pins,
    new Vector3(0, 1, 0),
    Vector3.Cross(pins, new Vector3(0, 1, 0)),
  );
  const world = Quaternion.RotationQuaternionFromAxis(across, into, Vector3.Cross(across, into));
  const rotation = world.multiply(Quaternion.Inverse(local)).normalize();
  const middle = PIN_A.add(PIN_B)
    .scaleInPlace(size / 2)
    .applyRotationQuaternionInPlace(rotation);
  return { rotation, position: a.add(b).scaleInPlace(0.5).subtractInPlace(middle) };
}

/** Odległość, z której wtyczka celuje w gniazdo (węzeł PlugApproach). */
const AIM = 0.222;

/**
 * Pix przy otwartej szafie: unosi przewód, celuje wtyczką, wpina ją, czeka i wypina.
 * `isFirstTry` wpina ją najpierw odwrotnie, więc szafa odrzuca połączenie.
 */
export function* plugIn(
  actor: Actor,
  panel: Furniture,
  session: PanelSession,
  isFirstTry: boolean,
): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const { tail } = pose;
  const place = pixPanelSpot(panel);
  yield* walkUp(actor, place, place.yaw);
  halt(walker);

  let isCrossed = isFirstTry;
  /** 1 to wtyczka przed gniazdem, 0 to wtyczka wpięta do końca. */
  const aimAt = (away: number): { position: Vector3; rotation: Quaternion } => {
    const { position, rotation } = pluggedPose(panel, body.size, isCrossed);
    return { rotation, position: position.add(panel.direction(0, 0, 1).scale(AIM * away)) };
  };
  if (!session.canReach(aimAt(0).position)) {
    session.onOutOfReach();
    return;
  }

  // Przewód unosi się sam, bo to część ciała Pixa.
  const rest = session.plug();
  tail.leave.copyFrom(facing(puppet, -0.35, 0.05, -1));
  tail.floor = walker.y + 0.04;
  tail.point.copyFrom(rest.position);
  tail.rotation.copyFrom(rest.rotation);
  yield* during(0.45, (share) => {
    tail.weight = ease(share);
  });
  yield* moveTail(actor, 0.95, () => aimAt(1.6), 0.12);
  yield* reach(actor, 'right', 0.45, () => plugGrip(actor));

  for (;;) {
    yield* moveTail(actor, 0.6, () => aimAt(1), 0, true);
    yield* moveTail(actor, 0.8, () => aimAt(0), 0, true);
    // Skóra i kości nadążają klatkę później, więc styk mierzy się chwilę po dociśnięciu.
    yield* during(0.12);
    if (session.isPlugged()) {
      break;
    }
    if (!isCrossed) {
      // Coś trzyma wtyczkę poza gniazdem. Drugiej próby nie ma, przewód wraca.
      session.onReject();
      yield* during(0.5);
      yield* withdraw(actor, () => aimAt(1.6), rest);
      return;
    }
    session.onReject();
    yield* during(0.7);
    yield* moveTail(actor, 0.5, () => aimAt(1), 0, true);
    isCrossed = false;
    yield* moveTail(actor, 0.7, () => aimAt(1), 0, true);
  }
  session.onPlugged();
  yield* release(actor, 0.4);

  let time = 0;
  while (!session.isEnding()) {
    const dt = yield;
    time += dt;
    const { position, rotation } = aimAt(0);
    tail.point.copyFrom(position);
    tail.rotation.copyFrom(rotation);
    pose.lean = Math.sin(time * 1.6) * 0.012;
    pose.headYaw = -0.55 + Math.sin(time * 0.5) * 0.12;
  }
  yield* reach(actor, 'right', 0.4, () => plugGrip(actor));
  yield* moveTail(actor, 0.5, () => aimAt(1), 0, true);
  yield* withdraw(actor, () => aimAt(1.6), rest);
}

/** Odciąga wypiętą wtyczkę, puszcza ją i oddaje przewód zwykłemu ruchowi. */
function* withdraw(
  actor: Actor,
  away: () => { position: Vector3; rotation: Quaternion },
  rest: { position: Vector3; rotation: Quaternion },
): Script {
  const { tail } = actor.puppet.pose;
  yield* moveTail(actor, 0.4, away, 0, true);
  yield* release(actor, 0.35);
  yield* moveTail(actor, 0.9, () => rest, 0.12);
  yield* during(0.45, (share) => {
    tail.weight = 1 - ease(share);
  });
  tail.weight = 0;
}

/** Prowadzi wtyczkę do celu. Z `isHeld` dłoń Pixa cały czas ją trzyma. */
function* moveTail(
  actor: Actor,
  seconds: number,
  goal: () => { position: Vector3; rotation: Quaternion },
  arch: number,
  isHeld = false,
): Script {
  const { tail } = actor.puppet.pose;
  const from = { position: tail.point.clone(), rotation: tail.rotation.clone() };
  yield* during(seconds, (share, dt) => {
    const part = ease(share);
    const { position, rotation } = goal();
    tail.point.copyFrom(Vector3.Lerp(from.position, position, part));
    tail.point.y += Math.sin(Math.PI * part) * arch;
    tail.rotation.copyFrom(Quaternion.Slerp(from.rotation, rotation, part));
    if (isHeld) {
      follow(actor, 'right', plugGrip(actor), dt);
    }
  });
}

/** Dłoń na obudowie wtyczki, tuż za bolcami. */
function plugGrip(actor: Actor): Grip {
  const { tail } = actor.puppet.pose;
  const along = new Vector3(0, 1, 0).applyRotationQuaternionInPlace(tail.rotation);
  return {
    point: tail.point.add(along.scale(0.05)).add(new Vector3(0, 0.03, 0)),
    fingers: along.scale(0.55).add(facing(actor.puppet, -0.3, -0.35, 0.6)).normalize(),
    thumb: facing(actor.puppet, 0.6, 0.6, 0.2),
    curl: 0.75,
  };
}

/** Patch wyjmuje moduł, przykłada go do gniazda i wciska do końca. */
function* insertModule(actor: Actor, panel: Furniture, module: ModuleProp): Script {
  const { puppet, body } = actor;
  const { pose } = puppet;
  const inward = panel.yaw + Math.PI;
  const hand = (point: Vector3): Grip => ({
    point,
    fingers: facing(puppet, 0.35, 0.2, 1),
    thumb: facing(puppet, 0.4, 1, 0),
    curl: 0.55,
  });
  const chest = (): Vector3 =>
    before(puppet, -0.12 * body.size, 0.42 * body.size, 0.33 * body.size);
  const slot = (away: number): Vector3 =>
    panel.at(MODULE_SLOT.x, MODULE_SLOT.y, MODULE_SLOT.z + away);
  yield* reach(actor, 'right', 0.7, () => hand(chest()));
  yield* during(0.45, (share) => {
    module.place(chest(), inward, ease(share));
  });
  // Moduł jest w dłoni, więc dłoń i moduł mają wspólny punkt.
  const carry = function* (seconds: number, from: Vector3, to: Vector3): Script {
    yield* during(seconds, (share, dt) => {
      const point = Vector3.Lerp(from, to, ease(share));
      follow(actor, 'right', hand(point), dt);
      module.place(point, inward, 1);
      const look = lookAt(actor, point);
      pose.headPitch = mix(pose.headPitch, look.pitch, 1 - Math.exp(-6 * dt));
      pose.headYaw = mix(pose.headYaw, look.yaw, 1 - Math.exp(-6 * dt));
    });
  };
  yield* carry(1, chest(), slot(MODULE_PUSH));
  yield* during(0.15);
  yield* carry(0.55, slot(MODULE_PUSH), slot(0));
  module.onInserted();
  yield* during(0.2);
  yield* release(actor, 0.45);
}

/** Patch przy dźwigni: czeka na wtyczkę Pixa, opuszcza dźwignię, trzyma ją i oddaje. */
export function* holdLever(
  actor: Actor,
  panel: Furniture,
  session: PanelSession,
  module?: ModuleProp,
): Script {
  if (session.isEnding()) {
    return;
  }
  const { puppet } = actor;
  const { pose, walker } = puppet;
  const inward = panel.yaw + Math.PI;
  const grip = (): Grip => ({
    point: panel.point('LeverGrip'),
    fingers: facing(puppet, 0.05, -0.25, 1),
    thumb: facing(puppet, -1, 0.15, 0),
    curl: 0.9,
  });
  yield* walkUp(actor, flat(panel.at(MOL_PLACE.x, 0, MOL_PLACE.z)), inward);
  let time = 0;
  while (!session.isPlugged() && !session.isEnding()) {
    const dt = yield;
    time += dt;
    // Patch patrzy na Pixa, dopóki ten nie skończy.
    pose.headYaw += (0.6 + Math.sin(time) * 0.05 - pose.headYaw) * (1 - Math.exp(-4 * dt));
  }
  if (!session.isEnding() && module !== undefined) {
    yield* insertModule(actor, panel, module);
  }
  if (!session.isEnding()) {
    yield* reach(actor, 'left', 0.8, grip);
    const down = panel.run('LeverDown');
    yield* whileMoving(down, (dt) => {
      follow(actor, 'left', grip(), dt);
    });
    session.setLever(true);
    while (!session.isEnding()) {
      const dt = yield;
      time += dt;
      follow(actor, 'left', grip(), dt);
      pose.headYaw = mix(pose.headYaw, 0.35 + Math.sin(time * 0.7) * 0.2, 1 - Math.exp(-3 * dt));
    }
    session.setLever(false);
    yield* whileMoving(panel.run('LeverUp', { resume: true }), (dt) => {
      follow(actor, 'left', grip(), dt);
    });
  }
  module?.hide();
  yield* release(actor, 0.5);
  halt(walker);
  const away = flat(panel.at(MOL_AWAY.x, 0, MOL_AWAY.z));
  yield* walkAlong(actor, [molPanelSpot(panel), away], panel.yaw);
}
