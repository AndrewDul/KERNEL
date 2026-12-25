import { Creature, isBetween, toward, Walk, type Home, type Surroundings } from './creature.js';
import { BIPED, footAt, Leg, type Skeleton } from './skeleton.js';

/** Wspólne ruchy ptaków chodzących: kroki, balans szyi i składanie skrzydeł. */
export abstract class Bird extends Creature {
  protected readonly legs: readonly Leg[];
  protected stride = 0;
  /** 1 to skrzydła złożone przy bokach. */
  protected fold = 1;
  protected flap = 0;
  /** Pochylenie tułowia, szyi i głowy. Dodatnie idzie w dół. */
  protected lean = 0;
  protected neck = 0;
  protected nod = 0;
  protected tail = 0;
  /** Długość kroku i uniesienie stopy. */
  protected abstract readonly step: { length: number; lift: number };

  constructor(skeleton: Skeleton) {
    super(skeleton);
    this.legs = skeleton.has('udo_L') ? [new Leg(skeleton, 'L'), new Leg(skeleton, 'P')] : [];
  }

  protected walkPose(dt: number, crouch = 0): void {
    const { length, lift } = this.step;
    const pace = this.speed / this.size;
    // Szybszy chód wydłuża krok, ale stopa w podporze zawsze trzyma się ziemi.
    const full = length * (0.55 + 0.45 * Math.min(1, pace / (length * 3)));
    this.stride += (pace / full) * dt;
    const amount = Math.min(1, pace / 0.12);
    this.legs.forEach((leg, index) => {
      const { up, ahead } = footAt(this.stride + (BIPED.phases[index] ?? 0), BIPED.duty, full * amount, lift * amount);
      leg.reach(this.pose, up + crouch, ahead, 0, this.lean);
    });
    const beat = Math.sin(this.stride * 4 * Math.PI);
    this.part('tulow').x = this.lean;
    this.part('tulow').z = Math.sin(this.stride * 2 * Math.PI) * 0.05 * amount;
    // Głowa zostaje w miejscu, gdy ciało idzie naprzód, i dogania je skokiem.
    this.part('szyja').x = this.neck + beat * 0.16 * amount;
    this.part('glowa').x = this.nod - this.neck * 0.45 - beat * 0.16 * amount - this.lean * 0.5;
    this.part('ogon').x = this.tail - this.lean * 0.5;
  }

  protected wings(): void {
    for (const [name, side] of [['L', 1], ['P', -1]] as const) {
      const wing = this.part(`skrzydlo_${name}`);
      wing.x = -1.38 * this.fold;
      wing.y = 1.43 * this.fold * side;
      wing.z = (this.flap * (1 - this.fold) + 0.1 * this.fold) * side;
      const tip = this.part(`lotki_${name}`);
      tip.z = this.flap * 0.55 * (1 - this.fold) * side;
      tip.y = 0.12 * this.fold * side;
      tip.size = 1 - 0.32 * this.fold;
    }
  }
}

/** Kura: grzebie po podwórku, dziobie, a przed Pixem zrywa się i ucieka w wolne miejsce. */
export class Hen extends Bird {
  protected readonly step = { length: 0.26, lift: 0.05 };
  protected readonly walk: Walk;
  protected readonly home: Home;
  protected left = 0;
  #pecks = 0;

  constructor(skeleton: Skeleton, home: Home) {
    super(skeleton);
    this.home = home;
    this.walk = new Walk(this, { turn: 5, gain: 5, brake: 6, radius: 0.24 });
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 4.6, 21);
  }

  update(dt: number, around: Surroundings): void {
    const near = this.distanceTo(around.pix);
    const isScared = near < 1.5 || (near < 2.6 && around.pix.speed > 1);
    if (isScared && this.mood !== 'ucieka') {
      this.mood = 'ucieka';
      this.left = 1.6;
      this.walk.flee(around.pix, this.home, around);
    }
    this.left -= dt;
    this.live(dt, around);
  }

  protected live(dt: number, around: Surroundings): void {
    let neck = 0;
    let lean = 0;
    let nod = 0;
    if (this.mood === 'ucieka') {
      const isThere = this.walk.step(dt, 2.9, around);
      this.fold = toward(this.fold, 0.25, 14, dt);
      this.flap = Math.sin(around.time * 38) * 0.75;
      lean = 0.18;
      neck = 0.35;
      if (isThere || this.left < 0) {
        this.mood = 'rozgląda się';
        this.left = 1 + around.random();
      }
    } else {
      this.fold = toward(this.fold, 1, 7, dt);
      this.flap = toward(this.flap, 0, 6, dt);
      const isStanding = this.walk.step(dt, 0.55, around);
      if (isStanding && this.left < 0) {
        const next = around.random();
        if (next < 0.5) {
          this.mood = 'dziobie';
          this.left = 1.4 + around.random() * 2.4;
          this.#pecks = around.random() * 6;
        } else if (next < 0.68) {
          this.mood = 'rozgląda się';
          this.left = 0.8 + around.random() * 1.8;
        } else {
          this.mood = 'idzie';
          this.walk.pick(this.home, around, 2.6);
          this.left = 0.4;
        }
      }
      if (this.mood === 'dziobie' && isStanding) {
        this.#pecks += dt * 1.7;
        const share = this.#pecks % 1;
        // Szybkie uderzenie dzioba i wolniejsze podniesienie głowy.
        const down = share < 0.55 ? 1 : 1 - Math.sin(((share - 0.55) / 0.45) * Math.PI);
        const hit = share < 0.55 ? Math.abs(Math.sin(share * 17)) * 0.16 : 0;
        lean = 0.62 * Math.max(0.55, down);
        neck = 1.25 * down + hit;
        nod = 0.35 * down;
      } else if (this.mood === 'rozgląda się') {
        this.part('szyja').y = Math.sin(around.time * 2.3 + this.home.x) > 0 ? 0.6 : -0.5;
      }
    }
    if (this.mood !== 'rozgląda się') {
      this.part('szyja').y = toward(this.part('szyja').y, 0, 8, dt);
    }
    this.lean = toward(this.lean, lean, 11, dt);
    this.neck = toward(this.neck, neck, 16, dt);
    this.nod = toward(this.nod, nod, 14, dt);
    this.walkPose(dt);
    this.wings();
  }
}

export interface Perch {
  /** Miejsce na górnej listwie i miejsce, z którego kogut wskakuje. */
  x: number;
  z: number;
  top: number;
  yaw: number;
  from: { x: number; z: number };
}

/** Kogut: chodzi jak kura, wskakuje na płot, a o świcie pieje. */
export class Rooster extends Hen {
  readonly #perch: Perch;
  #jump: { time: number; up: boolean; x: number; y: number; z: number; yaw: number } | undefined;
  #rest = 6;
  #crow = 0;

  constructor(skeleton: Skeleton, home: Home, perch: Perch) {
    super(skeleton, home);
    this.#perch = perch;
  }

  get isPerched(): boolean {
    return this.mood === 'na płocie' || this.mood === 'pieje';
  }

  override update(dt: number, around: Surroundings): void {
    const perch = this.#perch;
    const isDawn = isBetween(around.hour, 4.2, 6.4);
    if (this.#jump !== undefined) {
      this.#fly(dt, around);
      return;
    }
    if (this.isPerched) {
      this.#sit(dt, around, isDawn);
      return;
    }
    this.#rest -= dt * (isDawn ? 4 : 1);
    if (this.#rest < 0 && this.mood !== 'ucieka') {
      this.mood = 'idzie do płotu';
      this.walk.goal = { ...perch.from };
      if (this.distanceTo(perch.from) < 0.35) {
        this.#jump = { time: 0, up: true, x: this.x, y: this.y, z: this.z, yaw: this.yaw };
        this.speed = 0;
        this.walk.goal = undefined;
        this.mood = 'wskakuje';
        return;
      }
    }
    super.update(dt, around);
    if (this.#rest < -25) {
      // Droga do płotu jest zajęta. Kogut spróbuje później.
      this.#rest = 12;
    }
  }

  /** Skok z machaniem skrzydłami. Stopy kończą dokładnie na listwie albo na ziemi. */
  #fly(dt: number, around: Surroundings): void {
    const jump = this.#jump;
    const perch = this.#perch;
    if (jump === undefined) {
      return;
    }
    jump.time += dt;
    const share = Math.min(1, jump.time / 0.85);
    const goal = jump.up ? { x: perch.x, y: perch.top, z: perch.z, yaw: perch.yaw } : { ...perch.from, y: around.floor(perch.from.x, perch.from.z), yaw: jump.yaw };
    const part = share * share * (3 - 2 * share);
    this.x = jump.x + (goal.x - jump.x) * part;
    this.z = jump.z + (goal.z - jump.z) * part;
    this.y = jump.y + (goal.y - jump.y) * part + Math.sin(Math.PI * share) * (jump.up ? 0.4 : 0.22);
    this.yaw += Math.atan2(Math.sin(goal.yaw - this.yaw), Math.cos(goal.yaw - this.yaw)) * Math.min(1, dt * 7);
    this.fold = toward(this.fold, share < 0.85 ? 0 : 0.7, 16, dt);
    this.flap = Math.sin(jump.time * 30) * 0.9;
    this.lean = toward(this.lean, jump.up ? -0.25 : 0.1, 8, dt);
    this.neck = toward(this.neck, 0.3, 8, dt);
    const tuck = Math.sin(Math.PI * share) * 0.1;
    this.walkPose(0, 0);
    for (const leg of this.legs) {
      leg.reach(this.pose, tuck, 0.05 * Math.sin(Math.PI * share), 0.4 * Math.sin(Math.PI * share), this.lean);
    }
    this.wings();
    if (share >= 1) {
      this.mood = jump.up ? 'na płocie' : 'rozgląda się';
      this.left = jump.up ? 12 + around.random() * 10 : 1;
      this.#rest = 26 + around.random() * 20;
      this.#jump = undefined;
      this.#crow = 0;
    }
  }

  #sit(dt: number, around: Surroundings, isDawn: boolean): void {
    this.left -= dt;
    this.speed = 0;
    this.fold = toward(this.fold, 1, 6, dt);
    this.flap = toward(this.flap, 0, 6, dt);
    this.lean = toward(this.lean, 0, 5, dt);
    // Ogon wyrównuje kołysanie na wąskiej listwie.
    const sway = Math.sin(around.time * 1.7) * 0.05 + Math.sin(around.time * 4.1) * 0.02;
    this.#crow -= dt;
    if (this.#crow < -(isDawn ? 5 : 1e9)) {
      this.#crow = 2.4;
    }
    const call = this.#crow > 0 ? Math.sin(Math.min(1, (2.4 - this.#crow) / 0.5) * (Math.PI / 2)) * Math.min(1, this.#crow / 0.4) : 0;
    this.mood = call > 0.05 ? 'pieje' : 'na płocie';
    this.neck = toward(this.neck, -0.55 * call, 9, dt);
    this.nod = toward(this.nod, -0.75 * call + Math.sin(around.time * 40) * 0.05 * call, 12, dt);
    this.walkPose(0);
    this.part('tulow').z = sway;
    this.part('ogon').x = -sway * 2.5 + 0.35 * call;
    this.part('ogon').z = -sway * 2;
    this.fold = 1 - 0.35 * call;
    this.flap = Math.sin(around.time * 13) * 0.3 * call;
    for (const leg of this.legs) {
      leg.reach(this.pose, 0, 0, 0.12, this.lean);
    }
    this.wings();
    const isScared = this.distanceTo(around.pix) < 1.4;
    if ((this.left < 0 && call === 0) || isScared) {
      this.#jump = { time: 0, up: false, x: this.x, y: this.y, z: this.z, yaw: this.yaw + Math.PI };
      this.mood = 'zeskakuje';
    }
  }
}

/** Kaczki: płyną gęsiego po jeziorze, wychodzą na łagodny brzeg i wracają. */
export class Duck extends Bird {
  protected readonly step = { length: 0.2, lift: 0.04 };
  readonly #route: Route;
  readonly #gap: number;
  /** Miejsce na trasie w metrach. */
  #along: number;
  #wake = 0;
  #dip = 0;
  /** Udział pływania: 1 na wodzie, 0 na brzegu. */
  #float = 1;

  constructor(skeleton: Skeleton, route: Route, gap: number) {
    super(skeleton);
    this.#route = route;
    this.#gap = gap;
    this.#along = 0;
  }

  override isActive({ hour }: Surroundings): boolean {
    return isBetween(hour, 5, 21.5);
  }

  update(dt: number, around: Surroundings): void {
    const { lead } = this.#route;
    this.#along = lead - this.#gap;
    const at = this.#route.at(this.#along);
    const ahead = this.#route.at(this.#along + 0.5);
    // Lekko poza linią, żeby stadko nie szło jak po sznurku.
    const side = Math.sin(this.#along * 0.7 + this.#gap * 3) * 0.32;
    const yaw = Math.atan2(ahead.x - at.x, ahead.z - at.z);
    const x = at.x + Math.cos(yaw) * side;
    const z = at.z - Math.sin(yaw) * side;
    const moved = Math.hypot(x - this.x, z - this.z);
    const isJump = moved > 2;
    this.speed = isJump || dt <= 0 ? this.#route.speed : toward(this.speed, moved / dt, 10, dt);
    this.x = x;
    this.z = z;
    this.yaw = isJump ? yaw : this.yaw + Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) * Math.min(1, dt * 5);
    const floor = around.floor(x, z);
    const swim = around.water - 0.1 * this.size;
    this.#float = toward(this.#float, floor < swim ? 1 : 0, 7, dt);
    const bob = Math.sin(around.time * 1.9 + this.#gap * 5) * 0.012;
    this.y = Math.max(floor, swim) + bob * this.#float;
    this.mood = this.#float > 0.5 ? 'płynie' : 'idzie brzegiem';
    // Co jakiś czas zanurza dziób.
    this.#dip = this.#float > 0.9 && Math.sin(around.time * 0.37 + this.#gap * 4) > 0.86 ? 1 : 0;
    this.neck = toward(this.neck, this.#dip * 1.3, 4, dt);
    this.lean = toward(this.lean, this.#dip * 0.35, 4, dt);
    this.walkPose(this.#float > 0.5 ? 0 : dt);
    if (this.#float > 0.5) {
      const beat = around.time * (3 + this.speed * 4) + this.#gap;
      this.legs.forEach((leg, index) => {
        // W wodzie nogi wiosłują: szybkie odepchnięcie w tył i złożona płetwa w przód.
        const swing = Math.sin(beat + index * Math.PI);
        leg.reach(this.pose, 0.045 + 0.02 * Math.max(0, swing), swing * 0.07, 0.7 - 0.7 * swing, this.lean);
      });
      this.#wake -= dt * Math.max(0.25, this.speed);
      if (this.#wake < 0) {
        this.#wake = 0.6;
        around.ripple(x - Math.sin(yaw) * 0.25, z - Math.cos(yaw) * 0.25, 0.75, 0.32);
      }
    }
    this.part('ogon').y = Math.sin(around.time * 9 + this.#gap) * 0.25 * Math.max(0, Math.sin(around.time * 0.5 + this.#gap));
    this.wings();
  }
}

/** Zamknięta, gładka trasa stadka. Prowadzący czasem przystaje, a pozostałe trzymają odstęp. */
export class Route {
  readonly #points: { x: number; z: number }[] = [];
  readonly #lengths: number[] = [0];
  lead = 0;
  speed = 0;
  readonly #top: number;

  constructor(corners: readonly (readonly [number, number])[], top: number) {
    this.#top = top;
    const n = corners.length;
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [corners[(i + n - 1) % n], corners[i], corners[(i + 1) % n], corners[(i + 2) % n]];
      if (a === undefined || b === undefined || c === undefined || d === undefined) {
        continue;
      }
      for (let k = 0; k < 10; k++) {
        const t = k / 10;
        const mix = (axis: 0 | 1): number =>
          0.5 * (2 * b[axis] + (c[axis] - a[axis]) * t + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * t * t + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * t ** 3);
        this.#points.push({ x: mix(0), z: mix(1) });
      }
    }
    this.#points.forEach((point, index) => {
      const next = this.#points[(index + 1) % this.#points.length] ?? point;
      this.#lengths.push((this.#lengths[index] ?? 0) + Math.hypot(next.x - point.x, next.z - point.z));
    });
  }

  get length(): number {
    return this.#lengths.at(-1) ?? 1;
  }

  at(along: number): { x: number; z: number } {
    const far = ((along % this.length) + this.length) % this.length;
    let low = 0;
    let high = this.#lengths.length - 1;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((this.#lengths[middle] ?? 0) <= far) {
        low = middle;
      } else {
        high = middle;
      }
    }
    const a = this.#points[low] ?? { x: 0, z: 0 };
    const b = this.#points[(low + 1) % this.#points.length] ?? a;
    const share = (far - (this.#lengths[low] ?? 0)) / Math.max(1e-6, (this.#lengths[low + 1] ?? 1) - (this.#lengths[low] ?? 0));
    return { x: a.x + (b.x - a.x) * share, z: a.z + (b.z - a.z) * share };
  }

  update(dt: number, time: number, isHurried: boolean): void {
    const calm = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(time * 0.21));
    this.speed = toward(this.speed, this.#top * (isHurried ? 1.8 : calm), 1.4, dt);
    this.lead += this.speed * dt;
  }
}
