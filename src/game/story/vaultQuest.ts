import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TextKey } from '../../i18n/index.js';
import type { Director } from '../animation/director.js';
import { during } from '../animation/script.js';
import type { Shot } from '../cameraRig.js';
import { GAME_SCALE } from '../gameScale.js';
import { reach, release, walkUp, type Actor, type Grip, type ItemPose, facing } from '../home/gestures.js';
import { itemInSlot } from '../items/store.js';
import type { WardenWalk } from '../npc/wardenWalk.js';
import type { Guardian } from '../npc/guardian.js';
import type { Bench } from '../salvage/bench.js';
import { FixedModel } from '../salvage/fixedModel.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { diagnose } from '../salvage/work.js';
import { CRATE_TOP, placeAt } from '../salvage/workPlace.js';
import { siteItem, vaultStep } from './arc.js';
import { standingPlace, type StandingPlace } from './sitePlace.js';
import { codeDigit } from './quests.js';
import type { StoryState } from './state.js';
import type { Line, StoryUi } from './storyUi.js';

/** Wnęka zasilania na lewym boku Strażnika, w jego układzie, w metrach świata. */
const BAY = { x: 0.92, y: 0.36, z: 0.16, yaw: 1.2, tilt: -0.96 } as const;
const TALK = 3.6 * GAME_SCALE.pix;

export interface VaultWorld {
  state: StoryState;
  guardian: Guardian;
  bench: Bench;
  library: SalvageLibrary;
  director: Director;
  actor: () => Actor;
  ui: Pick<StoryUi, 'say' | 'ask' | 'toast' | 'refresh'>;
  register: (meshes: readonly AbstractMesh[]) => void;
  frame: (shot?: Shot) => void;
  plug: () => Vector3;
  connect: (from: Vector3, to: Vector3) => void;
  disconnect: () => void;
  /** Oddaje Strażnikowi nogi: zwalnia jego miejsce i zaczyna prowadzić go za Pixem. */
  free: () => WardenWalk;
  learn: () => void;
  save: () => void;
}

const line = (speaker: Line['speaker'], key: TextKey, values?: Line['values']): Line =>
  values === undefined ? { speaker, key } : { speaker, key, values };

/** VAULT-07: oględziny, wymiana akumulatora na miejscu, pierwsza rozmowa i późniejsze uwolnienie. */
export class VaultQuest {
  readonly #world: VaultWorld;
  readonly #bay: FixedModel;
  readonly place: StandingPlace;
  #walk: WardenWalk | undefined;

  constructor(world: VaultWorld) {
    this.#world = world;
    const { state, guardian, library, register } = world;
    const { position, rotation } = guardian.model.node;
    const pose = (): ItemPose => {
      const yaw = rotation.y;
      return {
        position: placeAt({ position, yaw }, BAY.x, BAY.y, BAY.z),
        rotation: Quaternion.RotationYawPitchRoll(yaw + BAY.yaw, BAY.tilt, 0),
      };
    };
    this.#bay = new FixedModel(library, () => state.bin.store, register, pose);
    this.place = standingPlace({
      actor: world.actor,
      fixed: pose(),
      floor: position.y,
      reach: 0.62,
      squat: 0.03,
      top: CRATE_TOP,
      tray: { x: -0.74, z: 0.42 },
      toolsAt: { x: 0.52, z: 0.4 },
      tables: [
        { x: -0.74, z: 0.42, yaw: 0.2 },
        { x: 0.66, z: 0.4, yaw: -0.15 },
      ],
      cover: { x: -1.2, z: 0.3 },
    });
    if (state.arc.vault.isFree) {
      guardian.standUp();
      this.#walk = world.free();
    } else if (state.arc.vault.isAwake) {
      guardian.wake();
    }
    void this.refresh();
  }

  get #uid(): string | undefined {
    return siteItem(this.#world.state.bin.store, 'vaultBay');
  }

  refresh(): Promise<void> {
    return this.#bay.refresh(this.#uid);
  }

  /** Mocniejszy pakiet siedzi we wnęce, a panel jest zamknięty. */
  get #isStrong(): boolean {
    const { store } = this.#world.state.bin;
    const bay = this.#uid;
    const pack = bay === undefined ? undefined : itemInSlot(store, bay, 'pack');
    return bay !== undefined && pack !== undefined && store.all[pack]?.def === 'strongPack' && diagnose(store, bay).works;
  }

  label(): TextKey | undefined {
    const { arc, bin } = this.#world.state;
    if (arc.vault.isAwake) {
      return 'prompt.wardenTalk';
    }
    const step = vaultStep(arc, bin.store);
    return step === 'examine' ? 'prompt.wardenExamine' : step === 'talk' ? 'prompt.plug' : 'prompt.wardenOpen';
  }

  async use(): Promise<void> {
    const { state, ui, guardian } = this.#world;
    const { vault } = state.arc;
    if (vault.isAwake) {
      await this.#speak();
      return;
    }
    const step = vaultStep(state.arc, state.bin.store);
    if (step === 'talk') {
      await this.#wake();
      return;
    }
    if (step === 'examine') {
      this.#frame(guardian.model.node.position);
      await this.#look();
      await ui.say([line('system', 'vault.report'), line('pix', 'vault.pix1'), line('pix', 'vault.pix2')]);
      vault.isExamined = true;
      this.#world.learn();
      ui.refresh();
      this.#world.save();
    }
    await this.#service();
  }

  /** Pix kładzie dłoń na boku robota i zagląda do środka przez kratkę. */
  async #look(): Promise<void> {
    const { director } = this.#world;
    const actor = this.#world.actor();
    const { place } = this;
    const spot = placeAt(place, 0, 0, place.edge);
    const at = place.fixed?.position ?? spot;
    const grip = (): Grip => ({
      point: at.add(new Vector3(0, 0.42, 0)).add(placeAt(place, 0.1, 0, 0.16).subtract(placeAt(place, 0, 0, 0))),
      fingers: facing(actor.puppet, 0.1, 0.1, 1),
      thumb: facing(actor.puppet, 1, 0.5, 0),
      curl: 0.2,
    });
    await director.play(
      (function* () {
        yield* walkUp(actor, { x: spot.x, z: spot.z }, place.yaw + Math.PI);
        yield* reach(actor, 'right', 0.6, grip);
        yield* during(0.9, (share) => {
          actor.puppet.pose.headYaw = 0.2 * Math.sin(share * 5);
        });
        yield* release(actor, 0.5);
      })(),
    );
  }

  /** Panel serwisowy na boku. Po zamontowaniu naładowanego pakietu Pix od razu wie, co dalej. */
  async #service(): Promise<void> {
    const { bench, state, ui, guardian } = this.#world;
    const uid = this.#uid;
    if (uid === undefined) {
      return;
    }
    this.#bay.isHidden = true;
    guardian.isServiced = true;
    try {
      await bench.workAt({
        uid,
        place: this.place,
        views: [
          { yaw: -1.4, pitch: 0.8 },
          { yaw: -1.15, pitch: 0.95 },
        ],
        enter: () => this.place.enter(),
        leave: () => this.place.leave(),
      });
    } finally {
      await this.refresh();
      this.#bay.isHidden = false;
      guardian.isServiced = false;
    }
    if (vaultStep(state.arc, state.bin.store) === 'talk' && !state.arc.vault.isAwake) {
      await ui.say([line('pix', 'vault.pixMount')]);
      await this.#wake();
    } else if (state.arc.vault.isAwake && this.#isStrong) {
      await this.#free();
    }
  }

  #frame({ x, y, z }: { x: number; y: number; z: number }): void {
    const { walker } = this.#world.director.puppet;
    this.#world.frame({
      center: new Vector3((x + walker.x) / 2, y + 0.6 * GAME_SCALE.pix, (z + walker.z) / 2),
      size: TALK,
    });
  }

  /** Pierwsze połączenie wtyczką: kontrolki, głowa, oczy i wskazówka do kontenera. */
  async #wake(): Promise<void> {
    const { state, guardian, ui, director, plug, connect, disconnect } = this.#world;
    const d = codeDigit(state);
    this.#frame(guardian.model.node.position);
    connect(plug(), guardian.socket);
    guardian.wake();
    await director.play(during(2.8));
    await ui.say([line('warden', 'warden.1')]);
    guardian.giveCode();
    await ui.say([line('warden', 'warden.2', { d }), line('warden', 'warden.3')]);
    state.frag2 = true;
    state.arc.vault.isAwake = true;
    ui.refresh();
    this.#world.save();
    await ui.say([line('warden', 'vault.drive1'), line('pix', 'vault.drive2')]);
    state.arc.vault.knowsDrive = true;
    disconnect();
    this.#world.learn();
    await ui.say([line('pix', 'pix.wardenThink', { d })]);
  }

  async #speak(): Promise<void> {
    const { state, ui, guardian } = this.#world;
    this.#frame(guardian.model.node.position);
    if (state.arc.vault.isFree) {
      const walk = this.#walk;
      const pick = await ui.ask(
        [line('warden', 'vault.free1')],
        [
          walk?.isFollowing === true ? { id: 'wait', key: 'order.wait' } : { id: 'follow', key: 'order.follow' },
          { id: 'no', key: 'hud.close' },
        ],
      );
      if (walk !== undefined && pick !== 'no') {
        walk.isFollowing = pick === 'follow';
      }
      return;
    }
    if (this.#isStrong) {
      await this.#free();
      return;
    }
    const pick = await ui.ask(
      [line('warden', 'vault.awake')],
      [
        { id: 'code', key: 'vault.askCode' },
        { id: 'open', key: 'prompt.wardenOpen' },
        { id: 'no', key: 'hud.close' },
      ],
    );
    if (pick === 'code') {
      guardian.giveCode();
      await ui.say([line('warden', 'warden.2', { d: codeDigit(state) })]);
    } else if (pick === 'open') {
      await this.#service();
    }
  }

  /** Z mocniejszym pakietem rusza napęd, a Strażnik wstaje i dołącza do Pixa. */
  async #free(): Promise<void> {
    const { state, ui, guardian, director } = this.#world;
    this.#frame(guardian.model.node.position);
    await ui.say([line('warden', 'vault.free1'), line('pix', 'vault.free2')]);
    guardian.standUp();
    await director.play(during(3.2));
    state.arc.vault.isFree = true;
    this.#walk = this.#world.free();
    ui.refresh();
    this.#world.save();
  }
}
