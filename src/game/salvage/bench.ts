import type { OwnEyes } from '../animation/ownEyes.js';
import { blink } from '../../ui/blink.js';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import type { Director } from '../animation/director.js';
import { during, ease, type Script } from '../animation/script.js';
import { modsOf, RADIO_MOD_IDS, RADIO_MODS, type RadioMod } from '../bin/radio.js';
import { cue } from '../audioEvents.js';
import type { CameraRig, Orbit } from '../cameraRig.js';
import { areaKey, chooseView, fitView, headBlocker, type Blocker, type FreeArea, type View } from '../framing.js';
import { TOP, useBench, type BenchJob, type BenchTask } from '../home/benchScripts.js';
import type { HomeLife } from '../home/homeLife.js';
import { flat, walkUp } from '../home/gestures.js';
import { bagEntries, itemIcon, repairItem } from '../items/bag.js';
import { ITEM_DEFS, type ItemId } from '../items/defs.js';
import { learnItem } from '../items/knowledge.js';
import { RECIPES, spend, stockFor, type RecipeId } from '../items/recipes.js';
import {
  createItem,
  hasBagRoom,
  itemsIn,
  moveItem,
  removeItem,
  WEAR,
  type ItemStore,
} from '../items/store.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';
import { t, type TextKey } from '../../i18n/index.js';
import { en } from '../../i18n/en.js';
import type { WorkActions, WorkButton, WorkRow, WorkView } from '../../ui/workPanel.js';
import { gripBoth } from './carry.js';
import { graphItemsFor, GRAPHS, hasGraph, screwsIn, type GraphOwner } from './graphs.js';
import type { SalvageLibrary } from './library.js';
import type { Scavenger } from './scavenger.js';
import { benchPlace, placeAt, seatRaise, type WorkPlace } from './workPlace.js';
import { WorkStage } from './workshop.js';
import { candidates, cellsOf, diagnose, judge, putOn, screwsAtHand, takeOff, workSteps, type WorkStep } from './work.js';
import { findItem, isEmpWhole } from '../story/arc.js';

/** Panel warsztatu na ekranie. */
export interface WorkScreen {
  showWork: (view: WorkView, actions: WorkActions) => void;
  hideWork: () => void;
  markWork: (at: { x: number; y: number } | undefined, text?: string) => void;
  chooseWork: (row: string) => void;
  /** Część ekranu, której panel nie zasłania. */
  workArea: () => FreeArea;
}

export interface BenchWorld {
  state: StoryState;
  director: Director;
  home: HomeLife;
  library: SalvageLibrary;
  scavenger: Scavenger;
  rig: CameraRig;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'> & WorkScreen;
  register: (meshes: readonly AbstractMesh[]) => void;
  save: () => void;
  aspect: () => number;
  /** Widok oczami Pixa: zostają same przedramiona i dłonie. */
  eyes: OwnEyes;
  /** Kość głowy Pixa. Kadr omija prawdziwą głowę, zamiast ją ukrywać. */
  head: () => Vector3;
  /** Zdarzenia dla zadań: rozłożone urządzenie, wynik próby i zbudowana rzecz. */
  onLaid: (def: ItemId, uid: string) => void;
  /** Zwraca własny komunikat próby albo prosi, żeby Pix wstał, bo zaczyna się scenka. */
  onTest: (def: ItemId, uid: string) => { note?: TextKey; leaves?: boolean } | undefined;
  /** Część została wyjęta albo założona. */
  onChanged: (def: ItemId, path: string, isOn: boolean) => void;
  onBuilt: (recipe: RecipeId) => void;
}

/**
 * Praca poza stołem: przy terminalu, przy boku Strażnika albo przy krześle Patcha. Panel, kadr i ruchy
 * dłoni są te same, a miejsce samo wie, jak Pix do niego podchodzi i jak z niego wstaje.
 */
export interface Site {
  uid: string;
  place: WorkPlace;
  /** Kierunki kamery względem przodu miejsca, od najlepszego. */
  views: readonly View[];
  /** Dodatkowe punkty kadru, na przykład głowa Patcha. */
  points?: () => readonly Vector3[];
  blockers?: () => readonly Blocker[];
  enter: () => Script;
  leave: () => Script;
  /** Wywoływane w każdej klatce, gdy Pix czeka na wybór. */
  idle?: (dt: number) => void;
  status?: () => string | undefined;
  /** Powód, dla którego nie da się teraz skończyć. */
  hold?: () => TextKey | undefined;
  onChanged?: (path: string, isOn: boolean) => void;
  /** Tylko te czynności należą do tego etapu, na przykład jedna noga Patcha. */
  only?: (path: string) => boolean;
  /** Etap jest skończony, więc Pix sam przechodzi dalej. */
  isDone?: () => boolean;
}

/**
 * Kierunki kamery względem stołu od najlepszego. Pierwszy patrzy zza prawego ramienia Pixa: głowa
 * jest przy lewym brzegu, a wnętrze urządzenia i dłonie w środku. Dalsze pomagają, gdy coś zasłania.
 */
const VIEWS: readonly View[] = [
  { yaw: 1.42, pitch: 0.8 },
  { yaw: 1.2, pitch: 0.92 },
  { yaw: 1.7, pitch: 0.72 },
];
/** Pix patrzy na stół z góry, od swojej strony. */
const EYE_VIEW: View = { yaw: 0, pitch: 1.17 };
/** O tyle radianów gracz może obrócić widok w każdą stronę i tyle razy przybliżyć albo oddalić. */
const TURN = { yaw: 0.55, low: 0.55, high: 1.45 } as const;
const ZOOM = { low: 0.4, high: 2 } as const;
/** Miejsce taboretu: dłonie sięgają w głąb sprzętu, a kolana mieszczą się przed blatem. */
const SEAT_Z = 1;
/** Najmniejszy kadr w metrach. Śrubki telefonu nadal są wtedy dobrze widoczne. */
const LEAST_FRAME = 0.95;
/** Oczami Pixa nic nie zasłania pracy, więc mały sprzęt można pokazać bliżej. */
const OWN_FRAME = 0.72;
/** Poza stołem w kadrze jest też kawałek otoczenia. */
const SITE_FRAME = 1.25;
/** Tyle razy szybciej idzie pominięta animacja. */
const RUSH = 9;
/** Tak blisko dotknięcia, w ułamku wysokości ekranu, musi być część. */
const PICK_REACH = 0.13;

/** Nazwa czynności albo części: urządzenie może mieć własną, inną niż wspólna. */
export function stepNoun(kind: GraphOwner, id: string): string {
  const own = `n.${kind}.${id}`;
  return t((Object.hasOwn(en, own) ? own : `n.${id}`) as TextKey);
}

export function stepText({ kind, step }: WorkStep, side: 'off' | 'on'): string {
  const text = t(`do.${step.kind}.${side}`, { x: stepNoun(kind, step.id) });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Jedna sesja Pixa przy stole: od położenia sprzętu do wstania. */
export class Bench {
  readonly #world: BenchWorld;
  #stage: WorkStage | undefined;
  #pointed: string | undefined;
  #speed = 1;
  #time = 0;
  #note: WorkView['note'];
  #isBusy = false;
  #job: BenchJob | BenchTask | undefined;
  #hasLeft = false;
  #onLeave: () => void = () => undefined;
  #recipe: RecipeId | undefined;
  /** Obrót i przybliżenie dodane przez gracza do dobranego kadru. */
  readonly #view = { yaw: 0, pitch: 0, zoom: 1 };
  /** Kadr dobrany do urządzenia i okna. Zmienia się tylko razem z nimi, więc obraz stoi spokojnie. */
  #shot: { key: string; view: View; orbit: Orbit } | undefined;
  #progress: { text: string; done: number } | undefined;

  constructor(world: BenchWorld) {
    this.#world = world;
  }

  get #store(): ItemStore {
    return this.#world.state.bin.store;
  }

  /** Rzecz, która leży na stole. */
  get item(): string | undefined {
    return itemsIn(this.#store, 'bench')[0]?.[0];
  }

  /** Miejsce pracy poza stołem, dopóki Pix przy nim jest. */
  #site: Site | undefined;

  get isOpen(): boolean {
    return this.#stage !== undefined || this.#recipe !== undefined;
  }

  /** Co zostało na stole po ostatniej sesji, także po wczytaniu gry. */
  async restore(): Promise<void> {
    if (this.item !== undefined) {
      await this.#lay(this.item);
    }
  }

  update(dt: number): void {
    this.#time += dt;
    const stage = this.#stage;
    const { rig, ui } = this.#world;
    if (rig.orbit === undefined || stage === undefined || !this.#isSeated) {
      return;
    }
    this.#aim();
    const pulse = 0.5 + 0.5 * Math.sin(this.#time * 4);
    const paths = new Map<string, 'ready' | 'chosen' | 'blocked'>();
    if (!this.#isBusy && this.#pointed !== undefined) {
      const steps = workSteps(this.#store, stage.uid);
      const verdict = judge(steps, this.#pointed);
      paths.set(this.#pointed, 'chosen');
      for (const path of [...verdict.remove, ...verdict.mount]) {
        paths.set(path, 'blocked');
      }
      const target = steps.find(({ path }) => path === this.#pointed);
      const at =
        target?.isOff === true && target.step.kind === 'part'
          ? stage.socket(this.#pointed)
          : stage.anchor(this.#pointed);
      ui.markWork(
        at === undefined ? undefined : rig.project(at),
        target === undefined ? '' : stepNoun(target.kind, target.step.id),
      );
    } else {
      ui.markWork(undefined);
    }
    stage.highlight(paths, pulse);
  }

  #isSeated = false;
  /** Gracz wybrał dotychczasowe ćwiczenia z narzędziami Patcha. */
  #wantsPractice = false;

  get #desk(): WorkPlace {
    return benchPlace(this.#world.home.benchSet);
  }

  /** Dobiera kadr tak, żeby w wolnej części ekranu było całe urządzenie i dłonie, a nic go nie zasłaniało. */
  #aim(): void {
    const { rig, aspect, ui, head } = this.#world;
    const stage = this.#stage;
    const site = this.#site;
    const place = site?.place ?? this.#desk;
    const area = ui.workArea();
    const key = [stage?.uid, aspect().toFixed(3), ...areaKey(area)].join(' ');
    if (this.#shot?.key !== key) {
      const at = (x: number, y: number, z: number): Vector3 => placeAt(place, x, place.top + y, z);
      const isOwn = this.#world.eyes.isOn;
      const work = stage?.corners ?? [at(-0.3, 0, 0.2), at(0.3, 0.2, 0.6)];
      const points = [
        ...work,
        ...(site === undefined ? (isOwn ? [at(-0.3, 0, place.edge - 0.1), at(0.34, 0, place.edge - 0.1)] : [at(-0.3, 0.05, place.edge), at(0.34, 0.05, place.edge)]) : [head(), ...(site.points?.() ?? [])]),
      ];
      const views = (isOwn ? [EYE_VIEW] : (site?.views ?? VIEWS)).map(({ yaw, pitch }) => ({ yaw: place.yaw + yaw, pitch }));
      const framing = {
        points,
        work,
        blockers: isOwn ? [] : [headBlocker(head(), place.yaw + Math.PI), ...(site?.blockers?.() ?? [])],
        // Sprzęt stoi przy dolnym brzegu, więc ręce wchodzą zza niego, a barków nie widać.
        area: isOwn ? { ...area, bottom: area.bottom + (aspect() < 1 ? 0.03 : 0.1) } : area,
        isGrounded: isOwn,
        aspect: aspect(),
        least: isOwn ? OWN_FRAME : site === undefined ? LEAST_FRAME : SITE_FRAME,
      };
      const view = chooseView(views, framing);
      this.#shot = { key, view, orbit: fitView(view, framing) };
    }
    const { orbit, view } = this.#shot;
    rig.orbit = {
      ...orbit,
      yaw: view.yaw + this.#view.yaw,
      pitch: clamp(view.pitch + this.#view.pitch, Math.min(TURN.low, view.pitch), TURN.high),
      size: orbit.size * this.#view.zoom,
    };
  }

  /** Przełącza widok na oczy Pixa albo z powrotem. Zmianę zasłania mrugnięcie. */
  async #look(isOwn: boolean): Promise<void> {
    const { eyes, rig, home } = this.#world;
    if (eyes.isOn === isOwn) {
      return;
    }
    await blink(() => {
      eyes.set(isOwn);
      // Siedzisko byłoby w tym widoku pod samymi oczami.
      const { stool } = home.benchSet;
      stool.find('Swivel_15').scaling.setAll(isOwn ? 1e-4 : 1);
      stool.isDirty = true;
      Object.assign(this.#view, { yaw: 0, pitch: 0, zoom: 1 });
      this.#shot = undefined;
      if (this.#isSeated) {
        this.#aim();
      } else {
        rig.orbit = undefined;
      }
      rig.cut();
    });
  }

  /** Przy stole gracz patrzy oczami Pixa. Poza stołem kadr należy do scenki. */
  get #wantsOwnEyes(): boolean {
    return this.#site === undefined;
  }

  /** Cała praca w miejscu poza stołem. To, co leży na stole Patcha, zostaje tam nietknięte. */
  async workAt(site: Site): Promise<void> {
    const { home, library, register, director, rig, ui, save } = this.#world;
    const desk = this.#stage;
    this.#site = site;
    this.#recipe = undefined;
    this.#stage = await WorkStage.create({
      actor: home.actor,
      place: site.place,
      library,
      store: this.#store,
      uid: site.uid,
      register,
      smoke: home.smokeFrom,
    });
    this.#reset();
    let onReady = (): void => undefined;
    const ready = new Promise<void>((resolve) => {
      onReady = resolve;
    });
    const takeJob = (): BenchJob | BenchTask | undefined => {
      const job = this.#job;
      this.#job = undefined;
      return job;
    };
    const session = function* (): Script {
      yield* site.enter();
      onReady();
      for (;;) {
        const dt = yield;
        site.idle?.(dt);
        const job = takeJob();
        if (job === 'leave') {
          break;
        }
        if (typeof job === 'function') {
          yield* job(() => undefined);
        }
      }
      yield* site.leave();
    };
    const finished = director.play(paced(session(), () => this.#speed));
    rig.frame({ center: placeAt(site.place, 0, site.place.top + 0.3, site.place.edge), size: 4.6 });
    try {
      await ready;
      await this.#choose();
      await finished;
    } finally {
      (this.#stage as WorkStage | undefined)?.dispose();
      this.#stage = desk;
      this.#site = undefined;
      this.#shot = undefined;
      rig.frame(undefined);
      save();
      ui.refresh();
    }
  }

  /** Zeruje kadr, wybór i komunikaty przed nową sesją. */
  #reset(): void {
    this.#hasLeft = false;
    this.#job = undefined;
    this.#note = undefined;
    this.#pointed = undefined;
    Object.assign(this.#view, { yaw: 0, pitch: 0, zoom: 1 });
    this.#shot = undefined;
  }

  /** Panel jest otwarty, dopóki gracz nie wybierze końca pracy. */
  async #choose(): Promise<void> {
    const { rig, ui } = this.#world;
    rig.frame(undefined);
    this.#isSeated = true;
    this.#aim();
    void this.#look(this.#wantsOwnEyes);
    const left = new Promise<void>((resolve) => {
      this.#onLeave = resolve;
    });
    this.#show();
    await left;
    ui.hideWork();
    this.#isSeated = false;
    await this.#look(false);
    ui.markWork(undefined);
    this.#stage?.highlight(new Map(), 0);
    rig.orbit = undefined;
    this.#collectTray();
    this.#job = 'leave';
    this.#speed = 1;
  }

  /** Układa rzecz na stole. Model z bogatym wnętrzem wczytuje się dopiero teraz. */
  async #lay(uid: string): Promise<void> {
    const { home, library, register } = this.#world;
    this.#stage?.dispose();
    this.#stage = undefined;
    this.#shot = undefined;
    this.#stage = await WorkStage.create({
      actor: home.actor,
      place: this.#desk,
      set: home.benchSet,
      library,
      store: this.#store,
      uid,
      register,
      smoke: home.smokeFrom,
    });
    home.clearBench(true);
  }

  #clear(): void {
    this.#stage?.dispose();
    this.#stage = undefined;
    this.#world.home.clearBench(false);
  }

  /**
   * Pix podchodzi do stołu. Niesiony sprzęt najpierw na nim stawia, potem siada, a wybór
   * czynności pojawia się dopiero wtedy, gdy wszystko jest na miejscu.
   */
  async work(from?: string): Promise<void> {
    const { scavenger, home, state } = this.#world;
    if (scavenger.carried !== undefined) {
      if (this.item !== undefined) {
        this.#storeItem();
      }
      await this.#place();
    } else if (from !== undefined) {
      if (this.item !== undefined && this.item !== from) {
        this.#storeItem();
      }
      moveItem(this.#store, from, { in: 'bench' }, 1);
      const uid = this.item;
      if (uid !== undefined) {
        await this.#lay(uid);
      }
    }
    const uid = this.item;
    const def = uid === undefined ? undefined : state.bin.store.all[uid]?.def;
    if (uid !== undefined && def !== undefined) {
      learnItem(state.bin, def, 2);
      this.#world.onLaid(def, uid);
      this.#world.save();
    }
    this.#wantsPractice = false;
    await home.useStation(() => this.#session());
    // Wybór padł w czasie sesji, więc trzeba odczytać go od nowa.
    const isPractising = (): boolean => this.#wantsPractice;
    if (isPractising()) {
      await home.practise();
    }
  }

  /** Stawia niesiony sprzęt na blacie i kładzie go otwieraną stroną do góry. */
  async #place(): Promise<void> {
    const { scavenger, director, home, library, rig } = this.#world;
    const { bench } = home.benchSet;
    const carried = scavenger.handOver();
    if (carried === undefined) {
      return;
    }
    const { uid, loose } = carried;
    const { actor } = home;
    // Model do zbliżenia wczytuje się w czasie, gdy Pix podchodzi i odkłada ciężar.
    const def = this.#store.all[uid]?.def;
    const loading = def === undefined ? undefined : library.load(def, 0);
    loading?.catch(() => undefined);
    rig.frame({ center: bench.at(0, 1, 0.6), size: 4.6 });
    const spot = flat(bench.at(0, 0, 1.45));
    const goal = bench.at(0, TOP, 0.34);
    const { puppet } = actor;
    const script = function* (): Script {
      const { y } = puppet.walker;
      const hold = { y: loose.node.position.y - y, z: 0.22 + loose.half.z };
      const walk = walkUp(actor, spot, bench.yaw + Math.PI);
      let next = walk.next(0);
      while (next.done !== true) {
        const dt = yield;
        next = walk.next(dt);
        const { x, z, yaw } = puppet.walker;
        loose.node.position.set(x + Math.sin(yaw) * hold.z, y + hold.y, z + Math.cos(yaw) * hold.z);
        loose.node.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), yaw);
        gripBoth(puppet, loose, 1);
      }
      const from = loose.node.position.clone();
      const turn = loose.node.rotationQuaternion?.clone() ?? Quaternion.Identity();
      const facing = Quaternion.RotationAxis(Vector3.Up(), bench.yaw + Math.PI);
      yield* during(0.7, (share) => {
        const part = ease(share);
        const over = new Vector3(goal.x, TOP + 0.16 + puppet.walker.y, goal.z + 0.2);
        Vector3.LerpToRef(from, over, part, loose.node.position);
        loose.node.rotationQuaternion = Quaternion.Slerp(turn, facing, part);
        gripBoth(puppet, loose, 1);
        puppet.pose.lean = 0.1 + 0.3 * part;
      });
      const above = loose.node.position.clone();
      yield* during(0.5, (share) => {
        Vector3.LerpToRef(above, goal, ease(share), loose.node.position);
        gripBoth(puppet, loose, 1);
      });
      cue('carry.drop', goal);
      yield* during(0.3, (share) => {
        gripBoth(puppet, loose, 1 - share);
        puppet.pose.lean = 0.4 * (1 - share);
      });
      puppet.pose.left.weight = 0;
      puppet.pose.right.weight = 0;
    };
    await director.play(script());
    moveItem(this.#store, uid, { in: 'bench' });
    await this.#lay(uid);
    library.discard(loose);
    // Sprzęt przewraca się na bok pod dłońmi, a nie sam, więc widać, dlaczego teraz leży.
    const root = this.#stage?.model.root;
    if (root !== undefined) {
      const rest = root.rotationQuaternion?.clone() ?? Quaternion.Identity();
      await director.play(
        (function* (): Script {
          yield* during(0.45, (share) => {
            const tilt = (1 - ease(share)) * 0.5;
            root.rotationQuaternion = rest.multiply(Quaternion.RotationAxis(new Vector3(1, 0, 0), tilt));
            root.computeWorldMatrix(true);
          });
        })(),
      );
      root.rotationQuaternion = rest;
    }
  }

  async #session(): Promise<void> {
    const { director, home, rig } = this.#world;
    let onSeated = (): void => undefined;
    const seated = new Promise<void>((resolve) => {
      onSeated = resolve;
    });
    this.#reset();
    const { actor, benchSet } = home;
    benchSet.stands = true;
    const session = useBench(actor, benchSet, {
      onSeated,
      next: () => {
        const job = this.#job;
        this.#job = undefined;
        return job;
      },
      onDone: () => undefined,
      isCancelled: () => false,
      smoke: home.smokeFrom,
      switchLight: () => undefined,
      edge: 0.65,
      rest: this.#stage?.restHeight ?? 0.17,
      seatZ: SEAT_Z,
      raise: seatRaise(this.#stage?.workHeight ?? 0),
    });
    const finished = director.play(paced(session, () => this.#speed));
    rig.frame({ center: benchSet.bench.at(0, 1, 0.7), size: 4.4 });
    await seated;
    home.isPixSeated = true;
    await this.#choose();
    home.isPixSeated = false;
    await finished;
    benchSet.stands = false;
    this.#recipe = undefined;
    this.#world.ui.refresh();
  }

  /** Części z tacki trafiają do plecaka, gdy Pix wstaje. */
  #collectTray(): void {
    const { scavenger } = this.#world;
    for (const [uid] of itemsIn(this.#store, 'tray')) {
      scavenger.collect(uid);
    }
    this.#stage?.clearTray();
    this.#world.save();
  }

  // Panel

  #show(): void {
    this.#world.ui.showWork({ ...this.#createView(), isOwn: this.#world.eyes.isOn }, {
      act: (row) => {
        this.#act(row);
      },
      point: (row) => {
        this.#pointed = row;
      },
      press: (id) => {
        this.#press(id);
      },
      skip: () => {
        this.#speed = RUSH;
      },
      turn: (dx, dy) => {
        this.#view.yaw = clamp(this.#view.yaw - dx * 0.006, -TURN.yaw, TURN.yaw);
        this.#view.pitch = clamp(this.#view.pitch + dy * 0.005, -0.4, 0.5);
      },
      zoom: (factor) => {
        this.#view.zoom = clamp(this.#view.zoom * factor, ZOOM.low, ZOOM.high);
      },
      pick: (x, y) => {
        this.#pick(x, y);
      },
    });
  }

  #createView(): WorkView {
    const isBusy = this.#isBusy;
    const note = this.#note === undefined ? {} : { note: this.#note };
    if (this.#recipe !== undefined) {
      return this.#recipeView(this.#recipe);
    }
    const stage = this.#stage;
    if (stage === undefined) {
      return this.#menuView();
    }
    const { def, uid } = stage;
    const store = this.#store;
    const steps = workSteps(store, uid);
    const name = (path: string, side: 'off' | 'on'): string => {
      const step = steps.find((other) => other.path === path);
      return step === undefined ? path : stepText(step, side);
    };
    const rows = steps.map((work): WorkRow => {
      const { remove, mount } = judge(steps, work.path);
      const { item } = work.step;
      const part = work.isOff && item !== undefined ? candidates(store, work)[0] : undefined;
      const isMissing = work.isOff && item !== undefined && part === undefined;
      const screws = screwsIn(work.step);
      const missing = isMissing
        ? t(`item.${item}`)
        : work.isOff && screws > screwsAtHand(store)
          ? t('work.noScrews', { n: screws })
          : undefined;
      return {
        id: work.path,
        text: stepText(work, work.isOff ? 'on' : 'off') + this.#stateOf(work, part),
        side: work.isOff ? 'on' : 'off',
        blockers: [...remove.map((path) => name(path, 'off')), ...mount.map((path) => name(path, 'on'))],
        ...(missing === undefined ? {} : { missing }),
        ...(item === undefined ? {} : { icon: itemIcon(item) }),
      };
    });
    if (this.#site !== undefined) {
      return this.#siteView(this.#site, rows);
    }
    if (def === 'radio' && diagnose(store, uid).works) {
      rows.push(...this.#radioRows(uid));
    }
    const { broken } = diagnose(store, uid);
    const isWreck = store.all[uid]?.isWreck === true;
    const isBig = ITEM_DEFS[def].isBig === true;
    const buttons: WorkButton[] = [
      ...(isWreck ? [] : [{ id: 'test', key: 'work.test', tone: 'good' } as const]),
      ...(cellsOf(store, uid).length > 0 ? [{ id: 'measure', key: 'work.measure' } as const] : []),
      ...broken.slice(0, 2).map(
        (path): WorkButton => ({
          id: `fix ${path}`,
          key: 'work.fixPart',
          values: { x: this.#nounOf(steps, path) },
        }),
      ),
      ...(isBig ? [] : [{ id: 'lift', key: 'work.lift' } as const]),
      { id: 'store', key: 'work.store' },
      { id: 'menu', key: 'work.back' },
      { id: 'leave', key: 'work.leave' },
    ];
    const removed = steps.filter(({ isOff }) => isOff).length;
    const state = isWreck ? 'work.state.wreck' : broken.length > 0 ? 'work.state.broken' : removed > 0 ? 'work.state.open' : 'work.state.whole';
    return {
      title: t(`item.${def}`),
      icon: itemIcon(def),
      status: `${t(state)} · ${t('work.progress', { n: removed, total: steps.length })}`,
      rows,
      buttons,
      isBusy,
      ...(this.#progress === undefined ? {} : { step: this.#progress.text }),
      ...note,
    };
  }

  /** Rozbudowa sprawnego radia. Każda opcja zużywa jedną część. */
  #radioRows(uid: string): WorkRow[] {
    return RADIO_MOD_IDS.filter((mod) => !modsOf(this.#store, uid).includes(mod)).map((mod): WorkRow => {
      const part = RADIO_MODS[mod];
      return {
        id: `mod ${mod}`,
        text: t('radio.add', { x: t(`radio.up.${mod}`), y: t(`radio.up.${mod}.d`) }),
        side: 'on',
        blockers: [],
        ...(this.#spare(part) === undefined ? { missing: t(`item.${part}`) } : {}),
        icon: itemIcon(part),
      };
    });
  }

  /** Sprawna część z plecaka albo ze schowka. */
  #spare(def: ItemId): string | undefined {
    return Object.entries(this.#store.all).find(
      ([, item]) => item.def === def && (item.at.in === 'bag' || item.at.in === 'stash') && item.wear !== WEAR.broken,
    )?.[0];
  }

  #addMod(mod: RadioMod): void {
    const stage = this.#stage;
    const part = this.#spare(RADIO_MODS[mod]);
    const item = stage === undefined ? undefined : this.#store.all[stage.uid];
    if (stage === undefined || part === undefined || item === undefined) {
      return;
    }
    const { save } = this.#world;
    const done = (): void => {
      const used = this.#store.all[part];
      if (used === undefined || item.mods?.includes(mod) === true) {
        return;
      }
      if (used.n > 1) {
        used.n--;
      } else {
        removeItem(this.#store, part);
      }
      item.mods = [...(item.mods ?? []), mod];
      this.#note = { text: t('radio.up.done', { x: t(`radio.up.${mod}`) }), tone: 'good' };
      save();
    };
    this.#start(
      (ride) =>
        (function* (): Script {
          yield* stage.repair(['iron'], () => stage.center, ride);
          done();
        })(),
      t('radio.adding', { x: t(`radio.up.${mod}`) }),
    );
  }

  /** Dopisek przy części: stan, który Pix już zna z oględzin albo z miernika. */
  #stateOf({ isOff, step, owner }: WorkStep, chosen: string | undefined): string {
    if (step.item === undefined) {
      return '';
    }
    const uid =
      chosen ??
      (isOff
        ? undefined
        : Object.entries(this.#store.all).find(
            ([, { at }]) => at.in === 'device' && at.owner === owner && at.slot === step.id,
          )?.[0]);
    const item = uid === undefined ? undefined : this.#store.all[uid];
    if (item === undefined || (item.def !== 'cell' && item.wear !== WEAR.broken)) {
      return '';
    }
    if (item.def !== 'cell') {
      return ` (${t('work.dead')})`;
    }
    return ` (${t(item.isKnown !== true ? 'work.unknown' : item.wear === WEAR.broken ? 'work.dead' : 'work.alive')})`;
  }

  #siteView({ uid, status, hold, only }: Site, rows: WorkRow[]): WorkView {
    const def = this.#store.all[uid]?.def ?? 'terminal';
    const text = status?.();
    const reason = hold?.();
    return {
      title: t(`item.${def}`),
      ...(text === undefined ? {} : { status: text }),
      rows: only === undefined ? rows : rows.filter(({ id }) => only(id)),
      buttons: [
        ...(only === undefined ? [{ id: 'test', key: 'work.test', tone: 'good' } as const] : []),
        { id: 'leave', key: 'work.leaveSite', isOff: reason !== undefined },
      ],
      isBusy: this.#isBusy,
      ...(this.#progress === undefined ? {} : { step: this.#progress.text }),
      ...(this.#note !== undefined
        ? { note: this.#note }
        : reason === undefined
          ? {}
          : { note: { text: t(reason), tone: 'info' as const } }),
    };
  }

  #nounOf(steps: readonly WorkStep[], path: string): string {
    const step = steps.find((other) => other.path === path);
    const id = path.split('/').at(-1) ?? path;
    return step === undefined ? stepNoun('motherboard', id) : stepNoun(step.kind, step.step.id);
  }

  /** Wolny stół: co na nim położyć albo co zbudować. */
  #menuView(): WorkView {
    const { state } = this.#world;
    // EMP w dłoni też jest na tej liście, więc można mu dodać moduł skupiający.
    const rows = [...bagEntries(state, 'bag'), ...bagEntries(state, 'stash')].flatMap(
      ({ uid, def, name, icon }): WorkRow[] =>
        uid === undefined || def === undefined || !hasGraph(def) || state.bin.store.all[uid]?.isWreck === true
          ? []
          : [
              {
                id: `lay ${uid}`,
                text: `${t('work.choose')}: ${t(name)}`,
                side: 'off',
                blockers: [],
                ...(icon === undefined ? {} : { icon }),
              },
            ],
    );
    const recipes = state.bin.recipes.map(
      (id): WorkRow => ({
        id: `recipe ${id}`,
        text: `${t('work.build')}: ${t(`use.${id}`)}`,
        side: 'on',
        blockers: [],
        icon: itemIcon(RECIPES[id].schematics[0] ?? RECIPES[id].frame ?? 'schemBattery'),
      }),
    );
    return {
      title: t('work.title'),
      rows: [...rows, ...recipes],
      buttons: [
        { id: 'practise', key: 'work.tools' },
        { id: 'leave', key: 'work.leave' },
      ],
      note: this.#note ?? {
        text: rows.length + recipes.length === 0 ? t('work.noItems') : t('work.empty'),
        tone: 'info',
      },
      isBusy: this.#isBusy,
    };
  }

  #recipeView(id: RecipeId): WorkView {
    const recipe = RECIPES[id];
    const stock = stockFor(this.#store, recipe);
    const { frame, base } = recipe;
    const isBase = base === undefined || findItem(this.#store, base) !== undefined;
    // Konstrukcję z planu można zacząć z tym, co już jest. Brakujące części Pix dokłada później.
    const isReady = frame === undefined ? stock.every(({ isEnough }) => isEnough) : isBase;
    const isBegun = frame !== undefined && findItem(this.#store, frame) !== undefined;
    return {
      title: `${t('work.build')}: ${t(`use.${id}`)}`,
      rows: [],
      stock: stock.map(({ ingredient, bag, stash, broken, isEnough }) => {
        const [first = 'cables'] = ingredient.any;
        return {
          icon: itemIcon(first),
          name: ingredient.any.map((def) => t(`item.${def}`)).join(' / '),
          need: ingredient.n,
          bag,
          stash,
          broken,
          isEnough,
        };
      }),
      buttons: [
        {
          id: 'build',
          key: isBegun ? 'work.continue' : !isReady ? 'work.short' : frame === undefined ? 'work.assemble' : 'work.start',
          tone: 'good',
          isOff: !isReady,
        },
        { id: 'menu', key: 'work.back' },
        { id: 'leave', key: 'work.leave' },
      ],
      note: this.#note ?? {
        text:
          frame === undefined
            ? t('work.toolsNeeded', { x: recipe.tools.map((tool) => t(`tool.${tool}`)).join(', ') })
            : !isBase
              ? t('work.nothing', { x: t(`item.${base}`) })
              : t('work.partial'),
        tone: 'info',
      },
      isBusy: this.#isBusy,
    };
  }

  #pick(x: number, y: number): void {
    const stage = this.#stage;
    const { rig, aspect, ui } = this.#world;
    if (stage === undefined || this.#isBusy) {
      return;
    }
    const steps = workSteps(this.#store, stage.uid);
    let best: string | undefined;
    let bestDistance = PICK_REACH * 2;
    for (const { path, isOff, step, behind } of steps) {
      if (this.#site?.only?.(path) === false) {
        continue;
      }
      // Pod założoną osłoną nie da się niczego wskazać.
      if (behind.some((id) => steps.find((other) => other.path === id)?.isOff === false)) {
        continue;
      }
      const at = isOff && step.kind === 'part' ? stage.socket(path) : stage.anchor(path);
      if (at === undefined) {
        continue;
      }
      const spot = rig.project(at);
      // Duża część łatwo wygrywa ze śrubą, więc drobne elementy mają pierwszeństwo.
      const bias = step.kind === 'part' || step.kind === 'cover' ? 1.35 : 1;
      const distance = Math.hypot((spot.x - x) * aspect(), spot.y - y) * bias;
      if (distance < bestDistance) {
        best = path;
        bestDistance = distance;
      }
    }
    if (best !== undefined) {
      this.#pointed = best;
      ui.chooseWork(best);
    }
  }

  // Czynności

  /** Uruchamia jedną pracę dłoni. Podczas niej kolejne kliknięcia nic nie robią. */
  #start(task: (ride: () => void) => Script, text?: string): void {
    if (this.#isBusy) {
      return;
    }
    this.#isBusy = true;
    this.#speed = 1;
    this.#note = undefined;
    this.#progress = text === undefined ? undefined : { text, done: 0 };
    this.#show();
    const done = (): void => {
      this.#progress = undefined;
      this.#isBusy = false;
      this.#speed = 1;
      this.#show();
      if (this.#site?.isDone?.() === true) {
        this.#press('leave');
      }
    };
    this.#job = function* (ride): Script {
      try {
        yield* task(ride);
      } finally {
        done();
      }
    };
  }

  #act(row: string): void {
    const [kind, value] = row.split(' ');
    if (kind === 'lay' && value !== undefined) {
      void this.#layFromBag(value);
      return;
    }
    if (kind === 'mod' && value !== undefined) {
      this.#addMod(value as RadioMod);
      return;
    }
    if (kind === 'recipe' && value !== undefined) {
      this.#recipe = value as RecipeId;
      this.#note = undefined;
      this.#show();
      return;
    }
    const stage = this.#stage;
    if (stage === undefined || this.#isBusy) {
      return;
    }
    const store = this.#store;
    const { uid } = stage;
    const steps = workSteps(store, uid);
    const work = steps.find(({ path }) => path === row);
    if (work === undefined || !judge(steps, row).isPossible) {
      return;
    }
    const isRemoving = !work.isOff;
    const part = isRemoving ? undefined : candidates(store, work)[0];
    if (!isRemoving && work.step.item !== undefined && part === undefined) {
      return;
    }
    const { state, save, onChanged } = this.#world;
    const site = this.#site;
    this.#pointed = undefined;
    this.#start((ride) =>
      (function* (): Script {
        yield* stage.perform(
          work,
          isRemoving,
          () => {
            if (isRemoving) {
              const removed = takeOff(store, uid, row);
              const def = removed === undefined ? undefined : store.all[removed]?.def;
              if (def !== undefined) {
                learnItem(state.bin, def, 3);
              }
              learnItem(state.bin, stage.def, 3);
            } else {
              putOn(store, uid, row, part);
            }
            onChanged(stage.def, row, !isRemoving);
            site?.onChanged?.(row, !isRemoving);
            // Zapis razem ze zmianą: zamknięcie gry w połowie ruchu nie gubi części.
            save();
          },
          ride,
          part === undefined ? undefined : store.all[part]?.def,
        );
        // Narzędzie wraca na blat, a Pix na środek, więc następny kadr zaczyna się od pełnego widoku.
        yield* stage.finish(ride);
      })(),
      stepText(work, isRemoving ? 'off' : 'on'),
    );
  }

  async #layFromBag(uid: string): Promise<void> {
    if (this.#isBusy) {
      return;
    }
    this.#isBusy = true;
    this.#show();
    if (this.#store.all[uid]?.def === 'emp') {
      this.#world.state.bin.emp.isHeld = false;
    }
    moveItem(this.#store, uid, { in: 'bench' }, 1);
    const laid = this.item;
    if (laid !== undefined) {
      await this.#lay(laid);
      const def = this.#store.all[laid]?.def;
      if (def !== undefined) {
        learnItem(this.#world.state.bin, def, 2);
        this.#world.onLaid(def, laid);
      }
    }
    this.#isBusy = false;
    this.#note = undefined;
    this.#world.save();
    this.#show();
  }

  /** Odkłada urządzenie ze stołu do schowka razem ze stanem wszystkich części. */
  #storeItem(place: 'stash' | 'bag' = 'stash'): void {
    const { item } = this;
    const def = item === undefined ? undefined : this.#store.all[item]?.def;
    this.#collectTray();
    if (item !== undefined && def !== undefined) {
      moveItem(this.#store, item, { in: place });
      if (place === 'stash') {
        this.#world.ui.toast('toast.stashed', 'info', { x: t(`item.${def}`) });
      }
    }
    this.#clear();
    this.#world.save();
  }

  #press(id: string): void {
    if (this.#isBusy) {
      return;
    }
    const { ui, onTest } = this.#world;
    const stage = this.#stage;
    this.#note = undefined;
    this.#pointed = undefined;
    if (id.startsWith('fix ') && stage !== undefined) {
      this.#repair(stage, id.slice(4));
      return;
    }
    switch (id) {
      case 'leave':
        if (this.#site?.hold?.() !== undefined) {
          break;
        }
        if (!this.#hasLeft) {
          this.#hasLeft = true;
          this.#onLeave();
        }
        return;
      case 'store':
        this.#storeItem();
        break;
      case 'lift':
        if (stage !== undefined && !hasBagRoom(this.#store, stage.uid)) {
          this.#note = { text: t('act.bagFull'), tone: 'bad' };
        } else {
          this.#storeItem('bag');
        }
        break;
      case 'menu':
        if (this.#recipe !== undefined) {
          this.#recipe = undefined;
        } else {
          this.#storeItem();
        }
        break;
      case 'practise':
        this.#wantsPractice = true;
        this.#press('leave');
        return;
      case 'build':
        if (this.#recipe !== undefined && RECIPES[this.#recipe].frame !== undefined) {
          void this.#beginFrame(this.#recipe);
        } else {
          this.#build();
        }
        return;
      case 'measure':
        if (stage !== undefined) {
          void this.#measure(stage);
        }
        return;
      case 'test':
        if (stage !== undefined) {
          this.#test(stage);
          const answer = onTest(stage.def, stage.uid);
          if (answer?.note !== undefined) {
            this.#note = { text: t(answer.note), tone: 'info' };
          }
          if (answer?.leaves === true) {
            this.#press('leave');
            return;
          }
        }
        break;
    }
    ui.refresh();
    this.#show();
  }

  #test({ uid }: WorkStage): void {
    const { missing, broken, loose, works } = diagnose(this.#store, uid);
    const steps = workSteps(this.#store, uid);
    const list = (paths: readonly string[], side?: 'on'): string =>
      paths
        .slice(0, 5)
        .map((path) => {
          const step = steps.find((other) => other.path === path);
          return side !== undefined && step !== undefined
            ? stepText(step, side).toLowerCase()
            : this.#nounOf(steps, path);
        })
        .join(', ');
    const { def } = this.#store.all[uid] ?? {};
    if (def === 'emp' && isEmpWhole(this.#store, uid)) {
      const { isFlashed } = this.#world.state.bin.emp;
      cue('device.start');
      this.#note = { text: t(isFlashed ? 'work.works' : 'work.needsProgram'), tone: 'good' };
    } else if (works && (def === 'vaultPack' || def === 'strongPack')) {
      cue('device.start');
      this.#note = { text: t('work.packReady', { n: Math.round(this.#world.state.arc.vault.charge) }), tone: 'good' };
    } else if (works && def === 'empFocus') {
      this.#note = { text: t('work.leaves'), tone: 'good' };
    } else if (works) {
      cue('device.start');
      this.#note = { text: t('work.works'), tone: 'good' };
    } else if (missing.length > 0) {
      this.#note = { text: t('work.fails', { x: list(missing) }), tone: 'bad' };
    } else if (broken.length > 0) {
      this.#note = { text: t('work.broken', { x: list(broken) }), tone: 'bad' };
    } else {
      this.#note = { text: t('work.loose', { x: list(loose, 'on') }), tone: 'bad' };
    }
  }

  #repair(stage: WorkStage, path: string): void {
    const { state, save } = this.#world;
    const store = this.#store;
    const slot = (owner: string, [first, ...rest]: readonly string[]): string | undefined => {
      const inner = Object.entries(store.all).find(
        ([, { at }]) => at.in === 'device' && at.owner === owner && at.slot === first,
      )?.[0];
      return inner === undefined || rest.length === 0 ? inner : slot(inner, rest);
    };
    const uid = slot(stage.uid, path.split('/'));
    const item = uid === undefined ? undefined : store.all[uid];
    if (uid === undefined || item === undefined) {
      return;
    }
    const { repair } = ITEM_DEFS[item.def];
    const isStocked =
      repair !== undefined &&
      Object.values(store.all).some(
        ({ def, at, wear }) => def === repair && (at.in === 'bag' || at.in === 'stash') && wear !== WEAR.broken,
      );
    if (!isStocked) {
      this.#note = { text: t(repair === undefined ? 'act.noRepair' : `act.repair.${repair}`), tone: 'bad' };
      this.#show();
      return;
    }
    const at = stage.anchor(path) ?? stage.center;
    this.#start((ride) => this.#repairing(stage, uid, at, ride, state, save));
  }

  *#repairing(
    stage: WorkStage,
    uid: string,
    at: Vector3,
    ride: () => void,
    state: StoryState,
    save: () => void,
  ): Script {
    yield* stage.repair(['iron'], () => at, ride);
    const def = this.#store.all[uid]?.def;
    if (repairItem(state, uid) !== undefined && def !== undefined) {
      this.#note = { text: t('toast.repaired', { x: t(`item.${def}`) }), tone: 'good' };
      save();
    }
  }

  /** Kładzie na stole konstrukcję z planu: zaczętą wcześniej albo nową, jeszcze bez żadnej części. */
  async #beginFrame(id: RecipeId): Promise<void> {
    const { frame } = RECIPES[id];
    if (frame === undefined || this.#isBusy) {
      return;
    }
    const uid =
      findItem(this.#store, frame) ??
      createItem(this.#store, frame, { in: 'stash' }, {
        missing: GRAPHS[frame].flatMap(({ id: slot, item }) => (item === undefined ? [] : [slot])),
      });
    this.#recipe = undefined;
    if (this.item !== undefined && this.item !== uid) {
      this.#storeItem();
    }
    if (this.item !== uid) {
      await this.#layFromBag(uid);
    } else {
      this.#show();
    }
  }

  /** Miernik sprawdza każde ogniwo po otwarciu pakietu. Wynik zostaje przy sztuce, także w zapisie. */
  async #measure(stage: WorkStage): Promise<void> {
    const store = this.#store;
    const steps = workSteps(store, stage.uid);
    if (steps.find(({ path }) => path === 'packLid')?.isOff === false) {
      this.#note = { text: t('work.openFirst'), tone: 'bad' };
      this.#show();
      return;
    }
    const { library, register, save } = this.#world;
    this.#isBusy = true;
    this.#show();
    const meter = await library.prop('multimeter');
    register([meter.mesh]);
    this.#isBusy = false;
    const cells = cellsOf(store, stage.uid);
    this.#start(
      (ride) =>
        (function* (note: (text: string) => void): Script {
          yield* stage.measure(
            cells.map(({ path }) => path),
            meter,
            (path) => {
              const cell = cells.find((other) => other.path === path);
              if (cell !== undefined) {
                cell.item.isKnown = true;
              }
            },
            ride,
          );
          library.discard(meter);
          const good = cells.filter(({ item }) => item.wear !== WEAR.broken).length;
          note(t('work.cells', { good, all: cells.length }));
          save();
        })((text) => {
          this.#note = { text, tone: 'good' };
        }),
      t('work.measuring'),
    );
  }

  /** Budowa ze schematu. Części znikają dopiero wtedy, gdy montaż się skończy. */
  #build(): void {
    const id = this.#recipe;
    if (id === undefined || !stockFor(this.#store, RECIPES[id]).every(({ isEnough }) => isEnough)) {
      return;
    }
    const { home, state, onBuilt, library, register } = this.#world;
    const recipe = RECIPES[id];
    if (id === 'focus' || id === 'emp') {
      return;
    }
    this.#isBusy = true;
    this.#progress = { text: t('work.assembling', { x: t(`use.${id}`) }), done: 0 };
    this.#show();
    void (async () => {
      const [parts, result, stage] = await Promise.all([
        Promise.all(recipe.needs.map(({ any }) => library.sample(any[0] ?? 'cables'))),
        library.sample(id === 'battery' ? 'phoneBattery' : 'powerbank'),
        WorkStage.create({
          actor: home.actor,
          place: this.#desk,
          set: home.benchSet,
          library,
          store: { next: 2, all: { b1: { def: 'hdd', wear: 0, n: 1, at: { in: 'bench' }, off: [] } } },
          uid: 'b1',
          register,
          smoke: home.smokeFrom,
        }),
      ]);
      register([...parts, result].map(({ mesh }) => mesh));
      stage.model.root.setEnabled(false);
      stage.spread(parts, result);
      const finish = (): void => {
        if (!spend(this.#store, recipe)) {
          return;
        }
        if (id === 'battery') {
          state.batteries++;
        } else {
          createItem(this.#store, 'powerbank', { in: 'bag' });
          learnItem(state.bin, 'powerbank', 3);
        }
        cue('build.done', result.node.position);
        this.#world.save();
        onBuilt(id);
      };
      const clear = (): void => {
        for (const item of [...parts, result]) {
          library.discard(item);
        }
        stage.dispose();
        home.clearBench(false);
        this.#recipe = undefined;
        this.#note = { text: t('toast.built', { x: t(`use.${id}`) }), tone: 'good' };
      };
      this.#isBusy = false;
      home.clearBench(true);
      this.#start(
        (ride) =>
          (function* (): Script {
            yield* stage.compose(parts, result, recipe.tools, finish, ride);
            clear();
          })(),
        t('work.assembling', { x: t(`use.${id}`) }),
      );
    })();
  }

  /** Czy rzecz z plecaka pasuje do tego, co leży na stole. */
  fitsHere(def: ItemId): boolean {
    const stage = this.#stage;
    return (
      stage !== undefined &&
      hasGraph(stage.def) &&
      graphItemsFor(stage.def).some(({ accepts }) => accepts.includes(def))
    );
  }

  /** Usuwa ze stołu rzecz, która przestała być urządzeniem, na przykład obudzoną sowę. */
  remove(): void {
    const { item } = this;
    if (item !== undefined) {
      removeItem(this.#store, item);
    }
    this.#clear();
  }
}

/** Odtwarza scenkę z bieżącą prędkością. Pominięcie przyspiesza ją, ale nie opuszcza kroków. */
function* paced(script: Script, speed: () => number): Script {
  let next = script.next(0);
  while (next.done !== true) {
    const dt = yield;
    next = script.next(dt * speed());
  }
}

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));
