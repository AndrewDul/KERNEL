import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { halt, type Puppet, type Script } from '../animation/script.js';
import { deskSpot, MOL_FIT, workAtDesk } from '../home/deskScripts.js';
import type { Workstation } from '../home/workstation.js';
import type { Cave } from '../layout.js';
import { Model, type AtmosphereSource } from '../models.js';
import { shortestAngle, type Gait, type Obstacle, type Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { Pathfinder } from '../pathfinder.js';
import { GAME_SCALE } from '../gameScale.js';
import { MOL } from '../population.config.js';
import { between, createRandom } from '../random.js';
import { isInFrame, type ViewArea } from '../view.js';
import { isInRooms, MolBehaviour } from './molBehaviour.js';
import { MolGait } from './molGait.js';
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

/** Prędkość obrotu w stronę rozmówcy w rad/s i największy obrót głowy siedzącego Móla. */
const FACE_RATE = 2.4;
const HEAD_LIMIT = 0.9;

/** Mól w swoim domu. Spaceruje, pracuje przy komputerze i zatrzymuje się do rozmowy. */
export class Mol {
  readonly meshes: AbstractMesh[];
  readonly stroller: Stroller;
  readonly behaviour: MolBehaviour;
  readonly obstacle: Obstacle;
  readonly #model: Model;
  readonly #gait: MolGait;
  readonly #grid: NavGrid;
  readonly #desk: Workstation;
  readonly #puppet: Puppet;
  readonly #random = createRandom(SEED + 1);
  #yaw = 0;
  /** Rozmówca, w którego stronę Mól się odwraca. */
  #partner: Vec2 | undefined;
  #script: Script | undefined;
  #untilDesk: number;
  #workLeft = 0;
  #headYaw = 0;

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
      isInRooms(cave, x, z),
    );
    this.behaviour = new MolBehaviour(MOL, createRandom(SEED), this.stroller, cave);
    this.obstacle = { x: start.x, z: start.z, radius: RADIUS };
    this.#puppet = { walker: this.stroller.walker, lift: 0, pose: this.#gait.pose };
    this.#untilDesk = between(this.#random, MOL.deskEvery);
    this.#yaw = start.yaw;
  }

  /** Mól zajmuje krzesło albo właśnie z niego wstaje. */
  get isAtDesk(): boolean {
    return this.#script !== undefined;
  }

  /** Zatrzymuje Móla i odwraca go w stronę rozmówcy. Undefined kończy rozmowę. */
  attend(partner: Vec2 | undefined): void {
    this.#partner = partner;
    if (partner !== undefined) {
      this.stroller.stop();
    }
  }

  /** Prosi Móla o zwolnienie krzesła. Zwraca true, gdy jest już wolne. */
  yieldSeat(): boolean {
    this.#workLeft = 0;
    if (this.#script !== undefined) {
      return false;
    }
    if (this.#desk.user === 'mol') {
      this.#desk.user = undefined;
      this.stroller.stop();
    }
    return true;
  }

  /** Wysyła Móla do komputera przy najbliższej okazji. */
  workSoon(): void {
    this.#untilDesk = 0;
  }

  update(dt: number, view: ViewArea): void {
    const { walker } = this.stroller;
    if (this.#script !== undefined) {
      if (this.#script.next(dt).done === true) {
        this.#script = undefined;
        this.#desk.user = undefined;
        this.#desk.screen.show('idle');
        this.#untilDesk = between(this.#random, MOL.deskEvery);
      }
    } else if (this.#partner !== undefined) {
      halt(walker);
      const wanted = Math.atan2(this.#partner.x - walker.x, this.#partner.z - walker.z);
      const turn = shortestAngle(walker.yaw, wanted);
      walker.yaw += Math.max(-FACE_RATE * dt, Math.min(FACE_RATE * dt, turn));
    } else {
      this.#considerDesk(dt);
      this.behaviour.update(dt);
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

  /** Co jakiś czas Mól idzie do komputera. Krzesło rezerwuje, zanim wyruszy. */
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
    this.#script = workAtDesk(this.#puppet, this.#desk, MOL_FIT, {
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
