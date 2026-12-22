import { HEALTH } from '../game/health.js';
import { inventory, type Item } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t } from '../i18n/index.js';
import { button, create, setText } from './dom.js';
import { stageLight } from './projector.js';

/** Kolejność przedmiotów z wzorca. Nieznane przedmioty trafiają na koniec. */
const ORDER = ['battery', 'frag1', 'frag2', 'block', 'cursor', 'notes', 'book', 'module'];
/** Jedenaście rzędów po jedenaście pól. Na telefonie w pionie CSS ukrywa dwie kolumny. */
const TILES = 121;
/** Trzy złote kolumny na przedmioty z misji, tak samo wysokie. */
const QUEST_TILES = 33;

/**
 * Ekwipunek: opis nad siatką przedmiotów, które Pix naprawdę ma. Przedmioty z misji mają
 * osobne złote kolumny, bo nie da się ich użyć, zgubić ani sprzedać.
 */
export class InventoryView {
  readonly element = create('section', 'kernel-bag');
  readonly #state: StoryState;
  readonly #info = create('div', 'kernel-pane kernel-info');
  readonly #grid = create('div', 'kernel-pane kernel-grid');
  readonly #quest = create('div', 'kernel-pane kernel-grid quest');
  readonly #tiles = create('div', 'kernel-tiles', this.#grid, this.#quest);
  readonly #useBattery: () => void;
  #chosen: string | undefined;

  constructor(state: StoryState, useBattery: () => void) {
    this.#state = state;
    this.#useBattery = useBattery;
    this.#info.setAttribute('aria-live', 'polite');
    const name = (): void => {
      this.#grid.setAttribute('aria-label', t('nav.inventory'));
      this.#quest.setAttribute('aria-label', t('inv.questItems'));
    };
    for (const grid of [this.#grid, this.#quest]) {
      grid.setAttribute('role', 'group');
    }
    name();
    this.element.append(this.#info, this.#tiles, stageLight());
    onLanguageChange(() => {
      name();
      if (!this.element.hidden) {
        this.refresh();
      }
    });
  }

  refresh(): void {
    const rank = ({ id }: Item): number =>
      ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length;
    const items = inventory(this.#state).sort((a, b) => rank(a) - rank(b));
    const chosen = items.find(({ id }) => id === this.#chosen) ?? items[0];
    this.#chosen = chosen?.id;
    this.#describe(chosen);

    const scroll = this.#tiles.scrollTop;
    const focused = document.activeElement?.getAttribute('data-item');
    this.#fill(
      this.#grid,
      items.filter(({ isQuest }) => isQuest !== true),
      TILES,
    );
    this.#fill(
      this.#quest,
      items.filter(({ isQuest }) => isQuest === true),
      QUEST_TILES,
    );
    this.#tiles.scrollTop = scroll;
    if (focused !== undefined && focused !== null) {
      this.#tiles
        .querySelector<HTMLElement>(`[data-item="${focused}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  #fill(grid: HTMLElement, items: readonly Item[], size: number): void {
    grid.replaceChildren(
      ...items.map((item) => this.#tile(item)),
      ...Array.from({ length: Math.max(0, size - items.length) }, () => {
        const empty = create('div', 'kernel-tile');
        empty.setAttribute('aria-hidden', 'true');
        return empty;
      }),
    );
  }

  #tile(item: Item): HTMLElement {
    const tile = create('button', 'kernel-tile', picture(item));
    tile.type = 'button';
    tile.dataset['item'] = item.id;
    tile.setAttribute('aria-pressed', String(item.id === this.#chosen));
    const count = item.count > 1 ? `×${String(item.count)}` : '';
    tile.setAttribute('aria-label', `${t(item.key)} ${count}`.trim());
    if (count !== '') {
      tile.append(create('b', '', count));
    }
    tile.addEventListener('click', () => {
      this.#chosen = item.id;
      this.refresh();
    });
    return tile;
  }

  #describe(item: Item | undefined): void {
    this.#info.classList.toggle('quest', item?.isQuest === true);
    const text = create('div', 'kernel-info-text');
    if (item === undefined) {
      text.append(setText(create('p'), 'inv.empty'));
    } else {
      text.append(
        setText(create('h2', 'pane-title'), item.key),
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
      ...(item?.id === 'battery' && this.#state.health < HEALTH.max
        ? [button('glass accent kernel-use', 'inv.use', this.#useBattery)]
        : []),
    );
  }
}

function picture({ icon }: Item): HTMLElement {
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
