import { quests, type Progress, type Quest, type QuestId, type Task } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, type TextKey } from '../i18n/index.js';
import { create, setText } from './dom.js';
import { holoButton, INK, setHoloText } from './holo.js';

export interface Tracking {
  isTracked: (quest: QuestId) => boolean;
  toggle: (quest: QuestId) => void;
}

type Kind = Quest['kind'];
const GROUPS = { main: 'quests.main', side: 'quests.side' } as const;
const TYPES = { main: 'quests.typeMain', side: 'quests.typeSide' } as const;
/** Zadania, które są częścią poprzedniego celu, a nie osobnym polem do odhaczenia. */
const DETAILS: ReadonlySet<TextKey> = new Set<TextKey>(['task.blocks', 'side.catsFollow']);

/** Dziennik misji: lista po lewej, opis i cele wybranej misji po prawej. */
export class QuestView {
  readonly element = create('section', 'kernel-quests');
  readonly #state: StoryState;
  readonly #tracking: Tracking;
  readonly #list = create('div', 'kernel-list');
  readonly #details = create('div', 'kernel-details');
  readonly #track: HTMLButtonElement;
  readonly #open: Record<Kind, boolean> = { main: true, side: true };
  #chosen: QuestId = 'escape';

  constructor(state: StoryState, tracking: Tracking) {
    this.#state = state;
    this.#tracking = tracking;
    this.#track = holoButton('quests.track', INK.continue, false, () => {
      tracking.toggle(this.#chosen);
      this.refresh();
    });
    this.#track.classList.add('kernel-track');
    this.element.append(this.#list, this.#details, this.#track);
    onLanguageChange(() => {
      if (!this.element.hidden) {
        this.refresh();
      }
    });
  }

  get holograms(): HTMLElement[] {
    return [this.#track];
  }

  refresh(): void {
    const all = quests(this.#state);
    const chosen = all.find(({ id }) => id === this.#chosen) ?? all[0];
    if (chosen === undefined) {
      return;
    }
    if (chosen.id !== this.#chosen) {
      this.#chosen = chosen.id;
    }
    const scroll = [this.#list.scrollTop, this.#details.scrollTop] as const;
    const focused = document.activeElement?.getAttribute('data-row');
    this.#list.replaceChildren(
      setText(create('h2'), 'nav.quests'),
      ...this.#group('main', all),
      ...this.#group('side', all),
    );
    this.#details.replaceChildren(...describe(chosen));
    [this.#list.scrollTop, this.#details.scrollTop] = scroll;
    if (focused !== undefined && focused !== null) {
      this.#list
        .querySelector<HTMLElement>(`[data-row="${focused}"]`)
        ?.focus({ preventScroll: true });
    }
    const isTracked = this.#tracking.isTracked(chosen.id);
    setHoloText(this.#track, isTracked ? 'quests.tracking' : 'quests.track');
    this.#track.setAttribute('aria-pressed', String(isTracked));
    this.#track.hidden = chosen.isDone;
  }

  #group(kind: Kind, all: readonly Quest[]): HTMLElement[] {
    const isOpen = this.#open[kind];
    const header = this.#row(kind, GROUPS[kind], () => {
      this.#open[kind] = !isOpen;
    });
    header.classList.add('kernel-group');
    header.setAttribute('aria-expanded', String(isOpen));
    if (!isOpen) {
      return [header];
    }
    const rows = all
      .filter((quest) => quest.kind === kind)
      .map(({ id, title, tasks, isDone }) => {
        const row = this.#row(id, title, () => {
          this.#chosen = id;
          this.#details.scrollTop = 0;
        });
        row.classList.toggle('done', isDone);
        if (id === this.#chosen) {
          row.setAttribute('aria-current', 'true');
        }
        const progress = kind === 'side' ? tasks.find((task) => task.progress)?.progress : undefined;
        if (isDone) {
          row.append(create('span', '', '✓'));
        } else if (progress !== undefined) {
          row.append(create('span', '', count(progress)));
        }
        return row;
      });
    return [
      header,
      ...(rows.length > 0 ? rows : [setText(create('p', 'kernel-empty'), 'quests.none')]),
    ];
  }

  #row(id: string, key: TextKey, onClick: () => void): HTMLButtonElement {
    const row = create('button', '', setText(create('span'), key));
    row.type = 'button';
    row.dataset['row'] = id;
    row.addEventListener('click', () => {
      onClick();
      this.refresh();
    });
    return row;
  }
}

const count = ({ n, total }: Progress): string => `${String(n)}/${String(total)}`;

function describe({ kind, title, description, tasks }: Quest): HTMLElement[] {
  const goals = create('ul', 'kernel-goals');
  // Pogrubiony jest pierwszy cel, którego Pix jeszcze nie wykonał.
  const current = tasks.find(({ isDone }) => !isDone);
  for (const task of tasks) {
    const last = goals.lastElementChild;
    if (DETAILS.has(task.key) && last !== null) {
      last.append(...detail(task));
    } else {
      goals.append(goal(task, task === current));
    }
  }
  return [
    setText(create('p', 'kernel-type'), TYPES[kind]),
    setText(create('h2'), title),
    setText(create('p'), description),
    setText(create('h3'), 'quests.goals'),
    goals,
  ];
}

/** Pole wykonania jest tylko do odczytu. */
function goal(task: Task, isCurrent: boolean): HTMLElement {
  const box = create('i', '', task.isDone ? '✓' : '');
  box.setAttribute('role', 'checkbox');
  box.setAttribute('aria-checked', String(task.isDone));
  box.setAttribute('aria-disabled', 'true');
  const text = setText(create('span'), task.key, task.values);
  const item = create('li', task.isDone ? 'done' : isCurrent ? 'current' : '', box, text);
  if (task.progress !== undefined) {
    item.append(...bars(task.progress, create('span', '', count(task.progress))));
  }
  return item;
}

function detail(task: Task): HTMLElement[] {
  const label = setText(create('span'), task.key, task.values);
  return task.progress === undefined
    ? [create('p', 'kernel-counter', label)]
    : bars(task.progress, label, create('span', '', count(task.progress)));
}

function bars(progress: Progress, ...label: HTMLElement[]): HTMLElement[] {
  const parts = Array.from({ length: progress.total }, (_, index) =>
    create('i', index < progress.n ? 'on' : ''),
  );
  return [create('p', 'kernel-counter', ...label), create('div', 'kernel-bars', ...parts)];
}
