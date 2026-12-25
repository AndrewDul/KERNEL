import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { during, ease, mix, moveTo, stepTo, type Script } from '../../animation/script.js';
import { facing, hop, reach, release, type Actor, type Grip } from '../../home/gestures.js';
import type { Interior, InteriorAnchor } from '../interiors.js';

/** Wysokość siedziska krzesła i odległości środka krzesła od miejsca dosuniętego, w metrach. */
const SEAT = 0.62;
/** Krzesło z siedzącym i krzesło odsunięte do siadania. */
export const CHAIR = { sit: 0.2, out: 0.62 } as const;

/** Krzesło w świecie: przesuwa się wzdłuż własnej osi, w obu wariantach modelu naraz. */
export class Chair {
  readonly anchor: InteriorAnchor;
  readonly #interior: Interior;
  /** Odsunięcie od miejsca przy stole. */
  shift = 0;

  constructor(interior: Interior, anchor: InteriorAnchor) {
    this.#interior = interior;
    this.anchor = anchor;
  }

  get id(): string {
    return this.anchor.id ?? '';
  }

  /** Kierunek siedzącego, w świecie. */
  get yaw(): number {
    return this.#interior.plan.origin.yaw + (this.anchor.yaw * Math.PI) / 180;
  }

  /** Punkt na osi krzesła: `back` metrów za miejscem dosuniętym i `side` metrów w lewo od siedzącego. */
  point(back: number, side = 0, height = 0): Vector3 {
    const { x, z, y } = this.#interior.plan.place(this.anchor.at);
    const { yaw } = this;
    return new Vector3(x - Math.sin(yaw) * back + Math.cos(yaw) * side, y + height, z - Math.cos(yaw) * back - Math.sin(yaw) * side);
  }

  /** Miejsce naczynia przed siedzącym. */
  dish(slot: number, height = 0.94): Vector3 {
    const { place = [0, 0], side = [1, 0] } = this.anchor;
    const across = (1 - slot) * 0.27;
    const { x, y, z } = this.#interior.plan.place([place[0] + side[0] * across, height, place[1] + side[1] * across]);
    return new Vector3(x, y, z);
  }

  set(shift: number): void {
    this.shift = shift;
    const angle = (this.anchor.yaw * Math.PI) / 180;
    this.#interior.move(this.anchor.chair ?? '', (mesh, [x, y, z]) => {
      mesh.position.set(x - Math.sin(angle) * shift, y, z - Math.cos(angle) * shift);
    });
  }
}

/** Wysokość, o którą siedzący Pix jest nad podłogą. */
const liftOf = ({ body }: Actor): number => SEAT - body.seatBase * body.size;

const backGrip = (actor: Actor, chair: Chair, side: 1 | -1): Grip => ({
  point: chair.point(chair.shift + 0.31, 0.15 * side, 1.14),
  fingers: facing(actor.puppet, 0, -0.35, 1),
  thumb: facing(actor.puppet, -side, 0.3, 0),
  curl: 0.9,
});

/** Podchodzi z tyłu, odsuwa krzesło obiema dłońmi, obchodzi je i siada, a potem dosuwa się do stołu. */
export function* sitDown(actor: Actor, chair: Chair): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const { yaw } = chair;
  const behind = 0.31 + 0.42;
  const spot = chair.point(chair.shift + behind);
  yield* stepTo(puppet, { x: spot.x, z: spot.z }, yaw, body.walkSpeed);
  yield* reach(actor, 'right', 0.45, () => backGrip(actor, chair, -1), { other: () => backGrip(actor, chair, 1) });
  yield* reach(actor, 'left', 0.2, () => backGrip(actor, chair, 1));
  const from = chair.shift;
  yield* during(0.75, (share, dt) => {
    chair.set(mix(from, CHAIR.out, ease(share)));
    const at = chair.point(chair.shift + behind);
    moveTo(walker, at.x, at.z, dt);
    for (const [side, sign] of [['left', 1], ['right', -1]] as const) {
      const grip = backGrip(actor, chair, sign);
      pose[side].point.copyFrom(grip.point);
      pose[side].weight = 1;
    }
  });
  yield* release(actor, 0.3);
  const corner = chair.point(chair.shift + 0.5, 0.72);
  yield* stepTo(puppet, { x: corner.x, z: corner.z }, yaw - 0.9, body.walkSpeed);
  const beside = chair.point(chair.shift - 0.1, 0.66);
  yield* stepTo(puppet, { x: beside.x, z: beside.z }, yaw - 0.25, body.walkSpeed);
  const start = { x: walker.x, z: walker.z, yaw: walker.yaw };
  yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
    const seat = chair.point(chair.shift + 0.02);
    walker.x = mix(start.x, seat.x, share);
    walker.z = mix(start.z, seat.z, share);
    walker.yaw = mix(start.yaw, yaw, share);
    puppet.lift = mix(0, liftOf(actor), share);
    pose.sit = share;
  });
  yield* slide(actor, chair, CHAIR.sit);
}

/** Siedzący dosuwa się albo odsuwa, trzymając dłonie na brzegu blatu. */
function* slide(actor: Actor, chair: Chair, to: number): Script {
  const { puppet } = actor;
  const { walker, pose } = puppet;
  const edge = (side: 1 | -1): Grip => ({
    point: chair.point(-0.2, 0.24 * side, 0.955),
    fingers: facing(puppet, 0, -0.12, 1),
    thumb: facing(puppet, -side, 0.1, 0),
    curl: 0.25,
  });
  yield* reach(actor, 'right', 0.3, () => edge(-1), { isHeadFree: true });
  yield* reach(actor, 'left', 0.15, () => edge(1), { isHeadFree: true });
  const from = chair.shift;
  yield* during(0.7, (share) => {
    chair.set(mix(from, to, ease(share)));
    const seat = chair.point(chair.shift + 0.02);
    walker.x = seat.x;
    walker.z = seat.z;
    walker.velocityX = 0;
    walker.velocityZ = 0;
    pose.left.point.copyFrom(edge(1).point);
    pose.right.point.copyFrom(edge(-1).point);
  });
  yield* release(actor, 0.3);
}

/** Odsuwa się, zeskakuje obok krzesła i dosuwa je z powrotem. */
export function* standUp(actor: Actor, chair: Chair): Script {
  const { puppet, body } = actor;
  const { walker, pose } = puppet;
  const { yaw } = chair;
  yield* slide(actor, chair, CHAIR.out);
  const start = { x: walker.x, z: walker.z };
  const lift = puppet.lift;
  yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
    const beside = chair.point(chair.shift - 0.06, 0.68);
    walker.x = mix(start.x, beside.x, share);
    walker.z = mix(start.z, beside.z, share);
    puppet.lift = mix(lift, 0, share);
    pose.sit = 1 - share;
  });
  puppet.lift = 0;
  const corner = chair.point(chair.shift + 0.62, 0.72);
  yield* stepTo(puppet, { x: corner.x, z: corner.z }, yaw + 0.6, body.walkSpeed);
  const behind = 0.31 + 0.42;
  const spot = chair.point(chair.shift + behind);
  yield* stepTo(puppet, { x: spot.x, z: spot.z }, yaw, body.walkSpeed);
  yield* reach(actor, 'right', 0.35, () => backGrip(actor, chair, -1));
  const from = chair.shift;
  yield* during(0.7, (share, dt) => {
    chair.set(mix(from, 0, ease(share)));
    const at = chair.point(chair.shift + behind);
    moveTo(walker, at.x, at.z, dt);
    pose.right.point.copyFrom(backGrip(actor, chair, -1).point);
  });
  chair.set(0);
  yield* release(actor, 0.3);
  const away = chair.point(1.28);
  yield* stepTo(puppet, { x: away.x, z: away.z }, yaw, body.walkSpeed);
}

/** Natychmiast sadza Pixa, na przykład po wczytaniu zapisu. */
export function seat(actor: Actor, chair: Chair): void {
  chair.set(CHAIR.sit);
  const { puppet } = actor;
  const at = chair.point(chair.shift + 0.02);
  Object.assign(puppet.walker, { x: at.x, z: at.z, yaw: chair.yaw, velocityX: 0, velocityZ: 0 });
  puppet.lift = liftOf(actor);
  puppet.pose.sit = 1;
}
