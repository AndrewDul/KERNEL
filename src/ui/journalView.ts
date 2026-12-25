import { DOCS, MEMORY_COUNT, type DocId } from '../game/story/arc.js';
import { drawDoc, SHEET } from '../game/story/docPicture.js';
import {
  journalSubjects,
  type JournalEntry,
  type JournalSection,
  type JournalSubject,
} from '../game/story/journal.js';
import { quests } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t } from '../i18n/index.js';
import { create, setText } from './dom.js';
import { scanReport } from './scanPanel.js';
import { groupRow, row, SplitPane } from './splitPane.js';

/** Działy w kolejności listy. Pusty dział jest ukryty, dopóki Pix nic w nim nie ma. */
const SECTIONS = {
  memory: 'journal.memory',
  documents: 'journal.documents',
  places: 'journal.places',
  characters: 'journal.characters',
  items: 'journal.items',
  devices: 'journal.devices',
  components: 'journal.components',
} as const satisfies Record<JournalSection, string>;

/** Te działy pojawiają się dopiero z pierwszym wpisem, żeby nie zapowiadać fabuły. */
const SECRET: ReadonlySet<JournalSection> = new Set<JournalSection>(['memory', 'documents']);
const SEEN_KEY = 'kernel-3d-journal-seen';

/** Dziennik: rozwijane działy z tym, co Pix już odkrył, a obok wpisy o wybranym haśle. */
export class JournalView {
  readonly #state: StoryState;
  readonly #pane = new SplitPane('nav.journal', 'kernel-journal');
  readonly #open = new Set<JournalSection>(['memory', 'documents', 'places']);
  /** Liczba wpisów, które gracz już przeczytał w każdym haśle. */
  readonly #seen: Record<string, number>;
  #chosen: string | undefined;

  constructor(state: StoryState) {
    this.#state = state;
    this.#seen = loadSeen();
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
        : this.#describe(chosen),
    );
  }

  /** Hasło ma wpisy, których gracz jeszcze nie otworzył. */
  #fresh({ id, entries }: JournalSubject): number {
    return Math.max(0, entries.length - (this.#seen[id] ?? 0));
  }

  #section(
    section: JournalSection,
    key: (typeof SECTIONS)[JournalSection],
    all: readonly JournalSubject[],
  ): HTMLElement[] {
    const subjects = all.filter((subject) => subject.section === section);
    if (subjects.length === 0 && SECRET.has(section)) {
      return [];
    }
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
    const rows = subjects.map((subject) => {
      const { id, title, icon } = subject;
      const element = row(`subject-${id}`, title, () => {
        this.#chosen = id;
        this.#pane.open(id);
        this.refresh();
      });
      if (icon !== undefined) {
        element.prepend(picture(icon));
      }
      if (this.#fresh(subject) > 0) {
        element.append(create('i', 'new'));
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

  /** Najpierw cel i nowe wiadomości, potem szczegóły, a na końcu wcześniejsze wpisy. */
  #describe(subject: JournalSubject): HTMLElement[] {
    const { id, title, icon, entries, salvage, quest, doc, hasMemory } = subject;
    const fresh = this.#fresh(subject);
    this.#remember(id, entries.length);
    const article = (entry: JournalEntry, isFresh: boolean): HTMLElement => {
      const text = setText(create('p'), entry.text);
      // Wpis o tej samej nazwie co hasło nie powtarza nagłówka.
      return create(
        'article',
        isFresh ? 'fresh' : '',
        ...(t(entry.title) === t(title) ? [] : [setText(create('h3'), entry.title)]),
        text,
      );
    };
    const ordered = [...entries].reverse();
    // Nowe wpisy stoją osobno, a przy pierwszym czytaniu najnowszy i tak jest na górze.
    const news = ordered.slice(0, Math.max(1, fresh));
    const older = ordered.slice(news.length);
    const aim = quest === undefined ? undefined : this.#aim(quest);
    return [
      create(
        'header',
        'kernel-head',
        ...(icon === undefined ? [] : [picture(icon)]),
        setText(create('h2', 'pane-title'), title),
      ),
      ...(aim === undefined ? [] : [create('p', 'kernel-aim', t('journal.aim', { x: aim }))]),
      ...(hasMemory === true ? [this.#sockets()] : []),
      ...news.map((entry) => article(entry, fresh > 0)),
      ...(doc === undefined ? [] : [docPicture(doc)]),
      ...(salvage === undefined
        ? []
        : [
            create(
              'article',
              '',
              setText(create('h3'), 'know.uses'),
              salvage.uses.length === 0
                ? setText(create('p'), 'know.unknown')
                : create('ul', 'kernel-uses', ...salvage.uses.map((use) => setText(create('li'), `use.${use}`))),
            ),
            setText(create('p', 'kernel-owned'), salvage.owned > 0 ? 'journal.owned' : 'journal.notOwned', {
              n: salvage.owned,
            }),
          ]),
      ...(older.length === 0
        ? []
        : [
            setText(create('h3', 'kernel-older'), 'journal.older'),
            ...older.map((entry) => article(entry, false)),
          ]),
      ...(hasMemory === true ? [setText(create('h3', 'kernel-older'), 'journal.readScan'), ...scanReport()] : []),
    ];
  }

  #aim(quest: NonNullable<JournalSubject['quest']>): string | undefined {
    const task = quests(this.#state)
      .find(({ id }) => id === quest)
      ?.tasks.find(({ isDone }) => !isDone);
    if (task === undefined) {
      return undefined;
    }
    const { key, values, progress } = task;
    return `${t(key, values)}${progress === undefined ? '' : ` ${String(progress.n)}/${String(progress.total)}`}`;
  }

  #sockets(): HTMLElement {
    const { memories } = this.#state.arc;
    return create(
      'div',
      'kernel-sockets',
      ...Array.from({ length: MEMORY_COUNT }, (_, index) =>
        create('span', '', t(memories.includes(index + 1) ? 'journal.memorySlotFound' : 'journal.memorySlot', { n: index + 1 })),
      ),
    );
  }

  #remember(id: string, count: number): void {
    if (!this.element.hidden && this.#seen[id] !== count) {
      this.#seen[id] = count;
      try {
        window.localStorage.setItem(SEEN_KEY, JSON.stringify(this.#seen));
      } catch {
        // Bez zapisu znacznik nowości wróci po ponownym otwarciu gry.
      }
    }
  }
}

function loadSeen(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(SEEN_KEY) ?? '{}');
    return Object.fromEntries(
      Object.entries(typeof saved === 'object' && saved !== null ? saved : {}).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    );
  } catch {
    return {};
  }
}

/** Wydruk w powiększeniu. Rysuje się od nowa w bieżącym języku. */
function docPicture(doc: DocId): HTMLElement {
  const canvas = create('canvas', 'kernel-picture');
  const scale = 2;
  canvas.width = SHEET.width * scale;
  canvas.height = SHEET.height * scale;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', t(`inv.${DOCS.find((id) => id === doc) ?? 'empPlan'}`));
  const paint = canvas.getContext('2d');
  if (paint !== null) {
    paint.scale(scale, scale);
    drawDoc(paint, doc);
  }
  return canvas;
}

function picture(icon: string): HTMLImageElement {
  const image = create('img');
  image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
  image.alt = '';
  image.draggable = false;
  return image;
}
