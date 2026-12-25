import { Creature, isBetween, toward, turnToward, Walk, type Home, type Surroundings } from './creature.js';
import { footAt, Leg, type Skeleton } from './skeleton.js';

/** Żaba: siedzi na brzegu, a spłoszona skacze łukiem do wody i wraca po chwili. */
export class Frog extends Creature {
  readonly #legs: readonly Leg[];
  readonly #home: { x: number; z: number; yaw: number };
  #left = 3;
  #hop: { time: number; long: number; high: number; from: [number, number, number]; to: [number, number, number]; yaw: number; dives: boolean } | undefined;
  /** 0 to przysiad, 1 to wyprostowane tylne nogi. */
  #push = 0;

  constructor(skeleton: Skeleton, home: { x: number; z: number; yaw: number }) {
    super(skeleton);
    this.#legs = [new Leg(skeleton, 'tL'), new Leg(skeleton, 'tP')];
    this.#home = home;
  }

  update(dt: number, around: Surroundings): void {
    const { time } = around;
    this.#left -= dt;
    let squat = 0;
    if (this.#hop !== undefined) {
      const hop = this.#hop;
      hop.time += dt;
      // Najpierw przysiad, potem wybicie tylnymi nogami, lot i miękkie lądowanie.
      const wind = 0.16;
      if (hop.time < wind) {
        squat = hop.time / wind;
        this.yaw = turnToward(this.yaw, hop.yaw, dt * 12);
      } else {
        const share = Math.min(1, (hop.time - wind) / hop.long);
        const [ax, ay, az] = hop.from;
        const [bx, by, bz] = hop.to;
        this.x = ax + (bx - ax) * share;
        this.z = az + (bz - az) * share;
        this.y = ay + (by - ay) * share + hop.high * 4 * share * (1 - share);
        this.pitch = -Math.atan2((by - ay + hop.high * 4 * (1 - 2 * share)) / hop.long, Math.hypot(bx - ax, bz - az) / hop.long) * 0.7;
        this.#push = share < 0.2 ? share / 0.2 : share < 0.6 ? 1 : (1 - share) / 0.4;
        if (share >= 1) {
          this.#hop = undefined;
          this.pitch = 0;
          this.#push = 0;
          if (hop.dives) {
            around.ripple(this.x, this.z, 1.3, 0.9);
            this.mood = 'pod wodą';
            this.#left = 9 + around.random() * 8;
          } else {
            this.mood = 'siedzi';
            this.#left = 4 + around.random() * 9;
          }
        }
      }
    } else if (this.mood === 'pod wodą') {
      this.y = toward(this.y, around.water - 0.55, 2.2, dt);
      this.#push = 0.5 + 0.5 * Math.sin(time * 5);
      if (this.#left < 0 && Math.hypot(around.pix.x - this.#home.x, around.pix.z - this.#home.z) > 4.5) {
        around.ripple(this.x, this.z, 0.8, 0.6);
        this.y = around.water - 0.05;
        this.#leap(this.#home.x, this.#home.z, around, false);
      }
    } else {
      this.y = Math.max(around.floor(this.x, this.z), around.water - 0.03);
      if (this.distanceTo(around.pix) < 2.4) {
        this.#dive(around);
      } else if (this.#left < 0) {
        // Drobny skok w obrębie swojego kamienia.
        const angle = around.random() * 2 * Math.PI;
        const [x, z] = [this.#home.x + Math.sin(angle) * 0.6, this.#home.z + Math.cos(angle) * 0.6];
        if (around.floor(x, z) > around.water + 0.02) {
          this.#leap(x, z, around, false);
        } else {
          this.#left = 1;
        }
      }
    }
    // Podgardle pracuje, a oczy i tułów prostują się w skoku.
    const breath = Math.sin(time * 5.2 + this.#home.x) * 0.02;
    this.part('tulow').x = -0.12 + breath + 0.12 * squat;
    this.part('tulow').size = 1 + breath * 0.5;
    for (const leg of this.#legs) {
      leg.reach(this.pose, 0.018 * squat, -0.135 * this.#push, 1.1 * this.#push);
    }
    for (const side of ['pL', 'pP']) {
      this.part(`udo_${side}`).x = 0.9 * this.#push - 0.25 * squat;
    }
  }

  #leap(x: number, z: number, around: Surroundings, dives: boolean): void {
    const far = Math.hypot(x - this.x, z - this.z);
    this.#hop = {
      time: 0,
      long: 0.3 + far * 0.13,
      high: 0.2 + far * 0.16,
      from: [this.x, this.y, this.z],
      to: [x, dives ? around.water - 0.04 : around.floor(x, z), z],
      yaw: Math.atan2(x - this.x, z - this.z),
      dives,
    };
    this.mood = dives ? 'skacze do wody' : 'skacze';
  }

  /** Najbliższa woda w kierunku od Pixa. Bez wody w zasięgu żaba zostaje na miejscu. */
  #dive(around: Surroundings): void {
    for (let far = 1; far < 3.2; far += 0.35) {
      for (const bend of [0, 0.5, -0.5, 1, -1]) {
        const way = this.#home.yaw + bend;
        const [x, z] = [this.x + Math.sin(way) * far, this.z + Math.cos(way) * far];
        if (around.floor(x, z) < around.water - 0.18) {
          this.#leap(x, z, around, true);
          return;
        }
      }
    }
  }
}

const PAWS = [['pL', 0.25], ['pP', 0.75], ['tL', 0], ['tP', 0.5]] as const;

/** Jeż: o zmroku drepcze skrajem drogi, a przy Pixie zwija segmenty pancerza w kulę. */
export class Hedgehog extends Creature {
  readonly #walk: Walk;
  readonly #home: Home;
  #left = 1;
  #calm = 0;
  #stride = 0;
  /** 0 to zwykły jeż, 1 to kula. */
  curl = 0;

  constructor(skeleton: Skeleton, home: Home) {
    super(skeleton);
    this.#home = home;
    this.#walk = new Walk(this, { turn: 2.6, gain: 1.6, brake: 2.4, radius: 0.18 });
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 18.2, 6.5);
  }

  update(dt: number, around: Surroundings): void {
    const near = this.distanceTo(around.pix);
    this.#left -= dt;
    this.#calm = near < 2.7 ? 0 : near > 4 ? this.#calm + dt : this.#calm;
    if (near < 2.7) {
      this.mood = 'kula';
    }
    if (this.mood === 'kula') {
      this.speed = 0;
      this.y = around.floor(this.x, this.z);
      // Zwija się w pół sekundy, a rozwija ostrożnie i dopiero po trzech spokojnych sekundach.
      const isSafe = this.#calm > 3;
      this.curl = isSafe ? Math.max(0, this.curl - dt * 0.35) : Math.min(1, this.curl + dt * 2.2);
      if (isSafe && this.curl === 0) {
        this.mood = 'węszy';
        this.#left = 1.5;
      }
    } else {
      const isThere = this.#walk.step(dt, 0.34, around);
      if (isThere && this.#left < 0) {
        this.mood = around.random() < 0.4 ? 'węszy' : 'drepcze';
        this.#left = 1.2 + around.random() * 2.5;
        if (this.mood === 'drepcze') {
          this.#walk.pick(this.#home, around, 3);
        }
      }
    }
    const c = this.curl;
    const ease = c * c * (3 - 2 * c);
    this.#stride += (this.speed / this.size / 0.09) * dt;
    const sniff = this.mood === 'węszy' ? Math.sin(around.time * 13) * 0.12 : 0;
    // Wierzchnie blachy lekko się rozchodzą, a wsunięte pod nie wyjeżdżają i domykają spód.
    this.part('przod').x = 0.08 * ease;
    this.part('tyl').x = -0.08 * ease;
    this.part('przod_2').x = -0.62 + 1.42 * ease;
    this.part('tyl_2').x = 0.62 - 1.62 * ease;
    this.part('brzuch').size = 1 - 0.45 * ease;
    this.part('glowa').x = 1.25 * ease + sniff + 0.12;
    this.part('glowa').size = 1 - 0.72 * ease;
    this.part('glowa').y = this.mood === 'węszy' ? Math.sin(around.time * 1.7) * 0.3 * (1 - ease) : 0;
    this.part('srodek').z = Math.sin(this.#stride * 2 * Math.PI) * 0.05;
    // Oddech rusza kulą, więc widać, że w środku ktoś jest.
    this.part('srodek').size = 1 + Math.sin(around.time * 2.6) * 0.012;
    for (const [tag, phase] of PAWS) {
      const { up, ahead } = footAt(this.#stride + phase, 0.62, 0.09, 0.02);
      const leg = this.part(`udo_${tag}`);
      const amount = Math.min(1, this.speed / 0.1);
      leg.x = -(ahead * amount) / 0.05;
      leg.size = (1 - 0.95 * ease) * (1 - (up * amount) / 0.09);
    }
    this.y += 0.018 * ease * this.size;
    this.roll = 0.12 * ease;
  }
}
