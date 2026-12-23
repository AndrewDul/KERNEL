import { describe, expect, it } from 'vitest';
import { Curve } from '../src/game/daytime/curve.js';
import { computeSky, createSky, type SkyState } from '../src/game/daytime/skyState.js';
import {
  DAWN_LENGTH,
  dawnHour,
  hourBetween,
  NO_DAWN,
  WorldClock,
} from '../src/game/daytime/worldClock.js';
import { lampGlow, windowGlow } from '../src/game/village/lamps.js';

const STEP = 1 / 60;

/** Zegar urządzenia, który test przestawia ręcznie. */
function deviceAt(hours: number, minutes = 0, seconds = 0) {
  let now = new Date(2026, 0, 15, hours, minutes, seconds).getTime();
  return {
    read: () => new Date(now),
    pass: (time: number) => {
      now += time * 1000;
    },
  };
}

const NUMBERS = (sky: SkyState): number[] =>
  Object.entries(sky)
    .filter(([name]) => !/Time|lateHours|Azimuth|Direction/.test(name))
    .flatMap(([, value]) => value as number | number[]);

describe('Zegar świata', () => {
  it('pokazuje czas urządzenia i idzie sekunda w sekundę', () => {
    const device = deviceAt(14, 30);
    const clock = new WorldClock(NO_DAWN, device.read);
    expect(clock.hour).toBeCloseTo(14.5, 6);
    for (let i = 0; i < 600; i++) {
      device.pass(1);
      clock.update(1);
    }
    expect(clock.hour).toBeCloseTo(14.5 + 600 / 3600, 5);
    expect(clock.mode).toBe('real');
  });

  it('przechodzi przez północ bez skoku', () => {
    const device = deviceAt(23, 59, 50);
    const clock = new WorldClock(NO_DAWN, device.read);
    let before = clock.hour;
    for (let i = 0; i < 1200; i++) {
      device.pass(STEP);
      clock.update(STEP);
      expect(Math.abs(hourBetween(before, clock.hour))).toBeLessThan(0.0001);
      before = clock.hour;
    }
    expect(clock.hour).toBeCloseTo(10 / 3600, 4);
  });

  it.each([
    ['uśpienie na trzy godziny', 3],
    ['cofnięcie zegara o dwie godziny', -2],
    ['zmiana strefy przez północ', 11],
  ])('łagodnie dochodzi do nowej godziny: %s', (_, shift) => {
    const device = deviceAt(20);
    const clock = new WorldClock(NO_DAWN, device.read);
    clock.update(STEP);
    device.pass(shift * 3600);
    let before = clock.hour;
    for (let i = 0; i < 12 * 60; i++) {
      device.pass(STEP);
      clock.update(STEP);
      expect(Math.abs(hourBetween(before, clock.hour))).toBeLessThan(0.05);
      before = clock.hour;
    }
    expect(hourBetween(clock.hour, clock.deviceHour)).toBeCloseTo(0, 4);
  });
});

describe('Pierwszy wschód słońca', () => {
  const started = { isStarted: true, isCompleted: false, elapsed: 0 };

  it('trwa dwie minuty gry i nie cofa czasu', () => {
    const clock = new WorldClock(started, deviceAt(15).read);
    let before = clock.hour;
    for (let i = 0; i < DAWN_LENGTH; i++) {
      expect(clock.mode).toBe('dawn');
      clock.update(1);
      expect(clock.hour).toBeGreaterThan(before);
      before = clock.hour;
    }
    expect(clock.mode).toBe('real');
    expect(clock.dawn).toEqual({
      isStarted: true,
      isCompleted: true,
      elapsed: DAWN_LENGTH,
    });
  });

  it('stoi, gdy gracz nie steruje Pixem', () => {
    const clock = new WorldClock(started, deviceAt(15).read);
    clock.update(30, false);
    expect(clock.dawn.elapsed).toBe(0);
  });

  it('po nim czas płynie dalej z osiągniętego poranka', () => {
    const device = deviceAt(21);
    const clock = new WorldClock({ ...started, elapsed: DAWN_LENGTH - 0.5 }, device.read);
    clock.update(1);
    const morning = clock.hour;
    expect(morning).toBeCloseTo(dawnHour(DAWN_LENGTH), 5);
    for (let i = 0; i < 60; i++) {
      device.pass(1);
      clock.update(1);
    }
    expect(clock.hour).toBeCloseTo(morning + 60 / 3600, 4);
  });

  it('wraca do zapisanej chwili', () => {
    const clock = new WorldClock({ ...started, elapsed: 47.5 }, deviceAt(15).read);
    expect(clock.hour).toBeCloseTo(dawnHour(47.5), 6);
  });

  it('czas testowy nie rusza opowieści gracza', () => {
    const clock = new WorldClock({ ...started, elapsed: 10 }, deviceAt(15).read);
    clock.hold(12);
    clock.update(30);
    clock.replayDawn(0, 10);
    clock.update(30);
    expect(clock.dawn).toEqual({ ...started, elapsed: 10 });
    clock.release();
    clock.update(0);
    expect(clock.hour).toBeCloseTo(dawnHour(10), 6);
  });
});

describe('Pora dnia', () => {
  it('zmienia się płynnie przez całą dobę, także o północy', () => {
    // Pół minuty świata na krok: żadna wartość nie może przeskoczyć.
    const steps = 24 * 120;
    const range = NUMBERS(computeSky(0, createSky())).map(() => [Infinity, -Infinity]);
    const rows = Array.from({ length: steps + 1 }, (_, i) =>
      NUMBERS(computeSky((i / 120) % 24, createSky())),
    );
    for (const row of rows) {
      for (const [i, value] of row.entries()) {
        expect(Number.isFinite(value)).toBe(true);
        const [low = 0, high = 0] = range[i] ?? [];
        range[i] = [Math.min(low, value), Math.max(high, value)];
      }
    }
    for (let i = 1; i < rows.length; i++) {
      for (const [column, value] of (rows[i] ?? []).entries()) {
        const [low = 0, high = 0] = range[column] ?? [];
        const step = Math.abs(value - (rows[i - 1]?.[column] ?? 0));
        expect(step).toBeLessThanOrEqual((high - low) * 0.04 + 1e-9);
      }
    }
  });

  it('prowadzi słońce od północnego wschodu przez południe na północny zachód', () => {
    const at = (hour: number): SkyState => computeSky(hour, createSky());
    expect(at(5).sunAzimuth).toBeGreaterThan(40);
    expect(at(5).sunAzimuth).toBeLessThan(75);
    expect(at(12.75).sunAzimuth).toBeCloseTo(180, 0);
    expect(at(20.5).sunAzimuth).toBeGreaterThan(290);
    expect(at(12.75).sunElevation).toBeGreaterThan(55);
    expect(at(0).sunIntensity).toBe(0);
    expect(at(0).moonIntensity).toBeGreaterThan(0.2);
    expect(at(12).moonIntensity).toBe(0);
  });

  it('zmienia słońce na księżyc tylko wtedy, gdy oba są zgaszone', () => {
    let wasSun = true;
    for (let hour = 12; hour < 36; hour += 1 / 240) {
      const sky = computeSky(hour % 24, createSky());
      const isSun = sky.sunElevation > -1.75;
      if (isSun !== wasSun) {
        expect(Math.max(...sky.sunshine)).toBeLessThan(0.005);
      }
      expect(sky.sunIntensity * sky.moonIntensity).toBe(0);
      expect(Math.hypot(...sky.lightDirection)).toBeCloseTo(1, 5);
      expect(sky.lightDirection[1]).toBeGreaterThan(0.29);
      wasSun = isSun;
    }
  });

  it('zapala lampy po zmroku po kolei, a w dzień wszystkie gasi', () => {
    const dusk = (hour: number) => computeSky(hour, createSky()).artificialLightFactor;
    for (const seed of [0, 0.5, 1]) {
      expect(lampGlow(seed, dusk(12))).toBe(0);
      expect(lampGlow(seed, dusk(23))).toBe(1);
    }
    expect(lampGlow(0, dusk(20.3))).toBeGreaterThan(lampGlow(1, dusk(20.3)));
  });

  it('w gospodzie świeci do rana, a w domach gasną okna', () => {
    const night = computeSky(3, createSky());
    expect(windowGlow([0.2, 0.5, 1], night)).toBe(1);
    expect(windowGlow([0.2, 0.5, 0], night)).toBe(0);
    expect(windowGlow([0.2, 0.5, 0], computeSky(22, createSky()))).toBe(1);
    expect(windowGlow([0.9, 0.5, 0], computeSky(22, createSky()))).toBe(0);
  });

  it('krzywa nie wychodzi poza punkty i domyka dobę', () => {
    const curve = new Curve(
      [
        [2, [1]],
        [8, [5]],
        [20, [2]],
      ],
      24,
    );
    const read = (time: number): number => {
      const out = [0];
      curve.read(time, out);
      return out[0] ?? 0;
    };
    expect(read(0)).toBeCloseTo(read(24), 9);
    for (let hour = 0; hour < 24; hour += 0.1) {
      expect(read(hour)).toBeGreaterThanOrEqual(1);
      expect(read(hour)).toBeLessThanOrEqual(5);
    }
  });
});
