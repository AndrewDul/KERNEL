import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Director } from '../animation/director.js';
import { during } from '../animation/script.js';
import { CASE_BITS, HEAP_BITS } from '../bits/bits.js';
import type { Orbit, Shot } from '../cameraRig.js';
import type { Devices } from '../devices/devices.js';
import { DEVICES, deviceYaw, type DeviceConfig } from '../devices/devices.config.js';
import { DEVICE_TIMES, type DeviceDesk } from '../devices/ledger.js';
import { STUCK_AT } from '../devices/printerPaper.js';
import { feedPaper, insertInk, liftPrint, pocketPrint } from '../devices/printerScripts.js';
import type { Actor } from '../home/gestures.js';
import type { SalvageLibrary } from '../salvage/library.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { GAME_SCALE } from '../gameScale.js';
import type { Interactions } from '../interactions.js';
import { handsBusy } from '../items/bag.js';
import { t, type TextKey } from '../../i18n/index.js';
import { DOCS, FIRST_DOCS, printerStep, type DocId, type PrinterStep } from './arc.js';
import { touchPoint } from './pixScripts.js';
import { PLACES } from './places.js';
import { caseApproach, type QuestProps } from './questProps.js';
import { questSpot, sheetsOf } from './quests.js';
import { SHEET_COUNT, type StoryState } from './state.js';
import type { Line, StoryUi } from './storyUi.js';

const PRINTER = 'NPC_PRINTER';
/** Numer wydruku w zapisie urządzeń. */
export const printOf = (doc: DocId): string => `doc-${doc}`;
const docOf = (print: string): DocId | undefined => DOCS.find((doc) => printOf(doc) === print);
/** Kadr na wylot papieru, głowicę i dłonie Pixa. */
const CLOSE = 2.5;
const SIDE = { yaw: 1.2, pitch: 0.55 } as const;
const say = (key: TextKey, speaker: Line['speaker'] = 'printer'): Line => ({ speaker, key });
/** Rozmiar kadru przy stercie i przy walizce. */
const SHOT = { heap: 3.2 * GAME_SCALE.pix, suitcase: 2.5 * GAME_SCALE.pix };
/** Ręka sięga do sterty na tych wysokościach nad podłogą. */
const DIG_HEIGHTS = [0.75, 0.45, 0.6];

export interface PrinterQuestWorld {
  state: StoryState;
  props: QuestProps;
  devices: Devices;
  desk: DeviceDesk;
  director: Director;
  interactions: Interactions;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'> & { showDoc: (doc: DocId) => Promise<void> };
  actor: () => Actor;
  library: SalvageLibrary;
  register: (meshes: readonly AbstractMesh[]) => void;
  /** Wejście do dolnej jaskini, w której leży wkład. */
  inkSpot: { x: number; z: number };
  save: () => void;
  /** Wykonuje jedną akcję naraz i zapisuje po niej grę. */
  run: (action: () => Promise<void>) => void;
  frame: (shot?: Shot) => void;
  /** Zbliżenie z boku. Bez niego kamera wraca do widoku gracza. */
  look: (orbit?: Orbit) => void;
  floorAt: (x: number, z: number) => number;
  /** Dopisuje do dziennika to, co wynika z nowego stanu gry. */
  learn: () => void;
}

/** Misja drukarki: trzy kartki, trzy wydruki i tusz, a obok niezależna sterta i walizka z dyskiem. */
export class PrinterQuest {
  readonly #world: PrinterQuestWorld;
  readonly #heap: Vector3;

  constructor(world: PrinterQuestWorld) {
    this.#world = world;
    const { x, z, approach } = PLACES.heap;
    // Pod stertą nie ma podłogi do chodzenia, więc wysokość bierze się z miejsca obok.
    this.#heap = new Vector3(x, world.floorAt(approach.x, approach.z), z);
    this.#addSheets();
    this.#addHeap();
    this.#addSuitcase();
    this.#showPaper();
  }

  /** Miejsce do zaznaczenia na mapach. Bez powodu gra o nim nie wspomina. */
  get spot(): { x: number; y: number; z: number; name: TextKey } | undefined {
    const { state, floorAt } = this.#world;
    const at = ({ x, z }: { x: number; z: number }, name: TextKey, from = { x, z }) => ({
      x,
      y: floorAt(from.x, from.z),
      z,
      name,
    });
    switch (questSpot(state)) {
      case 'heap': {
        const { x, y, z } = this.#heap;
        return { x, y, z, name: 'map.goal.heap' };
      }
      case 'suitcase':
        return at(PLACES.suitcase, 'name.case', caseApproach());
      case 'printer':
        return at(this.#place, 'map.goal.printer');
      case 'cave':
        return at(this.#world.inkSpot, 'journal.caveSouthTitle');
      default:
        return undefined;
    }
  }

  get #place(): DeviceConfig {
    const place = DEVICES.find(({ id }) => id === PRINTER);
    if (place === undefined) {
      throw new Error('Mapa nie ma drukarki.');
    }
    return place;
  }

  get #step(): PrinterStep {
    return printerStep(this.#world.state.arc, sheetsOf(this.#world.state));
  }

  /** Ustawia papier i lampkę zgodnie ze stanem, także po wczytaniu gry w połowie wydruku. */
  #showPaper(): void {
    const { devices, state } = this.#world;
    const { arc } = state;
    const { paper } = devices;
    paper.hasKept = arc.spare === 'kept';
    paper.isLampOn = arc.spare === 'stuck' && !arc.ink.isGiven;
    const print = state.devices.print;
    const doc = print === null ? undefined : docOf(print);
    if (doc !== undefined) {
      paper.draw(doc, 'done');
    }
    if (arc.spare === 'stuck') {
      paper.draw('focusPlan', arc.ink.isGiven ? 'done' : 'half');
      devices.holdPaper(STUCK_AT);
    } else {
      devices.holdPaper(undefined);
    }
  }

  /** Rozmowa z drukarką. Każdy krok wynika ze stanu, więc po przerwaniu wraca to, czego brakuje. */
  async talk(): Promise<void> {
    const { devices, ui } = this.#world;
    devices.keepTalking(PRINTER, true);
    try {
      switch (this.#step) {
        case 'ask':
          await this.#ask();
          break;
        case 'collect':
          await this.#remind();
          break;
        case 'give':
          await this.#give();
          break;
        case 'print':
          await this.#print();
          break;
        case 'idle':
          await ui.say([say('printer.idle')]);
          break;
        case 'tell':
          await this.#tell();
          break;
        case 'ink':
          await this.#ink();
          break;
        case 'finish':
          await this.#finish();
          break;
        case 'room':
          await this.#talkOfRoom();
          break;
        case 'done':
          await ui.say([say('printer.done')]);
      }
    } finally {
      devices.keepTalking(PRINTER, false);
      this.#world.look();
      this.#showPaper();
    }
  }

  #frame(size = CLOSE): void {
    const { devices, look } = this.#world;
    // Z boku widać i głowę Pixa, i dłonie nad papierem.
    look({
      center: devices.paper.at(new Vector3(0, 0.78, 0.5)),
      yaw: deviceYaw(this.#place) + SIDE.yaw,
      pitch: SIDE.pitch,
      size,
    });
  }

  async #ask(): Promise<void> {
    const { state, ui, learn } = this.#world;
    await ui.say([say('printer.1'), say('printer.2'), say('printer.pix1', 'pix'), say('printer.ask3')]);
    state.printerQuest = true;
    ui.toast('toast.sideQuest', 'quest');
    ui.refresh();
    learn();
    // Papier znaleziony wcześniej od razu się liczy.
    if (this.#step === 'give') {
      await this.#give();
    } else {
      await this.#remind();
    }
  }

  async #remind(): Promise<void> {
    const { state, ui } = this.#world;
    const missing = SHEET_COUNT - state.sheetsTaken.length;
    if (missing < SHEET_COUNT) {
      await ui.say([{ speaker: 'printer', key: 'printer.missing', values: { n: missing } }]);
    }
  }

  /** Trzy kartki znikają w podajniku. Od tej chwili drukarka już nigdy o nie nie poprosi. */
  async #give(): Promise<void> {
    const { state, ui, director, devices, save } = this.#world;
    await ui.say([say('printer.pix2', 'pix')]);
    this.#frame();
    await director.play(feedPaper(this.#actor, devices.paper, SHEET_COUNT));
    state.sheetsGiven = true;
    state.arc.spare = 'kept';
    devices.paper.hasKept = true;
    ui.refresh();
    save();
    await ui.say([say('printer.thanks2')]);
    await this.#print();
  }

  /** Drukuje pierwszy z dwóch dokumentów, którego Pix jeszcze nie zabrał. */
  async #print(): Promise<void> {
    const { state, desk, devices, director, ui } = this.#world;
    const doc = FIRST_DOCS.find((id) => !state.arc.docs.includes(id));
    if (doc === undefined) {
      return;
    }
    if (state.devices.printed.includes(printOf(doc))) {
      // Kartka jest już oderwana, a zapis przepadł, zanim Pix ją schował.
      await this.receive(printOf(doc));
      return;
    }
    this.#frame();
    devices.paper.draw(doc, 'done');
    if (state.devices.print === null) {
      desk.feed(printOf(doc), devices.time);
      await director.play(during(DEVICE_TIMES.feed + 0.1));
    }
    await ui.say([say(doc === 'mountainMap' ? 'printer.map2' : 'printer.plan')]);
  }

  /** Pix opowiada o impulsie, a drukarka zaczyna rysunek i zostaje bez tuszu. */
  async #tell(): Promise<void> {
    const { state, ui, devices, director, save, learn } = this.#world;
    const { arc } = state;
    const { paper } = devices;
    await ui.say([say('printer.tell1', 'pix'), say('printer.tell2')]);
    this.#frame();
    paper.hasKept = false;
    paper.draw('focusPlan', 'half');
    await director.play(
      during(3.4, (share) => {
        // Głowica zwalnia i wykonuje pusty przejazd, a papier staje w połowie.
        devices.holdPaper(STUCK_AT * Math.min(1, share * 1.35) ** 0.8);
      }),
    );
    paper.isLampOn = true;
    await ui.say([say('printer.fades')]);
    arc.shock = 'told';
    arc.spare = 'stuck';
    ui.refresh();
    save();
    await ui.say([say('printer.noInk'), say('printer.noInk2')]);
    learn();
    if (arc.ink.isTaken) {
      await ui.say([say('printer.hasInk', 'pix')]);
      await this.#insertInk();
    }
  }

  async #ink(): Promise<void> {
    const { state, ui } = this.#world;
    if (state.arc.ink.isTaken) {
      await ui.say([say('printer.giveInk', 'pix')]);
      await this.#insertInk();
    } else {
      await ui.say([say('printer.stillInk')]);
    }
  }

  async #insertInk(): Promise<void> {
    const { state, ui, director, devices, library, register, save } = this.#world;
    const loose = await library.sample('inkCartridge');
    register([loose.mesh]);
    this.#frame();
    try {
      await director.play(insertInk(this.#actor, devices.paper, loose));
    } finally {
      library.discard(loose);
    }
    state.arc.ink.isGiven = true;
    devices.paper.isLampOn = false;
    ui.refresh();
    save();
    await ui.say([say('printer.inked')]);
    await this.#finish();
  }

  /** Kończy ten sam arkusz od miejsca, w którym stanął. W tym czasie Pix pyta o gabinet. */
  async #finish(): Promise<void> {
    const { state, desk, devices, director, ui } = this.#world;
    const print = printOf('focusPlan');
    if (state.devices.printed.includes(print)) {
      await this.receive(print);
      return;
    }
    this.#frame();
    devices.paper.draw('focusPlan', 'done');
    if (state.devices.print === null) {
      desk.feed(print, devices.time, STUCK_AT);
    }
    if (!state.arc.room.isTold) {
      await director.play(during(0.8));
      await this.#talkOfRoom();
    }
    await director.play(during(0.9));
    await ui.say([say('printer.focus')]);
  }

  /** Dwie sprawy zapisują się osobno: rozmowa o gabinecie i odebrany schemat. */
  async #talkOfRoom(): Promise<void> {
    const { state, ui, learn, save } = this.#world;
    await ui.say([say('printer.room1', 'pix'), say('printer.room2'), say('printer.room3', 'pix')]);
    state.arc.room.isTold = true;
    ui.toast('toast.sideQuest', 'quest');
    ui.refresh();
    learn();
    save();
  }

  /** Pix oderwał wydruk: ogląda go, chowa i od tej chwili zna jego treść. */
  async receive(print: string): Promise<void> {
    const { state, ui, director, devices, learn, save } = this.#world;
    const { arc } = state;
    // Wydruk zamówiony w dawnej wersji misji był mapą, więc daje nową mapę bez kolejnej kartki.
    const doc = docOf(print) ?? 'mountainMap';
    if (arc.docs.includes(doc)) {
      return;
    }
    devices.paper.draw(doc, 'done');
    arc.docs.push(doc);
    if (doc === 'focusPlan') {
      arc.spare = 'used';
    }
    const recipe = ({ mountainMap: undefined, empPlan: 'emp', focusPlan: 'focus' } as const)[doc];
    if (recipe !== undefined && !state.bin.recipes.includes(recipe)) {
      state.bin.recipes.push(recipe);
    }
    save();
    this.#showPaper();
    this.#frame(2.3);
    await director.play(liftPrint(this.#actor, devices.paper));
    await ui.showDoc(doc);
    ui.refresh();
    ui.toast('toast.gotDoc', 'reward', { x: t(`inv.${doc}`) });
    learn();
    const remark = ({ mountainMap: 'printer.pixMap2', empPlan: 'printer.pixPlan', focusPlan: 'printer.pixFocus' } as const)[doc];
    await Promise.all([director.play(pocketPrint(this.#actor, devices.paper)), ui.say([say(remark, 'pix')])]);
    try {
      if (this.#step === 'print') {
        devices.keepTalking(PRINTER, true);
        await this.#print();
      }
    } finally {
      devices.keepTalking(PRINTER, false);
      this.#world.look();
    }
  }

  get #actor(): Actor {
    return this.#world.actor();
  }

  /** Miejsce na piersi Pixa, do którego lecą znalezione rzeczy. */
  readonly #chest = (): Vector3 => {
    const { walker } = this.#world.director.puppet;
    return new Vector3(walker.x, walker.y + 0.5 * GAME_SCALE.pix, walker.z);
  };

  #addSheets(): void {
    const { interactions, props, state, director, run } = this.#world;
    const { walker } = director.puppet;
    for (const [index, { position }] of props.sheets.entries()) {
      const id = `sheet ${String(index)}`;
      const distance = 0.85;
      interactions.add({
        id,
        kind: 'item',
        subject: { id, name: 'inv.paper' },
        x: position.x,
        y: position.y + 0.05,
        z: position.z,
        pickRadius: 0.6,
        reach: 1.1 * GAME_SCALE.pix,
        get approach() {
          const dx = walker.x - position.x;
          const dz = walker.z - position.z;
          const length = Math.max(0.01, Math.hypot(dx, dz));
          const share = Math.min(1, distance / length);
          return {
            x: position.x + dx * share,
            z: position.z + dz * share,
            yaw: Math.atan2(-dx, -dz),
          };
        },
        label: () => (state.sheetsTaken.includes(index) ? undefined : 'prompt.pickup'),
        perform: () => {
          run(() => this.#takeSheet(index, position));
        },
      });
    }
  }

  async #takeSheet(index: number, position: Vector3): Promise<void> {
    const { state, props, ui } = this.#world;
    await this.#touch(position.add(new Vector3(0, 0.05, 0)), () => {
      props.takeSheet(index);
    });
    state.sheetsTaken.push(index);
    ui.refresh();
    ui.toast('toast.got_paper', 'reward', { n: state.sheetsTaken.length });
  }

  /** Z blokiem danych w rękach Pix nie wyciąga dłoni, tylko od razu bierze rzecz. */
  async #touch(target: Vector3, onTouch: () => void): Promise<void> {
    const { state, director } = this.#world;
    if (!handsBusy(state)) {
      await director.play(touchPoint(director.puppet, target, onTouch));
    } else {
      onTouch();
    }
  }

  #addHeap(): void {
    const { interactions, state, run } = this.#world;
    const { x, y, z } = this.#heap;
    const { approach } = PLACES.heap;
    interactions.add({
      id: 'quest heap',
      kind: 'chest',
      subject: { id: 'quest heap', name: 'map.goal.heap' },
      x,
      y: y + 0.6,
      z,
      pickRadius: 1.3,
      reach: 1.5 * GAME_SCALE.pix,
      approach: { ...approach, yaw: Math.atan2(x - approach.x, z - approach.z) },
      label: () =>
        !state.heapSearched && !handsBusy(state)
          ? 'prompt.search'
          : undefined,
      perform: () => {
        run(() => this.#searchHeap());
      },
    });
  }

  async #searchHeap(): Promise<void> {
    const { state, props, ui, frame, director } = this.#world;
    const { walker } = director.puppet;
    const heap = this.#heap;
    frame({
      center: new Vector3((heap.x + walker.x) / 2, heap.y + 0.8, (heap.z + walker.z) / 2),
      size: SHOT.heap,
    });
    // Pix grzebie tuż przed sobą, bo do środka sterty nie sięgnie.
    const ahead = new Vector3(heap.x - walker.x, 0, heap.z - walker.z).normalize().scale(0.72);
    for (const [index, height] of DIG_HEIGHTS.entries()) {
      const side = (index - 1) * 0.22;
      await this.#touch(
        new Vector3(walker.x + ahead.x + side, walker.y + height, walker.z + ahead.z),
        () => undefined,
      );
    }
    await props.lootHeap(
      new Vector3(walker.x + ahead.x, walker.y + 0.7, walker.z + ahead.z),
      this.#chest,
    );
    state.heapSearched = true;
    state.bits += HEAP_BITS;
    state.batteries++;
    ui.refresh();
    ui.toast('toast.heap', 'reward', { n: HEAP_BITS });
    this.#world.learn();
    await ui.say([
      { speaker: 'pix', key: 'heap.pix1' },
      { speaker: 'pix', key: 'heap.pix2' },
    ]);
  }

  #addSuitcase(): void {
    const { interactions, props, state, run } = this.#world;
    const { x, y, z } = props.casePoint;
    interactions.add({
      id: 'suitcase',
      kind: 'chest',
      subject: { id: 'suitcase', name: 'name.case' },
      x,
      y,
      z,
      pickRadius: 0.75,
      reach: 1.2 * GAME_SCALE.pix,
      approach: caseApproach(),
      label: () => {
        if (state.caseEmptied || handsBusy(state)) {
          return undefined;
        }
        if (state.caseOpen) {
          return 'prompt.takeAll';
        }
        return state.heapSearched ? 'prompt.pendrive' : 'prompt.inspect';
      },
      perform: () => {
        run(() => {
          this.#world.frame({ center: props.casePoint, size: SHOT.suitcase });
          if (state.caseOpen) {
            return this.#emptyCase();
          }
          return state.heapSearched ? this.#openCase() : this.#lookAtCase();
        });
      },
    });
  }

  async #lookAtCase(): Promise<void> {
    const { state, ui } = this.#world;
    state.caseSeen = true;
    await ui.say([
      { speaker: 'system', key: 'case.locked' },
      { speaker: 'pix', key: 'case.pix' },
    ]);
  }

  async #openCase(): Promise<void> {
    const { state, props, ui, director } = this.#world;
    state.caseSeen = true;
    await this.#touch(props.portPoint, () => {
      props.plug(true);
    });
    await director.play(during(0.5));
    props.accept();
    await director.play(during(0.7));
    props.openCase();
    state.caseOpen = true;
    ui.refresh();
    await director.play(during(1.3));
    props.plug(false);
    await ui.say([{ speaker: 'pix', key: 'case.open' }]);
  }

  async #emptyCase(): Promise<void> {
    const { state, props, ui } = this.#world;
    await this.#touch(props.casePoint, () => undefined);
    await props.lootCase(this.#chest);
    state.caseEmptied = true;
    state.bits += CASE_BITS;
    state.batteries++;
    ui.refresh();
    ui.toast('toast.case', 'reward', { n: CASE_BITS });
    await ui.say([{ speaker: 'pix', key: 'case.ssd' }]);
  }
}
