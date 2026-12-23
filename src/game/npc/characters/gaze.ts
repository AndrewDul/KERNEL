import { shortestAngle } from '../../movement.js';

export interface GazeStyle {
  /** Największe odchylenie głowy na boki i w pionie w radianach. */
  side: number;
  height: number;
  /** Z jakiej odległości w metrach postać zwraca uwagę na Pixa. */
  reach: number;
  /** Szybkość skrętu głowy. Spokojna postać ma małą wartość. */
  rate: number;
  /** Ile sekund patrzy i na ile sekund odpuszcza. */
  hold: readonly [number, number];
  rest: readonly [number, number];
}

/** Zapas kąta, przy którym postać dalej patrzy, choć by już nie zaczęła. */
const SLACK = 0.25;

/**
 * Patrzenie na Pixa: tylko w naturalnym zakresie i z przerwami, w których głowa wraca do ruchu
 * z klipu. Oczy wyprzedzają głowę.
 */
export class Gaze {
  /** Skręt i pochylenie do nałożenia na szyję i głowę. */
  yaw = 0;
  pitch = 0;
  /** Skręt oczu względem głowy. */
  eyeYaw = 0;
  eyePitch = 0;
  isOn = true;
  /** Wymuszone patrzenie bez przerw, na przykład podczas rozmowy. */
  isAttentive = false;
  readonly #style: GazeStyle;
  readonly #random: () => number;
  #isLooking = false;
  #timer = 0;
  #yawSpeed = 0;
  #pitchSpeed = 0;

  constructor(style: GazeStyle, random: () => number = Math.random) {
    this.#style = style;
    this.#random = random;
  }

  /** Kierunek celu względem przodu postaci: skręt, pochylenie w dół i odległość. */
  update(
    dt: number,
    target: { yaw: number; pitch: number; distance: number } | undefined,
  ): void {
    const { side, height, reach, rate, hold, rest } = this.#style;
    const angle = target === undefined ? 0 : shortestAngle(0, target.yaw);
    const isPossible =
      this.isOn &&
      target !== undefined &&
      target.distance < reach &&
      Math.abs(angle) < side + (this.#isLooking ? SLACK * 2 : SLACK);
    this.#timer -= dt;
    if (!isPossible) {
      this.#isLooking = false;
      this.#timer = Math.min(this.#timer, 0.4);
    } else if (this.isAttentive) {
      this.#isLooking = true;
    } else if (this.#timer <= 0) {
      this.#isLooking = !this.#isLooking;
      const [from, to] = this.#isLooking ? hold : rest;
      this.#timer = from + (to - from) * this.#random();
    }
    const isSeen = this.#isLooking && target !== undefined;
    const goalYaw = isSeen ? clamp(angle, side) : 0;
    const goalPitch = isSeen ? clamp(target.pitch, height) : 0;
    // Sprężyna krytyczna: rusza łagodnie i zatrzymuje się bez przestrzelenia.
    const step = Math.min(dt, 0.05);
    this.#yawSpeed +=
      (rate * rate * (goalYaw - this.yaw) - 2 * rate * this.#yawSpeed) * step;
    this.#pitchSpeed +=
      (rate * rate * (goalPitch - this.pitch) - 2 * rate * this.#pitchSpeed) * step;
    this.yaw += this.#yawSpeed * step;
    this.pitch += this.#pitchSpeed * step;
    const quick = 1 - Math.exp(-14 * dt);
    this.eyeYaw += (clamp(goalYaw - this.yaw, 0.32) - this.eyeYaw) * quick;
    this.eyePitch += (clamp(goalPitch - this.pitch, 0.2) - this.eyePitch) * quick;
  }

  get isLooking(): boolean {
    return this.#isLooking;
  }
}

function clamp(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}
