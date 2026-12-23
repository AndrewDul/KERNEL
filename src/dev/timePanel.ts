import type { SkyState } from '../game/daytime/skyState.js';
import { hourOf, type WorldClock } from '../game/daytime/worldClock.js';

const KEY = 'F8';
const REFRESH = 250;

const PRESETS: readonly (readonly [string, number])[] = [
  ['00:00 Midnight', 0],
  ['04:00 Pre-Dawn', 4],
  ['05:00 Sunrise', 5],
  ['07:00 Morning', 7],
  ['12:00 Noon', 12],
  ['16:00 Afternoon', 16],
  ['19:30 Golden Hour', 19.5],
  ['21:00 Sunset', 21],
  ['22:00 Blue Hour', 22],
  ['23:00 Night', 23],
];
/** Cała doba w dwie minuty. */
const FULL_DAY = (24 * 3600) / 120;
const SPEEDS = [1, 10, 60, 600, FULL_DAY] as const;

export interface TimeSource {
  clock: WorldClock;
  sky: SkyState;
  /** Liczby, których nie zna zegar: lampy, cienie, odbicia i obraz. */
  facts: () => Record<string, string | number | boolean>;
}

/**
 * Panel czasu świata, tylko w trybie deweloperskim. Otwiera go F8. Ustawiony tu czas jest
 * testowy: nie rusza zapisu ani opowiedzianego wschodu słońca gracza.
 */
export class TimePanel {
  readonly #root = document.createElement('div');
  readonly #text = document.createElement('pre');
  readonly #slider = document.createElement('input');
  readonly #source: TimeSource;
  readonly #timer: number;
  #frames = 0;
  #since = performance.now();

  constructor(source: TimeSource) {
    this.#source = source;
    this.#root.style.cssText =
      'position:fixed;right:8px;top:8px;z-index:99;width:330px;padding:8px 10px;' +
      'font:12px/1.45 Consolas,monospace;color:#ffe9c9;background:#14100ae0;' +
      'border:1px solid #8a6a35;border-radius:6px';
    this.#root.hidden = true;
    this.#text.style.margin = '0 0 6px';
    this.#slider.type = 'range';
    this.#slider.min = '0';
    this.#slider.max = '1439';
    this.#slider.style.cssText = 'width:100%;margin:0 0 6px';
    this.#slider.addEventListener('input', () => {
      source.clock.hold(Number(this.#slider.value) / 60);
    });
    const time = document.createElement('input');
    time.type = 'time';
    time.addEventListener('change', () => {
      const [hours = 0, minutes = 0] = time.value.split(':').map(Number);
      source.clock.hold(hours + minutes / 60);
    });
    this.#root.append(this.#text, this.#slider, time);
    this.#button('Zegar komputera', () => {
      source.clock.release();
    });
    this.#button('Stop', () => {
      source.clock.setSpeed(0);
    });
    for (const speed of SPEEDS) {
      this.#button(speed === FULL_DAY ? 'Cała doba w 2 min' : `×${String(speed)}`, () => {
        source.clock.setSpeed(speed);
      });
    }
    this.#button('Pierwszy wschód od nowa', () => {
      source.clock.replayDawn();
    });
    for (const [label, hour] of PRESETS) {
      this.#button(label, () => {
        source.clock.hold(hour);
      });
    }
    document.body.append(this.#root);
    window.addEventListener('keydown', this.#onKey);
    this.#timer = window.setInterval(() => {
      this.#show();
    }, REFRESH);
  }

  /** Wywoływać raz na klatkę. */
  frame(): void {
    this.#frames += 1;
  }

  /** Te same liczby co w panelu, dla skryptów. */
  read(): Record<string, string | number | boolean> {
    const { clock, sky, facts } = this.#source;
    const now = performance.now();
    const fps = (this.#frames * 1000) / Math.max(1, now - this.#since);
    this.#frames = 0;
    this.#since = now;
    return {
      'czas świata': format(sky.localTime),
      'czas urządzenia': format(hourOf(new Date())),
      tryb: { dawn: 'pierwszy wschód', real: 'zegar', test: 'testowy' }[clock.mode],
      'wschód gracza': clock.dawn.isCompleted
        ? 'zakończony'
        : `${clock.dawn.elapsed.toFixed(1)} s`,
      słońce: `${sky.sunElevation.toFixed(1)}° nad ziemią, azymut ${sky.sunAzimuth.toFixed(0)}°`,
      'siła słońca': Number(sky.sunIntensity.toFixed(2)),
      księżyc: `${sky.moonElevation.toFixed(1)}°, siła ${sky.moonIntensity.toFixed(2)}`,
      ekspozycja: Number(sky.exposure.toFixed(2)),
      ...facts(),
      FPS: Math.round(fps),
    };
  }

  #show(): void {
    if (this.#root.hidden) {
      return;
    }
    this.#slider.value = String(Math.round(this.#source.sky.localTime * 60));
    this.#text.textContent = Object.entries(this.read())
      .map(([name, value]) => `${name.padEnd(16)}${String(value)}`)
      .join('\n');
  }

  #button(label: string, onClick: () => void): void {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.style.cssText = 'margin:0 4px 4px 0;font:inherit';
    button.addEventListener('click', () => {
      onClick();
      button.blur();
    });
    this.#root.append(button);
  }

  readonly #onKey = (event: KeyboardEvent): void => {
    if (event.key === KEY) {
      event.preventDefault();
      this.#root.hidden = !this.#root.hidden;
    }
  };

  dispose(): void {
    window.clearInterval(this.#timer);
    window.removeEventListener('keydown', this.#onKey);
    this.#root.remove();
  }
}

function format(hour: number): string {
  const seconds = Math.floor(hour * 3600);
  return [seconds / 3600, (seconds / 60) % 60, seconds % 60]
    .map((part) => String(Math.floor(part)).padStart(2, '0'))
    .join(':');
}
