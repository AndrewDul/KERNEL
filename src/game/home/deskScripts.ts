import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { HandPose } from '../animation/bodyPose.js';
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
import type { Vec2 } from '../movement.js';
import { TypingMotion } from './typing.js';
import { GAME_SCALE } from '../gameScale.js';
import { DESK_SCALE, WORKSTATION, type DrawerIndex, type Workstation } from './workstation.js';

/**
 * Wymiary postaci potrzebne do pracy przy biurku. Miejsca są w układzie biurka w skali 1,
 * a wysokości w metrach modelu postaci w skali 1.
 */
export interface DeskFit {
  /** Skala postaci (GAME_SCALE). */
  size: number;
  /** Wysokość spodu bioder nad stopami w modelu. Tyle trzeba odjąć od wysokości siedziska. */
  seatBase: number;
  /** Przesunięcie postaci na siedzisku do przodu (ujemne) albo do tyłu. */
  seatShift: number;
  /** Miejsce, do którego postać dochodzi sama, i miejsce tuż przy krześle. */
  approach: Vec2;
  beside: Vec2;
  /** Czas wskoczenia na krzesło i wysokość skoku. */
  hopTime: number;
  hopHeight: number;
  lean: number;
  walkSpeed: number;
}

export const PIX_FIT: DeskFit = {
  size: GAME_SCALE.pix,
  seatBase: 0.27,
  seatShift: 0,
  approach: { x: 0.72, z: 0.84 },
  beside: { x: 0.53, z: 0.6 },
  hopTime: 0.85,
  hopHeight: 0.13,
  lean: 0.1,
  walkSpeed: 0.8,
};

export const MOL_FIT: DeskFit = {
  size: GAME_SCALE.mol,
  seatBase: 0.16,
  // Daszek hełmu sięga dalej niż twarz, więc Patch siedzi trochę dalej od monitora.
  seatShift: 0.035,
  approach: { x: 0.86, z: 0.98 },
  beside: { x: 0.7, z: 0.66 },
  hopTime: 1.35,
  hopHeight: 0.09,
  lean: 0.12,
  walkSpeed: 0.4,
};

/** Przód postaci siedzącej przy biurku: w stronę ściany, czyli przeciwnie do przodu biurka. */
export const DESK_YAW = WORKSTATION.yaw + Math.PI;
/** Siedzisko z manifestu: wysokość i położenie względem zestawu. */
const SEAT = { x: 0.15, y: 0.367, z: 0.169 };
const GRIP = { x: 0.277, y: 0.45, z: 0.411 };

/** Wysokość, na której postać siedzi nad podłogą, w metrach świata. */
function seatLift(fit: DeskFit): number {
  return SEAT.y * DESK_SCALE - fit.seatBase * fit.size;
}

/** Miejsce przy biurku, w którym mebel stoi dla danej postaci. */
export function deskSpot(desk: Workstation, { x, z }: Vec2): Vec2 {
  const point = desk.point(x, 0, z);
  return { x: point.x, z: point.z };
}

export interface SeatedWork {
  /** Postać siedzi już przy klawiaturze. */
  onSeated?: () => void;
  /** Prośba o wstanie. Sprawdzana w każdej klatce pracy. */
  wantsToStand: () => boolean;
  usesMouse: () => boolean;
  /** Wywoływane w każdej klatce pracy. Zwraca false, gdy dłonie mają na chwilę znieruchomieć. */
  onWork?: (dt: number) => boolean;
}

/**
 * Cała praca przy biurku: odsunięcie krzesła, wskoczenie, dosunięcie, pisanie, a na koniec
 * odsunięcie, zeskoczenie i odstawienie krzesła. Ruch krzesła pochodzi z klipów paczki.
 */
export function* workAtDesk(
  puppet: Puppet,
  desk: Workstation,
  fit: DeskFit,
  work: SeatedWork,
): Script {
  const { walker, pose } = puppet;
  const beside = deskSpot(desk, fit.beside);
  yield* stepTo(puppet, beside, DESK_YAW, fit.walkSpeed);

  // Krzesło jest po lewej stronie postaci, więc odsuwa je lewa ręka.
  yield* holdChair(puppet, desk, fit, 'Chair_Out');
  const typing = new TypingMotion(desk, () => {
    desk.screen.pressKey();
  });
  const start = { x: walker.x, z: walker.z };
  yield* hop(puppet, fit, (share) => {
    const seat = seatPoint(desk, fit);
    walker.x = mix(start.x, seat.x, share);
    walker.z = mix(start.z, seat.z, share);
    puppet.lift = mix(0, seatLift(fit), share);
    pose.sit = share;
  });

  const ride = (): void => {
    const seat = seatPoint(desk, fit);
    walker.x = seat.x;
    walker.z = seat.z;
    halt(walker);
  };
  desk.playChair('Chair_ToWork');
  yield* during(1.05, (share, dt) => {
    ride();
    const reach = ease(Math.max(0, share * 1.6 - 0.6));
    pose.lean = fit.lean * ease(share);
    typing.update(dt, pose, reach, false);
  });

  work.onSeated?.();
  let isBusy = true;
  while (!work.wantsToStand()) {
    const dt = yield;
    ride();
    typing.update(dt, pose, 1, work.usesMouse(), isBusy);
    isBusy = work.onWork?.(dt) ?? true;
  }

  desk.playChair('Chair_FromWork');
  yield* during(1.05, (share, dt) => {
    ride();
    pose.lean = fit.lean * (1 - ease(share));
    typing.update(dt, pose, 1 - ease(Math.min(1, share * 2)), false);
  });
  pose.headPitch = 0;
  pose.headYaw = 0;

  const seat = { x: walker.x, z: walker.z };
  const end = desk.point(fit.beside.x, 0, fit.beside.z + PULL_WALK);
  yield* hop(puppet, fit, (share) => {
    walker.x = mix(seat.x, end.x, share);
    walker.z = mix(seat.z, end.z, share);
    puppet.lift = mix(seatLift(fit), 0, share);
    pose.sit = 1 - share;
  });
  puppet.lift = 0;
  yield* holdChair(puppet, desk, fit, 'Chair_In');
  yield* stepTo(puppet, deskSpot(desk, fit.approach), DESK_YAW, fit.walkSpeed);
}

/** O tyle metrów postać cofa się razem z odsuwanym krzesłem. */
const PULL_WALK = 0.2;

function* holdChair(
  puppet: Puppet,
  desk: Workstation,
  fit: DeskFit,
  clip: 'Chair_Out' | 'Chair_In',
): Script {
  const { walker, pose } = puppet;
  const hand = pose.left;
  const aim = (): void => {
    hand.point = desk.point(GRIP.x, GRIP.y + 0.02, GRIP.z + desk.chairOffset);
    hand.fingers = desk.direction(-0.8, -0.35, 0);
    hand.thumb = desk.direction(0, 0.2, -1);
    hand.curl = 0.8;
  };
  yield* during(0.25, (share) => {
    aim();
    hand.weight = ease(share);
    pose.lean = 0.16 * ease(share);
  });
  desk.playChair(clip);
  const near = fit.beside.z + (clip === 'Chair_Out' ? 0 : PULL_WALK);
  const far = fit.beside.z + (clip === 'Chair_Out' ? PULL_WALK : 0);
  yield* during(1.02, (share, dt) => {
    const spot = desk.point(fit.beside.x, 0, mix(near, far, ease(share)));
    moveTo(walker, spot.x, spot.z, dt);
    aim();
  });
  halt(walker);
  yield* during(0.2, (share) => {
    aim();
    hand.weight = 1 - ease(share);
    pose.lean = 0.16 * (1 - ease(share));
  });
  hand.weight = 0;
  pose.lean = 0;
}

/** Przysiad, skok i miękkie lądowanie. `place` ustawia postać między początkiem a końcem. */
function* hop(puppet: Puppet, fit: DeskFit, place: (share: number) => void): Script {
  const { pose } = puppet;
  halt(puppet.walker);
  const dip = fit.seatBase * 0.2;
  yield* during(fit.hopTime * 0.28, (share) => {
    pose.crouch = dip * ease(share);
    pose.lean = 0.2 * ease(share);
  });
  yield* during(fit.hopTime * 0.45, (share) => {
    const part = ease(share);
    place(part);
    puppet.lift += Math.sin(Math.PI * share) * fit.hopHeight * fit.size;
    pose.crouch = dip * (1 - Math.min(1, share * 3));
    pose.lean = 0.2 * (1 - part);
  });
  place(1);
  yield* during(fit.hopTime * 0.27, (share) => {
    place(1);
    puppet.lift -= Math.sin(Math.PI * share) * 0.012 * fit.size;
  });
  place(1);
  pose.crouch = 0;
  pose.lean = 0;
}

function seatPoint(desk: Workstation, fit: DeskFit): Vector3 {
  return desk.point(SEAT.x, 0, SEAT.z + desk.chairOffset + fit.seatShift);
}

/** Miejsca, z których Pix korzysta z lampki, kubka i szuflad, w układzie biurka. */
export const LAMP_SPOT = { approach: { x: 1.09, z: 0.1 }, close: { x: 0.9, z: 0.02 } };
export const MUG_SPOT = { approach: { x: -1.09, z: 0.2 }, close: { x: -0.92, z: 0.02 } };
export const DRAWER_SPOT = { approach: { x: -0.58, z: 0.96 }, close: { x: -0.58, z: 0.64 } };
/** Kierunki twarzą do biurka z prawego i lewego boku. */
export const LAMP_YAW = WORKSTATION.yaw - Math.PI / 2;
export const MUG_YAW = WORKSTATION.yaw + Math.PI / 2;

const SWITCH = { x: 0.576, y: 0.655, z: -0.013 };

/** Pix podchodzi z boku, naciska włącznik i odsuwa się. */
export function* toggleLamp(puppet: Puppet, desk: Workstation, onSwitch: () => void): Script {
  yield* stepTo(puppet, deskSpot(desk, LAMP_SPOT.close), LAMP_YAW, 0.6);
  const hand = puppet.pose.right;
  const aim = (height: number): void => {
    hand.point = desk.point(SWITCH.x, SWITCH.y + height, SWITCH.z);
    hand.fingers = desk.direction(-1, -0.35, 0);
    hand.thumb = desk.direction(0, 0.3, 1);
    hand.curl = 0.25;
  };
  yield* reachFor(puppet, hand, 0.4, 0.16, (share) => {
    aim(mix(0.05, 0.02, share));
  });
  yield* during(0.12, (share) => {
    aim(mix(0.02, 0, share));
  });
  desk.isLampOn = !desk.isLampOn;
  onSwitch();
  yield* during(0.15, (share) => {
    aim(mix(0, 0.03, share));
  });
  yield* letGo(puppet, hand, 0.35);
  yield* stepTo(puppet, deskSpot(desk, LAMP_SPOT.approach), LAMP_YAW, 0.6);
}

/** Pix bierze kubek za ucho, pije łyk i odstawia kubek na miejsce. */
export function* drinkFromMug(puppet: Puppet, desk: Workstation): Script {
  yield* stepTo(puppet, deskSpot(desk, MUG_SPOT.close), MUG_YAW, 0.6);
  const hand = puppet.pose.right;
  const { mug } = desk;
  const home = mug.position.clone();
  const face = { x: MUG_SPOT.close.x + 0.25, y: 0.535, z: MUG_SPOT.close.z + 0.015 };
  /** `raised` przenosi kubek z blatu pod twarz, a `tilt` go przechyla. */
  const hold = (raised: number, tilt: number): void => {
    const part = ease(raised);
    mug.position.set(
      mix(home.x, face.x, part),
      mix(home.y, face.y, part) + Math.sin(Math.PI * part) * 0.09,
      mix(home.z, face.z, part),
    );
    const turn = (part * Math.PI) / 2;
    mug.rotation.set(0, turn, 0);
    mug.rotation.z = tilt;
    // Ucho jest 11 cm od środka kubka i obraca się razem z nim.
    const x = mug.position.x - Math.cos(turn) * 0.11;
    const z = mug.position.z + Math.sin(turn) * 0.11;
    hand.point = desk.point(x, mug.position.y + 0.075, z);
    hand.fingers = desk.direction(mix(1, 0.75, part), 0, mix(0, -0.75, part));
    hand.thumb = desk.direction(0, 1, 0);
    hand.curl = 0.9;
  };
  yield* reachFor(puppet, hand, 0.45, 0.14, () => {
    hold(0, 0);
  });
  yield* during(0.8, (share) => {
    hold(share, 0);
    puppet.pose.lean = 0.14 * (1 - share);
  });
  yield* during(1.3, (share) => {
    const sip = Math.sin(Math.PI * Math.min(1, share));
    hold(1, 0.5 * sip);
    puppet.pose.headPitch = -0.2 * sip;
  });
  yield* during(0.75, (share) => {
    hold(1 - share, 0);
    puppet.pose.lean = 0.14 * share;
  });
  desk.returnMug();
  yield* letGo(puppet, hand, 0.35);
  yield* stepTo(puppet, deskSpot(desk, MUG_SPOT.approach), MUG_YAW, 0.6);
}

/** Wysokości uchwytów szuflad od najniższej. */
export const PULL_HEIGHTS = [0.139, 0.281, 0.423] as const;

/** Pix wysuwa szufladę, zagląda do niej, a po `look` ją zamyka. */
export function* lookIntoDrawer(
  puppet: Puppet,
  desk: Workstation,
  index: DrawerIndex,
  look: () => Script,
): Script {
  yield* stepTo(puppet, deskSpot(desk, DRAWER_SPOT.close), DESK_YAW, 0.6);
  const { walker, pose } = puppet;
  const hand = pose.right;
  const height = PULL_HEIGHTS[index];
  const aim = (): void => {
    hand.point = desk.point(-0.52, height + 0.01, 0.365 + desk.drawerOffset(index));
    hand.fingers = desk.direction(0, -0.15, -1);
    hand.thumb = desk.direction(-1, 0.2, 0);
    hand.curl = 0.9;
  };
  const bend = Math.max(0, (0.44 - height) / 0.3);
  const crouch = 0.11 * bend;
  const lean = 0.12 + 0.3 * bend;
  const follow = (dt: number): void => {
    const spot = desk.point(
      DRAWER_SPOT.close.x,
      0,
      DRAWER_SPOT.close.z + desk.drawerOffset(index),
    );
    moveTo(walker, spot.x, spot.z, dt);
    aim();
  };
  yield* reachFor(puppet, hand, 0.45, lean, aim, crouch);
  desk.moveDrawer(index, true);
  yield* during(0.75, (_, dt) => {
    follow(dt);
  });
  halt(walker);
  yield* letGo(puppet, hand, 0.3);
  yield* during(0.25, (share) => {
    pose.headPitch = 0.4 * ease(share);
    pose.lean = 0.22 * ease(share);
  });
  yield* look();
  yield* during(0.25, (share) => {
    pose.headPitch = 0.4 * (1 - ease(share));
    pose.lean = 0.22 * (1 - ease(share));
  });
  yield* reachFor(puppet, hand, 0.3, lean, aim, crouch);
  desk.moveDrawer(index, false);
  yield* during(0.75, (_, dt) => {
    follow(dt);
  });
  halt(walker);
  yield* letGo(puppet, hand, 0.3);
  yield* stepTo(puppet, deskSpot(desk, DRAWER_SPOT.approach), DESK_YAW, 0.6);
}

/** Wyciąga dłoń w ciągu `seconds`, pochylając i uginając przy tym ciało. */
export function* reachFor(
  { pose }: Puppet,
  hand: HandPose,
  seconds: number,
  lean: number,
  aim: (share: number) => void,
  crouch = 0,
): Script {
  yield* during(seconds, (share) => {
    const part = ease(share);
    aim(part);
    hand.weight = part;
    pose.lean = lean * part;
    pose.crouch = crouch * part;
  });
}

/** Opuszcza dłoń i prostuje ciało. */
export function* letGo({ pose }: Puppet, hand: HandPose, seconds: number): Script {
  const from = { lean: pose.lean, crouch: pose.crouch, pitch: pose.headPitch };
  yield* during(seconds, (share) => {
    const part = 1 - ease(share);
    hand.weight = part;
    pose.lean = from.lean * part;
    pose.crouch = from.crouch * part;
    pose.headPitch = from.pitch * part;
  });
  hand.weight = 0;
}
