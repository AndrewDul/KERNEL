import { createRandom } from '../random.js';
import type { BodyPose, HandPose, Side } from '../animation/bodyPose.js';
import type { Workstation } from './workstation.js';

/** Klawiatura i mysz w układzie biurka, zgodnie z punktami z manifestu paczki. */
const KEYS = { left: 0.029, right: 0.24, y: 0.615, z: 0.272, halfX: 0.055, halfZ: 0.035 };
const MOUSE = { x: 0.389, y: 0.622, z: 0.2 };
/** Odstęp między uderzeniami w klawisze i czas jednego uderzenia w sekundach. */
const TAP_EVERY = [0.09, 0.21] as const;
const TAP_TIME = 0.16;
const TAP_DEPTH = 0.011;

interface HandState {
  x: number;
  z: number;
  wantedX: number;
  wantedZ: number;
  tap: number;
  finger: number;
}

/** Ruch dłoni podczas pracy: stukanie palcami w klawisze i co jakiś czas sięganie po mysz. */
export class TypingMotion {
  readonly #desk: Workstation;
  readonly #random = createRandom(97);
  readonly #hands: Record<Side, HandState> = { left: newHand(), right: newHand() };
  readonly #onKey: () => void;
  #nextTap = 0.3;
  #time = 0;
  /** Udział dłoni na myszy od 0 do 1. */
  #mouse = 0;
  #mouseTime = 0;
  #untilMouse = 7;

  constructor(desk: Workstation, onKey: () => void) {
    this.#desk = desk;
    this.#onKey = onKey;
  }

  /**
   * `usesMouse` trzyma prawą dłoń na myszy, na przykład podczas oglądania mapy. Bez `isBusy`
   * dłonie leżą na klawiaturze i nie piszą.
   */
  update(dt: number, pose: BodyPose, weight: number, usesMouse: boolean, isBusy = true): void {
    this.#time += dt;
    this.#untilMouse -= dt;
    if (this.#untilMouse <= 0) {
      this.#mouseTime = 1.6;
      this.#untilMouse = 8 + this.#random() * 8;
    }
    this.#mouseTime -= dt;
    const wantsMouse = usesMouse || this.#mouseTime > 0;
    const step = dt / 0.35;
    this.#mouse = Math.max(0, Math.min(1, this.#mouse + (wantsMouse ? step : -step)));

    this.#nextTap -= dt;
    if (this.#nextTap <= 0 && weight > 0.95 && !usesMouse && isBusy) {
      const [shortest, longest] = TAP_EVERY;
      this.#nextTap = shortest + this.#random() * (longest - shortest);
      const side = this.#random() < 0.5 || this.#mouse > 0 ? 'left' : 'right';
      const hand = this.#hands[side];
      hand.tap = TAP_TIME;
      hand.finger = Math.floor(this.#random() * 3);
      hand.wantedX = (this.#random() * 2 - 1) * KEYS.halfX;
      hand.wantedZ = (this.#random() * 2 - 1) * KEYS.halfZ;
      this.#onKey();
    }
    this.#pose('left', pose.left, dt, weight, 0);
    this.#pose('right', pose.right, dt, weight, this.#mouse);
    // Głowa zerka na klawiaturę, a potem wraca do ekranu.
    const glance = Math.max(0, Math.sin(this.#time * 0.9)) ** 6;
    pose.headPitch = (0.04 + glance * 0.22) * weight;
    pose.headYaw = Math.sin(this.#time * 0.47) * 0.07 * weight;
  }

  #pose(side: Side, pose: HandPose, dt: number, weight: number, mouse: number): void {
    const hand = this.#hands[side];
    const follow = 1 - Math.exp(-14 * dt);
    hand.x += (hand.wantedX - hand.x) * follow;
    hand.z += (hand.wantedZ - hand.z) * follow;
    hand.tap = Math.max(0, hand.tap - dt);
    const press = Math.sin((hand.tap / TAP_TIME) * Math.PI);
    const drift = Math.sin(this.#time * 2.3) * 0.02;
    const blend = mouse * mouse * (3 - 2 * mouse);
    const at = (keys: number, target: number): number => keys + (target - keys) * blend;
    const lift = Math.sin(Math.PI * blend) * 0.03;
    pose.weight = weight;
    pose.point = this.#desk.point(
      at(KEYS[side] + hand.x, MOUSE.x + drift),
      at(KEYS.y + 0.012 - press * TAP_DEPTH, MOUSE.y) + lift,
      at(KEYS.z + hand.z, MOUSE.z + drift * 0.6),
    );
    // Palce w stronę ekranu i lekko w dół, kciuki do środka.
    const inward = side === 'left' ? 1 : -1;
    pose.fingers = this.#desk.direction(inward * 0.12, -0.3, -1);
    pose.thumb = this.#desk.direction(inward, -0.1, 0);
    pose.curl = 0.5;
    for (let finger = 0; finger < 3; finger++) {
      pose.taps[finger] = finger === hand.finger ? press * 0.55 : 0;
    }
  }
}

function newHand(): HandState {
  return { x: 0, z: 0, wantedX: 0, wantedZ: 0, tap: 0, finger: 0 };
}
