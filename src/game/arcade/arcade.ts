import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { t } from '../../i18n/index.js';
import { isMotionReduced } from '../../ui/motion.js';
import type { Director } from '../animation/director.js';
import { during, ease, halt, stepTo, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import type { CameraRig, Orbit } from '../cameraRig.js';
import { areaKey, chooseView, fitView, headBlocker, type FreeArea, type View } from '../framing.js';
import { facing } from '../home/gestures.js';
import type { Interactions } from '../interactions.js';
import type { AtmosphereSource } from '../models.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { isNearFrame, type ViewArea } from '../view.js';
import { INK } from './arcadeGame.js';
import { ARCADE, Cabinet, PLAYER } from './cabinet.js';
import { ArcadeMachine } from './machine.js';
import { Pad } from './pad.js';
import { WIDTH } from './raster.js';
import { loadRecords } from './records.js';

/** Panel sterowania na ekranie. Klawisze i palce trzymają przyciski w `pad`. */
export interface ArcadeScreen {
  showArcade: (pad: Pad, actions: { back: () => void; pause: () => void }) => void;
  hideArcade: () => void;
  /** Część ekranu wolna od przycisków dotykowych. */
  arcadeArea: () => FreeArea;
}

export interface ArcadeWorld {
  scene: Scene;
  library: SalvageLibrary;
  director: Director;
  interactions: Interactions;
  rig: CameraRig;
  ui: ArcadeScreen;
  run: (action: () => Promise<void>) => void;
  register: (meshes: readonly AbstractMesh[]) => void;
  floorAt: (x: number, z: number) => number;
  atmosphere: AtmosphereSource;
  isSmall: boolean;
  aspect: () => number;
  /** Kość głowy Pixa. Kadr patrzy obok niej na cały ekran. */
  head: () => Vector3;
  canPlay: () => boolean;
}

/**
 * Kierunki zza ramienia Pixa, od najlepszego. Głowa zostaje pod obrazem gry i trochę z boku, więc
 * widać całą planszę, wynik i dłonie na sterownikach.
 */
const VIEWS: readonly View[] = [
  { yaw: 0.4, pitch: 0.6 },
  { yaw: 0.3, pitch: 0.7 },
  { yaw: 0.26, pitch: 0.8 },
];
/** Ile metrów pod obrazem gry pokazać, żeby w kadrze została głowa i dłonie. */
const CONTEXT = 0.42;
/** Obraz przyciągania rysuje się rzadziej, bo nikt w niego nie gra. */
const IDLE_STEP = 1 / 10;

/** Automat w jaskini: podejście, dłonie na sterownikach, kamera zza pleców i trzy gry. */
export class Arcade {
  readonly #world: ArcadeWorld;
  readonly pad = new Pad();
  #cabinet: Cabinet | undefined;
  #machine: ArcadeMachine | undefined;
  #time = 0;
  #sinceDraw = 0;

  constructor(world: ArcadeWorld) {
    this.#world = world;
    const { interactions, run, floorAt, canPlay } = world;
    void this.#load();
    interactions.add({
      id: 'arcade',
      kind: 'other',
      subject: { id: 'arcade', name: 'name.arcade' },
      x: ARCADE.x,
      y: floorAt(ARCADE.x, ARCADE.z + 1) + 1.2,
      z: ARCADE.z,
      pickRadius: 1.1,
      reach: 2.6,
      approach: { x: ARCADE.x, z: ARCADE.z + PLAYER.z + 0.25, yaw: ARCADE.yaw + Math.PI },
      label: () => (this.#cabinet === undefined || !canPlay() ? undefined : 'prompt.arcade'),
      perform: () => {
        run(() => this.#play());
      },
    });
  }

  async #load(): Promise<void> {
    const { library, scene, atmosphere, isSmall, register, floorAt } = this.#world;
    try {
      const cabinet = await Cabinet.load(library, scene, atmosphere, isSmall);
      cabinet.node.position.y = floorAt(ARCADE.x, ARCADE.z + 1);
      register(cabinet.meshes);
      this.#cabinet = cabinet;
    } catch (error) {
      // Bez automatu reszta gry działa dalej.
      console.error('Nie udało się wczytać automatu.', error);
    }
  }

  get isPlaying(): boolean {
    return this.#machine !== undefined;
  }

  /** Program automatu, do testów w przeglądarce. */
  get machine(): ArcadeMachine | undefined {
    return this.#machine;
  }

  update(dt: number, view: ViewArea): void {
    const cabinet = this.#cabinet;
    if (cabinet === undefined) {
      return;
    }
    this.#time += dt;
    const isSeen = this.isPlaying || isNearFrame(view, { x: ARCADE.x, y: 1, z: ARCADE.z }, 1.6);
    cabinet.setEnabled(isSeen);
    if (!isSeen) {
      return;
    }
    const machine = this.#machine;
    if (machine !== undefined) {
      const { pad } = this;
      cabinet.moveControls(dt, pad.x, pad.y, {
        a: pad.isHeld('a'),
        b: pad.isHeld('b'),
        start: pad.isHeld('start'),
      });
      machine.update(dt, pad);
      machine.draw(cabinet.raster);
      cabinet.present(dt, isMotionReduced());
      this.#aim(cabinet);
      return;
    }
    cabinet.moveControls(dt, 0, 0, { a: false, b: false, start: false });
    this.#sinceDraw += dt;
    if (this.#sinceDraw >= IDLE_STEP) {
      this.#drawIdle(cabinet);
      cabinet.present(this.#sinceDraw, isMotionReduced());
      this.#sinceDraw = 0;
    }
  }

  /** Ekran przyciągania: tytuł i zaproszenie. */
  #drawIdle({ raster }: Cabinet): void {
    raster.clear(INK.night);
    for (let i = 0; i < 9; i++) {
      raster.rect(0, (i * 22 + this.#time * 14) % 192, WIDTH, 1, '#1a2558');
    }
    raster.centred('KERNEL', WIDTH / 2, 44, INK.cyan, 5);
    raster.centred('ARCADE', WIDTH / 2, 88, INK.pink, 5);
    if (this.#time % 1.6 < 1) {
      raster.centred(t('arcade.start'), WIDTH / 2, 146, INK.amber, 2);
    }
  }

  /** Kadr zależy tylko od okna, więc w czasie gry kamera stoi nieruchomo. */
  #aim(cabinet: Cabinet): void {
    const { rig, aspect, ui, head } = this.#world;
    const area = ui.arcadeArea();
    const key = [aspect().toFixed(3), ...areaKey(area)].join(' ');
    if (this.#shot?.key !== key) {
      const corners = cabinet.screenCorners;
      const low = Math.min(...corners.map(({ y }) => y));
      const context = corners
        .filter(({ y }) => y < low + 0.05)
        .map((corner) => corner.add(new Vector3(0, -CONTEXT, 0)));
      const framing = {
        points: [...corners, ...context],
        work: [...corners, cabinet.screenCenter],
        blockers: [headBlocker(head(), ARCADE.yaw + Math.PI)],
        area,
        aspect: aspect(),
        margin: 0.03,
      };
      const views = VIEWS.map(({ yaw, pitch }) => ({ yaw: ARCADE.yaw + yaw, pitch }));
      this.#shot = { key, orbit: fitView(chooseView(views, framing), framing) };
    }
    rig.orbit = this.#shot.orbit;
  }

  #shot: { key: string; orbit: Orbit } | undefined;

  async #play(): Promise<void> {
    const cabinet = this.#cabinet;
    const { director, rig, ui } = this.#world;
    if (cabinet === undefined) {
      return;
    }
    let isLeaving = false;
    const { pad } = this;
    pad.release();
    const machine = new ArcadeMachine({
      text: (key) => t(`arcade.${key}`),
      records: loadRecords(() => window.localStorage),
      sound: (name) => {
        cue(name, cabinet.screenCenter);
      },
      seed: () => Math.floor(performance.now()) + 1,
      onLeave: () => {
        isLeaving = true;
      },
    });
    const pause = (): void => {
      pad.release();
      machine.pause();
    };
    const { puppet } = director;
    const { walker, pose } = puppet;
    const spot = cabinet.at(PLAYER.x, 0, PLAYER.z);
    const start = (): void => {
      cue('arcade.start', cabinet.screenCenter);
      this.#machine = machine;
      this.#shot = undefined;
      ui.showArcade(pad, {
        back: () => {
          machine.back();
        },
        pause,
      });
      // Zmiana karty, okna albo położenia telefonu wstrzymuje grę i puszcza wszystkie przyciski.
      window.addEventListener('blur', pause);
      window.addEventListener('orientationchange', pause);
      document.addEventListener('visibilitychange', pause);
    };
    const stop = (): void => {
      window.removeEventListener('blur', pause);
      window.removeEventListener('orientationchange', pause);
      document.removeEventListener('visibilitychange', pause);
      ui.hideArcade();
      pad.release();
      this.#machine = undefined;
      rig.orbit = undefined;
    };
    /** Lewa dłoń obejmuje gałkę, a prawa leży na przyciskach i dociska ten, który gracz wciska. */
    const holdControls = (weight: number): void => {
      const { left, right } = pose;
      left.weight = weight;
      left.point.copyFrom(cabinet.touchPoint('stick')).addInPlaceFromFloats(0, 0.022, 0);
      left.fingers.copyFrom(facing(puppet, -0.35, -0.55, 0.8));
      left.thumb.copyFrom(facing(puppet, -0.8, -0.1, -0.3));
      left.curl = 0.95;
      const { buttonA, buttonB, buttonS } = cabinet.buttons;
      const rest = Vector3.Lerp(cabinet.touchPoint('buttonA'), cabinet.touchPoint('buttonB'), buttonB > buttonA ? 1 : 0);
      const target = buttonS > 0.3 ? cabinet.touchPoint('buttonS') : rest;
      right.weight = weight;
      const press = Math.max(buttonA, buttonB, buttonS);
      const height = 0.022 * (1 - press);
      this.#hand.scaleInPlace(0.7).addInPlace(target.scale(0.3));
      right.point.copyFrom(this.#hand).addInPlaceFromFloats(0, height, 0);
      right.fingers.copyFrom(facing(puppet, 0.12, -0.42, 1));
      right.thumb.copyFrom(facing(puppet, 1, 0.25, 0.2));
      right.curl = 0.42;
    };
    this.#hand.copyFrom(cabinet.touchPoint('buttonA'));
    const script = function* (): Script {
      yield* stepTo(puppet, { x: spot.x, z: spot.z }, ARCADE.yaw + Math.PI, 0.9);
      halt(walker);
      yield* during(0.5, (share) => {
        holdControls(ease(share));
        pose.lean = 0.16 * ease(share);
      });
      start();
      let time = 0;
      while (!isLeaving) {
        const dt = yield;
        time += dt;
        holdControls(1);
        // Ciało idzie za gałką, a głowa patrzy lekko w górę na ekran.
        const sway = 1 - Math.exp(-8 * dt);
        pose.twist += (-pad.x * 0.05 - pose.twist) * sway;
        pose.lean += (0.16 + 0.02 * Math.sin(time * 1.4) - pose.lean) * sway;
        pose.headYaw += (-pad.x * 0.07 - pose.headYaw) * sway;
        pose.headPitch += (-0.2 - pose.headPitch) * sway;
      }
      stop();
      const from = { twist: pose.twist, lean: pose.lean, headYaw: pose.headYaw, headPitch: pose.headPitch };
      yield* during(0.45, (share) => {
        const left = 1 - ease(share);
        holdControls(left);
        for (const key of ['twist', 'lean', 'headYaw', 'headPitch'] as const) {
          pose[key] = from[key] * left;
        }
      });
      pose.left.weight = 0;
      pose.right.weight = 0;
    };
    try {
      await director.play(script());
    } finally {
      if (this.isPlaying) {
        stop();
      }
    }
  }

  readonly #hand = new Vector3();
}
