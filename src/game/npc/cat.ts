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
import { sleepInNest, type CatNest } from './catNest.js';
import { Stroller } from './stroller.js';
import type { Script } from '../animation/script.js';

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

/** Przerwy między drzemkami w legowisku i ich długość w sekundach. */
const NEST_EVERY = [24, 70] as const;
const NEST_TIME = [22, 60] as const;

/** Kot, któremu ktoś zastawił drogę do domu, próbuje ruszyć od nowa po tylu sekundach. */
const RETRY_HOME = 1.2;

/** Obszar domu, po którym kot chodzi swobodnie, i to, czy jest właśnie z niego wypuszczony. */
export type HomeArea = (x: number, z: number) => boolean;

/** Tworzy chód kota po jego obszarze. Osobno, bo testy sprawdzają go bez modelu. */
export function createCatLife(
  config: CatConfig,
  random: Random,
  grid: NavGrid,
  pathfinder: Pathfinder,
): { stroller: Stroller; behaviour: CatBehaviour; roam: { home?: HomeArea } } {
  // Kot, który ma dom, chodzi po całym domu i przeciska się między meblami.
  const roam: { home?: HomeArea } = {};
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
      roam.home?.(px, pz) ??
      // Po zmianie obszaru kot jest jeszcze poza nim i musi móc do niego dojść.
      (isInside(px, pz) || !isInside(stroller.walker.x, stroller.walker.z)),
    () => (roam.home === undefined ? CAT_MOTION.clearance : 0),
  );
  const behaviour = new CatBehaviour(config, random, stroller);
  territory = () => behaviour.territory;
  return { stroller, behaviour, roam };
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
  readonly #roam: { home?: HomeArea };
  #isGoingToNest = false;
  /** Pix właśnie przyprowadził kota, więc ten biegnie prosto do legowiska. */
  #isComingHome = false;
  #nest: CatNest | undefined;
  /** Trwający pobyt w legowisku. */
  #ritual: Script | undefined;
  #untilNest = 0;
  #lift = 0;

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
    this.#roam = life.roam;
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

  get isInNest(): boolean {
    return this.#ritual !== undefined;
  }

  /** Daje kotu własne legowisko. Z `isAsleep` kot już w nim śpi, na przykład po wczytaniu. */
  moveIn(nest: CatNest, isAsleep: boolean): void {
    this.#nest = nest;
    this.#untilNest = between(this.#random, [4, NEST_EVERY[0]]);
    if (isAsleep) {
      this.stroller.stop();
      this.#ritual = this.#sleep(nest, true);
    }
  }

  /** Wysyła kota biegiem do legowiska, gdy tylko droga jest wolna. */
  goHome(): void {
    this.#isComingHome = true;
    this.#untilNest = 0;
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
    this.#isGoingToNest = false;
    this.stroller.stop();
  }

  /** Kot zamieszkuje w domu `home`, a jego spacery przenoszą się na `territory`. */
  settle(territory: Territory, home: HomeArea): void {
    this.#place = undefined;
    this.territory = territory;
    this.#roam.home = home;
    // Bez tego kot wracał do zajęcia sprzed spotkania, na przykład spał dalej w korytarzu.
    this.behaviour.rest();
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

    if (this.#ritual !== undefined) {
      if (this.#ritual.next(dt).done === true) {
        this.#ritual = undefined;
        this.#lift = 0;
        this.#untilNest = between(this.#random, NEST_EVERY);
      }
      this.#mixer.advance(dt);
    } else if (this.#place === undefined) {
      if (!this.#isHeld && !this.#headForNest(dt)) {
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
      this.#node.position.set(walker.x, walker.y + this.#lift, walker.z);
      this.#node.rotation.set(this.#lift > 0 ? 0 : this.#slope(dt), walker.yaw, 0);
      this.#lod.update((HEIGHT * pixelsHigh) / (view.halfHeight * 2));
      this.#mixer.apply();
    }
  }

  /** Co jakiś czas prowadzi kota do legowiska. Zwraca true, gdy kot właśnie tam idzie. */
  #headForNest(dt: number): boolean {
    const nest = this.#nest;
    if (nest === undefined) {
      return false;
    }
    const { stroller, behaviour } = this;
    const { walker } = stroller;
    const retry = this.#isComingHome ? RETRY_HOME : 5;
    if (this.#isGoingToNest) {
      if (stroller.isMoving) {
        return true;
      }
      this.#isGoingToNest = false;
      if (Math.hypot(nest.approach.x - walker.x, nest.approach.z - walker.z) < 0.5) {
        this.#isComingHome = false;
        this.#ritual = this.#sleep(nest, false);
      } else {
        this.#untilNest = retry;
      }
      behaviour.rest();
      return false;
    }
    this.#untilNest -= dt;
    if (this.#untilNest > 0 || behaviour.activity !== 'idle' || stroller.isMoving) {
      return false;
    }
    if (!stroller.goTo(nest.approach)) {
      this.#untilNest = retry;
      return false;
    }
    this.#isGoingToNest = true;
    behaviour.walk(this.#isComingHome);
    return true;
  }

  #sleep(nest: CatNest, isAsleep: boolean): Script {
    const { walker } = this.stroller;
    return sleepInNest(
      {
        walker,
        setLift: (metres) => {
          this.#lift = metres;
        },
        play: (clip, options) => {
          // Ruchy scenki grają raz, bo następny zaczyna się dopiero po końcu poprzedniego.
          this.#mixer.play(clip, { loop: false, ...options });
        },
        overlay: (clip) => {
          this.#mixer.overlay(clip);
        },
        isClipDone: () => this.#mixer.isFinished,
        random: this.#random,
        isHeld: () => this.#isHeld,
        walkSpeed: CAT_MOTION.walkSpeed,
        pawSpeed: PAW_SPEED.WALK,
      },
      nest,
      between(this.#random, NEST_TIME),
      isAsleep,
    );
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
