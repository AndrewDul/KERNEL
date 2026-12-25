import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t } from '../i18n/index.js';
import { create, moveFocus } from './dom.js';
import { addArrowKeys, holoButton, INK, setInk } from './holo.js';
import { InventoryView, type BagActions } from './inventoryView.js';
import { JournalView } from './journalView.js';
import type { MapPlaces, MapPoint, MapState } from './map/mapState.js';
import { MapView } from './map/mapView.js';
import type { MapSheet } from './map/projection.js';
import { QuestView, type Tracking } from './questView.js';

export type Panel = 'inventory' | 'quests' | 'map' | 'journal';
const PANELS: readonly Panel[] = ['inventory', 'quests', 'map', 'journal'];

export interface PanelActions extends Tracking {
  /** Zamyka panele i wraca do gry. */
  leave: () => void;
  openMenu: () => void;
  /** Czynności z plecaka i miejsce, w którym stoi Pix. */
  bag: BagActions;
  onChange: () => void;
  /** Położenia z ostatniej klatki gry. */
  mapState: () => MapState | undefined;
  setWaypoint: (point: MapPoint | undefined) => void;
}

/** Pełnoekranowe panele gry ze wspólną nawigacją: ekwipunek, misje, mapa i dziennik. */
export class GamePanels {
  readonly element = create('div', 'kernel kernel-panels');
  readonly #actions: PanelActions;
  readonly #tabs: ReadonlyMap<Panel, HTMLButtonElement>;
  readonly #leave: HTMLButtonElement;
  readonly #menu: HTMLButtonElement;
  readonly #inventory: InventoryView;
  readonly #quests: QuestView;
  readonly #map: MapView;
  readonly #journal: JournalView;
  #panel: Panel | undefined;

  constructor(sheet: MapSheet, state: StoryState, actions: PanelActions) {
    this.#actions = actions;
    this.#inventory = new InventoryView(state, actions.bag);
    this.#quests = new QuestView(state, actions);
    this.#map = new MapView(sheet, state, actions, actions.mapState, actions.setWaypoint);
    this.#journal = new JournalView(state);
    this.#tabs = new Map(
      PANELS.map((panel) => [
        panel,
        holoButton(`nav.${panel}`, INK.idle, false, () => {
          this.open(panel);
        }),
      ]),
    );
    this.#leave = holoButton('nav.return', INK.continue, false, actions.leave);
    this.#menu = holoButton('nav.menu', INK.idle, false, actions.openMenu);
    const nav = create('nav', 'kernel-nav', this.#leave, ...this.#tabs.values(), this.#menu);
    addArrowKeys(nav);
    const name = (): void => {
      nav.setAttribute('aria-label', t('nav.label'));
    };
    name();
    onLanguageChange(name);
    this.element.append(
      nav,
      this.#inventory.element,
      this.#quests.element,
      this.#map.element,
      this.#journal.element,
    );
    this.element.hidden = true;
  }

  get panel(): Panel | undefined {
    return this.#panel;
  }

  get isOpen(): boolean {
    return this.#panel !== undefined;
  }

  get holograms(): HTMLElement[] {
    return [
      this.#leave,
      ...this.#tabs.values(),
      this.#menu,
      ...(this.#panel === 'map' ? this.#map.holograms : []),
    ];
  }

  set places(places: MapPlaces) {
    this.#map.places = places;
  }

  open(panel: Panel): void {
    const isSame = this.#panel === panel;
    this.#panel = panel;
    this.element.hidden = false;
    this.#inventory.element.hidden = panel !== 'inventory';
    this.#quests.element.hidden = panel !== 'quests';
    this.#map.element.hidden = panel !== 'map';
    this.#journal.element.hidden = panel !== 'journal';
    if (panel === 'inventory' && !isSame) {
      this.#inventory.show('bag');
    }
    if (panel === 'map' && !isSame) {
      this.#map.open();
    }
    for (const [name, tab] of this.#tabs) {
      const isCurrent = name === panel;
      setInk(tab, isCurrent ? INK.active : INK.idle);
      if (isCurrent) {
        tab.setAttribute('aria-current', 'page');
      } else {
        tab.removeAttribute('aria-current');
      }
    }
    this.refresh();
    if (!isSame) {
      moveFocus(this.#tabs.get(panel));
    }
    this.#actions.onChange();
  }

  /** Otwiera ekwipunek od razu na schowku. */
  openStash(): void {
    this.open('inventory');
    this.#inventory.show('stash');
  }

  close(): void {
    if (this.#panel === undefined) {
      return;
    }
    this.#panel = undefined;
    // Klawisze gry nie mogą wciskać ukrytego przycisku.
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    this.element.hidden = true;
    this.#actions.onChange();
  }

  refresh(): void {
    if (this.#panel === 'inventory') {
      this.#inventory.refresh();
    } else if (this.#panel === 'quests') {
      this.#quests.refresh();
    } else if (this.#panel === 'map') {
      this.#map.refresh();
    } else if (this.#panel === 'journal') {
      this.#journal.refresh();
    }
  }
}
