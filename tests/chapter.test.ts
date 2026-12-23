import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shakeAt } from '../src/game/cameraRig.js';
import { clearChapter, enterVillage, loadChapter, parseChapter } from '../src/game/chapter.js';
import { loadStory, newStory, parseStory } from '../src/game/story/state.js';
import { loadGates, loadVillage, saveVillage, START } from '../src/game/village/save.js';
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
    const story = JSON.stringify({ ...newStory(), returned: true, bits: 77, batteries: 2 });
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
    expect(parseStory(JSON.stringify(old))).toMatchObject({ returned: true, escaped: false });
  });

  it('wstrząs mieści się w zakresie od −1 do 1', () => {
    for (let time = 0; time < 4; time += 0.01) {
      const { x, y } = shakeAt(time);
      expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1);
    }
  });
});
