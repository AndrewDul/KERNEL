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
import { LEG_GAIN, LONG_GAIT, MolLegs } from '../npc/molLegs.js';
import type { SalvageModel } from '../salvage/salvageModel.js';
import { Stroller } from '../npc/stroller.js';
import { BodyPoser, createBodyPose, isNeutral } from '../animation/bodyPose.js';
import { halt, stepTo, type Script } from '../animation/script.js';
import { MOL_BODY, type Actor } from '../home/gestures.js';
import type { Pathfinder } from '../pathfinder.js';
import { isInFrame, type ViewArea } from '../view.js';

const SIZE = GAME_SCALE.mol;
/** Patch rusza, gdy Pix odejdzie dalej niż `far`, i staje w odległości `near`. */
const FOLLOW = { near: 2.4, far: 4.6 } as const;
/** Przy tej odległości od Pixa Patch idzie najszybciej. */
const HURRY = 12;
/** Najkrótszy odstęp między szukaniem trasy w sekundach. */
const THINK = 0.8;
/** Ślad Pixa: odstęp punktów w metrach i ich liczba. Prowadzi Patcha, gdy droga wprost jest za długa. */
const TRAIL = { step: 1.5, length: 40 } as const;
const GAIT: Gait = {
  speed: WALK_SPEED,
  radius: 0.4 * SIZE,
  acceleration: 3,
  turnRate: 5,
  maxTurn: 2.6,
};
/** Patch stojący przy Pixie odwraca się w jego stronę dopiero przy większym kącie. */
const LOOK = { angle: 0.7, rate: 1.6 } as const;

/** Odległość środków, przy której postacie się jeszcze nie przenikają, i szybkość ustępowania. */
const PERSONAL_SPACE = 1.15;
const YIELD_SPEED = 3.6;

/** Patch we wsi. Trzyma się blisko Pixa i nie zastawia mu drogi. */
export class Companion {
  readonly casters: AbstractMesh[] = [];

  /** Położenie stóp Patcha. */
  get position(): Vector3 {
    return this.#model.node.position;
  }

  readonly stroller: Stroller;
  readonly #model: Model;
  readonly #gait: MolGait;
  readonly #grid: WalkGrid;
  readonly #trail: Vec2[] = [];
  #thinkIn = 0;
  /** Gesty Patcha: te same chwyty co u Pixa. */
  readonly actor: Actor;
  readonly #poser: BodyPoser;
  #script: { run: Script; done: () => void } | undefined;
  /** Miejsce, w którym Patch czeka zamiast iść za Pixem. */
  #post: (Vec2 & { yaw: number }) | undefined;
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
    this.#poser = new BodyPoser(this.#model.node, this.#model.nodes);
    this.actor = { who: 'mol', puppet: { walker: this.stroller.walker, lift: 0, pose: createBodyPose() }, body: MOL_BODY };
  }

  /** Długie nogi z rozdziału 1: ten sam model, wyższa postać i dłuższy krok. */
  wearLongLegs(source: SalvageModel): void {
    const legs = new MolLegs(this.#model);
    legs.attach(source);
    if (legs.show('new')) {
      this.#gait.refit(LONG_GAIT, LEG_GAIN);
    }
    this.#model.meshes.push(...legs.meshes);
  }

  isNear({ x, z }: Vec2, reach: number): boolean {
    return Math.hypot(this.position.x - x, this.position.z - z) < reach;
  }

  /** Patch idzie w podane miejsce i zostaje tam, aż do `release`. */
  hold(post: Vec2 & { yaw: number }): void {
    this.#post = post;
    this.stroller.stop();
  }

  /** Patch jest zajęty: czeka na miejscu, płynie albo wykonuje gest. */
  get isHeld(): boolean {
    return this.#post !== undefined || this.ride !== undefined || this.#script !== undefined;
  }

  release(): void {
    this.#post = undefined;
  }

  /** Odgrywa gest. Obietnica spełnia się po ostatniej klatce. */
  play(run: Script): Promise<void> {
    return new Promise((done) => {
      this.#script = { run, done };
    });
  }

  /** Miejsce na łódce. Dopóki jest ustawione, Patch nie chodzi, tylko płynie. */
  ride: (() => { x: number; y: number; z: number; yaw: number }) | undefined;

  /** Ruch na wyznaczone miejsce i gesty. Zwraca false, gdy Patch ma iść za Pixem. */
  #act(dt: number): boolean {
    const { walker } = this.stroller;
    const seat = this.ride?.();
    if (seat !== undefined && this.#script === undefined) {
      Object.assign(walker, seat, { velocityX: 0, velocityZ: 0 });
      this.actor.puppet.pose.sit = 1;
      return true;
    }
    const script = this.#script;
    if (script !== undefined) {
      if (script.run.next(dt).done === true) {
        this.#script = undefined;
        halt(walker);
        script.done();
      }
      return true;
    }
    const post = this.#post;
    if (post === undefined) {
      return false;
    }
    if (Math.hypot(post.x - walker.x, post.z - walker.z) > 0.9 && (this.stroller.isMoving || this.#goNear(post, dt))) {
      this.stroller.update(dt);
    } else if (Math.hypot(post.x - walker.x, post.z - walker.z) > 0.04 || Math.abs(shortestAngle(walker.yaw, post.yaw)) > 0.05) {
      this.stroller.stop();
      this.#script = { run: stepTo(this.actor.puppet, post, post.yaw, 0.6), done: () => undefined };
    } else {
      halt(walker);
    }
    return true;
  }

  #goNear(post: Vec2, dt: number): boolean {
    this.#thinkIn -= dt;
    if (this.#thinkIn > 0) {
      return true;
    }
    this.#thinkIn = THINK;
    for (let radius = 0; radius < 0.9; radius += 0.2) {
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * 2 * Math.PI;
        if (this.stroller.goTo({ x: post.x + Math.sin(angle) * radius, z: post.z + Math.cos(angle) * radius })) {
          return true;
        }
      }
    }
    return false;
  }

  update(dt: number, pix: Vec2, view: ViewArea): void {
    this.#poser.restore();
    if (this.#act(dt)) {
      this.#gait.advance(dt, this.stroller.speed, 0);
      this.#yaw = this.stroller.walker.yaw;
      this.#show(view);
      return;
    }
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
    this.#yield(dt, pix);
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

  /**
   * Ustępuje Pixowi, który na niego wchodzi. Pix nigdy się przez to nie zatrzymuje, a Patch odsuwa się
   * w bok albo w tył, tam, gdzie ma miejsce.
   */
  #yield(dt: number, pix: Vec2): void {
    const { walker } = this.stroller;
    const far = Math.hypot(walker.x - pix.x, walker.z - pix.z);
    if (far >= PERSONAL_SPACE || dt <= 0) {
      return;
    }
    const away = far > 0.02 ? Math.atan2(walker.x - pix.x, walker.z - pix.z) : walker.yaw;
    const step = Math.min(PERSONAL_SPACE - far, YIELD_SPEED * dt);
    for (const bend of [0, 0.6, -0.6, 1.2, -1.2, 1.7, -1.7]) {
      const x = walker.x + Math.sin(away + bend) * step;
      const z = walker.z + Math.cos(away + bend) * step;
      if (this.#grid.clearance(x, z) > GAIT.radius * 0.85) {
        walker.velocityX = (x - walker.x) / dt;
        walker.velocityZ = (z - walker.z) / dt;
        walker.x = x;
        walker.z = z;
        walker.y = this.#grid.floorHeight(x, z) ?? walker.y;
        return;
      }
    }
  }

  #show(view: ViewArea): void {
    const { walker } = this.stroller;
    const { node, meshes } = this.#model;
    node.position.set(walker.x, walker.y + this.actor.puppet.lift, walker.z);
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
      if (!isNeutral(this.actor.puppet.pose)) {
        this.#poser.apply(this.actor.puppet.pose);
      }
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
    // Zgubiony Patch dogania Pixa poza kadrem, więc gracz nie widzi przeskoku.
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
    // Szerszy od Pixa Patch nie wejdzie w ciasne przejścia.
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
