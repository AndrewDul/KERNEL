import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { TextKey } from '../../i18n/index.js';
import { t } from '../../i18n/index.js';
import type { Side } from '../animation/bodyPose.js';
import type { Director } from '../animation/director.js';
import { during, type Script } from '../animation/script.js';
import { cue } from '../audioEvents.js';
import { CHAIR_Z, firstSteps, leaveChair, placeChair, sitForLegs } from '../home/legScripts.js';
import { benchSpot } from '../home/benchScripts.js';
import { flat, walkUp, MOL_BODY, type Actor, type Body, type ItemPose } from '../home/gestures.js';
import type { HomeLife } from '../home/homeLife.js';
import { itemInSlot, WEAR, type ItemStore } from '../items/store.js';
import type { ItemId } from '../items/defs.js';
import { LONG_BODY } from '../npc/molLegs.js';
import type { Mol, MolTask } from '../npc/mol.js';
import type { Bench } from '../salvage/bench.js';
import { FixedModel } from '../salvage/fixedModel.js';
import type { SalvageLibrary } from '../salvage/library.js';
import { workSteps } from '../salvage/work.js';
import { CRATE_TOP } from '../salvage/workPlace.js';
import { siteItem } from './arc.js';
import { standingPlace, type StandingPlace } from './sitePlace.js';
import type { StoryState } from './state.js';
import type { CardScreen, CardView, StoryUi } from './storyUi.js';

export interface LegsWorld {
  state: StoryState;
  mol: Mol;
  home: HomeLife;
  bench: Bench;
  library: SalvageLibrary;
  director: Director;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'> & { card: CardScreen };
  register: (meshes: readonly AbstractMesh[]) => void;
  plug: () => Vector3;
  connect: (from: Vector3, to: Vector3) => void;
  disconnect: () => void;
  orbit: (view: { yaw: number; pitch: number; points: readonly Vector3[]; least: number } | undefined) => void;
  /** Nowe nogi dla modelu Patcha. Wczytują się dopiero przed wymianą. */
  loadLegs: () => Promise<void>;
  learn: () => void;
  save: () => void;
}

const SIDES = ['L', 'R'] as const;
type LegSide = (typeof SIDES)[number];

/** Stan jednego biodra. `mixed` znaczy, że noga jest w trakcie wymiany. */
export type HipState = 'old' | 'mixed' | 'new';

export function hipState(store: ItemStore, hips: string, side: LegSide): HipState {
  const leg = itemInSlot(store, hips, `leg${side}`);
  const def = leg === undefined ? undefined : store.all[leg]?.def;
  const steps = workSteps(store, hips).filter(({ path }) => path.endsWith(side));
  const off = steps.filter(({ isOff }) => isOff).map(({ step }) => step.id);
  if (def === `molLeg${side}`) {
    return off.length === 0 ? 'new' : 'mixed';
  }
  // Fabryczne biodro nie miało serwomotoru ani adaptera, więc ich brak nic nie znaczy.
  return def === `molLegOld${side}` && off.every((id) => id.startsWith('servo') || id.startsWith('adapter')) ? 'old' : 'mixed';
}

/** Dopóki jedna noga jest nowa albo rozkręcona, Patch nie może wstać. */
export function isHalfway(store: ItemStore, hips: string): boolean {
  const states = SIDES.map((side) => hipState(store, hips, side));
  return !states.every((state) => state === 'old') && !states.every((state) => state === 'new');
}

export interface LegStock {
  legL: boolean;
  legR: boolean;
  servos: number;
  adapters: number;
  wires: number;
}

/** Części nóg pod ręką i te już zamontowane. */
export function legStock(store: ItemStore, hips: string): LegStock {
  const count = (accepts: readonly ItemId[]): number =>
    Object.values(store.all).reduce((sum, { def, at, wear, n }) => {
      const isHere = at.in === 'bag' || at.in === 'stash' || at.in === 'tray' || (at.in === 'device' && at.owner === hips);
      return sum + (accepts.includes(def) && isHere && wear !== WEAR.broken ? n : 0);
    }, 0);
  return {
    legL: count(['molLegL']) > 0,
    legR: count(['molLegR']) > 0,
    servos: Math.min(2, count(['servo'])),
    adapters: Math.min(2, count(['legAdapter'])),
    wires: Math.min(2, count(['cables', 'harness'])),
  };
}

export const hasAllLegParts = ({ legL, legR, servos, adapters, wires }: LegStock): boolean =>
  legL && legR && servos === 2 && adapters === 2 && wires === 2;

/** Dłuższy krok: Patch siedzi na krześle przy warsztacie, a Pix kuca obok i wymienia mu nogi. */
export class LegsScene {
  readonly #world: LegsWorld;
  readonly #hips: FixedModel;
  #side: Side | undefined;
  #isEnding = false;
  #task: MolTask | undefined;
  /** Trwa scena, więc Patch nie może iść gdzie indziej. */
  isOn = false;

  constructor(world: LegsWorld) {
    this.#world = world;
    const { library, state, register } = world;
    this.#hips = new FixedModel(library, () => state.bin.store, register, () => this.#pose());
    this.#hips.isHidden = true;
  }

  get #uid(): string | undefined {
    return siteItem(this.#world.state.bin.store, 'molHips');
  }

  get isHalfway(): boolean {
    const uid = this.#uid;
    return uid !== undefined && !this.#world.state.arc.legs.isDone && isHalfway(this.#world.state.bin.store, uid);
  }

  /** Po wczytaniu: Patch z nowymi nogami albo siedzący na krześle w połowie wymiany. */
  async restore(): Promise<void> {
    const { state, mol, loadLegs } = this.#world;
    if (state.arc.legs.isDone) {
      await loadLegs();
      mol.setLegs('new');
    } else if (this.isHalfway) {
      await loadLegs();
      await this.#sit(true);
      this.#side = undefined;
    }
  }

  /** Środek bioder siedzącego Patcha. */
  #pose(): ItemPose {
    const { mol } = this.#world;
    const position = mol.bone('Thigh_L').add(mol.bone('Thigh_R')).scaleInPlace(0.5);
    return { position, rotation: Quaternion.RotationAxis(Vector3.Up(), mol.stroller.walker.yaw) };
  }

  /** Karta modyfikacji: co jest, co będzie i czego brakuje. Zwraca true, gdy gracz zaczyna. */
  async consider(): Promise<boolean> {
    const { state, ui } = this.#world;
    const uid = this.#uid;
    if (uid === undefined) {
      return false;
    }
    const stock = legStock(state.bin.store, uid);
    const isReady = hasAllLegParts(stock);
    const leg = (side: LegSide, label: TextKey): CardView['rows'][number] => {
      const hasNew = side === 'L' ? stock.legL : stock.legR;
      const isNew = hipState(state.bin.store, uid, side) === 'new';
      return {
        icon: `items/molLeg${side}.webp`,
        label: t(label),
        value: t(isNew ? 'legs.long' : hasNew ? 'legs.change' : 'legs.noPart'),
        tone: hasNew ? 'good' : 'bad',
      };
    };
    const pair = (icon: string, label: TextKey, n: number): CardView['rows'][number] => ({
      icon: `items/${icon}.webp`,
      label: t(label),
      value: `${String(n)}/2`,
      tone: n === 2 ? 'good' : 'bad',
    });
    const pick = await ui.card.show({
      title: t('legs.title'),
      status: t('legs.status'),
      marks: { legL: stock.legL ? 'good' : 'bad', legR: stock.legR ? 'good' : 'bad' },
      rows: [
        leg('L', 'legs.rowL'),
        leg('R', 'legs.rowR'),
        pair('servo', 'legs.servos', stock.servos),
        pair('legAdapter', 'legs.adapters', stock.adapters),
        pair('cables', 'legs.wires', stock.wires),
        { label: t('legs.effect'), value: t('legs.effectValue'), tone: 'good' },
        { label: t('legs.others'), value: t('legs.locked'), tone: 'off' },
      ],
      ...(isReady ? {} : { note: t('legs.missing') }),
      buttons: [
        { id: 'begin', key: this.isHalfway ? 'legs.resume' : 'legs.begin', isOff: !isReady, tone: 'good' },
        { id: 'back', key: 'legs.back' },
      ],
    });
    ui.card.close();
    return pick === 'begin';
  }

  /** Pix odchodzi sprzed stołu, żeby Patch miał wolną drogę do krzesła. */
  async #stepAside(): Promise<void> {
    const { home, director } = this.#world;
    const { bench } = home.benchSet;
    const { actor } = home;
    const { walker } = actor.puppet;
    const spots = [bench.at(-1.7, 0, 3.7), bench.at(3, 0, 3.4)];
    const [spot] = spots.sort((a, b) => Math.hypot(a.x - walker.x, a.z - walker.z) - Math.hypot(b.x - walker.x, b.z - walker.z));
    const chair = bench.at(0, 0, CHAIR_Z);
    if (spot !== undefined && Math.hypot(chair.x - walker.x, chair.z - walker.z) < 3.4) {
      await director.play(walkUp(actor, flat(spot), Math.atan2(chair.x - spot.x, chair.z - spot.z)));
    }
  }

  /** Patch siada na krześle. Zajęcie trwa, dopóki `#isEnding` go nie zakończy. */
  #sit(isSeated: boolean): Promise<void> {
    const { mol, home } = this.#world;
    const set = home.benchSet;
    this.#isEnding = false;
    return new Promise((resolve) => {
      const invite = (): void => {
        const call = window.setInterval(() => {
          // Patch najpierw kończy to, co robi.
          if (mol.send(task)) {
            window.clearInterval(call);
          }
        }, 300);
      };
      const task: MolTask = {
        id: 'legs',
        spot: benchSpot(set, 'mol'),
        talkSpot: flat(set.bench.at(1.2, 0, CHAIR_Z + 0.9)),
        retries: 40,
        play: (actor) => this.#sitting(actor, isSeated, resolve),
        onEnd: (hasPlayed) => {
          // Patch nie doszedł, bo coś zastawiło mu drogę. Próbuje od nowa, aż usiądzie.
          if (!hasPlayed && !this.#isEnding) {
            invite();
          }
        },
      };
      this.#task = task;
      if (isSeated) {
        placeChair(set);
        const seat = set.bench.at(0, 0, CHAIR_Z);
        mol.act({ x: seat.x, z: seat.z, yaw: set.bench.yaw }, task.play);
        return;
      }
      invite();
    });
  }

  /** Zamienia nogi postaci na model z osobnymi mocowaniami albo z powrotem. */
  async #swapModel(isWorking: boolean): Promise<void> {
    const { mol } = this.#world;
    if (isWorking) {
      await this.#hips.refresh(this.#uid);
      this.#hips.place();
      this.#hips.isHidden = false;
      mol.setLegs('none');
    } else {
      this.#hips.isHidden = true;
    }
  }

  #placeFor(side: LegSide): StandingPlace {
    const { home } = this.#world;
    const fixed = this.#pose();
    const sign = side === 'L' ? 1 : -1;
    const yaw = home.benchSet.bench.yaw + (sign * Math.PI) / 2;
    return standingPlace({
      actor: () => home.actor,
      fixed,
      yaw,
      floor: 0,
      reach: 1.02,
      squat: 0.17,
      slide: 0.24,
      top: CRATE_TOP,
      // Skrzynki stoją od strony blatu, więc nie zasłaniają nóg.
      tray: { x: sign * 0.72, z: 0.4 },
      toolsAt: { x: sign * 0.68, z: 1.12 },
      tables: [
        { x: sign * 0.72, z: 0.4, yaw: 0.1 },
        { x: sign * 0.74, z: 1.12, yaw: -0.12 },
      ],
      cover: { x: sign * 1.3, z: 0.7 },
    });
  }

  /** Cała wymiana. Kończy się dopiero wtedy, gdy obie nogi są nowe. */
  async run(): Promise<void> {
    const { state, ui, home, loadLegs } = this.#world;
    const uid = this.#uid;
    if (uid === undefined || this.isOn) {
      return;
    }
    this.isOn = true;
    try {
      await loadLegs();
      if (this.#task === undefined || !this.#world.mol.isOccupied) {
        this.#world.mol.attend(undefined);
        await ui.say([{ speaker: 'pix', key: 'legs.start' }]);
        await this.#stepAside();
        await this.#sit(false);
      }
      await home.useStation(async () => {
        for (const side of SIDES) {
          if (hipState(state.bin.store, uid, side) !== 'new') {
            await this.#fit(uid, side);
            if (hipState(state.bin.store, uid, side) !== 'new') {
              return;
            }
            if (side === 'L') {
              await ui.say([{ speaker: 'pix', key: 'legs.side2' }]);
            }
          }
        }
        await this.#finish();
      });
      if (!state.arc.legs.isDone && !this.isHalfway) {
        // Gracz zrezygnował, zanim odkręcił cokolwiek.
        await this.#dismiss();
      }
    } finally {
      this.isOn = false;
      this.#side = undefined;
      ui.refresh();
    }
  }

  async #fit(uid: string, side: LegSide): Promise<void> {
    const { bench, state, mol } = this.#world;
    this.#side = side === 'L' ? 'left' : 'right';
    const place = this.#placeFor(side);
    const sign = side === 'L' ? 1 : -1;
    const { store } = state.bin;
    this.#hips.isHidden = true;
    try {
      await bench.workAt({
        uid,
        place,
        views: [
          { yaw: sign * -1.62, pitch: 0.24 },
          { yaw: sign * -1.5, pitch: 0.4 },
          { yaw: sign * -1.8, pitch: 0.35 },
        ],
        points: () => [mol.bone('Head').add(new Vector3(0, 0.45, 0)), place.position.clone()],
        enter: () => place.enter(),
        leave: () => place.leave(),
        only: (path) => path.endsWith(side),
        isDone: () => hipState(store, uid, side) === 'new',
        hold: () => (isHalfway(store, uid) && hipState(store, uid, side) !== 'new' ? 'work.half' : undefined),
      });
    } finally {
      await this.#hips.refresh(uid);
      this.#hips.place();
      this.#hips.isHidden = false;
      this.#side = undefined;
    }
  }

  /** Kalibracja przez wtyczkę Pixa, próba i pierwsze kroki. */
  async #finish(): Promise<void> {
    const { state, ui, mol, director, plug, connect, disconnect, orbit, home, learn, save } = this.#world;
    const { bench } = home.benchSet;
    const hip = this.#pose().position;
    orbit({
      yaw: bench.yaw + 0.75,
      pitch: 0.42,
      points: [bench.at(-1.2, 0, CHAIR_Z), bench.at(1.7, 0, CHAIR_Z), bench.at(0, 2.2, CHAIR_Z), bench.at(0, 0, CHAIR_Z + 0.8)],
      least: 3,
    });
    connect(plug(), hip.add(new Vector3(0, 0.1, 0.12)));
    cue('step.plug', hip);
    for (const n of [35, 70, 100]) {
      ui.toast('legs.calibrate', 'quest', { n });
      await director.play(during(0.8));
    }
    // Od tej chwili nowe nogi należą do postaci, a zapis pamięta skończoną wymianę.
    mol.setLegs('new');
    await this.#swapModel(false);
    state.arc.legs.isDone = true;
    save();
    disconnect();
    await ui.say([{ speaker: 'pix', key: 'legs.ready' }]);
    await this.#rise(true);
    learn();
    save();
  }

  async #dismiss(): Promise<void> {
    const { mol } = this.#world;
    mol.setLegs('old');
    await this.#swapModel(false);
    await this.#rise(false);
  }

  /** Całe zajęcie Patcha: siada, czeka na koniec pracy i wstaje na nogach, które wtedy ma. */
  *#sitting(actor: Actor, isSeated: boolean, onSeated: () => void): Script {
    const { mol, home } = this.#world;
    const set = home.benchSet;
    const body = (): Body => (mol.legs === 'new' ? LONG_BODY : MOL_BODY);
    yield* sitForLegs(
      actor,
      set,
      {
        onSeated: () => {
          void this.#swapModel(true).then(onSeated);
        },
        isEnding: () => this.#isEnding,
        side: () => this.#side,
        body,
      },
      isSeated,
    );
    const now: Actor = { ...actor, body: body() };
    if (mol.legs === 'new') {
      yield* firstSteps(now, set, {
        onStand: () => {
          this.#moment = 'stands';
        },
        onNearMiss: () => {
          this.#moment = 'near';
        },
      });
    } else {
      yield* leaveChair(now, set);
    }
  }

  #moment: 'sits' | 'stands' | 'near' = 'sits';

  /** Patch wstaje z krzesła. Po wymianie najpierw próbuje nowych nóg. */
  async #rise(isNew: boolean): Promise<void> {
    const { mol, ui, orbit } = this.#world;
    this.#moment = 'sits';
    this.#isEnding = true;
    if (isNew) {
      await until(() => this.#moment !== 'sits');
      await ui.say([{ speaker: 'mol', key: 'legs.done1' }]);
      await until(() => this.#moment === 'near');
      await ui.say([
        { speaker: 'mol', key: 'legs.done2' },
        { speaker: 'pix', key: 'legs.done3' },
      ]);
    }
    await until(() => !mol.isOccupied);
    this.#task = undefined;
    orbit(undefined);
  }
}

function until(isTrue: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const timer = window.setInterval(() => {
      if (isTrue()) {
        window.clearInterval(timer);
        resolve();
      }
    }, 60);
  });
}
