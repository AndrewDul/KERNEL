import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { GAME_SCALE } from '../gameScale.js';
import { Model, type AtmosphereSource } from '../models.js';
import {
  RUN_SPEED,
  shortestAngle,
  WALK_SPEED,
  type Gait,
  type Vec2,
  type WalkGrid,
} from '../movement.js';
import { MolGait } from '../npc/molGait.js';
import { Stroller } from '../npc/stroller.js';
import type { Pathfinder } from '../pathfinder.js';
import { isInFrame, type ViewArea } from '../view.js';

const SIZE = GAME_SCALE.mol;
/** Mól rusza, gdy Pix odejdzie dalej niż `far`, i staje w odległości `near`. */
const FOLLOW = { near: 2.4, far: 4.6 } as const;
/** Przy tej odległości od Pixa Mól idzie najszybciej. */
const HURRY = 12;
/** Najkrótszy odstęp między szukaniem trasy w sekundach. */
const THINK = 0.8;
/** Ślad Pixa: odstęp punktów w metrach i ich liczba. Prowadzi Móla, gdy droga wprost jest za długa. */
const TRAIL = { step: 1.5, length: 40 } as const;
const GAIT: Gait = {
  speed: WALK_SPEED,
  radius: 0.4 * SIZE,
  acceleration: 3,
  turnRate: 5,
  maxTurn: 2.6,
};
/** Mól stojący przy Pixie odwraca się w jego stronę dopiero przy większym kącie. */
const LOOK = { angle: 0.7, rate: 1.6 } as const;

/** Mól we wsi. Trzyma się blisko Pixa i nie zastawia mu drogi. */
export class Companion {
  readonly casters: AbstractMesh[] = [];

  /** Położenie stóp Móla. */
  get position(): Vector3 {
    return this.#model.node.position;
  }

  readonly stroller: Stroller;
  readonly #model: Model;
  readonly #gait: MolGait;
  readonly #grid: WalkGrid;
  readonly #trail: Vec2[] = [];
  #thinkIn = 0;
  #yaw: number;

  constructor(
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: WalkGrid,
    pathfinder: Pathfinder,
    pix: Vec2 & { yaw: number },
  ) {
    this.#grid = grid;
    this.#model = new Model('Mol', container, scene, atmosphere, SIZE);
    this.#gait = new MolGait(this.#model.node, this.#model.nodes, SIZE);
    const start = besides(grid, pix);
    this.stroller = new Stroller(grid, pathfinder, start, GAIT, () => true);
    this.#yaw = start.yaw;
  }

  update(dt: number, pix: Vec2, view: ViewArea): void {
    const { walker, gait } = this.stroller;
    this.#record(pix);
    const distance = Math.hypot(pix.x - walker.x, pix.z - walker.z);
    this.#thinkIn -= dt;
    if (distance > FOLLOW.far && this.#thinkIn <= 0) {
      this.#thinkIn = THINK;
      this.#follow(pix, view);
    } else if (distance < FOLLOW.near) {
      this.stroller.stop();
    }
    const hurry = Math.min(
      1,
      Math.max(0, (distance - FOLLOW.far) / (HURRY - FOLLOW.far)),
    );
    gait.speed = WALK_SPEED + (RUN_SPEED - WALK_SPEED) * hurry;
    this.stroller.update(dt);
    if (!this.stroller.isMoving && distance < HURRY) {
      const turn = shortestAngle(
        walker.yaw,
        Math.atan2(pix.x - walker.x, pix.z - walker.z),
      );
      if (Math.abs(turn) > LOOK.angle) {
        walker.yaw += Math.sign(turn) * LOOK.rate * dt;
      }
    }
    this.#gait.advance(
      dt,
      this.stroller.speed,
      dt > 0 ? shortestAngle(this.#yaw, walker.yaw) / dt : 0,
    );
    this.#yaw = walker.yaw;
    this.#show(view);
  }

  #show(view: ViewArea): void {
    const { walker } = this.stroller;
    const { node, meshes } = this.#model;
    node.position.set(walker.x, walker.y, walker.z);
    node.rotation.y = walker.yaw;
    const isVisible = isInFrame(view, walker, 3 * SIZE);
    if (isVisible !== node.isEnabled()) {
      this.#gait.reset();
      node.setEnabled(isVisible);
    }
    this.casters.length = 0;
    if (isVisible) {
      this.casters.push(...meshes);
      this.#gait.apply(
        walker.velocityX,
        walker.velocityZ,
        (x, z) => this.#grid.floorHeight(x, z) ?? walker.y,
      );
    }
  }

  /** Idzie prosto do Pixa, a gdy to za daleko, do najbliższego osiągalnego punktu jego śladu. */
  #follow(pix: Vec2, view: ViewArea): void {
    const { walker } = this.stroller;
    const recent = this.#trail.filter(
      ({ x, z }) => Math.hypot(x - pix.x, z - pix.z) > FOLLOW.near,
    );
    const next = recent.at(-1);
    if (next !== undefined && this.stroller.goTo(next)) {
      return;
    }
    const middle = recent[Math.floor(recent.length / 2)];
    if (middle !== undefined && this.stroller.goTo(middle)) {
      return;
    }
    // Zgubiony Mól dogania Pixa poza kadrem, więc gracz nie widzi przeskoku.
    const hidden = recent.filter(
      ({ x, z }) => !isInFrame(view, { x, y: walker.y, z }, 3 * SIZE),
    );
    const spot = hidden.at(-1);
    if (spot !== undefined && !isInFrame(view, walker, 3 * SIZE)) {
      this.stroller.stop();
      Object.assign(walker, spot, {
        y: this.#grid.floorHeight(spot.x, spot.z) ?? walker.y,
        velocityX: 0,
        velocityZ: 0,
      });
    }
  }

  #record({ x, z }: Vec2): void {
    const last = this.#trail.at(-1);
    if (last !== undefined && Math.hypot(last.x - x, last.z - z) < TRAIL.step) {
      return;
    }
    // Szerszy od Pixa Mól nie wejdzie w ciasne przejścia.
    if (this.#grid.clearance(x, z) < GAIT.radius) {
      return;
    }
    this.#trail.push({ x, z });
    if (this.#trail.length > TRAIL.length) {
      this.#trail.shift();
    }
  }
}

/** Wolne miejsce obok Pixa, najchętniej po jego lewej stronie. */
function besides(
  grid: WalkGrid,
  { x, z, yaw }: Vec2 & { yaw: number },
): Vec2 & { yaw: number } {
  for (const distance of [FOLLOW.near, 3.4, 4.4]) {
    for (const turn of [1.6, -1.6, 2.4, -2.4, Math.PI, 0.8, -0.8, 0]) {
      const angle = yaw + turn;
      const spot = {
        x: x + Math.sin(angle) * distance,
        z: z + Math.cos(angle) * distance,
      };
      if (grid.clearance(spot.x, spot.z) > GAIT.radius + 0.1) {
        return { ...spot, yaw: yaw + turn + Math.PI };
      }
    }
  }
  return { x, z, yaw };
}
