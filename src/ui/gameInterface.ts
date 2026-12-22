import type { QualityName } from '../game/quality.js';
import { quests, type QuestId } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import type { Choice, Line, StoryUi, ToastTone } from '../game/story/storyUi.js';
import type { TextKey, TextValues } from '../i18n/index.js';
import { Dialog } from './dialog.js';
import { GamePanels, type Panel } from './gamePanels.js';
import { Hud, type GoalMark, type Prompt } from './hud.js';
import { LockPanel } from './lockPanel.js';
import { Menu } from './menu.js';
import type { MapPlaces, MapState } from './map/mapState.js';
import { Minimap } from './map/minimap.js';
import type { MotionSetting } from './motion.js';
import type { StageView } from './stage/uiStage.js';

const ARROW_KEY = 'kernel-3d-arrow';

export interface InterfaceActions {
  toggleRun: () => void;
  save: () => void;
  newGame: () => void;
  /** Uruchamia grę z zapisu. */
  continueGame: () => void;
  setQuality: (name: QualityName) => void;
}

/** Pełnoekranowy widok, który zasłania świat, i napisy z projektorami. */
export interface Screen {
  view: StageView;
  holograms: HTMLElement[];
}

export interface InterfaceOptions {
  quality: QualityName;
  hasProgress: boolean;
  motion: MotionSetting;
  /** Otwarto, zmieniono albo zamknięto (undefined) pełnoekranowy widok. */
  onScreen: (screen: Screen | undefined) => void;
}

/** Cały interfejs gry nad płótnem i jego skróty klawiszowe. */
export class GameInterface implements StoryUi {
  readonly menu: Menu;
  readonly #root: HTMLElement;
  readonly #state: StoryState;
  readonly #hud: Hud;
  readonly #dialog = new Dialog();
  readonly #lock = new LockPanel();
  readonly #panels: GamePanels;
  readonly #minimap: Minimap;
  readonly #onScreen: InterfaceOptions['onScreen'];
  #isArrowOn = loadArrow();
  /** Śledzona misja poboczna. Główną prowadzi strzałka celu. */
  #sideQuest: QuestId | undefined;
  #hasStarted = false;
  #map: MapState | undefined;
  /** Uzupełniane po uruchomieniu silnika. */
  actions: InterfaceActions | undefined;

  constructor(root: HTMLElement, state: StoryState, options: InterfaceOptions) {
    this.#root = root;
    this.#state = state;
    this.#onScreen = options.onScreen;
    const onChange = (): void => {
      this.#updateScreen();
    };
    const openMenu = (): void => {
      this.openMenu();
    };
    this.#panels = new GamePanels(state, {
      openMenu,
      onChange,
      mapState: () => this.#map,
      isTracked: (quest) => this.#isTracked(quest),
      toggle: (quest) => {
        this.#toggleTracking(quest);
      },
    });
    this.#hud = new Hud(state, {
      toggleRun: () => this.actions?.toggleRun(),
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
        newGame: () => this.actions?.newGame(),
        setQuality: (name) => this.actions?.setQuality(name),
        setArrow: (isOn) => {
          this.#sideQuest = isOn ? undefined : this.#sideQuest;
          this.#setArrow(isOn);
        },
        onChange,
      },
      {
        quality: options.quality,
        motion: options.motion,
        isArrowOn: () => this.#isArrowOn,
        canContinue: () => this.#hasStarted || options.hasProgress,
      },
    );
    this.#minimap = new Minimap(options.quality === 'low', () => {
      this.#panels.open('map');
    });
    this.#hud.element.append(this.#minimap.element);
    this.#hud.isCovered = (x, y) => this.#minimap.covers(x, y);
    this.#updateTracking();
    this.#hud.element.hidden = true;
    root.append(
      this.#hud.element,
      this.#dialog.element,
      this.#lock.element,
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
    const isCovered = [this.menu, this.#panels, this.#lock, this.#dialog].some(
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

  setRunning(isOn: boolean): void {
    this.#hud.setRunning(isOn);
  }

  setPrompts(prompts: readonly Prompt[]): void {
    this.#hud.setPrompts(prompts);
  }

  setGoal(goal: GoalMark | undefined): void {
    this.#hud.setGoal(goal);
  }

  setPlaces(places: MapPlaces): void {
    this.#panels.places = places;
  }

  setMap(state: MapState): void {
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
    this.#hud.isArrowOn = this.#isTracked('escape');
    this.#minimap.isGoalOn = this.#hud.isArrowOn;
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
    if (code === 'Escape') {
      this.#escape();
      return true;
    }
    if (this.menu.isOpen || !this.#hasStarted) {
      return false;
    }
    const digit = Number(/^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1] ?? 0);
    if (this.#lock.isOpen) {
      return this.#handleLockKey(code, digit);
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
    } else if (this.#lock.isOpen) {
      this.#lock.close();
    } else if (this.#minimap.areOptionsOpen) {
      this.#minimap.closeOptions();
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
