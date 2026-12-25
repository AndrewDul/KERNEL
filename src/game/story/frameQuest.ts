import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { TextKey } from '../../i18n/index.js';
import type { Side } from '../animation/bodyPose.js';
import type { Director } from '../animation/director.js';
import { during, ease, mix, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import { facing, follow, lookAt, reach, release, walkUp, type Actor, type Grip } from '../home/gestures.js';
import type { Interactions } from '../interactions.js';
import { handsBusy } from '../items/bag.js';
import type { Vec2 } from '../movement.js';
import type { Mol } from '../npc/mol.js';
import type { MolCompanion } from '../npc/molCompanion.js';
import type { RestoreContainer } from '../props/restoreContainer.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { toWorld } from '../structures.js';
import type { StoryState } from './state.js';
import type { Line, StoryUi } from './storyUi.js';

/** Oś dźwigni i uchwyt w układzie kontenera, tak jak w tools/salvage/stations.py. */
const LEVER = { x: -1.13, y: 0.9, z: 1.25, grip: 0.42, down: 1.75 } as const;
const MODULE = { x: 0.836, y: 0.734, z: -2.11 } as const;
/** Pix przy dźwigni, Patch przed ramą i miejsce, w którym oddaje moduł. */
const AT_LEVER = { x: -0.24, z: 1.25, yaw: -Math.PI / 2 } as const;
const AT_FRAME = { x: 0.62, z: -0.98, yaw: Math.PI } as const;
const POST = { x: 0.3, z: -0.72, yaw: Math.PI } as const;
const HAND_OVER = { x: 0.45, z: -0.25 } as const;
/** Bliżej niż na tyle metrów Patch słyszy prośbę o pomoc. */
const CALL = 16;
const TAKE = ['clampL', 'clampR'] as const;
const PLUGS = ['plugA', 'plugB'] as const;

export interface FrameWorld {
  state: StoryState;
  container: RestoreContainer;
  /** Położenie i obrót kontenera. */
  place: Vec2 & { y: number; yaw: number };
  library: SalvageLibrary;
  director: Director;
  interactions: Interactions;
  actor: () => Actor;
  mol: Mol;
  companion: MolCompanion;
  ui: Pick<StoryUi, 'say' | 'ask' | 'toast' | 'refresh' | 'withdraw'>;
  run: (action: () => Promise<void>) => void;
  register: (meshes: readonly AbstractMesh[]) => void;
  module: { place: (point: Vector3, yaw: number, size: number) => void; hide: () => void };
  frame: (points?: readonly Vector3[]) => void;
  /** Robi Patchowi miejsce obok Pixa, który trzyma dźwignię. */
  makeRoom: (isOn: boolean) => void;
  learn: () => void;
  save: () => void;
}

const say = (speaker: Line['speaker'], key: TextKey): Line => ({ speaker, key });

/** Moduł Przywróć w ciężkiej ramie: dźwignia przy drzwiach i mocowanie po drugiej stronie kontenera. */
export class FrameQuest {
  readonly #world: FrameWorld;
  #joints: ReadonlyMap<string, TransformNode> = new Map();
  readonly #rest = new Map<string, Vector3>();
  /** Wychylenie dźwigni od 0 do 1. Rygle idą za nią. */
  #lever = 0;

  constructor(world: FrameWorld) {
    this.#world = world;
    this.#addInteractions();
    void this.#build();
  }

  async #build(): Promise<void> {
    const { library, register, place, state } = this.#world;
    try {
      const { root, joints, meshes } = await library.jointed('moduleFrame', ['lever', 'boltL', 'boltR', ...TAKE, ...PLUGS]);
      root.position.set(place.x, place.y, place.z);
      root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), place.yaw);
      this.#joints = joints;
      for (const [name, node] of joints) {
        this.#rest.set(name, node.position.clone());
      }
      if (state.hasModule || state.returned) {
        this.#setClamps(1);
        this.#setPlugs(1);
      }
      this.#setLever(0);
      register(meshes);
    } catch (error) {
      console.error('Nie udało się pokazać ramy z modułem.', error);
    }
  }

  /** Punkt z układu kontenera w świecie. */
  #at(x: number, y: number, z: number): Vector3 {
    const { place } = this.#world;
    const { x: wx, z: wz } = toWorld(place, x, z);
    return new Vector3(wx, place.y + y, wz);
  }

  #spot({ x, z, yaw }: { x: number; z: number; yaw: number }): Vec2 & { yaw: number } {
    const { place } = this.#world;
    return { ...toWorld(place, x, z), yaw: place.yaw + yaw };
  }

  // Ruchome części ramy

  #setLever(share: number): void {
    this.#lever = share;
    const lever = this.#joints.get('lever');
    if (lever !== undefined) {
      lever.rotationQuaternion = Quaternion.RotationAxis(new Vector3(0, 0, 1), -LEVER.down * share);
    }
    for (const [name, side] of [['boltL', -1], ['boltR', 1]] as const) {
      const bolt = this.#joints.get(name);
      const rest = this.#rest.get(name);
      if (bolt !== undefined && rest !== undefined) {
        bolt.position.x = rest.x + side * 0.15 * share;
      }
    }
  }

  #setClamps(share: number, only?: string): void {
    for (const name of TAKE) {
      const clamp = this.#joints.get(name);
      if (clamp !== undefined && (only === undefined || only === name)) {
        clamp.rotationQuaternion = Quaternion.RotationAxis(new Vector3(1, 0, 0), 1.25 * share);
      }
    }
  }

  #setPlugs(share: number, only?: string): void {
    for (const name of PLUGS) {
      const plug = this.#joints.get(name);
      const rest = this.#rest.get(name);
      if (plug !== undefined && rest !== undefined && (only === undefined || only === name)) {
        plug.position.copyFrom(rest).addInPlaceFromFloats(0, -0.16 * share * share, 0.17 * share);
      }
    }
  }

  #leverGrip(side: Side, actor: Actor): () => Grip {
    const { puppet } = actor;
    const sign = side === 'left' ? 1 : -1;
    return () => {
      const angle = LEVER.down * this.#lever;
      const { x, y, z, grip } = LEVER;
      // Pix patrzy w stronę ściany, więc jego lewa strona to +Z kontenera.
      return {
        point: this.#at(x + 0.02 + grip * Math.sin(angle), y + grip * Math.cos(angle), z + sign * 0.09),
        fingers: facing(puppet, 0, -0.35 - 0.3 * this.#lever, 1),
        thumb: facing(puppet, -sign, 0.15, 0),
        curl: 0.95,
      };
    };
  }

  #addInteractions(): void {
    const { interactions, state, run, container } = this.#world;
    const isHere = (): boolean => container.isOpen && !state.hasModule && !state.returned && !handsBusy(state);
    const lever = this.#at(LEVER.x, 1.2, LEVER.z);
    interactions.add({
      id: 'frame release',
      kind: 'other',
      subject: { id: 'frame release', name: 'name.release' },
      x: lever.x,
      y: lever.y,
      z: lever.z,
      pickRadius: 0.5,
      reach: 2.4,
      approach: this.#spot(AT_LEVER),
      label: () => (isHere() ? (state.arc.triedAlone ? 'prompt.releaseHold' : 'prompt.release') : undefined),
      perform: () => {
        run(() => (state.arc.triedAlone && this.#isMolNear ? this.#together() : this.#alone()));
      },
    });
    const module = container.modulePoint;
    const { moduleSpot } = container;
    interactions.add({
      id: 'frame module',
      kind: 'other',
      subject: { id: 'module', name: 'inv.module' },
      ...module,
      pickRadius: 0.5,
      reach: 2,
      approach: moduleSpot,
      label: () => (isHere() ? 'prompt.inspect' : undefined),
      perform: () => {
        run(() => this.#inspect());
      },
    });
  }

  get #isMolNear(): boolean {
    const { companion, mol, director } = this.#world;
    const { walker } = director.puppet;
    const { x, z } = mol.stroller.walker;
    return companion.isOut && Math.hypot(x - walker.x, z - walker.z) < CALL;
  }

  /** Szeroki kadr z obydwoma stanowiskami. */
  #aim(): void {
    this.#world.frame([this.#at(-1.2, 0.1, 1.7), this.#at(-1.2, 1.9, 1.2), this.#at(1.3, 1.8, -2.4), this.#at(1.3, 0.1, -0.6), this.#at(0, 0.1, 1.9)]);
  }

  /** Oględziny z bliska prowadzą do dźwigni, bo moduł siedzi w ryglach. */
  async #inspect(): Promise<void> {
    const { state, ui } = this.#world;
    if (state.arc.triedAlone) {
      await ui.say([say('pix', 'frame.needMol')]);
      return;
    }
    await ui.say([say('pix', 'frame.look')]);
    await this.#alone();
  }

  /** Pix naciska dźwignię, rygle puszczają, a po puszczeniu odskakują. Sam nie dosięgnie do obu miejsc. */
  async #alone(): Promise<void> {
    const { state, ui, director, learn, save, frame, container } = this.#world;
    const actor = this.#world.actor();
    this.#aim();
    await director.play(this.#pressLever(actor));
    await director.play(during(0.7));
    cue('step.bolt', this.#at(MODULE.x, 1.1, MODULE.z));
    const letGo = this.#releaseLever(actor);
    await director.play(letGo);
    await ui.say([say('pix', 'frame.alone1')]);
    const near = container.moduleSpot;
    await director.play(walkUp(actor, near, near.yaw));
    await ui.say([say('pix', state.arc.triedAlone ? 'frame.needMol' : 'frame.alone2')]);
    if (!state.arc.triedAlone) {
      state.arc.triedAlone = true;
      learn();
      save();
      ui.toast('toast.mainTask', 'quest');
    }
    frame();
    ui.refresh();
  }

  *#pressLever(actor: Actor): Script {
    const spot = this.#spot(AT_LEVER);
    yield* walkUp(actor, spot, spot.yaw);
    const [left, right] = [this.#leverGrip('left', actor), this.#leverGrip('right', actor)];
    yield* reach(actor, 'left', 0.45, left, { other: right });
    yield* reach(actor, 'right', 0.35, right, { other: left });
    yield* during(0.8, (share, dt) => {
      this.#setLever(ease(share));
      follow(actor, 'left', left(), dt);
      follow(actor, 'right', right(), dt);
    });
    cue('step.bolt', this.#at(LEVER.x, LEVER.y, LEVER.z));
  }

  /** Dźwignia wraca pod sprężyną, a dłonie zostają na miejscu i dopiero potem opadają. */
  *#releaseLever(actor: Actor): Script {
    actor.puppet.pose.left.curl = 0.1;
    actor.puppet.pose.right.curl = 0.1;
    const from = this.#lever;
    yield* during(0.28, (share) => {
      this.#setLever(from * (1 - share * share));
    });
    this.#setLever(0);
    cue('step.latch', this.#at(LEVER.x, LEVER.y, LEVER.z));
    yield* release(actor, 0.4);
  }

  /** Pix trzyma dźwignię tak długo, jak trzeba. Dłonie zostają na uchwycie bez udziału gracza. */
  *#holdLever(actor: Actor, onHeld: () => void, isEnding: () => boolean): Script {
    const [left, right] = [this.#leverGrip('left', actor), this.#leverGrip('right', actor)];
    yield* this.#pressLever(actor);
    onHeld();
    const { pose } = actor.puppet;
    let time = 0;
    while (!isEnding()) {
      const dt = yield;
      time += dt;
      this.#setLever(1 - 0.012 * Math.max(0, Math.sin(time * 5)));
      follow(actor, 'left', left(), dt);
      follow(actor, 'right', right(), dt);
      // Pix ogląda się przez ramię na Patcha.
      pose.headYaw = mix(pose.headYaw, 0.85, 1 - Math.exp(-3 * dt));
    }
    yield* this.#releaseLever(actor);
  }

  async #together(): Promise<void> {
    const { state, ui, director, mol, companion, frame, learn, save } = this.#world;
    const actor = this.#world.actor();
    let isEnding = false;
    let onHeld = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      onHeld = resolve;
    });
    this.#aim();
    const holding = director.play(this.#holdLever(actor, onHeld, () => isEnding));
    const finish = async (): Promise<void> => {
      isEnding = true;
      await holding;
    };
    try {
      await held;
      this.#world.makeRoom(true);
      const pick = await ui.ask(
        [say('pix', 'frame.hold')],
        [
          { id: 'help', key: 'order.help' },
          { id: 'cancel', key: 'order.cancel' },
        ],
      );
      if (pick !== 'help') {
        await finish();
        await ui.say([say('pix', 'frame.interrupted')]);
        return;
      }
      const coming = companion.help(this.#spot(POST));
      void coming.then(() => {
        ui.withdraw();
      });
      const waiting = ui.ask([say('system', 'frame.coming')], [{ id: 'cancel', key: 'order.cancel' }]);
      const isStopped = (await waiting) === 'cancel';
      if (isStopped) {
        companion.give('follow');
      }
      if (isStopped || !(await coming)) {
        await finish();
        await ui.say([say('pix', 'frame.interrupted')]);
        return;
      }
      let isOff = false;
      const { x, z, yaw } = mol.stroller.walker;
      mol.act({ x, z, yaw }, (helper) => this.#unclip(helper, () => {
        isOff = true;
      }));
      await until(() => isOff);
      // Moduł jest już w dłoniach Patcha, więc od tej chwili należy do graczy, nawet po przerwaniu.
      state.hasModule = true;
      save();
      await ui.say([say('mol', 'frame.mol1')]);
      await finish();
      await until(() => !mol.isOccupied);
      await director.play(this.#receive(actor));
      ui.toast('toast.got_module', 'reward');
      learn();
      companion.give('follow');
      await ui.say([say('pix', 'frame.pix')]);
      ui.refresh();
      save();
    } finally {
      isEnding = true;
      this.#world.makeRoom(false);
      frame();
    }
  }

  /** Patch otwiera zaczepy, wypina wtyki, wysuwa moduł i niesie go do Pixa. */
  *#unclip(actor: Actor, onFree: () => void): Script {
    const { puppet } = actor;
    const { pose } = puppet;
    const spot = this.#spot(AT_FRAME);
    yield* walkUp(actor, spot, spot.yaw);
    const work = (side: Side, point: () => Vector3): (() => Grip) => {
      const sign = side === 'left' ? 1 : -1;
      return () => ({ point: point(), fingers: facing(puppet, 0, -0.2, 1), thumb: facing(puppet, -sign, 0.3, 0), curl: 0.7 });
    };
    // Patch patrzy w głąb kontenera, więc jego lewa dłoń jest po stronie −X.
    for (const [name, plug, side] of [['clampR', 'plugB', 'right'], ['clampL', 'plugA', 'left']] as const) {
      const clamp = (): Vector3 => this.#nodePoint(name, 0.13);
      yield* reach(actor, side, 0.5, work(side, clamp));
      yield* during(0.4, (share, dt) => {
        this.#setClamps(ease(share), name);
        follow(actor, side, work(side, clamp)(), dt);
        const look = lookAt(actor, clamp());
        pose.headPitch = mix(pose.headPitch, look.pitch, 0.2);
        pose.headYaw = mix(pose.headYaw, look.yaw, 0.2);
      });
      cue('step.latch', clamp());
      const grip = (): Vector3 => this.#nodePoint(plug, 0.02);
      yield* reach(actor, side, 0.4, work(side, grip));
      yield* during(0.45, (share, dt) => {
        this.#setPlugs(ease(share), plug);
        follow(actor, side, work(side, grip)(), dt);
      });
      cue('step.plug', grip());
      yield* release(actor, 0.25);
    }
    // Moduł wysuwa się oburącz prosto do przodu i dopiero potem opada przed brzuch Patcha.
    const { module } = this.#world;
    const home = this.#at(MODULE.x, MODULE.y, MODULE.z);
    const out = this.#at(MODULE.x - 0.1, MODULE.y + 0.04, MODULE.z + 0.62);
    let base = home.clone();
    const both = (side: Side): (() => Grip) => {
      const sign = side === 'left' ? 1 : -1;
      return () => ({
        point: base.add(facing(puppet, sign, 0, 0).scale(0.36)).add(new Vector3(0, 0.24, 0)),
        fingers: facing(puppet, -sign * 0.2, -0.1, 1),
        thumb: facing(puppet, -sign * 0.4, 0.9, 0),
        curl: 0.35,
      });
    };
    yield* reach(actor, 'left', 0.5, both('left'), { other: both('right') });
    yield* reach(actor, 'right', 0.5, both('right'), { other: both('left') });
    const carry = (dt: number): void => {
      module.place(base, puppet.walker.yaw + Math.PI, 1);
      follow(actor, 'left', both('left')(), dt);
      follow(actor, 'right', both('right')(), dt);
    };
    yield* during(1.1, (share, dt) => {
      base = Vector3.Lerp(home, out, ease(share));
      carry(dt);
    });
    onFree();
    const chest = (): Vector3 => {
      const { walker } = puppet;
      return new Vector3(walker.x, walker.y + 0.72, walker.z).addInPlace(facing(puppet, 0, 0, 1).scale(0.78));
    };
    const from = base.clone();
    yield* during(0.5, (share, dt) => {
      base = Vector3.Lerp(from, chest(), ease(share));
      carry(dt);
    });
    const meet = { ...toWorld(this.#world.place, HAND_OVER.x, HAND_OVER.z) };
    const steps = walkUp(actor, meet, this.#world.place.yaw - 0.3);
    let next = steps.next(0);
    while (next.done !== true) {
      const dt = yield;
      next = steps.next(dt);
      base = chest();
      carry(dt);
    }
    this.#carried = base.clone();
    yield* during(0.4, (_, dt) => {
      carry(dt);
    });
    yield* release(actor, 0.3);
  }

  #carried: Vector3 | undefined;

  /** Pix bierze moduł od Patcha i chowa go do plecaka. */
  *#receive(actor: Actor): Script {
    const { puppet } = actor;
    const { module } = this.#world;
    const from = this.#carried ?? this.#at(HAND_OVER.x, 0.75, HAND_OVER.z + 0.7);
    const { walker } = puppet;
    const spot = { x: from.x, z: from.z + 0.95 };
    yield* walkUp(actor, spot, Math.atan2(from.x - spot.x, from.z - spot.z));
    let base = from.clone();
    const grip = (side: Side): (() => Grip) => {
      const sign = side === 'left' ? 1 : -1;
      return () => ({
        point: base.add(facing(puppet, sign, 0, 0).scale(0.3)).add(new Vector3(0, 0.2, 0)),
        fingers: facing(puppet, -sign * 0.2, -0.1, 1),
        thumb: facing(puppet, -sign * 0.4, 0.9, 0),
        curl: 0.4,
      });
    };
    yield* reach(actor, 'left', 0.4, grip('left'), { other: grip('right') });
    yield* reach(actor, 'right', 0.4, grip('right'), { other: grip('left') });
    yield* during(0.9, (share, dt) => {
      const part = ease(share);
      const chest = new Vector3(walker.x, walker.y + 0.75, walker.z).addInPlace(facing(puppet, 0, 0, 1).scale(0.3));
      base = Vector3.Lerp(from, chest, part);
      module.place(base, walker.yaw + Math.PI, 1 - 0.75 * part);
      follow(actor, 'left', grip('left')(), dt);
      follow(actor, 'right', grip('right')(), dt);
    });
    module.hide();
    cue('step.part', base);
    yield* release(actor, 0.4);
  }

  #nodePoint(name: string, height: number): Vector3 {
    const node = this.#joints.get(name);
    return node === undefined
      ? this.#at(MODULE.x, MODULE.y + 0.2, MODULE.z + 0.3)
      : Vector3.TransformCoordinates(new Vector3(0, height, 0.02), node.computeWorldMatrix(true));
  }
}

function until(isTrue: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setInterval(() => {
      if (isTrue()) {
        window.clearInterval(timer);
        resolve();
      }
    }, 50);
  });
}
