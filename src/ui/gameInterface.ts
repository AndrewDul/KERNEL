import type { WorldId } from '../game/chapter.js';
import type { AfterDeath } from '../game/health.js';
import type { FrameLimit, ProfileName, Resolution } from '../game/quality.js';
import { quests, type QuestId } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import type { Choice, Line, StoryUi, ToastTone } from '../game/story/storyUi.js';
import type { TextKey, TextValues } from '../i18n/index.js';
import type { PixActivity } from './avatarClips.js';
import { DeathWindow } from './deathWindow.js';
import { DocPanel } from './docPanel.js';
import { CardPanel } from './cardPanel.js';
import { ScanPanel } from './scanPanel.js';
import type { DocId } from '../game/story/arc.js';
import { Dialog } from './dialog.js';
import { create } from './dom.js';
import { GamePanels, type Panel } from './gamePanels.js';
import type { TileView } from '../game/tiles.js';
import { NO_ACTIONS, type BagActions } from './inventoryView.js';
import type { FreeArea } from '../game/framing.js';
import { WorkPanel, type WorkActions, type WorkView } from './workPanel.js';
import { ArcadePanel } from './arcadePanel.js';
import type { Pad } from '../game/arcade/pad.js';
import { StagePad, VillagePanel, type PadActions, type PanelActions, type PanelView } from './villagePanel.js';
import { Hud, type AlertState, type GoalMark, type ToolState } from './hud.js';
import { LockPanel } from './lockPanel.js';
import { Menu } from './menu.js';
import type { MapPlaces, MapPoint, MapState } from './map/mapState.js';
import { REACHED, Waypoint } from './map/waypoint.js';
import { Minimap } from './map/minimap.js';
import { MAP_SHEETS } from './map/projection.js';
import type { MotionSetting } from './motion.js';
import type { StageView } from './stage/uiStage.js';

const ARROW_KEY = 'kernel-3d-arrow';

export interface InterfaceActions {
  toggleRun: () => void;
  dash: () => void;
  useBattery: () => void;
  useEmp: () => void;
  switchEmp: () => void;
  toggleOwl: () => void;
  resetCamera: () => void;
  save: () => void;
  newGame: () => void;
  /** Uruchamia grę z zapisu. */
  continueGame: () => void;
  setQuality: (name: ProfileName) => void;
  setDynamic: (isOn: boolean) => void;
  setResolution: (resolution: Resolution) => void;
  setFrameLimit: (limit: FrameLimit) => void;
}

/** Pełnoekranowy widok, który zasłania świat, i napisy z projektorami. */
export interface Screen {
  view: StageView;
  holograms: HTMLElement[];
}

export interface InterfaceOptions {
  /** Rozdział, z którego pochodzi mapa. */
  world: WorldId;
  quality: ProfileName;
  frameLimit: () => FrameLimit;
  hasProgress: boolean;
  motion: MotionSetting;
  /** Otwarto, zmieniono albo zamknięto (undefined) pełnoekranowy widok. */
  onScreen: (screen: Screen | undefined) => void;
}

/** Cały interfejs gry nad płótnem i jego skróty klawiszowe. */
export class GameInterface implements StoryUi {
  readonly menu: Menu;
  readonly #root: HTMLElement;
  #isLeaving = false;
  readonly #state: StoryState;
  readonly #hud: Hud;
  readonly #dialog = new Dialog();
  readonly #lock = new LockPanel();
  readonly #death = new DeathWindow();
  readonly #work = new WorkPanel();
  readonly #arcade = new ArcadePanel();
  readonly #doc = new DocPanel();
  /** Raport skanera w gabinecie. Prowadzi go scena przy fotelu. */
  readonly scan = new ScanPanel();
  readonly card = new CardPanel();
  /** Rozdział 2: listy z hologramem i warstwa minigier. */
  readonly #village = new VillagePanel();
  readonly pad = new StagePad();
  readonly #panels: GamePanels;
  readonly #minimap: Minimap;
  readonly #hit = create('div', 'hit-flash');
  readonly #blackout = create('div', 'blackout');
  readonly #onScreen: InterfaceOptions['onScreen'];
  #isArrowOn = loadArrow();
  /** Śledzona misja poboczna. Główną prowadzi strzałka celu. */
  #sideQuest: QuestId | undefined;
  #hasStarted = false;
  #map: MapState | undefined;
  readonly #waypoint: Waypoint;
  /** Czynności plecaka podłącza świat, bo tylko on wie, gdzie stoi Pix. */
  bag: BagActions = NO_ACTIONS;
  /** Uzupełniane po uruchomieniu silnika. */
  actions: InterfaceActions | undefined;

  constructor(root: HTMLElement, state: StoryState, options: InterfaceOptions) {
    this.#root = root;
    this.#state = state;
    this.#onScreen = options.onScreen;
    const sheet = MAP_SHEETS[options.world];
    this.#waypoint = new Waypoint(options.world);
    const onChange = (): void => {
      this.#updateScreen();
    };
    const openMenu = (): void => {
      this.openMenu();
    };
    this.#panels = new GamePanels(sheet, state, {
      leave: () => {
        this.#panels.close();
      },
      openMenu,
      bag: {
        context: () => this.bag.context(),
        perform: (action, entry) => {
          this.bag.perform(action, entry);
        },
      },
      onChange,
      mapState: () => this.#map,
      setWaypoint: (point) => {
        this.#waypoint.point = point;
        this.#map = this.#map && { ...this.#map, waypoint: point };
      },
      isTracked: (quest) => this.#isTracked(quest),
      toggle: (quest) => {
        this.#toggleTracking(quest);
      },
    });
    this.#hud = new Hud(state, {
      toggleRun: () => this.actions?.toggleRun(),
      dash: () => this.actions?.dash(),
      useBattery: () => this.actions?.useBattery(),
      useEmp: () => this.actions?.useEmp(),
      switchEmp: () => this.actions?.switchEmp(),
      toggleOwl: () => this.actions?.toggleOwl(),
      resetCamera: () => this.actions?.resetCamera(),
      openInventory: () => {
        this.#panels.open('inventory');
      },
      openMissions: () => {
        this.#panels.open('quests');
      },
      openMenu,
    });
    this.menu = new Menu(
      {
        play: () => {
          if (this.#hasStarted) {
            this.play();
          } else {
            this.actions?.continueGame();
          }
        },
        newGame: () => {
          this.#waypoint.point = undefined;
          this.actions?.newGame();
        },
        setQuality: (name) => this.actions?.setQuality(name),
        setDynamic: (isOn) => this.actions?.setDynamic(isOn),
        setResolution: (resolution) => this.actions?.setResolution(resolution),
        setFrameLimit: (limit) => this.actions?.setFrameLimit(limit),
        setArrow: (isOn) => {
          this.#sideQuest = isOn ? undefined : this.#sideQuest;
          this.#setArrow(isOn);
        },
        onChange,
      },
      {
        quality: options.quality,
        frameLimit: options.frameLimit,
        motion: options.motion,
        isArrowOn: () => this.#isArrowOn,
        isPaused: () => this.#hasStarted,
        canContinue: () => this.#hasStarted || options.hasProgress,
      },
    );
    this.#minimap = new Minimap(sheet, options.quality === 'eco' || options.quality === 'balanced', () => {
      this.#panels.open('map');
    });
    this.#hud.element.append(this.#minimap.element);
    this.#hud.isCovered = (x, y) => this.#minimap.covers(x, y);
    this.#updateTracking();
    this.#hud.element.hidden = true;
    root.append(
      this.#blackout,
      this.#hit,
      this.#hud.element,
      this.#work.element,
      this.#arcade.element,
      this.scan.element,
      this.card.element,
      this.pad.element,
      this.#village.element,
      this.#dialog.element,
      this.#doc.element,
      this.#lock.element,
      this.#death.element,
      this.#panels.element,
      this.menu.element,
    );
    window.addEventListener('keydown', (event) => {
      if (!event.repeat && !event.metaKey && !event.altKey && this.#handleKey(event.code)) {
        event.preventDefault();
      }
    });
  }

  /** Gracz steruje Pixem: żadne okno ani menu nie zasłania gry. */
  get isPlaying(): boolean {
    const isCovered = [
      this.menu,
      this.#panels,
      this.#lock,
      this.#dialog,
      this.#death,
      this.#work,
      this.#arcade,
      this.scan,
      this.card,
      this.#village,
      this.pad,
      this.#doc,
    ].some(
      ({ isOpen }) => isOpen,
    );
    return this.#hasStarted && !isCovered;
  }

  /** Gra się rozpoczęła. Przed startem, w menu głównym, postęp się nie zapisuje. */
  get hasStarted(): boolean {
    return this.#hasStarted;
  }

  play(): void {
    this.menu.close();
    if (!this.#hasStarted) {
      this.#hasStarted = true;
      this.#hud.element.hidden = false;
      this.#hud.showHelp();
    }
  }

  /** Wstrzymuje grę i otwiera menu główne. Postęp zapisuje się od razu. */
  openMenu(): void {
    this.actions?.save();
    this.menu.open();
    this.#panels.close();
  }

  say(lines: readonly Line[]): Promise<void> {
    return this.#dialog.say(lines);
  }

  ask(lines: readonly Line[], choices: readonly Choice[]): Promise<string> {
    return this.#dialog.ask(lines, choices);
  }

  useBattery(): void {
    this.actions?.useBattery();
  }

  /** Pokazuje wydruk w powiększeniu i czeka, aż gracz go odłoży. */
  showDoc(doc: DocId): Promise<void> {
    return this.#doc.show(doc);
  }

  openStash(): void {
    this.#panels.openStash();
  }

  openBag(): void {
    this.#panels.open('inventory');
  }

  /** Zamyka pełnoekranowe panele, na przykład gdy rzecz z plecaka trafia na stół. */
  closePanels(): void {
    this.#panels.close();
  }

  showWork(view: WorkView, actions: WorkActions): void {
    this.#root.classList.add('working');
    this.#work.show(view, actions);
  }

  hideWork(): void {
    this.#root.classList.remove('working');
    this.#work.hide();
  }

  showArcade(pad: Pad, actions: { back: () => void; pause: () => void }): void {
    this.#root.classList.add('arcade-on');
    this.#arcade.show(pad, actions);
  }

  hideArcade(): void {
    this.#root.classList.remove('arcade-on');
    this.#arcade.hide();
  }

  arcadeArea(): FreeArea {
    return this.#arcade.area;
  }

  workArea(): FreeArea {
    return this.#work.area;
  }

  showPanel(view: PanelView, actions: PanelActions): void {
    this.#root.classList.add('on-panel');
    this.#village.show(view, actions);
  }

  hidePanel(): void {
    this.#root.classList.remove('on-panel');
    this.#village.hide();
  }

  /** Podczas scenki we wsi zwykły HUD znika, tak samo jak przy panelu. */
  setStage(isOn: boolean): void {
    this.#root.classList.toggle('on-stage', isOn);
  }

  panelArea(): FreeArea {
    return this.#village.area;
  }

  openPad(actions: PadActions): void {
    this.#root.classList.add('on-pad');
    this.pad.open(actions);
  }

  closePad(): void {
    this.#root.classList.remove('on-pad');
    this.pad.close();
  }

  markWork(at: { x: number; y: number } | undefined, text?: string): void {
    this.#work.mark(at, text);
  }

  chooseWork(row: string): void {
    this.#work.choose(row);
  }

  withdraw(): void {
    this.#dialog.withdraw();
  }

  toast(key: TextKey, tone: ToastTone = 'info', values?: TextValues): void {
    this.#hud.toast(key, tone, values);
  }

  unlock(code: number, onWrong: () => void): Promise<boolean> {
    return this.#lock.unlock(code, onWrong);
  }

  refresh(): void {
    this.#hud.refresh();
    this.#panels.refresh();
    this.#updateTracking();
  }

  setLife(life: number): void {
    this.#hud.setLife(life);
  }

  showHit(): void {
    this.#hit.classList.remove('on');
    // Odczyt rozmiaru każe przeglądarce zacząć animację od nowa przy każdym trafieniu.
    this.#hit.getBoundingClientRect();
    this.#hit.classList.add('on');
  }

  /** Przejście do następnego rozdziału: interfejs znika i nie da się go już otworzyć. */
  leave(): void {
    this.#isLeaving = true;
    this.#root.classList.add('is-leaving');
  }

  setBlackout(isOn: boolean): void {
    this.#blackout.classList.toggle('on', isOn);
  }

  askAfterDeath(): Promise<AfterDeath> {
    this.#panels.close();
    return this.#death.ask();
  }

  setRunning(isOn: boolean): void {
    this.#hud.setRunning(isOn);
  }

  setActivity(activity: PixActivity, elapsed: number): void {
    this.#hud.setActivity(activity, elapsed);
  }

  setDashWait(seconds: number): void {
    this.#hud.setDashWait(seconds);
  }

  setTiles(tiles: TileView): void {
    this.#hud.setTiles(tiles);
  }

  setGoal(goal: GoalMark | undefined, spots: Readonly<Partial<Record<QuestId, GoalMark>>>): void {
    this.#hud.setGoal(this.#sideQuest === undefined ? goal : spots[this.#sideQuest]);
  }

  setTools(tools: ToolState): void {
    this.#hud.setTools(tools);
  }

  setAlert(state: AlertState): void {
    this.#hud.setAlert(state);
  }

  setPlaces(places: MapPlaces): void {
    this.#panels.places = places;
  }

  /** Strzałka do znacznika. Gdy Pix do niego dojdzie, znacznik znika. */
  showWaypoint(mark: ((point: MapPoint) => GoalMark) | undefined): void {
    const { point } = this.#waypoint;
    const shown = point === undefined ? undefined : mark?.(point);
    if (shown !== undefined && shown.metres < REACHED) {
      this.#waypoint.point = undefined;
      this.toast('map.reached');
    }
    this.#hud.setWaypoint(shown);
  }

  setMap(now: MapState): void {
    const state = { ...now, waypoint: this.#waypoint.point };
    this.#map = state;
    if (this.#hasStarted) {
      this.#minimap.update(state);
    }
  }

  #updateScreen(): void {
    const { panel } = this.#panels;
    let screen: Screen | undefined;
    if (this.menu.isOpen) {
      const { holograms } = this.menu;
      screen = { view: holograms.length > 0 ? 'menu' : 'plain', holograms };
    } else if (panel !== undefined) {
      const view = panel === 'inventory' || panel === 'quests' ? panel : 'plain';
      screen = { view, holograms: this.#panels.holograms };
    }
    this.#root.classList.toggle('covered', screen !== undefined);
    this.#onScreen(screen);
  }

  #isTracked(quest: QuestId): boolean {
    return quest === 'escape'
      ? this.#isArrowOn && this.#sideQuest === undefined
      : this.#sideQuest === quest;
  }

  /** Śledzenie głównej misji włącza strzałkę celu, a pobocznej zmienia cel na górze ekranu. */
  #toggleTracking(quest: QuestId): void {
    const isTracked = this.#isTracked(quest);
    if (quest === 'escape') {
      this.#sideQuest = undefined;
      this.#setArrow(!isTracked);
    } else {
      this.#sideQuest = isTracked ? undefined : quest;
      this.#updateTracking();
    }
  }

  #setArrow(isOn: boolean): void {
    this.#isArrowOn = isOn;
    saveArrow(isOn);
    this.#updateTracking();
  }

  #updateTracking(): void {
    const side = quests(this.#state).find(({ id }) => id === this.#sideQuest);
    const task = side?.tasks.find(({ isDone }) => !isDone);
    if (side?.isDone !== false || task === undefined) {
      this.#sideQuest = undefined;
    }
    this.#hud.isArrowOn = this.#isArrowOn || this.#sideQuest !== undefined;
    this.#minimap.isGoalOn = this.#isTracked('escape');
    this.#hud.sideTask = this.#sideQuest === undefined ? undefined : task;
  }

  #togglePanel(panel: Panel): void {
    if (this.#panels.panel === panel) {
      this.#panels.close();
    } else {
      this.#panels.open(panel);
    }
  }

  /** Zwraca true, gdy klawisz coś zrobił w interfejsie. */
  #handleKey(code: string): boolean {
    if (this.#isLeaving) {
      return true;
    }
    // Automat ma własne klawisze i sam oddaje sterowanie po wyjściu.
    if (this.#arcade.isOpen) {
      return false;
    }
    if (code === 'Escape') {
      this.#escape();
      return true;
    }
    if (this.menu.isOpen || !this.#hasStarted) {
      return false;
    }
    const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? 0);
    if (this.#death.isOpen) {
      return false;
    }
    if (this.#lock.isOpen) {
      return this.#handleLockKey(code, digit);
    }
    // Panel wsi i minigra mają własne sterowanie, więc skróty plecaka i mapy wtedy śpią.
    if ((this.#village.isOpen || this.pad.isOpen) && !this.#dialog.isOpen) {
      return false;
    }
    if (this.#doc.isOpen || this.scan.isOpen) {
      if (['Space', 'Enter', 'KeyE'].includes(code)) {
        this.#doc.close();
        this.scan.leave();
        return true;
      }
      return false;
    }
    if (this.#dialog.isOpen) {
      if (digit > 0) {
        this.#dialog.pick(digit);
        return true;
      }
      if (['Space', 'Enter', 'KeyE'].includes(code)) {
        this.#dialog.next();
        return true;
      }
      return false;
    }
    if (this.#work.isOpen && !this.#panels.isOpen) {
      if (digit > 0) {
        this.#work.pick(digit);
        return true;
      }
      if (code === 'Space') {
        this.#work.skip();
        return true;
      }
      return false;
    }
    if (code === 'KeyJ' || code === 'KeyI') {
      this.#togglePanel(code === 'KeyJ' ? 'quests' : 'inventory');
      return true;
    }
    if (this.#panels.isOpen) {
      return false;
    }
    if (code === 'KeyM') {
      this.#minimap.toggle();
      return true;
    }
    if (code === 'KeyH') {
      this.actions?.useBattery();
      return true;
    }
    if (code === 'KeyF') {
      this.actions?.useEmp();
      return true;
    }
    if (code === 'KeyG') {
      this.actions?.switchEmp();
      return true;
    }
    if (code === 'KeyO') {
      this.actions?.toggleOwl();
      return true;
    }
    if (code === 'KeyE' || digit > 1) {
      this.#hud.act(Math.max(0, digit - 1));
      return true;
    }
    return false;
  }

  #handleLockKey(code: string, digit: number): boolean {
    if (digit > 0) {
      this.#lock.toggle(digit - 1);
      return true;
    }
    if (code === 'Enter') {
      this.#lock.confirm();
      return true;
    }
    return false;
  }

  #escape(): void {
    if (this.menu.isOpen) {
      this.menu.back(this.#hasStarted);
    } else if (this.#panels.isOpen) {
      this.#panels.close();
    } else if (this.#doc.isOpen) {
      this.#doc.close();
    } else if (this.#village.isOpen) {
      this.#village.leave();
    } else if (this.card.isOpen) {
      this.card.leave();
    } else if (this.scan.isOpen) {
      this.scan.leave();
    } else if (this.#lock.isOpen) {
      this.#lock.close();
    } else if (this.#work.isOpen) {
      this.#work.leave();
    } else if (this.#death.isOpen) {
      this.#death.choose('menu');
    } else if (this.#minimap.areOptionsOpen) {
      this.#minimap.closeOptions();
    } else if (this.#hud.closeTile()) {
      return;
    } else if (this.#hasStarted) {
      this.openMenu();
    }
  }
}

function loadArrow(): boolean {
  try {
    return window.localStorage.getItem(ARROW_KEY) !== 'off';
  } catch {
    return true;
  }
}

function saveArrow(isOn: boolean): void {
  try {
    window.localStorage.setItem(ARROW_KEY, isOn ? 'on' : 'off');
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
}
