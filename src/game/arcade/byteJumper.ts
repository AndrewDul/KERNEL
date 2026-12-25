import { INK, STEP, type ArcadeGame, type CreateGame, type Difficulty, type GameOptions, type Outcome } from './arcadeGame.js';
import type { Pad } from './pad.js';
import { sprite, WIDTH, type Palette, type Raster } from './raster.js';

/** Bok pola planszy i liczba wierszy. Górne 16 pikseli zajmuje wynik. */
export const TILE = 16;
export const ROWS = 11;
const TOP = 16;

/**
 * Plansze. `#` ziemia, `=` półka, `^` uszkodzony sektor, `o` chip, `b` robak, `m` ruchoma platforma,
 * `S` start, `E` port wyjścia.
 */
export const LEVELS: readonly (readonly string[])[] = [
  [
    '................................................................',
    '................................................................',
    '................................................o...............',
    '...............................................===..............',
    '........................o.o.................o...................',
    '.......................====................===..................',
    '.........o....o....o...............o....o..........o......o.....',
    '........===.......===........===.......===................==....',
    '..S....o..................b....o..........b...o..........b....E.',
    '#############...######^^##########...#############...###########',
    '#############...##################...#############...###########',
  ],
  [
    '................................................................',
    '................................................................',
    '.....................oo.........................................',
    '.....................==.........................................',
    '..................o..........................o..................',
    '.................===...............o........===.................',
    '..........o............o...o......................o..o.....o....',
    '......==......==...........==.....m......==......==.......===...',
    '.S...o...........b.............b............b..............b..E.',
    '#########...##########...####^###......########^^###...#########',
    '#########...##########...########......#############...#########',
  ],
  [
    '................................................................',
    '................................................................',
    '.......................................o........................',
    '.......................................==.......................',
    '...............oo...................o...........................',
    '...............==..........o.......===...........o..............',
    '.........o........o...o................o....o............o......',
    '...o........==.......==...m.....==.........==...m........==.....',
    '.S............b....................b........b...............b.E.',
    '#####^##...######...####.......##^####...#####.......###^^######',
    '########...######...####.......#######...#####.......###########',
  ],
];

const SPEED = { run: 82, accelerate: 620, stop: 760, jump: -212, gravity: 560, cut: 0.45, fall: 260 } as const;
/** Chwila po zejściu z półki i przed lądowaniem, w której skok nadal się liczy. */
const FORGIVE = 0.09;
export const BODY = { width: 10, height: 14 } as const;

interface Rules {
  lives: number;
  /** Jaka część chipów otwiera port. */
  share: number;
  bug: number;
  time: number;
}

const RULES: Readonly<Record<Difficulty, Rules>> = {
  easy: { lives: 5, share: 0.5, bug: 22, time: 120 },
  normal: { lives: 3, share: 0.7, bug: 32, time: 95 },
  hard: { lives: 2, share: 1, bug: 44, time: 75 },
};

const HERO = sprite(
  '..cccccccc..', '.cwwwwwwwwc.', 'cwwwwwwwwwwc', 'cwkkwwwwkkwc', 'cwkkwwwwkkwc', 'cwwwwwwwwwwc', 'cwwwkkkkwwwc', 'cddddddddddc', '.cddpddpddc.', '..cccccccc..',
);
const LEGS = [
  sprite('..dd....dd..', '..dd....dd..', '..pp....pp..'),
  sprite('.dd......dd.', '.dd.......dd', 'pp........pp'),
  sprite('...dd..dd...', '....dddd....', '....pppp....'),
] as const;
const HERO_INK: Palette = { c: '#143a6a', w: '#7fe9ff', k: '#08203a', d: '#2f7fd8', p: INK.amber };
const CHIP = sprite('.a.a.a.', 'ggggggg', 'agyyyga', 'ggywygg', 'agyyyga', 'ggggggg', '.a.a.a.');
const CHIP_INK: Palette = { a: '#c9a24a', g: '#1f8a4a', y: '#9dff7a', w: '#ffffff' };
const BUG = [
  sprite('..r....r..', '...rrrr...', '.rrrrrrrr.', 'rrwkrrwkrr', 'rrrrrrrrrr', '.dddddddd.', 'd.d.dd.d.d'),
  sprite('.r......r.', '...rrrr...', '.rrrrrrrr.', 'rrwkrrwkrr', 'rrrrrrrrrr', '.dddddddd.', '.d.d..d.d.'),
] as const;
const BUG_INK: Palette = { r: INK.pink, w: '#ffffff', k: '#2a0618', d: '#7a1f52' };

interface Mover {
  x: number;
  y: number;
  home: number;
  direction: number;
}

/** Jedna plansza z fizyką. Osobno od punktów, więc testy sprawdzają, czy da się ją przejść. */
export class JumpWorld {
  readonly rows: readonly string[];
  readonly width: number;
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  isGrounded = false;
  facing = 1;
  readonly chips = new Set<number>();
  readonly bugs: Mover[] = [];
  readonly platforms: Mover[] = [];
  exit = { x: 0, y: 0 };
  #coyote = 0;
  #buffer = 0;
  #ride: Mover | undefined;

  /** `source` pomija czytanie planszy, bo kopia do prób potrzebuje tylko ruchu i platform. */
  constructor(rows: readonly string[], source?: JumpWorld) {
    this.rows = rows;
    this.width = (rows[0]?.length ?? 0) * TILE;
    if (source !== undefined) {
      const { x, y, vx, vy, isGrounded, exit } = source;
      Object.assign(this, { x, y, vx, vy, isGrounded, exit });
      this.#coyote = source.#coyote;
      this.#buffer = source.#buffer;
      this.platforms.push(...source.platforms.map((platform) => ({ ...platform })));
      return;
    }
    for (const [row, line] of rows.entries()) {
      for (const [column, sign] of Array.from(line).entries()) {
        const x = column * TILE;
        const y = row * TILE;
        if (sign === 'S') {
          this.x = x + 3;
          this.y = y + TILE - BODY.height;
        } else if (sign === 'E') {
          this.exit = { x, y };
        } else if (sign === 'o') {
          this.chips.add(row * 1000 + column);
        } else if (sign === 'b') {
          this.bugs.push({ x: x + 3, y: y + 9, home: x, direction: -1 });
        } else if (sign === 'm') {
          this.platforms.push({ x, y: y + 4, home: x, direction: 1 });
        }
      }
    }
  }

  /** Kopia stanu bohatera i platform, żeby sprawdzić ruch na próbę. */
  copy(): JumpWorld {
    return new JumpWorld(this.rows, this);
  }

  isSolid(x: number, y: number): boolean {
    const sign = this.rows[Math.floor(y / TILE)]?.[Math.floor(x / TILE)];
    return sign === '#' || sign === '=' || x < 0 || x >= this.width;
  }

  /** Ruch bohatera. Zwraca true w chwili odbicia. */
  move(direction: number, isJump: boolean, isJumpHeld: boolean, dt: number): boolean {
    this.#ride = undefined;
    for (const platform of this.platforms) {
      const before = platform.x;
      platform.x += platform.direction * 34 * dt;
      if (Math.abs(platform.x - platform.home - 2 * TILE) > 3 * TILE) {
        platform.direction = platform.x > platform.home ? -1 : 1;
      }
      const isOn =
        this.vy >= 0 &&
        this.x + BODY.width > before &&
        this.x < before + 2 * TILE &&
        Math.abs(this.y + BODY.height - platform.y) < 3;
      if (isOn) {
        this.x += platform.x - before;
        this.#ride = platform;
      }
    }
    if (direction !== 0) {
      this.facing = direction;
    }
    const wanted = direction * SPEED.run;
    const change = (direction === 0 ? SPEED.stop : SPEED.accelerate) * dt;
    this.vx += Math.max(-change, Math.min(change, wanted - this.vx));
    this.#coyote = this.isGrounded ? FORGIVE : this.#coyote - dt;
    this.#buffer = isJump ? FORGIVE : this.#buffer - dt;
    let hasJumped = false;
    if (this.#buffer > 0 && this.#coyote > 0) {
      this.vy = SPEED.jump;
      this.#buffer = 0;
      this.#coyote = 0;
      this.#ride = undefined;
      hasJumped = true;
    } else if (!isJumpHeld && this.vy < SPEED.jump * SPEED.cut) {
      // Krótkie wciśnięcie daje niski skok.
      this.vy = SPEED.jump * SPEED.cut;
    }
    this.vy = Math.min(SPEED.fall, this.vy + SPEED.gravity * dt);
    this.#slideX(this.vx * dt);
    this.#slideY(this.vy * dt);
    return hasJumped;
  }

  #slideX(distance: number): void {
    const next = this.x + distance;
    const edge = distance > 0 ? next + BODY.width : next;
    if ([1, BODY.height / 2, BODY.height - 1].some((down) => this.isSolid(edge, this.y + down))) {
      this.x =
        distance > 0
          ? Math.floor(edge / TILE) * TILE - BODY.width - 0.01
          : (Math.floor(edge / TILE) + 1) * TILE + 0.01;
      this.vx = 0;
    } else {
      this.x = next;
    }
  }

  #slideY(distance: number): void {
    const next = this.y + distance;
    const isDown = distance >= 0;
    const edge = isDown ? next + BODY.height : next;
    this.isGrounded = false;
    if ([1, BODY.width - 1].some((right) => this.isSolid(this.x + right, edge))) {
      this.y = isDown
        ? Math.floor(edge / TILE) * TILE - BODY.height
        : (Math.floor(edge / TILE) + 1) * TILE + 0.01;
      this.isGrounded = isDown;
      this.vy = 0;
      return;
    }
    for (const platform of this.platforms) {
      const feet = this.y + BODY.height;
      const isOver = this.x + BODY.width > platform.x && this.x < platform.x + 2 * TILE;
      if (isDown && isOver && feet <= platform.y + 2 && edge >= platform.y) {
        this.y = platform.y - BODY.height;
        this.vy = 0;
        this.isGrounded = true;
        return;
      }
    }
    this.y = this.#ride === undefined ? next : this.#ride.y - BODY.height;
    this.isGrounded = this.#ride !== undefined;
  }

  moveBugs(speed: number, dt: number): void {
    for (const bug of this.bugs) {
      const next = bug.x + bug.direction * speed * dt;
      const edge = bug.direction > 0 ? next + 10 : next;
      const isBlocked =
        this.isSolid(edge, bug.y) || !this.isSolid(edge, bug.y + 10) || Math.abs(next - bug.home) > 56;
      if (isBlocked) {
        bug.direction *= -1;
      } else {
        bug.x = next;
      }
    }
  }

  /** Zbiera chipy, których dotyka bohater. */
  collect(): number {
    let count = 0;
    for (const key of this.chips) {
      const x = (key % 1000) * TILE + 4;
      const y = Math.floor(key / 1000) * TILE + 4;
      if (x + 8 > this.x && x < this.x + BODY.width && y + 8 > this.y && y < this.y + BODY.height) {
        this.chips.delete(key);
        count++;
      }
    }
    return count;
  }

  get isHurt(): boolean {
    if (this.y > ROWS * TILE + 8) {
      return true;
    }
    const isSpiked = [2, BODY.width - 2].some((right) => {
      const y = this.y + BODY.height + 1;
      const sign = this.rows[Math.floor(y / TILE)]?.[Math.floor((this.x + right) / TILE)];
      return sign === '^' && y % TILE > 6;
    });
    return (
      isSpiked ||
      this.bugs.some(
        ({ x, y }) =>
          x + 9 > this.x + 1 && x + 1 < this.x + BODY.width - 1 && y + 7 > this.y + 1 && y < this.y + BODY.height,
      )
    );
  }

  get isAtExit(): boolean {
    const { x, y } = this.exit;
    return Math.abs(x + 8 - (this.x + BODY.width / 2)) < 9 && Math.abs(y + 8 - (this.y + BODY.height / 2)) < 12;
  }
}

/** Byte Jumper: mały bajt skacze po uszkodzonym dysku, zbiera chipy i ucieka przez port. */
class ByteJumper implements ArcadeGame {
  score = 0;
  outcome: Outcome = 'playing';
  readonly #options: GameOptions;
  readonly #rules: Rules;
  #level = 0;
  #world: JumpWorld;
  #lives: number;
  #total: number;
  #needed: number;
  #left: number;
  #time = 0;
  #camera = 0;
  /** Krótka przerwa po stracie życia albo przejściu planszy. */
  #pause = 0;
  #next: 'retry' | 'level' | undefined;
  #stride = 0;

  constructor(options: GameOptions) {
    this.#options = options;
    this.#rules = RULES[options.difficulty];
    this.#lives = this.#rules.lives;
    this.#world = new JumpWorld(LEVELS[0] ?? []);
    this.#total = this.#world.chips.size;
    this.#needed = Math.ceil(this.#total * this.#rules.share);
    this.#left = this.#rules.time;
  }

  #open(): void {
    this.#world = new JumpWorld(LEVELS[this.#level] ?? []);
    this.#total = this.#world.chips.size;
    this.#needed = Math.ceil(this.#total * this.#rules.share);
    this.#left = this.#rules.time;
    this.#camera = 0;
  }

  get #isOpen(): boolean {
    return this.#total - this.#world.chips.size >= this.#needed;
  }

  step(pad: Pad): void {
    this.#time += STEP;
    if (this.#pause > 0) {
      this.#pause -= STEP;
      if (this.#pause <= 0) {
        this.#resume();
      }
      return;
    }
    const world = this.#world;
    const { sound } = this.#options;
    this.#left = Math.max(0, this.#left - STEP);
    const isJump = pad.wasPressed('a') || pad.wasPressed('up');
    if (world.move(pad.x, isJump, pad.isHeld('a') || pad.isHeld('up'), STEP)) {
      sound('arcade.jump');
    }
    this.#stride += Math.abs(world.vx) * STEP;
    world.moveBugs(this.#rules.bug, STEP);
    const found = world.collect();
    if (found > 0) {
      this.score += found * 100;
      sound('arcade.pick');
    }
    if (world.isHurt || this.#left === 0) {
      this.#lives--;
      this.#next = 'retry';
      this.#pause = 0.9;
      sound('arcade.hit');
    } else if (world.isAtExit && this.#isOpen) {
      this.score += 500 + Math.floor(this.#left) * 10;
      this.#next = 'level';
      this.#pause = 1;
      sound('arcade.win');
    }
    const goal = Math.max(0, Math.min(world.width - WIDTH, world.x - WIDTH * 0.42 + world.facing * 18));
    this.#camera += (goal - this.#camera) * 0.12;
  }

  #resume(): void {
    if (this.#next === 'level') {
      this.#level++;
      if (this.#level >= LEVELS.length) {
        this.score += this.#lives * 1000;
        this.outcome = 'won';
        return;
      }
      this.#open();
    } else if (this.#lives <= 0) {
      this.outcome = 'lost';
    } else {
      // Zebrane chipy zostają, a bohater wraca na początek planszy.
      const { chips } = this.#world;
      this.#world = new JumpWorld(LEVELS[this.#level] ?? []);
      for (const key of this.#world.chips) {
        if (!chips.has(key)) {
          this.#world.chips.delete(key);
        }
      }
      this.#left = Math.max(this.#left, this.#rules.time / 2);
    }
    this.#next = undefined;
  }

  draw(raster: Raster): void {
    const world = this.#world;
    const camera = Math.round(this.#camera);
    raster.clear('#0a1030');
    // Dalekie ścieżki dysku przesuwają się wolniej niż plansza.
    for (let i = 0; i < 12; i++) {
      const x = ((i * 47 - camera * 0.3) % 300 + 300) % 300 - 30;
      const y = 28 + ((i * 37) % 120);
      raster.rect(x, y, 26, 1, '#182658');
      raster.rect(x + 26, y, 1, 14, '#182658');
      raster.rect(x + 25, y + 14, 3, 3, '#22387e');
    }
    for (const [row, line] of world.rows.entries()) {
      const first = Math.floor(camera / TILE);
      for (let column = first; column <= first + WIDTH / TILE; column++) {
        const sign = line[column];
        const x = column * TILE - camera;
        const y = TOP + row * TILE;
        if (sign === '#') {
          const isTop = world.rows[row - 1]?.[column] !== '#';
          raster.rect(x, y, TILE, TILE, '#1c3a6e');
          raster.rect(x + 1, y + 1, 6, 6, '#234a8a');
          raster.rect(x + 9, y + 9, 6, 6, '#234a8a');
          if (isTop) {
            raster.rect(x, y, TILE, 3, INK.cyan);
            raster.rect(x, y + 3, TILE, 1, '#1b8f9a');
          }
        } else if (sign === '=') {
          raster.rect(x, y, TILE, 6, '#6f8fd0');
          raster.rect(x, y, TILE, 2, '#c4dcff');
          raster.rect(x + 3, y + 6, 2, 3, '#c9a24a');
          raster.rect(x + 11, y + 6, 2, 3, '#c9a24a');
        } else if (sign === '^') {
          raster.rect(x, y + 10, TILE, 6, '#4a1530');
          for (let i = 0; i < 4; i++) {
            const tall = 5 + ((i + Math.floor(this.#time * 6)) % 2) * 2;
            raster.rect(x + i * 4 + 1, y + 10 - tall, 2, tall, INK.red);
          }
        }
      }
    }
    for (const { x, y } of world.platforms) {
      raster.rect(x - camera, TOP + y, 32, 6, INK.violet);
      raster.rect(x - camera, TOP + y, 32, 2, '#d9c8ff');
    }
    for (const key of world.chips) {
      const bob = Math.round(Math.sin(this.#time * 4 + key) * 1.4);
      raster.sprite(CHIP, (key % 1000) * TILE + 4 - camera, TOP + Math.floor(key / 1000) * TILE + 4 + bob, CHIP_INK);
    }
    this.#drawExit(raster, camera);
    for (const { x, y, direction } of world.bugs) {
      raster.sprite(BUG[Math.floor(this.#time * 6) % 2] ?? BUG[0], x - camera, TOP + y, BUG_INK, direction > 0);
    }
    if (this.#next !== 'retry' || Math.floor(this.#time * 12) % 2 === 0) {
      const x = world.x - 1 - camera;
      const y = TOP + world.y;
      const isRunning = world.isGrounded && Math.abs(world.vx) > 12;
      const legs = !world.isGrounded ? LEGS[1] : isRunning ? LEGS[Math.floor(this.#stride / 7) % 3] : LEGS[0];
      raster.sprite(HERO, x, y + 1, HERO_INK, world.facing < 0);
      raster.sprite(legs ?? LEGS[0], x, y + 11, HERO_INK, world.facing < 0);
    }
    raster.rect(0, 0, WIDTH, TOP - 1, INK.night);
    raster.text(String(this.score).padStart(6, '0'), 4, 4, INK.white);
    raster.sprite(CHIP, 70, 4, CHIP_INK);
    raster.text(`${String(this.#total - world.chips.size)}/${String(this.#needed)}`, 81, 4, this.#isOpen ? INK.green : INK.amber);
    raster.text(`${String(this.#level + 1)}-${String(LEVELS.length)}`, 132, 4, INK.grey);
    raster.text(String(Math.ceil(this.#left)), 172, 4, this.#left < 15 ? INK.red : INK.cyan);
    for (let i = 0; i < this.#lives; i++) {
      raster.rect(WIDTH - 10 - i * 9, 4, 6, 6, '#7fe9ff');
    }
  }

  #drawExit(raster: Raster, camera: number): void {
    const { x, y } = this.#world.exit;
    const left = x - camera;
    const top = TOP + y - 8;
    const isOpen = this.#isOpen;
    raster.rect(left - 2, top, 20, 24, '#3a4568');
    raster.rect(left, top + 2, 16, 22, isOpen ? '#0d5a4a' : '#3a1420');
    for (let i = 0; i < 4; i++) {
      const shift = isOpen ? (Math.floor(this.#time * 10) + i * 5) % 20 : i * 5;
      raster.rect(left + 2, top + 3 + shift, 12, 1, isOpen ? INK.green : INK.red);
    }
  }
}

export const createByteJumper: CreateGame = (options) => new ByteJumper(options);
