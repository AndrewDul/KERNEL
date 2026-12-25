import { Creature, toward, turnToward, Walk, type Home, type Surroundings } from './creature.js';
import { footAt, GALLOP, Leg, TROT, WALK4, type Rhythm, type Skeleton } from './skeleton.js';

const TAGS = ['pL', 'pP', 'tL', 'tP'] as const;

/** Wspólne ruchy czworonogów: chód z podporem, szyja, ogon i pochylenie tułowia. */
abstract class Beast extends Creature {
  protected readonly legs: readonly Leg[];
  protected stride = 0;
  protected rhythm: Rhythm = WALK4;
  protected lean = 0;
  protected neck = 0;
  protected nod = 0;
  protected look = 0;
  /** Obniżenie zadu przy siadaniu, od 0 do 1. */
  protected sit = 0;
  protected abstract readonly step: { length: number; lift: number };

  constructor(skeleton: Skeleton) {
    super(skeleton);
    this.legs = TAGS.map((tag) => new Leg(skeleton, tag));
  }

  /** Kroki czterech nóg. `full` to długość całego cyklu w metrach modelu. */
  protected walkPose(dt: number, full = this.step.length): void {
    const pace = this.speed / this.size;
    this.stride += (pace / full) * dt;
    const amount = Math.min(1, pace / 0.15);
    const { phases, duty } = this.rhythm;
    this.legs.forEach((leg, index) => {
      const { up, ahead } = footAt(this.stride + (phases[index] ?? 0), duty, full * amount, this.step.lift * amount);
      leg.reach(this.pose, up, ahead, up > 0 ? 0.5 * Math.min(1, up / this.step.lift) : 0, this.lean);
    });
    const body = this.part('tulow');
    body.x = this.lean;
    // Ciężar przechodzi na nogi w podporze.
    body.z = Math.sin(this.stride * 2 * Math.PI) * 0.022 * amount;
    this.part('szyja').x = this.neck - this.lean * 0.7 + Math.sin(this.stride * 4 * Math.PI) * 0.045 * amount;
    this.part('szyja').y = this.look * 0.6;
    this.part('glowa').x = this.nod - this.lean * 0.3;
    this.part('glowa').y = this.look * 0.4;
  }

  protected watch(target: { x: number; z: number }, most: number, dt: number): void {
    const angle = Math.atan2(target.x - this.x, target.z - this.z) - this.yaw;
    const turn = Math.atan2(Math.sin(angle), Math.cos(angle));
    this.look = toward(this.look, Math.max(-most, Math.min(most, turn)), 4, dt);
  }
}

/** Pies: pilnuje obejścia, węszy, siada, wita Pixa i chwilę z nim biegnie, a potem wraca do budy. */
export class Dog extends Beast {
  protected readonly step = { length: 0.62, lift: 0.09 };
  readonly #walk: Walk;
  readonly #home: Home;
  #left = 2;
  #tired = 0;
  #wag = 0;

  constructor(skeleton: Skeleton, home: Home) {
    super(skeleton);
    this.#home = home;
    this.#walk = new Walk(this, { turn: 5, gain: 4.5, brake: 5, radius: 0.34 });
  }

  update(dt: number, around: Surroundings): void {
    const { pix } = around;
    const near = this.distanceTo(pix);
    const away = this.distanceTo(this.#home);
    this.#left -= dt;
    this.#tired = Math.max(0, this.#tired - dt);
    let top = 0.75;
    let neck = 0;
    let nod = 0;
    let sit = 0;
    let wag = 0.25;
    if (this.mood === 'wraca') {
      top = 1.9;
      if (this.#walk.goal === undefined) {
        this.mood = away < this.#home.r ? 'węszy' : 'wraca';
        this.#walk.goal = away < this.#home.r ? undefined : { x: this.#home.x, z: this.#home.z };
      }
    } else if (this.mood === 'biegnie z Pixem') {
      top = 3.1;
      wag = 1;
      if (this.#left < 0 || away > 26 || near > 11) {
        this.mood = 'wraca';
        this.#tired = 22;
        this.#walk.goal = { x: this.#home.x, z: this.#home.z };
      } else if (near > 2.4) {
        this.#walk.goal = { x: pix.x + (this.x - pix.x) * (1.9 / near), z: pix.z + (this.z - pix.z) * (1.9 / near) };
      } else {
        this.#walk.goal = undefined;
        this.yaw = turnToward(this.yaw, Math.atan2(pix.x - this.x, pix.z - this.z), dt * 3);
      }
    } else if (near < 4.6 && this.#tired === 0) {
      // Wita się: podchodzi na dwa metry, siada i czeka, dokąd Pix pójdzie.
      wag = 1;
      if (this.mood !== 'wita') {
        this.mood = 'wita';
        this.#left = 3.2;
      }
      this.#walk.goal = near > 2.2 ? { x: pix.x + (this.x - pix.x) * (1.9 / near), z: pix.z + (this.z - pix.z) * (1.9 / near) } : undefined;
      top = 1.7;
      if (near <= 2.3) {
        this.yaw = turnToward(this.yaw, Math.atan2(pix.x - this.x, pix.z - this.z), dt * 4);
        sit = pix.speed < 0.3 ? 1 : 0;
      }
      if (pix.speed > 1.2 && this.#left < 2) {
        this.mood = 'biegnie z Pixem';
        this.#left = 15;
      }
    } else {
      if (this.mood === 'wita') {
        this.mood = 'węszy';
      }
      if (away > this.#home.r + 2) {
        this.mood = 'wraca';
        this.#walk.goal = { x: this.#home.x, z: this.#home.z };
      } else if (this.#walk.goal === undefined && this.#left < 0) {
        const next = around.random();
        this.#left = 3 + around.random() * 5;
        this.mood = next < 0.35 ? 'siedzi' : 'węszy';
        if (this.mood === 'węszy') {
          this.#walk.pick(this.#home, around, 5);
        }
      }
      if (this.mood === 'siedzi') {
        sit = 1;
        neck = -0.15;
      } else if (this.mood === 'węszy') {
        neck = 1.0;
        nod = -0.35 + Math.sin(around.time * 11) * 0.07;
      }
    }
    this.#walk.step(dt, sit > 0.5 ? 0 : top, around);
    this.rhythm = this.speed > 1.3 ? TROT : WALK4;
    this.sit = toward(this.sit, this.speed < 0.1 ? sit : 0, 6, dt);
    this.neck = toward(this.neck, neck + 0.45 * this.sit, 6, dt);
    this.nod = toward(this.nod, nod + 0.2 * this.sit, 6, dt);
    // Przy siadaniu zad schodzi, przód zostaje wysoko, a tylne nogi składają się pod ciałem.
    this.lean = -0.62 * this.sit;
    this.watch(near < 7 ? pix : { x: this.x + Math.sin(this.yaw), z: this.z + Math.cos(this.yaw) }, 1.1, dt);
    this.walkPose(dt, this.step.length * (1 + 0.55 * Math.min(1, this.speed / 3)));
    const drop = 0.13 * this.sit;
    if (this.sit > 0.01) {
      this.y -= drop * this.size;
      this.legs.forEach((leg, index) => {
        leg.reach(this.pose, drop, index < 2 ? -0.03 * this.sit : 0.13 * this.sit, 0, this.lean);
      });
    }
    this.#wag = toward(this.#wag, wag, 4, dt);
    const swing = Math.sin(around.time * (6 + 9 * this.#wag)) * (0.15 + 0.5 * this.#wag);
    this.part('ogon').y = swing;
    this.part('ogon').x = 0.55 * this.sit;
    this.part('ogon_2').y = swing * 0.7;
  }
}

/** Krowa: pasie się krok po kroku, spokojnie podnosi głowę i opędza się ogonem. */
export class Cow extends Beast {
  protected readonly step = { length: 1.15, lift: 0.12 };
  readonly #walk: Walk;
  readonly #home: Home;
  #left: number;

  constructor(skeleton: Skeleton, home: Home, delay: number) {
    super(skeleton);
    this.#home = home;
    this.#left = delay;
    this.space = 1.05;
    this.#walk = new Walk(this, { turn: 0.7, gain: 0.7, brake: 1, radius: 1.05 });
  }

  update(dt: number, around: Surroundings): void {
    const near = this.distanceTo(around.pix);
    this.#left -= dt;
    let neck = 1.18;
    let nod = 0.12 + Math.sin(around.time * 3.1) * 0.05;
    const isBlocked = near < 2.1;
    if (near < 5.5) {
      if (this.mood !== 'patrzy') {
        this.mood = 'patrzy';
        this.#left = 4;
      }
      neck = 0.05;
      nod = Math.sin(around.time * 2.2) * 0.03;
      if (isBlocked && this.#walk.goal === undefined) {
        // Ustępuje powoli, zamiast zagradzać drogę.
        this.#walk.flee(around.pix, this.#home, around, 3);
      }
    } else if (this.#walk.goal === undefined && this.#left < 0) {
      this.mood = around.random() < 0.72 ? 'pasie się' : 'przeżuwa';
      this.#left = 5 + around.random() * 8;
      if (this.mood === 'pasie się') {
        this.#walk.pick(this.#home, around, 3.2);
      }
    } else if (this.mood === 'przeżuwa') {
      neck = 0.12;
      nod = Math.sin(around.time * 5) * 0.045;
    }
    this.#walk.step(dt, near < 5.5 && !isBlocked ? 0 : this.mood === 'patrzy' ? 0.8 : 0.32, around);
    this.neck = toward(this.neck, neck, 1.5, dt);
    this.nod = toward(this.nod, nod, 3, dt);
    this.watch(near < 7 ? around.pix : { x: this.x + Math.sin(this.yaw), z: this.z + Math.cos(this.yaw) }, 0.9, dt);
    this.lean = this.neck * 0.03;
    this.walkPose(dt);
    const wave = around.time * 1.3 + this.#home.r;
    const flick = Math.max(0, Math.sin(wave * 0.7)) ** 6;
    this.part('ogon').z = Math.sin(wave) * 0.13 + Math.sin(around.time * 7) * 0.55 * flick;
    this.part('ogon_2').z = Math.sin(wave - 0.8) * 0.2 + Math.sin(around.time * 7 - 0.9) * 0.7 * flick;
  }
}

export interface Paddock {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

/** Koń: stępuje, pasie się i galopuje w zagrodzie, a przed płotem wyhamowuje. */
export class Horse extends Beast {
  protected readonly step = { length: 1.5, lift: 0.18 };
  readonly #walk: Walk;
  readonly #home: Home;
  readonly #yard: Paddock;
  #left = 4;
  #laps = 0;
  #gallop = 0;

  constructor(skeleton: Skeleton, yard: Paddock) {
    super(skeleton);
    this.#yard = yard;
    this.#home = { x: (yard.x0 + yard.x1) / 2, z: (yard.z0 + yard.z1) / 2, r: Math.min(yard.x1 - yard.x0, yard.z1 - yard.z0) / 2 - 1.6 };
    this.space = 1.05;
    this.#walk = new Walk(this, { turn: 1.9, gain: 2.6, brake: 3.2, radius: 1.15 });
  }

  /** Następny róg okrążenia. Trasa trzyma się dwa i pół metra od płotu. */
  #corner(): { x: number; z: number } {
    const { x0, z0, x1, z1 } = this.#yard;
    const [a, b] = [(this.#laps & 2) === 0 ? 0 : 1, ((this.#laps + 1) & 2) === 0 ? 0 : 1];
    const inset = 3;
    return { x: a === 0 ? x0 + inset : x1 - inset, z: b === 0 ? z0 + inset : z1 - inset };
  }

  update(dt: number, around: Surroundings): void {
    const near = this.distanceTo(around.pix);
    this.#left -= dt;
    let top = 1.15;
    let neck = 0;
    let nod = 0;
    if (this.mood === 'galopuje') {
      top = 5.6;
      if (this.#walk.goal === undefined || this.distanceTo(this.#walk.goal) < 2.6) {
        this.#laps += 1;
        if (this.#left < 0) {
          this.mood = 'zwalnia';
          this.#left = 3;
        }
        this.#walk.goal = this.#corner();
      }
    } else if (this.#walk.goal === undefined && this.#left < 0) {
      const next = around.random();
      if (next < 0.34 && around.night < 0.5) {
        this.mood = 'galopuje';
        this.#left = 9 + around.random() * 7;
        this.#laps = Math.floor(around.random() * 4);
        this.#walk.goal = this.#corner();
      } else {
        this.mood = next < 0.75 ? 'pasie się' : 'patrzy';
        this.#left = 5 + around.random() * 6;
        if (next < 0.6) {
          this.mood = 'stępuje';
          this.#walk.pick(this.#home, around);
        }
      }
    }
    if (this.mood === 'pasie się' && this.speed < 0.1) {
      neck = 1.75;
      nod = -0.25 + Math.sin(around.time * 3.3) * 0.05;
    }
    this.#walk.step(dt, top, around);
    this.#gallop = toward(this.#gallop, this.speed > 2.6 ? 1 : 0, 5, dt);
    this.rhythm = this.speed > 3 ? GALLOP : this.speed > 1.6 ? TROT : WALK4;
    const beat = this.stride * 2 * Math.PI;
    // W galopie grzbiet kołysze się raz na skok, a szyja idzie w przeciwną stronę.
    this.lean = Math.sin(beat + 0.6) * 0.085 * this.#gallop;
    this.neck = toward(this.neck, neck + 0.32 * this.#gallop, 2.4, dt) - Math.sin(beat + 0.6) * 0.012 * this.#gallop;
    this.nod = toward(this.nod, nod, 3, dt);
    this.watch(near < 8 && this.speed < 2 ? around.pix : { x: this.x + Math.sin(this.yaw), z: this.z + Math.cos(this.yaw) }, 0.8, dt);
    const { size } = this;
    this.y += Math.max(0, Math.sin(beat + 2.4)) * 0.16 * this.#gallop * size;
    this.walkPose(dt, 1.5 + 1.9 * Math.min(1, this.speed / 5.6));
    const stream = this.#gallop;
    this.part('ogon').x = 0.75 * stream + Math.sin(beat) * 0.12 * stream;
    this.part('ogon').z = Math.sin(around.time * 1.4) * 0.12;
    this.part('ogon_2').x = 0.35 * stream;
    this.part('ogon_2').z = Math.sin(around.time * 1.4 - 0.8) * 0.2;
  }
}

export interface Trunk {
  x: number;
  z: number;
  r: number;
  top: number;
}

/** Wiewiórka: biega po trawie, wspina się po korze dookoła pnia i siada na gałęzi. */
export class Squirrel extends Beast {
  protected readonly step = { length: 0.24, lift: 0.03 };
  readonly #walk: Walk;
  readonly #trunk: Trunk;
  readonly #home: Home;
  #left = 1;
  /** Miejsce na pniu: kąt, wysokość nad ziemią i cel. */
  #angle = 0;
  #height = 0;
  #goal = 0;
  /** Przejście między ziemią, pniem i gałęzią od 0 do 1. */
  #jump: { time: number; from: [number, number, number]; to: 'pień' | 'ziemia' | 'gałąź' } | undefined;

  constructor(skeleton: Skeleton, trunk: Trunk) {
    super(skeleton);
    this.#trunk = trunk;
    this.#home = { x: trunk.x, z: trunk.z, r: trunk.r + 5 };
    this.#walk = new Walk(this, { turn: 9, gain: 9, brake: 9, radius: 0.16 });
  }

  override isActive({ hour }: Surroundings): boolean {
    return hour > 5 && hour < 20.5;
  }

  /** Punkt na korze. Łapy stoją na niej, a brzuch jest zwrócony do pnia. */
  #bark(height: number, out = 0): [number, number, number] {
    const { x, z, r } = this.#trunk;
    // Pień zwęża się ku górze.
    const radius = r * (1 - 0.05 * height) + 0.07 + out;
    return [x + Math.sin(this.#angle) * radius, height, z + Math.cos(this.#angle) * radius];
  }

  update(dt: number, around: Surroundings): void {
    this.#left -= dt;
    const floor = around.floor(this.#trunk.x, this.#trunk.z);
    const near = this.distanceTo(around.pix);
    if (this.#jump !== undefined) {
      this.#leap(dt, floor, around);
    } else if (this.mood === 'na pniu') {
      const way = Math.sign(this.#goal - this.#height);
      this.speed = toward(this.speed, Math.abs(this.#goal - this.#height) > 0.05 ? 1.5 : 0, 8, dt);
      this.#height += way * Math.min(Math.abs(this.#goal - this.#height), this.speed * dt);
      this.#angle += this.speed * dt * 0.45;
      const [x, height, z] = this.#bark(this.#height);
      Object.assign(this, { x, y: floor + height, z });
      this.yaw = this.#angle + Math.PI;
      // Głową w górę albo w dół, brzuchem do kory.
      this.pitch = toward(this.pitch, way >= 0 ? -Math.PI / 2 : -Math.PI / 2, 12, dt);
      if (Math.abs(this.#goal - this.#height) < 0.06 && this.#left < 0) {
        if (this.#goal > 1) {
          this.#hop('gałąź');
        } else {
          this.#hop('ziemia');
        }
      }
    } else if (this.mood === 'na gałęzi') {
      this.speed = 0;
      if (this.#left < 0) {
        this.#goal = 0.35;
        this.#hop('pień');
      }
    } else {
      const isScared = near < 3.2;
      const isThere = this.#walk.step(dt, isScared ? 2.6 : 1.2, around);
      if (isScared || (isThere && this.#left < 0 && around.random() < 0.45)) {
        const { x, z, r } = this.#trunk;
        const away = this.distanceTo({ x, z });
        if (away < r + 0.75) {
          this.#angle = Math.atan2(this.x - x, this.z - z);
          this.#height = 0.45;
          this.#goal = 2.6 + around.random() * 0.8;
          this.#hop('pień');
        } else {
          const angle = Math.atan2(this.x - x, this.z - z);
          this.mood = 'biegnie do drzewa';
          this.#walk.goal = { x: x + Math.sin(angle) * (r + 0.42), z: z + Math.cos(angle) * (r + 0.42) };
          this.#left = 0.2;
        }
      } else if (isThere && this.#left < 0) {
        this.mood = around.random() < 0.5 ? 'szuka' : 'słupek';
        this.#left = 1 + around.random() * 2.5;
        if (this.mood === 'szuka') {
          this.#walk.pick(this.#home, around, 4);
        }
      }
    }
    const isUpright = (this.mood === 'słupek' || this.mood === 'na gałęzi') && this.speed < 0.1 ? 1 : 0;
    this.sit = toward(this.sit, isUpright, 7, dt);
    this.lean = -0.95 * this.sit;
    this.neck = 0.55 * this.sit;
    this.nod = 0.3 * this.sit + Math.sin(around.time * 9) * 0.06 * this.sit;
    this.rhythm = this.speed > 1 ? GALLOP : TROT;
    this.walkPose(dt, 0.24 + 0.16 * Math.min(1, this.speed / 2.5));
    if (this.sit > 0.01) {
      this.legs.forEach((leg, index) => {
        // Przednie łapy zbierają się pod pyszczkiem.
        leg.reach(this.pose, index < 2 ? 0.075 * this.sit : 0.01 * this.sit, index < 2 ? 0.0 : 0.035 * this.sit, 0, this.lean);
      });
    }
    const wave = around.time * 2.4;
    this.part('ogon').x = 0.1 + Math.sin(wave) * 0.08 + 0.45 * Math.min(1, this.speed / 2);
    this.part('ogon_2').x = -0.55 + Math.sin(wave - 0.9) * 0.14 + 0.5 * Math.min(1, this.speed / 2);
  }

  #hop(to: 'pień' | 'ziemia' | 'gałąź'): void {
    this.#jump = { time: 0, from: [this.x, this.y, this.z], to };
    this.speed = 0;
  }

  /** Skok po łuku. Kończy dokładnie na korze, gałęzi albo trawie. */
  #leap(dt: number, floor: number, around: Surroundings): void {
    const jump = this.#jump;
    if (jump === undefined) {
      return;
    }
    jump.time += dt;
    const share = Math.min(1, jump.time / 0.38);
    const { x, z, r } = this.#trunk;
    const spot: [number, number, number] =
      jump.to === 'pień'
        ? (([a, b, c]) => [a, floor + b, c])(this.#bark(this.#height))
        : jump.to === 'gałąź'
          ? [x + Math.sin(this.#angle) * (r + 0.55), floor + this.#height + 0.25, z + Math.cos(this.#angle) * (r + 0.55)]
          : [x + Math.sin(this.#angle) * (r + 0.7), 0, z + Math.cos(this.#angle) * (r + 0.7)];
    if (jump.to === 'ziemia') {
      spot[1] = around.floor(spot[0], spot[2]);
    }
    this.x = jump.from[0] + (spot[0] - jump.from[0]) * share;
    this.z = jump.from[2] + (spot[2] - jump.from[2]) * share;
    this.y = jump.from[1] + (spot[1] - jump.from[1]) * share + Math.sin(Math.PI * share) * 0.16;
    const yaw = jump.to === 'pień' ? this.#angle + Math.PI : this.#angle;
    this.yaw = turnToward(this.yaw, yaw, dt * 14);
    this.pitch = toward(this.pitch, jump.to === 'pień' ? -Math.PI / 2 : 0, 13, dt);
    if (share >= 1) {
      this.#jump = undefined;
      this.mood = jump.to === 'pień' ? 'na pniu' : jump.to === 'gałąź' ? 'na gałęzi' : 'szuka';
      this.pitch = jump.to === 'pień' ? -Math.PI / 2 : 0;
      this.#left = jump.to === 'gałąź' ? 4 + around.random() * 5 : 0.3;
    }
  }
}
