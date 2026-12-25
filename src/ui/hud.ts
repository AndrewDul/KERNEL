import { t, type TextKey, type TextValues } from '../i18n/index.js';
import { currentObjective, type Task } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import type { ToastTone } from '../game/story/storyUi.js';
import type { TileView } from '../game/tiles.js';
import { DASH } from '../game/dash.js';
import { canCharge } from '../game/items/bag.js';
import { HEALTH } from '../game/health.js';
import { Avatar } from './avatar.js';
import type { PixActivity } from './avatarClips.js';
import { button, create, icon, setHidden, setText, translate } from './dom.js';
import { drawing, holoIcon, projector } from './projector.js';
import { TileBoard } from './tileBoard.js';

/** Miejsce celu w kadrze: od −1 do 1 w prawo i w górę. Dalej cel jest poza ekranem. */
export interface GoalMark {
  x: number;
  y: number;
  metres: number;
}

/** EMP w dłoni i sowa Pixa. Undefined oznacza, że Pix tego nie ma. */
export interface ToolState {
  /** `mode` jest podany tylko wtedy, gdy da się go zmienić. */
  emp: { wait: number; total: number; mode: 'pulse' | 'beam' | undefined } | undefined;
  owl: { isActive: boolean } | undefined;
}

export type AlertState = 'none' | 'noticed' | 'search' | 'chase' | 'shock';

export interface HudActions {
  toggleRun: () => void;
  dash: () => void;
  useBattery: () => void;
  useEmp: () => void;
  switchEmp: () => void;
  toggleOwl: () => void;
  resetCamera: () => void;
  openInventory: () => void;
  openMissions: () => void;
  openMenu: () => void;
}

const TOAST_TIME = 3600;
const HELP_TIME = 14000;
/** Margines strzałki od brzegów ekranu w pikselach. */
const EDGE = { x: 44, y: 96 };
/** Najmniejszy odstęp dwóch strzałek na brzegu ekranu w pikselach. */
const ARROWS_APART = 72;

/** Strzałka z odległością, która prowadzi do celu także spoza kadru. */
interface Arrow {
  element: HTMLElement;
  pointer: HTMLElement;
  distance: HTMLElement;
}

function createArrow(name: string): Arrow {
  const pointer = create('span', 'goal-pointer', icon('arrow'));
  const distance = create('span', 'goal-distance');
  const element = create('div', name, pointer, distance);
  element.hidden = true;
  return { element, pointer, distance };
}
/** Odstęp strzałki od hologramów i czas w milisekundach, po którym ich miejsca liczy się od nowa. */
const ARROW_GAP = 30;
const AREAS_AGE = 500;
const LIFE = HEALTH.max;
const SEGMENTS = 5;

/** Elementy na ekranie podczas gry: hologramy Pixa, ruchu i menu, cel, kafelki i strzałka. */
export class Hud {
  readonly element = create('div', 'hud');
  readonly #state: StoryState;
  readonly #objective = create('span');
  readonly #count = create('b');
  readonly #bits = create('span');
  readonly #run: HTMLButtonElement;
  readonly #dash: HTMLButtonElement;
  readonly #dashWait = create('span', 'hud-wait');
  /** EMP w dłoni i sowa. Pojawiają się dopiero, gdy Pix je ma. */
  readonly #emp: HTMLButtonElement;
  readonly #empWait = create('span', 'hud-wait');
  /** Przełącznik trybu nad ikoną EMP. */
  readonly #empMode: HTMLButtonElement;
  readonly #modeName = create('span');
  readonly #empTool: HTMLElement;
  #shownMode: string | undefined;
  readonly #owl: HTMLButtonElement;
  readonly #avatar = new Avatar();
  readonly #points = create('b', 'hud-points');
  readonly #life = create(
    'div',
    'hud-life',
    ...Array.from({ length: SEGMENTS }, () => create('i')),
  );
  /** Zapas powerbanku. Widać go tylko wtedy, gdy Pix ma powerbank na plecach. */
  readonly #shieldBar = create('div', 'hud-shield-bar');
  readonly #shieldPoints = create('b', 'hud-points');
  readonly #shield = create('div', 'hud-shield', this.#shieldBar, this.#shieldPoints);
  readonly #healText = create('span');
  /** Ostrzeżenie o Medusach na środku u góry ekranu. */
  readonly #alert = create('p', 'hud-alert');
  #alertState: AlertState = 'none';
  /** Leczenie baterią. Widać je, gdy Pixowi brakuje życia i ma czym je uzupełnić. */
  readonly #heal: HTMLButtonElement;
  readonly #batteries = create('b');
  readonly #menu: HTMLElement;
  readonly #tiles = new TileBoard();
  readonly #toasts = create('div', 'toasts');
  readonly #arrow = createArrow('goal');
  /** Znacznik gracza z dużej mapy. */
  readonly #waypoint = createArrow('goal waypoint');
  readonly #help: HTMLElement;
  #blocks: readonly HTMLElement[] = [];
  #areas: readonly DOMRect[] = [];
  #areasAt = -Infinity;
  /** Rozmiar ekranu. Odczyt w każdej klatce kazałby przeglądarce liczyć układ strony. */
  #size = { width: 0, height: 0 };
  isArrowOn = true;
  /** Miejsce strzałki misji na ekranie. */
  #goalAt: { left: number; top: number } | undefined;
  #sideTask: Task | undefined;

  constructor(state: StoryState, actions: HudActions) {
    this.#state = state;
    this.#run = holoIcon({
      picture: 'run',
      label: 'hud.run',
      key: { text: 'Shift' },
      onClick: actions.toggleRun,
    });
    this.#run.classList.add('cyan');
    this.#run.setAttribute('aria-pressed', 'false');
    this.#dash = holoIcon({
      picture: 'dash',
      label: 'hud.dash',
      key: 'hud.dashKey',
      onClick: actions.dash,
    });
    this.#dash.classList.add('orange');
    this.#dashWait.hidden = true;
    this.#dash.append(this.#dashWait);
    this.#emp = holoIcon({ picture: 'emp', label: 'hud.emp', key: { text: 'F' }, onClick: actions.useEmp });
    this.#emp.classList.add('cyan');
    this.#emp.append(this.#empWait);
    this.#owl = holoIcon({ picture: 'owl', label: 'hud.owl', key: { text: 'O' }, onClick: actions.toggleOwl });
    this.#owl.classList.add('orange');
    this.#empMode = button('glass hud-mode', undefined, actions.switchEmp);
    this.#empMode.append(create('kbd', '', 'G'), this.#modeName);
    this.#empTool = create('div', 'hud-tool', this.#emp, this.#empMode);
    this.#empMode.hidden = true;
    this.#empTool.hidden = true;
    this.#owl.hidden = true;
    const moves = create('div', 'hud-moves', this.#run, this.#dash, this.#empTool, this.#owl);
    this.#menu = createMenu(actions, (isOpen) => {
      if (isOpen) {
        this.#avatar.look('menu', true);
      } else {
        this.#avatar.lookAway('menu');
      }
    });
    this.#heal = button('hud-heal', undefined, actions.useBattery);
    this.#heal.append(
      drawing('battery'),
      this.#batteries,
      this.#healText,
      create('kbd', 'for-mouse', 'H'),
    );
    const status = this.#createStatus(actions);
    this.#help = create(
      'p',
      'glass help',
      setText(create('span', 'for-mouse'), 'hud.helpMouse'),
      setText(create('span', 'for-touch'), 'hud.helpTouch'),
    );
    this.#toasts.setAttribute('role', 'status');
    this.#alert.hidden = true;
    this.#blocks = [status, moves, this.#menu];
    this.element.append(
      this.#arrow.element,
      this.#waypoint.element,
      status,
      this.#menu,
      moves,
      this.#toasts,
      this.#alert,
      create('div', 'hud-bottom', this.#tiles.element, this.#help),
    );
    new ResizeObserver(([entry]) => {
      if (entry !== undefined) {
        const { width, height } = entry.contentRect;
        this.#size = { width, height };
      }
    }).observe(this.element);
    this.refresh();
  }

  /** Hologram Pixa, a obok życie, Bity i cel. */
  #createStatus(actions: HudActions): HTMLElement {
    const figure = create('div', 'hud-figure', projector(FIGURE), this.#avatar.element);
    this.#life.setAttribute('role', 'img');
    this.setLife(this.#state.health);
    const bits = create('p', 'hud-bits', drawing('bits'), this.#bits);
    const objective = button('hud-objective', undefined, actions.openMissions);
    objective.append(create('span', '', this.#objective, this.#count));
    const life = create('div', 'hud-life-row', this.#life, this.#points, this.#heal);
    this.#shield.setAttribute('role', 'img');
    return create('header', 'hud-status', figure, life, this.#shield, bits, objective);
  }

  refresh(): void {
    const { key, values } = this.#sideTask ?? currentObjective(this.#state);
    const progress = this.#sideTask?.progress;
    translate(this.#objective, () => {
      // Część celów ma licznik w samym tekście, na przykład „(1/2)”.
      const [whole, text = whole, count] = /^(.*?)(?: \((\d+\/\d+)\))?$/.exec(t(key, values)) ?? [''];
      this.#objective.textContent = text;
      const shown =
        progress === undefined ? count : `${String(progress.n)}/${String(progress.total)}`;
      this.#count.textContent = shown === undefined ? '' : ` ${shown}`;
    });
    this.#updateHeal();
    translate(this.#bits, () => {
      this.#bits.textContent = t('inv.bitsCount', { n: this.#state.bits });
    });
  }

  #updateHeal(): void {
    const { batteries, health: life } = this.#state;
    const isCharging = life >= LIFE && canCharge(this.#state);
    setHidden(this.#heal, batteries === 0 || (life >= LIFE && !isCharging) || life <= 0);
    setText(this.#healText, isCharging ? 'hud.charge' : 'hud.heal');
    const { isOn, charge } = this.#state.bin.powerbank;
    setHidden(this.#shield, !isOn);
    this.#shieldBar.style.setProperty('--fill', `${String((charge / HEALTH.shield) * 100)}%`);
    this.#shieldPoints.textContent = String(charge);
    if (isOn) {
      translate(this.#shield, () => {
        this.#shield.setAttribute('aria-label', t('hud.shield', { n: charge }));
      });
    }
    this.#batteries.textContent = `×${String(batteries)}`;
  }

  /** Co wiedzą Medusy: nic, coś zauważyły, szukają albo gonią. */
  setAlert(state: AlertState): void {
    if (state === this.#alertState) {
      return;
    }
    this.#alertState = state;
    setHidden(this.#alert, state === 'none');
    if (state !== 'none') {
      this.#alert.dataset['state'] = state;
      setText(this.#alert, `alert.${state}`);
    }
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
    // Kafelki schodzą na miejsce pomocy dopiero, gdy zniknie.
    window.setTimeout(() => {
      this.#help.classList.add('gone');
    }, HELP_TIME + 1000);
  }

  /** Pokazuje życie na pasku i liczbą. Po ich utracie hologram Pixa się smuci. */
  setLife(life: number): void {
    this.#avatar.life = life;
    this.#updateHeal();
    for (const [index, segment] of [...this.#life.children].entries()) {
      const share = (life / LIFE) * SEGMENTS - index;
      (segment as HTMLElement).style.setProperty(
        '--fill',
        `${String(Math.max(0, Math.min(1, share)) * 100)}%`,
      );
      segment.classList.toggle('lost', share <= 0);
    }
    this.#points.textContent = String(life);
    translate(this.#life, () => {
      this.#life.setAttribute('aria-label', t('hud.life', { n: life, total: LIFE }));
    });
  }

  /** Hologram Pixa powtarza to, co Pix robi w świecie. */
  setActivity(activity: PixActivity, elapsed: number): void {
    this.#avatar.update(activity, elapsed);
  }

  setRunning(isOn: boolean): void {
    const value = String(isOn);
    if (this.#run.getAttribute('aria-pressed') !== value) {
      this.#run.setAttribute('aria-pressed', value);
      this.#avatar.look('moves');
    }
  }

  /** Sekundy do następnego zrywu. W tym czasie ikona blednie i widać odliczanie. */
  setDashWait(seconds: number): void {
    const isWaiting = seconds > 0;
    if (isWaiting && this.#dashWait.hidden) {
      this.#avatar.look('moves');
    }
    this.#dash.classList.toggle('waiting', isWaiting);
    setHidden(this.#dashWait, !isWaiting);
    if (isWaiting) {
      const text = String(Math.ceil(seconds));
      if (this.#dashWait.textContent !== text) {
        this.#dashWait.textContent = text;
      }
      const share = (1 - seconds / DASH.cooldown).toFixed(2);
      this.#dash.style.setProperty('--ready', share);
    }
  }

  setTools({ emp, owl }: ToolState): void {
    setHidden(this.#empTool, emp === undefined);
    if (this.#shownMode !== emp?.mode) {
      this.#shownMode = emp?.mode;
      setHidden(this.#empMode, emp?.mode === undefined);
      setText(this.#modeName, emp?.mode === 'pulse' ? 'hud.empWide' : 'hud.empNarrow');
    }
    setHidden(this.#owl, owl === undefined);
    if (emp !== undefined) {
      const isWaiting = emp.wait > 0;
      this.#emp.classList.toggle('waiting', isWaiting);
      setHidden(this.#empWait, !isWaiting);
      if (isWaiting) {
        const text = String(Math.ceil(emp.wait));
        if (this.#empWait.textContent !== text) {
          this.#empWait.textContent = text;
        }
        this.#emp.style.setProperty('--ready', (1 - emp.wait / emp.total).toFixed(2));
      }
    }
    const pressed = String(owl?.isActive === true);
    if (this.#owl.getAttribute('aria-pressed') !== pressed) {
      this.#owl.setAttribute('aria-pressed', pressed);
    }
  }

  setTiles(tiles: TileView): void {
    this.#tiles.update(tiles);
  }

  /** Wybiera kafelek o podanym numerze od 0. */
  act(index: number): void {
    this.#tiles.act(index);
  }

  /** Zwija akcje otwartego kafelka. Zwraca false, gdy nie było czego zwinąć. */
  closeTile(): boolean {
    return this.#tiles.close();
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
    this.#goalAt = this.#point(this.#arrow, this.isArrowOn ? goal : undefined);
  }

  setWaypoint(mark: GoalMark | undefined): void {
    this.#point(this.#waypoint, mark, this.#goalAt);
  }

  /** Pokazuje strzałkę i zwraca jej miejsce. `other` to druga strzałka, na którą ta nie może wejść. */
  #point(
    { element, pointer, distance }: Arrow,
    mark: GoalMark | undefined,
    other?: { left: number; top: number },
  ): { left: number; top: number } | undefined {
    if (mark === undefined) {
      setHidden(element, true);
      return undefined;
    }
    const { width, height } = this.#size;
    const x = ((mark.x + 1) / 2) * width;
    const y = ((1 - mark.y) / 2) * height;
    let left = Math.max(EDGE.x, Math.min(width - EDGE.x, x));
    let top = Math.max(EDGE.y, Math.min(height - EDGE.y, y));
    const isOff = left !== x || top !== y;
    if (isOff) {
      top = this.#besideBlocks(left, top, height);
    }
    if (isOff && this.isCovered(left, top)) {
      // Mini mapka pokazuje kierunek sama, a dwie strzałki w jednym miejscu są nieczytelne.
      setHidden(element, true);
      return undefined;
    }
    if (isOff && other !== undefined && Math.hypot(other.left - left, other.top - top) < ARROWS_APART) {
      // Oba cele w tym samym kierunku: strzałki stają obok siebie wzdłuż brzegu ekranu.
      const isOnSide = left === EDGE.x || left === width - EDGE.x;
      left = isOnSide ? left : other.left + (other.left > width / 2 ? -ARROWS_APART : ARROWS_APART);
      top = isOnSide ? other.top + (other.top > height / 2 ? -ARROWS_APART : ARROWS_APART) : top;
    }
    setHidden(element, false);
    // Poza kadrem strzałka leży na jego brzegu i obraca się w stronę celu.
    const angle = isOff ? Math.atan2(y - top, x - left) - Math.PI / 2 : 0;
    element.classList.toggle('off', isOff);
    element.style.transform = `translate(${left.toFixed(1)}px, ${top.toFixed(1)}px)`;
    pointer.style.transform = `rotate(${angle.toFixed(3)}rad)`;
    const text = t('hud.meters', { n: Math.round(mark.metres) });
    if (distance.textContent !== text) {
      distance.textContent = text;
    }
    return { left, top };
  }

  /** Przesuwa strzałkę z brzegu ekranu w pionie poza hologramy. */
  #besideBlocks(x: number, y: number, height: number): number {
    const now = performance.now();
    if (now - this.#areasAt > AREAS_AGE) {
      this.#areasAt = now;
      this.#areas = this.#blocks.map((block) => block.getBoundingClientRect());
    }
    const area = this.#areas.find(
      ({ left, right, top, bottom }) =>
        x > left - ARROW_GAP &&
        x < right + ARROW_GAP &&
        y > top - ARROW_GAP &&
        y < bottom + ARROW_GAP,
    );
    if (area === undefined) {
      return y;
    }
    return area.top < height / 2 ? area.bottom + ARROW_GAP : area.top - ARROW_GAP;
  }
}

/** Projektor pod Pixem. Rysunek ma szerokość hologramu Pixa. */
const FIGURE = {
  width: 200,
  height: 244,
  x: 138,
  y: 226,
  radius: 54,
  spread: 76,
  top: 20,
  rays: 19,
} as const;

/** Trzy paski w rogu wysuwają w lewo hologramy ekwipunku, misji, kamery i menu głównego. */
function createMenu(actions: HudActions, onToggle: (isOpen: boolean) => void): HTMLElement {
  const items = create(
    'div',
    'hud-menu-items',
    holoIcon({
      picture: 'bag',
      label: 'nav.inventory',
      key: { text: 'I' },
      onClick: actions.openInventory,
    }),
    holoIcon({
      picture: 'quest',
      label: 'nav.quests',
      key: { text: 'J' },
      onClick: actions.openMissions,
    }),
    holoIcon({
      picture: 'camera',
      label: 'hud.camera',
      key: { text: 'K' },
      onClick: actions.resetCamera,
    }),
    holoIcon({
      picture: 'home',
      label: 'nav.menu',
      key: { text: 'Esc' },
      onClick: actions.openMenu,
    }),
  );
  const toggle = holoIcon({
    picture: 'menu',
    label: 'hud.menu',
    onClick: () => {
      show(items.inert);
    },
  });
  const name = toggle.querySelector<HTMLElement>('.hud-holo-name');
  const show = (isOpen: boolean): void => {
    items.inert = !isOpen;
    onToggle(isOpen);
    toggle.setAttribute('aria-expanded', String(isOpen));
    if (name !== null) {
      setText(name, isOpen ? 'hud.fold' : 'hud.menu');
    }
  };
  show(false);
  return create('nav', 'hud-menu', items, toggle);
}
