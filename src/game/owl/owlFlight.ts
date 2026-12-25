import { shortestAngle, type Vec2 } from '../movement.js';
import { PERCHED, type OwlPose } from './owlPose.js';

/** Lot sowy. Metry i sekundy, wartości robocze do strojenia. */
export const OWL = {
  /** Miejsce przy Pixie: w bok i za nim. */
  side: 1.15,
  behind: 0.75,
  height: 2.05,
  indoors: 1.75,
  /** Zapas nad stertami, przez które sowa przelatuje. */
  clearance: 0.8,
  speed: 5.6,
  hurry: 9,
  /** Po tylu sekundach postoju Pixa sowa siada, a gdy odejdzie dalej, znów leci. */
  restAfter: 5,
  takeOff: 3.4,
  /** Dalej niż tyle od Pixa sowa pojawia się od razu bliżej, poza kadrem. */
  lost: 26,
  /** Zasięg wykrywania Medus, czas gaśnięcia znacznika i odległość ostrzeżenia. */
  sight: 24,
  memory: 5,
  warnRange: 11,
} as const;

export type OwlMode = 'home' | 'follow' | 'land' | 'perch' | 'leave';

export interface OwlWorld {
  floorAt: (x: number, z: number) => number;
  surfaceAt: (x: number, z: number) => number;
  isIndoors: (x: number, z: number) => boolean;
  /** Punkt na drodze Pixa. Prowadzi sowę przez wejścia do jaskiń. */
  behindPix: (distance: number) => Vec2;
  /** Wolne miejsce na podłodze obok Pixa. */
  landing: (near: Vec2) => Vec2 | undefined;
}

export interface PixState extends Vec2 {
  y: number;
  yaw: number;
  speed: number;
}

/** Decyzje i ruch sowy. Bez sceny, więc da się go sprawdzić w testach. */
export class OwlFlight {
  mode: OwlMode = 'home';
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  readonly velocity = { x: 0, y: 0, z: 0 };
  readonly pose: OwlPose = { ...PERCHED };
  /** Miejsce odpoczynku w domu Patcha. */
  perch = { x: 0, y: 0, z: 0, yaw: 0 };
  readonly #world: OwlWorld;
  #still = 0;
  #time = 0;
  #phase = 0;
  #effort = 0;
  #spot: Vec2 | undefined;
  #leaveTime = 0;

  constructor(world: OwlWorld) {
    this.#world = world;
  }

  get isAirborne(): boolean {
    return this.mode === 'follow' || this.mode === 'land' || this.mode === 'leave';
  }

  /** Odpoczywa na swoim miejscu w domu Patcha. */
  goHome(): void {
    this.mode = 'home';
    Object.assign(this, { x: this.perch.x, y: this.perch.y, z: this.perch.z, yaw: this.perch.yaw });
    Object.assign(this.velocity, { x: 0, y: 0, z: 0 });
    Object.assign(this.pose, PERCHED);
  }

  /** Zaczyna lecieć za Pixem z miejsca, w którym teraz jest. */
  follow(): void {
    this.mode = 'follow';
    this.#still = 0;
  }

  /** Przywołana sowa nadlatuje spoza kadru, a pod dachem drogą Pixa. */
  call(pix: PixState): void {
    const { isIndoors, behindPix, floorAt } = this.#world;
    if (Math.hypot(this.x - pix.x, this.z - pix.z) > 9) {
      if (isIndoors(pix.x, pix.z)) {
        const { x, z } = behindPix(6);
        Object.assign(this, { x, z, y: floorAt(x, z) + OWL.indoors });
      } else {
        // Z góry ekranu, czyli od strony −X i −Z.
        Object.assign(this, { x: pix.x - 9, z: pix.z - 7, y: pix.y + 8 });
      }
      Object.assign(this.velocity, { x: 0, y: 0, z: 0 });
    }
    this.follow();
  }

  /** Odesłana sowa odlatuje w górę i czeka w domu. */
  dismiss(): void {
    if (this.mode !== 'home') {
      this.mode = 'leave';
      this.#leaveTime = 0;
    }
  }

  update(dt: number, pix: PixState, threat?: Vec2): void {
    this.#time += dt;
    this.#still = pix.speed > 0.25 || threat !== undefined ? 0 : this.#still + dt;
    const distance = Math.hypot(this.x - pix.x, this.z - pix.z);
    switch (this.mode) {
      case 'home':
        this.#idle(dt, distance < 5 ? pix : undefined);
        return;
      case 'perch':
        this.#idle(dt, pix);
        if (distance > OWL.takeOff || threat !== undefined) {
          this.follow();
        }
        return;
      case 'land':
        this.#land(dt, pix);
        return;
      case 'leave':
        this.#leave(dt);
        return;
      case 'follow':
        this.#follow(dt, pix, distance, threat);
    }
  }

  #follow(dt: number, pix: PixState, distance: number, threat: Vec2 | undefined): void {
    const { isIndoors, behindPix, floorAt, landing } = this.#world;
    if (distance > OWL.lost) {
      this.call(pix);
    }
    const isInside = isIndoors(this.x, this.z) || isIndoors(pix.x, pix.z);
    const drift = Math.sin(this.#time * 0.7) * 0.35;
    let goal: Vec2;
    if (isInside) {
      goal = behindPix(1.6);
    } else {
      const { sin, cos } = Math;
      const side = OWL.side + drift * 0.4;
      goal = {
        x: pix.x - cos(pix.yaw) * side - sin(pix.yaw) * OWL.behind,
        z: pix.z + sin(pix.yaw) * side - cos(pix.yaw) * OWL.behind,
      };
    }
    const base = floorAt(goal.x, goal.z);
    const height = isInside
      ? Math.max(base, floorAt(this.x, this.z)) + OWL.indoors
      : Math.max(pix.y + OWL.height, this.#ridge(goal) + OWL.clearance);
    // Przed wysoką stertą sowa najpierw się wznosi, a dopiero potem leci dalej.
    const isLow = !isInside && this.y < height - OWL.clearance;
    const limit = isLow ? 0.9 : distance > 7 ? OWL.hurry : OWL.speed;
    this.#steer(dt, { ...goal, y: height + 0.12 * Math.sin(this.#time * 1.9) }, limit);
    // W zawisie patrzy na zagrożenie, a w spokoju tam, gdzie idzie Pix.
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const look =
      threat !== undefined
        ? Math.atan2(threat.x - this.x, threat.z - this.z)
        : speed > 0.9
          ? Math.atan2(this.velocity.x, this.velocity.z)
          : pix.yaw;
    this.#turn(dt, look);
    if (this.#still > OWL.restAfter && distance < 3) {
      this.#spot = landing({ x: this.x, z: this.z });
      if (this.#spot !== undefined) {
        this.mode = 'land';
      } else {
        this.#still = 0;
      }
    }
  }

  /** Najwyższa sterta między sową a celem i kawałek przed nią. */
  #ridge(goal: Vec2): number {
    const { surfaceAt } = this.#world;
    let top = -Infinity;
    for (let i = 0; i <= 6; i++) {
      const share = i / 5;
      top = Math.max(
        top,
        surfaceAt(this.x + (goal.x - this.x) * share, this.z + (goal.z - this.z) * share),
      );
    }
    return top;
  }

  #land(dt: number, pix: PixState): void {
    const spot = this.#spot;
    if (spot === undefined || this.#still === 0) {
      this.follow();
      return;
    }
    const floor = this.#world.floorAt(spot.x, spot.z);
    const flat = Math.hypot(spot.x - this.x, spot.z - this.z);
    // Najpierw nad miejsce, potem pionowo w dół.
    const height = floor + Math.min(1.4, Math.max(0, flat - 0.12) * 2.2);
    this.#steer(dt, { ...spot, y: height }, 2.2);
    this.#turn(dt, Math.atan2(pix.x - this.x, pix.z - this.z));
    if (flat < 0.1 && this.y - floor < 0.05) {
      this.y = floor;
      this.mode = 'perch';
      Object.assign(this.velocity, { x: 0, y: 0, z: 0 });
    }
  }

  #leave(dt: number): void {
    this.#leaveTime += dt;
    this.#steer(dt, { x: this.x - 5, z: this.z - 4, y: this.y + 5 }, OWL.speed);
    this.#turn(dt, Math.atan2(this.velocity.x, this.velocity.z));
    if (this.#leaveTime > 3) {
      this.goHome();
    }
  }

  /** Siedzi, od czasu do czasu obraca głowę, a na Pixa patrzy najchętniej. */
  #idle(dt: number, pix: PixState | undefined): void {
    const beat = this.#time % 9;
    const look =
      pix !== undefined && beat < 5.5
        ? Math.max(-1.6, Math.min(1.6, shortestAngle(this.yaw, Math.atan2(pix.x - this.x, pix.z - this.z))))
        : 0.9 * Math.sin(this.#time * 0.9);
    const pitch = pix !== undefined && beat < 5.5 ? -0.28 : 0.05;
    this.#ease(dt, { ...PERCHED, headYaw: look, headPitch: pitch }, 5);
  }

  #steer(dt: number, goal: { x: number; y: number; z: number }, limit: number): void {
    const { velocity } = this;
    const pull = 3.4;
    const drag = 2.9;
    velocity.x += ((goal.x - this.x) * pull - velocity.x * drag) * dt;
    velocity.z += ((goal.z - this.z) * pull - velocity.z * drag) * dt;
    velocity.y += ((goal.y - this.y) * 5 - velocity.y * 3.6) * dt;
    const flat = Math.hypot(velocity.x, velocity.z);
    if (flat > limit) {
      velocity.x *= limit / flat;
      velocity.z *= limit / flat;
    }
    velocity.y = Math.max(-3.5, Math.min(4.5, velocity.y));
    this.x += velocity.x * dt;
    this.z += velocity.z * dt;
    this.y = Math.max(this.#world.floorAt(this.x, this.z), this.y + velocity.y * dt);
    this.#fly(dt, Math.min(flat, limit), velocity.y);
  }

  /** Machanie: mocne w zawisie i na wznoszeniu, a w szybkim locie długie szybowanie. */
  #fly(dt: number, speed: number, climb: number): void {
    const cruise = Math.min(1, speed / 3.2);
    const isGliding = cruise > 0.75 && climb < 0.35 && this.#time % 3.4 > 1.3;
    const wanted = isGliding ? 0.08 : 0.95 - 0.3 * cruise + Math.max(0, climb) * 0.12;
    this.#effort += (wanted - this.#effort) * (1 - Math.exp(-5 * dt));
    this.#phase += dt * (2.5 - 0.5 * cruise + Math.max(0, climb) * 0.3) * 2 * Math.PI;
    const amplitude = 0.75 * this.#effort;
    this.pose.flap = 0.12 + amplitude * Math.sin(this.#phase);
    this.pose.flapTip = amplitude * 1.1 * Math.sin(this.#phase - 1);
    this.#ease(
      dt,
      {
        ...this.pose,
        fold: 0,
        pitch: 0.32 + 0.72 * cruise - Math.max(0, climb) * 0.08,
        tuck: 0.35 + 0.65 * cruise,
        headYaw: 0,
        headPitch: 0.08,
      },
      4,
    );
  }

  #turn(dt: number, yaw: number): void {
    const turn = shortestAngle(this.yaw, yaw);
    const step = turn * (1 - Math.exp(-4.5 * dt));
    this.yaw += step;
    const bank = dt > 0 ? Math.max(-0.55, Math.min(0.55, (-step / dt) * 0.16)) : 0;
    this.pose.bank += (bank - this.pose.bank) * (1 - Math.exp(-5 * dt));
  }

  #ease(dt: number, goal: OwlPose, rate: number): void {
    const share = 1 - Math.exp(-rate * dt);
    for (const key of ['fold', 'pitch', 'tuck', 'headYaw', 'headPitch'] as const) {
      this.pose[key] += (goal[key] - this.pose[key]) * share;
    }
    if (goal.fold === 1) {
      for (const key of ['flap', 'flapTip', 'bank'] as const) {
        this.pose[key] *= 1 - share;
      }
    }
  }
}

/** Medusa widziana przez sowę. Po utracie sygnału znacznik blednie. */
export interface Spotted extends Vec2 {
  y: number;
  /** Od 1 (świeży) do 0 (nieaktualny). */
  fade: number;
}

/** Pamięć zwiadu: ostatnie potwierdzone miejsca Medus, a nie ich bieżące położenie. */
export class OwlWatch {
  readonly #seen = new Map<number, { x: number; y: number; z: number; age: number }>();

  /** `from` to położenie aktywnej sowy albo undefined, gdy odpoczywa. */
  update(
    dt: number,
    from: Vec2 | undefined,
    units: readonly { x: number; y: number; z: number }[],
  ): void {
    for (const [index, mark] of this.#seen) {
      mark.age += dt;
      if (mark.age > OWL.memory) {
        this.#seen.delete(index);
      }
    }
    if (from === undefined) {
      return;
    }
    for (const [index, { x, y, z }] of units.entries()) {
      if (Math.hypot(x - from.x, z - from.z) <= OWL.sight) {
        this.#seen.set(index, { x, y, z, age: 0 });
      }
    }
  }

  get spotted(): Spotted[] {
    return [...this.#seen.values()].map(({ x, y, z, age }) => ({
      x,
      y,
      z,
      fade: 1 - age / OWL.memory,
    }));
  }

  /** Najbliższa widziana teraz Medusa, przed którą warto ostrzec. */
  threatTo(pix: Vec2): Vec2 | undefined {
    return [...this.#seen.values()]
      .filter(({ x, z, age }) => age < 0.5 && Math.hypot(x - pix.x, z - pix.z) < OWL.warnRange)
      .sort(
        (a, b) => Math.hypot(a.x - pix.x, a.z - pix.z) - Math.hypot(b.x - pix.x, b.z - pix.z),
      )[0];
  }
}
