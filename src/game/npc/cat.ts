import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { ClipMixer } from '../animation/clipMixer.js';
import { GAME_SCALE } from '../gameScale.js';
import { nodesByName } from '../models.js';
import { shortestAngle, type Gait, type Obstacle, type Vec2 } from '../movement.js';
import type { NavGrid } from '../navGrid.js';
import type { Pathfinder } from '../pathfinder.js';
import {
  CAT_MOTION,
  type CatConfig,
  type CatId,
  type Territory,
} from '../population.config.js';
import { between, createRandom, type Random } from '../random.js';
import { LodSwitch } from '../sharedBody.js';
import { isInFrame, type ViewArea } from '../view.js';
import type { CatBodies } from './catBodies.js';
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

/** Skala kotów. Prędkości chodu zostają, a wymiary i tempo łap się do niej dopasowują. */
const SIZE = GAME_SCALE.cats;

/**
 * Prędkość w m/s, przy której łapy stoją na ziemi bez poślizgu i klip gra w zwykłym tempie.
 * Zmierzona z drogi łap w fazie podporu modelu w skali 1. Większy kot robi dłuższe kroki.
 */
const PAW_SPEED = { WALK: 0.089 * SIZE, RUN: 0.314 * SIZE } as const;

export const CAT_GAIT: Gait = {
  speed: CAT_MOTION.walkSpeed,
  radius: 0.2 * SIZE,
  acceleration: 1.6,
  turnRate: 7,
  maxTurn: 2.6,
};

/** Kot idący za Pixem rusza, gdy zostanie w tyle, i dogania go tym szybciej, im jest dalej. */
const FOLLOW = {
  start: 0.4 * SIZE,
  stop: 0.08 * SIZE,
  speed: 3.8,
  turnRate: 10,
  sitAfter: 5,
  catchUp: 9,
};
/** Szybsze przebieranie łapami wyglądałoby nienaturalnie. */
const FASTEST_CLIP = 3.4;

const SEED = 41;
/** Odległość przednich i tylnych łap od środka, do pochylania na nierównym podłożu. */
const HALF_BODY = 0.1 * SIZE;
/** Wysokość kota w metrach i najmniejsza wysokość w pikselach dla dokładniejszych wariantów. */
const HEIGHT = 0.34 * SIZE;
const LOD_PIXELS = [110, 45] as const;
/** Poza ekranem kot żyje dalej, ale liczy się dziesięć razy na sekundę. */
const HIDDEN_STEP = 0.1;
/** Margines kadru w metrach: obejmuje odbicie kota i szybkie przesunięcie kamery. */
const VIEW_MARGIN = 2 * SIZE;

/** Tworzy chód kota po jego obszarze. Osobno, bo testy sprawdzają go bez modelu. */
export function createCatLife(
  config: CatConfig,
  random: Random,
  grid: NavGrid,
  pathfinder: Pathfinder,
): { stroller: Stroller; behaviour: CatBehaviour } {
  const { x, z } = config.home;
  let territory = (): Territory => config.home;
  const isInside = (px: number, pz: number): boolean => {
    const area = territory();
    return Math.hypot(px - area.x, pz - area.z) <= area.radius + 1;
  };
  const stroller: Stroller = new Stroller(
    grid,
    pathfinder,
    { x, z, yaw: random() * 2 * Math.PI },
    CAT_GAIT,
    (px, pz) =>
      grid.clearance(px, pz) >= CAT_MOTION.clearance &&
      // Po zmianie obszaru kot jest jeszcze poza nim i musi móc do niego dojść.
      (isInside(px, pz) || !isInside(stroller.walker.x, stroller.walker.z)),
  );
  const behaviour = new CatBehaviour(config, random, stroller);
  territory = () => behaviour.territory;
  return { stroller, behaviour };
}

/** Jeden z kotów Kosza. Każdy ma własny szkielet, stan i rytm dnia. */
export class Cat {
  readonly id: CatId;
  readonly meshes: AbstractMesh[];
  readonly behaviour: CatBehaviour;
  readonly stroller: Stroller;
  /** Miejsce, które inni obchodzą. Zmienia się razem z położeniem kota. */
  readonly obstacle: Obstacle;
  readonly #config: CatConfig;
  readonly #node: TransformNode;
  readonly #lod: LodSwitch;
  readonly #mixer: ClipMixer;
  readonly #grid: NavGrid;
  readonly #random: Random;
  #blinkIn: number;
  #tailIn: number;
  #pitch = 0;
  /** Czas, który upłynął poza ekranem od ostatniej aktualizacji. */
  #pending: number;
  /** Miejsce kota w szeregu za Pixem albo undefined, gdy kot chodzi własnymi drogami. */
  #place: (() => Vec2) | undefined;
  #activity: CatActivity = 'idle';
  #stillFor = 0;
  #isHeld = false;

  constructor(
    config: CatConfig,
    bodies: CatBodies,
    scene: Scene,
    grid: NavGrid,
    pathfinder: Pathfinder,
  ) {
    this.id = config.id;
    this.#config = config;
    this.#grid = grid;
    this.#random = createRandom(SEED + Number(config.id.slice(-2)) * 7919);
    this.#node = new TransformNode(config.id, scene);
    this.#node.scaling.setAll(SIZE);
    const levels = bodies.create(config.id, this.#node);
    this.meshes = levels.flat();
    this.#lod = new LodSwitch(levels, LOD_PIXELS);
    const life = createCatLife(config, this.#random, grid, pathfinder);
    this.stroller = life.stroller;
    this.behaviour = life.behaviour;
    this.obstacle = { x: config.home.x, z: config.home.z, radius: 0.16 * SIZE };
    this.#mixer = new ClipMixer(bodies.clips, nodesByName([this.#node]));
    this.#mixer.play(CLIPS[this.behaviour.activity], { fade: 0, phase: this.#random() });
    this.#blinkIn = between(this.#random, CAT_MOTION.blinkEvery);
    this.#tailIn = this.#random() * config.tailEvery[1];
    // Koty poza ekranem liczą się w różnych klatkach.
    this.#pending = this.#random() * HIDDEN_STEP;
  }

  /** Przenosi spacery w inne miejsce. Kot sam tam dojdzie przy najbliższym wyjściu. */
  set territory(territory: Territory) {
    this.behaviour.territory = territory;
  }

  get isFollowing(): boolean {
    return this.#place !== undefined;
  }

  /** Kot idzie za Pixem do miejsca podawanego przez `place`. */
  follow(place: () => Vec2): void {
    this.stroller.stop();
    this.#place = place;
    this.#activity = 'idle';
    this.#stillFor = 0;
  }

  /** Zatrzymuje kota na czas głaskania. */
  hold(isHeld: boolean): void {
    this.#isHeld = isHeld;
    this.stroller.stop();
  }

  /** Kot zostaje w nowym miejscu i wraca do własnych zajęć. */
  settle(territory: Territory): void {
    this.#place = undefined;
    this.territory = territory;
  }

  /** Przestawia kota bez chodzenia, na przykład po wczytaniu zapisu. */
  moveTo({ x, z }: Vec2): void {
    const { walker } = this.stroller;
    this.stroller.stop();
    walker.x = x;
    walker.z = z;
    walker.y = this.#grid.floorHeight(x, z) ?? walker.y;
  }

  /** Wysokość kota na ekranie w pikselach decyduje o wariancie modelu. */
  update(elapsed: number, view: ViewArea, pixelsHigh: number): void {
    const { walker } = this.stroller;
    const isVisible = isInFrame(view, walker, VIEW_MARGIN);
    this.#pending += elapsed;
    if (!isVisible && this.#pending < HIDDEN_STEP) {
      this.#node.setEnabled(false);
      return;
    }
    const dt = Math.min(this.#pending, HIDDEN_STEP);
    this.#pending = 0;

    if (this.#place === undefined) {
      if (!this.#isHeld) {
        this.behaviour.update(dt, this.#mixer.isFinished);
      }
      this.stroller.update(dt, isVisible ? undefined : HIDDEN_STEP);
      const { isTurning, speed, gait } = this.stroller;
      this.#animate(
        dt,
        this.behaviour.activity,
        isTurning ? gait.maxTurn * HALF_BODY * 0.7 : speed,
      );
    } else {
      const speed = this.#keepUp(dt, this.#place(), isVisible);
      this.#animate(dt, this.#activity, speed);
    }
    this.obstacle.x = walker.x;
    this.obstacle.z = walker.z;
    this.#node.setEnabled(isVisible);
    if (isVisible) {
      this.#node.position.set(walker.x, walker.y, walker.z);
      this.#node.rotation.set(this.#slope(dt), walker.yaw, 0);
      this.#lod.update((HEIGHT * pixelsHigh) / (view.halfHeight * 2));
      this.#mixer.apply();
    }
  }

  /** Dogania swoje miejsce za Pixem. Zwraca prędkość w m/s. */
  #keepUp(dt: number, place: Vec2, isVisible: boolean): number {
    const { walker } = this.stroller;
    const dx = place.x - walker.x;
    const dz = place.z - walker.z;
    const distance = Math.hypot(dx, dz);
    if (!isVisible && distance > FOLLOW.catchUp) {
      // Poza ekranem kot nadrabia duży dystans od razu.
      this.moveTo(place);
      return 0;
    }
    const isMoving = this.#activity === 'walk' || this.#activity === 'run';
    if (distance < (isMoving ? FOLLOW.stop : FOLLOW.start)) {
      this.#stillFor += dt;
      if (isMoving) {
        this.#activity = 'idle';
      } else if (this.#activity === 'idle' && this.#stillFor > FOLLOW.sitAfter) {
        this.#activity = 'sitDown';
      } else if (this.#activity === 'sitDown' && this.#mixer.isFinished) {
        this.#activity = 'sit';
      }
      return 0;
    }
    this.#stillFor = 0;
    const speed = Math.min(FOLLOW.speed, 0.15 + distance * 2.2);
    const step = Math.min(distance, speed * dt);
    walker.x += (dx / distance) * step;
    walker.z += (dz / distance) * step;
    walker.y = this.#grid.floorHeight(walker.x, walker.z) ?? walker.y;
    const turn = shortestAngle(walker.yaw, Math.atan2(dx, dz));
    walker.yaw += turn * (1 - Math.exp(-FOLLOW.turnRate * dt));
    this.#activity = speed > PAW_SPEED.RUN * 0.8 ? 'run' : 'walk';
    return speed;
  }

  #animate(dt: number, activity: CatActivity, speed: number): void {
    const clip = CLIPS[activity];
    if (clip === 'WALK' || clip === 'RUN') {
      // Przy obrocie w miejscu i ruszaniu łapy drepczą powoli, a potem w tempie marszu.
      const name = speed < PAW_SPEED.RUN * 0.8 ? 'WALK' : clip;
      const rate = Math.min(FASTEST_CLIP, speed / PAW_SPEED[name]);
      this.#mixer.play(name, { fade: 0.18, speed: rate });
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
      this.#blinkIn = between(this.#random, CAT_MOTION.blinkEvery);
      if (isAwake) {
        this.#mixer.overlay('BLINK');
      }
    }
    if (this.#tailIn <= 0) {
      this.#tailIn = between(this.#random, this.#config.tailEvery);
      // Na siedząco i leżąco ogon leży na podłodze, a klip machania jest zrobiony dla stania.
      if (activity === 'idle' || activity === 'walk') {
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
