import type { QualityName } from '../game/quality.js';
import type { StoryState } from '../game/story/state.js';
import type { Choice, Line, StoryUi, ToastTone } from '../game/story/storyUi.js';
import type { TextKey, TextValues } from '../i18n/index.js';
import { Dialog } from './dialog.js';
import { Hud, type GoalMark, type Prompt } from './hud.js';
import { LockPanel } from './lockPanel.js';
import { Menu } from './menu.js';
import { MissionsPanel } from './missionsPanel.js';

const ARROW_KEY = 'kernel-3d-arrow';

export interface InterfaceActions {
  toggleRun: () => void;
  save: () => void;
  newGame: () => void;
  setQuality: (name: QualityName) => void;
}

/** Cały interfejs gry nad płótnem i jego skróty klawiszowe. */
export class GameInterface implements StoryUi {
  readonly menu: Menu;
  readonly #hud: Hud;
  readonly #dialog = new Dialog();
  readonly #lock = new LockPanel();
  readonly #missions: MissionsPanel;
  /** Uzupełniane po wczytaniu gry. */
  actions: InterfaceActions | undefined;

  constructor(
    root: HTMLElement,
    state: StoryState,
    options: { quality: QualityName; hasProgress: boolean },
  ) {
    this.#missions = new MissionsPanel(state);
    this.#hud = new Hud(state, {
      toggleRun: () => this.actions?.toggleRun(),
      openMissions: () => {
        this.#missions.toggle();
      },
      openMenu: () => {
        this.menu.open('pause');
      },
    });
    const isArrowOn = loadArrow();
    this.#hud.isArrowOn = isArrowOn;
    this.menu = new Menu(
      {
        play: () => {
          this.play();
        },
        newGame: () => this.actions?.newGame(),
        setQuality: (name) => this.actions?.setQuality(name),
        setArrow: (isOn) => {
          this.#hud.isArrowOn = isOn;
          saveArrow(isOn);
        },
        save: () => this.actions?.save(),
      },
      { ...options, isArrowOn },
    );
    this.#hud.element.hidden = true;
    root.append(
      this.#hud.element,
      this.#dialog.element,
      this.#lock.element,
      this.#missions.element,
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
    const isCovered = [this.menu, this.#missions, this.#lock, this.#dialog].some(
      ({ isOpen }) => isOpen,
    );
    return this.hasStarted && !isCovered;
  }

  /** Gra się rozpoczęła. Przed startem, w menu głównym, postęp się nie zapisuje. */
  get hasStarted(): boolean {
    return !this.#hud.element.hidden;
  }

  play(): void {
    this.menu.close();
    if (!this.hasStarted) {
      this.#hud.element.hidden = false;
      this.#hud.showHelp();
    }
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
    this.#missions.refresh();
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

  /** Zwraca true, gdy klawisz coś zrobił w interfejsie. */
  #handleKey(code: string): boolean {
    if (code === 'Escape') {
      this.#escape();
      return true;
    }
    if (this.menu.isOpen || !this.hasStarted) {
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
    if (code === 'KeyJ') {
      this.#missions.toggle();
      return true;
    }
    if (this.#missions.isOpen) {
      return false;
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
      this.menu.back();
    } else if (this.#missions.isOpen) {
      this.#missions.toggle(false);
    } else if (this.#lock.isOpen) {
      this.#lock.close();
    } else if (this.hasStarted) {
      this.menu.open('pause');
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
