import { t, type TextKey, type TextValues } from '../i18n/index.js';
import type { FreeArea } from '../game/framing.js';
import { button, create, setHidden } from './dom.js';

export interface PanelCard {
  id: string;
  icon?: string;
  title: string;
  note?: string;
  /** Cena albo krótki stan po prawej stronie. */
  value?: string;
  tone?: 'good' | 'bad' | 'rare';
  isOn?: boolean;
  /** Powód, dla którego nie da się wybrać. Karta zostaje widoczna. */
  off?: string;
}

export interface PanelButton {
  id: string;
  label: string;
  off?: string | undefined;
  tone?: 'main';
}

/** Półka z drobnymi kafelkami obok panelu, na przykład koszyk. Naciśnięcie kafelka z `id` wywołuje `drop`. */
export interface PanelTray {
  title: string;
  empty: string;
  /** Wiersze z ceną zamiast samych obrazków. */
  isList?: boolean;
  /** Podsumowanie pod wierszami: nazwa i kwota. */
  total?: readonly [string, string];
  items: readonly { id?: string; icon: string; name: string; n: number; note?: string; value?: string }[];
}

export interface PanelView {
  title: string;
  status?: string | undefined;
  tabs?: readonly { id: string; label: string }[];
  tab?: string;
  cards?: readonly PanelCard[];
  /** Tabela porównania: nazwa, teraz, potem. */
  facts?: readonly (readonly [string, string, string?])[];
  note?: string | undefined;
  trays?: readonly PanelTray[];
  /** Zostawia miejsce na podgląd modelu, który rysuje świat za panelem. */
  buttons: readonly PanelButton[];
}

export interface PanelActions {
  pick: (id: string) => void;
  tab?: (id: string) => void;
  /** Zdejmuje rzecz z półki obok panelu. */
  drop?: (id: string) => void;
  /** Przycisk na dole. `close` zamyka panel. */
  press: (id: string) => void;
  /** Przeciąganie po scenie obraca podgląd, a kółko go przybliża. */
  turn?: (dx: number, dy: number) => void;
  zoom?: (factor: number) => void;
}

/** Hologram z listą kart, porównaniem i przyciskami: menu gospody, sklep, łódka i pracownia. */
export class VillagePanel {
  readonly element = create('div', 'vp');
  readonly #stage = create('div', 'vp-stage');
  readonly #pane = create('section', 'glass vp-pane');
  readonly #side = create('aside', 'glass vp-side');
  readonly #body = create('div', 'vp-body');
  #actions: PanelActions | undefined;
  #scroll = 0;
  #drag: { id: number; x: number; y: number } | undefined;

  constructor() {
    this.element.append(this.#stage, this.#side, this.#pane);
    this.element.hidden = true;
    this.#pane.setAttribute('role', 'dialog');
    this.#stage.addEventListener('pointerdown', (event) => {
      this.#drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      this.#stage.setPointerCapture(event.pointerId);
    });
    this.#stage.addEventListener('pointermove', (event) => {
      const drag = this.#drag;
      if (drag?.id === event.pointerId) {
        this.#actions?.turn?.((event.clientX - drag.x) / 200, (event.clientY - drag.y) / 200);
        drag.x = event.clientX;
        drag.y = event.clientY;
      }
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.#stage.addEventListener(end, () => {
        this.#drag = undefined;
      });
    }
    this.element.addEventListener('wheel', (event) => {
      if (event.target === this.#stage) {
        this.#actions?.zoom?.(event.deltaY > 0 ? 1.12 : 0.89);
      }
    }, { passive: true });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  /** Wolna część ekranu obok panelu, od −1 do 1. */
  get area(): FreeArea {
    const box = this.#pane.getBoundingClientRect();
    const { innerWidth: w, innerHeight: h } = window;
    if (box.width === 0) {
      return { left: -1, right: 1, bottom: -0.94, top: 0.94 };
    }
    return box.width > w * 0.8
      ? { left: -1, right: 1, bottom: 1 - (2 * box.top) / h, top: 0.94 }
      : { left: this.#side.hidden ? -1 : (2 * this.#side.getBoundingClientRect().right) / w - 1, right: (2 * box.left) / w - 1, bottom: -0.94, top: 0.94 };
  }

  show(view: PanelView, actions: PanelActions): void {
    this.#actions = actions;
    this.#scroll = this.isOpen ? this.#body.scrollTop : 0;
    setHidden(this.element, false);
    this.#pane.setAttribute('aria-label', view.title);
    const head = create('header', 'vp-head', create('h2', '', view.title));
    if (view.status !== undefined) {
      head.append(create('p', 'vp-status', view.status));
    }
    this.#pane.replaceChildren(head);
    if (view.tabs !== undefined && view.tabs.length > 1) {
      const tabs = create('nav', 'vp-tabs');
      for (const { id, label } of view.tabs) {
        const tab = button(`vp-tab${id === view.tab ? ' on' : ''}`, undefined, () => {
          this.#scroll = 0;
          this.#body.scrollTop = 0;
          actions.tab?.(id);
        });
        tab.textContent = label;
        tabs.append(tab);
      }
      this.#pane.append(tabs);
    }
    this.#body.replaceChildren();
    for (const card of view.cards ?? []) {
      this.#body.append(this.#card(card, actions));
    }
    if (view.cards !== undefined || view.facts !== undefined || view.note !== undefined) {
      this.#pane.append(this.#body);
    }
    if (view.facts !== undefined && view.facts.length > 0) {
      const table = create('dl', 'vp-facts');
      for (const [name, now, next] of view.facts) {
        const value = create('dd', '', now);
        if (next !== undefined) {
          value.append(' → ', create('b', '', next));
        }
        table.append(create('dt', '', name), value);
      }
      this.#pane.append(table);
    }
    if (view.note !== undefined) {
      this.#pane.append(create('p', 'vp-note', view.note));
    }
    const row = create('footer', 'vp-buttons');
    for (const { id, label, off, tone } of view.buttons) {
      const element = button(`glass vp-button${tone === 'main' ? ' main' : ''}`, undefined, () => {
        actions.press(id);
      });
      element.textContent = label;
      if (off !== undefined) {
        element.disabled = true;
        element.title = off;
        element.append(create('small', '', off));
      }
      row.append(element);
    }
    this.#pane.append(row);
    this.#side.replaceChildren(...(view.trays ?? []).map((tray) => this.#tray(tray, actions)));
    setHidden(this.#side, view.trays === undefined);
    this.#body.scrollTop = this.#scroll;
  }

  #tray({ title, empty, items, isList = false, total }: PanelTray, actions: PanelActions): HTMLElement {
    const head = create('h3', '', title);
    const list = create('div', isList ? 'vp-chips list' : 'vp-chips');
    for (const { id, icon, name, n, note, value } of items) {
      const chip = id === undefined ? create('span', 'vp-chip') : button('vp-chip', undefined, () => actions.drop?.(id));
      const image = create('img');
      image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
      image.alt = name;
      image.width = 34;
      image.height = 34;
      chip.title = name;
      chip.append(image, isList ? create('span', '', name, create('small', '', note ?? '')) : create('small', '', name));
      if (value !== undefined) {
        chip.append(create('strong', '', value));
      }
      if (n > 1 && !isList) {
        chip.append(create('b', '', `×${String(n)}`));
      }
      if (id !== undefined) {
        chip.append(create('i', '', '−'));
      }
      list.append(chip);
    }
    if (items.length === 0) {
      list.append(create('p', '', empty));
    }
    const sum = total === undefined ? [] : [create('p', 'vp-total', create('span', '', total[0]), create('b', '', total[1]))];
    return create('section', isList ? 'wide' : '', head, list, ...sum);
  }

  #card(card: PanelCard, actions: PanelActions): HTMLElement {
    const element = button(`vp-card${card.isOn === true ? ' on' : ''}${card.tone === undefined ? '' : ` ${card.tone}`}`, undefined, () => {
      actions.pick(card.id);
    });
    if (card.icon !== undefined) {
      const image = create('img');
      image.src = `${import.meta.env.BASE_URL}assets/icons/${card.icon}`;
      image.alt = '';
      image.width = 44;
      image.height = 44;
      element.append(image);
    }
    const text = create('span', 'vp-text', create('b', '', card.title));
    if (card.off !== undefined || card.note !== undefined) {
      text.append(create('small', card.off === undefined ? '' : 'off', card.off ?? card.note ?? ''));
    }
    element.append(text);
    if (card.value !== undefined) {
      element.append(create('span', 'vp-value', card.value));
    }
    element.classList.toggle('is-off', card.off !== undefined);
    return element;
  }

  /** Escape działa jak przycisk zamknięcia. */
  leave(): void {
    this.#actions?.press('close');
  }

  hide(): void {
    this.#actions = undefined;
    this.#drag = undefined;
    setHidden(this.element, true);
    this.#pane.replaceChildren();
    this.#side.replaceChildren();
  }
}

export type PadPointer = 'down' | 'move' | 'up' | 'cancel';

export interface PadActions {
  /** Położenie na ekranie od −1 do 1 w prawo i w górę. */
  pointer?: (type: PadPointer, x: number, y: number) => void;
  wheel?: (delta: number) => void;
  /** Klawisz wciśnięty albo puszczony. Zwraca true, gdy gra go użyła. */
  key?: (code: string, isDown: boolean) => boolean;
  press: (id: string) => void;
}

export interface PadView {
  title: string;
  /** Wynik albo stan, na przykład „Pix 121, Host 180”. */
  score?: string;
  hint?: string;
  /** Pasek od 0 do 1: siła uderzenia, napięcie żyłki albo ładunek. `safe` to dobry zakres. */
  bar?: { label: string; value: number; safe?: readonly [number, number]; tone?: 'good' | 'bad' } | undefined;
  buttons: readonly PanelButton[];
  /** Duże pola dotyku po bokach, na przykład ster łódki. Trzymane, nie klikane. */
  holds?: readonly { id: string; label: string; side: 'left' | 'right' }[];
}

/** Przezroczysta warstwa minigry: łapie wskaźnik i klawisze, a wynik i przyciski trzyma przy brzegach. */
export class StagePad {
  readonly element = create('div', 'pad');
  readonly #layer = create('div', 'pad-layer');
  readonly #top = create('header', 'glass pad-top');
  readonly #title = create('b');
  readonly #score = create('span', 'pad-score');
  readonly #hint = create('p', 'pad-hint');
  readonly #bar = create('div', 'pad-bar', create('i'), create('u'));
  readonly #barLabel = create('span', 'pad-bar-label');
  readonly #row = create('footer', 'pad-row');
  readonly #left = create('div', 'pad-side left');
  readonly #right = create('div', 'pad-side right');
  #actions: PadActions | undefined;
  #listeners: AbortController | undefined;
  #pointer: number | undefined;
  #key = '';
  readonly #held = new Set<string>();

  constructor() {
    this.#top.append(this.#title, this.#score, this.#hint, this.#barLabel, this.#bar);
    this.element.append(this.#layer, this.#top, this.#left, this.#right, this.#row);
    this.element.hidden = true;
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  get area(): FreeArea {
    const { innerHeight: h } = window;
    const top = this.#top.getBoundingClientRect();
    const row = this.#row.getBoundingClientRect();
    if (top.height === 0) {
      return { left: -0.96, right: 0.96, top: 0.94, bottom: -0.94 };
    }
    return { left: -0.96, right: 0.96, top: 1 - (2 * top.bottom) / h - 0.02, bottom: row.height > 0 ? 1 - (2 * row.top) / h + 0.02 : -0.96 };
  }

  isHeld(id: string): boolean {
    return this.#held.has(id);
  }

  open(actions: PadActions): void {
    this.close();
    this.#actions = actions;
    this.#key = '';
    setHidden(this.element, false);
    const { signal } = (this.#listeners = new AbortController());
    const at = (event: PointerEvent): [number, number] => [(event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2];
    this.#layer.addEventListener('pointerdown', (event) => {
      if (this.#pointer === undefined) {
        this.#pointer = event.pointerId;
        this.#layer.setPointerCapture(event.pointerId);
        actions.pointer?.('down', ...at(event));
      }
    }, { signal });
    this.#layer.addEventListener('pointermove', (event) => {
      if (this.#pointer === undefined || this.#pointer === event.pointerId) {
        actions.pointer?.('move', ...at(event));
      }
    }, { signal });
    for (const [type, name] of [['pointerup', 'up'], ['pointercancel', 'cancel'], ['lostpointercapture', 'cancel']] as const) {
      this.#layer.addEventListener(type, (event) => {
        if (this.#pointer === event.pointerId) {
          this.#pointer = undefined;
          actions.pointer?.(name, ...at(event));
        }
      }, { signal });
    }
    this.#layer.addEventListener('wheel', (event) => {
      actions.wheel?.(event.deltaY);
    }, { signal, passive: true });
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.altKey || event.ctrlKey) {
        return;
      }
      const isDown = event.type === 'keydown';
      if (event.code === 'Escape') {
        if (isDown && !event.repeat) {
          actions.press('exit');
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      } else if (!event.repeat && actions.key?.(event.code, isDown) === true) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true, signal });
    window.addEventListener('keyup', onKey, { capture: true, signal });
    window.addEventListener('blur', () => {
      this.#held.clear();
      if (this.#pointer !== undefined) {
        this.#pointer = undefined;
        actions.pointer?.('cancel', 0, 0);
      }
    }, { signal });
  }

  /** Odświeża napisy. Przyciski powstają od nowa tylko wtedy, gdy się zmieniły. */
  show({ title, score = '', hint = '', bar, buttons, holds = [] }: PadView): void {
    const put = (element: HTMLElement, text: string): void => {
      if (element.textContent !== text) {
        element.textContent = text;
      }
    };
    put(this.#title, title);
    put(this.#score, score);
    put(this.#hint, hint);
    setHidden(this.#bar, bar === undefined);
    setHidden(this.#barLabel, bar === undefined);
    if (bar !== undefined) {
      put(this.#barLabel, bar.label);
      const [low = 0, high = 1] = bar.safe ?? [];
      this.#bar.style.setProperty('--value', String(Math.max(0, Math.min(1, bar.value))));
      this.#bar.style.setProperty('--low', String(low));
      this.#bar.style.setProperty('--high', String(high));
      this.#bar.classList.toggle('bad', bar.tone === 'bad');
    }
    const key = JSON.stringify([buttons, holds]);
    if (key === this.#key) {
      return;
    }
    this.#key = key;
    this.#row.replaceChildren(
      ...buttons.map(({ id, label, off, tone }) => {
        const element = button(`glass pad-button${tone === 'main' ? ' main' : ''}`, undefined, () => {
          this.#actions?.press(id);
        });
        element.textContent = label;
        element.disabled = off !== undefined;
        element.title = off ?? '';
        return element;
      }),
    );
    this.#left.replaceChildren();
    this.#right.replaceChildren();
    this.#held.clear();
    for (const { id, label, side } of holds) {
      const element = button('glass pad-hold', undefined, () => undefined);
      element.textContent = label;
      element.addEventListener('pointerdown', (event) => {
        element.setPointerCapture(event.pointerId);
        this.#held.add(id);
        element.classList.add('held');
      });
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        element.addEventListener(end, () => {
          this.#held.delete(id);
          element.classList.remove('held');
        });
      }
      (side === 'left' ? this.#left : this.#right).append(element);
    }
  }

  close(): void {
    this.#listeners?.abort();
    this.#listeners = undefined;
    this.#actions = undefined;
    this.#pointer = undefined;
    this.#held.clear();
    setHidden(this.element, true);
  }
}

/** Krótki zapis tłumaczenia dla widoków budowanych poza stroną. */
export const say = (key: TextKey, values?: TextValues): string => t(key, values);
