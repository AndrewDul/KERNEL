import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  chooseQuality,
  loadFrameLimit,
  loadResolution,
  loadStep,
  PROFILES,
  ResolutionGovernor,
  saveFrameLimit,
  saveResolution,
  saveStep,
  targetFor,
} from '../src/game/quality.js';

const DESKTOP = chooseQuality('desktop', { isTouch: false, renderer: '' });
const PHONE = chooseQuality('mobile', { isTouch: true, renderer: '' });

const desktop = (target = 60): ResolutionGovernor =>
  new ResolutionGovernor(target, 0, 'sharp');

/** Gra przez tyle sekund. Czas klatki i praca JavaScriptu mogą zależeć od stopnia jakości. */
function play(
  governor: ResolutionGovernor,
  seconds: number,
  frame: (governor: ResolutionGovernor, time: number) => number,
  busy = 0.004,
): void {
  for (let time = 0; time < seconds; ) {
    const elapsed = frame(governor, time);
    governor.update(elapsed, busy);
    time += elapsed;
  }
}

/** Karta, której czas klatki składa się ze stałej części i części zależnej od liczby pikseli. */
const card =
  (fixed: number, pixels: number) =>
  ({ scale, detail }: ResolutionGovernor): number =>
    (fixed + pixels * scale ** 2 - (detail === 'full' ? 0 : 1)) / 1000;

/** Zapis w pamięci zamiast w przeglądarce. */
function fakeStorage(entries: Record<string, string> = {}): Map<string, string> {
  const map = new Map(Object.entries(entries));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => map.set(key, value),
    },
  });
  return map;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('strażnik jakości na komputerze', () => {
  it('przy równych 60 klatkach niczego nie zmienia przez dwadzieścia minut', () => {
    const governor = desktop();
    play(governor, 20 * 60, () => 1 / 60);
    expect(governor.history).toHaveLength(0);
    expect(governor.scale).toBe(1);
    expect(governor.detail).toBe('full');
  });

  it('przy profilu 30 klatek równa gra zostawia pełny obraz', () => {
    const governor = desktop(30);
    play(governor, 300, () => 1 / 30);
    expect(governor.history).toHaveLength(0);
  });

  it('pojedyncze zacięcia i wczytywanie okolicy nie psują obrazu', () => {
    const governor = desktop();
    let frames = 0;
    play(governor, 300, () => {
      frames += 1;
      return frames % 400 === 0 ? 0.4 : frames % 90 === 0 ? 0.12 : 1 / 60;
    });
    expect(governor.history).toHaveLength(0);
  });

  it('gdy hamuje procesor, nie zmniejsza obrazu', () => {
    const governor = desktop();
    play(governor, 300, () => 1 / 25, 0.037);
    expect(governor.history).toHaveLength(0);
  });

  it('gdy karta naprawdę nie nadąża, zatrzymuje się na 85% i zostaje tam bez wahań', () => {
    const governor = desktop();
    play(governor, 20 * 60, card(8, 28));
    expect(governor.scale).toBe(0.85);
    expect(governor.history.length).toBeLessThanOrEqual(3);
    expect(governor.history.every(({ reason }) => reason === 'wolno')).toBe(true);
  });

  it('przy lekkim braku płynności rezygnuje z okluzji, ale nie z rozdzielczości', () => {
    const governor = desktop();
    play(governor, 300, () => 1 / 49);
    expect(governor.scale).toBe(1);
    expect(governor.detail).toBe('clean');
  });

  it('gdy mniejszy obraz nic nie daje, wraca pełny, a następna próba jest coraz później', () => {
    const governor = desktop();
    play(governor, 600, () => 1 / 30);
    expect(governor.scale).toBe(1);
    const useless = governor.history.filter(({ reason }) => reason === 'bez zysku');
    expect(useless.length).toBeGreaterThan(0);
    expect(useless.length).toBeLessThanOrEqual(4);
    const gaps = useless.slice(1).map(({ at }, index) => at - (useless[index]?.at ?? 0));
    expect(gaps).toEqual([...gaps].sort((a, b) => a - b));
  });

  it('po chwilowym spowolnieniu pełny obraz wraca w ciągu minuty', () => {
    const governor = desktop();
    play(governor, 30, card(8, 28));
    expect(governor.scale).toBeLessThan(1);
    play(governor, 60, () => 1 / 60);
    expect(governor.scale).toBe(1);
    expect(governor.detail).toBe('full');
  });

  it('na granicy możliwości karty nie przełącza obrazu w kółko', () => {
    const governor = desktop();
    // Bez okluzji karta ma zapas, a z nią zwalnia, więc każdy powrót kończy się obniżką.
    play(governor, 20 * 60, ({ detail }) => (detail === 'full' ? 1 / 50 : 1 / 60));
    expect(governor.scale).toBe(1);
    expect(governor.history.length).toBeLessThan(50);
    const late = governor.history.filter(({ at }) => at > 600);
    expect(late.length).toBeLessThanOrEqual(20);
  });

  it('po powrocie z innej karty przeglądarki pierwsze klatki się nie liczą', () => {
    const governor = desktop();
    play(governor, 10, () => 1 / 60);
    for (let i = 0; i < 20; i++) {
      governor.update(90);
      play(governor, 0.9, () => 1 / 12);
      play(governor, 5, () => 1 / 60);
    }
    expect(governor.history).toHaveLength(0);
  });

  it('zapisuje każdą zmianę z powodem i płynnością przed i po', () => {
    const governor = desktop();
    play(governor, 60, card(8, 28));
    const [first] = governor.history;
    expect(first).toMatchObject({ from: 0, to: 1, reason: 'wolno' });
    expect(first?.after).toBeGreaterThan(first?.fps ?? Infinity);
  });
});

describe('wybór gracza', () => {
  it('stała rozdzielczość nie zmienia się nawet na wolnej karcie', () => {
    const governor = desktop();
    governor.fixedScale = 0.9;
    play(governor, 300, () => 1 / 20);
    expect(governor.scale).toBe(0.9);
    expect(governor.detail).toBe('clean');
  });

  it('wyłączony automat zostawia wybraną rozdzielczość i wszystkie efekty', () => {
    const governor = desktop();
    governor.fixedScale = 0.8;
    governor.isOn = false;
    play(governor, 300, () => 1 / 20);
    expect(governor.scale).toBe(0.8);
    expect(governor.detail).toBe('full');
    governor.fixedScale = undefined;
    expect(governor.scale).toBe(1);
  });

  it('rozdzielczość i limit klatek przetrwają ponowne wczytanie', () => {
    fakeStorage();
    expect(loadResolution()).toBe('auto');
    expect(loadFrameLimit(DESKTOP)).toBe('display');
    expect(loadFrameLimit(PROFILES.eco)).toBe(30);
    saveResolution(0.85);
    saveFrameLimit(30);
    expect(loadResolution()).toBe(0.85);
    expect(loadFrameLimit(DESKTOP)).toBe(30);
    expect(targetFor(DESKTOP, 30)).toBe(30);
    expect(targetFor(PROFILES.balanced, 60)).toBe(30);
    saveResolution('auto');
    expect(loadResolution()).toBe('auto');
  });
});

describe('następne uruchomienie', () => {
  it('komputer zaczyna od pełnego obrazu mimo starego zapisu', () => {
    const storage = fakeStorage({ 'kernel-3d-detail-3': 'desktop 6', zapis: 'gra' });
    expect(loadStep(DESKTOP)).toBe(0);
    saveStep(DESKTOP, 3);
    expect(storage.get('kernel-3d-detail-3')).toBe('desktop 6');
    expect(storage.get('zapis')).toBe('gra');
  });

  it('telefon zachowuje dotychczasowe stopnie i pamięta ostatni', () => {
    fakeStorage();
    expect(PHONE.guard).toBe('smooth');
    saveStep(PHONE, 4);
    expect(loadStep(PHONE)).toBe(3);
    const governor = new ResolutionGovernor(60, 0, PHONE.guard);
    expect(governor.steps.map(({ scale }) => scale)).toEqual([1, 1, 1, 0.9, 0.8, 0.7, 0.62]);
  });
});
