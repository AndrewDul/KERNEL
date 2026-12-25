import { shortestAngle, type Vec2 } from '../movement.js';
import type { MedusaConfig } from '../population.config.js';
import { between, type Random } from '../random.js';
import type { Order } from './medusaBrain.js';
import type { PatrolRoute } from './patrolRoute.js';

/** Zachowania MEDUSY. Nazwy odpowiadają klipom modelu. */
export type MedusaActivity = 'PATROL' | 'IDLE_HOVER' | 'SCAN';

/** Z tej odległości w metrach jednostka widzi zbliżające się wzniesienie. */
const LOOK_AHEAD = 1.6;
const CLIMB_RATE = 1.6;
/** Obrót: szybkość dochodzenia do kierunku lotu. */
const TURN_RATE = 2.2;

/** Droga omijająca ściany, zwały i dachy. Undefined, gdy nie da się dolecieć. */
export type FlightPath = (from: Vec2, to: Vec2) => readonly Vec2[] | undefined;

/** Lot poza trasą: przyspieszenie, promień dolotu i czas między kolejnymi planami drogi. */
const PURSUIT_FLIGHT = { acceleration: 2.6, arrive: 0.9, replan: 0.55, moved: 1.4 } as const;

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
  /** Rozkaz lotu poza trasą. Bez niego jednostka wraca na trasę i dalej krąży. */
  order: Order | undefined;
  /** Dodatkowe odsunięcie od sąsiadów w m/s. */
  readonly push: Vec2 = { x: 0, z: 0 };
  /** Od 0 do 1: ogłuszona jednostka opada, przechyla się i niczego nie robi. */
  limp = 0;
  isStunned = false;
  hasArrived = false;
  /** Jednostka leci poza swoją trasą. */
  isAway = false;
  path: FlightPath = () => undefined;
  #points: readonly Vec2[] = [];
  #planned: Vec2 | undefined;
  #untilPlan = 0;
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
    this.limp += ((this.isStunned ? 1 : 0) - this.limp) * (1 - Math.exp(-(this.isStunned ? 6 : 2.2) * dt));
    if (this.isStunned) {
      this.speed = 0;
      this.#activity = 'IDLE_HOVER';
      this.#timer = 1;
      this.#place();
      return;
    }
    if (this.order !== undefined || this.isAway) {
      this.#fly(dt);
      return;
    }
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

  /** Lot do celu rozkazu albo z powrotem na trasę patrolu. */
  #fly(dt: number): void {
    const { order } = this;
    this.isAway = true;
    const here = this.#here;
    let goal: Vec2;
    if (order === undefined) {
      this.#route.at(this.#travelled, this.#ahead);
      goal = { ...this.#ahead };
    } else {
      goal = order;
    }
    const left = Math.hypot(goal.x - here.x, goal.z - here.z);
    this.hasArrived = left < PURSUIT_FLIGHT.arrive || order?.speed === 0;
    if (order === undefined && left < PURSUIT_FLIGHT.arrive * 0.6) {
      // Powrót na trasę kończy się w miejscu, z którego jednostka ją opuściła.
      this.isAway = false;
      this.#points = [];
      this.#planned = undefined;
      this.#activity = 'PATROL';
      this.#timer = between(this.#random, this.#config.flyTime);
      return;
    }
    this.#plan(dt, goal);
    const [next] = this.#points;
    const target = next ?? goal;
    const dx = target.x - here.x;
    const dz = target.z - here.z;
    const distance = Math.hypot(dx, dz);
    if (next !== undefined && distance < 0.7) {
      this.#points = this.#points.slice(1);
    }
    const cruise = order?.speed ?? this.#cruise * 1.5;
    const wanted = this.hasArrived ? 0 : Math.min(cruise, 0.4 + left * 1.6);
    const change = PURSUIT_FLIGHT.acceleration * dt;
    this.speed += Math.max(-change, Math.min(change, wanted - this.speed));
    const isBlocked = this.#points.length === 0 && this.#planned === undefined;
    const pace = isBlocked || distance < 1e-3 ? 0 : (this.speed * dt) / distance;
    const x = here.x + dx * Math.min(1, pace) + this.push.x * dt;
    const z = here.z + dz * Math.min(1, pace) + this.push.z * dt;
    here.x = x;
    here.z = z;
    // Namierzonego Pixa śledzi wzrokiem, a w locie patrzy przed siebie.
    const heading =
      this.prey !== undefined
        ? Math.atan2(this.prey.x - here.x, this.prey.z - here.z)
        : distance > 0.2 && !this.hasArrived
          ? Math.atan2(dx, dz)
          : this.yaw + 0.9 * dt;
    const turn = shortestAngle(this.yaw, heading);
    const limit = 2.6 * dt;
    this.yaw += Math.max(-limit, Math.min(limit, turn));
    this.#activity = this.hasArrived || this.prey !== undefined ? 'SCAN' : 'PATROL';
    this.#bob = (this.#bob + dt / this.#bobPeriod) % 1;
    const ahead = 1.4;
    const ground = Math.max(
      this.#floorAt(here.x, here.z),
      this.#floorAt(here.x + Math.sin(this.yaw) * ahead, here.z + Math.cos(this.yaw) * ahead),
    );
    this.#height += (ground - this.#height) * (1 - Math.exp(-2.4 * dt));
    this.#place();
  }

  #plan(dt: number, goal: Vec2): void {
    this.#untilPlan -= dt;
    const old = this.#planned;
    const hasMoved =
      old === undefined || Math.hypot(old.x - goal.x, old.z - goal.z) > PURSUIT_FLIGHT.moved;
    if (!hasMoved || this.#untilPlan > 0) {
      return;
    }
    this.#untilPlan = PURSUIT_FLIGHT.replan;
    const points = this.path(this.#here, goal);
    if (points !== undefined) {
      this.#points = points;
      this.#planned = { x: goal.x, z: goal.z };
    }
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
    this.y =
      this.#height +
      flightHeight * (1 - 0.34 * this.limp) +
      Math.sin(this.#bob * 2 * Math.PI) * bobHeight * (1 - this.limp);
  }
}
