import type { Tile, TileView } from '../game/tiles.js';
import { t } from '../i18n/index.js';
import { button, create, setText, translate } from './dom.js';
import { projector } from './projector.js';
import { tilePages } from './tilePages.js';

interface Shown {
  element: HTMLButtonElement;
  key: HTMLElement;
  label: string;
}

const PROJECTOR = {
  width: 160,
  height: 34,
  x: 80,
  y: 27,
  radius: 24,
  spread: 76,
  top: 0,
  rays: 17,
} as const;

/** Najwięcej rzędów nazw i akcji na komputerze. Dalsze kafelki są pod trzema kropkami. */
const NAME_LINES = 2;
const OPTION_LINES = 3;

/** Na ekranie dotykowym linia ma jeden rząd i przesuwa się ją palcem. */
const touch = window.matchMedia('(hover: none) and (pointer: coarse)');

/**
 * Linia kafelków. Kafelek, który zostaje, nie powstaje od nowa, więc nie miga, a przesuwana
 * linia nie ucieka spod palca.
 */
class TileRow {
  readonly element: HTMLElement;
  readonly #perform: (id: string) => void;
  readonly #hasProjector: boolean;
  readonly #shown = new Map<string, Shown>();
  readonly #back = this.#more(-1);
  readonly #forward = this.#more(1);
  #tiles: readonly Tile[] = [];
  #hasKeys = false;
  #page = 0;
  /** Kafelki widoczne na bieżącej stronie, w kolejności klawiszy. */
  #visible: readonly Tile[] = [];

  constructor(className: string, hasProjector: boolean, perform: (id: string) => void) {
    this.element = create('div', `tile-row ${className}`);
    this.element.append(this.#back, this.#forward);
    this.#hasProjector = hasProjector;
    this.#perform = perform;
    this.element.addEventListener('scroll', () => {
      this.#fade();
    });
  }

  get visible(): readonly Tile[] {
    return this.#visible;
  }

  update(tiles: readonly Tile[], hasKeys: boolean): void {
    const wanted = new Set(tiles.map(({ id }) => id));
    let isNew = true;
    for (const [id, { element }] of this.#shown) {
      if (wanted.has(id)) {
        isNew = false;
      } else {
        element.remove();
        this.#shown.delete(id);
      }
    }
    for (const [index, tile] of tiles.entries()) {
      const shown = this.#shown.get(tile.id) ?? this.#add(tile);
      const { element } = shown;
      if (shown.label !== tile.label) {
        shown.label = tile.label;
        const text = element.querySelector<HTMLElement>('.tile-label');
        if (text !== null) {
          setText(text, tile.label);
        }
      }
      // Pierwszym dzieckiem linii są trzy kropki prowadzące wstecz.
      if (this.element.children[index + 1] !== element) {
        this.element.insertBefore(element, this.element.children[index + 1] ?? null);
      }
      element.classList.toggle('open', tile.isOpen);
      if (this.#hasProjector) {
        element.setAttribute('aria-expanded', String(tile.isOpen));
      }
    }
    this.#tiles = tiles;
    this.#hasKeys = hasKeys;
    if (isNew) {
      // Zupełnie inne kafelki, na przykład akcje innego obiektu, zaczynają się od początku.
      this.#page = 0;
      this.element.scrollLeft = 0;
    }
    this.layout();
  }

  /** Dzieli kafelki na strony. Wywoływać też po zmianie rozmiaru okna. */
  layout(): void {
    const items = this.#tiles.flatMap((tile) => {
      const shown = this.#shown.get(tile.id);
      return shown === undefined ? [] : [{ tile, ...shown }];
    });
    this.element.hidden = items.length === 0;
    for (const { element, key } of items) {
      element.hidden = false;
      key.hidden = !this.#hasKeys;
    }
    const isPaged = !touch.matches;
    this.#back.hidden = !isPaged;
    this.#forward.hidden = !isPaged;
    const pages = isPaged
      ? tilePages(
          items.map(({ element }) => element.offsetWidth),
          {
            width: this.element.clientWidth,
            gap: Number.parseFloat(getComputedStyle(this.element).columnGap) || 0,
            lines: this.#hasProjector ? NAME_LINES : OPTION_LINES,
            more: this.#forward.offsetWidth,
          },
        )
      : [items.map((_, index) => index)];
    this.#page = Math.min(this.#page, pages.length - 1);
    const page = new Set(pages[this.#page]);
    this.#back.hidden = this.#page === 0;
    this.#forward.hidden = this.#page === pages.length - 1;
    const visible = items.filter((_, index) => page.has(index));
    for (const [index, { element }] of items.entries()) {
      element.hidden = !page.has(index);
    }
    for (const [index, { key }] of visible.entries()) {
      key.textContent = index === 0 ? 'E' : String(index + 1);
      key.hidden = !this.#hasKeys || index > 8;
    }
    this.#visible = visible.map(({ tile }) => tile);
    this.#fade();
  }

  /** Przy krawędzi, za którą są jeszcze kafelki, linia zanika. */
  #fade(): void {
    const { scrollLeft, scrollWidth, clientWidth } = this.element;
    this.element.classList.toggle('more-before', scrollLeft > 4);
    this.element.classList.toggle('more-after', scrollLeft + clientWidth < scrollWidth - 4);
  }

  /** Kafelek z trzema kropkami przesuwa linię o stronę wstecz albo dalej. */
  #more(step: 1 | -1): HTMLButtonElement {
    const element = button('tile tile-more', undefined, () => {
      this.#page = Math.max(0, this.#page + step);
      this.layout();
    });
    element.hidden = true;
    element.append(create('span', 'tile-face', '…'));
    translate(element, () => {
      const name = t(step > 0 ? 'hud.tilesNext' : 'hud.tilesBack');
      element.setAttribute('aria-label', name);
      element.title = name;
    });
    return element;
  }

  #add({ id, label, tone }: Tile): Shown {
    const element = button('tile', undefined, () => {
      this.#perform(id);
    });
    element.dataset['tone'] = tone;
    const key = create('kbd', 'for-mouse');
    element.append(
      create('span', 'tile-face', key, setText(create('span', 'tile-label'), label)),
      ...(this.#hasProjector ? [projector(PROJECTOR)] : []),
    );
    const shown = { element, key, label };
    this.#shown.set(id, shown);
    return shown;
  }
}

/** Dolna linia: wszystko w pobliżu Pixa. Górna linia: akcje wybranego obiektu albo postaci. */
export class TileBoard {
  readonly element: HTMLElement;
  readonly #names: TileRow;
  readonly #options: TileRow;
  #view: TileView = { names: [], options: [] };
  #key = '';

  constructor() {
    this.#names = new TileRow('tile-names', true, (id) => {
      this.#view.names.find((tile) => tile.id === id)?.perform();
    });
    this.#options = new TileRow('tile-options', false, (id) => {
      this.#view.options.find((tile) => tile.id === id)?.perform();
    });
    this.element = create('div', 'tiles', this.#options.element, this.#names.element);
    new ResizeObserver(() => {
      this.#options.layout();
      this.#names.layout();
    }).observe(this.element);
  }

  update(view: TileView): void {
    this.#view = view;
    const key = [...view.names, ...view.options]
      .map(({ id, label, isOpen }) => `${id}:${label}:${String(isOpen)}`)
      .join();
    if (key === this.#key) {
      return;
    }
    this.#key = key;
    const hasOptions = view.options.length > 0;
    this.#names.update(view.names, !hasOptions);
    this.#options.update(view.options, hasOptions);
  }

  /** Klawisze wybierają akcje, a gdy żadna nazwa nie jest otwarta, nazwy. */
  act(index: number): void {
    const row = this.#view.options.length > 0 ? this.#options : this.#names;
    row.visible[index]?.perform();
  }

  /** Zwija otwartą nazwę. Zwraca false, gdy nic nie było otwarte. */
  close(): boolean {
    const open = this.#view.names.find(({ isOpen }) => isOpen);
    open?.perform();
    return open !== undefined;
  }
}
