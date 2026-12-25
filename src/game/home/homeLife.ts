import { Vector3, type Quaternion } from '@babylonjs/core/Maths/math.vector.js';
import type { Scene } from '@babylonjs/core/scene.js';
import type { TextKey } from '../../i18n/index.js';
import type { Director } from '../animation/director.js';
import { during, type Script } from '../animation/script.js';
import type { Shot } from '../cameraRig.js';
import type { InteractionKind, Interactions, Subject } from '../interactions.js';
import type { Obstacle, Vec2 } from '../movement.js';
import { handsBusy } from '../items/bag.js';
import { itemsIn } from '../items/store.js';
import type { Cat } from '../npc/cat.js';
import type { MolTask } from '../npc/mol.js';
import type { Population } from '../population.js';
import { createRandom } from '../random.js';
import { hasRoom } from '../story/quests.js';
import type { StoryState } from '../story/state.js';
import type { Choice, Line, StoryUi } from '../story/storyUi.js';
import { bedSpot, restInBed, type BedWish } from './bedScripts.js';
import { benchSpot, useBench, type BenchJob, type BenchSet } from './benchScripts.js';
import { frontSpot, touch } from './decorScripts.js';
import { EscapeLink, isCrossed, isSeated, type LinkState } from './escapeLink.js';
import type { Furniture } from './furniture.js';
import { flat, MOL_BODY, PIX_BODY, walkUp, type Actor, type Who } from './gestures.js';
import { NEST_APPROACH, nestOf } from './homeLayout.js';
import type { HomeRoom } from './homeRoom.js';
import {
  holdLever,
  molPanelSpot,
  pixPanelSpot,
  plugIn,
  plugPins,
  socketPins,
  type ModuleProp,
  type PanelSession,
} from './panelScripts.js';
import { Reservations } from './reservations.js';
import { SolderSmoke } from './smoke.js';
import {
  collectBook,
  createDoor,
  createDrawer,
  holdBook,
  inspectItem,
  moveOpenable,
  openableSpot,
  readBook,
  returnBook,
  takeBook,
  walkPast,
  type Openable,
  type Pickable,
} from './storageScripts.js';

/** Zdarzenia z domu Patcha dla dalszej fabuły. */
export type HomeEvent = 'escape_ready' | 'book_collected';

/** Identyfikator książki z dokumentacji paczki. */
export const BOOK_ID = 'kernel.c01.baudrillard';

type Spot = Vec2 & { yaw: number };

/** Części gry, z których korzystają meble. */
export interface HomeWorld {
  scene: Scene;
  room: HomeRoom;
  director: Director;
  interactions: Interactions;
  population: Population;
  state: StoryState;
  ui: StoryUi;
  /** Kość wtyczki Pixa i sprawdzenie, czy przewód sięga do punktu. */
  plug: () => { position: Vector3; rotation: Quaternion };
  canPlugReach: (point: Vector3) => boolean;
  /** Wykonuje jedną akcję naraz, razem z zapisem postępu. */
  run: (action: () => Promise<void>) => void;
  save: () => void;
  /** Moduł Przywróć, który Patch wkłada do szafy. */
  module: Pick<ModuleProp, 'place' | 'hide'>;
  /** Przejście z Kosza do następnego rozdziału. Po nim strona wczytuje się od nowa. */
  depart: () => Promise<void>;
  frame: (shot?: Shot) => void;
  /** Praca ze sprzętem z odzysku. Bez niej stół ma tylko ćwiczenia z narzędziami. */
  workshop?: () => Promise<void>;
  refreshPaths: (center: Vec2, radius: number) => void;
}

/** Jak kot zaczyna mieszkać w domu Patcha. */
export interface Welcome {
  /** Śpi już w legowisku, na przykład po wczytaniu zapisu. */
  isAsleep?: boolean;
  /** Pix właśnie go przyprowadził. */
  isNew?: boolean;
}

/** Obietnica, którą spełnia scenka. */
class Signal {
  isDone = false;
  readonly promise: Promise<void>;
  #resolve: () => void = () => undefined;

  constructor() {
    this.promise = new Promise((resolve) => {
      this.#resolve = resolve;
    });
  }

  readonly fire = (): void => {
    this.isDone = true;
    this.#resolve();
  };
}

const say = (key: TextKey): Line => ({ speaker: 'system', key });
const REACH = 2.4;
/** Z tej odległości przechodzień porusza liśćmi i trąca runo dywanu. */
const RUSTLE = 1.15;
const RUG_RADIUS = 1.35;
/** Najdłuższe czekanie na Patcha przy szafie, w sekundach. */
const MOL_PATIENCE = 26;
/** Najdłuższe czekanie, aż Patch puści dźwignię i odejdzie od szafy. */
const MOL_LEAVING = 14;
/** Jasność ekranu szafy, gdy nikt nie jest podłączony. */
const PANEL_IDLE = 0.22;
/** Przednie krawędzie mebli, za które Pix nie wchodzi. */
const FRONT: Readonly<Record<string, number>> = {
  sideboard: 0.5,
  bookcase: 0.45,
  wardrobe: 0.55,
  bench: 0.7,
  nightstand: 0.4,
};

/**
 * Nazwy na kafelkach. Drobiazgi należą do mebla, na którym stoją, a zegar z półki do komody
 * pod nią.
 */
const NAMES: Readonly<Record<string, TextKey>> = {
  bench: 'name.bench',
  sideboard: 'name.sideboard',
  bookcase: 'name.bookcase',
  wardrobe: 'name.wardrobe',
  nightstand: 'name.nightstand',
  bed: 'name.bed',
  panel: 'name.panel',
  crate: 'name.lantern',
  banner: 'name.banner',
};
const SHELF_OWNER: Readonly<Record<string, string>> = { shelf: 'sideboard' };

/** Lampy i radio, które Pix włącza i wyłącza. */
const SWITCHED = ['lamp', 'lantern', 'radio', 'bench'] as const;
type Switched = (typeof SWITCHED)[number];

interface PickableSpec {
  id: string;
  label: TextKey;
  /** Drzwi albo szuflada, które muszą być otwarte. */
  inside?: string;
  text: TextKey;
  height: number;
  isUpright?: boolean;
}

/** Przedmioty do obejrzenia i odłożenia. */
const PICKABLE: readonly PickableSpec[] = [
  { id: 'notebook', label: 'prompt.seeNotebook', text: 'home.notebook', height: 0.06 },
  { id: 'mug', label: 'prompt.seeMug', text: 'home.mug', height: 0.19, isUpright: true },
  {
    id: 'sideboard mug',
    label: 'prompt.seeMug',
    inside: 'sideboard DoorL',
    text: 'home.mug',
    height: 0.19,
    isUpright: true,
  },
  {
    id: 'wardrobe mug',
    label: 'prompt.seeMug',
    inside: 'wardrobe DoorL',
    text: 'home.mug',
    height: 0.19,
    isUpright: true,
  },
  { id: 'spare driver', label: 'prompt.seeDriver', inside: 'bench Drawer3', text: 'home.driver', height: 0.09 },
  { id: 'spare board', label: 'prompt.seeBoard', inside: 'bench Drawer6', text: 'home.board', height: 0.07 },
  { id: 'atlas', label: 'prompt.seeAtlas', inside: 'bookcase Drawer1', text: 'home.atlas', height: 0.06 },
  { id: 'diary', label: 'prompt.seeAtlas', inside: 'nightstand Drawer3', text: 'home.diary', height: 0.06 },
  { id: 'wardrobe log', label: 'prompt.seeLog', inside: 'wardrobe Drawer2', text: 'home.log', height: 0.06 },
];

/** Życie domu Patcha: co Pix robi z meblami, co Patch robi sam i kto z czego teraz korzysta. */
export class HomeLife {
  readonly link: EscapeLink;
  readonly reservations = new Reservations<Who>();
  /** Pix siedzi albo leży, więc zarys za meblami tylko by przeszkadzał. */
  isPixSeated = false;
  readonly #world: HomeWorld;
  readonly #openables = new Map<string, Openable>();
  readonly #bench: BenchSet;
  readonly #smoke: SolderSmoke;
  readonly #random = createRandom(173);
  readonly #listeners = new Map<HomeEvent, Set<() => void>>();
  readonly #actors: Obstacle[];
  readonly #onRug = new Set<number>();
  #swayIn = 0;
  #isLeverHeld = false;
  /** Czas do zgaśnięcia błysku po złym podłączeniu. */
  #errorLeft = 0;
  #panelTime = 0;
  /** Od 0 do 1: przejście się otwiera i szafa świeci coraz mocniej. */
  surge = 0;

  constructor(world: HomeWorld) {
    this.#world = world;
    const { room, population, director, scene } = world;
    this.#smoke = new SolderSmoke(scene);
    this.#bench = {
      bench: room.get('bench'),
      stool: room.get('stool'),
      iron: room.get('iron'),
      screwdriver: room.get('screwdriver'),
      screw: room.get('screw'),
      pcb: room.get('pcb'),
      isViceClosed: false,
      isLampLow: false,
    };
    const pix = director.puppet.walker;
    const mol = population.mol.stroller.walker;
    this.#actors = [
      { x: pix.x, z: pix.z, radius: PIX_BODY.doorRadius },
      { x: mol.x, z: mol.z, radius: MOL_BODY.doorRadius },
      ...population.cats.map(({ obstacle }) => ({ ...obstacle })),
    ];
    room.actors = this.#actors;
    this.link = new EscapeLink(
      (state) => {
        this.#showLink(state);
      },
      () => {
        world.ui.toast('panel.ready', 'reward');
        this.#emit('escape_ready');
      },
    );
    room.glow('panel', 'Signal').level = PANEL_IDLE;
    for (const id of SWITCHED) {
      this.#setLight(id, this.#isLit(id));
    }
    room.setPresent('special', !world.state.hasBook);
    // Kolejność akcji na kafelkach mebla: najpierw główna.
    this.#addStations();
    this.#addOpenables();
    this.#addPickables();
    this.#addDecor();
    population.mol.chooseTask = () => this.#chooseMolTask();
  }

  /** Dopisuje słuchacza zdarzenia. Zwraca funkcję, która go usuwa. */
  on(event: HomeEvent, listener: () => void): () => void {
    const listeners = this.#listeners.get(event) ?? new Set();
    this.#listeners.set(event, listeners.add(listener));
    return () => {
      listeners.delete(listener);
    };
  }

  openable(id: string): Openable {
    const item = this.#openables.get(id);
    if (item === undefined) {
      throw new Error(`W domu Patcha nie otwiera się ${id}.`);
    }
    return item;
  }

  /** Kot dostaje swoje legowisko. Z `isAsleep` już w nim śpi, a z `isNew` od razu tam idzie. */
  welcome(cat: Cat, { isAsleep = false, isNew = false }: Welcome): void {
    const piece = this.#world.room.get(nestOf(cat.id));
    cat.moveIn(
      {
        approach: flat(piece.at(0, 0, NEST_APPROACH)),
        yaw: piece.yaw,
        at: (x, y, z) => piece.at(x, y, z),
        compress: () => {
          piece.run('Compress');
        },
        recover: () => {
          piece.run('Recover');
        },
      },
      isAsleep,
    );
    if (isNew) {
      cat.goHome();
    }
  }

  /** Wywoływać po ruchu postaci i mebli, a przed rysowaniem. */
  update(dt: number): void {
    const { room, population, director, refreshPaths } = this.#world;
    const places: Vec2[] = [
      director.puppet.walker,
      population.mol.stroller.walker,
      ...population.cats.map(({ obstacle }) => obstacle),
    ];
    for (const [index, actor] of this.#actors.entries()) {
      const place = places[index];
      if (place !== undefined) {
        actor.x = place.x;
        actor.z = place.z;
      }
    }
    for (const piece of room.pieces) {
      if (piece.hasSettled) {
        piece.hasSettled = false;
        refreshPaths(piece.structure, piece.structure.radius + 1.5);
      }
    }
    this.link.update(dt, this.#isPlugged(), this.#isLeverHeld && this.#isLeverDown());
    this.#lightPanel(dt);
    this.#smoke.update(dt);
    this.#rustle(dt, places);
  }

  // Zdarzenia i światła

  #emit(event: HomeEvent): void {
    for (const listener of this.#listeners.get(event) ?? []) {
      listener();
    }
  }

  #isLit(id: Switched): boolean {
    return !this.#world.state.homeLightsOff.includes(id);
  }

  #setLight(id: Switched, isOn: boolean): void {
    const { room, state } = this.#world;
    room.glow(id).level = isOn ? 1 : 0;
    const others = state.homeLightsOff.filter((other) => other !== id);
    state.homeLightsOff = isOn ? others : [...others, id];
    if (id === 'lamp' || id === 'lantern') {
      room.get(id).run(isOn ? 'On' : 'Off');
    }
  }

  #toggle(id: Switched): void {
    this.#setLight(id, !this.#isLit(id));
  }

  #showLink(state: LinkState): void {
    const panel = this.#world.room.get('panel');
    if (state === 'starting') {
      this.#panelTime = 0;
      panel.run('Startup');
    } else if (state === 'off') {
      panel.run('Shutdown', { fade: 0.2 });
    }
  }

  /** Ekran i kontrolki szafy mają osobną jasność. */
  #lightPanel(dt: number): void {
    const { room } = this.#world;
    const screen = room.glow('panel', 'Signal');
    const dots = room.glow('panel');
    this.#panelTime += dt;
    if (this.#errorLeft > 0) {
      // Dwa błyski, jak w klipie Error.
      this.#errorLeft -= dt;
      const isFlash = Math.sin(this.#errorLeft * 4 * Math.PI) > 0;
      dots.level = isFlash ? 1.6 : 0.1;
      screen.level = isFlash ? 0.05 : PANEL_IDLE;
      return;
    }
    let wanted = PANEL_IDLE;
    let dotsWanted = 0.25;
    if (this.link.state === 'starting') {
      const flicker = 0.82 + 0.18 * Math.sin(this.#panelTime * 31);
      wanted = Math.min(1, this.#panelTime / 1.4) * flicker;
      dotsWanted = 0.6;
    } else if (this.link.state === 'ready') {
      wanted = 1 + Math.sin(this.#panelTime * 2.2) * 0.06;
      dotsWanted = 1;
    }
    if (this.surge > 0) {
      wanted = 1 + this.surge * (1.6 + 0.7 * Math.sin(this.#panelTime * 23));
      dotsWanted = wanted;
    }
    const follow = 1 - Math.exp(-(this.surge > 0 ? 20 : 7) * dt);
    screen.level += (wanted - screen.level) * follow;
    dots.level += (dotsWanted - dots.level) * follow;
  }

  /** Liście i runo dywanu reagują na tych, którzy obok przechodzą. */
  #rustle(dt: number, places: readonly Vec2[]): void {
    const { room } = this.#world;
    this.#swayIn -= dt;
    const plant = room.get('flowers').node.getAbsolutePosition();
    if (
      this.#swayIn <= 0 &&
      places.some(({ x, z }) => Math.hypot(plant.x - x, plant.z - z) < RUSTLE)
    ) {
      this.#swayIn = 5;
      room.get('flowers').run('Sway', { fade: 0.3, speed: 0.8 });
      room.get('ivy').run('Sway', { fade: 0.3, speed: 0.6 });
    }
    const rug = room.get('rug');
    const center = rug.node.getAbsolutePosition();
    for (const [index, { x, z }] of places.entries()) {
      if (Math.hypot(center.x - x, center.z - z) >= RUG_RADIUS) {
        this.#onRug.delete(index);
      } else if (!this.#onRug.has(index)) {
        this.#onRug.add(index);
        rug.run('Step');
      }
    }
  }

  // Stół warsztatowy dla odzysku sprzętu

  get benchSet(): BenchSet {
    return this.#bench;
  }

  get actor(): Actor {
    return this.#pix;
  }

  furniture(id: string): Furniture {
    return this.#world.room.get(id);
  }

  readonly smokeFrom = (from: Vector3 | undefined): void => {
    this.#smoke.source = from;
  };

  /** Zajmuje stół na czas pracy. Patch najpierw kończy to, co przy nim robi. */
  useStation(action: () => Promise<void>): Promise<void> {
    return this.#use('bench', action);
  }

  /** Chowa drobiazgi z maty, gdy leży na niej sprzęt, i oddaje je po pracy. */
  clearBench(isClear: boolean): void {
    const { room } = this.#world;
    room.setPresent('pcb', !isClear);
    room.setPresent('screw', !isClear);
  }

  // Wspólne części akcji

  get #pix(): Actor {
    return { who: 'pix', puppet: this.#world.director.puppet, body: PIX_BODY };
  }

  #play(script: Script): Promise<void> {
    return this.#world.director.play(script);
  }

  /** Rezerwuje mebel na czas akcji. Gdy korzysta z niego Patch, prosi go, żeby kończył. */
  async #use(id: string, action: () => Promise<void>): Promise<void> {
    if (this.reservations.userOf(id) === 'mol') {
      this.#world.population.mol.hurry();
    }
    if (!this.reservations.claim(id, 'pix')) {
      await this.#world.ui.say([say('home.busy')]);
      return;
    }
    try {
      await action();
    } finally {
      this.reservations.release(id, 'pix');
      this.isPixSeated = false;
    }
  }

  /** Mebel, do którego należy przedmiot, razem z nazwą na kafelek. */
  #subjectOf(id: string): Subject {
    const { parent } = this.#world.room.get(id).placement;
    if (parent !== undefined) {
      return this.#subjectOf(parent);
    }
    const owner = SHELF_OWNER[id] ?? id;
    const name = NAMES[owner];
    if (name === undefined) {
      throw new Error(`Mebel ${owner} nie ma nazwy na kafelek.`);
    }
    return { id: `home ${owner}`, name };
  }

  #add(item: {
    id: string;
    /** Mebel albo przedmiot, z którego położenia wynika nazwa na kafelku. */
    piece: string;
    kind: InteractionKind;
    place: () => Vector3;
    pickRadius: number;
    approach: () => Spot;
    label: () => TextKey | undefined;
    action: () => Promise<void>;
    /** Czy przycisk akcji pojawia się sam, gdy Pix stoi obok. */
    isSuggested?: () => boolean;
  }): void {
    const { interactions, state, run } = this.#world;
    const { id, piece, kind, place, pickRadius, approach, label, action } = item;
    const isSuggested = item.isSuggested ?? ((): boolean => true);
    interactions.add({
      id: `home ${id}`,
      kind,
      subject: this.#subjectOf(piece),
      get x() {
        return place().x;
      },
      get y() {
        return place().y;
      },
      get z() {
        return place().z;
      },
      pickRadius,
      get approach() {
        return approach();
      },
      get reach() {
        return isSuggested() ? REACH : 0;
      },
      // Z blokiem w rękach Pix nie ma czym sięgnąć.
      label: () => {
        if (!handsBusy(state)) {
          return label();
        }
        // Na stole można postawić to, co Pix niesie.
        return id === 'bench' && itemsIn(state.bin.store, 'hands').length > 0
          ? 'prompt.onBench'
          : undefined;
      },
      perform: () => {
        run(action);
      },
    });
  }

  // Drzwi, szuflady i przedmioty

  #addOpenables(): void {
    const { room } = this.#world;
    for (const id of ['sideboard', 'wardrobe']) {
      this.#addDoor(createDoor(room.get(id), 'DoorL', 1));
      this.#addDoor(createDoor(room.get(id), 'DoorR', -1));
    }
    for (const [id, count] of [
      ['bench', 6],
      ['bookcase', 2],
      ['nightstand', 3],
      ['wardrobe', 2],
    ] as const) {
      for (let number = 1; number <= count; number++) {
        this.#addDrawer(createDrawer(room.get(id), number), number);
      }
    }
    // Drzwi szafy połączeniowej otwierają się tylko razem z całym podłączaniem.
    const door = createDoor(room.get('panel'), 'DoorL', 1);
    this.#openables.set(door.id, door);
  }

  #addDoor(door: Openable): void {
    this.#openables.set(door.id, door);
    const side = door.part === 'DoorL' ? 'Left' : 'Right';
    const drawer = `${door.piece.id} Drawer${door.part === 'DoorL' ? '1' : '2'}`;
    this.#add({
      id: door.id,
      piece: door.piece.id,
      kind: 'door',
      place: () => door.piece.point(door.handle),
      pickRadius: 0.4,
      approach: () => openableSpot(door, this.#pix),
      label: () => {
        if (!door.isOpen) {
          return `prompt.doorOpen${side}`;
        }
        // Drzwi nie zamkną się na wysuniętej szufladzie.
        return this.#openables.get(drawer)?.isOpen === true ? undefined : `prompt.doorClose${side}`;
      },
      action: () => this.#move(door),
    });
  }

  #addDrawer(drawer: Openable, number: number): void {
    this.#openables.set(drawer.id, drawer);
    const { piece } = drawer;
    const { x } = piece.find(drawer.part).position;
    const side = Math.abs(x) < 0.1 ? '' : x < 0 ? 'Left' : 'Right';
    const door = piece.id === 'wardrobe' ? `wardrobe Door${number === 1 ? 'L' : 'R'}` : undefined;
    this.#add({
      id: drawer.id,
      piece: piece.id,
      kind: 'chest',
      place: () => piece.point(drawer.handle),
      pickRadius: 0.24,
      approach: () => openableSpot(drawer, this.#pix),
      label: () => {
        if (door !== undefined && !this.openable(door).isOpen) {
          return undefined;
        }
        return drawer.isOpen ? `prompt.drawerClose${side}` : `prompt.drawerOpen${side}`;
      },
      action: () => this.#move(drawer),
      isSuggested: () => this.#leadsColumn(drawer),
    });
  }

  /** Z kolumny szuflad przycisk akcji proponuje jedną: otwartą albo najwyższą. */
  #leadsColumn(drawer: Openable): boolean {
    const x = (item: Openable): number => item.piece.find(item.part).position.x;
    const column = [...this.#openables.values()].filter(
      (other) =>
        other.kind === 'drawer' &&
        other.piece === drawer.piece &&
        Math.abs(x(other) - x(drawer)) < 0.1,
    );
    return (column.find(({ isOpen }) => isOpen) ?? column.at(-1)) === drawer;
  }

  #move(item: Openable): Promise<void> {
    return this.#use(item.id, async () => {
      const result = { isMoved: true };
      await this.#play(
        moveOpenable(this.#pix, item, !item.isOpen, (isMoved) => {
          result.isMoved = isMoved;
        }),
      );
      if (!result.isMoved) {
        await this.#world.ui.say([say('home.blocked')]);
      }
    });
  }

  #addPickables(): void {
    const { room } = this.#world;
    for (const { id, label, inside, text, height, isUpright = false } of PICKABLE) {
      const piece = room.get(id);
      const item: Pickable = {
        piece,
        hold: isUpright
          ? new Vector3(0.12, 0.1, 0)
          : new Vector3(0.06, height * 0.7, 0.04),
        height,
        isUpright,
      };
      this.#add({
        id,
        piece: id,
        kind: 'item',
        place: () => piece.node.getAbsolutePosition(),
        pickRadius: 0.2,
        approach: () => this.#spotFor(piece),
        label: () =>
          inside === undefined || this.openable(inside).isOpen ? label : undefined,
        action: () => this.#use(id, () => this.#inspect(item, text)),
      });
    }
  }

  async #inspect(item: Pickable, text: TextKey): Promise<void> {
    const shown = new Signal();
    const read = new Signal();
    const pix = this.#pix;
    const spot = this.#spotFor(item.piece);
    const look = function* (): Script {
      shown.fire();
      while (!read.isDone) {
        yield;
      }
    };
    const scene = function* (): Script {
      yield* walkUp(pix, spot, spot.yaw);
      yield* inspectItem(pix, item, look);
    };
    const finished = this.#play(scene());
    await shown.promise;
    await this.#world.ui.say([say(text)]);
    read.fire();
    await finished;
  }

  /** Miejsce przed meblem, na którym albo w którym leży przedmiot. */
  #spotFor(piece: Furniture): Spot {
    const { room } = this.#world;
    const { parent, slot } = piece.placement;
    const owner = room.get(parent ?? piece.id);
    const toOwner = owner.node.getWorldMatrix().clone().invert();
    const local = Vector3.TransformCoordinates(piece.homePose().position, toOwner);
    const isInDrawer = slot?.startsWith('ItemSlot_D') === true;
    const front = Math.max(FRONT[owner.id] ?? 0.5, isInDrawer ? local.z + 0.35 : 0);
    return frontSpot(owner, local.x + 0.14, front + 0.36);
  }

  // Warsztat, łóżko, szafa połączeniowa i książki

  #addStations(): void {
    const { room, state } = this.#world;
    const bench = room.get('bench');
    this.#add({
      id: 'bench',
      piece: 'bench',
      kind: 'other',
      place: () => bench.at(0, 0.9, 0.4),
      pickRadius: 0.75,
      approach: () => benchSpot(this.#bench, 'pix'),
      label: () => (this.#world.workshop === undefined ? 'prompt.bench' : 'prompt.work'),
      action: () => this.#world.workshop?.() ?? this.practise(),
    });
    const bed = room.get('bed');
    this.#add({
      id: 'bed',
      piece: 'bed',
      kind: 'other',
      place: () => bed.at(-0.3, 0.6, 0.1),
      pickRadius: 1.1,
      approach: () => bedSpot(bed, 'pix'),
      label: () => 'prompt.bed',
      action: () => this.#use('bed', () => this.#restInBed()),
    });
    const panel = room.get('panel');
    this.#add({
      id: 'panel',
      piece: 'panel',
      kind: 'door',
      place: () => panel.at(0, 1.25, 0.6),
      pickRadius: 1,
      approach: () => openableSpot(this.openable('panel DoorL'), this.#pix),
      label: () => (state.escaped ? 'chapter.again' : 'prompt.panel'),
      action: () => this.#use('panel', () => this.#connectPanel()),
    });
    for (const id of ['special', 'read'] as const) {
      const piece = room.get(id);
      this.#add({
        id,
        piece: id,
        kind: 'item',
        place: () => piece.at(0.12, 0.18, 0),
        pickRadius: 0.26,
        approach: () => this.#bookSpot(piece),
        label: () => {
          if (id === 'read') {
            return 'prompt.read';
          }
          return state.hasBook ? undefined : 'prompt.book';
        },
        action: () => this.#use('bookcase', () => this.#useBook(id)),
      });
    }
  }

  #bookSpot(piece: Furniture): Spot {
    const [x] = piece.placement.position;
    return frontSpot(this.#world.room.get('bookcase'), x + 0.16, 0.9);
  }

  /** Dotychczasowa praca przy stole: lutowanie i wkręcanie na próbę, imadło i lampa. */
  practise(): Promise<void> {
    return this.#use('bench', () => this.#workAtBench());
  }

  async #workAtBench(): Promise<void> {
    const { ui, frame } = this.#world;
    const seated = new Signal();
    let done = new Signal();
    let job: BenchJob | undefined;
    let isCancelled = false;
    const finished = this.#play(
      useBench(this.#pix, this.#bench, {
        onSeated: seated.fire,
        next: () => {
          const next = job;
          job = undefined;
          return next;
        },
        onDone: () => {
          done.fire();
        },
        isCancelled: () => isCancelled,
        smoke: (from) => {
          this.#smoke.source = from;
        },
        switchLight: () => {
          this.#toggle('bench');
        },
      }),
    );
    frame({ center: this.#bench.bench.at(0, 1, 0.7), size: 4.4 });
    await seated.promise;
    this.isPixSeated = true;
    for (;;) {
      const pick = (await ui.ask(
        [say('bench.hint')],
        [
          { id: 'solder', key: 'bench.solder' },
          { id: 'screw', key: 'bench.screw' },
          { id: 'vice', key: this.#bench.isViceClosed ? 'bench.viceOpen' : 'bench.viceClose' },
          { id: 'lamp', key: 'bench.lamp' },
          { id: 'light', key: this.#isLit('bench') ? 'prompt.lampOff' : 'prompt.lampOn' },
          { id: 'leave', key: 'seat.stand' },
        ],
      )) as BenchJob;
      done = new Signal();
      isCancelled = false;
      job = pick;
      if (pick === 'leave') {
        break;
      }
      if (pick === 'solder' || pick === 'screw') {
        void done.promise.then(() => {
          ui.withdraw();
        });
        const answer = await ui.ask([say('bench.working')], [{ id: 'stop', key: 'home.stop' }]);
        isCancelled = answer === 'stop';
      }
      await done.promise;
    }
    this.isPixSeated = false;
    frame();
    await finished;
  }

  async #restInBed(): Promise<void> {
    const { ui, frame, room } = this.#world;
    const bed = room.get('bed');
    let reached = new Signal();
    let wish: BedWish | undefined;
    const arrive = (): void => {
      reached.fire();
    };
    const finished = this.#play(
      restInBed(this.#pix, bed, {
        onSeated: arrive,
        onLying: arrive,
        next: () => {
          const next = wish;
          wish = undefined;
          return next;
        },
      }),
    );
    frame({ center: bed.at(-0.4, 0.7, 0), size: 4.4 });
    let isLying = false;
    for (;;) {
      await reached.promise;
      this.isPixSeated = true;
      const choices: Choice[] = [
        isLying ? { id: 'sit', key: 'bed.sit' } : { id: 'lie', key: 'bed.lie' },
        { id: 'stand', key: 'seat.stand' },
      ];
      const pick = await ui.ask([say(isLying ? 'bed.lying' : 'bed.sitting')], choices);
      reached = new Signal();
      wish = pick === 'lie' || pick === 'sit' ? pick : 'stand';
      if (wish === 'stand') {
        break;
      }
      isLying = wish === 'lie';
    }
    frame();
    await finished;
  }

  async #useBook(id: 'special' | 'read'): Promise<void> {
    const { room, ui, state, frame, save } = this.#world;
    const isSpecial = id === 'special';
    const piece = room.get(id);
    const pix = this.#pix;
    const spot = this.#bookSpot(piece);
    let ready = new Signal();
    let wish: string | undefined;
    const take = (): string | undefined => {
      const next = wish;
      wish = undefined;
      return next;
    };
    // Zabranie to jeden krok: najpierw ekwipunek i zapis, potem puste miejsce na półce.
    const collect = (): boolean => {
      if (state.hasBook || !hasRoom(state)) {
        return false;
      }
      state.hasBook = true;
      piece.putBack();
      room.setPresent(id, false);
      save();
      this.#emit('book_collected');
      return true;
    };
    const scene = function* (): Script {
      yield* walkUp(pix, spot, spot.yaw);
      yield* takeBook(pix, piece);
      for (;;) {
        ready.fire();
        yield* holdBook(pix, piece, () => wish === undefined);
        const next = take();
        if (next === 'open') {
          yield* readBook(pix, piece, {
            onOpen: () => {
              ready.fire();
            },
            next: () => {
              const page = take();
              return page === 'flip' || page === 'close' ? page : undefined;
            },
            showPages: (isShown) => {
              room.showPages(id, isShown);
            },
          });
        } else if (next === 'collect') {
          yield* collectBook(pix, piece, collect);
          if (state.hasBook) {
            return;
          }
        } else {
          yield* returnBook(pix, piece, spot);
          return;
        }
      }
    };
    const finished = this.#play(scene());
    frame({ center: piece.at(0, 0.3, 0.5), size: 3.2 });
    for (;;) {
      await ready.promise;
      const pick = await ui.ask(
        [say(isSpecial ? 'book.special' : 'book.plain')],
        [
          { id: 'open', key: 'book.open' },
          ...(isSpecial ? [{ id: 'collect', key: 'book.take' } as const] : []),
          { id: 'back', key: 'book.back' },
        ],
      );
      ready = new Signal();
      wish = pick;
      if (pick === 'open') {
        await ready.promise;
        let page: string;
        do {
          page = await ui.ask(
            [say(isSpecial ? 'book.inside' : 'book.plainInside')],
            [
              { id: 'flip', key: 'book.flip' },
              { id: 'close', key: 'book.close' },
            ],
          );
          if (page === 'close') {
            ready = new Signal();
          }
          wish = page;
        } while (page === 'flip');
      } else if (pick === 'collect') {
        if (!hasRoom(state)) {
          ui.toast('home.full');
        }
        await Promise.race([finished, ready.promise]);
        if (state.hasBook) {
          ui.refresh();
          ui.toast('toast.got_book', 'reward');
          break;
        }
      } else {
        break;
      }
    }
    frame();
    await finished;
  }

  // Szafa połączeniowa

  #isPlugged(): boolean {
    const panel = this.#world.room.get('panel');
    return isSeated(plugPins(this.#world.plug(), PIX_BODY.size), socketPins(panel));
  }

  #isLeverDown(): boolean {
    const turn = this.#world.room.get('panel').find('Lever').rotationQuaternion;
    return turn !== null && 2 * Math.atan2(Math.abs(turn.x), Math.abs(turn.w)) > 0.9;
  }

  async #connectPanel(): Promise<void> {
    const { room, ui, population, state, frame, plug, canPlugReach } = this.#world;
    const panel = room.get('panel');
    const door = this.openable('panel DoorL');
    const { mol } = population;
    const pix = this.#pix;
    const plugged = new Signal();
    const unplugged = new Signal();
    /** Pix, moduł i dźwignia są na miejscu, więc przejście się otwiera. */
    const opened = new Signal();
    const flags = {
      isEnding: false,
      isOpened: false,
      isRefused: false,
      isFar: false,
      isInserted: false,
      mol: 'away' as 'away' | 'coming' | 'there' | 'gone',
    };
    const session: PanelSession = {
      plug,
      canReach: canPlugReach,
      isPlugged: () => this.#isPlugged(),
      isCrossed: () => isCrossed(plugPins(plug(), PIX_BODY.size), socketPins(panel)),
      isEnding: () => flags.isEnding,
      setLever: (isHeld) => {
        this.#isLeverHeld = isHeld;
      },
      onReject: () => {
        flags.isRefused = true;
        this.#errorLeft = 1.5;
        ui.toast('panel.wrong');
      },
      onPlugged: plugged.fire,
      onOutOfReach: () => {
        flags.isFar = true;
      },
    };
    // Moduł ma tylko Patch, któremu Pix już go oddał. Bez modułu szafa działa jak dotąd.
    const module: ModuleProp | undefined = state.returned
      ? {
          ...this.#world.module,
          onInserted: () => {
            flags.isInserted = true;
            this.#panelTime = 0;
            ui.toast('panel.module');
          },
        }
      : undefined;
    const stopListening = this.on('escape_ready', () => {
      if (flags.isInserted) {
        opened.fire();
        ui.withdraw();
      }
    });
    const task: MolTask = {
      id: 'panel',
      spot: molPanelSpot(panel),
      retries: 24,
      play: (actor) => {
        flags.mol = 'there';
        return holdLever(actor, panel, session, module);
      },
      onEnd: () => {
        flags.mol = 'gone';
        this.#isLeverHeld = false;
        module?.hide();
      },
    };
    // Patch najpierw kończy to, co robi, więc wołanie powtarza się aż do skutku.
    const call = (): void => {
      if (flags.mol === 'away' && !flags.isEnding && mol.send(task)) {
        flags.mol = 'coming';
      }
    };
    const isFirstTry = !state.knowsPanel;
    const scene = function* (): Script {
      yield* moveOpenable(pix, door, true, (result) => {
        flags.isOpened = result;
      });
      if (flags.isOpened) {
        const place = pixPanelSpot(panel);
        yield* walkPast(pix, door, place, place.yaw);
        yield* plugIn(pix, panel, session, isFirstTry);
      }
      flags.isEnding = true;
      unplugged.fire();
      mol.cancel(task);
      // Skrzydło czeka, aż Patch odejdzie od dźwigni.
      let waited = 0;
      while (flags.mol === 'there' && waited < MOL_LEAVING) {
        waited += yield;
      }
      yield* during(0.6);
      if (door.isOpen) {
        yield* moveOpenable(pix, door, false);
      }
    };
    call();
    const calling = window.setInterval(call, 500);
    frame({ center: panel.at(0, 1, 1.2), size: 5 });
    try {
      const finished = this.#play(scene());
      await Promise.race([plugged.promise, unplugged.promise]);
      if (plugged.isDone) {
        state.knowsPanel = true;
        const patience = window.setTimeout(() => {
          if (flags.mol !== 'there') {
            ui.withdraw();
          }
        }, MOL_PATIENCE * 1000);
        await ui.ask([say('panel.hint')], [{ id: 'stop', key: 'panel.unplug' }]);
        window.clearTimeout(patience);
        if (opened.isDone) {
          await this.#world.depart();
          return;
        }
        const isAlone = flags.mol !== 'there';
        flags.isEnding = true;
        await finished;
        if (isAlone) {
          await ui.say([say('panel.noMol')]);
        }
        return;
      }
      await finished;
      if (flags.isFar) {
        await ui.say([say('panel.far')]);
      } else if (!flags.isOpened) {
        await ui.say([say('home.blocked')]);
      } else if (flags.isRefused) {
        await ui.say([say('panel.wrong')]);
      }
    } finally {
      flags.isEnding = true;
      window.clearInterval(calling);
      stopListening();
      mol.cancel(task);
      frame();
    }
  }

  // Lampy, radio, rośliny i ozdoby

  #addDecor(): void {
    const { room, ui } = this.#world;
    /** Miejsce przed meblem, na którym stoi ozdoba, przesunięte w bok o `side`. */
    const before = (id: string, side: number, z: number): (() => Spot) => {
      const piece = room.get(id);
      const { parent, position } = piece.placement;
      return parent === undefined
        ? () => frontSpot(piece, side, z)
        : () => frontSpot(room.get(parent), position[0] + side, z);
    };
    const addSwitch = (
      id: Switched,
      node: () => Vector3,
      spot: () => Spot,
      on: TextKey,
      off: TextKey,
    ): void => {
      this.#add({
        id: `${id} switch`,
        piece: id,
        kind: 'other',
        place: node,
        pickRadius: 0.3,
        approach: spot,
        label: () => (this.#isLit(id) ? off : on),
        action: () =>
          this.#use(`${id} switch`, () =>
            this.#play(
              touch(this.#pix, spot(), node, () => {
                this.#toggle(id);
              }),
            ),
          ),
      });
    };
    const switchOf = (id: string) => (): Vector3 => room.get(id).point('Switch');
    addSwitch(
      'lamp',
      switchOf('lamp'),
      before('lamp', 0.12, 0.76),
      'prompt.lampOn',
      'prompt.lampOff',
    );
    addSwitch(
      'lantern',
      switchOf('lantern'),
      before('lantern', 0.15, 0.72),
      'prompt.lampOn',
      'prompt.lampOff',
    );
    const radio = room.get('radio');
    addSwitch(
      'radio',
      () => radio.at(0.1, 0.19, 0.16),
      before('radio', 0.16, 0.8),
      'prompt.radioOn',
      'prompt.radioOff',
    );

    const flowers = room.get('flowers');
    const leaf = (): Vector3 => flowers.at(0.05, 0.2, 0.2);
    const spot = before('flowers', 0.16, 0.8);
    this.#add({
      id: 'flowers',
      piece: 'flowers',
      kind: 'other',
      place: leaf,
      pickRadius: 0.35,
      approach: spot,
      label: () => 'prompt.touchFlowers',
      action: () =>
        this.#use('flowers', async () => {
          const rustle = (): void => {
            flowers.run('Sway', { fade: 0.1 });
          };
          await this.#play(touch(this.#pix, spot(), leaf, rustle, 0.7));
          await ui.say([say('home.flowers')]);
        }),
    });
    const sideboard = room.get('sideboard');
    for (const { id, y, owner, z, label, text } of [
      {
        id: 'clock',
        y: 0.2,
        owner: sideboard,
        z: 1.25,
        label: 'prompt.seeClock',
        text: 'home.clock',
      },
      {
        id: 'banner',
        y: 0.6,
        owner: room.get('banner'),
        z: 1.5,
        label: 'prompt.inspect',
        text: 'home.banner',
      },
    ] as const) {
      const piece = room.get(id);
      this.#add({
        id,
        piece: id,
        kind: 'other',
        place: () => piece.at(0, y, 0),
        pickRadius: 0.32,
        approach: () => frontSpot(owner, 0, z),
        label: () => label,
        action: () => ui.say([say(text)]),
      });
    }
  }

  // Własne zajęcia Patcha

  #isBenchTaken(): boolean {
    return Object.values(this.#world.state.bin.store.all).some(({ at }) => at.in === 'bench');
  }

  #claimForMol(id: string): boolean {
    return (
      this.reservations.userOf(id) === undefined && this.reservations.claim(id, 'mol')
    );
  }

  /** Patch co jakiś czas sam pracuje przy warsztacie, odpoczywa albo czyta. */
  #chooseMolTask(): MolTask | undefined {
    const roll = this.#random();
    // Na stole może leżeć rozebrany sprzęt Pixa. Patch go wtedy nie rusza.
    if (roll < 0.45 && !this.#isBenchTaken() && this.#claimForMol('bench')) {
      return this.#molAtBench();
    }
    if (roll < 0.8 && this.#claimForMol('bed')) {
      return this.#molInBed();
    }
    return this.#claimForMol('bookcase') ? this.#molReading() : undefined;
  }

  #molAtBench(): MolTask {
    const { mol } = this.#world.population;
    const { bench } = this.#bench;
    const jobs: BenchJob[] = this.#random() < 0.5 ? ['screw', 'solder'] : ['solder', 'vice'];
    let readyAt = 0;
    return {
      id: 'bench',
      spot: benchSpot(this.#bench, 'mol'),
      talkSpot: flat(bench.at(1.3, 0, 2)),
      retries: 3,
      play: (actor) =>
        useBench(actor, this.#bench, {
          onSeated: () => {
            readyAt = performance.now() + 1500;
          },
          next: () => {
            if (mol.isWanted) {
              return 'leave';
            }
            if (mol.hasPartner || performance.now() < readyAt) {
              return undefined;
            }
            return jobs.shift() ?? 'leave';
          },
          onDone: () => {
            readyAt = performance.now() + 3000;
          },
          isCancelled: () => mol.isWanted || mol.hasPartner,
          smoke: (from) => {
            this.#smoke.source = from;
          },
          switchLight: () => undefined,
        }),
      onEnd: () => {
        this.reservations.release('bench', 'mol');
      },
    };
  }

  #molInBed(): MolTask {
    const { mol } = this.#world.population;
    const bed = this.#world.room.get('bed');
    const lieFor = 24 + this.#random() * 22;
    let started = 0;
    let isLying = false;
    return {
      id: 'bed',
      spot: bedSpot(bed, 'mol'),
      talkSpot: flat(bed.at(-1.9, 0, 0.5)),
      retries: 3,
      play: (actor) =>
        restInBed(actor, bed, {
          onSeated: () => {
            started = performance.now();
          },
          onLying: () => {
            started = performance.now();
            isLying = true;
          },
          next: () => {
            if (mol.isWanted) {
              return 'stand';
            }
            if (mol.hasPartner) {
              return undefined;
            }
            const rested = (performance.now() - started) / 1000;
            if (!isLying) {
              return rested > 3 ? 'lie' : undefined;
            }
            return rested > lieFor ? 'stand' : undefined;
          },
        }),
      onEnd: () => {
        this.reservations.release('bed', 'mol');
      },
    };
  }

  #molReading(): MolTask {
    const { room, population } = this.#world;
    const { mol } = population;
    const piece = room.get('read');
    // Trasa kończy się dalej od regału, a do półki Patch dochodzi już w samej scence.
    const at = (z: number): Spot =>
      frontSpot(room.get('bookcase'), piece.placement.position[0] + 0.2, z);
    const spot = at(1.2);
    let flips = 0;
    let readyAt = 0;
    const wait = (): void => {
      readyAt = performance.now() + 3200;
    };
    return {
      id: 'bookcase',
      spot: at(1.45),
      retries: 3,
      play: function* (actor): Script {
        yield* walkUp(actor, spot, spot.yaw);
        yield* takeBook(actor, piece);
        yield* readBook(actor, piece, {
          onOpen: wait,
          next: () => {
            if (mol.isWanted || mol.hasPartner || flips >= 4) {
              return 'close';
            }
            if (performance.now() < readyAt) {
              return undefined;
            }
            wait();
            flips++;
            return 'flip';
          },
          showPages: (isShown) => {
            room.showPages('read', isShown);
          },
        });
        yield* returnBook(actor, piece, spot);
      },
      onEnd: () => {
        this.reservations.release('bookcase', 'mol');
      },
    };
  }
}
