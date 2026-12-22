import type { StoryState } from '../game/story/state.js';
import { onLanguageChange, t } from '../i18n/index.js';
import { create, moveFocus, setText } from './dom.js';
import { addArrowKeys, holoButton, INK, setInk } from './holo.js';
import { InventoryView } from './inventoryView.js';
import { QuestView, type Tracking } from './questView.js';

export type Panel = 'inventory' | 'quests' | 'map' | 'journal';
const PANELS: readonly Panel[] = ['inventory', 'quests', 'map', 'journal'];

export interface PanelActions extends Tracking {
  openMenu: () => void;
  onChange: () => void;
}

/** Pełnoekranowe panele gry ze wspólną nawigacją: ekwipunek, misje, mapa i dziennik. */
export class GamePanels {
  readonly element = create('div', 'kernel kernel-panels');
  readonly #actions: PanelActions;
  readonly #tabs: ReadonlyMap<Panel, HTMLButtonElement>;
  readonly #menu: HTMLButtonElement;
  readonly #inventory: InventoryView;
  readonly #quests: QuestView;
  readonly #soon = create(
    'div',
    'kernel-window kernel-soon',
    create('section', 'kernel-modal', setText(create('p'), 'nav.soon')),
  );
  #panel: Panel | undefined;

  constructor(state: StoryState, actions: PanelActions) {
    this.#actions = actions;
    this.#inventory = new InventoryView(state);
    this.#quests = new QuestView(state, actions);
    this.#tabs = new Map(
      PANELS.map((panel) => [
        panel,
        holoButton(`nav.${panel}`, INK.idle, false, () => {
          this.open(panel);
        }),
      ]),
    );
    this.#menu = holoButton('nav.menu', INK.idle, false, actions.openMenu);
    const nav = create('nav', 'kernel-nav', ...this.#tabs.values(), this.#menu);
    addArrowKeys(nav);
    const name = (): void => {
      nav.setAttribute('aria-label', t('nav.label'));
    };
    name();
    onLanguageChange(name);
    this.element.append(nav, this.#inventory.element, this.#quests.element, this.#soon);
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
      ...this.#tabs.values(),
      this.#menu,
      ...(this.#panel === 'quests' ? this.#quests.holograms : []),
    ];
  }

  open(panel: Panel): void {
    const isSame = this.#panel === panel;
    this.#panel = panel;
    this.element.hidden = false;
    this.#inventory.element.hidden = panel !== 'inventory';
    this.#quests.element.hidden = panel !== 'quests';
    this.#soon.hidden = panel !== 'map' && panel !== 'journal';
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
    }
  }
}
