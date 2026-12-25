import { between } from '../random.js';
import { INK, STEP, type ArcadeGame, type CreateGame, type Difficulty, type GameOptions, type Outcome } from './arcadeGame.js';
import type { Pad } from './pad.js';
import { HEIGHT, sprite, WIDTH, type Palette, type Raster, type Sprite } from './raster.js';

interface Rules {
  lives: number;
  waves: number;
  /** Prędkość spadania w pikselach na sekundę i jej przyrost z każdą falą. */
  fall: number;
  growth: number;
  /** Liczba asteroid w pierwszej fali i odstęp między nimi w sekundach. */
  count: number;
  gap: number;
}

const RULES: Readonly<Record<Difficulty, Rules>> = {
  easy: { lives: 5, waves: 6, fall: 26, growth: 3, count: 7, gap: 1.25 },
  normal: { lives: 3, waves: 8, fall: 34, growth: 4, count: 9, gap: 1 },
  hard: { lives: 2, waves: 10, fall: 42, growth: 5, count: 11, gap: 0.8 },
};

const SHIP_Y = HEIGHT - 22;
const SHIP = { speed: 128, reload: 0.24, safe: 1.6 } as const;

const HULL = sprite('.....ww.....', '....wccw....', '....wccw....', '...wwccww...', '..wwwwwwww..', '..wbwwwwbw..', '.wwbwwwwbww.', 'wwwbwwwwbwww', 'ww.wwwwww.ww', 'r...wrrw...r');
const HULL_INK: Palette = { w: '#dfe9ff', c: INK.cyan, b: '#5a78c8', r: INK.pink };
const ROCKS: readonly Sprite[] = [
  sprite('....aaaaaa....', '..aabbbbbbaa..', '.abbbbccbbbba.', '.abbbccccbbba.', 'abbbbbccbbbbda', 'abbbbbbbbbbbda', 'abbccbbbbbbdda', 'abccccbbbbbdda', 'abbccbbbccbdda', '.abbbbbccccda.', '.addbbbbccdda.', '..addddddddd..', '....dddddd....'),
  sprite('..aaaa..', '.abbbba.', 'abbccbda', 'abccbbda', 'abbbbdda', '.addddd.', '..dddd..'),
];
const ROCK_INKS: readonly Palette[] = [
  { a: '#c9a184', b: '#9a7258', c: '#6a4a3a', d: '#4a332a' },
  { a: '#a9b8d8', b: '#74829f', c: '#4c566e', d: '#333b4e' },
];
const CELL_SPRITE = sprite('.gggg.', 'gwwwwg', 'gwgwgw', 'gwwwwg', '.gggg.');

interface Rock {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: 0 | 1;
  life: number;
  ink: number;
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  left: number;
  colour: string;
}

/** Cosmic Ship: statek na dole ekranu rozbija nadlatujące asteroidy, fala za falą. */
class CosmicShip implements ArcadeGame {
  score = 0;
  outcome: Outcome = 'playing';
  readonly #options: GameOptions;
  readonly #rules: Rules;
  #x = WIDTH / 2;
  #lives: number;
  #wave = 0;
  #toCome = 0;
  #untilRock = 0;
  #rest = 1.6;
  #reload = 0;
  #safe = 0;
  /** Sekundy potrójnego strzału z zebranego ogniwa. */
  #triple = 0;
  #time = 0;
  #over = 0;
  #rocks: Rock[] = [];
  #shots: { x: number; y: number; vx: number }[] = [];
  #bits: Bit[] = [];
  #cells: { x: number; y: number }[] = [];
  readonly #stars: { x: number; y: number; speed: number }[];

  constructor(options: GameOptions) {
    this.#options = options;
    this.#rules = RULES[options.difficulty];
    this.#lives = this.#rules.lives;
    this.#stars = Array.from({ length: 46 }, (_, i) => ({
      x: (i * 73) % WIDTH,
      y: (i * 131) % HEIGHT,
      speed: 6 + (i % 4) * 9,
    }));
  }

  step(pad: Pad): void {
    this.#time += STEP;
    for (const star of this.#stars) {
      star.y = (star.y + star.speed * STEP) % HEIGHT;
    }
    this.#moveBits();
    if (this.#over > 0) {
      this.#over -= STEP;
      if (this.#over <= 0) {
        this.outcome = this.#lives <= 0 ? 'lost' : 'won';
      }
      return;
    }
    this.#safe = Math.max(0, this.#safe - STEP);
    this.#triple = Math.max(0, this.#triple - STEP);
    this.#reload -= STEP;
    this.#x = Math.max(8, Math.min(WIDTH - 8, this.#x + pad.x * SHIP.speed * STEP));
    if ((pad.isHeld('a') || pad.wasPressed('a')) && this.#reload <= 0) {
      this.#reload = SHIP.reload;
      this.#shots.push({ x: this.#x, y: SHIP_Y - 2, vx: 0 });
      if (this.#triple > 0) {
        this.#shots.push({ x: this.#x - 4, y: SHIP_Y + 2, vx: -34 }, { x: this.#x + 4, y: SHIP_Y + 2, vx: 34 });
      }
      this.#options.sound('arcade.shot');
    }
    this.#spawn();
    this.#moveRocks();
    this.#moveShots();
    this.#moveCells();
  }

  #spawn(): void {
    const { count, gap, waves } = this.#rules;
    const { random, sound } = this.#options;
    if (this.#toCome === 0) {
      if (this.#rocks.length > 0) {
        return;
      }
      if (this.#wave >= waves) {
        this.score += this.#lives * 500;
        this.#over = 1.2;
        sound('arcade.win');
        return;
      }
      this.#rest -= STEP;
      if (this.#rest <= 0) {
        this.#wave++;
        this.#toCome = count + this.#wave * 2;
        this.#untilRock = 0;
        this.#rest = 1.8;
        this.score += this.#wave > 1 ? 200 : 0;
      }
      return;
    }
    this.#untilRock -= STEP;
    if (this.#untilRock <= 0) {
      this.#toCome--;
      this.#untilRock = Math.max(0.28, gap - this.#wave * 0.06) * between(random, [0.7, 1.3]);
      const isLarge = random() < 0.45;
      this.#rocks.push({
        x: between(random, [12, WIDTH - 12]),
        y: -10,
        vx: between(random, [-14, 14]),
        vy: this.#speed * between(random, [0.8, 1.25]) * (isLarge ? 0.8 : 1),
        size: isLarge ? 0 : 1,
        life: isLarge ? 2 : 1,
        ink: Math.floor(random() * ROCK_INKS.length),
      });
    }
  }

  get #speed(): number {
    return this.#rules.fall + this.#rules.growth * this.#wave;
  }

  #moveRocks(): void {
    this.#rocks = this.#rocks.filter((rock) => {
      rock.x += rock.vx * STEP;
      rock.y += rock.vy * STEP;
      if (rock.x < 6 || rock.x > WIDTH - 6) {
        rock.vx *= -1;
      }
      const radius = rock.size === 0 ? 7 : 4;
      const isHit =
        this.#safe === 0 && Math.abs(rock.x - this.#x) < radius + 4 && Math.abs(rock.y - SHIP_Y - 5) < radius + 4;
      if (isHit) {
        this.#hurt();
        this.#burst(rock.x, rock.y, INK.amber, 10);
        return false;
      }
      if (rock.y > HEIGHT + 8) {
        // Przepuszczona asteroida nie zabiera życia, tylko punkty za nią przepadają.
        this.score = Math.max(0, this.score - 10);
        return false;
      }
      return true;
    });
  }

  #hurt(): void {
    this.#lives--;
    this.#safe = SHIP.safe;
    this.#triple = 0;
    this.#burst(this.#x, SHIP_Y + 4, INK.cyan, 16);
    this.#options.sound('arcade.hit');
    if (this.#lives <= 0) {
      this.#over = 1.2;
    }
  }

  #moveShots(): void {
    const { random, sound } = this.#options;
    const born: Rock[] = [];
    this.#shots = this.#shots.filter((shot) => {
      shot.y -= 230 * STEP;
      shot.x += shot.vx * STEP;
      const rock = this.#rocks.find(({ x, y, size }) => {
        const radius = size === 0 ? 8 : 5;
        return Math.abs(x - shot.x) < radius && Math.abs(y - shot.y) < radius;
      });
      if (rock === undefined) {
        return shot.y > 14;
      }
      rock.life--;
      this.#burst(shot.x, shot.y, INK.white, 3);
      if (rock.life <= 0) {
        this.#rocks = this.#rocks.filter((other) => other !== rock);
        this.score += rock.size === 0 ? 50 : 30;
        this.#burst(rock.x, rock.y, ROCK_INKS[rock.ink]?.['a'] ?? INK.grey, rock.size === 0 ? 12 : 7);
        sound('arcade.pick');
        if (rock.size === 0) {
          // Duża asteroida rozpada się na dwie małe.
          for (const side of [-1, 1]) {
            born.push({ x: rock.x + side * 5, y: rock.y, vx: side * between(random, [14, 30]), vy: rock.vy * 1.15, size: 1, life: 1, ink: rock.ink });
          }
          if (random() < 0.16) {
            this.#cells.push({ x: rock.x, y: rock.y });
          }
        }
      }
      return false;
    });
    this.#rocks.push(...born);
  }

  #moveCells(): void {
    this.#cells = this.#cells.filter((cell) => {
      cell.y += 40 * STEP;
      if (Math.abs(cell.x - this.#x) < 10 && Math.abs(cell.y - SHIP_Y - 4) < 9) {
        this.#triple = 8;
        this.score += 100;
        this.#options.sound('arcade.pick');
        return false;
      }
      return cell.y < HEIGHT + 6;
    });
  }

  #burst(x: number, y: number, colour: string, count: number): void {
    const { random } = this.#options;
    for (let i = 0; i < count; i++) {
      const angle = random() * 2 * Math.PI;
      const speed = between(random, [14, 60]);
      this.#bits.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, left: between(random, [0.2, 0.6]), colour });
    }
  }

  #moveBits(): void {
    this.#bits = this.#bits.filter((bit) => {
      bit.x += bit.vx * STEP;
      bit.y += bit.vy * STEP;
      bit.left -= STEP;
      return bit.left > 0;
    });
  }

  draw(raster: Raster): void {
    raster.clear('#05060f');
    raster.rect(0, 120, WIDTH, 72, '#0a0d24');
    raster.rect(0, 160, WIDTH, 32, '#10143a');
    for (const { x, y, speed } of this.#stars) {
      raster.rect(x, y, 1, speed > 24 ? 2 : 1, speed > 24 ? INK.white : '#5a688c');
    }
    for (const { x, y } of this.#cells) {
      raster.sprite(CELL_SPRITE, x - 3, y - 2, { g: INK.green, w: Math.floor(this.#time * 8) % 2 === 0 ? INK.white : INK.amber });
    }
    for (const { x, y, size, ink } of this.#rocks) {
      const shape = ROCKS[size];
      const palette = ROCK_INKS[ink];
      if (shape !== undefined && palette !== undefined) {
        raster.sprite(shape, x - shape.width / 2, y - shape.height / 2, palette, Math.floor(y / 26) % 2 === 1);
      }
    }
    for (const { x, y } of this.#shots) {
      raster.rect(x - 1, y - 3, 2, 6, INK.cyan);
      raster.rect(x - 1, y - 4, 2, 2, INK.white);
    }
    for (const { x, y, colour } of this.#bits) {
      raster.rect(x, y, 2, 2, colour);
    }
    const isShown = this.#lives > 0 && (this.#safe === 0 || Math.floor(this.#time * 14) % 2 === 0);
    if (isShown) {
      raster.sprite(HULL, this.#x - 6, SHIP_Y, HULL_INK);
      const flame = 3 + (Math.floor(this.#time * 16) % 3) * 2;
      raster.rect(this.#x - 2, SHIP_Y + 10, 4, flame, INK.amber);
      raster.rect(this.#x - 1, SHIP_Y + 10, 2, flame - 2, INK.white);
    }
    raster.rect(0, 0, WIDTH, 14, INK.night);
    raster.text(String(this.score).padStart(6, '0'), 4, 4, INK.white);
    raster.text(`${String(Math.max(1, this.#wave))}-${String(this.#rules.waves)}`, 112, 4, INK.grey);
    if (this.#triple > 0) {
      raster.rect(152, 6, this.#triple * 5, 4, INK.green);
    }
    for (let i = 0; i < this.#lives; i++) {
      raster.rect(WIDTH - 10 - i * 9, 4, 6, 6, INK.cyan);
    }
    if (this.#toCome === 0 && this.#rocks.length === 0 && this.#wave < this.#rules.waves && this.#over <= 0) {
      const next = `${String(this.#wave + 1)}-${String(this.#rules.waves)}`;
      raster.centred(next, WIDTH / 2, 80, INK.amber, 3);
    }
  }
}

export const createCosmicShip: CreateGame = (options) => new CosmicShip(options);
