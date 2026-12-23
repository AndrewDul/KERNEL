import { expect, test, vi } from 'vitest';
import { middleRun, spreadOf, statisticsOf } from '../src/dev/studio/statistics.js';
import { chooseQuality, PROFILE_NAMES, PROFILES } from '../src/game/quality.js';
import { keepPatches, rank, type PlantBed } from '../src/game/village/plantBeds.js';
import { varied } from '../src/game/village/villageJobs.js';
import { FrameQueue } from '../src/game/village/villageLoader.js';
import { mayReload } from '../src/launch.js';

test('statystyki klatek liczą medianę, ogon i przycięcia', () => {
  expect(statisticsOf([])).toBeUndefined();
  expect(spreadOf([])).toBeUndefined();
  const frames = [...Array<number>(97).fill(10), 40, 60, 200];
  const result = statisticsOf(frames);
  expect(result).toMatchObject({ frames: 100, median: 10, longest: 200 });
  expect(result).toMatchObject({ over33: 3, over50: 2, over100: 1 });
  expect(result?.fps).toBeCloseTo(100_000 / 1270, 1);
});

test('z trzech przebiegów liczy się środkowy', () => {
  const run = (time: number) => ({ frame: statisticsOf([time, time]) });
  expect(middleRun([run(30), run(10), run(20)])?.frame?.median).toBe(20);
  expect(middleRun<{ frame: undefined }>([])).toBeUndefined();
});

test('mocniejszy profil nigdy nie ma mniej pikseli ani mniejszych cieni', () => {
  const list = PROFILE_NAMES.map((name) => PROFILES[name]);
  for (const [i, profile] of list.entries()) {
    const weaker = list[i - 1];
    // Wszystkie profile mają wygładzanie, bo bez niego wraca ziarno na liściach.
    expect(profile.msaa).toBeGreaterThanOrEqual(2);
    if (weaker !== undefined) {
      expect(profile.pixelBudget).toBeGreaterThanOrEqual(weaker.pixelBudget);
      expect(profile.shadowSize).toBeGreaterThanOrEqual(weaker.shadowSize);
    }
  }
});

/** Łąka 64 × 64 m z kępą co 0,5 m, w kwadratach po 8 m. */
function meadow(): PlantBed {
  const place: number[] = [];
  const look: number[] = [];
  const starts = [0];
  for (let square = 0; square < 64; square++) {
    for (let i = 0; i < 256; i++) {
      const x = (square % 8) * 8 + (i % 16) * 0.5;
      const z = Math.floor(square / 8) * 8 + Math.floor(i / 16) * 0.5;
      place.push(x, 0, z, 1);
      look.push(10, (i * 37 + square * 11) % 256, 30, 40);
    }
    starts.push(place.length / 4);
  }
  return {
    place: new Float32Array(place),
    look: new Uint8Array(look),
    starts: new Uint32Array(starts),
  };
}

test('kwiaty rosną w płatach, a między nimi zostaje spokojna trawa', () => {
  const all = meadow();
  const kept = keepPatches(all, 3);
  const count = kept.place.length / 4;
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThan((all.place.length / 4) * 0.7);
  expect(kept.starts.at(-1)).toBe(count);
  expect(kept.look.length).toBe(kept.place.length);
  // Każda kępa zostaje w swoim kwadracie, bo według kwadratów gra pomija rośliny spoza kadru.
  for (let square = 0; square < 64; square++) {
    for (let i = kept.starts[square] ?? 0; i < (kept.starts[square + 1] ?? 0); i++) {
      const x = kept.place[i * 4] ?? 0;
      expect(Math.floor(x / 8)).toBe(square % 8);
    }
  }
  expect(keepPatches(all, 3).place).toEqual(kept.place);
  expect(keepPatches(all, 4).place).not.toEqual(kept.place);
});

test('kolejność znikania kęp rośnie w każdym kwadracie od zera', () => {
  const look = new Uint8Array(8 * 4);
  rank(look, new Uint32Array([0, 4, 8]), 1, false);
  const order = Array.from({ length: 8 }, (_, i) => look[i * 4 + 3] ?? 0);
  expect(order.slice(0, 4)).toEqual([...order.slice(0, 4)].sort((a, b) => a - b));
  expect(order.slice(4)).toEqual(order.slice(0, 4));
});

test('krzewy dostają różne odmiany, a żaden nie ginie', () => {
  const places = new Float32Array(200 * 5);
  for (let i = 0; i < 200; i++) {
    places.set([i * 1.7, 0, i * 2.3, 0, 1], i * 5);
  }
  const oaks = new Float32Array(5);
  const result = varied(new Map([['bez_0', places], ['dab_1', oaks]]));
  const bushes = [...result].filter(([name]) => name.startsWith('bez_'));
  expect(bushes.length).toBe(4);
  expect(bushes.reduce((sum, [, list]) => sum + list.length, 0)).toBe(places.length);
  expect(result.get('dab_1')).toBe(oaks);
});

test('kolejka klatek w grze rozkłada prace, a przy wczytywaniu robi je od razu', async () => {
  const queue = new FrameQueue();
  const done: number[] = [];
  await queue.run(() => done.push(1));
  expect(done).toEqual([1]);
  queue.isPaced = true;
  const slow = queue.run(() => {
    const end = performance.now() + 5;
    while (performance.now() < end);
    done.push(2);
  });
  const next = queue.run(() => done.push(3));
  expect(queue.length).toBe(2);
  queue.update();
  expect(done).toEqual([1, 2]);
  queue.update();
  await Promise.all([slow, next]);
  expect(done).toEqual([1, 2, 3]);
  await expect(
    Promise.all([
      queue.run(() => {
        throw new Error('zły bufor');
      }),
      Promise.resolve().then(() => {
        queue.update();
      }),
    ]),
  ).rejects.toThrow('zły bufor');
});

test('po utracie karty gra wczytuje się sama tylko raz na minutę', () => {
  const memory = new Map<string, string>();
  vi.stubGlobal('window', {
    sessionStorage: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
    },
  });
  expect(mayReload(1_000_000)).toBe(true);
  expect(mayReload(1_020_000)).toBe(false);
  expect(mayReload(1_100_000)).toBe(true);
  vi.unstubAllGlobals();
});

test('telefon dostaje lekkie postacie, a laptop i komputer pełne', () => {
  const phone = chooseQuality(null, { isTouch: true, renderer: 'Apple GPU' });
  expect(phone.pix).toBe('Pix_Lite.glb');
  const laptop = chooseQuality(null, { isTouch: false, renderer: 'Intel Iris Xe' });
  expect([laptop.pix, laptop.mol]).toEqual(['Pix.glb', 'Mol.glb']);
});
