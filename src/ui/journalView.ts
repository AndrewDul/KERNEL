import {
  journalSubjects,
  type JournalSection,
  type JournalSubject,
} from '../game/story/journal.js';
import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t } from '../i18n/index.js';
import { create, setText } from './dom.js';
import { groupRow, row, SplitPane } from './splitPane.js';

const SECTIONS = {
  places: 'journal.places',
  characters: 'journal.characters',
  items: 'journal.items',
} as const satisfies Record<JournalSection, string>;

/** Dziennik: rozwijane działy z tym, co Pix już odkrył, a obok wpisy o wybranym haśle. */
export class JournalView {
  readonly #state: StoryState;
  readonly #pane = new SplitPane('nav.journal', 'kernel-journal');
  readonly #open = new Set<JournalSection>(['places']);
  #chosen: string | undefined;

  constructor(state: StoryState) {
    this.#state = state;
    onLanguageChange(() => {
      if (!this.element.hidden) {
        this.refresh();
      }
    });
  }

  get element(): HTMLElement {
    return this.#pane.element;
  }

  refresh(): void {
    const subjects = journalSubjects(this.#state);
    const chosen = subjects.find(({ id }) => id === this.#chosen) ?? subjects[0];
    this.#chosen = chosen?.id;
    this.#pane.update(
      Object.entries(SECTIONS).flatMap(([section, key]) =>
        this.#section(section as JournalSection, key, subjects),
      ),
      chosen === undefined
        ? [setText(create('p', 'kernel-empty'), 'journal.empty')]
        : describe(chosen),
    );
  }

  #section(
    section: JournalSection,
    key: (typeof SECTIONS)[JournalSection],
    all: readonly JournalSubject[],
  ): HTMLElement[] {
    const isOpen = this.#open.has(section);
    const header = groupRow(section, key, isOpen, () => {
      if (isOpen) {
        this.#open.delete(section);
      } else {
        this.#open.add(section);
      }
      this.refresh();
    });
    if (!isOpen) {
      return [header];
    }
    const rows = all
      .filter((subject) => subject.section === section)
      .map(({ id, title, icon }) => {
        const element = row(`subject-${id}`, title, () => {
          this.#chosen = id;
          this.#pane.showTop();
          this.refresh();
        });
        if (icon !== undefined) {
          element.prepend(picture(icon));
        }
        if (id === this.#chosen) {
          element.setAttribute('aria-current', 'true');
        }
        return element;
      });
    return [
      header,
      ...(rows.length > 0 ? rows : [setText(create('p', 'kernel-empty'), 'journal.none')]),
    ];
  }
}

function describe({ title, icon, entries }: JournalSubject): HTMLElement[] {
  return [
    ...(icon === undefined ? [] : [picture(icon)]),
    setText(create('h2', 'pane-title'), title),
    create('span', 'pane-line'),
    ...entries.map((entry) => {
      const text = setText(create('p'), entry.text);
      // Wpis o tej samej nazwie co hasło nie powtarza nagłówka.
      return t(entry.title) === t(title)
        ? create('article', '', text)
        : create('article', '', setText(create('h3'), entry.title), text);
    }),
  ];
}

function picture(icon: string): HTMLImageElement {
  const image = create('img');
  image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
  image.alt = '';
  image.draggable = false;
  return image;
}
