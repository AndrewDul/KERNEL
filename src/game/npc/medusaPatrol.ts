import { shortestAngle, type Vec2 } from '../movement.js';
import type { MedusaConfig } from '../population.config.js';
import { between, type Random } from '../random.js';
import type { PatrolRoute } from './patrolRoute.js';

/** Zachowania MEDUSY. Nazwy odpowiadają klipom modelu. */
export type MedusaActivity = 'PATROL' | 'IDLE_HOVER' | 'SCAN';

/** Z tej odległości w metrach jednostka widzi zbliżające się wzniesienie. */
const LOOK_AHEAD = 1.6;
const CLIMB_RATE = 1.6;
/** Obrót: szybkość dochodzenia do kierunku lotu. */
const TURN_RATE = 2.2;

/** Tyle sekund jednostka skanuje jeszcze po tym, jak Pix jej uciekł. */
const SEARCH_TIME = 1.5;

/** Lot jednej MEDUSY po własnej pętli z postojami na skanowanie. */
export class MedusaPatrol {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  /** Bieżąca prędkość w m/s. */
  speed = 0;
  /** Namierzony Pix. Jednostka zawisa wtedy w miejscu i obraca się za nim. */
  prey: Vec2 | undefined;
  readonly #config: MedusaConfig;
  readonly #route: PatrolRoute;
  readonly #random: Random;
  readonly #floorAt: (x: number, z: number) => number;
  readonly #cruise: number;
  readonly #bobPeriod: number;
  readonly #here: Vec2 = { x: 0, z: 0 };
  readonly #ahead: Vec2 = { x: 0, z: 0 };
  #activity: MedusaActivity = 'PATROL';
  #hasScanned = false;
  #timer: number;
  #travelled: number;
  #height: number;
  #bob: number;

  constructor(
    config: MedusaConfig,
    route: PatrolRoute,
    random: Random,
    floorAt: (x: number, z: number) => number,
  ) {
    this.#config = config;
    this.#route = route;
    this.#random = random;
    this.#floorAt = floorAt;
    this.#cruise = between(random, config.speed);
    this.#bobPeriod = between(random, config.bobPeriod);
    this.#bob = random();
    this.#travelled = random() * route.length;
    // Pierwszy postój wypada każdej jednostce w innym momencie.
    this.#timer = random() * config.flyTime[1];
    this.speed = this.#cruise;
    this.#locate();
    this.#height = this.#ground();
    this.yaw = this.#heading();
    this.#place();
  }

  get activity(): MedusaActivity {
    return this.#activity;
  }

  update(dt: number): void {
    if (this.prey !== undefined) {
      this.#activity = 'SCAN';
      this.#timer = SEARCH_TIME;
    }
    this.#timer -= dt;
    if (this.#timer <= 0) {
      this.#changeActivity();
    }
    const turn = shortestAngle(this.yaw, this.#heading());
    const limit = ((this.#config.turnSpeed * Math.PI) / 180) * dt;
    if (this.#activity === 'PATROL' || this.speed > 0.05 || this.prey !== undefined) {
      this.yaw += Math.max(-limit, Math.min(limit, turn * (1 - Math.exp(-TURN_RATE * dt))));
    }
    // W ostrym zakręcie zwalnia, żeby nie lecieć bokiem.
    const wanted =
      this.#activity === 'PATROL' ? this.#cruise * Math.max(0.25, Math.cos(turn)) : 0;
    const change = this.#config.acceleration * dt;
    this.speed += Math.max(-change, Math.min(change, wanted - this.speed));
    this.#travelled += this.speed * dt;
    this.#bob = (this.#bob + dt / this.#bobPeriod) % 1;
    this.#locate();
    this.#height += (this.#ground() - this.#height) * (1 - Math.exp(-CLIMB_RATE * dt));
    this.#place();
  }

  #changeActivity(): void {
    const { flyTime, hoverTime, scanTime } = this.#config;
    if (this.#activity === 'PATROL') {
      this.#activity = 'IDLE_HOVER';
      this.#hasScanned = false;
      // Zanim zacznie się zawis, jednostka musi jeszcze wyhamować.
      this.#timer = this.speed / this.#config.acceleration + between(this.#random, hoverTime);
    } else if (this.#activity === 'IDLE_HOVER' && !this.#hasScanned) {
      this.#activity = 'SCAN';
      this.#hasScanned = true;
      this.#timer = between(this.#random, scanTime);
    } else if (this.#activity === 'SCAN') {
      this.#activity = 'IDLE_HOVER';
      this.#timer = between(this.#random, hoverTime);
    } else {
      this.#activity = 'PATROL';
      this.#timer = between(this.#random, flyTime);
    }
  }

  #locate(): void {
    this.#route.at(this.#travelled, this.#here);
    this.#route.at(this.#travelled + LOOK_AHEAD * 0.4, this.#ahead);
  }

  #heading(): number {
    if (this.prey !== undefined) {
      return Math.atan2(this.prey.x - this.x, this.prey.z - this.z);
    }
    return Math.atan2(this.#ahead.x - this.#here.x, this.#ahead.z - this.#here.z);
  }

  /** Najwyższe podłoże pod jednostką i tuż przed nią. */
  #ground(): number {
    const { x, z } = this.#here;
    let ground = this.#floorAt(x, z);
    const point: Vec2 = { x, z };
    for (let reach = 0.8; reach <= LOOK_AHEAD; reach += 0.8) {
      this.#route.at(this.#travelled + reach, point);
      ground = Math.max(ground, this.#floorAt(point.x, point.z));
    }
    return ground;
  }

  #place(): void {
    this.x = this.#here.x;
    this.z = this.#here.z;
    const { flightHeight, bobHeight } = this.#config;
    this.y = this.#height + flightHeight + Math.sin(this.#bob * 2 * Math.PI) * bobHeight;
  }
}
