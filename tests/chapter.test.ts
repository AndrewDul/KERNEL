import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shakeAt } from '../src/game/cameraRig.js';
import {
  clearChapter,
  enterVillage,
  returnToBin,
  loadChapter,
  parseChapter,
} from '../src/game/chapter.js';
import { createItem } from '../src/game/items/store.js';
import { loadStory, newStory, parseStory, saveStory } from '../src/game/story/state.js';
import {
  arriveInVillage,
  clearVillage,
  loadDawn,
  loadGates,
  loadVillage,
  saveVillage,
  shareStory,
  START,
  VILLAGE_SAVE,
} from '../src/game/village/save.js';
import { chooseWorld } from '../src/game/worlds.js';

const saved = new Map<string, string>();

beforeEach(() => {
  saved.clear();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('przejście do rozdziału 2', () => {
  it.each([null, '', 'inny', '{'])('zapis %j oznacza The Bin', (text) => {
    expect(parseChapter(text)).toBe('the-bin');
  });

  it('po przejściu gra otwiera wieś, a nowa gra wraca do The Bin', () => {
    expect(chooseWorld('', 'example.com', loadChapter()).id).toBe('the-bin');
    enterVillage();
    expect(chooseWorld('', 'example.com', loadChapter()).id).toBe('pierwszy-oddech');
    clearChapter();
    expect(chooseWorld('', 'example.com', loadChapter()).id).toBe('the-bin');
  });

  it('adres dewelopera działa tylko na komputerze dewelopera', () => {
    const search = '?start=pierwszy-oddech';
    expect(chooseWorld(search, 'localhost', 'the-bin').id).toBe('pierwszy-oddech');
    expect(chooseWorld(search, 'example.com', 'the-bin').id).toBe('the-bin');
  });

  it('Pix staje przy szafie ze swoimi rzeczami, a furtki i zapis rozdziału 1 zostają', () => {
    const story = JSON.stringify({
      ...newStory(),
      returned: true,
      bits: 77,
      batteries: 2,
    });
    saved.set('kernel-3d-save', story);
    saveVillage({ pix: { x: 1, z: 2, yaw: 3 }, furtki: { brama: true } });
    enterVillage();
    expect(loadVillage()).toMatchObject({ pix: START, bits: 77, batteries: 2 });
    expect(loadGates()).toEqual({ brama: true });
    expect(saved.get('kernel-3d-save')).toBe(story);
    expect(loadStory()?.returned).toBe(true);
  });

  it('starszy zapis bez pola escaped wczytuje się i czeka na przejście', () => {
    const old: Record<string, unknown> = { ...newStory(), returned: true };
    delete old['escaped'];
    expect(parseStory(JSON.stringify(old))).toMatchObject({
      returned: true,
      escaped: false,
    });
  });

  it('pierwsze wejście do wsi zaczyna wschód, a powrót z Kosza go nie powtarza', () => {
    expect(loadDawn()).toMatchObject({ isStarted: false, isCompleted: true });
    arriveInVillage();
    expect(loadDawn()).toEqual({ isStarted: true, isCompleted: false, elapsed: 0 });
    const place = { pix: { x: 1, z: 2, yaw: 3 }, furtki: {} };
    saveVillage(place, { isStarted: true, isCompleted: false, elapsed: 41.2 });
    // Zwykły zapis i ponowne wejście zostawiają zapamiętaną chwilę.
    saveVillage(place);
    arriveInVillage();
    expect(loadDawn()).toEqual({ isStarted: true, isCompleted: false, elapsed: 41.2 });
    saveVillage(place, { isStarted: true, isCompleted: true, elapsed: 120 });
    arriveInVillage();
    expect(loadDawn().isCompleted).toBe(true);
    clearVillage();
    arriveInVillage();
    expect(loadDawn()).toEqual({ isStarted: true, isCompleted: false, elapsed: 0 });
  });

  it('stary zapis wsi ma od razu zwykły czas i nie traci swoich pól', () => {
    const old = { pix: { x: 4, z: 5, yaw: 0 }, furtki: { brama: true } };
    saved.set(VILLAGE_SAVE, JSON.stringify(old));
    expect(loadDawn().isCompleted).toBe(true);
    arriveInVillage();
    expect(loadDawn().isCompleted).toBe(true);
    expect(loadGates()).toEqual(old.furtki);
  });

  it('wstrząs mieści się w zakresie od −1 do 1', () => {
    for (let time = 0; time < 4; time += 0.01) {
      const { x, y } = shakeAt(time);
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1);
    }
  });
});

describe('powrót z wsi do Kosza', () => {
  it('zmiany ze wsi trafiają do wspólnego zapisu, a miejsce Pixa w Koszu zostaje', () => {
    const story = { ...newStory(), pix: { x: 5, z: 6, yaw: 1 }, escaped: true, bits: 40 };
    const part = createItem(story.bin.store, 'servo', { in: 'bag' });
    saveStory(story);
    enterVillage();
    const village = loadVillage();
    if (village === undefined) {
      throw new Error('Brakuje wsi.');
    }
    expect(village.pix).toEqual(START);
    village.bits += 3;
    Reflect.deleteProperty(village.bin.store.all, part);
    shareStory(village);
    expect(loadStory()).toMatchObject({ bits: 43, pix: { x: 5, z: 6, yaw: 1 }, escaped: true });
    expect(Object.values(loadStory()?.bin.store.all ?? {}).some(({ def, at }) => def === 'servo' && at.in === 'bag')).toBe(false);
  });

  it('bez zapisu rozdziału 1 wieś otwarta z adresu niczego nie tworzy', () => {
    shareStory(newStory());
    expect(loadStory()).toBeUndefined();
  });

  it('wraca do domu Patcha i nie powtarza ucieczki, świtu ani nagród', () => {
    const story = { ...newStory(), talkedMol: true, returned: true, escaped: true, catsDone: true, bits: 90, batteries: 2 };
    saveStory(story);
    enterVillage();
    saveVillage({ pix: { ...START }, furtki: {} }, { isStarted: true, isCompleted: true, elapsed: 60 });
    const village = loadVillage();
    if (village === undefined) {
      throw new Error('Brakuje wsi.');
    }
    returnToBin(village);
    expect(loadChapter()).toBe('the-bin');
    const back = loadStory();
    expect(back).toMatchObject({ escaped: true, returned: true, catsDone: true, bits: 90, batteries: 2 });
    expect(back?.bin.clock).toBeGreaterThan(story.bin.clock);
    // Zapis wsi przy zamykaniu strony nie cofa Pixa na stare miejsce.
    const place = back?.pix;
    shareStory(village);
    expect(loadStory()?.pix).toEqual(place);
    enterVillage();
    expect(loadChapter()).toBe('pierwszy-oddech');
    expect(loadDawn()).toMatchObject({ isCompleted: true });
  });
});
