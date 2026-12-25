import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { t, type TextKey } from '../../i18n/index.js';
import type { Side } from '../animation/bodyPose.js';
import type { Director } from '../animation/director.js';
import { during, ease, mix, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import type { CameraRig } from '../cameraRig.js';
import { fitView, type FreeArea } from '../framing.js';
import { facing, hop, reach, release, walkUp, type Actor, type Grip } from '../home/gestures.js';
import type { Interactions } from '../interactions.js';
import { handsBusy } from '../items/bag.js';
import { isInside, type LocalLight } from '../layout.js';
import { ARM_READY, OFFICE, OfficeRoom, TERMINAL, type OfficeImage } from '../office/officeRoom.js';
import { OfficeWing } from '../office/officeWing.js';
import { ROOM } from '../office/wing.js';
import type { Bench } from '../salvage/bench.js';
import { pocket } from '../salvage/carry.js';
import { FixedModel } from '../salvage/fixedModel.js';
import type { LooseItem, SalvageLibrary } from '../salvage/library.js';
import { diagnose } from '../salvage/work.js';
import { CRATE_TOP, placeAt } from '../salvage/workPlace.js';
import type { ViewArea } from '../view.js';
import type { BinWorld } from '../world.js';
import { siteItem } from './arc.js';
import { touchPoint } from './pixScripts.js';
import { SCAN_ROWS, SOCKETS } from './scan.js';
import { standingPlace, type StandingPlace } from './sitePlace.js';
import type { StoryState } from './state.js';
import type { Line, StoryUi } from './storyUi.js';

/** Panel raportu na ekranie. */
export interface ScanScreen {
  open: () => void;
  progress: (share: number) => void;
  reveal: (step: number) => void;
  read: () => Promise<void>;
  readonly area: FreeArea;
}

export interface OfficeWorld {
  scene: Scene;
  state: StoryState;
  world: BinWorld;
  library: SalvageLibrary;
  bench: Bench;
  director: Director;
  interactions: Interactions;
  rig: CameraRig;
  actor: () => Actor;
  ui: Pick<StoryUi, 'say' | 'ask' | 'toast' | 'refresh'> & { scan: ScanScreen };
  run: (action: () => Promise<void>) => void;
  register: (meshes: readonly AbstractMesh[]) => void;
  setLight: (light: LocalLight, isOn: boolean) => void;
  aspect: () => number;
  learn: () => void;
  save: () => void;
}

const STEPS = SCAN_ROWS.length + SOCKETS.length + 1;
/** Czas jednego wiersza raportu i cisza przed ostatnim zdaniem, w sekundach. */
const PACE = { sweep: 5.2, row: 0.95, socket: 0.55, silence: 1.4 } as const;
const say = (key: TextKey, speaker: Line['speaker'] = 'pix'): Line => ({ speaker, key });

/** Dawny gabinet: tusz na podłodze, naprawa terminala, włączenie i skan Pixa w fotelu. */
export class OfficeQuest {
  readonly #world: OfficeWorld;
  readonly #terminal: FixedModel;
  readonly #place: StandingPlace;
  #wing: OfficeWing | undefined;
  #room: OfficeRoom | undefined;
  #ink: LooseItem | undefined;
  #time = 0;
  #drawIn = 0;
  #scan: number | undefined;

  constructor(world: OfficeWorld) {
    this.#world = world;
    const { state, library, register, actor } = world;
    const pose = {
      position: new Vector3(TERMINAL.x, TERMINAL.y, TERMINAL.z),
      rotation: Quaternion.RotationYawPitchRoll(TERMINAL.yaw, TERMINAL.tilt, 0),
    };
    this.#terminal = new FixedModel(library, () => state.bin.store, register, () => pose);
    this.#place = standingPlace({
      actor,
      fixed: pose,
      floor: 0,
      reach: 0.62,
      squat: 0.02,
      top: CRATE_TOP,
      tray: { x: -0.86, z: 0.78 },
      toolsAt: { x: 0.62, z: 0.86 },
      tables: [
        { x: -0.86, z: 0.78, yaw: 0.12 },
        { x: 0.76, z: 0.84, yaw: -0.1 },
      ],
      cover: { x: -1.5, z: 0.9 },
      slide: 0.3,
    });
    this.#addInteractions();
    void this.#build();
  }

  get #uid(): string | undefined {
    return siteItem(this.#world.state.bin.store, 'terminal');
  }

  get #isFixed(): boolean {
    const uid = this.#uid;
    return uid !== undefined && diagnose(this.#world.state.bin.store, uid).works;
  }

  /** Cel misji gabinetu na mapach. */
  get spot(): { x: number; y: number; z: number; name: TextKey } | undefined {
    const { room, scan } = this.#world.state.arc;
    return room.isTold && scan === 'none'
      ? { x: OFFICE.chair.x, y: 0, z: OFFICE.chair.z, name: 'map.goal.office' }
      : undefined;
  }

  async #build(): Promise<void> {
    const { library, world, register, scene, state } = this.#world;
    try {
      const [wing, room] = await Promise.all([
        OfficeWing.create(library, world, register),
        OfficeRoom.create(library, scene),
        this.#terminal.refresh(this.#uid),
      ]);
      this.#wing = wing;
      register(room.meshes);
      this.#room = room;
      room.power(state.arc.room.isOn);
      this.#world.setLight(room.light, state.arc.room.isOn);
      this.#drawIdle();
      if (!state.arc.ink.isTaken) {
        const ink = await library.sample('inkCartridge');
        const { x, z, yaw } = OFFICE.ink;
        ink.node.position.set(x, 0, z);
        ink.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
        register([ink.mesh]);
        this.#ink = ink;
      }
    } catch (error) {
      console.error('Nie udało się pokazać gabinetu.', error);
    }
  }

  update(dt: number, view: ViewArea): void {
    this.#time += dt;
    this.#wing?.update(view);
    this.#room?.update(dt, view);
    const { state, director, learn, save } = this.#world;
    const { walker } = director.puppet;
    if (!state.arc.room.isFound && isInside(ROOM, walker.x, walker.z, -0.3)) {
      state.arc.room.isFound = true;
      learn();
      save();
    }
    this.#drawIn -= dt;
    if (state.arc.room.isOn && this.#drawIn <= 0 && isInside(ROOM, walker.x, walker.z, 6)) {
      this.#drawIn = this.#scan === undefined ? 1.2 : 0.09;
      this.#drawIdle();
    }
  }

  /** Główny ekran pokazuje prawdziwy etap badania, a boczne stan pokoju. */
  #drawIdle(): void {
    const room = this.#room;
    if (room === undefined) {
      return;
    }
    const scan = this.#scan;
    const main: OfficeImage =
      scan === undefined
        ? { title: t('scan.title'), lines: [t('office.screenReady'), t('office.screenChair')] }
        : { title: t('scan.running'), lines: SCAN_ROWS.slice(0, Math.floor(scan * 4)).map(({ name }) => t(name)), progress: Math.min(1, scan), scan: Math.min(1, scan) };
    room.draw(0, main);
    room.draw(1, { title: t('office.screenArms'), lines: [t('office.screenOk')], progress: 0.72 + 0.05 * Math.sin(this.#time) });
    room.draw(2, { title: t('office.screenPower'), lines: [t('office.screenOk')], progress: 0.88 + 0.04 * Math.sin(this.#time * 1.7) });
  }

  #addInteractions(): void {
    const { interactions, state, run } = this.#world;
    const isFree = (): boolean => !handsBusy(state);
    const { arc } = state;
    const walker = this.#world.director.puppet.walker;
    interactions.add({
      id: 'office ink',
      kind: 'item',
      subject: { id: 'office ink', name: 'inv.inkCartridge' },
      x: OFFICE.ink.x,
      y: 0.12,
      z: OFFICE.ink.z,
      pickRadius: 0.6,
      reach: 2.2,
      get approach() {
        const dx = walker.x - OFFICE.ink.x;
        const dz = walker.z - OFFICE.ink.z;
        const length = Math.max(0.01, Math.hypot(dx, dz));
        return { x: OFFICE.ink.x + (dx / length) * 0.8, z: OFFICE.ink.z + (dz / length) * 0.8, yaw: Math.atan2(-dx, -dz) };
      },
      label: () => (arc.ink.isTaken || !isFree() ? undefined : 'prompt.pickup'),
      perform: () => {
        run(() => this.#takeInk());
      },
    });
    const front = placeAt(this.#place, 0, 0, 1.1);
    interactions.add({
      id: 'office terminal',
      kind: 'monitor',
      subject: { id: 'office terminal', name: 'name.terminal' },
      x: TERMINAL.x,
      y: 0.8,
      z: TERMINAL.z,
      pickRadius: 0.8,
      reach: 2.4,
      approach: { x: front.x, z: front.z, yaw: Math.PI },
      label: () => {
        if (arc.room.isOn || !isFree()) {
          return undefined;
        }
        return this.#isFixed && arc.room.isTold
          ? 'prompt.powerOn'
          : arc.room.isExamined
            ? 'prompt.repairTerminal'
            : 'prompt.examineTerminal';
      },
      perform: () => {
        run(() => this.#useTerminal());
      },
    });
    const { x, z, yaw } = OFFICE.chair;
    interactions.add({
      id: 'office chair',
      kind: 'other',
      subject: { id: 'office chair', name: 'name.scanChair' },
      x,
      y: 0.9,
      z,
      pickRadius: 0.9,
      reach: 2.8,
      approach: { x: x + 1.5 * Math.sin(yaw), z: z + 1.5 * Math.cos(yaw), yaw: yaw + Math.PI },
      label: () => (!isFree() ? undefined : arc.room.isOn ? 'prompt.scan' : 'prompt.inspect'),
      perform: () => {
        run(() => (arc.room.isOn ? this.#useChair() : this.#world.ui.say([say('office.chairOff', 'system')])));
      },
    });
  }

  async #takeInk(): Promise<void> {
    const { director, state, ui, library, save } = this.#world;
    const ink = this.#ink;
    const from = new Vector3(OFFICE.ink.x, 0.14, OFFICE.ink.z);
    await director.play(touchPoint(director.puppet, from, () => undefined));
    if (ink !== undefined) {
      this.#ink = undefined;
      await director.play(pocket(director.puppet, ink, from));
      library.discard(ink);
    }
    state.arc.ink.isTaken = true;
    save();
    ui.refresh();
    ui.toast('toast.gotInk', 'reward');
    await ui.say([say('pix.ink')]);
  }

  async #useTerminal(): Promise<void> {
    const { state, ui, learn, save } = this.#world;
    const { room } = state.arc;
    if (!room.isTold) {
      await ui.say([say('office.look')]);
      return;
    }
    if (this.#isFixed) {
      await this.#powerOn();
      return;
    }
    if (!room.isExamined) {
      await ui.say([say('office.dead', 'system')]);
    }
    await this.#service(async () => {
      if (!room.isExamined) {
        room.isExamined = true;
        ui.refresh();
        learn();
        save();
        await ui.say([say('office.pixDead')]);
      }
    });
    // Stan zmienił się w czasie pracy, więc trzeba odczytać go od nowa.
    const isFixedNow = (): boolean => this.#isFixed;
    if (isFixedNow()) {
      await this.#powerOn();
    }
  }

  /** Naprawa na miejscu. Zdjęte i założone części zapisują się po każdym kroku. */
  async #service(before: () => Promise<void>): Promise<void> {
    const { bench } = this.#world;
    const uid = this.#uid;
    if (uid === undefined) {
      return;
    }
    await before();
    this.#terminal.isHidden = true;
    try {
      await bench.workAt({
        uid,
        place: this.#place,
        views: [
          { yaw: 1.35, pitch: 0.85 },
          { yaw: 1.1, pitch: 1 },
          { yaw: -1.3, pitch: 0.85 },
        ],
        enter: () => this.#place.enter(),
        leave: () => this.#place.leave(),
      });
    } finally {
      await this.#terminal.refresh(uid);
      this.#terminal.isHidden = false;
    }
  }

  async #powerOn(): Promise<void> {
    const { state, ui, director, rig, setLight, learn, save } = this.#world;
    const room = this.#room;
    const actor = this.#world.actor();
    const button = new Vector3(TERMINAL.x + 1.15, 0.72, TERMINAL.z + 0.12);
    await director.play(touchPoint(actor.puppet, button, () => undefined));
    cue('device.start', button);
    rig.orbit = { center: new Vector3(50.4, 1.1, 48.4), yaw: 0.55, pitch: 0.42, size: 5.6 };
    this.#drawIdle();
    room?.power(true, true);
    if (room !== undefined) {
      setLight(room.light, true);
    }
    await director.play(during(3.6));
    state.arc.room.isOn = true;
    save();
    ui.refresh();
    learn();
    await ui.say([say('office.on', 'system'), say('office.pixOn')]);
    rig.orbit = undefined;
  }

  async #useChair(): Promise<void> {
    const { state, ui } = this.#world;
    const { arc } = state;
    const pick = await ui.ask(
      [say('office.askScan', 'system')],
      [
        { id: 'scan', key: 'prompt.scan' },
        ...(arc.scan === 'none' ? [] : [{ id: 'read', key: 'prompt.readScan' } as const]),
        { id: 'no', key: 'office.notNow' },
      ],
    );
    if (pick === 'scan') {
      await this.#scanPix();
    } else if (pick === 'read') {
      ui.scan.open();
      ui.scan.progress(1);
      for (let step = 0; step < STEPS; step++) {
        ui.scan.reveal(step);
      }
      await ui.scan.read();
    }
  }

  /** Miejsce w układzie fotela: +Z to jego przód. */
  #at(x: number, y: number, z: number): Vector3 {
    const { yaw } = OFFICE.chair;
    return placeAt({ position: new Vector3(OFFICE.chair.x, 0, OFFICE.chair.z), yaw }, x, y, z);
  }

  #aim(stage: 'wide' | 'close'): void {
    const { rig, aspect, ui } = this.#world;
    const { yaw } = OFFICE.chair;
    const points =
      stage === 'wide'
        ? [this.#at(0, 0, 1.9), this.#at(-1.6, 0, -1), this.#at(1.6, 2.1, 1.2), new Vector3(49.4, 2.3, 45.4), new Vector3(52.8, 2.3, 45.4)]
        : [this.#at(-0.75, 0.3, 0.7), this.#at(0.75, 0.3, 0.7), this.#at(-0.6, 2.1, 0), this.#at(0.6, 2.1, 0)];
    const view = stage === 'wide' ? { yaw: yaw - 0.1, pitch: 0.5 } : { yaw: yaw + 0.62, pitch: 0.3 };
    rig.orbit = fitView(view, { points, aspect: aspect(), ...(stage === 'close' ? { area: ui.scan.area } : {}), least: 2 });
  }

  async #scanPix(): Promise<void> {
    const { state, ui, director, rig, learn, save } = this.#world;
    const room = this.#room;
    let sit = (): void => undefined;
    const seated = new Promise<void>((resolve) => {
      sit = resolve;
    });
    let isEnding = false;
    const finished = director.play(this.#sitThrough(sit, () => isEnding));
    this.#aim('wide');
    try {
      await seated;
      ui.scan.open();
      this.#aim('close');
      room?.aimArm(0, { turn: 0.35, lift: 0.1, fold: 0.95, head: 0.15 });
      room?.aimArm(1, { turn: -0.2, lift: 0.1, fold: 0.95, head: 0.15 });
      this.#scan = 0;
      if (room !== undefined) {
        room.bar = 1;
      }
      await this.#wait(PACE.sweep, (share) => {
        this.#scan = share;
        ui.scan.progress(share);
      });
      if (room !== undefined) {
        room.bar = 0;
      }
      for (let step = 0; step < STEPS; step++) {
        if (step === STEPS - 1) {
          await this.#wait(PACE.silence);
        }
        ui.scan.reveal(step);
        cue('step.latch');
        await this.#wait(step < SCAN_ROWS.length ? PACE.row : PACE.socket);
      }
      const isFirst = state.arc.scan === 'none';
      if (isFirst) {
        state.arc.scan = 'done';
        save();
        ui.refresh();
      }
      await ui.scan.read();
      isEnding = true;
      if (isFirst) {
        learn();
        await ui.say([say('scan.pix1'), say('scan.pix2')]);
      }
    } finally {
      isEnding = true;
      this.#scan = undefined;
      room?.aimArm(0, ARM_READY);
      room?.aimArm(1, ARM_READY);
      this.#drawIdle();
      await finished;
      rig.orbit = undefined;
    }
  }

  #waits: { left: number; total: number; step: (share: number) => void; done: () => void }[] = [];

  /** Odlicza czas gry w trakcie siedzenia, więc pauza zatrzymuje też badanie. */
  #wait(seconds: number, step: (share: number) => void = () => undefined): Promise<void> {
    return new Promise((done) => {
      this.#waits.push({ left: seconds, total: seconds, step, done });
    });
  }

  #tick(dt: number): void {
    for (const wait of this.#waits) {
      wait.left -= dt;
      wait.step(Math.min(1, 1 - Math.max(0, wait.left) / wait.total));
    }
    const ready = this.#waits.filter(({ left }) => left <= 0);
    this.#waits = this.#waits.filter(({ left }) => left > 0);
    for (const { done } of ready) {
      done();
    }
  }

  /** Pix odwraca się tyłem do fotela, wskakuje, kładzie dłonie na podłokietnikach i opiera plecy. */
  *#sitThrough(onSeated: () => void, isEnding: () => boolean): Script {
    const actor = this.#world.actor();
    const { puppet, body } = actor;
    const { walker, pose } = puppet;
    const { yaw } = OFFICE.chair;
    const front = this.#at(0, 0, 1.02);
    const seat = this.#at(0, 0, 0.1);
    yield* walkUp(actor, { x: front.x, z: front.z }, yaw + Math.PI);
    yield* walkUp(actor, { x: front.x, z: front.z }, yaw);
    yield* hop(actor, body.hopTime, body.hopHeight, (share) => {
      walker.x = mix(front.x, seat.x, share);
      walker.z = mix(front.z, seat.z, share);
      puppet.lift = 0.02 * share;
      pose.sit = share;
    });
    const grip = (side: Side) => (): Grip => {
      const sign = side === 'left' ? 1 : -1;
      return {
        // Lewa strona Pixa to +X jego układu, a on patrzy tam, gdzie fotel.
        point: this.#at(sign * 0.4, 0.81, 0.27),
        fingers: facing(puppet, 0, -0.12, 1),
        thumb: facing(puppet, -sign, 0.1, 0.2),
        curl: 0.35,
      };
    };
    yield* reach(actor, 'left', 0.4, grip('left'), { other: grip('right') });
    yield* reach(actor, 'right', 0.35, grip('right'), { other: grip('left') });
    const from = { lean: pose.lean, tilt: pose.tilt, pitch: pose.headPitch, yaw: pose.headYaw };
    yield* during(0.8, (share) => {
      const part = ease(share);
      pose.lean = mix(from.lean, -0.16, part);
      pose.tilt = mix(from.tilt, 0, part);
      pose.headPitch = mix(from.pitch, 0, part);
      pose.headYaw = mix(from.yaw, 0, part);
    });
    onSeated();
    let time = 0;
    while (!isEnding()) {
      const dt = yield;
      time += dt;
      this.#tick(dt);
      pose.headYaw = 0.12 * Math.sin(time * 0.6);
    }
    yield* release(actor, 0.45);
    yield* hop(actor, body.hopTime, body.hopHeight * 0.7, (share) => {
      walker.x = mix(seat.x, front.x, share);
      walker.z = mix(seat.z, front.z, share);
      puppet.lift = 0.02 * (1 - share);
      pose.sit = 1 - share;
    });
    puppet.lift = 0;
  }
}
