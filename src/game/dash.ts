import { PIX_GAIT, type Gait, type Vec2 } from './movement.js';

/** Zryw: krótki skok do przodu. Czas w sekundach, prędkość w m/s, wysokość w metrach. */
export const DASH = { speed: 8.5, time: 0.26, height: 0.24, cooldown: 2 } as const;

/** Ruch w czasie zrywu. Kolizje działają tak samo jak w marszu. */
export const DASH_GAIT: Gait = {
  ...PIX_GAIT,
  speed: DASH.speed,
  acceleration: 160,
  turnRate: 60,
  maxTurn: 40,
};

/** Zryw Pixa i czas do następnego. */
export class Dash {
  /** Kierunek w świecie, długość 1. */
  direction: Vec2 = { x: 0, z: 0 };
  #age = Infinity;

  get isActive(): boolean {
    return this.#age < DASH.time;
  }

  /** Sekundy do chwili, w której można zrobić następny zryw. */
  get wait(): number {
    return Math.max(0, DASH.cooldown - this.#age);
  }

  /** Wysokość skoku ponad podłogą. */
  get lift(): number {
    return this.isActive ? DASH.height * Math.sin((this.#age / DASH.time) * Math.PI) : 0;
  }

  /** Zaczyna zryw. Zwraca false, gdy poprzedni był przed chwilą. */
  start(direction: Vec2): boolean {
    if (this.wait > 0) {
      return false;
    }
    this.#age = 0;
    this.direction = direction;
    return true;
  }

  /** Przerywa skok, na przykład przed scenką. Czas do następnego biegnie dalej. */
  stop(): void {
    if (this.isActive) {
      this.#age = DASH.time;
    }
  }

  update(dt: number): void {
    this.#age += dt;
  }
}
