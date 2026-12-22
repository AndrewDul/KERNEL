import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { Director } from '../animation/director.js';
import { during } from '../animation/script.js';
import { CASE_BITS, HEAP_BITS } from '../bits/bits.js';
import type { Shot } from '../cameraRig.js';
import type { Devices } from '../devices/devices.js';
import type { DeviceDesk } from '../devices/ledger.js';
import { GAME_SCALE } from '../gameScale.js';
import type { Interactions } from '../interactions.js';
import type { TextKey } from '../../i18n/index.js';
import { touchPoint } from './pixScripts.js';
import { PLACES } from './places.js';
import { caseApproach, type QuestProps } from './questProps.js';
import { questSpot } from './quests.js';
import { SHEET_COUNT, type StoryState } from './state.js';
import type { StoryUi } from './storyUi.js';

const PRINTER = 'NPC_PRINTER';
/** Numer wydruku w zapisie urządzeń. */
export const MAP_PRINT = 'quest-map';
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
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'>;
  /** Wykonuje jedną akcję naraz i zapisuje po niej grę. */
  run: (action: () => Promise<void>) => void;
  frame: (shot?: Shot) => void;
  floorAt: (x: number, z: number) => number;
  /** Dopisuje do dziennika to, co wynika z nowego stanu gry. */
  learn: () => void;
}

/** Misja drukarki: trzy kartki, mapa, sterta przy strażniku i walizka z dyskiem. */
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
  }

  /** Miejsce do zaznaczenia na mapach. Bez mapy z drukarki gra o nim nie wspomina. */
  get spot(): { x: number; y: number; z: number; name: TextKey } | undefined {
    switch (questSpot(this.#world.state)) {
      case 'heap': {
        const { x, y, z } = this.#heap;
        return { x, y, z, name: 'map.goal.heap' };
      }
      case 'suitcase': {
        const { x, z } = PLACES.suitcase;
        return { x, y: this.#world.floorAt(caseApproach().x, caseApproach().z), z, name: 'name.case' };
      }
      default:
        return undefined;
    }
  }

  /** Rozmowa z drukarką. Po komplecie kartek zaczyna drukować mapę. */
  async talk(): Promise<void> {
    const { state, ui, devices, desk, director } = this.#world;
    devices.keepTalking(PRINTER, true);
    try {
      if (state.hasMap) {
        await ui.say([{ speaker: 'printer', key: state.heapSearched ? 'printer.after' : 'printer.bye' }]);
        return;
      }
      if (!state.printerQuest) {
        await ui.say([
          { speaker: 'printer', key: 'printer.1' },
          { speaker: 'printer', key: 'printer.2' },
          { speaker: 'pix', key: 'printer.pix1' },
          { speaker: 'printer', key: 'printer.3' },
        ]);
        state.printerQuest = true;
        ui.toast('toast.sideQuest', 'quest');
        ui.refresh();
        this.#world.learn();
      }
      if (state.sheetsGiven) {
        // Zapis mógł przepaść między oddaniem kartek a wydrukiem.
        desk.feed(MAP_PRINT, devices.time);
        return;
      }
      const missing = SHEET_COUNT - state.sheetsTaken.length;
      if (missing > 0) {
        if (missing < SHEET_COUNT) {
          await ui.say([{ speaker: 'printer', key: 'printer.missing', values: { n: missing } }]);
        }
        return;
      }
      await ui.say([
        { speaker: 'pix', key: 'printer.pix2' },
        { speaker: 'printer', key: 'printer.thanks' },
      ]);
    } finally {
      devices.keepTalking(PRINTER, false);
    }
    state.sheetsGiven = true;
    ui.refresh();
    desk.feed(MAP_PRINT, devices.time);
    await director.play(during(2.5));
    await ui.say([{ speaker: 'printer', key: 'printer.map' }]);
  }

  /** Pix oderwał wydruk. */
  async receive(print: string): Promise<void> {
    const { state, ui } = this.#world;
    if (print !== MAP_PRINT || state.hasMap) {
      return;
    }
    state.hasMap = true;
    ui.refresh();
    ui.toast('toast.got_map', 'reward');
    this.#world.learn();
    await ui.say([{ speaker: 'pix', key: 'printer.pixMap' }]);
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
    if (state.carriedBlock === null) {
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
      // Bez mapy sterta jest zwykłym złomem i nic nie zdradza, że coś w niej jest.
      label: () =>
        state.hasMap && !state.heapSearched && state.carriedBlock === null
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
        if (state.caseEmptied || state.carriedBlock !== null) {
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
