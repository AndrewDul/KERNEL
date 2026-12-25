import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { halt, type Puppet, type Script } from '../animation/script.js';
import { MOL_BODY, type Actor, type Body } from '../home/gestures.js';
import { deskSpot, MOL_FIT, workAtDesk } from '../home/deskScripts.js';
import type { Workstation } from '../home/workstation.js';
import type { Cave } from '../layout.js';
import { Model, requireNode, type AtmosphereSource } from '../models.js';
import { shortestAngle, type Gait, type Obstacle, type Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { Pathfinder } from '../pathfinder.js';
import { GAME_SCALE } from '../gameScale.js';
import { MOL } from '../population.config.js';
import { between, createRandom } from '../random.js';
import { isInFrame, type ViewArea } from '../view.js';
import { isInRooms, MolBehaviour } from './molBehaviour.js';
import { MolGait } from './molGait.js';
import { LEG_GAIN, LONG_BODY, LONG_GAIT, MolLegs, SHORT_GAIT, type LegKind } from './molLegs.js';
import type { SalvageModel } from '../salvage/salvageModel.js';
import { Stroller } from './stroller.js';

const SEED = 7;
const SIZE = GAME_SCALE.mol;
const RADIUS = 0.4 * SIZE;

export const MOL_GAIT: Gait = {
  speed: MOL.walkSpeed,
  radius: RADIUS,
  acceleration: 1.4,
  turnRate: 5,
  maxTurn: 2.2,
};

/** Prędkość obrotu w stronę rozmówcy w rad/s i największy obrót głowy siedzącego Patcha. */
const FACE_RATE = 2.4;
const HEAD_LIMIT = 0.9;

/** Poza domem ręce trzyma przy ciele, więc mieści się tam, gdzie Pix. */
const OUT_RADIUS = 0.56;

/** W scenkach fabuły Patch się spieszy. */
const STORY_SPEED = 1.25;
/** Prędkość spaceru po domu na długich nogach w m/s. */
const LONG_SPEED = 1.15;

/** Zajęcie Patcha przy meblu: dojście, scenka i sprzątanie po niej. */
export interface MolTask {
  id: string;
  spot: Vec2;
  /** Miejsce dla rozmówcy, gdy Patch siedzi albo leży między meblami. */
  talkSpot?: Vec2;
  /** Tyle razy Patch próbuje dojść od nowa, gdy ktoś zastawił drogę. */
  retries: number;
  play: (actor: Actor) => Script;
  /** Wywoływane raz: po scence albo gdy Patch nie doszedł. */
  onEnd: (hasPlayed: boolean) => void;
}

/** Własne zajęcia Patcha, z których rezygnuje bez żalu. */
const CASUAL = ['bench', 'bed', 'bookcase'];

/** Przerwa między zajęciami i między kolejnymi próbami dojścia, w sekundach. */
const TASK_EVERY = [35, 80] as const;
const RETRY_AFTER = 0.7;

/** Patch w swoim domu. Spaceruje, pracuje przy komputerze i zatrzymuje się do rozmowy. */
export class Mol {
  readonly meshes: AbstractMesh[];
  readonly stroller: Stroller;
  readonly behaviour: MolBehaviour;
  readonly obstacle: Obstacle;
  readonly #model: Model;
  readonly #gait: MolGait;
  readonly #legs: MolLegs;
  /** Wymiary ciała. Zmieniają się razem z nogami. */
  #body: Body = MOL_BODY;
  readonly #grid: NavGrid;
  readonly #desk: Workstation;
  readonly #puppet: Puppet;
  readonly #random = createRandom(SEED + 1);
  #yaw = 0;
  /** Rozmówca, w którego stronę Patch się odwraca. */
  #partner: Vec2 | undefined;
  #script: Script | undefined;
  #untilDesk: number;
  #workLeft = 0;
  #headYaw = 0;
  /** Wybiera zajęcie, gdy Patch ma wolną chwilę. */
  chooseTask: (() => MolTask | undefined) | undefined;
  #task: MolTask | undefined;
  #retries = 0;
  #untilTask: number;
  #isHurried = false;

  constructor(
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    pathfinder: Pathfinder,
    cave: Cave,
    desk: Workstation,
  ) {
    this.#grid = grid;
    this.#desk = desk;
    this.#model = new Model('Mol', container, scene, atmosphere, SIZE);
    this.meshes = this.#model.meshes;
    this.#gait = new MolGait(this.#model.node, this.#model.nodes, SIZE);
    this.#legs = new MolLegs(this.#model);
    const room = cave.rooms[0];
    if (room === undefined) {
      throw new Error(`Jaskinia ${cave.id} nie ma pokoi.`);
    }
    const start = {
      x: (room.minX + room.maxX) / 2,
      z: (room.minZ + room.maxZ) / 2,
      yaw: Math.PI / 4,
    };
    this.stroller = new Stroller(grid, pathfinder, start, MOL_GAIT, (x, z) =>
      this.#isOut || isInRooms(cave, x, z),
    );
    this.behaviour = new MolBehaviour(MOL, createRandom(SEED), this.stroller, cave);
    this.obstacle = { x: start.x, z: start.z, radius: RADIUS };
    this.#puppet = { walker: this.stroller.walker, lift: 0, pose: this.#gait.pose };
    this.#untilDesk = between(this.#random, MOL.deskEvery);
    this.#untilTask = between(this.#random, TASK_EVERY) / 2;
    this.#yaw = start.yaw;
  }

  get legs(): LegKind {
    return this.#legs.kind;
  }

  get hasLongLegs(): boolean {
    return this.#legs.hasLongLegs;
  }

  /** Dokłada nowe nogi do modelu. Zwraca ich siatki, żeby gra dodała je do cieni. */
  attachLegs(source: SalvageModel): readonly AbstractMesh[] {
    this.#legs.attach(source);
    this.meshes.push(...this.#legs.meshes);
    return this.#legs.meshes;
  }

  /** Zmienia nogi i od razu dopasowuje do nich wzrost, chód i sięganie. */
  setLegs(kind: LegKind): void {
    if (this.#legs.show(kind)) {
      const isLong = kind === 'new';
      this.#gait.refit(isLong ? LONG_GAIT : SHORT_GAIT, isLong ? LEG_GAIN : -LEG_GAIN);
      this.#body = isLong ? LONG_BODY : MOL_BODY;
      this.stroller.gait.speed = isLong ? LONG_SPEED : MOL.walkSpeed;
    }
  }

  /** Położenie kości w świecie, na przykład głowy do kadru rozmowy. */
  bone(name: string): Vector3 {
    return requireNode(this.#model.nodes, name).getAbsolutePosition();
  }

  /** Poza domem Patchem kieruje towarzysz Pixa, a nie domowe zajęcia. */
  guide: ((dt: number, view: ViewArea) => void) | undefined;
  #isOut = false;

  /** Wypuszcza Patcha z domu albo oddaje go domowym zajęciom. */
  get isOut(): boolean {
    return this.#isOut;
  }

  roam(isOut: boolean): void {
    this.#isOut = isOut;
    if (isOut) {
      this.#dropTask();
      if (this.#desk.user === 'mol') {
        this.#desk.user = undefined;
      }
      this.stroller.stop();
    }
    this.stroller.gait.radius = isOut ? OUT_RADIUS : RADIUS;
    this.stroller.gait.acceleration = isOut ? 4 : MOL_GAIT.acceleration;
    this.stroller.gait.maxTurn = isOut ? 4 : MOL_GAIT.maxTurn;
    this.#callSpeed(false);
  }

  /** Patch zajmuje krzesło przy komputerze albo właśnie z niego wstaje. */
  get isAtDesk(): boolean {
    return this.#script !== undefined && this.#task === undefined;
  }

  /** Miejsce dla rozmówcy Patcha, który jest zajęty przy meblu. */
  get talkSpot(): Vec2 | undefined {
    return this.#script === undefined ? undefined : this.#task?.talkSpot;
  }

  /** Patch ma skończyć: ktoś z nim rozmawia, czeka na mebel albo woła go gdzie indziej. */
  get isWanted(): boolean {
    return this.#isHurried;
  }

  get hasPartner(): boolean {
    return this.#partner !== undefined;
  }

  /** Prosi Patcha, żeby skończył bieżące zajęcie. */
  hurry(): void {
    this.#isHurried = true;
    this.#workLeft = 0;
    const task = this.#task;
    // Kto dopiero idzie do mebla, po prostu go zwalnia. Pix nie musi czekać, aż Patch dojdzie.
    if (task !== undefined && this.#script === undefined && CASUAL.includes(task.id)) {
      this.cancel(task);
      this.#isHurried = false;
    }
  }

  /** Tak szybko idzie, gdy woła go Pix, w m/s. */
  #callSpeed(isCalled: boolean): void {
    const own = this.#legs.kind === 'new' ? LONG_SPEED : MOL.walkSpeed;
    this.stroller.gait.speed = isCalled ? Math.max(own, 0.75) : own;
  }

  /** Wysyła Patcha od razu do podanego zajęcia. Zwraca false, gdy siedzi, leży albo pracuje. */
  send(task: MolTask): boolean {
    if (this.#script !== undefined) {
      this.hurry();
      return false;
    }
    this.#dropTask();
    if (this.#desk.user === 'mol') {
      this.#desk.user = undefined;
    }
    this.stroller.stop();
    this.#task = task;
    this.#retries = task.retries;
    this.#untilTask = 0;
    this.#callSpeed(true);
    return true;
  }

  /** Siedzi, leży albo pracuje przy meblu i musi najpierw skończyć. */
  get isOccupied(): boolean {
    return this.#script !== undefined;
  }

  /** Odgrywa scenkę fabuły od podanego miejsca. Patch musi być wtedy wolny. */
  act(from: Vec2 & { yaw: number }, play: (actor: Actor) => Script): void {
    if (this.#script !== undefined) {
      throw new Error('Patch jest jeszcze zajęty.');
    }
    this.#dropTask();
    if (this.#desk.user === 'mol') {
      this.#desk.user = undefined;
    }
    this.stroller.stop();
    const { walker } = this.stroller;
    Object.assign(walker, from, { y: this.#grid.floorHeight(from.x, from.z) ?? walker.y });
    halt(walker);
    this.#yaw = from.yaw;
    this.#gait.reset();
    this.#task = { id: 'story', spot: from, retries: 0, play, onEnd: () => undefined };
    this.#script = play({ who: 'mol', puppet: this.#puppet, body: { ...this.#body, walkSpeed: STORY_SPEED } });
  }

  /** Odwołuje Patcha, który jest jeszcze w drodze do podanego zajęcia. */
  cancel(task: MolTask): void {
    if (this.#task === task && this.#script === undefined) {
      this.stroller.stop();
      this.#untilTask = between(this.#random, TASK_EVERY);
      this.#dropTask();
    }
  }

  /** Zatrzymuje Patcha i odwraca go w stronę rozmówcy. Undefined kończy rozmowę. */
  attend(partner: Vec2 | undefined): void {
    this.#partner = partner;
    if (partner !== undefined) {
      this.stroller.stop();
    }
  }

  /** Prosi Patcha o zwolnienie krzesła. Zwraca true, gdy jest już wolne. */
  yieldSeat(): boolean {
    if (this.isAtDesk) {
      this.#workLeft = 0;
      return false;
    }
    if (this.#desk.user === 'mol') {
      this.#desk.user = undefined;
      this.stroller.stop();
    }
    return true;
  }

  /** Wysyła Patcha do komputera przy najbliższej okazji. */
  workSoon(): void {
    this.#untilDesk = 0;
  }

  update(dt: number, view: ViewArea): void {
    const { walker } = this.stroller;
    if (this.#script !== undefined) {
      if (this.#script.next(dt).done === true) {
        this.#script = undefined;
        this.#isHurried = false;
        this.#puppet.lift = 0;
        halt(walker);
        const task = this.#task;
        if (task === undefined) {
          this.#desk.user = undefined;
          this.#desk.screen.show('idle');
          this.#untilDesk = between(this.#random, MOL.deskEvery);
        } else {
          this.#task = undefined;
          this.#untilTask = between(this.#random, TASK_EVERY);
          task.onEnd(true);
        }
      }
    } else if (this.#partner !== undefined) {
      halt(walker);
      const wanted = Math.atan2(this.#partner.x - walker.x, this.#partner.z - walker.z);
      const turn = shortestAngle(walker.yaw, wanted);
      walker.yaw += Math.max(-FACE_RATE * dt, Math.min(FACE_RATE * dt, turn));
    } else if (this.#isOut) {
      this.guide?.(dt, view);
      this.stroller.update(dt);
    } else {
      this.#considerTask(dt);
      if (this.#task === undefined) {
        this.#considerDesk(dt);
        this.behaviour.update(dt);
      }
      this.stroller.update(dt);
    }
    const speed = this.stroller.speed;
    const turning = dt > 0 ? shortestAngle(this.#yaw, walker.yaw) / dt : 0;
    this.#yaw = walker.yaw;
    this.#gait.advance(dt, speed, turning);
    this.obstacle.x = walker.x;
    this.obstacle.z = walker.z;

    const { node } = this.#model;
    node.position.set(walker.x, walker.y + this.#puppet.lift, walker.z);
    node.rotation.y = walker.yaw;
    const isVisible = isInFrame(view, walker, 2 * SIZE);
    if (isVisible && !node.isEnabled()) {
      this.#gait.reset();
    }
    node.setEnabled(isVisible);
    if (isVisible) {
      this.#gait.apply(
        walker.velocityX,
        walker.velocityZ,
        (x, z) => this.#grid.floorHeight(x, z) ?? walker.y,
      );
    }
  }

  /** Patch idzie do wybranego zajęcia, a na miejscu zaczyna scenkę. */
  #considerTask(dt: number): void {
    this.#untilTask -= dt;
    if (this.#untilTask > 0 || this.stroller.isMoving || this.#desk.user === 'mol') {
      return;
    }
    if (this.#task === undefined) {
      this.#task = this.chooseTask?.();
      if (this.#task === undefined) {
        this.#untilTask = 10;
        return;
      }
      this.#retries = this.#task.retries;
    }
    const task = this.#task;
    const { walker } = this.stroller;
    if (Math.hypot(task.spot.x - walker.x, task.spot.z - walker.z) < 0.35 * SIZE) {
      this.#isHurried = false;
      this.#callSpeed(false);
      this.#script = task.play({ who: 'mol', puppet: this.#puppet, body: this.#body });
      return;
    }
    if (this.stroller.goTo(task.spot)) {
      return;
    }
    this.#retries--;
    this.#untilTask = RETRY_AFTER;
    if (this.#retries < 0) {
      this.#dropTask();
      this.#untilTask = 10;
    }
  }

  #dropTask(): void {
    const task = this.#task;
    this.#task = undefined;
    this.#callSpeed(false);
    task?.onEnd(false);
  }

  /** Co jakiś czas Patch idzie do komputera. Krzesło rezerwuje, zanim wyruszy. */
  #considerDesk(dt: number): void {
    this.#untilDesk -= dt;
    if (this.#untilDesk > 0 || this.stroller.isMoving) {
      return;
    }
    const spot = deskSpot(this.#desk, MOL_FIT.approach);
    const { walker } = this.stroller;
    if (this.#desk.user === 'mol') {
      if (Math.hypot(spot.x - walker.x, spot.z - walker.z) < 0.35 * SIZE) {
        this.#sitDown();
        return;
      }
      this.#desk.user = undefined;
      this.#untilDesk = 8;
      return;
    }
    if (this.#desk.user === undefined && this.stroller.goTo(spot)) {
      this.#desk.user = 'mol';
    } else {
      this.#untilDesk = 8;
    }
  }

  #sitDown(): void {
    this.#workLeft = between(this.#random, MOL.deskTime);
    const { pose, walker } = this.#puppet;
    const { seatBase, hopTime, walkSpeed } = this.#body;
    this.#script = workAtDesk(this.#puppet, this.#desk, { ...MOL_FIT, seatBase, hopTime, walkSpeed }, {
      onSeated: () => {
        this.#desk.screen.show('typing', { author: 'mol' });
      },
      wantsToStand: () => this.#partner === undefined && this.#workLeft <= 0,
      usesMouse: () => false,
      onWork: (dt) => {
        this.#workLeft -= dt;
        const partner = this.#partner;
        const turn =
          partner === undefined
            ? 0
            : shortestAngle(walker.yaw, Math.atan2(partner.x - walker.x, partner.z - walker.z));
        const wanted = Math.max(-HEAD_LIMIT, Math.min(HEAD_LIMIT, turn));
        this.#headYaw += (wanted - this.#headYaw) * (1 - Math.exp(-5 * dt));
        pose.headYaw += this.#headYaw;
        return partner === undefined;
      },
    });
  }
}
