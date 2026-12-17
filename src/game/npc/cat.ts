import type { AssetContainer } from '@babylonjs/core/assetContainer.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { takeClips } from '../animation/clips.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { Model, type AtmosphereSource } from '../models.js';
import type { Gait, Obstacle } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { Pathfinder } from '../pathfinder.js';
import { CAT } from '../population.config.js';
import { between, createRandom } from '../random.js';
import { isInFrame, type ViewArea } from '../view.js';
import { CatBehaviour, type CatActivity } from './catBehaviour.js';
import { Stroller } from './stroller.js';

/** Klip dla każdego zajęcia. */
const CLIPS: Readonly<Record<CatActivity, string>> = {
  idle: 'IDLE',
  walk: 'WALK',
  run: 'RUN',
  sitDown: 'SIT_DOWN',
  sit: 'SIT_IDLE',
  standUp: 'STAND_UP',
  lieDown: 'LIE_DOWN',
  sleep: 'SLEEP',
  wakeUp: 'WAKE_UP',
};

/**
 * Prędkość w m/s, przy której łapy stoją na ziemi bez poślizgu i klip gra w zwykłym tempie.
 * Zmierzona z drogi łap w fazie podporu.
 */
const PAW_SPEED = { WALK: 0.089, RUN: 0.314 } as const;

export const CAT_GAIT: Gait = {
  speed: CAT.walkSpeed,
  radius: 0.2,
  acceleration: 1.6,
  turnRate: 7,
  maxTurn: 2.6,
};

const SEED = 41;
/** Odległość przednich i tylnych łap od środka, do pochylania na nierównym podłożu. */
const HALF_BODY = 0.1;

/** Biały kot CAT 01 na powierzchni Kosza. */
export class Cat {
  readonly meshes: AbstractMesh[];
  readonly behaviour: CatBehaviour;
  readonly stroller: Stroller;
  /** Miejsce, które Pix obchodzi. Zmienia się razem z położeniem kota. */
  readonly obstacle: Obstacle = { x: CAT.home.x, z: CAT.home.z, radius: 0.16 };
  readonly #model: Model;
  readonly #mixer: ClipMixer;
  readonly #grid: NavGrid;
  readonly #random = createRandom(SEED);
  #blinkIn = 2;
  #tailIn = 5;
  #pitch = 0;

  constructor(
    container: AssetContainer,
    scene: Scene,
    atmosphere: AtmosphereSource,
    grid: NavGrid,
    pathfinder: Pathfinder,
  ) {
    const clips = takeClips(container);
    this.#model = new Model('Cat01', container, scene, atmosphere);
    this.meshes = this.#model.meshes;
    this.#mixer = new ClipMixer(clips, this.#model.nodes);
    this.#mixer.play('IDLE', { fade: 0 });
    this.#grid = grid;
    const { x, z, radius } = CAT.home;
    this.stroller = new Stroller(
      grid,
      pathfinder,
      { x, z, yaw: Math.PI / 4 },
      CAT_GAIT,
      (px, pz) => Math.hypot(px - x, pz - z) <= radius + 1,
    );
    this.behaviour = new CatBehaviour(CAT, this.#random, this.stroller);
  }

  update(dt: number, view: ViewArea): void {
    this.behaviour.update(dt, this.#mixer.isFinished);
    this.stroller.update(dt);
    this.#animate(dt);

    const { walker } = this.stroller;
    this.obstacle.x = walker.x;
    this.obstacle.z = walker.z;
    const { node } = this.#model;
    node.position.set(walker.x, walker.y, walker.z);
    node.rotation.set(this.#slope(dt), walker.yaw, 0);
    const isVisible = isInFrame(view, walker, 2);
    node.setEnabled(isVisible);
    if (isVisible) {
      this.#mixer.apply();
    }
  }

  #animate(dt: number): void {
    const { activity } = this.behaviour;
    const { isTurning, speed, gait } = this.stroller;
    const clip = CLIPS[activity];
    if (clip === 'WALK' || clip === 'RUN') {
      // Przy obrocie w miejscu i ruszaniu łapy drepczą powoli, a potem w tempie marszu.
      const name = isTurning || speed < PAW_SPEED.RUN * 0.8 ? 'WALK' : clip;
      const paws = isTurning ? gait.maxTurn * HALF_BODY * 0.7 : speed;
      this.#mixer.play(name, { fade: 0.18, speed: paws / PAW_SPEED[name] });
    } else {
      const loop = activity === 'idle' || activity === 'sit' || activity === 'sleep';
      if (this.#mixer.current !== clip) {
        this.#mixer.play(clip, { loop, fade: 0.22 });
      }
    }
    this.#blinkIn -= dt;
    this.#tailIn -= dt;
    // Śpiący kot ma zamknięte oczy, a ogon porusza się własnym ruchem klipów leżenia.
    const isAwake = activity !== 'sleep' && activity !== 'lieDown' && activity !== 'wakeUp';
    if (this.#blinkIn <= 0) {
      this.#blinkIn = between(this.#random, CAT.blinkEvery);
      if (isAwake) {
        this.#mixer.overlay('BLINK');
      }
    }
    if (this.#tailIn <= 0) {
      this.#tailIn = between(this.#random, CAT.tailEvery);
      if (activity === 'idle') {
        this.#mixer.overlay('TAIL_WAG');
      }
    }
    this.#mixer.advance(dt);
  }

  /** Pochylenie ciała zgodne z nachyleniem podłoża pod łapami. */
  #slope(dt: number): number {
    const { x, y, z, yaw } = this.stroller.walker;
    const dx = Math.sin(yaw) * HALF_BODY;
    const dz = Math.cos(yaw) * HALF_BODY;
    const front = this.#grid.floorHeight(x + dx, z + dz) ?? y;
    const back = this.#grid.floorHeight(x - dx, z - dz) ?? y;
    const wanted = Math.atan2(back - front, 2 * HALF_BODY);
    this.#pitch += (wanted - this.#pitch) * (1 - Math.exp(-8 * dt));
    return this.#pitch;
  }
}
