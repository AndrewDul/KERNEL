import type { ProfileName } from '../../game/quality.js';
import type { FrameMeter, Memory, Recording } from './frameMeter.js';
import { moveTo, pause, PLACES, setZoom, walkTo, ZOOMS } from './places.js';
import { middleRun } from './statistics.js';
import type { VillageTools } from './villageTools.js';

/** Szybki trwa około półtorej minuty, a pełny około czterech. */
export type PlanName = 'szybki' | 'pełny';

export interface Row extends Recording {
  name: string;
  kind: 'postój' | 'pierwszy raz' | 'ponownie' | 'zoom';
  /** Mediany klatek z kolejnych przebiegów postoju. */
  runs: number[];
  spikes: { at: number; time: number }[];
}

export interface Report {
  version: 1;
  date: string;
  plan: PlanName;
  device: {
    browser: string;
    renderer: string;
    touch: boolean;
    screen: string;
    pixelRatio: number;
    gpuTimer: boolean;
  };
  image: {
    profile: ProfileName;
    adaptive: boolean;
    canvas: string;
    world: string;
    samples: number;
    lowestStep: number;
  };
  hour: number;
  rows: Row[];
  memory: Memory;
  /** Czego ten pomiar nie sprawdza. */
  notes: string[];
}

export interface Bench {
  tools: VillageTools;
  meter: FrameMeter;
  plan: PlanName;
  describe: () => Pick<Report, 'device' | 'image'>;
  /** Najdalszy stopień strażnika płynności od początku pomiaru. */
  lowestStep: () => number;
  /** Włącza albo wyłącza bieg Pixa. */
  toggleRun: () => void;
  onProgress: (text: string, part: number) => void;
  isStopped: () => boolean;
}

/** Popołudnie z długimi cieniami i pełnym słońcem. */
const HOUR = 15;
const RUNS = 3;
const START = { x: -73, z: 53.6 };
const NEAR = { x: -62, z: 45 };
const CENTRE = { x: -20, z: 8 };
const BRIDGE = { x: 30, z: -8 };
const PORCH = { x: -19, z: -29.5 };
const SHOP = { x: -19, z: -35.6 };

type Action = () => Promise<void>;

/**
 * Powtarzalny pomiar: te same miejsca, trasa, godzina i kolejność. Marsz idzie najpierw, bo
 * tylko raz da się zmierzyć pierwsze wczytanie okolicy.
 */
export async function runBenchmark(bench: Bench): Promise<Report | undefined> {
  const { tools, meter, plan } = bench;
  const rows: Row[] = [];
  const record = async (
    name: string,
    kind: Row['kind'],
    action: Action,
  ): Promise<void> => {
    meter.start();
    await action();
    const result = meter.stop();
    rows.push({ ...result, name, kind, runs: [], spikes: [...meter.spikes] });
  };
  const steps: { label: string; run: Action }[] = [];
  const add = (label: string, run: Action): void => {
    steps.push({ label, run });
  };

  add('Przygotowanie', async () => {
    tools.clock.hold(HOUR);
    await moveTo(tools, START, ZOOMS.zwykle);
  });
  if (plan === 'pełny') {
    add('Spokojny marsz', async () => {
      await record('Marsz przy starcie', 'pierwszy raz', () => walkTo(tools, NEAR));
    });
  }
  add('Bieg do centrum', () => {
    bench.toggleRun();
    return record('Bieg: start, centrum', 'pierwszy raz', () => walkTo(tools, CENTRE));
  });
  add('Bieg do mostu', () =>
    record('Bieg: centrum, most', 'pierwszy raz', () => walkTo(tools, BRIDGE)),
  );
  add('Powrót tą samą drogą', async () => {
    await record('Bieg: most, centrum', 'ponownie', () => walkTo(tools, CENTRE));
    bench.toggleRun();
  });
  add('Zoom', () =>
    record('Oddalenie i zbliżenie', 'zoom', async () => {
      for (const zoom of [ZOOMS.daleko, ZOOMS.blisko, ZOOMS.zwykle]) {
        setZoom(tools, zoom);
        await pause(1500);
      }
    }),
  );
  if (plan === 'pełny') {
    add('Sklep', async () => {
      await moveTo(tools, PORCH, ZOOMS.zwykle);
      await record('Wejście i wyjście ze sklepu', 'pierwszy raz', async () => {
        await walkTo(tools, SHOP);
        await pause(700);
        await walkTo(tools, PORCH);
      });
    });
  }
  const places =
    plan === 'pełny' ? PLACES : PLACES.filter(({ id }) => ['A', 'B', 'D'].includes(id));
  const zooms = plan === 'pełny' ? [ZOOMS.zwykle, ZOOMS.daleko] : [ZOOMS.zwykle];
  for (const place of places) {
    for (const zoom of zooms) {
      add(place.label, async () => {
        await moveTo(tools, place, zoom);
        const runs: Recording[] = [];
        const spikes: Row['spikes'] = [];
        for (let run = 0; run < RUNS; run++) {
          meter.start();
          await pause(1600);
          runs.push(meter.stop());
          spikes.push(...meter.spikes);
        }
        const middle = middleRun(runs);
        if (middle !== undefined) {
          rows.push({
            ...middle,
            name: `${place.label}, ${zoom === ZOOMS.zwykle ? 'zwykły zoom' : 'oddalenie'}`,
            kind: 'postój',
            runs: runs.map(({ frame }) => frame?.median ?? 0),
            spikes,
          });
        }
      });
    }
  }

  for (const [index, { label, run }] of steps.entries()) {
    if (bench.isStopped()) {
      return undefined;
    }
    bench.onProgress(label, index / steps.length);
    await run();
  }
  const { device, image } = bench.describe();
  return {
    version: 1,
    date: new Date().toISOString(),
    plan,
    device,
    image: { ...image, lowestStep: bench.lowestStep() },
    hour: HOUR,
    rows,
    memory: meter.memory(),
    notes: [
      'Pamięć tekstur to szacunek z ich wymiarów, a nie odczyt ze sterownika.',
      ...(device.gpuTimer ? [] : ['Ta przeglądarka nie mierzy czasu karty graficznej.']),
      'Ekran ogranicza liczbę klatek, więc 60 kl./s na ekranie 60 Hz to najlepszy możliwy wynik.',
    ],
  };
}
