import type { FreeArea } from '../game/framing.js';
import { t, type TextKey, type TextValues } from '../i18n/index.js';
import { button, create, setText } from './dom.js';

/** Jedna czynność na liście. Teksty są już złożone, bo zależą od nazwy części. */
export interface WorkRow {
  id: string;
  text: string;
  /** Rozbieranie albo składanie. */
  side: 'off' | 'on';
  /** Co trzeba zrobić najpierw. Pusta lista oznacza, że czynność jest gotowa. */
  blockers: readonly string[];
  /** Brakująca część, której Pix nie ma ani w plecaku, ani w schowku. */
  missing?: string;
  icon?: string;
}

export interface WorkButton {
  id: string;
  key: TextKey;
  values?: TextValues;
  tone?: 'good' | 'bad';
  isOff?: boolean;
}

/** Składnik przepisu: osobno plecak i schowek. */
export interface WorkStock {
  icon: string;
  name: string;
  need: number;
  bag: number;
  stash: number;
  broken: number;
  isEnough: boolean;
}

export interface WorkView {
  title: string;
  icon?: string;
  /** Stan techniczny i etap pracy. */
  status?: string;
  /** Czynność, która właśnie trwa. */
  step?: string;
  rows: readonly WorkRow[];
  stock?: readonly WorkStock[];
  buttons: readonly WorkButton[];
  /** Komunikat diagnostyki albo wskazówka. */
  note?: { text: string; tone: 'info' | 'good' | 'bad' };
  /** Trwa animacja: lista czeka, a widać tylko przycisk pominięcia. */
  isBusy: boolean;
  /** Gracz patrzy oczami Pixa. */
  isOwn?: boolean;
}

export interface WorkActions {
  act: (row: string) => void;
  /** Wskazanie wiersza podświetla miejsce na modelu. */
  point: (row: string | undefined) => void;
  press: (button: string) => void;
  skip: () => void;
  turn: (dx: number, dy: number) => void;
  zoom: (factor: number) => void;
  /** Dotknięcie modelu, w ułamkach ekranu od −1 do 1. */
  pick: (x: number, y: number) => void;
}

/** Krótszy ruch palca to dotknięcie, a dłuższy to obrót widoku. */
const TAP = 9;

/** Panel stołu warsztatowego: lista czynności obok trójwymiarowego zbliżenia. */
export class WorkPanel {
  readonly element = create('section', 'work');
  readonly #stage = create('div', 'work-stage');
  readonly #title = create('h2', 'pane-title');
  readonly #status = create('p', 'work-status');
  readonly #step = create('p', 'work-step');
  readonly #pane: HTMLElement;
  readonly #list = create('div', 'work-list');
  readonly #note = create('p', 'work-note');
  readonly #buttons = create('div', 'work-buttons');
  readonly #skip: HTMLButtonElement;
  readonly #marks = create('div', 'work-marks');
  readonly #tabs: Readonly<Record<'off' | 'on', HTMLButtonElement>>;
  #side: 'off' | 'on' = 'off';
  #view: WorkView | undefined;
  #actions: WorkActions | undefined;
  /** Wiersz, którego blokady są teraz rozwinięte. */
  #opened: string | undefined;

  constructor() {
    this.#skip = button('glass work-skip', 'work.skip', () => this.#actions?.skip());
    const tab = (side: 'off' | 'on'): HTMLButtonElement =>
      button('work-tab', `work.${side}`, () => {
        this.#side = side;
        this.#render();
      });
    this.#tabs = { off: tab('off'), on: tab('on') };
    const zoom = create(
      'div',
      'work-zoom',
      button('glass', undefined, () => this.#actions?.zoom(0.8)),
      button('glass', undefined, () => this.#actions?.zoom(1.25)),
    );
    for (const [index, key] of (['work.zoomIn', 'work.zoomOut'] as const).entries()) {
      const item = zoom.children[index];
      item?.append(index === 0 ? '+' : '−');
      item?.setAttribute('aria-label', t(key));
    }
    this.#pane = create(
        'div',
        'glass work-pane',
        this.#title,
        this.#status,
        this.#step,
        this.#note,
        create('div', 'work-tabs', this.#tabs.off, this.#tabs.on),
        this.#list,
        this.#buttons,
    );
    this.element.append(this.#stage, this.#marks, zoom, this.#pane, this.#skip);
    this.element.hidden = true;
    this.#listen();
  }

  /**
   * Wolna część ekranu obok panelu. Liczy się z miejsca rozłożonego panelu, więc kadr nie skacze,
   * gdy panel zwija się na czas ruchu.
   */
  get area(): FreeArea {
    const { innerWidth: width, innerHeight: height } = window;
    const isBelow = width <= height;
    const style = getComputedStyle(this.#pane);
    if (isBelow) {
      const share = Number.parseFloat(style.getPropertyValue('--share')) || 0.44;
      return { left: -1, right: 1, bottom: -1 + 2 * share, top: 0.96 };
    }
    const taken = (this.#pane.offsetWidth + width * 0.025) / width;
    return { left: -0.98, right: 1 - 2 * taken, bottom: -0.94, top: 0.96 };
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  show(view: WorkView, actions: WorkActions): void {
    this.element.hidden = false;
    this.#view = view;
    this.#actions = actions;
    this.#render();
  }

  hide(): void {
    this.element.hidden = true;
    this.#view = undefined;
    this.#actions = undefined;
    this.#opened = undefined;
    this.#side = 'off';
    this.#marks.replaceChildren();
  }

  /** Podpis przy wskazanym miejscu modelu, w ułamkach ekranu od −1 do 1. */
  mark(at: { x: number; y: number } | undefined, text = ''): void {
    if (at === undefined) {
      this.#marks.replaceChildren();
      return;
    }
    let mark = this.#marks.firstElementChild as HTMLElement | null;
    if (mark === null) {
      mark = create('div', 'work-mark', create('i'), create('span'));
      this.#marks.append(mark);
    }
    mark.style.left = `${String(((at.x + 1) / 2) * 100)}%`;
    mark.style.top = `${String(((1 - at.y) / 2) * 100)}%`;
    const label = mark.lastElementChild;
    if (label !== null && label.textContent !== text) {
      label.textContent = text;
    }
  }

  /** Wybiera wiersz o numerze od 1, tak jak odpowiedź w rozmowie. */
  pick(number: number): void {
    const row = this.#rows()[number - 1];
    if (row !== undefined) {
      this.#choose(row);
    }
  }

  skip(): void {
    this.#actions?.skip();
  }

  leave(): void {
    if (this.#view?.isBusy === false) {
      this.#actions?.press('leave');
    }
  }

  #rows(): WorkRow[] {
    const rows = this.#view?.rows.filter(({ side }) => side === this.#side) ?? [];
    const rank = ({ blockers, missing }: WorkRow): number =>
      blockers.length > 0 ? 2 : missing === undefined ? 0 : 1;
    return [...rows].sort((a, b) => rank(a) - rank(b));
  }

  #choose(row: WorkRow): void {
    if (this.#view?.isBusy === true) {
      return;
    }
    const isBlocked = row.blockers.length > 0 || row.missing !== undefined;
    this.#opened = isBlocked && this.#opened !== row.id ? row.id : undefined;
    this.#actions?.point(row.id);
    if (!isBlocked) {
      this.#actions?.act(row.id);
      return;
    }
    this.#render();
  }

  /** Dotknięcie części na modelu wybiera ten sam wiersz co lista. */
  choose(id: string): void {
    const row = this.#view?.rows.find((other) => other.id === id);
    if (row !== undefined) {
      this.#side = row.side;
      this.#choose(row);
      this.#list.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
    }
  }

  #render(): void {
    const view = this.#view;
    if (view === undefined) {
      return;
    }
    const { title, icon, status, step, rows, stock = [], buttons, note, isBusy } = view;
    this.element.classList.toggle('busy', isBusy);
    this.element.classList.toggle('own', view.isOwn === true);
    this.#skip.hidden = !isBusy;
    this.#title.replaceChildren(...(icon === undefined ? [] : [picture(icon)]), title);
    this.#status.textContent = status ?? '';
    this.#status.hidden = status === undefined;
    this.#step.textContent = step ?? '';
    this.#step.hidden = step === undefined;
    this.#note.hidden = note === undefined;
    this.#note.textContent = note?.text ?? '';
    this.#note.dataset['tone'] = note?.tone ?? 'info';
    const count = (side: 'off' | 'on'): number => rows.filter((row) => row.side === side).length;
    if (count(this.#side) === 0 && rows.length > 0) {
      this.#side = this.#side === 'off' ? 'on' : 'off';
    }
    for (const side of ['off', 'on'] as const) {
      const tab = this.#tabs[side];
      setText(tab, `work.${side}`);
      tab.append(create('b', '', String(count(side))));
      tab.setAttribute('aria-pressed', String(side === this.#side));
      tab.disabled = count(side) === 0;
    }
    this.#tabs.off.parentElement?.toggleAttribute('hidden', rows.length === 0);
    const scroll = this.#list.scrollTop;
    this.#list.replaceChildren(
      ...stock.map(stockRow),
      ...this.#groups(),
    );
    this.#list.scrollTop = scroll;
    this.#buttons.replaceChildren(
      ...buttons.map(({ id, key, values, tone, isOff }) => {
        const element = button(`glass ${tone ?? ''}`.trim(), undefined, () => {
          this.#actions?.press(id);
        });
        element.append(setText(create('span'), key, values));
        element.disabled = isBusy || isOff === true;
        return element;
      }),
    );
  }

  /** Najpierw to, co da się zrobić, a pod spodem osobno to, co jeszcze czeka. */
  #groups(): HTMLElement[] {
    const rows = this.#rows().map((row, index) => ({ row, index }));
    const isBlocked = ({ row }: { row: WorkRow }): boolean => row.blockers.length > 0 || row.missing !== undefined;
    const ready = rows.filter((item) => !isBlocked(item));
    const later = rows.filter(isBlocked);
    const list = (key: TextKey, items: typeof rows): HTMLElement[] =>
      items.length === 0
        ? []
        : [setText(create('h3', 'work-group'), key), ...items.map(({ row, index }) => this.#row(row, index))];
    return [...list('work.now', ready), ...list('work.later', later)];
  }

  #row(row: WorkRow, index: number): HTMLElement {
    const { id, text, blockers, missing, icon } = row;
    const isBlocked = blockers.length > 0 || missing !== undefined;
    const element = create(
      'button',
      isBlocked ? 'work-row blocked' : 'work-row',
      ...(index < 9 ? [create('kbd', 'for-mouse', String(index + 1))] : []),
      ...(icon === undefined ? [] : [picture(icon)]),
      create('span', '', text),
    );
    element.type = 'button';
    element.dataset['row'] = id;
    element.disabled = this.#view?.isBusy === true;
    element.addEventListener('click', (event) => {
      event.stopPropagation();
      element.blur();
      this.#choose(row);
    });
    element.addEventListener('pointerenter', ({ pointerType }) => {
      if (pointerType === 'mouse') {
        this.#actions?.point(id);
      }
    });
    if (isBlocked) {
      // Powód widać od razu. Po wybraniu wiersza rozwija się pełna lista.
      const isOpen = this.#opened === id;
      element.setAttribute('aria-expanded', String(isOpen));
      const shown = isOpen ? blockers : blockers.slice(0, 2);
      const rest = blockers.length - shown.length;
      element.append(
        create(
          'small',
          'work-why',
          blockers.length === 0
            ? t('work.nothing', { x: missing ?? '' })
            : `${t('work.first')} ${shown.map((blocker) => blocker.charAt(0).toLowerCase() + blocker.slice(1)).join(', ')}${rest > 0 ? ` +${String(rest)}` : ''}`,
        ),
      );
    }
    return element;
  }

  #listen(): void {
    const fingers = new Map<number, { x: number; y: number }>();
    let travelled = 0;
    let gap = 0;
    this.#stage.addEventListener('pointerdown', (event) => {
      this.#stage.setPointerCapture(event.pointerId);
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (fingers.size === 1) {
        travelled = 0;
      }
      gap = spread(fingers);
    });
    this.#stage.addEventListener('pointermove', (event) => {
      const last = fingers.get(event.pointerId);
      if (last === undefined) {
        return;
      }
      const dx = event.clientX - last.x;
      const dy = event.clientY - last.y;
      fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      travelled += Math.hypot(dx, dy);
      if (fingers.size > 1) {
        const now = spread(fingers);
        if (gap > 0 && now > 0) {
          this.#actions?.zoom(gap / now);
        }
        gap = now;
      } else if (travelled > TAP) {
        this.#actions?.turn(dx, dy);
      }
    });
    const end = (event: PointerEvent): void => {
      const last = fingers.get(event.pointerId);
      fingers.delete(event.pointerId);
      if (last !== undefined && event.type === 'pointerup' && travelled <= TAP && fingers.size === 0) {
        this.#actions?.pick(
          (event.clientX / window.innerWidth) * 2 - 1,
          1 - (event.clientY / window.innerHeight) * 2,
        );
      }
    };
    this.#stage.addEventListener('pointerup', end);
    this.#stage.addEventListener('pointercancel', end);
    this.#stage.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        this.#actions?.zoom(Math.exp(event.deltaY * 0.0012));
      },
      { passive: false },
    );
  }
}

function spread(fingers: ReadonlyMap<number, { x: number; y: number }>): number {
  const [a, b] = [...fingers.values()];
  return a === undefined || b === undefined ? 0 : Math.hypot(a.x - b.x, a.y - b.y);
}

function picture(icon: string): HTMLImageElement {
  const image = create('img');
  image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
  image.alt = '';
  image.draggable = false;
  return image;
}

function stockRow({ icon, name, need, bag, stash, broken, isEnough }: WorkStock): HTMLElement {
  return create(
    'div',
    isEnough ? 'work-row stock' : 'work-row stock blocked',
    picture(icon),
    create(
      'span',
      '',
      name,
      create('small', '', `${t('work.needs', { n: need })} · ${t('work.inBag', { n: bag })} · ${t('work.inStash', { n: stash })}${broken > 0 ? ` · ${t('work.brokenCount', { n: broken })}` : ''}`),
    ),
    create('b', '', isEnough ? '✓' : '!'),
  );
}
