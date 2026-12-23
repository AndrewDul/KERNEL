/** Czas domykania i otwierania oka w sekundach. */
const CLOSE = 0.07;
const HOLD = 0.04;
const OPEN = 0.13;
const LENGTH = CLOSE + HOLD + OPEN;

/** Nieregularne mruganie, czasem podwójne. */
export class Blinking {
  readonly #random: () => number;
  /** Średni odstęp w sekundach. */
  readonly #gap: number;
  #wait: number;
  #age = Infinity;
  isOn = true;

  constructor(gap: number, random: () => number = Math.random) {
    this.#gap = gap;
    this.#random = random;
    this.#wait = gap * random();
  }

  /** Otwarcie oczu od 0 do 1. */
  update(dt: number): number {
    this.#age += dt;
    this.#wait -= dt;
    if (this.#wait <= 0 && this.isOn) {
      this.#age = 0;
      const isDouble = this.#random() < 0.16;
      this.#wait = isDouble
        ? LENGTH + 0.09
        : this.#gap * (0.45 + 1.3 * this.#random() ** 1.4);
    }
    return this.open;
  }

  get open(): number {
    const age = this.#age;
    if (age >= LENGTH) {
      return 1;
    }
    if (age < CLOSE) {
      return 1 - age / CLOSE;
    }
    return age < CLOSE + HOLD ? 0 : (age - CLOSE - HOLD) / OPEN;
  }
}
