import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { isInside, type Cave } from '../layout.js';
import { RUN_SPEED, shortestAngle, WALK_SPEED, type Vec2, type WalkGrid } from '../movement.js';
import type { ArcState, Order } from '../story/arc.js';
import { isInFrame, type ViewArea } from '../view.js';
import type { Mol } from './mol.js';

/** Odstępy podążania za Pixem w metrach. */
const FOLLOW = { near: 2.1, far: 3.4, hurry: 9, lost: 26 } as const;
/** Tak blisko groźnej Medusy Patch przerywa polecenie i szuka osłony. */
const FEAR = 7.5;
/** Tyle sekund po ustąpieniu zagrożenia wraca do polecenia. */
const CALM = 2.5;
const THINK = 0.55;
/** Pix, który idzie wprost na Patcha, dostaje od niego wolną drogę. */
const GIVE_WAY = 2.2;
/** W wąskim przejściu Patch tylko przysuwa się do ściany, z taką prędkością i na taką odległość od niej. */
const SIDE_STEP = { speed: 1.5, wall: 0.32, apart: 0.85 } as const;
/** Mniej wolnego miejsca oznacza korytarz albo drzwi. */
const TIGHT = 1.4;
const TRAIL = { step: 1.2, length: 60 } as const;
/** Najdalsza droga liczona naraz. Do domu trzeba czasem przejść przez cały Kosz. */
const LONG_WAY = 90000;

export type CompanionNews = 'home' | 'noWay' | 'noCover' | 'arrived';

export interface CompanionWorld {
  mol: Mol;
  arc: ArcState;
  grid: WalkGrid;
  home: Cave;
  pix: () => Vec2 & { velocityX: number; velocityZ: number };
  /** Medusy, które mogą zagrozić: tylko te, które teraz szukają albo ścigają. */
  threats: () => readonly Vec2[];
  /** Czy między miejscami stoi coś, co zasłania człowiekowi podobnemu wzrost. */
  isCovered: (from: Vec2, to: Vec2) => boolean;
  /** Pod dachem Medusy nie widzą nikogo. */
  isRoofed: (at: Vec2) => boolean;
  tell: (news: CompanionNews) => void;
}

/** Miejsca wokół punktu, od najbliższych. */
export function* around(center: Vec2, radii: readonly number[], turns = 14): Generator<Vec2> {
  for (const radius of radii) {
    for (let i = 0; i < turns; i++) {
      const angle = (i / turns) * 2 * Math.PI + radius;
      yield { x: center.x + Math.sin(angle) * radius, z: center.z + Math.cos(angle) * radius };
    }
  }
}

const distance = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);

/** Patch poza domem: sześć poleceń, ustępowanie z drogi i ucieczka przed Medusami. */
export class MolCompanion {
  readonly #world: CompanionWorld;
  readonly #trail: Vec2[] = [];
  #thinkIn = 0;
  /** Miejsce, do którego Patch teraz idzie, na przykład osłona. */
  #spot: Vec2 | undefined;
  #calmFor = CALM;
  #view: ViewArea | undefined;
  #tries = 0;
  isInDanger = false;
  /** Stanowisko pomocy, przy którym Patch potwierdza gotowość. */
  #post: { at: Vec2 & { yaw: number }; done: (isThere: boolean) => void; left: number } | undefined;

  constructor(world: CompanionWorld) {
    this.#world = world;
  }

  get isOut(): boolean {
    return this.#world.arc.mol.isOut;
  }

  get order(): Order {
    return this.#world.arc.mol.order;
  }

  /** Droga do wskazanego miejsca, żeby gra mogła ją narysować. */
  get route(): readonly Vec2[] {
    return this.order === 'goto' || this.order === 'help' ? this.#world.mol.stroller.route : [];
  }

  get target(): Vec2 | undefined {
    return this.order === 'goto' ? this.#spot : undefined;
  }

  /** Patch wychodzi z Pixem albo wraca do świata po wczytaniu. */
  start(at?: Vec2): void {
    const { mol, arc, grid } = this.#world;
    arc.mol.isOut = true;
    this.#hasLeft = false;
    this.#homeFor = 0;
    mol.roam(true);
    if (at !== undefined && grid.clearance(at.x, at.z) > 0.2) {
      Object.assign(mol.stroller.walker, at, { y: grid.floorHeight(at.x, at.z) ?? 0, velocityX: 0, velocityZ: 0 });
    } else {
      arc.mol.order = 'follow';
    }
  }

  /** Patch jest w domu i znów żyje po swojemu. */
  stop(at?: Vec2): void {
    const { mol, arc, grid } = this.#world;
    this.#release(false);
    arc.mol.isOut = false;
    arc.mol.order = 'follow';
    this.isInDanger = false;
    this.#spot = undefined;
    mol.stroller.stop();
    if (at !== undefined) {
      Object.assign(mol.stroller.walker, at, { y: grid.floorHeight(at.x, at.z) ?? 0, velocityX: 0, velocityZ: 0 });
    }
    mol.roam(false);
  }

  give(order: Exclude<Order, 'goto' | 'help'>): void {
    const { arc, mol, tell } = this.#world;
    this.#release(false);
    mol.stroller.stop();
    this.#spot = undefined;
    this.#thinkIn = 0;
    this.#tries = 0;
    arc.mol.order = order;
    if (order === 'hide') {
      const cover = this.#findCover();
      if (cover === undefined) {
        arc.mol.order = 'follow';
        tell('noCover');
        return;
      }
      this.#spot = cover;
      mol.stroller.goTo(cover);
    }
  }

  /** Wysyła Patcha we wskazane miejsce. Zwraca false, gdy nie ma tam drogi. */
  goTo(at: Vec2): boolean {
    const { arc, mol, tell } = this.#world;
    if (!mol.stroller.goTo(at, LONG_WAY)) {
      tell('noWay');
      return false;
    }
    this.#release(false);
    arc.mol.order = 'goto';
    this.#spot = { x: at.x, z: at.z };
    this.#tries = 0;
    return true;
  }

  /** Woła Patcha do stanowiska. Obietnica mówi, czy doszedł. */
  help(at: Vec2 & { yaw: number }, patience = 40): Promise<boolean> {
    this.#release(false);
    this.#world.arc.mol.order = 'help';
    this.#thinkIn = 0;
    return new Promise((done) => {
      this.#post = { at, done, left: patience };
    });
  }

  #release(isThere: boolean): void {
    const post = this.#post;
    this.#post = undefined;
    post?.done(isThere);
  }

  update(dt: number, view: ViewArea): void {
    const { mol, arc, pix } = this.#world;
    const { stroller } = mol;
    const { walker } = stroller;
    this.#view = view;
    this.#thinkIn -= dt;
    const prey = pix();
    this.#record(prey);
    arc.mol.x = walker.x;
    arc.mol.z = walker.z;
    this.#watch(dt);
    if (this.#settle(dt, prey)) {
      return;
    }
    const isThinking = this.#thinkIn <= 0;
    if (isThinking) {
      this.#thinkIn = THINK;
    }
    if (this.isInDanger) {
      stroller.gait.speed = RUN_SPEED * 1.04;
      if (isThinking && !stroller.isMoving) {
        this.#flee();
      }
      return;
    }
    switch (this.order) {
      case 'follow':
        this.#follow(prey, isThinking);
        break;
      case 'wait':
        this.#face(prey, dt);
        break;
      case 'hide':
      case 'goto':
        this.#travel(isThinking);
        break;
      case 'help':
        this.#assist(dt, isThinking);
        break;
      case 'home':
        this.#goHome(isThinking);
        break;
    }
    if (this.order !== 'help') {
      this.#giveWay(prey, dt);
    }
  }

  /** Obaj wrócili do domu, więc Patch zdejmuje plecak i znów żyje po swojemu. */
  #settle(dt: number, prey: Vec2): boolean {
    const { mol, home, tell } = this.#world;
    const isHome = (at: Vec2): boolean => home.rooms.some((room) => isInside(room, at.x, at.z, -0.4));
    const { walker } = mol.stroller;
    if (!isHome(walker)) {
      this.#hasLeft = true;
    }
    this.#homeFor = this.#hasLeft && this.order === 'follow' && isHome(walker) && isHome(prey) ? this.#homeFor + dt : 0;
    if (this.#homeFor < 1.2) {
      return false;
    }
    this.stop();
    tell('home');
    return true;
  }

  #hasLeft = false;
  #homeFor = 0;

  /** Zagrożenie przerywa polecenie, a po chwili spokoju Patch do niego wraca. */
  #watch(dt: number): void {
    const { mol, threats, isCovered, isRoofed } = this.#world;
    const { walker } = mol.stroller;
    const isSeen = !isRoofed(walker) && threats().some((at) => distance(at, walker) < FEAR && !isCovered(at, walker));
    if (isSeen) {
      this.#calmFor = 0;
      if (!this.isInDanger) {
        this.isInDanger = true;
        mol.stroller.stop();
        this.#thinkIn = 0;
      }
      return;
    }
    this.#calmFor += dt;
    if (this.isInDanger && this.#calmFor > CALM) {
      this.isInDanger = false;
      this.#thinkIn = 0;
      if (this.#spot !== undefined && this.order !== 'help') {
        mol.stroller.goTo(this.#spot, LONG_WAY);
      }
    }
  }

  /** Osłona, do której da się dojść i z której nie widać żadnej z groźnych Medus. */
  #findCover(): Vec2 | undefined {
    const { mol, grid, threats, isCovered, isRoofed } = this.#world;
    const { stroller } = mol;
    const from = threats();
    for (const at of around(stroller.walker, [2, 3.5, 5, 7, 9, 12, 15])) {
      if (grid.clearance(at.x, at.z) < 0.6) {
        continue;
      }
      // Bez znanego zagrożenia za osłonę służy dach albo miejsce blisko wysokiej sterty.
      const isSafe =
        isRoofed(at) ||
        (from.length > 0
          ? from.every((threat) => isCovered(threat, at))
          : [...around(at, [2.4, 3.4], 6)].filter((side) => isCovered(side, at)).length >= 1);
      if (isSafe && stroller.goTo(at)) {
        stroller.stop();
        return at;
      }
    }
    return undefined;
  }

  #flee(): void {
    const { mol, threats } = this.#world;
    const { stroller } = mol;
    const cover = this.#findCover();
    if (cover !== undefined) {
      stroller.goTo(cover);
      return;
    }
    // Bez osłony po prostu oddala się od najbliższej Medusy.
    const { walker } = stroller;
    const [near] = [...threats()].sort((a, b) => distance(a, walker) - distance(b, walker));
    if (near === undefined) {
      return;
    }
    const away = Math.atan2(walker.x - near.x, walker.z - near.z);
    for (const turn of [0, 0.6, -0.6, 1.2, -1.2]) {
      if (stroller.goTo({ x: walker.x + Math.sin(away + turn) * 6, z: walker.z + Math.cos(away + turn) * 6 })) {
        return;
      }
    }
  }

  #follow(prey: Vec2, isThinking: boolean): void {
    const { mol } = this.#world;
    const { stroller } = mol;
    const { walker } = stroller;
    const apart = distance(prey, walker);
    if (apart < FOLLOW.near) {
      stroller.stop();
    }
    const hurry = Math.min(1, Math.max(0, (apart - FOLLOW.far) / (FOLLOW.hurry - FOLLOW.far)));
    stroller.gait.speed = WALK_SPEED + (RUN_SPEED * 1.04 - WALK_SPEED) * hurry;
    if (apart <= FOLLOW.far || !isThinking) {
      return;
    }
    // Punkt śladu tuż za Pixem omija miejsce, w którym Pix stoi, więc Patch nie wchodzi mu w drogę.
    const recent = this.#trail.filter((point) => distance(point, prey) > FOLLOW.near);
    const goals = [recent.at(-1), recent[Math.floor(recent.length * 0.66)], recent[Math.floor(recent.length / 3)]];
    if (goals.some((goal) => goal !== undefined && stroller.goTo(goal))) {
      return;
    }
    if (apart > FOLLOW.lost && !this.#isSeen(walker)) {
      this.#catchUp(recent);
    }
  }

  /** Zgubiony Patch dogania Pixa jego śladem tylko poza kadrem, więc gracz nie widzi przeskoku. */
  #catchUp(recent: readonly Vec2[]): void {
    const { mol, grid } = this.#world;
    const spot = recent.filter((point) => !this.#isSeen(point)).at(-1);
    if (spot !== undefined) {
      mol.stroller.stop();
      Object.assign(mol.stroller.walker, spot, { y: grid.floorHeight(spot.x, spot.z) ?? 0, velocityX: 0, velocityZ: 0 });
    }
  }

  #isSeen({ x, z }: Vec2): boolean {
    const { grid } = this.#world;
    return this.#view !== undefined && isInFrame(this.#view, { x, y: grid.floorHeight(x, z) ?? 0, z }, 5);
  }

  #travel(isThinking: boolean): void {
    const { mol, arc, tell } = this.#world;
    const { stroller } = mol;
    const spot = this.#spot;
    stroller.gait.speed = this.order === 'hide' ? RUN_SPEED : WALK_SPEED * 1.25;
    if (spot === undefined) {
      arc.mol.order = 'wait';
      return;
    }
    if (distance(spot, stroller.walker) < 0.45) {
      if (this.order === 'goto') {
        arc.mol.order = 'wait';
        this.#spot = undefined;
        tell('arrived');
      }
      return;
    }
    if (isThinking && !stroller.isMoving && !stroller.goTo(spot, LONG_WAY) && ++this.#tries > 6) {
      arc.mol.order = 'wait';
      this.#spot = undefined;
      tell('noWay');
    }
  }

  #assist(dt: number, isThinking: boolean): void {
    const { mol, arc } = this.#world;
    const post = this.#post;
    const { stroller } = mol;
    if (post === undefined) {
      arc.mol.order = 'follow';
      return;
    }
    stroller.gait.speed = WALK_SPEED * 1.3;
    post.left -= dt;
    if (distance(post.at, stroller.walker) < 0.4) {
      this.#release(true);
      return;
    }
    if (post.left <= 0) {
      this.#release(false);
      return;
    }
    if (isThinking && !stroller.isMoving) {
      stroller.goTo(post.at, LONG_WAY);
    }
  }

  #goHome(isThinking: boolean): void {
    const { mol, home, tell } = this.#world;
    const { stroller } = mol;
    const { walker } = stroller;
    stroller.gait.speed = WALK_SPEED * 1.3;
    if (home.rooms.some((room) => isInside(room, walker.x, walker.z, -0.8))) {
      this.stop();
      tell('home');
      return;
    }
    const [room] = home.rooms;
    if (room !== undefined && isThinking && !stroller.isMoving) {
      this.#thinkIn = 2;
      stroller.goTo({ x: (room.minX + room.maxX) / 2, z: (room.minZ + room.maxZ) / 2 }, LONG_WAY);
    }
  }

  /** Ustępuje w drzwiach i w wąskim przejściu, gdy Pix idzie prosto na niego. */
  #giveWay(prey: Vec2 & { velocityX: number; velocityZ: number }, dt: number): void {
    const { mol, grid } = this.#world;
    const { stroller } = mol;
    const { walker } = stroller;
    const dx = walker.x - prey.x;
    const dz = walker.z - prey.z;
    const apart = Math.hypot(dx, dz);
    const speed = Math.hypot(prey.velocityX, prey.velocityZ);
    if (apart > GIVE_WAY || speed < 0.4) {
      return;
    }
    const facing = (dx * prey.velocityX + dz * prey.velocityZ) / (apart * speed + 1e-6);
    if (grid.clearance(walker.x, walker.z) < TIGHT) {
      if (facing > -0.4) {
        this.#sideStep(prey, speed, dt);
      }
      return;
    }
    if (stroller.isMoving || facing < 0.5) {
      return;
    }
    const ahead = Math.atan2(prey.velocityX, prey.velocityZ);
    for (const turn of [1.3, -1.3, 0.9, -0.9, 0]) {
      const spot = { x: walker.x + Math.sin(ahead + turn) * 1.9, z: walker.z + Math.cos(ahead + turn) * 1.9 };
      if (grid.clearance(spot.x, spot.z) > 0.55 && stroller.goTo(spot)) {
        stroller.gait.speed = RUN_SPEED;
        return;
      }
    }
  }

  /** Przysuwa się bokiem do ściany po tej stronie, po której już stoi, aż Pix ma którędy przejść. */
  #sideStep(prey: Vec2 & { velocityX: number; velocityZ: number }, speed: number, dt: number): void {
    const { mol, grid } = this.#world;
    const { walker } = mol.stroller;
    const [sideX, sideZ] = [prey.velocityZ / speed, -prey.velocityX / speed];
    const off = (walker.x - prey.x) * sideX + (walker.z - prey.z) * sideZ;
    if (Math.abs(off) > SIDE_STEP.apart) {
      return;
    }
    mol.stroller.stop();
    const step = SIDE_STEP.speed * dt;
    const room = (way: number): number => grid.clearance(walker.x + sideX * way * step, walker.z + sideZ * way * step);
    const near = off < 0 ? -1 : 1;
    const way = [near, -near].find((sign) => room(sign) > SIDE_STEP.wall);
    if (way === undefined || (way !== near && Math.abs(off) > 0.15)) {
      return;
    }
    walker.x += sideX * way * step;
    walker.z += sideZ * way * step;
  }

  #face(prey: Vec2, dt: number): void {
    const { walker } = this.#world.mol.stroller;
    const turn = shortestAngle(walker.yaw, Math.atan2(prey.x - walker.x, prey.z - walker.z));
    if (Math.abs(turn) > 0.7 && !this.#world.mol.stroller.isMoving) {
      walker.yaw += Math.sign(turn) * 1.4 * dt;
    }
  }

  #record({ x, z }: Vec2): void {
    const last = this.#trail.at(-1);
    if ((last !== undefined && distance(last, { x, z }) < TRAIL.step) || this.#world.grid.clearance(x, z) < 0.45) {
      return;
    }
    this.#trail.push({ x, z });
    if (this.#trail.length > TRAIL.length) {
      this.#trail.shift();
    }
  }
}

/** Czy teren zasłania prostą między dwoma miejscami na wysokości oczu. */
export function isBlockedView(from: Vec2, to: Vec2, height: (x: number, z: number) => number, top: number, eye?: Vector3): boolean {
  const length = distance(from, to);
  const start = eye?.y ?? top;
  for (let along = 0.6; along < length - 0.4; along += 0.35) {
    const share = along / length;
    if (height(from.x + (to.x - from.x) * share, from.z + (to.z - from.z) * share) > start + (top - start) * share) {
      return true;
    }
  }
  return false;
}
