import { describe, expect, it } from 'vitest';
import { DIFFICULTIES, GAME_IDS, STEP, type ArcadeGame } from '../src/game/arcade/arcadeGame.js';
import { BODY, createByteJumper, JumpWorld, LEVELS, ROWS, TILE } from '../src/game/arcade/byteJumper.js';
import { createCacheRunner, Maze, MAZES } from '../src/game/arcade/cacheRunner.js';
import { createCosmicShip } from '../src/game/arcade/cosmicShip.js';
import { ArcadeMachine, type ArcadeTextKey } from '../src/game/arcade/machine.js';
import { Pad, type PadKey } from '../src/game/arcade/pad.js';
import { HEIGHT, Raster, WIDTH, type Canvas2D } from '../src/game/arcade/raster.js';
import { loadRecords, parseRecords } from '../src/game/arcade/records.js';
import { createRandom } from '../src/game/random.js';

const silent = (): void => undefined;

function memory(): Pick<Storage, 'getItem' | 'setItem'> {
  const saved = new Map<string, string>();
  return {
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => {
      saved.set(key, value);
    },
  };
}

function tap(pad: Pad, key: PadKey): void {
  pad.hold(key, 'test', true);
  pad.hold(key, 'test', false);
}

/** Wszystkie miejsca, do których da się dojść i doskoczyć na planszy. */
function explore(rows: readonly string[]): { missing: string[]; hasExit: boolean } {
  const start = new JumpWorld(rows);
  const total = start.chips.size;
  const chips = new Set<number>();
  let hasExit = false;
  const seen = new Set<string>();
  const queue = [start];
  for (let index = 0; index < queue.length && (chips.size < total || !hasExit); index++) {
    const world = queue[index];
    if (world === undefined) {
      break;
    }
    for (const direction of [1, -1, 0]) {
      for (const isJump of [true, false]) {
        const next = world.copy();
        let isDead = false;
        for (let frame = 0; frame < 7 && !isDead; frame++) {
          next.move(direction, isJump && frame === 0, isJump, STEP);
          // Kopia nie ma robaków, bo da się je ominąć w ruchu. Liczą się przepaści i uszkodzone sektory.
          isDead = next.isHurt;
          for (const key of start.chips) {
            const x = (key % 1000) * TILE + 4;
            const y = Math.floor(key / 1000) * TILE + 4;
            if (x + 8 > next.x && x < next.x + BODY.width && y + 8 > next.y && y < next.y + BODY.height) {
              chips.add(key);
            }
          }
          hasExit ||= next.isAtExit;
        }
        const key = [next.x / 7, next.y / 6, next.vx / 55, next.vy / 60, (next.platforms[0]?.x ?? 0) / 24]
          .map(Math.round)
          .join();
        if (!isDead && !seen.has(key)) {
          seen.add(key);
          queue.push(next);
        }
      }
    }
  }
  const missing = [...start.chips]
    .filter((key) => !chips.has(key))
    .map((key) => `kolumna ${String(key % 1000)}, wiersz ${String(Math.floor(key / 1000))}`);
  return { missing, hasExit };
}

describe('Byte Jumper', () => {
  it.each(LEVELS.map((rows, index) => [index + 1, rows] as const))(
    'na planszy %i da się zebrać wszystkie chipy i dojść do portu',
    (_, rows) => {
      expect(rows).toHaveLength(ROWS);
      expect(new Set(rows.map((row) => row.length)).size).toBe(1);
      const { missing, hasExit } = explore(rows);
      expect(missing).toEqual([]);
      expect(hasExit).toBe(true);
    },
    30_000,
  );

  it('bez ruchu kończy się przegraną, gdy skończy się czas', () => {
    const game = createByteJumper({ difficulty: 'hard', random: createRandom(1), sound: silent });
    run(game, () => undefined, 260);
    expect(game.outcome).toBe('lost');
  });
});

describe('Cache Runner', () => {
  it.each(MAZES.map((rows, index) => [index + 1, rows] as const))('w labiryncie %i nic nie jest zamknięte', (_, rows) => {
    expect(new Set(rows.map((row) => row.length))).toEqual(new Set([21]));
    expect(rows).toHaveLength(14);
    const maze = new Maze(rows);
    const reached = maze.distances(maze.start.x, maze.start.y);
    expect([...maze.data.keys()].filter((key) => !reached.has(key))).toEqual([]);
    expect(maze.nests.length).toBeGreaterThan(0);
    expect(maze.nests.every(({ x, y }) => reached.has(maze.key(x, y)))).toBe(true);
  });

  it('czyściciele łapią stojący kursor, a gra się kończy', () => {
    const game = createCacheRunner({ difficulty: 'hard', random: createRandom(4), sound: silent });
    run(game, () => undefined, 200);
    expect(game.outcome).toBe('lost');
  });
});

describe('Cosmic Ship', () => {
  it('stojący i strzelający statek zdobywa punkty, a serię da się skończyć', () => {
    const game = createCosmicShip({ difficulty: 'easy', random: createRandom(9), sound: silent });
    const pad = new Pad();
    pad.hold('a', 'test', true);
    // Prosty automat: jeździ od brzegu do brzegu i strzela bez przerwy.
    let time = 0;
    while (game.outcome === 'playing' && time < 400) {
      const isRight = Math.floor(time / 1.7) % 2 === 0;
      pad.hold('right', 'test', isRight);
      pad.hold('left', 'test', !isRight);
      game.step(pad);
      pad.settle();
      time += STEP;
    }
    expect(game.outcome).not.toBe('playing');
    expect(game.score).toBeGreaterThan(500);
  });
});

function run(game: ArcadeGame, control: (pad: Pad, time: number) => void, seconds: number): void {
  const pad = new Pad();
  for (let time = 0; time < seconds && game.outcome === 'playing'; time += STEP) {
    control(pad, time);
    game.step(pad);
    pad.settle();
  }
}

describe('sterowniki automatu', () => {
  it('dwa źródła trzymają przycisk niezależnie, a utrata fokusu puszcza wszystko', () => {
    const pad = new Pad();
    pad.hold('left', 'KeyA', true);
    pad.hold('left', 'palec 1', true);
    pad.hold('a', 'palec 2', true);
    pad.hold('left', 'KeyA', false);
    expect(pad.x).toBe(-1);
    expect(pad.isHeld('a')).toBe(true);
    pad.release();
    expect(pad.x).toBe(0);
    expect(pad.isHeld('a')).toBe(false);
  });

  it('krótkie dotknięcie między krokami nie ginie', () => {
    const pad = new Pad();
    tap(pad, 'a');
    expect(pad.isHeld('a')).toBe(false);
    expect(pad.wasPressed('a')).toBe(true);
    pad.settle();
    expect(pad.wasPressed('a')).toBe(false);
  });
});

describe('program automatu', () => {
  const create = (storage = memory()): { machine: ArcadeMachine; pad: Pad; left: () => number; go: (key?: PadKey, time?: number) => void } => {
    let count = 0;
    const machine = new ArcadeMachine({
      text: (key: ArcadeTextKey) => key,
      records: loadRecords(() => storage),
      sound: silent,
      seed: () => 5,
      onLeave: () => {
        count++;
      },
    });
    const pad = new Pad();
    return {
      machine,
      pad,
      left: () => count,
      go: (key, time = 0.1) => {
        if (key !== undefined) {
          tap(pad, key);
        }
        for (let t = 0; t < time; t += STEP) {
          machine.update(STEP, pad);
        }
      },
    };
  };

  it.each(GAME_IDS.map((id, index) => [id, index] as const))('uruchamia %s, wstrzymuje, wznawia i wraca do menu', (id, index) => {
    const { machine, go, left } = create();
    go(undefined, 2);
    expect(machine.screen).toBe('menu');
    for (let i = 0; i < index; i++) {
      go('down');
    }
    go('a');
    expect(machine.screen).toBe('setup');
    expect(machine.chosen).toBe(id);
    go('right');
    expect(machine.difficulty).toBe('hard');
    go('a');
    expect(machine.screen).toBe('play');
    go('start');
    expect(machine.screen).toBe('pause');
    const { game } = machine;
    go('a');
    expect(machine.screen).toBe('play');
    expect(machine.game).toBe(game);
    machine.pause();
    go('down');
    go('a');
    expect(machine.screen).toBe('play');
    expect(machine.game).not.toBe(game);
    machine.back();
    go('up');
    go('a');
    expect(machine.screen).toBe('menu');
    expect(machine.game).toBeUndefined();
    expect(left()).toBe(0);
    machine.back();
    expect(left()).toBe(1);
  });

  it('zapisuje rekord osobno dla gry i poziomu trudności', () => {
    const storage = memory();
    const records = loadRecords(() => storage);
    expect(records.submit('byteJumper', 'easy', 900)).toBe(true);
    expect(records.submit('byteJumper', 'easy', 400)).toBe(false);
    expect(records.submit('cosmicShip', 'hard', 50)).toBe(true);
    const again = loadRecords(() => storage);
    expect(again.get('byteJumper', 'easy')).toBe(900);
    expect(again.get('byteJumper', 'normal')).toBe(0);
    expect(again.get('cosmicShip', 'hard')).toBe(50);
    expect(parseRecords('{"byteJumper easy":"x","cosmicShip hard":-4}')).toEqual({});
    expect(parseRecords('{')).toEqual({});
  });

  it('po przegranej pokazuje wynik i pozwala zagrać jeszcze raz', () => {
    const { machine, go } = create();
    go(undefined, 2);
    go('down');
    go('a');
    go('right');
    go('a');
    go(undefined, 200);
    expect(machine.screen).toBe('over');
    go('a', 0.1);
    expect(machine.screen).toBe('play');
  });

  it('każdy ekran mieści się w obrazie i rysuje wszystkie litery', () => {
    const outside: string[] = [];
    const canvas: Canvas2D = {
      fillStyle: '',
      globalAlpha: 1,
      fillRect: (x, y, width, height) => {
        if (![x, y, width, height].every(Number.isInteger)) {
          outside.push([x, y, width, height].join());
        }
      },
    };
    const raster = new Raster(canvas);
    const { machine, go } = create();
    for (const key of [undefined, 'a', 'a', 'start', 'a'] as const) {
      machine.draw(raster);
      go(key, key === undefined ? 2 : 0.2);
    }
    machine.draw(raster);
    expect(outside).toEqual([]);
    expect([WIDTH, HEIGHT]).toEqual([256, 192]);
    expect(DIFFICULTIES).toHaveLength(3);
  });
});
