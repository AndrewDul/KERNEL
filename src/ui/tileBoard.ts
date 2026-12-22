import type { Tile, TileView } from '../game/tiles.js';
import { button, create, setText } from './dom.js';
import { projector } from './projector.js';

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

/** Rząd kafelków. Kafelek, który zostaje, nie powstaje od nowa, więc nie miga. */
class TileRow {
  readonly element: HTMLElement;
  readonly #perform: (id: string) => void;
  readonly #hasProjector: boolean;
  readonly #shown = new Map<string, Shown>();

  constructor(className: string, hasProjector: boolean, perform: (id: string) => void) {
    this.element = create('div', className);
    this.#hasProjector = hasProjector;
    this.#perform = perform;
  }

  update(tiles: readonly Tile[], hasKeys: boolean): void {
    const wanted = new Set(tiles.map(({ id }) => id));
    for (const [id, { element }] of this.#shown) {
      if (!wanted.has(id)) {
        element.remove();
        this.#shown.delete(id);
      }
    }
    for (const [index, tile] of tiles.entries()) {
      const shown = this.#shown.get(tile.id) ?? this.#add(tile);
      const { element, key } = shown;
      if (shown.label !== tile.label) {
        shown.label = tile.label;
        const text = element.querySelector<HTMLElement>('.tile-label');
        if (text !== null) {
          setText(text, tile.label);
        }
      }
      if (this.element.children[index] !== element) {
        this.element.insertBefore(element, this.element.children[index] ?? null);
      }
      element.classList.toggle('open', tile.isOpen);
      if (this.#hasProjector) {
        element.setAttribute('aria-expanded', String(tile.isOpen));
      }
      key.hidden = !hasKeys;
      key.textContent = index === 0 ? 'E' : String(index + 1);
    }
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

/** Nazwy obiektów i postaci w pobliżu Pixa, a nad nimi akcje wybranej nazwy. */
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
    const { names, options } = this.#view;
    (options.length > 0 ? options : names)[index]?.perform();
  }

  /** Zwija otwartą nazwę. Zwraca false, gdy nic nie było otwarte. */
  close(): boolean {
    const open = this.#view.names.find(({ isOpen }) => isOpen);
    open?.perform();
    return open !== undefined;
  }
}
