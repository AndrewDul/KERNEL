import {
  actionsFor,
  bagEntries,
  NOWHERE,
  type ActionState,
  type BagAction,
  type BagContext,
  type BagEntry,
} from '../game/items/bag.js';
import { CATEGORIES, type Category } from '../game/items/defs.js';
import { itemsIn } from '../game/items/store.js';
import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t, type TextKey } from '../i18n/index.js';
import { button, create, setText, translate } from './dom.js';
import { stageLight } from './projector.js';

/** Kolejność przedmiotów z wzorca. Nieznane przedmioty trafiają na koniec. */
const ORDER = ['battery', 'frag1', 'frag2', 'block', 'cursor', 'notes', 'book', 'module'];
/** Sześć rzędów po siedem pól. Dalsze rzeczy dostają kolejne rzędy, a siatka się przewija. */
const TILES = 42;
/** Dwie złote kolumny na przedmioty z misji, tak samo wysokie. */
const QUEST_TILES = 12;

type Shelf = 'bag' | 'stash';

/** Część gry, która wykonuje czynności wybrane w plecaku. */
const WEAR_NAMES = ['wear.0', 'wear.1', 'wear.2'] as const;

export interface BagActions {
  context: () => BagContext;
  perform: (action: BagAction, entry: BagEntry) => void;
}

/**
 * Ekwipunek: opis i czynności nad siatką przedmiotów, które Pix naprawdę ma. Przedmioty z misji
 * mają osobne złote kolumny. Druga zakładka pokazuje schowek w domu Patcha.
 */
export class InventoryView {
  readonly element = create('section', 'kernel-bag');
  readonly #state: StoryState;
  readonly #actions: BagActions;
  readonly #info = create('div', 'kernel-pane kernel-info');
  readonly #grid = create('div', 'kernel-pane kernel-grid');
  readonly #quest = create('div', 'kernel-pane kernel-grid quest');
  readonly #tiles = create('div', 'kernel-tiles', this.#grid, this.#quest);
  readonly #filter: HTMLButtonElement;
  readonly #choices = create('div', 'kernel-pane kernel-filter-list');
  readonly #shelves: Readonly<Record<Shelf, HTMLButtonElement>>;
  #shelf: Shelf = 'bag';
  #category: Category | undefined;
  #chosen: string | undefined;
  /** Czynność, która czeka na potwierdzenie. */
  #asked: BagAction | undefined;

  constructor(state: StoryState, actions: BagActions) {
    this.#state = state;
    this.#actions = actions;
    this.#info.setAttribute('aria-live', 'polite');
    this.#filter = button('kernel-filter', undefined, () => {
      this.#choices.hidden = !this.#choices.hidden;
    });
    this.#choices.hidden = true;
    this.#choices.append(
      ...[undefined, ...CATEGORIES].map((category) =>
        button('', `cat.${category ?? 'all'}`, () => {
          this.#category = category;
          this.#choices.hidden = true;
          this.refresh();
        }),
      ),
    );
    const shelf = (id: Shelf): HTMLButtonElement =>
      button('kernel-shelf', `inv.${id}`, () => {
        this.show(id);
      });
    this.#shelves = { bag: shelf('bag'), stash: shelf('stash') };
    const name = (): void => {
      this.#grid.setAttribute('aria-label', t(`inv.${this.#shelf}`));
      this.#quest.setAttribute('aria-label', t('inv.questItems'));
    };
    for (const grid of [this.#grid, this.#quest]) {
      grid.setAttribute('role', 'group');
    }
    name();
    this.element.append(
      this.#info,
      create(
        'div',
        'kernel-bar',
        this.#shelves.bag,
        this.#shelves.stash,
        this.#filter,
        this.#choices,
      ),
      this.#tiles,
      stageLight(),
    );
    onLanguageChange(() => {
      name();
      if (!this.element.hidden) {
        this.refresh();
      }
    });
  }

  show(shelf: Shelf): void {
    this.#shelf = shelf;
    this.#asked = undefined;
    this.refresh();
  }

  refresh(): void {
    const rank = ({ key }: BagEntry): number =>
      ORDER.includes(key) ? ORDER.indexOf(key) : ORDER.length;
    const items = bagEntries(this.#state, this.#shelf)
      .filter(({ category }) => this.#category === undefined || category === this.#category)
      .sort(
        (a, b) =>
          rank(a) - rank(b) || CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category),
      );
    const chosen = items.find(({ key }) => key === this.#chosen) ?? items[0];
    if (chosen?.key !== this.#chosen) {
      this.#asked = undefined;
    }
    this.#chosen = chosen?.key;
    this.#describe(chosen);
    for (const [id, tab] of Object.entries(this.#shelves)) {
      tab.setAttribute('aria-pressed', String(id === this.#shelf));
    }
    translate(this.#filter, () => {
      this.#filter.textContent = `${t(`cat.${this.#category ?? 'all'}`)} ▾`;
      this.#filter.title = t('inv.filter');
    });
    for (const [index, choice] of [...this.#choices.children].entries()) {
      choice.setAttribute('aria-pressed', String(CATEGORIES[index - 1] === this.#category));
    }

    const scroll = [this.#grid.scrollTop, this.#quest.scrollTop] as const;
    const focused = document.activeElement?.getAttribute('data-item');
    this.#quest.hidden = this.#shelf === 'stash';
    this.#fill(
      this.#grid,
      items.filter(({ isQuest }) => !isQuest),
      TILES,
    );
    this.#fill(
      this.#quest,
      items.filter(({ isQuest }) => isQuest),
      QUEST_TILES,
    );
    [this.#grid.scrollTop, this.#quest.scrollTop] = scroll;
    if (focused !== undefined && focused !== null) {
      this.#tiles
        .querySelector<HTMLElement>(`[data-item="${focused}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  #fill(grid: HTMLElement, items: readonly BagEntry[], size: number): void {
    grid.replaceChildren(
      ...items.map((item) => this.#tile(item)),
      ...Array.from({ length: Math.max(0, size - items.length) }, () => {
        const empty = create('div', 'kernel-tile');
        empty.setAttribute('aria-hidden', 'true');
        return empty;
      }),
    );
  }

  #tile(item: BagEntry): HTMLElement {
    const tile = create('button', 'kernel-tile', picture(item));
    tile.type = 'button';
    tile.dataset['item'] = item.key;
    if (item.wear !== undefined && this.#isKnown(item)) {
      tile.dataset['wear'] = String(item.wear);
    }
    tile.setAttribute('aria-pressed', String(item.key === this.#chosen));
    const count = item.count > 1 ? `×${String(item.count)}` : '';
    tile.setAttribute('aria-label', `${t(item.name)} ${count}`.trim());
    if (count !== '') {
      tile.append(create('b', '', count));
    }
    tile.addEventListener('click', () => {
      this.#chosen = item.key;
      this.#asked = undefined;
      this.refresh();
    });
    return tile;
  }

  /** Miernik pokazuje stan każdej części od razu, a bez niego trzeba ją zbadać. */
  #isKnown({ uid }: BagEntry): boolean {
    const { all } = this.#state.bin.store;
    return (
      (uid !== undefined && all[uid]?.isKnown === true) ||
      Object.values(all).some(({ def }) => def === 'multimeter')
    );
  }

  #describe(item: BagEntry | undefined): void {
    this.#info.classList.toggle('quest', item?.isQuest === true);
    const text = create('div', 'kernel-info-text');
    if (item === undefined) {
      text.append(
        setText(create('p'), this.#category === undefined ? 'inv.empty' : 'inv.none'),
      );
    } else {
      text.append(
        setText(create('h2', 'pane-title'), item.name),
        ...this.#condition(item),
        setText(create('p'), item.description, item.values),
      );
    }
    const bits = create(
      'p',
      'kernel-bits',
      chip(),
      setText(create('span'), 'inv.bitsCount', { n: this.#state.bits }),
    );
    this.#info.replaceChildren(
      create('div', 'kernel-info-picture', ...(item === undefined ? [] : [picture(item)])),
      text,
      bits,
      ...(item === undefined ? [] : [this.#buttons(item)]),
    );
  }

  /** Linijka o stanie rzeczy i o tym, ile części ma jeszcze w środku. */
  #condition(item: BagEntry): HTMLElement[] {
    const { uid, wear } = item;
    const own = uid === undefined ? undefined : this.#state.bin.store.all[uid];
    if (uid === undefined || own === undefined || wear === undefined) {
      return [];
    }
    const inside = itemsIn(this.#state.bin.store, 'device').filter(
      ([, { at }]) => at.in === 'device' && at.owner === uid,
    ).length;
    const key: TextKey =
      own.isWreck === true
        ? 'wear.wreck'
        : this.#isKnown(item)
          ? WEAR_NAMES[wear]
          : 'wear.unknown';
    const line = create('p', 'kernel-wear', setText(create('span'), key));
    line.dataset['wear'] = this.#isKnown(item) ? String(wear) : 'unknown';
    if (own.off !== undefined && inside > 0) {
      line.append(' · ', setText(create('span'), 'inv.parts', { n: inside }));
    }
    return [line];
  }

  #buttons(item: BagEntry): HTMLElement {
    const context = this.#actions.context();
    const box = create('div', 'kernel-actions');
    if (this.#asked !== undefined) {
      const asked = actionsFor(this.#state, item, context, this.#shelf).find(
        ({ id }) => id === this.#asked,
      );
      if (asked !== undefined && asked.reason === undefined) {
        const isSale = asked.id === 'sell';
        box.append(
          setText(create('p'), isSale ? 'act.confirmSell' : 'act.confirmDrop', {
            n: asked.value ?? 0,
          }),
          button('glass danger', 'act.yes', () => {
            this.#asked = undefined;
            this.#actions.perform(asked.id, item);
            this.refresh();
          }),
          button('glass', 'act.no', () => {
            this.#asked = undefined;
            this.refresh();
          }),
        );
        return box;
      }
      this.#asked = undefined;
    }
    const reason = create('p', 'kernel-reason');
    const list = actionsFor(this.#state, item, context, this.#shelf);
    box.append(...list.map((action) => this.#button(action, item, reason)), reason);
    return box;
  }

  #button(action: ActionState, item: BagEntry, reason: HTMLElement): HTMLElement {
    const { id, reason: why, value } = action;
    const isPriced = id === 'sell' && value !== undefined && why === undefined;
    const element = button('glass', undefined, () => {
      if (why !== undefined) {
        // Niedostępna czynność tłumaczy, czego brakuje, zamiast milczeć.
        setText(reason, why);
        reason.classList.add('on');
        return;
      }
      if (id === 'sell' || id === 'drop') {
        this.#asked = id;
        this.refresh();
        return;
      }
      this.#actions.perform(id, item);
      this.refresh();
    });
    element.append(
      setText(create('span'), isPriced ? 'act.sellFor' : `act.${id}`, { n: value ?? 0 }),
    );
    element.dataset['action'] = id;
    element.classList.toggle('off', why !== undefined);
    element.setAttribute('aria-disabled', String(why !== undefined));
    if (why !== undefined) {
      element.title = t(why);
    }
    return element;
  }
}

/** Plecak bez gry pod spodem: czynności nic nie robią. */
export const NO_ACTIONS: BagActions = { context: () => NOWHERE, perform: () => undefined };

function picture({ icon }: BagEntry): HTMLElement {
  if (icon === undefined) {
    return create('span');
  }
  const image = create('img');
  image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
  image.alt = '';
  image.draggable = false;
  return image;
}

/** Zielony układ scalony przy liczbie Bits, tak jak na wzorcu. */
function chip(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute(
    'd',
    'M5 5h14v14H5zM9 9h6v6H9zM8 5V1.5M12 5V1.5M16 5V1.5M8 22.5V19M12 22.5V19M16 22.5V19M5 8H1.5M5 12H1.5M5 16H1.5M22.5 8H19M22.5 12H19M22.5 16H19',
  );
  svg.append(path);
  return svg;
}
