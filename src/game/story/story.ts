import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Director } from '../animation/director.js';
import { during, type Script } from '../animation/script.js';
import {
  drinkFromMug,
  lookIntoDrawer,
  PIX_FIT,
  toggleLamp,
  workAtDesk,
} from '../home/deskScripts.js';
import type { Welcome } from '../home/homeLife.js';
import type { Blip } from '../home/screen.js';
import { GAME_SCALE } from '../gameScale.js';
import {
  DESK_SCALE,
  DRAWERS,
  type DrawerIndex,
  type Workstation,
} from '../home/workstation.js';
import { CAT_BITS } from '../bits/bits.js';
import type { Shot } from '../cameraRig.js';
import type { Interactions } from '../interactions.js';
import { isInside, isNearHome, type Cave, type LocalLight } from '../layout.js';
import type { Vec2 } from '../movement.js';
import type { Cat } from '../npc/cat.js';
import type { CatId } from '../population.config.js';
import type { Population } from '../population.js';
import type { RestoreContainer } from '../props/restoreContainer.js';
import type { ViewArea } from '../view.js';
import { CAT_CHORUS, CAT_LETTERS, CAT_WORD, meow } from './catCode.js';
import { addStoryInteractions } from './interactables.js';
import { addToJournal, syncJournal, type JournalId } from './journal.js';
import { entriesAt } from './journalSpots.js';
import { carriedBlockPoint, holdBlock, liftBlock, petCat, touchPoint } from './pixScripts.js';
import { PLACES } from './places.js';
import {
  catsMissing,
  codeDigit,
  currentHint,
  currentObjective,
  type GoalId,
} from './quests.js';
import { BLOCK_COUNT, CAT_COUNT, saveStory, type StoryState } from './state.js';
import type { StoryProps } from './storyProps.js';
import type { Choice, Line, Speaker, StoryUi } from './storyUi.js';
import { Trail } from './trail.js';

/** Części gry, którymi porusza fabuła. */
export interface StoryWorld {
  director: Director;
  interactions: Interactions;
  population: Population;
  container: RestoreContainer;
  desk: Workstation;
  props: StoryProps;
  home: Cave;
  /** Koniec przewodu Pixa. */
  plug: () => Vector3;
  setLight: (light: LocalLight, isOn: boolean) => void;
  /** Kot zamieszkał u Móla i dostaje legowisko. */
  welcomeCat: (cat: Cat, how: Welcome) => void;
  /** Miejsce Pixa przy szafie połączeniowej w domu Móla. */
  panel: Vec2;
  /** Ustawia kadr scenki. Bez ujęcia wraca widok gracza. */
  frame: (shot?: Shot) => void;
}

interface Point3 {
  x: number;
  y: number;
  z: number;
}

/** Odstęp pierwszego kota od Pixa i kolejnych kotów od siebie. */
const FIRST_CAT = 0.75 * GAME_SCALE.pix;
const CAT_GAP = 0.5 * GAME_SCALE.cats;
/**
 * Pix oddaje koty dopiero, gdy wejdzie tak głęboko do pokoju. Stojąc w samym wejściu,
 * zastawiałby drogę kotom, które czekają za nim w korytarzu.
 */
const HOME_DEPTH = 1.5;
const SAVE_EVERY = 4;
/** Co tyle sekund Pix rozgląda się za czymś, co warto zapisać w dzienniku. */
const LOOK_EVERY = 0.5;
/** Rozmiar kadru podczas pracy przy komputerze, żeby było widać dłonie i monitor. */
const DESK_SIZE = 1.9 * DESK_SCALE;
/** Rozmiar kadru podczas rozmowy z Mólem i z robotem. */
const TALK_SIZE = 3.6 * GAME_SCALE.pix;

const line = (speaker: Speaker, key: Line['key'], values?: Line['values']): Line =>
  values === undefined ? { speaker, key } : { speaker, key, values };

const FIRST_TALK: readonly Line[] = [
  line('mol', 'mol.i1'),
  line('pix', 'mol.i2'),
  line('mol', 'mol.i3'),
  line('pix', 'mol.i4'),
  line('mol', 'mol.i5'),
  line('mol', 'mol.i6'),
  line('mol', 'mol.i7'),
  line('mol', 'mol.i8'),
  line('mol', 'mol.i9'),
  line('mol', 'mol.i10'),
];

/** Przebieg rozdziału 1: rozmowy, misje i interakcje Pixa z przedmiotami. */
export class Story {
  readonly state: StoryState;
  readonly #world: StoryWorld;
  readonly #ui: StoryUi;
  readonly #trail = new Trail();
  #isBusy = false;
  #nextDrawer: DrawerIndex = 2;
  #hasMetCat = false;
  #untilSave = SAVE_EVERY;
  #untilLook = LOOK_EVERY;

  constructor(state: StoryState, world: StoryWorld, ui: StoryUi) {
    this.state = state;
    this.#world = world;
    this.#ui = ui;
    this.#restore();
    addStoryInteractions(world, state, {
      talkToMol: () => this.#talkToMol(),
      useGuardian: () => this.#useGuardian(),
      takeNote: () => this.#takeNote(),
      takeBlock: (index) => this.#takeBlock(index),
      placeBlock: () => this.#placeBlock(),
      useLock: () => this.#useLock(),
      takeModule: () => this.#takeModule(),
      takeBattery: (index) => this.#takeBattery(index),
      meetCat: (id) => this.#meetCat(id),
      useComputer: () => this.#useComputer(),
      useLamp: () => this.#useLamp(),
      useMug: () => this.#useMug(),
      useDrawer: (index) => this.#useDrawer(index),
      nextDrawer: () => this.#nextDrawer,
      run: (action) => {
        void this.run(action);
      },
    });
  }

  /** Trwa rozmowa albo scenka, więc gracz nie steruje Pixem. */
  get isBusy(): boolean {
    return this.#isBusy;
  }

  /** Miejsce wskazywane przez strzałkę celu. */
  get goal(): Point3 | undefined {
    const { goal } = currentObjective(this.state);
    return goal === undefined ? undefined : this.#locate(goal);
  }

  /** Przed startem gry, gdy widać menu główne, misje się nie posuwają i nic się nie zapisuje. */
  update(dt: number, view: ViewArea, hasStarted: boolean): void {
    const { director, props, home } = this.#world;
    const { walker } = director.puppet;
    this.#trail.record(walker);
    props.power = this.state.blocksPlaced.length;
    props.update(dt, view);
    if (this.state.carriedBlock !== null && !director.isActive) {
      this.#carryBlock(this.state.carriedBlock);
    }
    if (this.#isBusy || !hasStarted) {
      return;
    }
    const isHome = home.rooms.some((room) => isInside(room, walker.x, walker.z, -HOME_DEPTH));
    if (isHome && this.state.catsFollow.length > 0) {
      void this.run(() => this.#deliverCats());
      return;
    }
    this.#untilLook -= dt;
    if (this.#untilLook <= 0) {
      this.#untilLook = LOOK_EVERY;
      this.learn(...entriesAt(walker));
    }
    this.#untilSave -= dt;
    if (this.#untilSave <= 0) {
      this.save();
    }
  }

  save(): void {
    this.#untilSave = SAVE_EVERY;
    if (!this.#world.director.isActive) {
      const { x, z, yaw } = this.#world.director.puppet.walker;
      this.state.pix = { x, z, yaw };
    }
    saveStory(this.state);
  }

  /** Padający Pix wypuszcza niesiony blok, który zostaje obok niego na podłodze. */
  dropBlock(): void {
    const block = this.#carriedBlock;
    if (block !== undefined) {
      const { puppet } = this.#world.director;
      const { x, z } = puppet.walker;
      block.position.set(x, puppet.walker.y, z);
      block.position.addInPlace(new Vector3(Math.sin(puppet.walker.yaw), 0, Math.cos(puppet.walker.yaw)).scale(0.8));
      puppet.pose.left.weight = 0;
      puppet.pose.right.weight = 0;
    }
  }

  /** Upuszczony blok wraca do Pixa, gdy ten znów stoi na nogach. Do tej chwili go nie widać. */
  hideBlock(): void {
    this.#carriedBlock?.setEnabled(false);
  }

  get #carriedBlock(): TransformNode | undefined {
    const { carriedBlock } = this.state;
    return carriedBlock === null ? undefined : this.#world.props.blocks[carriedBlock];
  }

  /** Pix pojawił się w innym miejscu, a koty, które za nim szły, razem z nim. */
  arrive(): void {
    const { director, population } = this.#world;
    const { walker } = director.puppet;
    this.#trail.reset(walker);
    for (const id of this.state.catsFollow) {
      population.cat(id).moveTo(walker);
    }
    this.#lineUpCats();
  }

  /** Ustawia świat zgodnie z wczytanym postępem. */
  #restore(): void {
    const { state } = this;
    const { population, container, desk, props, setLight, director } = this.#world;
    desk.isLampOn = state.isLampOn;
    setLight(desk.lampLight, state.isLampOn);
    for (const index of PLACES.blocks.keys()) {
      const slot = state.blocksPlaced.indexOf(index);
      if (slot >= 0) {
        props.placeBlock(index, slot);
      } else {
        props.layBlock(index);
      }
    }
    for (const index of DRAWERS) {
      props.drawerItems[index].parent = desk.drawerSlot(index);
    }
    if (state.hasCursor) {
      props.take(props.drawerItems[0]);
    }
    if (state.tookBattery) {
      props.take(props.drawerItems[2]);
    }
    for (const index of state.batteriesTaken) {
      const battery = props.batteries[index];
      if (battery !== undefined) {
        props.take(battery);
      }
    }
    if (state.frag1) {
      props.take(props.note);
    }
    if (state.containerOpen) {
      container.skipToOpen();
    }
    if (state.hasModule) {
      container.module.setEnabled(false);
    }
    desk.screen.show('idle', { isRestored: state.fileFixed });
    desk.screen.blips = () => this.#blips();
    this.#trail.reset(director.puppet.walker);
    for (const id of state.catsHome) {
      const cat = population.cat(id);
      const corner = this.#catCorner(id);
      cat.moveTo(corner);
      cat.settle(corner, this.#homeArea);
      // Po wczytaniu gry co drugi kot śpi, a reszta chodzi po pokojach.
      this.#world.welcomeCat(cat, { isAsleep: state.catsHome.indexOf(id) % 2 === 0 });
    }
    for (const id of state.catsFollow) {
      population.cat(id).moveTo(director.puppet.walker);
    }
    this.#lineUpCats();
  }

  /** Wykonuje jedną akcję naraz i zapisuje postęp po jej zakończeniu. */
  async run(action: () => Promise<void>): Promise<void> {
    if (this.#isBusy) {
      return;
    }
    this.#isBusy = true;
    try {
      await action();
    } finally {
      this.#world.population.mol.attend(undefined);
      this.#world.frame();
      this.#isBusy = false;
      this.save();
      this.#ui.refresh();
    }
  }

  /** Ujęcie obejmujące Pixa i rozmówcę. */
  #frameWith({ x, y, z }: Point3): void {
    const { walker } = this.#world.director.puppet;
    const center = new Vector3(
      (x + walker.x) / 2,
      y + 0.5 * GAME_SCALE.pix,
      (z + walker.z) / 2,
    );
    this.#world.frame({ center, size: TALK_SIZE });
  }

  #play(script: Script): Promise<void> {
    return this.#world.director.play(script);
  }

  /** Pix zapisuje w dzienniku to, czego się właśnie dowiedział. */
  learn(...ids: JournalId[]): void {
    const isNew = addToJournal(this.state, ids);
    if (syncJournal(this.state) || isNew) {
      this.#ui.toast('toast.journal', 'quest');
    }
  }

  async #talkToMol(): Promise<void> {
    const { population, director } = this.#world;
    const { state } = this;
    population.mol.attend(director.puppet.walker);
    this.#frameWith(population.mol.stroller.walker);
    if (!state.talkedMol) {
      await this.#ui.say(FIRST_TALK);
      state.talkedMol = true;
      this.#ui.refresh();
      this.#ui.toast('toast.mainTask', 'quest');
      this.learn();
      await this.#askMol(true);
      return;
    }
    if (state.hasModule && !state.returned) {
      await this.#ui.say([line('mol', 'mol.r1'), line('mol', 'mol.r2')]);
      state.returned = true;
      this.#ui.refresh();
      this.#ui.toast('toast.mainTask', 'quest');
      this.learn();
      return;
    }
    await this.#askMol(false);
  }

  async #askMol(isFirst: boolean): Promise<void> {
    const { state } = this;
    let lines: Line[] = isFirst ? [] : [line('mol', state.returned ? 'hint.done' : 'mol.hub')];
    for (;;) {
      const pick = await this.#ui.ask(lines, this.#questions(isFirst));
      const answer = this.#answer(pick);
      if (answer === undefined) {
        return;
      }
      lines = answer;
      this.#ui.refresh();
    }
  }

  #answer(pick: string): Line[] | undefined {
    const { state } = this;
    switch (pick) {
      case 'bin':
        this.learn('dump');
        return [line('mol', 'mol.aBin')];
      case 'wave':
        this.learn('waves');
        return [line('mol', 'mol.aWave')];
      case 'optyma':
        this.learn('optyma');
        return [line('mol', 'mol.aOptyma')];
      case 'who':
        this.learn('who');
        return [line('mol', 'mol.aWho')];
      case 'hint': {
        const hint = line('mol', currentHint(state));
        state.knowsLock ||= state.frag1 && state.frag2;
        return [hint];
      }
      case 'task': {
        const { key, values } = currentObjective(state);
        return [line('mol', key, values)];
      }
      case 'help':
        state.catQuest = true;
        this.#ui.toast('toast.sideQuest', 'quest');
        this.learn();
        return [
          line('mol', 'mol.cats1'),
          line('mol', 'mol.cats2'),
          line('pix', 'mol.cats3'),
          line('mol', 'mol.cats4'),
        ];
      case 'cats':
        return [line('mol', 'mol.catsLeft', { n: catsMissing(state) })];
      case 'file':
        this.learn('rumour');
        return [
          line('mol', 'mol.aFile1'),
          line('mol', state.hasModule ? 'mol.aFile3' : 'mol.aFile2'),
        ];
      default:
        return undefined;
    }
  }

  #questions(isFirst: boolean): Choice[] {
    const { state } = this;
    const about: Choice[] = [
      { id: 'optyma', key: 'mol.qOptyma' },
      { id: 'who', key: 'mol.qWho' },
      { id: 'bye', key: 'mol.qBye' },
    ];
    if (isFirst) {
      return [{ id: 'bin', key: 'mol.qBin' }, { id: 'wave', key: 'mol.qWave' }, ...about];
    }
    const choices: Choice[] = [];
    if (!state.returned) {
      choices.push({ id: 'hint', key: 'mol.qHint' }, { id: 'task', key: 'mol.qTask' });
    }
    if (!state.catQuest) {
      choices.push({ id: 'help', key: 'mol.qHelp' });
    } else if (!state.catsDone) {
      choices.push({ id: 'cats', key: 'mol.qCats' });
    }
    if (state.fileFound && !state.fileFixed) {
      choices.push({ id: 'file', key: 'mol.qFile' });
    }
    return [...choices, ...about];
  }

  async #takeNote(): Promise<void> {
    const { props, director } = this.#world;
    const target = props.note.position.add(new Vector3(0, 0.03 * GAME_SCALE.items, 0));
    await this.#play(
      touchPoint(director.puppet, target, () => {
        props.take(props.note);
      }),
    );
    this.state.frag1 = true;
    this.#ui.refresh();
    await this.#ui.say([line('system', 'edge.note'), line('pix', 'edge.notePix')]);
  }

  async #takeBattery(index: number): Promise<void> {
    const { props, director } = this.#world;
    const battery = props.batteries[index];
    if (battery === undefined) {
      return;
    }
    const target = battery.position.add(new Vector3(0, 0.12 * GAME_SCALE.items, 0));
    const take = (): void => {
      props.take(battery);
    };
    if (this.state.carriedBlock === null) {
      await this.#play(touchPoint(director.puppet, target, take));
    } else {
      take();
    }
    this.state.batteriesTaken.push(index);
    this.state.batteries++;
    this.#ui.toast('toast.got_battery', 'reward');
  }

  async #takeBlock(index: number): Promise<void> {
    const block = this.#world.props.blocks[index];
    if (block === undefined) {
      return;
    }
    const { puppet } = this.#world.director;
    await this.#play(
      liftBlock(puppet, block.position.clone(), true, (bottom) => {
        block.position.copyFrom(bottom);
        block.rotation.y = puppet.walker.yaw;
      }),
    );
    this.state.carriedBlock = index;
    this.#ui.toast('toast.block');
  }

  async #placeBlock(): Promise<void> {
    const { state } = this;
    const index = state.carriedBlock;
    const { props, director } = this.#world;
    const block = index === null ? undefined : props.blocks[index];
    if (index === null || block === undefined) {
      return;
    }
    const slot = state.blocksPlaced.length;
    await this.#play(
      liftBlock(director.puppet, props.platePoint(slot), false, (bottom) => {
        block.position.copyFrom(bottom);
      }),
    );
    props.placeBlock(index, slot);
    state.carriedBlock = null;
    state.blocksPlaced.push(index);
    this.#ui.toast('toast.blockPlaced', 'info', { n: state.blocksPlaced.length });
  }

  #carryBlock(index: number): void {
    const { props, director } = this.#world;
    const block = props.blocks[index];
    if (block !== undefined) {
      const bottom = carriedBlockPoint(director.puppet);
      block.setEnabled(true);
      block.position.copyFrom(bottom);
      block.rotation.y = director.puppet.walker.yaw;
      holdBlock(director.puppet, bottom, 1);
    }
  }

  async #useGuardian(): Promise<void> {
    const { state } = this;
    if (state.frag2 || state.blocksPlaced.length < BLOCK_COUNT) {
      await this.#ui.say([line('system', state.frag2 ? 'warden.done' : 'warden.off')]);
      return;
    }
    const pick = await this.#ui.ask(
      [line('system', 'warden.ready')],
      [
        { id: 'plug', key: 'prompt.plug' },
        { id: 'no', key: 'hud.close' },
      ],
    );
    if (pick !== 'plug') {
      return;
    }
    const { population, props, plug } = this.#world;
    const { guardian } = population;
    this.#frameWith(guardian.model.node.position);
    const d = codeDigit(state);
    props.connect(plug(), guardian.socket);
    guardian.wake();
    await this.#play(during(2.6));
    await this.#ui.say([line('warden', 'warden.1')]);
    guardian.giveCode();
    await this.#ui.say([
      line('warden', 'warden.2', { d }),
      line('warden', 'warden.3'),
      line('warden', 'warden.4'),
    ]);
    state.frag2 = true;
    guardian.sleep();
    props.disconnect();
    this.#ui.refresh();
    await this.#ui.say([line('pix', 'pix.wardenThink', { d })]);
  }

  async #useLock(): Promise<void> {
    const { container } = this.#world;
    const { state } = this;
    await this.#ui.say([line('system', 'container.locked')]);
    const isOpen = await this.#ui.unlock(state.code, () => {
      state.knowsLock = true;
    });
    if (isOpen) {
      state.containerOpen = true;
      container.open();
    }
  }

  async #takeModule(): Promise<void> {
    const { container, director } = this.#world;
    const { x, y, z } = container.modulePoint;
    await this.#play(
      touchPoint(director.puppet, new Vector3(x, y, z), () => {
        container.module.setEnabled(false);
      }),
    );
    this.state.hasModule = true;
    this.#ui.refresh();
    this.#ui.toast('toast.module', 'reward');
    await this.#ui.say([line('system', 'container.got'), line('pix', 'container.pix')]);
  }

  async #meetCat(id: CatId): Promise<void> {
    const { population, director } = this.#world;
    const { state } = this;
    const cat = population.cat(id);
    const { walker } = cat.stroller;
    if (state.carriedBlock === null) {
      cat.hold(true);
      const back = (): Vector3 =>
        new Vector3(walker.x, walker.y + 0.2 * GAME_SCALE.cats, walker.z);
      await this.#play(petCat(director.puppet, back));
      cat.hold(false);
    }
    // Kot, którego Pix nie zabiera ze sobą, miauczy swoją literę.
    if (!state.catQuest || state.catsHome.includes(id)) {
      const letter = CAT_LETTERS[id];
      await this.#ui.say([
        line('system', this.#hasMetCat ? 'world.cat2' : 'world.cat', { code: meow(letter) }),
        line('pix', 'world.catPix', { letter }),
      ]);
      this.#hasMetCat = true;
      this.learn('meow');
      return;
    }
    state.catsFollow.push(id);
    this.#lineUpCats();
    this.#ui.toast('toast.catFollow', 'quest', {
      n: state.catsHome.length + state.catsFollow.length,
    });
  }

  /** Ustawia koty w szeregu za Pixem. Każdy ma własne miejsce na jego śladzie. */
  #lineUpCats(): void {
    const { population, director } = this.#world;
    const { walker } = director.puppet;
    for (const [index, id] of this.state.catsFollow.entries()) {
      const distance = FIRST_CAT + index * CAT_GAP;
      population.cat(id).follow(() => this.#trail.behind(walker, distance));
    }
    population.refreshMoving();
  }

  /** Koty rozchodzą się po obu pokojach, z dala od biurka przy zachodniej ścianie. */
  #catCorner(id: CatId): Vec2 & { radius: number } {
    const { rooms } = this.#world.home;
    const number = Number(id.slice(-2)) - 1;
    const room = rooms[number % 2] ?? rooms[0];
    if (room === undefined) {
      throw new Error('Dom Móla nie ma pokoi.');
    }
    return {
      x: (room.minX + room.maxX) / 2 + 0.6,
      z: (room.minZ + room.maxZ) / 2 + (Math.floor(number / 2) - 1) * 1.6,
      radius: 2.4,
    };
  }

  readonly #homeArea = (x: number, z: number): boolean =>
    isNearHome(this.#world.home, x, z);

  async #deliverCats(): Promise<void> {
    const { population, director } = this.#world;
    const { state } = this;
    const arrived = state.catsFollow;
    state.catsFollow = [];
    for (const id of arrived) {
      state.catsHome.push(id);
      const cat = population.cat(id);
      cat.settle(this.#catCorner(id), this.#homeArea);
      this.#world.welcomeCat(cat, { isNew: true });
    }
    population.refreshMoving();
    population.mol.attend(director.puppet.walker);
    this.#ui.refresh();
    const n = arrived.length;
    if (state.catsHome.length < CAT_COUNT) {
      this.#ui.toast('toast.catsHome', 'quest', { n: state.catsHome.length });
      await this.#ui.say([
        line('mol', n > 1 ? 'mol.catBackMany' : 'mol.catBack', { n }),
        line('mol', 'mol.catsLeft', { n: catsMissing(state) }),
      ]);
      return;
    }
    state.catsDone = true;
    state.batteries += 2;
    state.bits += CAT_BITS;
    await this.#ui.say([line('mol', 'mol.catsAll1'), line('mol', 'mol.catsAll2')]);
    this.#ui.toast('toast.catsReward', 'reward', { n: CAT_BITS });
    await this.#ui.say([
      line('mol', 'mol.meow1'),
      line('system', 'world.catsAll', { code: CAT_CHORUS }),
      line('mol', 'mol.meow2', { word: CAT_WORD }),
      line('pix', 'mol.meow3'),
    ]);
    this.#ui.toast('toast.mainTask', 'quest');
    this.learn();
  }

  /** Zajmuje biurko na czas akcji. Gdy siedzi przy nim Mól, prosi go o zwolnienie krzesła. */
  async #atDesk(action: () => Promise<void>): Promise<void> {
    const { population, desk } = this.#world;
    if (!population.mol.yieldSeat()) {
      await this.#ui.say([line('system', 'desk.busy')]);
      return;
    }
    desk.user = 'pix';
    try {
      await action();
    } finally {
      desk.user = undefined;
    }
  }

  #useComputer(): Promise<void> {
    return this.#atDesk(async () => {
      const { desk, director, frame } = this.#world;
      const { screen } = desk;
      let isWorking = true;
      let onSeated = (): void => undefined;
      const seated = new Promise<void>((resolve) => {
        onSeated = resolve;
      });
      const finished = this.#play(
        workAtDesk(director.puppet, desk, PIX_FIT, {
          onSeated: () => {
            screen.show('typing', { author: 'pix' });
            onSeated();
          },
          wantsToStand: () => !isWorking,
          usesMouse: () => screen.mode === 'map' || screen.mode === 'file',
        }),
      );
      frame({ center: desk.point(0.1, 0.62, 0.12), size: DESK_SIZE });
      try {
        await seated;
        await this.#browse();
      } finally {
        isWorking = false;
        frame();
        await finished;
        screen.show('idle');
      }
    });
  }

  /** Menu komputera. Pix siedzi i pisze, dopóki gracz nie każe mu wstać. */
  async #browse(): Promise<void> {
    const { screen } = this.#world.desk;
    for (;;) {
      const pick = await this.#ui.ask(
        [line('system', 'seat.hint')],
        [
          { id: 'type', key: 'seat.type' },
          { id: 'map', key: 'seat.map' },
          { id: 'file', key: 'seat.file' },
          { id: 'stand', key: 'seat.stand' },
        ],
      );
      if (pick === 'type') {
        screen.show('typing', { author: 'pix' });
      } else if (pick === 'map') {
        screen.show('map');
      } else if (pick === 'file') {
        screen.show('file', { isRestored: this.state.fileFixed });
        await this.#readFile();
      } else {
        return;
      }
    }
  }

  async #readFile(): Promise<void> {
    const { state } = this;
    if (state.fileFixed) {
      await this.#ui.say([line('system', 'file.done')]);
      return;
    }
    if (!state.fileFound) {
      await this.#ui.say([
        line('system', 'file.read1'),
        line('system', 'file.read2'),
        line('system', 'file.read3'),
        line('pix', 'file.pix'),
      ]);
      state.fileFound = true;
      this.#ui.refresh();
      this.#ui.toast('toast.fileRead', 'quest');
      this.learn();
    } else if (!state.hasModule) {
      await this.#ui.say([line('system', 'file.locked')]);
    }
    // Po oddaniu modułu Mól trzyma go w domu, więc plik nadal da się naprawić.
    if (!state.hasModule) {
      return;
    }
    const pick = await this.#ui.ask(
      [line('system', 'file.canFix')],
      [
        { id: 'fix', key: 'file.qFix' },
        { id: 'no', key: 'hud.close' },
      ],
    );
    if (pick !== 'fix') {
      return;
    }
    state.fileFixed = true;
    this.#world.desk.screen.show('file', { isRestored: true });
    this.#ui.refresh();
    await this.#ui.say([
      line('system', 'file.fixed1'),
      line('system', 'file.fixed2'),
      line('pix', 'file.fixedPix'),
    ]);
    this.learn();
  }

  #useLamp(): Promise<void> {
    return this.#atDesk(async () => {
      const { desk, director, setLight } = this.#world;
      await this.#play(
        toggleLamp(director.puppet, desk, () => {
          setLight(desk.lampLight, desk.isLampOn);
        }),
      );
      this.state.isLampOn = desk.isLampOn;
    });
  }

  #useMug(): Promise<void> {
    return this.#atDesk(async () => {
      const { desk, director } = this.#world;
      await this.#play(drinkFromMug(director.puppet, desk));
      await this.#ui.say([line('system', 'desk.mug')]);
    });
  }

  #useDrawer(index: DrawerIndex): Promise<void> {
    return this.#atDesk(async () => {
      const { desk, director } = this.#world;
      // Przycisk akcji proponuje potem następną szufladę w dół, a po najniższej wraca na górę.
      this.#nextDrawer = index === 0 ? 2 : index === 1 ? 0 : 1;
      let isRead = false;
      let onOpen = (): void => undefined;
      const opened = new Promise<void>((resolve) => {
        onOpen = resolve;
      });
      const look = function* (): Script {
        onOpen();
        while (!isRead) {
          yield;
        }
      };
      const finished = this.#play(lookIntoDrawer(director.puppet, desk, index, look));
      await opened;
      try {
        await this.#readDrawer(index);
      } finally {
        isRead = true;
        await finished;
      }
    });
  }

  async #readDrawer(index: DrawerIndex): Promise<void> {
    const { state } = this;
    const { props } = this.#world;
    if (index === 1) {
      await this.#ui.say([line('system', 'desk.drawer2')]);
      if (!state.readNotes) {
        state.readNotes = true;
        state.knowsLock = true;
        this.#ui.toast('toast.notes');
      }
      return;
    }
    if (index === 0 ? state.hasCursor : state.tookBattery) {
      await this.#ui.say([line('system', 'desk.empty')]);
      return;
    }
    await this.#ui.say([line('system', index === 0 ? 'desk.drawer1' : 'desk.drawer3')]);
    props.take(props.drawerItems[index]);
    if (index === 0) {
      state.hasCursor = true;
      this.#ui.toast('toast.got_cursor', 'reward');
    } else {
      state.tookBattery = true;
      state.batteries++;
      this.#ui.toast('toast.got_battery', 'reward');
    }
  }

  #locate(goal: GoalId): Point3 {
    const { population, container, props, director } = this.#world;
    const { walker } = director.puppet;
    switch (goal) {
      case 'mol':
        return above(population.mol.stroller.walker, 1.15 * GAME_SCALE.mol);
      case 'note':
        return above(props.note.position, 0.4 * GAME_SCALE.items);
      case 'guardian':
        return above(population.guardian.model.node.position, 1.5 * GAME_SCALE.guardian);
      case 'plate':
        return above(props.plate.position, 0.6 * GAME_SCALE.items);
      case 'container':
        return above({ ...container.lockSpot, y: 0 }, 1.8);
      case 'panel':
        return above({ ...this.#world.panel, y: 0 }, 1.8);
      case 'module':
        return above(container.modulePoint, 0.4 * GAME_SCALE.restoreModule);
      case 'block': {
        const distance = ({ x, z }: Vec2): number => Math.hypot(x - walker.x, z - walker.z);
        const [nearest] = props.blocks
          .filter((_, index) => !this.state.blocksPlaced.includes(index))
          .map(({ position }) => position)
          .sort((a, b) => distance(a) - distance(b));
        return above(nearest ?? props.plate.position, 0.5 * GAME_SCALE.items);
      }
    }
  }

  /** Punkty na mapie w komputerze: MEDUSY, koty, Mól, Pix i bieżący cel. */
  #blips(): Blip[] {
    const { population, director } = this.#world;
    const blip = (kind: Blip['kind'], { x, z }: Vec2): Blip => ({ kind, x, z });
    const { goal } = this;
    return [
      ...population.medusas.places.map((place) => blip('medusa', place)),
      ...population.cats.map(({ stroller }) => blip('cat', stroller.walker)),
      blip('mol', population.mol.stroller.walker),
      ...(goal === undefined ? [] : [blip('goal', goal)]),
      blip('pix', director.puppet.walker),
    ];
  }
}

function above({ x, y, z }: Point3, height: number): Point3 {
  return { x, y: y + height, z };
}
