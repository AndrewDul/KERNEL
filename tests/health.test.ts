import { describe, expect, it } from 'vitest';
import { Health, HEALTH, type AfterDeath } from '../src/game/health.js';
import { MedusaHunter } from '../src/game/npc/medusaHunter.js';
import { MEDUSA } from '../src/game/population.config.js';
import { newStory, parseStory, type StoryState } from '../src/game/story/state.js';
import { RUN_SPEED } from '../src/game/movement.js';

const DT = 1 / 60;
const { laser } = MEDUSA;

/** Liczy strzały przez podany czas. `at` podaje odległość Pixa w każdej chwili. */
function shots(
  hunter: MedusaHunter,
  seconds: number,
  at: (time: number) => number | undefined,
  isScanning = true,
): number {
  let count = 0;
  for (let time = 0; time < seconds; time += DT) {
    count += hunter.update(DT, at(time), isScanning) ? 1 : 0;
  }
  return count;
}

describe('laser MEDUSY', () => {
  it('nie wykrywa bez skanowania, z daleka ani przez osłonę', () => {
    expect(shots(new MedusaHunter(laser), 10, () => 1, false)).toBe(0);
    expect(shots(new MedusaHunter(laser), 10, () => laser.detectRange + 0.1)).toBe(0);
    expect(shots(new MedusaHunter(laser), 10, () => undefined)).toBe(0);
  });

  it('strzela po namierzeniu, a potem co przeładowanie', () => {
    const hunter = new MedusaHunter(laser);
    expect(shots(hunter, laser.aimTime - 0.1, () => 3)).toBe(0);
    expect(hunter.isLocked).toBe(true);
    expect(shots(hunter, 0.3, () => 3)).toBe(1);
    expect(shots(hunter, laser.reloadTime * 2, () => 3)).toBe(2);
  });

  it('biegnący Pix ucieka z brzegu zasięgu bez trafienia, a ze środka po jednym', () => {
    const run = (from: number): number =>
      shots(new MedusaHunter(laser), 6, (time) => from + time * RUN_SPEED);
    expect(run(laser.detectRange - 0.5)).toBe(0);
    expect(run(0)).toBe(1);
  });

  it('gubi Pixa za osłoną i poza zasięgiem', () => {
    const hunter = new MedusaHunter(laser);
    hunter.update(DT, 3, true);
    shots(hunter, laser.loseTime + 0.1, () => undefined);
    expect(hunter.isLocked).toBe(false);
    hunter.update(DT, 3, true);
    hunter.update(DT, laser.escapeRange + 0.1, true);
    expect(hunter.isLocked).toBe(false);
  });
});

describe('życie Pixa', () => {
  const setUp = (changes: Partial<StoryState> = {}, choice: AfterDeath = 'resume') => {
    const state = { ...newStory(), ...changes };
    const log: string[] = [];
    let action: Promise<void> | undefined;
    const note = (text: string) => () => {
      log.push(text);
    };
    const health = new Health({
      state,
      ui: {
        setLife: () => undefined,
        showHit: note('hit'),
        setBlackout: (isOn) => log.push(`dark ${String(isOn)}`),
        askAfterDeath: () => {
          log.push('window');
          return Promise.resolve(choice);
        },
        openMenu: note('menu'),
        toast: (key) => log.push(key),
        refresh: () => undefined,
      },
      run: (next) => {
        action = next();
      },
      save: () => undefined,
      fall: () => {
        log.push('fall');
        return Promise.resolve();
      },
      rise: (onWhole) => {
        log.push('rise');
        onWhole();
        return Promise.resolve();
      },
    });
    return { state, log, health, action: () => action };
  };

  it('Pix ginie dokładnie od dwudziestego trafienia', () => {
    const { state, health, log } = setUp();
    for (let i = 1; i <= 19; i++) {
      health.hit(HEALTH.laser);
      health.update(HEALTH.safeTime, true);
    }
    expect(state.health).toBe(5);
    expect(log).not.toContain('fall');
    health.hit(HEALTH.laser);
    expect(state.health).toBe(0);
    expect(log).toContain('fall');
  });

  it('przez chwilę po trafieniu Pix jest bezpieczny', () => {
    const { state, health } = setUp();
    health.hit(HEALTH.laser);
    health.hit(HEALTH.laser);
    expect(state.health).toBe(HEALTH.max - HEALTH.laser);
  });

  it('bateria leczy najwyżej do pełna i nie marnuje się przy pełnym życiu', () => {
    const { state, health } = setUp({ health: HEALTH.max - 5, batteries: 2 });
    health.useBattery();
    expect(state).toMatchObject({ health: HEALTH.max, batteries: 1 });
    health.useBattery();
    expect(state.batteries).toBe(1);
  });

  it('po wznowieniu Pix odradza się z pełnym życiem i swoimi rzeczami', async () => {
    const { state, log, health, action } = setUp({ health: 5, batteries: 2, bits: 7 });
    health.hit(HEALTH.laser);
    health.useBattery();
    expect(state.batteries).toBe(2);
    await action();
    expect(log.slice(-3)).toEqual(['hit', 'fall', 'window']);
    health.update(0.1, true);
    await action();
    expect(log.at(-1)).toBe('rise');
    expect(state).toMatchObject({ health: HEALTH.max, batteries: 2, bits: 7 });
  });

  it('po wyjściu do menu Pix czeka z odrodzeniem na powrót do gry', async () => {
    const { state, log, health, action } = setUp({ health: 5 }, 'menu');
    health.hit(HEALTH.laser);
    await action();
    expect(log.at(-1)).toBe('menu');
    health.update(1, false);
    expect(state.health).toBe(0);
    health.update(1, true);
    await action();
    expect(state.health).toBe(HEALTH.max);
  });

  it('gra zamknięta po śmierci zaczyna się od odrodzenia na ciemnym ekranie', () => {
    const { log, health } = setUp({ health: 0 });
    expect(log).toEqual(['dark true']);
    health.update(0.1, true);
    expect(log.at(-1)).toBe('rise');
  });

  it('starszy zapis dostaje pełne życie i komplet baterii w jaskiniach', () => {
    const { health, batteriesTaken, ...old } = newStory();
    expect([health, batteriesTaken]).toEqual([HEALTH.max, []]);
    expect(parseStory(JSON.stringify(old))).toMatchObject({
      health: HEALTH.max,
      batteriesTaken: [],
    });
  });
});
