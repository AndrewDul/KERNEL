import { Creature, isBetween, toward, turnToward, type Surroundings } from './creature.js';
import { Bird } from './poultry.js';
import type { Skeleton } from './skeleton.js';

export type Flower = readonly [number, number, number];

/** Motyl: leci niespokojnym łukiem od kwiatu do kwiatu, siada i powoli składa skrzydła. */
export class Butterfly extends Creature {
  readonly #flowers: readonly Flower[];
  readonly #seed: number;
  #at: number;
  #left: number;
  #from: Flower;
  #share = 1;
  #long = 1;
  #open = 0;

  constructor(skeleton: Skeleton, flowers: readonly Flower[], seed: number) {
    super(skeleton);
    this.#flowers = flowers;
    this.#seed = seed;
    this.#at = Math.floor(seed * flowers.length) % flowers.length;
    this.#from = flowers[this.#at] ?? [0, 0, 0];
    this.#left = seed * 5;
    [this.x, this.y, this.z] = this.#from;
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 7, 19.5);
  }

  update(dt: number, around: Surroundings): void {
    const { time, random } = around;
    const goal = this.#flowers[this.#at] ?? this.#from;
    this.#left -= dt;
    if (this.#share >= 1) {
      this.mood = 'siedzi';
      [this.x, this.y, this.z] = goal;
      this.y += 0.02;
      this.speed = 0;
      this.#open = toward(this.#open, 0.55 + 0.75 * Math.sin(time * 1.5 + this.#seed * 9), 5, dt);
      this.pitch = toward(this.pitch, -0.12, 4, dt);
      this.roll = toward(this.roll, 0, 6, dt);
      if (this.#left < 0 || this.distanceTo(around.pix) < 1.5) {
        this.#from = [this.x, this.y, this.z];
        this.#next(random);
        const next = this.#flowers[this.#at] ?? goal;
        this.#long = 1.4 + Math.hypot(next[0] - this.x, next[2] - this.z) / 1.5;
        this.#share = 0;
      }
    } else {
      this.mood = 'leci';
      this.#share = Math.min(1, this.#share + dt / this.#long);
      const s = this.#share;
      const part = s * s * (3 - 2 * s);
      const [ax, ay, az] = this.#from;
      const [bx, by, bz] = goal;
      // Trzepotanie znosi go na boki, a pośrodku lotu wznosi się nad trawę.
      const wide = Math.sin(Math.PI * s);
      const side = Math.sin(time * 2.7 + this.#seed * 20) * 0.45 * wide;
      const length = Math.hypot(bx - ax, bz - az) || 1;
      const x = ax + (bx - ax) * part + ((bz - az) / length) * side;
      const z = az + (bz - az) * part - ((bx - ax) / length) * side;
      const y = ay + (by - ay) * part + wide * (0.75 + 0.35 * Math.sin(time * 1.9 + this.#seed * 7)) + Math.sin(time * 9 + this.#seed * 30) * 0.05 * wide;
      if (dt > 0) {
        this.speed = Math.hypot(x - this.x, z - this.z) / dt;
        if (this.speed > 0.1) {
          this.yaw = turnToward(this.yaw, Math.atan2(x - this.x, z - this.z), dt * 7);
        }
      }
      Object.assign(this, { x, z, y: Math.max(y, around.floor(x, z) + 0.12) });
      this.#open = Math.sin(time * 21 + this.#seed * 40) * 0.95 + 0.25;
      this.pitch = -0.3;
      this.roll = Math.sin(time * 2.7 + this.#seed * 20) * 0.35 * wide;
      if (s >= 1) {
        this.#left = 2.5 + random() * 5;
      }
    }
    this.part('skrzydlo_L').z = this.#open;
    this.part('skrzydlo_P').z = -this.#open;
  }

  /** Następny kwiat niedaleko, żeby lot nie przecinał całej łąki. */
  #next(random: () => number): void {
    let best = this.#at;
    let cost = Infinity;
    for (let tries = 0; tries < 5; tries++) {
      const k = Math.floor(random() * this.#flowers.length);
      const [x, , z] = this.#flowers[k] ?? [0, 0, 0];
      const far = Math.hypot(x - this.x, z - this.z);
      if (k !== this.#at && far > 0.8 && far < cost) {
        best = k;
        cost = far;
      }
    }
    this.#at = best;
  }
}

/** Ul: wylot, pas startowy przed nim i kierunek, w którym stoi. */
export interface Hive {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** Pszczoła: kwiat, krótki zawis, powrót prosto do wylotu ula i chwila w środku. */
export class Bee extends Creature {
  readonly #hive: Hive;
  readonly #flowers: readonly Flower[];
  readonly #seed: number;
  #path: [number, number, number][] = [];
  #leg = 0;
  #share = 0;
  #left: number;

  constructor(skeleton: Skeleton, hive: Hive, flowers: readonly Flower[], seed: number) {
    super(skeleton);
    this.#hive = hive;
    this.#flowers = flowers;
    this.#seed = seed;
    this.#left = seed * 9;
    this.mood = 'w ulu';
    Object.assign(this, this.#hive);
  }

  /** W ulu pszczoły nie widać. */
  get isInside(): boolean {
    return this.mood === 'w ulu';
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 6.5, 19.8);
  }

  /** Droga prowadzi zawsze przez punkt przed wylotem, więc nie przecina ścian ani płotu. */
  #plan(random: () => number): void {
    const { x, y, z, yaw } = this.#hive;
    const front = (far: number, up: number, side = 0): [number, number, number] => [x + Math.sin(yaw) * far + Math.cos(yaw) * side, y + up, z + Math.cos(yaw) * far - Math.sin(yaw) * side];
    const path: [number, number, number][] = [front(0, 0), front(0.35, 0.05), front(0.9, 1.25, (this.#seed - 0.5) * 0.8)];
    let last: Flower | undefined;
    for (let k = 0; k < 3; k++) {
      const flower = this.#flowers[Math.floor(random() * this.#flowers.length)];
      if (flower !== undefined && flower !== last) {
        path.push([flower[0], flower[1] + 0.32, flower[2]], [flower[0], flower[1] + 0.05, flower[2]], [flower[0], flower[1] + 0.35, flower[2]]);
        last = flower;
      }
    }
    path.push(front(1.1, 1.2, (this.#seed - 0.5) * -0.6), front(0.4, 0.06), front(0, 0));
    this.#path = path;
    this.#leg = 0;
    this.#share = 0;
  }

  update(dt: number, around: Surroundings): void {
    const { time, random } = around;
    this.#left -= dt;
    if (this.mood === 'w ulu') {
      Object.assign(this, { x: this.#hive.x, y: this.#hive.y, z: this.#hive.z });
      if (this.#left < 0) {
        this.#plan(random);
        this.mood = 'leci';
      }
      return;
    }
    const a = this.#path[this.#leg];
    const b = this.#path[this.#leg + 1];
    if (a === undefined || b === undefined) {
      this.mood = 'w ulu';
      this.#left = 2 + random() * 6;
      return;
    }
    const far = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const isOnFlower = this.#leg > 2 && this.#leg < this.#path.length - 4 && (this.#leg - 3) % 3 === 1;
    if (isOnFlower && this.#share === 0 && this.mood !== 'zbiera') {
      this.mood = 'zbiera';
      this.#left = 1.4 + random() * 1.6;
    }
    if (this.mood === 'zbiera' && this.#left < 0) {
      this.mood = 'leci';
      this.#share = 1e-3;
    }
    if (this.mood === 'leci') {
      this.#share += (dt * Math.min(2.6, 0.7 + far * 0.7)) / Math.max(0.05, far);
    }
    const s = Math.min(1, this.#share);
    const part = s * s * (3 - 2 * s);
    const isHovering = this.mood === 'leci' ? 1 : 0.15;
    const wide = Math.min(1, far) * Math.sin(Math.PI * s);
    this.x = a[0] + (b[0] - a[0]) * part + Math.sin(time * 6 + this.#seed * 30) * 0.05 * wide;
    this.y = a[1] + (b[1] - a[1]) * part + Math.sin(time * 8 + this.#seed * 17) * 0.03 * isHovering * wide + Math.sin(Math.PI * s) * Math.min(0.5, far * 0.06);
    this.z = a[2] + (b[2] - a[2]) * part + Math.cos(time * 7 + this.#seed * 23) * 0.05 * wide;
    if (Math.hypot(b[0] - a[0], b[2] - a[2]) > 0.1) {
      this.yaw = turnToward(this.yaw, Math.atan2(b[0] - a[0], b[2] - a[2]), dt * 9);
    }
    this.pitch = this.mood === 'zbiera' ? 0.35 : 0.1;
    const beat = this.mood === 'zbiera' ? 0.35 : Math.sin(time * 90 + this.#seed * 50) * 0.8 + 0.2;
    this.part('skrzydlo_L').z = beat;
    this.part('skrzydlo_P').z = -beat;
    if (this.#share >= 1) {
      this.#share = 0;
      this.#leg += 1;
    }
  }
}

/** Świetlik: powolny dryf nad trawą i miękkie impulsy światła, u każdego w innej chwili. */
export class Firefly extends Creature {
  readonly #home: { x: number; z: number; r: number };
  readonly #seed: number;

  constructor(skeleton: Skeleton, home: { x: number; z: number; r: number }, seed: number) {
    super(skeleton);
    this.#home = home;
    this.#seed = seed;
  }

  override isActive({ night }: Surroundings): boolean {
    return night > 0.45;
  }

  update(dt: number, around: Surroundings): void {
    const t = around.time * 0.16 + this.#seed * 100;
    const { x, z, r } = this.#home;
    const nx = x + (Math.sin(t) * 0.6 + Math.sin(t * 2.3 + 1) * 0.4) * r;
    const nz = z + (Math.cos(t * 0.83 + 2) * 0.6 + Math.sin(t * 1.9) * 0.4) * r;
    if (Math.hypot(nx - this.x, nz - this.z) > 0.001) {
      this.yaw = turnToward(this.yaw, Math.atan2(nx - this.x, nz - this.z), dt * 3);
    }
    this.x = nx;
    this.z = nz;
    this.y = Math.max(around.floor(nx, nz), around.water) + 0.75 + Math.sin(t * 3.1) * 0.35 + Math.sin(around.time * 1.3 + this.#seed * 40) * 0.08;
    // Impuls trwa około sekundy i powtarza się co cztery do siedmiu sekund.
    const cycle = 4 + this.#seed * 3;
    const phase = (around.time + this.#seed * 37) % cycle;
    const glow = phase < 2.2 ? Math.sin((phase / 2.2) * Math.PI) ** 2 : 0;
    this.part('swiatlo').size = 0.4 + 2.6 * glow;
    this.mood = glow > 0.1 ? 'świeci' : 'ciemny';
  }
}

export interface Loop {
  x: number;
  z: number;
  /** Półosie ósemki i wysokość nad ziemią. */
  rx: number;
  rz: number;
  high: number;
}

/** Jaskółka: szerokie ósemki nad polem, przechył w zakrętach, kilka uderzeń skrzydeł i ślizg. */
export class Swallow extends Bird {
  protected readonly step = { length: 0.1, lift: 0 };
  readonly #loop: Loop;
  readonly #seed: number;
  #along: number;
  #bank = 0;

  constructor(skeleton: Skeleton, loop: Loop, seed: number) {
    super(skeleton);
    this.#loop = loop;
    this.#seed = seed;
    this.#along = seed * 2 * Math.PI;
    this.fold = 0;
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 5, 20.6);
  }

  /** Miejsce na trasie. Każda jaskółka ma trochę inną ósemkę i wysokość. */
  static at({ x, z, rx, rz, high }: Loop, along: number, seed: number): [number, number, number] {
    const wide = 0.82 + 0.3 * seed;
    return [x + Math.sin(along) * rx * wide, high + Math.sin(along * 1.7 + seed * 9) * 1.3 + seed * 1.2, z + Math.sin(along * 2 + seed) * rz * wide];
  }

  update(dt: number, around: Surroundings): void {
    const loop = this.#loop;
    const ground = around.floor(loop.x, loop.z);
    const [x, y, z] = Swallow.at(loop, this.#along, this.#seed);
    const [px, , pz] = Swallow.at(loop, this.#along + 0.01, this.#seed);
    const slope = Math.max(0.5, Math.hypot(px - x, pz - z) / 0.01);
    // Prędkość wzdłuż toru jest stała, więc na zakrętach ósemki nie zwalnia skokiem.
    this.speed = 7.2;
    this.#along += (this.speed / slope) * dt;
    const [nx, ny, nz] = Swallow.at(loop, this.#along + 0.02, this.#seed);
    const yaw = Math.atan2(nx - x, nz - z);
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw = yaw;
    this.#bank = toward(this.#bank, dt > 0 ? Math.max(-1.05, Math.min(1.05, (-turn / dt) * 0.42)) : 0, 6, dt);
    this.roll = this.#bank;
    this.pitch = -Math.atan2(ny - y, Math.hypot(nx - x, nz - z)) * 0.8;
    Object.assign(this, { x, y: y + ground, z });
    const beat = around.time * 1.1 + this.#seed * 5;
    const isGliding = Math.sin(beat) > 0.15;
    this.mood = isGliding ? 'szybuje' : 'macha';
    this.flap = toward(this.flap, isGliding ? 0.16 : Math.sin(around.time * 34 + this.#seed * 9) * 0.85, isGliding ? 8 : 60, dt);
    this.fold = isGliding ? 0.12 : 0;
    this.part('ogon').y = -turn * 3;
    this.wings();
  }
}

export interface Nest {
  x: number;
  y: number;
  z: number;
  /** Miejsca na łące, na których bocian ląduje po gałązkę. */
  meadows: readonly (readonly [number, number])[];
}

type Flight = { time: number; long: number; path: readonly [number, number, number][]; then: 'łąka' | 'gniazdo' };

/** Bocian: gniazdo na słupie, szybowanie kręgami, lądowanie na łące i powrót z gałązką w dziobie. */
export class Stork extends Bird {
  protected readonly step = { length: 0.75, lift: 0.16 };
  readonly #nest: Nest;
  #left = 9;
  #flight: Flight | undefined;
  #steps = 0;
  /** Gałązka: 1 trzymana w dziobie. */
  carries = 0;
  #place = 0;
  #meadow: readonly [number, number] = [0, 0];

  constructor(skeleton: Skeleton, nest: Nest) {
    super(skeleton);
    this.#nest = nest;
    Object.assign(this, { x: nest.x, y: nest.y, z: nest.z, yaw: 0.8 });
    this.mood = 'w gnieździe';
  }

  update(dt: number, around: Surroundings): void {
    if (this.#flight !== undefined) {
      this.#fly(dt, around);
      return;
    }
    this.#left -= dt;
    this.fold = toward(this.fold, 1, 2.6, dt);
    this.flap = toward(this.flap, 0, 4, dt);
    this.pitch = toward(this.pitch, 0, 5, dt);
    this.roll = toward(this.roll, 0, 5, dt);
    const isNight = !isBetween(around.hour, 5.5, 19.5);
    let neck = 0;
    let nod = 0;
    let lift = 0;
    if (this.mood === 'odkłada gałązkę') {
      // Pochyla się, wsuwa gałązkę w wieniec i dociska ją dwa razy.
      this.#place += dt;
      const share = Math.min(1, this.#place / 3);
      neck = 1.55 * Math.sin(Math.PI * Math.min(1, share * 1.15));
      nod = 0.3 + 0.14 * Math.sin(share * 26);
      if (share > 0.55) {
        this.carries = 0;
      }
      if (share >= 1) {
        this.mood = 'w gnieździe';
        this.#left = 12 + around.random() * 14;
      }
    } else if (this.mood === 'w gnieździe') {
      if (isNight) {
        // Śpi na jednej nodze.
        lift = 1;
        neck = 0.55;
        nod = 0.9;
      } else {
        nod = Math.sin(around.time * 0.6) * 0.15;
        this.part('szyja').y = Math.sin(around.time * 0.43) * 0.7;
        if (this.#left < 0) {
          this.#meadow = this.#nest.meadows[Math.floor(around.random() * this.#nest.meadows.length)] ?? [this.x, this.z];
          this.#start('łąka', around);
          return;
        }
      }
      Object.assign(this, { x: this.#nest.x, y: this.#nest.y, z: this.#nest.z });
    } else {
      this.#roam(dt, around);
      if (this.mood === 'szuka gałązki') {
        this.#place += dt;
        neck = 1.75 * Math.sin(Math.PI * Math.min(1, this.#place / 1.8));
        nod = 0.35;
        if (this.#place > 0.95) {
          this.carries = 1;
        }
        if (this.#place > 1.9) {
          this.#start('gniazdo', around);
          return;
        }
      }
      if (this.distanceTo(around.pix) < 4 || isNight) {
        this.#start('gniazdo', around);
        return;
      }
    }
    if (this.mood !== 'w gnieździe' || isNight) {
      this.part('szyja').y = toward(this.part('szyja').y, 0, 3, dt);
    }
    this.neck = toward(this.neck, neck, 4, dt);
    this.nod = toward(this.nod, nod, 4, dt);
    this.lean = this.neck * 0.32;
    this.walkPose(dt);
    if (lift > 0) {
      this.legs[0]?.reach(this.pose, 0.34, 0.1, 0.8, this.lean);
    }
    this.wings();
    this.part('galazka').size = this.carries;
  }

  /** Kilka dostojnych kroków po łące przed schyleniem się po gałązkę. */
  #roam(dt: number, around: Surroundings): void {
    if (this.mood !== 'kroczy') {
      this.speed = toward(this.speed, 0, 6, dt);
      return;
    }
    this.speed = toward(this.speed, 0.55, 2, dt);
    const yaw = this.yaw + Math.sin(around.time * 0.5) * 0.3 * dt;
    const x = this.x + Math.sin(yaw) * this.speed * dt;
    const z = this.z + Math.cos(yaw) * this.speed * dt;
    if (around.clearance(x, z) > 0.7 && around.floor(x, z) > around.water + 0.1) {
      Object.assign(this, { x, z, yaw });
    } else {
      this.yaw += dt * 1.6;
    }
    this.y = around.floor(this.x, this.z);
    this.#steps -= dt;
    if (this.#steps < 0) {
      this.mood = 'szuka gałązki';
      this.#place = 0;
    }
  }

  /** Trasa: wzlot, dwa szerokie kręgi szybowania i długie podejście pod wiatr. */
  #start(then: Flight['then'], around: Surroundings): void {
    const nest = this.#nest;
    const [mx, mz] = this.#meadow;
    const goal: [number, number, number] = then === 'łąka' ? [mx, around.floor(mx, mz), mz] : [nest.x, nest.y, nest.z];
    const path: [number, number, number][] = [[this.x, this.y, this.z]];
    const middle = [(this.x + goal[0]) / 2, (this.z + goal[2]) / 2] as const;
    const radius = Math.max(7, Math.hypot(goal[0] - this.x, goal[2] - this.z) * 0.6);
    const first = Math.atan2(this.x - middle[0], this.z - middle[1]);
    const turns = 1.5;
    const high = Math.max(this.y, goal[1]) + 6.5;
    const n = 14;
    for (let k = 1; k < n; k++) {
      const share = k / n;
      const angle = first + share * turns * 2 * Math.PI;
      const wide = radius * (0.65 + 0.5 * Math.sin(Math.PI * share));
      path.push([middle[0] + Math.sin(angle) * wide, this.y + (high - this.y) * Math.min(1, share * 2.4) + (share > 0.62 ? ((goal[1] + 2.2 - high) * (share - 0.62)) / 0.38 : 0), middle[1] + Math.cos(angle) * wide]);
    }
    path.push(goal);
    let length = 0;
    path.forEach((point, index) => {
      const before = path[index - 1];
      length += before === undefined ? 0 : Math.hypot(point[0] - before[0], point[1] - before[1], point[2] - before[2]);
    });
    this.#flight = { time: 0, long: length / 6.2 + 1.6, path, then };
    this.mood = then === 'łąka' ? 'leci na łąkę' : 'wraca do gniazda';
  }

  #fly(dt: number, around: Surroundings): void {
    const flight = this.#flight;
    if (flight === undefined) {
      return;
    }
    flight.time += dt;
    const share = Math.min(1, flight.time / flight.long);
    // Rozbieg i wyhamowanie są łagodne, a środek lotu ma stałą prędkość.
    const part = share < 0.12 ? (share * share) / 0.24 : share > 0.86 ? 1 - ((1 - share) * (1 - share)) / 0.28 : share - 0.06;
    const along = Math.min(1, part / (share > 0.86 ? 1 : 0.93)) * (flight.path.length - 1);
    const at = curve(flight.path, along);
    const next = curve(flight.path, Math.min(flight.path.length - 1, along + 0.12));
    const flat = Math.hypot(next[0] - at[0], next[2] - at[2]);
    const landing = Math.max(0, (share - 0.86) / 0.14);
    const takeoff = Math.max(0, 1 - share / 0.1);
    const yaw = flat > 0.02 ? Math.atan2(next[0] - at[0], next[2] - at[2]) : this.yaw;
    const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
    this.yaw += turn * Math.min(1, dt * 4);
    this.roll = toward(this.roll, Math.max(-0.5, Math.min(0.5, -turn * 1.6)) * (1 - landing), 3, dt);
    this.pitch = toward(this.pitch, landing > 0 ? -0.55 * Math.sin(Math.PI * Math.min(1, landing * 1.2)) : -0.25 * takeoff, 5, dt);
    [this.x, this.y, this.z] = at;
    this.speed = 0;
    this.fold = toward(this.fold, landing > 0.93 ? 0.4 : 0, 5, dt);
    const isBeating = takeoff > 0 || landing > 0.25 || Math.sin(share * 22) > 0.55;
    this.flap = toward(this.flap, isBeating ? Math.sin(around.time * 9.5) * 0.62 + 0.1 : 0.13, isBeating ? 14 : 3, dt);
    this.lean = toward(this.lean, 0, 5, dt);
    // Szyja wyciągnięta w locie, nogi ciągną się z tyłu, a przed lądowaniem wychodzą w przód.
    this.neck = toward(this.neck, 0.95 * (1 - landing) * (1 - takeoff), 4, dt);
    this.nod = toward(this.nod, -0.5 * (1 - landing) * (1 - takeoff), 4, dt);
    this.walkPose(0);
    const tuck = (1 - landing) * (1 - takeoff);
    for (const leg of this.legs) {
      leg.reach(this.pose, 0.4 * tuck + 0.08 * landing * (1 - landing) * 4, -0.62 * tuck + 0.28 * Math.sin(Math.PI * landing), 1.25 * tuck, 0);
    }
    this.wings();
    this.part('galazka').size = this.carries;
    if (share >= 1) {
      this.#flight = undefined;
      this.pitch = 0;
      if (flight.then === 'gniazdo') {
        this.mood = this.carries > 0 ? 'odkłada gałązkę' : 'w gnieździe';
        this.#place = 0;
        this.#left = 10 + around.random() * 10;
      } else {
        this.mood = 'kroczy';
        this.#steps = 4 + around.random() * 3;
      }
    }
  }
}

/** Gładka krzywa przez punkty. */
function curve(points: readonly (readonly [number, number, number])[], along: number): [number, number, number] {
  const last = points.length - 1;
  const i = Math.max(0, Math.min(last - 1, Math.floor(along)));
  const t = along - i;
  const [a, b, c, d] = [points[Math.max(0, i - 1)], points[i], points[i + 1], points[Math.min(last, i + 2)]];
  if (a === undefined || b === undefined || c === undefined || d === undefined) {
    return [0, 0, 0];
  }
  const mix = (k: 0 | 1 | 2): number => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
  return [mix(0), mix(1), mix(2)];
}
