import { Curve, smoothstep } from './curve.js';

/** Pierwszy wschód słońca po wyjściu z Kosza, w sekundach aktywnej gry. */
export const DAWN_LENGTH = 120;

export interface DawnState {
  isStarted: boolean;
  isCompleted: boolean;
  elapsed: number;
}

/** Bez opowieści: zwykły czas z zegara urządzenia. */
export const NO_DAWN: DawnState = { isStarted: false, isCompleted: true, elapsed: 0 };

/** Godzina świata w kolejnych sekundach wschodu. Na końcu czas zwalnia do zwykłego tempa. */
const DAWN = new Curve([
  [0, [3.86]],
  [20, [4.16]],
  [45, [4.62]],
  [75, [5.12]],
  [100, [5.8]],
  [DAWN_LENGTH, [6.5]],
]);

export function dawnHour(elapsed: number): number {
  const out = [0];
  DAWN.read(elapsed, out);
  return out[0] ?? 0;
}

/** Godzina z ułamkiem w strefie czasowej urządzenia. */
export function hourOf(date: Date): number {
  return (
    date.getHours() +
    date.getMinutes() / 60 +
    (date.getSeconds() + date.getMilliseconds() / 1000) / 3600
  );
}

export function wrapHour(hour: number): number {
  return ((hour % 24) + 24) % 24;
}

/** Najkrótsza droga po tarczy zegara, od −12 do 12. */
export function hourBetween(from: number, to: number): number {
  return wrapHour(to - from + 12) - 12;
}

/** Od takiej różnicy w godzinach zmiana zegara nie jest zwykłym upływem czasu. */
const JUMP = 45 / 3600;
/** Tyle sekund trwa łagodne dojście do nowej godziny. */
const CATCH_UP = 9;

export type ClockMode = 'dawn' | 'real' | 'test';

/**
 * Zegar świata. Zwykle pokazuje czas urządzenia, a za pierwszym razem prowadzi opowiedziany
 * wschód słońca. Nie wpływa na fizykę ani animacje, bo te liczą własny czas.
 */
export class WorldClock {
  readonly dawn: DawnState;
  readonly #device: () => Date;
  /** Przesunięcie względem urządzenia po wschodzie, który skończył się o innej porze. */
  #offset = 0;
  #last: number | undefined;
  /** Różnica do nadrobienia po uśpieniu albo zmianie zegara i czas od jej powstania. */
  #lag = 0;
  #lagAge = CATCH_UP;
  #hour: number;
  /** Czas testowy z panelu. Nie zmienia opowieści ani zapisu. */
  #test: { hour: number; speed: number; dawn: number | undefined } | undefined;

  constructor(dawn: DawnState, device: () => Date = () => new Date()) {
    this.dawn = { ...dawn };
    this.#device = device;
    this.#hour = this.#isDawn ? dawnHour(dawn.elapsed) : hourOf(device());
  }

  get #isDawn(): boolean {
    return this.dawn.isStarted && !this.dawn.isCompleted;
  }

  /** Od 0 do 24. */
  get hour(): number {
    return this.#hour;
  }

  get deviceHour(): number {
    return hourOf(this.#device());
  }

  get mode(): ClockMode {
    return this.#test !== undefined ? 'test' : this.#isDawn ? 'dawn' : 'real';
  }

  /** `isActive`: gracz steruje Pixem. Tylko wtedy płynie opowiedziany wschód. */
  update(elapsed: number, isActive = true): void {
    if (this.#test !== undefined) {
      this.#runTest(this.#test, elapsed);
      return;
    }
    if (this.#isDawn) {
      if (isActive) {
        this.dawn.elapsed = Math.min(DAWN_LENGTH, this.dawn.elapsed + elapsed);
      }
      this.#hour = dawnHour(this.dawn.elapsed);
      if (this.dawn.elapsed >= DAWN_LENGTH) {
        this.dawn.isCompleted = true;
        this.#offset = hourBetween(this.deviceHour, this.#hour);
        this.#last = this.#hour;
      }
      return;
    }
    const target = wrapHour(this.deviceHour + this.#offset);
    if (this.#last !== undefined) {
      const jump = hourBetween(this.#last, target) - elapsed / 3600;
      if (Math.abs(jump) > JUMP) {
        this.#startLag(hourBetween(target, this.#hour));
      }
    }
    this.#last = target;
    this.#lagAge = Math.min(CATCH_UP, this.#lagAge + elapsed);
    const rest = this.#lag * (1 - smoothstep(0, CATCH_UP, this.#lagAge));
    this.#hour = wrapHour(target + rest);
  }

  #startLag(lag: number): void {
    this.#lag = lag;
    this.#lagAge = 0;
  }

  #runTest(
    test: { hour: number; speed: number; dawn: number | undefined },
    elapsed: number,
  ): void {
    if (test.dawn !== undefined) {
      test.dawn = Math.min(DAWN_LENGTH, test.dawn + elapsed * test.speed);
      test.hour = dawnHour(test.dawn);
    } else {
      test.hour = wrapHour(test.hour + (elapsed * test.speed) / 3600);
    }
    this.#hour = test.hour;
  }

  /** Ustawia godzinę testową. Tempo 0 zatrzymuje czas. */
  hold(hour: number, speed = 0): void {
    this.#test = { hour: wrapHour(hour), speed, dawn: undefined };
    this.#hour = this.#test.hour;
  }

  setSpeed(speed: number): void {
    this.#test = { hour: this.#hour, dawn: undefined, ...this.#test, speed };
  }

  /** Odtwarza wschód od podanej sekundy, bez zmiany zapisu gracza. */
  replayDawn(from = 0, speed = 1): void {
    this.#test = { hour: dawnHour(from), speed, dawn: from };
    this.#hour = this.#test.hour;
  }

  /** Wraca do właściwego czasu gracza. */
  release(): void {
    this.#test = undefined;
    this.#last = undefined;
    this.#lagAge = CATCH_UP;
  }
}
