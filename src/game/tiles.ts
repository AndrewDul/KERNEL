import type { TextKey } from '../i18n/index.js';
import type { Interactable, Interactions } from './interactions.js';
import type { Vec2 } from './movement.js';

/** Kafelek na ekranie: nazwa obiektu albo postaci lub jedna z akcji. */
export interface Tile {
  id: string;
  label: TextKey;
  /** Postacie mają zielonkawy odcień, a przedmioty jasny błękit. */
  tone: 'npc' | 'thing';
  /** Nazwa, której akcje teraz widać. */
  isOpen: boolean;
  perform: () => void;
}

export interface TileView {
  names: readonly Tile[];
  /** Akcje otwartego obiektu. */
  options: readonly Tile[];
}

export const NO_TILES: TileView = { names: [], options: [] };

/** Najwięcej nazw widocznych naraz. */
const MOST_NAMES = 4;
/** Otwarty kafelek znika dopiero przy zasięgu większym tyle razy, więc nie miga na granicy. */
const KEEP = 1.5;

export interface TileActions {
  /** Gracz wybrał akcję. */
  choose: (item: Interactable) => void;
  /** Postać z otwartym kafelkiem zatrzymuje się i czeka na wybór. */
  hold: (item: Interactable, isHeld: boolean) => void;
}

/** Kafelki w pobliżu Pixa: najpierw nazwy, a po wybraniu nazwy akcje tego obiektu. */
export class InteractionTiles {
  readonly #interactions: Interactions;
  readonly #actions: TileActions;
  #open: string | undefined;
  #held: Interactable | undefined;
  /** Kolejność nazw z poprzedniej klatki. Kafelek nie może uciec spod palca. */
  #order: string[] = [];

  constructor(interactions: Interactions, actions: TileActions) {
    this.#interactions = interactions;
    this.#actions = actions;
  }

  update(pix: Vec2): TileView {
    const near = new Set(this.#interactions.nearby(pix).map(({ subject }) => subject.id));
    const shown = new Set([...near].slice(0, MOST_NAMES));
    const open = this.#open;
    if (open !== undefined) {
      const isClose = this.#interactions
        .nearby(pix, KEEP)
        .some(({ subject }) => subject.id === open);
      if (isClose) {
        shown.add(open);
      } else {
        this.close();
      }
    }
    const known = this.#order.filter((id) => shown.has(id));
    this.#order = [...known, ...[...shown].filter((id) => !known.includes(id))];
    return {
      names: this.#order.flatMap((id) => this.#name(id)),
      options: this.#open === undefined ? [] : this.#options(this.#open),
    };
  }

  /** Zwija akcje. Zatrzymana postać rusza dalej. */
  close(): void {
    this.#open = undefined;
    const held = this.#held;
    this.#held = undefined;
    if (held !== undefined) {
      this.#actions.hold(held, false);
    }
  }

  /** Gracz chwilowo nie steruje Pixem. Akcje przedmiotu wrócą, a postać może już odejść. */
  suspend(): void {
    if (this.#held !== undefined) {
      this.close();
    }
  }

  #name(id: string): Tile[] {
    const [first] = this.#interactions.of(id);
    if (first === undefined) {
      return [];
    }
    return [
      {
        id,
        label: first.subject.name,
        tone: toneOf(first),
        isOpen: id === this.#open,
        perform: () => {
          this.#toggle(id);
        },
      },
    ];
  }

  #options(id: string): Tile[] {
    return this.#interactions.of(id).flatMap((item) => {
      const label = item.label?.();
      return label === undefined
        ? []
        : [
            {
              id: item.id,
              label,
              tone: toneOf(item),
              isOpen: false,
              perform: () => {
                this.#actions.choose(item);
                this.suspend();
              },
            },
          ];
    });
  }

  #toggle(id: string): void {
    const wasOpen = this.#open === id;
    this.close();
    if (wasOpen) {
      return;
    }
    this.#open = id;
    const person = this.#interactions.of(id).find(({ kind }) => kind === 'npc');
    if (person !== undefined) {
      this.#held = person;
      this.#actions.hold(person, true);
    }
  }
}

function toneOf({ kind }: Interactable): Tile['tone'] {
  return kind === 'npc' ? 'npc' : 'thing';
}
