import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { Cave } from '../layout.js';
import { Model, type AtmosphereSource } from '../models.js';
import { shortestAngle, type Gait, type Obstacle } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { Pathfinder } from '../pathfinder.js';
import { MOL } from '../population.config.js';
import { createRandom } from '../random.js';
import { isInFrame, type ViewArea } from '../view.js';
import { isInRooms, MolBehaviour } from './molBehaviour.js';
import { MolGait } from './molGait.js';
import { Stroller } from './stroller.js';

const SEED = 7;

export const MOL_GAIT: Gait = {
  speed: MOL.walkSpeed,
  radius: 0.4,
  acceleration: 1.4,
  turnRate: 5,
  maxTurn: 2.2,
};

/** Mól w swoim domu. Chodzi także wtedy, gdy zasłania go dach jaskini. */
export class Mol {
  readonly meshes: AbstractMesh[];
  readonly stroller: Stroller;
  readonly behaviour: MolBehaviour;
  readonly obstacle: Obstacle;
  readonly #model: Model;
  readonly #gait: MolGait;
  readonly #grid: NavGrid;
  #yaw = 0;

  constructor(
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    pathfinder: Pathfinder,
    cave: Cave,
  ) {
    this.#grid = grid;
    this.#model = new Model('Mol', container, scene, atmosphere);
    this.meshes = this.#model.meshes;
    this.#gait = new MolGait(this.#model.node, this.#model.nodes);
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
    this.obstacle = { x: start.x, z: start.z, radius: 0.4 };
    this.#yaw = start.yaw;
  }

  update(dt: number, view: ViewArea): void {
    this.behaviour.update(dt);
    this.stroller.update(dt);
    const { walker, speed } = this.stroller;
    const turning = dt > 0 ? shortestAngle(this.#yaw, walker.yaw) / dt : 0;
    this.#yaw = walker.yaw;
    this.#gait.advance(dt, speed, turning);
    this.obstacle.x = walker.x;
    this.obstacle.z = walker.z;

    const { node } = this.#model;
    node.position.set(walker.x, walker.y, walker.z);
    node.rotation.y = walker.yaw;
    const isVisible = isInFrame(view, walker, 2);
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
}
