import { INK, STEP, type ArcadeGame, type CreateGame, type Difficulty, type GameOptions, type Outcome } from './arcadeGame.js';
import type { Pad } from './pad.js';
import { sprite, WIDTH, type Palette, type Raster } from './raster.js';

export const CELL = 12;
const TOP = 18;
const LEFT = 2;

/**
 * Labirynty 21 × 14. `#` ściana, `.` dane, `O` duży blok, `R` start gracza, `G` gniazdo czyścicieli,
 * spacja to puste przejście. Boczne wyjścia łączą się ze sobą.
 */
export const MAZES: readonly (readonly string[])[] = [
  [
    '#####################',
    '#O.......###.......O#',
    '#.###.##.....##.###.#',
    '#.#....#.###.#....#.#',
    '#.#.##.#.....#.##.#.#',
    '#......#.# #.#......#',
    '###.##...#G#...##.###',
    '  ...#.# GGG #.#...  ',
    '###.##.#######.##.###',
    '#......... .........#',
    '#.####.#.###.#.####.#',
    '#.#....#..R..#....#.#',
    '#O..##...###...##..O#',
    '#####################',
  ],
  [
    '#####################',
    '#.....#.......#.....#',
    '#.###...#####...###.#',
    '#O#...#...#...#...#O#',
    '#...#.###.#.###.#...#',
    '###.#.....G.....#.###',
    '  ....##.GGG.##....  ',
    '###.#..#######..#.###',
    '#...##...#.#...##...#',
    '#.#.....#...#.....#.#',
    '#.####.#..#..#.####.#',
    '#O...#...###...#...O#',
    '#..#...#..R..#...#..#',
    '#####################',
  ],
  [
    '#####################',
    '#O..#...........#..O#',
    '#.#...###.#.###...#.#',
    '#.##.#....#....#.##.#',
    '#....#.##.#.##.#....#',
    '##.#.....GGG.....#.##',
    ' ..#.###.# #.###.#.. ',
    '##.#...#.###.#...#.##',
    '#....#...........#..#',
    '#.##.#.##.#.##.#.##.#',
    '#..#...#..#..#...#..#',
    '##...#...###...#...##',
    '#O.#...#..R..#...#.O#',
    '#####################',
  ],
];

const DIRECTIONS = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
] as const;
type Direction = (typeof DIRECTIONS)[number];

interface Rules {
  lives: number;
  cleaners: number;
  /** Prędkości w polach na sekundę. */
  cleaner: number;
  /** Jak często czyściciel na skrzyżowaniu wybiera drogę do gracza. */
  focus: number;
}

const RULES: Readonly<Record<Difficulty, Rules>> = {
  easy: { lives: 5, cleaners: 2, cleaner: 3.9, focus: 0.45 },
  normal: { lives: 3, cleaners: 3, cleaner: 4.8, focus: 0.65 },
  hard: { lives: 2, cleaners: 4, cleaner: 5.6, focus: 0.82 },
};
const RUN = 6.2;
/** Zapora: ile sekund stoi i ile punktów danych odnawia jedną. */
const WALL = { time: 5, most: 3, refill: 28 } as const;

/** Labirynt jako siatka pól. Osobno od gry, więc testy sprawdzają dostępność wszystkich danych. */
export class Maze {
  readonly width: number;
  readonly height: number;
  readonly #rows: readonly string[];
  readonly data = new Map<number, 'small' | 'large'>();
  start = { x: 1, y: 1 };
  readonly nests: { x: number; y: number }[] = [];

  constructor(rows: readonly string[]) {
    this.#rows = rows;
    this.width = rows[0]?.length ?? 0;
    this.height = rows.length;
    for (const [y, line] of rows.entries()) {
      for (const [x, sign] of Array.from(line).entries()) {
        if (sign === '.' || sign === 'O') {
          this.data.set(this.key(x, y), sign === 'O' ? 'large' : 'small');
        } else if (sign === 'R') {
          this.start = { x, y };
        } else if (sign === 'G') {
          this.nests.push({ x, y });
        }
      }
    }
  }

  key(x: number, y: number): number {
    return y * 100 + this.wrap(x);
  }

  wrap(x: number): number {
    return (x + this.width) % this.width;
  }

  isWall(x: number, y: number): boolean {
    return (this.#rows[y]?.[this.wrap(x)] ?? '#') === '#';
  }

  /** Odległości w krokach od pola do wszystkich osiągalnych. */
  distances(x: number, y: number, isBlocked: (key: number) => boolean = () => false): Map<number, number> {
    const found = new Map([[this.key(x, y), 0]]);
    const queue = [{ x: this.wrap(x), y }];
    for (const place of queue) {
      const steps = found.get(this.key(place.x, place.y)) ?? 0;
      for (const { x: dx, y: dy } of DIRECTIONS) {
        const next = { x: this.wrap(place.x + dx), y: place.y + dy };
        const key = this.key(next.x, next.y);
        if (!this.isWall(next.x, next.y) && !found.has(key) && !isBlocked(key)) {
          found.set(key, steps + 1);
          queue.push(next);
        }
      }
    }
    return found;
  }
}

interface Walker {
  /** Pole, z którego idzie, kierunek i przebyta część drogi. */
  x: number;
  y: number;
  direction: Direction | undefined;
  share: number;
}

const isIdle = ({ direction }: Walker): boolean => direction === undefined;

interface Cleaner extends Walker {
  tint: number;
  wait: number;
}

const CURSOR = sprite('cc.........', 'cwcc.......', 'cwwwcc.....', '.cwwwwcc...', '.cwwwwwwcc.', '..cwwwwwwwc', '..cwwwwccc.', '...cwwwc...', '...cwwc....', '....cwc....', '....ccc....');
const CLEANER = [
  sprite('...tttt...', '.tttttttt.', 'tttttttttt', 'tkwttttkwt', 'tkkttttkkt', 'tttttttttt', 'tssssssss', '.b.b.b.b.b', 'b.b.b.b.b.'),
  sprite('...tttt...', '.tttttttt.', 'tttttttttt', 'tkwttttkwt', 'tkkttttkkt', 'tttttttttt', 'tssssssss', 'b.b.b.b.b.', '.b.b.b.b.b'),
] as const;
const TINTS = [INK.red, INK.amber, INK.violet, INK.green] as const;

/** Cache Runner: kursor odzyskuje dane z pamięci podręcznej, a czyściciele próbują go skasować. */
class CacheRunner implements ArcadeGame {
  score = 0;
  outcome: Outcome = 'playing';
  readonly #options: GameOptions;
  readonly #rules: Rules;
  #level = 0;
  #maze: Maze;
  #lives: number;
  #runner: Walker;
  #cleaners: Cleaner[] = [];
  #wanted: Direction | undefined;
  readonly #walls = new Map<number, number>();
  #stock: number = WALL.most;
  #sinceRefill = 0;
  #time = 0;
  #pause = 1;
  #next: 'retry' | 'level' | undefined;

  constructor(options: GameOptions) {
    this.#options = options;
    this.#rules = RULES[options.difficulty];
    this.#lives = this.#rules.lives;
    this.#maze = new Maze(MAZES[0] ?? []);
    this.#runner = { ...this.#maze.start, direction: undefined, share: 0 };
    this.#place();
  }

  #place(): void {
    this.#runner = { ...this.#maze.start, direction: undefined, share: 0 };
    this.#wanted = undefined;
    this.#walls.clear();
    this.#cleaners = Array.from({ length: this.#rules.cleaners }, (_, index) => ({
      ...(this.#maze.nests[index % Math.max(1, this.#maze.nests.length)] ?? { x: 10, y: 6 }),
      direction: undefined,
      share: 0,
      tint: index,
      wait: 0.8 + index * 1.6,
    }));
  }

  step(pad: Pad): void {
    this.#time += STEP;
    if (this.#pause > 0) {
      this.#pause -= STEP;
      if (this.#pause <= 0 && this.#next !== undefined) {
        this.#resume();
      }
      return;
    }
    for (const [key, left] of this.#walls) {
      if (left <= STEP) {
        this.#walls.delete(key);
      } else {
        this.#walls.set(key, left - STEP);
      }
    }
    this.#steer(pad);
    if (pad.wasPressed('a')) {
      this.#drop();
    }
    this.#run();
    for (const cleaner of this.#cleaners) {
      this.#chase(cleaner);
    }
    const runner = this.#at(this.#runner);
    if (
      this.#cleaners.some((cleaner) => {
        const { x, y } = this.#at(cleaner);
        return Math.hypot(x - runner.x, y - runner.y) < 0.62;
      })
    ) {
      this.#lives--;
      this.#next = 'retry';
      this.#pause = 1;
      this.#options.sound('arcade.hit');
    } else if (this.#maze.data.size === 0) {
      this.score += 500 + this.#stock * 100;
      this.#next = 'level';
      this.#pause = 1.1;
      this.#options.sound('arcade.win');
    }
  }

  #resume(): void {
    if (this.#next === 'level') {
      this.#level++;
      if (this.#level >= MAZES.length) {
        this.score += this.#lives * 1000;
        this.outcome = 'won';
        return;
      }
      this.#maze = new Maze(MAZES[this.#level] ?? []);
      this.#stock = WALL.most;
    } else if (this.#lives <= 0) {
      this.outcome = 'lost';
      return;
    }
    this.#next = undefined;
    this.#place();
    this.#pause = 0.8;
  }

  /** Kierunek zapamiętuje się do najbliższego skrzyżowania, więc nie trzeba trafiać co do piksela. */
  #steer(pad: Pad): void {
    const pressed: Direction | undefined = pad.wasPressed('left')
      ? DIRECTIONS[1]
      : pad.wasPressed('right')
        ? DIRECTIONS[0]
        : pad.wasPressed('up')
          ? DIRECTIONS[3]
          : pad.wasPressed('down')
            ? DIRECTIONS[2]
            : undefined;
    const held: Direction | undefined =
      pad.x !== 0 ? DIRECTIONS[pad.x > 0 ? 0 : 1] : pad.y !== 0 ? DIRECTIONS[pad.y > 0 ? 2 : 3] : undefined;
    this.#wanted = pressed ?? this.#wanted ?? held;
    const runner = this.#runner;
    const { direction } = runner;
    // Zawrócić można od razu, także w połowie pola.
    if (
      this.#wanted !== undefined &&
      direction !== undefined &&
      this.#wanted.x === -direction.x &&
      this.#wanted.y === -direction.y
    ) {
      runner.x = this.#maze.wrap(runner.x + direction.x);
      runner.y += direction.y;
      runner.share = 1 - runner.share;
      runner.direction = this.#wanted;
      this.#wanted = undefined;
    }
  }

  #canEnter(x: number, y: number): boolean {
    return !this.#maze.isWall(x, y);
  }

  #run(): void {
    const runner = this.#runner;
    const maze = this.#maze;
    const choose = (): void => {
      const wanted = this.#wanted;
      if (wanted !== undefined && this.#canEnter(runner.x + wanted.x, runner.y + wanted.y)) {
        runner.direction = wanted;
        this.#wanted = undefined;
      } else if (
        runner.direction !== undefined &&
        !this.#canEnter(runner.x + runner.direction.x, runner.y + runner.direction.y)
      ) {
        runner.direction = undefined;
      }
    };
    if (runner.direction === undefined) {
      choose();
    }
    if (runner.direction === undefined) {
      return;
    }
    runner.share += RUN * STEP;
    if (runner.share >= 1) {
      runner.x = maze.wrap(runner.x + runner.direction.x);
      runner.y += runner.direction.y;
      runner.share -= 1;
      this.#take(maze.key(runner.x, runner.y));
      choose();
      if (isIdle(runner)) {
        runner.share = 0;
      }
    }
  }

  #take(key: number): void {
    const found = this.#maze.data.get(key);
    if (found === undefined) {
      return;
    }
    this.#maze.data.delete(key);
    this.score += found === 'large' ? 100 : 10;
    if (found === 'large') {
      this.#stock = Math.min(WALL.most, this.#stock + 1);
      this.#options.sound('arcade.pick');
    }
    this.#sinceRefill++;
    if (this.#sinceRefill >= WALL.refill) {
      this.#sinceRefill = 0;
      this.#stock = Math.min(WALL.most, this.#stock + 1);
    }
  }

  /** Zapora staje na polu, które kursor właśnie opuszcza, więc odcina pogoń za jego plecami. */
  #drop(): void {
    const { x, y, direction } = this.#runner;
    const { wrap, key } = {
      wrap: (value: number): number => this.#maze.wrap(value),
      key: (a: number, b: number): number => this.#maze.key(a, b),
    };
    if (this.#stock === 0) {
      return;
    }
    const back = direction === undefined ? undefined : { x: wrap(x - direction.x), y: y - direction.y };
    const spot = back !== undefined && !this.#maze.isWall(back.x, back.y) ? back : { x, y };
    this.#walls.set(key(spot.x, spot.y), WALL.time);
    this.#stock--;
    this.#options.sound('arcade.shot');
  }

  #chase(cleaner: Cleaner): void {
    if (cleaner.wait > 0) {
      cleaner.wait -= STEP;
      return;
    }
    const maze = this.#maze;
    if (isIdle(cleaner)) {
      this.#choose(cleaner);
    }
    const { direction } = cleaner;
    if (direction === undefined) {
      return;
    }
    cleaner.share += this.#rules.cleaner * (1 + this.#level * 0.06) * STEP;
    if (cleaner.share >= 1) {
      cleaner.x = maze.wrap(cleaner.x + direction.x);
      cleaner.y += direction.y;
      cleaner.share -= 1;
      this.#choose(cleaner);
      if (isIdle(cleaner)) {
        cleaner.share = 0;
      }
    }
  }

  /** Na skrzyżowaniu czyściciel czasem idzie najkrótszą drogą do kursora, a czasem błądzi. */
  #choose(cleaner: Cleaner): void {
    const maze = this.#maze;
    const { random } = this.#options;
    const { direction } = cleaner;
    const options = DIRECTIONS.filter(
      ({ x, y }) =>
        !maze.isWall(cleaner.x + x, cleaner.y + y) && !this.#walls.has(maze.key(cleaner.x + x, cleaner.y + y)),
    );
    const ahead = options.filter(({ x, y }) => direction === undefined || x !== -direction.x || y !== -direction.y);
    const choices = ahead.length > 0 ? ahead : options;
    if (choices.length > 1 && random() < this.#rules.focus) {
      const ways = maze.distances(this.#runner.x, this.#runner.y, (key) => this.#walls.has(key));
      const length = ({ x, y }: Direction): number => ways.get(maze.key(cleaner.x + x, cleaner.y + y)) ?? 999;
      cleaner.direction = [...choices].sort((a, b) => length(a) - length(b))[0];
    } else {
      cleaner.direction = choices[Math.floor(random() * choices.length)];
    }
  }

  #at({ x, y, direction, share }: Walker): { x: number; y: number } {
    return direction === undefined ? { x, y } : { x: x + direction.x * share, y: y + direction.y * share };
  }

  draw(raster: Raster): void {
    const maze = this.#maze;
    raster.clear('#060814');
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        const left = LEFT + x * CELL;
        const top = TOP + y * CELL;
        if (maze.isWall(x, y)) {
          raster.rect(left, top, CELL, CELL, '#101c48');
          // Jasna krawędź tylko od strony przejścia.
          if (!maze.isWall(x, y - 1) && y > 0) raster.rect(left, top, CELL, 2, INK.blue);
          if (!maze.isWall(x, y + 1) && y < maze.height - 1) raster.rect(left, top + CELL - 2, CELL, 2, INK.blue);
          if (x > 0 && !maze.isWall(x - 1, y)) raster.rect(left, top, 2, CELL, INK.blue);
          if (x < maze.width - 1 && !maze.isWall(x + 1, y)) raster.rect(left + CELL - 2, top, 2, CELL, INK.blue);
        }
      }
    }
    const isLit = Math.floor(this.#time * 5) % 2 === 0;
    for (const [key, size] of maze.data) {
      const left = LEFT + (key % 100) * CELL;
      const top = TOP + Math.floor(key / 100) * CELL;
      if (size === 'large') {
        raster.rect(left + 2, top + 2, 8, 8, isLit ? INK.green : '#2f8a4a');
        raster.rect(left + 4, top + 4, 4, 4, INK.white);
      } else {
        raster.rect(left + 5, top + 5, 3, 3, INK.cyan);
      }
    }
    for (const [key, left] of this.#walls) {
      const x = LEFT + (key % 100) * CELL;
      const y = TOP + Math.floor(key / 100) * CELL;
      if (left > 1.2 || isLit) {
        raster.rect(x, y, CELL, CELL, '#7a3a08');
        for (let row = 0; row < 3; row++) {
          raster.rect(x + 1, y + row * 4 + 1, CELL - 2, 2, INK.amber);
        }
      }
    }
    for (const cleaner of this.#cleaners) {
      const { x, y } = this.#at(cleaner);
      const tint = TINTS[cleaner.tint % TINTS.length] ?? INK.red;
      const ink: Palette = { t: tint, k: '#0a0a18', w: '#ffffff', s: '#1a1024', b: INK.grey };
      raster.sprite(CLEANER[Math.floor(this.#time * 8) % 2] ?? CLEANER[0], LEFT + x * CELL + 1, TOP + y * CELL + 1, ink);
    }
    if (this.#next !== 'retry' || isLit) {
      const { x, y } = this.#at(this.#runner);
      raster.sprite(CURSOR, LEFT + x * CELL, TOP + y * CELL, { c: '#0b2a4a', w: INK.white }, (this.#runner.direction?.x ?? 1) < 0);
    }
    raster.rect(0, 0, WIDTH, 16, INK.night);
    raster.text(String(this.score).padStart(6, '0'), 4, 4, INK.white);
    raster.text(String(maze.data.size), 78, 4, INK.cyan);
    raster.text(`${String(this.#level + 1)}-${String(MAZES.length)}`, 112, 4, INK.grey);
    for (let i = 0; i < WALL.most; i++) {
      raster.rect(152 + i * 10, 4, 7, 7, i < this.#stock ? INK.amber : INK.shade);
    }
    for (let i = 0; i < this.#lives; i++) {
      raster.rect(WIDTH - 10 - i * 9, 4, 6, 6, INK.white);
    }
  }
}

export const createCacheRunner: CreateGame = (options) => new CacheRunner(options);
