import { onLanguageChange, t, type TextKey, type TextValues } from '../i18n/index.js';
import { currentObjective, type Task } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import type { ToastTone } from '../game/story/storyUi.js';
import { button, create, icon, setText, translate } from './dom.js';

/** Akcja dostępna w zasięgu Pixa. */
export interface Prompt {
  id: string;
  label: TextKey;
  perform: () => void;
}

/** Miejsce celu w kadrze: od −1 do 1 w prawo i w górę. Dalej cel jest poza ekranem. */
export interface GoalMark {
  x: number;
  y: number;
  metres: number;
}

export interface HudActions {
  toggleRun: () => void;
  openMissions: () => void;
  openMenu: () => void;
}

const TOAST_TIME = 3600;
const HELP_TIME = 14000;
/** Margines strzałki od brzegów ekranu w pikselach. */
const EDGE = { x: 44, y: 96 };

/** Elementy na ekranie podczas gry: cel, bieg, menu, akcje, powiadomienia i strzałka. */
export class Hud {
  readonly element = create('div', 'hud');
  readonly #state: StoryState;
  readonly #objective = create('span');
  readonly #run: HTMLButtonElement;
  readonly #prompts = create('div', 'prompts');
  readonly #toasts = create('div', 'toasts');
  readonly #arrow = create('div', 'goal');
  readonly #pointer = create('span', 'goal-pointer', icon('arrow'));
  readonly #distance = create('span', 'goal-distance');
  readonly #help: HTMLElement;
  #offered: readonly Prompt[] = [];
  #promptKey = '';
  isArrowOn = true;
  #sideTask: Task | undefined;

  constructor(state: StoryState, actions: HudActions) {
    this.#state = state;
    this.#run = button('glass run', undefined, actions.toggleRun);
    this.#run.append(icon('run'), setText(create('span'), 'hud.run'));
    this.#run.setAttribute('aria-pressed', 'false');
    const objective = button('glass objective', undefined, actions.openMissions);
    objective.append(icon('list'), this.#objective);
    const menu = button('glass icon-button', undefined, actions.openMenu);
    menu.append(icon('menu'));
    this.#help = create(
      'p',
      'help',
      setText(create('span', 'for-mouse'), 'hud.helpMouse'),
      setText(create('span', 'for-touch'), 'hud.helpTouch'),
    );
    this.#arrow.append(this.#pointer, this.#distance);
    this.#arrow.hidden = true;
    this.#toasts.setAttribute('role', 'status');
    this.element.append(
      this.#arrow,
      create('header', 'top-bar', objective, this.#run, menu),
      this.#toasts,
      this.#help,
      this.#prompts,
    );
    const nameMenu = (): void => {
      menu.setAttribute('aria-label', t('hud.menu'));
    };
    nameMenu();
    onLanguageChange(nameMenu);
    this.refresh();
  }

  refresh(): void {
    const { key, values } = this.#sideTask ?? currentObjective(this.#state);
    const progress = this.#sideTask?.progress;
    translate(this.#objective, () => {
      const count = progress === undefined ? '' : ` (${String(progress.n)}/${String(progress.total)})`;
      this.#objective.textContent = t(key, values) + count;
    });
  }

  /** Cel śledzonej misji pobocznej. Bez niego widać najbliższy krok misji głównej. */
  set sideTask(task: Task | undefined) {
    this.#sideTask = task;
    this.refresh();
  }

  showHelp(): void {
    window.setTimeout(() => {
      this.#help.classList.add('faded');
    }, HELP_TIME);
  }

  setRunning(isOn: boolean): void {
    const value = String(isOn);
    if (this.#run.getAttribute('aria-pressed') !== value) {
      this.#run.setAttribute('aria-pressed', value);
    }
  }

  setPrompts(prompts: readonly Prompt[]): void {
    this.#offered = prompts;
    const key = prompts.map(({ id, label }) => `${id}:${label}`).join();
    if (key === this.#promptKey) {
      return;
    }
    this.#promptKey = key;
    this.#prompts.replaceChildren(
      ...prompts.map(({ label }, index) => {
        const element = button(index === 0 ? 'glass accent' : 'glass', undefined, () => {
          this.act(index);
        });
        element.append(
          create('kbd', 'for-mouse', index === 0 ? 'E' : String(index + 1)),
          setText(create('span'), label),
        );
        return element;
      }),
    );
  }

  act(index: number): void {
    this.#offered[index]?.perform();
  }

  toast(key: TextKey, tone: ToastTone, values?: TextValues): void {
    const element = create('p', 'glass toast', setText(create('span'), key, values));
    element.dataset['tone'] = tone;
    this.#toasts.append(element);
    window.setTimeout(() => {
      element.remove();
    }, TOAST_TIME);
  }

  /** Czy w tym punkcie ekranu stoi mini mapka. */
  isCovered: (x: number, y: number) => boolean = () => false;

  setGoal(goal: GoalMark | undefined): void {
    this.#arrow.hidden = goal === undefined || !this.isArrowOn;
    if (goal === undefined || !this.isArrowOn) {
      return;
    }
    const width = this.element.clientWidth;
    const height = this.element.clientHeight;
    const x = ((goal.x + 1) / 2) * width;
    const y = ((1 - goal.y) / 2) * height;
    const left = Math.max(EDGE.x, Math.min(width - EDGE.x, x));
    const top = Math.max(EDGE.y, Math.min(height - EDGE.y, y));
    const isOff = left !== x || top !== y;
    if (isOff && this.isCovered(left, top)) {
      // Mini mapka pokazuje kierunek sama, a dwie strzałki w jednym miejscu są nieczytelne.
      this.#arrow.hidden = true;
      return;
    }
    // Poza kadrem strzałka leży na jego brzegu i obraca się w stronę celu.
    const angle = isOff ? Math.atan2(y - top, x - left) - Math.PI / 2 : 0;
    this.#arrow.classList.toggle('off', isOff);
    this.#arrow.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    this.#pointer.style.transform = `rotate(${angle.toFixed(3)}rad)`;
    const text = t('hud.meters', { n: Math.round(goal.metres) });
    if (this.#distance.textContent !== text) {
      this.#distance.textContent = text;
    }
  }
}
