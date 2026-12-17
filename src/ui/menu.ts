import type { QualityName } from '../game/quality.js';
import { language, onLanguageChange, setLanguage, t, type TextKey } from '../i18n/index.js';
import { button, create, setText } from './dom.js';

export interface MenuActions {
  play: () => void;
  newGame: () => void;
  setQuality: (name: QualityName) => void;
  setArrow: (isOn: boolean) => void;
  /** Zapisuje postęp przed powrotem do menu głównego. */
  save: () => void;
}

type Page = 'main' | 'pause' | 'settings' | 'confirm';
const QUALITIES: readonly QualityName[] = ['high', 'medium', 'low'];

/** Menu główne, pauza i ustawienia. Za menu widać działającą scenę. */
export class Menu {
  readonly element = create('div', 'menu');
  readonly #actions: MenuActions;
  readonly #quality: QualityName;
  #page: Page | undefined;
  /** Menu, do którego wraca się z ustawień. */
  #parent: 'main' | 'pause' = 'main';
  #isArrowOn: boolean;
  /** Jest postęp, do którego można wrócić. */
  #hasProgress: boolean;

  constructor(
    actions: MenuActions,
    options: { quality: QualityName; isArrowOn: boolean; hasProgress: boolean },
  ) {
    this.#actions = actions;
    this.#quality = options.quality;
    this.#isArrowOn = options.isArrowOn;
    this.#hasProgress = options.hasProgress;
    this.element.hidden = true;
    onLanguageChange(() => {
      this.#render();
    });
    document.addEventListener('fullscreenchange', () => {
      this.#render();
    });
  }

  get isOpen(): boolean {
    return this.#page !== undefined;
  }

  open(page: 'main' | 'pause'): void {
    this.#parent = page;
    this.#show(page);
  }

  close(): void {
    this.#show(undefined);
  }

  /** Klawisz Esc: cofa o jedną stronę, a z pauzy wraca do gry. */
  back(): void {
    if (this.#page === 'settings' || this.#page === 'confirm') {
      this.#show(this.#parent);
    } else if (this.#page === 'pause') {
      this.close();
    }
  }

  #show(page: Page | undefined): void {
    this.#page = page;
    this.element.hidden = page === undefined;
    this.#render();
    this.element.querySelector('button')?.focus({ preventScroll: true });
  }

  #render(): void {
    if (this.#page === undefined) {
      this.element.replaceChildren();
      return;
    }
    const pages: Record<Page, () => HTMLElement> = {
      main: () => this.#main(),
      pause: () => this.#pause(),
      settings: () => this.#settings(),
      confirm: () => this.#confirm(),
    };
    this.element.dataset['parent'] = this.#parent;
    this.element.replaceChildren(pages[this.#page]());
  }

  #main(): HTMLElement {
    const buttons = create('div', 'menu-buttons');
    if (this.#hasProgress) {
      buttons.append(button('glass accent', 'menu.continue', this.#actions.play));
    }
    buttons.append(
      button(this.#hasProgress ? 'glass' : 'glass accent', 'menu.newGame', () => {
        if (this.#hasProgress) {
          this.#show('confirm');
        } else {
          this.#actions.newGame();
        }
      }),
      this.#link('menu.settings', 'settings'),
    );
    return create(
      'section',
      'menu-main',
      create('h1', 'logo', 'KERNEL'),
      setText(create('p', 'logo-subtitle'), 'menu.subtitle'),
      buttons,
      setText(create('p', 'muted'), 'menu.footer'),
    );
  }

  #pause(): HTMLElement {
    const quit = button('glass', 'pause.quit', () => {
      this.#actions.save();
      this.#hasProgress = true;
      this.open('main');
    });
    return create(
      'section',
      'glass panel',
      setText(create('h2'), 'pause.title'),
      create(
        'div',
        'menu-buttons',
        button('glass accent', 'pause.resume', this.#actions.play),
        this.#link('pause.settings', 'settings'),
        quit,
      ),
    );
  }

  #confirm(): HTMLElement {
    const no = button('glass accent', 'menu.no', () => {
      this.back();
    });
    return create(
      'section',
      'glass panel',
      setText(create('p'), 'menu.confirmNew'),
      create('div', 'panel-actions', no, button('glass', 'menu.yes', this.#actions.newGame)),
    );
  }

  #settings(): HTMLElement {
    const chooseQuality = (name: QualityName): HTMLButtonElement =>
      option(t(`quality.${name}`), name === this.#quality, () => {
        if (name !== this.#quality) {
          this.#actions.setQuality(name);
        }
      });
    const arrow = onOff(this.#isArrowOn, (isOn) => {
      this.#isArrowOn = isOn;
      this.#actions.setArrow(isOn);
      this.#render();
    });
    const panel = create(
      'section',
      'glass panel settings',
      setText(create('h2'), 'settings.title'),
      // Nazwy języków są zawsze we własnym języku, żeby dało się wrócić po pomyłce.
      setting('settings.language', [
        option('Polski', language() === 'pl', () => {
          setLanguage('pl');
        }),
        option('English', language() === 'en', () => {
          setLanguage('en');
        }),
      ]),
      setting('settings.quality', QUALITIES.map(chooseQuality)),
      setText(create('p', 'muted note'), 'settings.qualityNote'),
      setting('settings.arrow', arrow),
    );
    // Safari na iPhonie nie ma pełnego ekranu dla stron.
    if (document.fullscreenEnabled) {
      panel.append(
        setting(
          'settings.fullscreen',
          onOff(document.fullscreenElement !== null, (isOn) => {
            const change = isOn
              ? document.documentElement.requestFullscreen()
              : document.exitFullscreen();
            change.catch((error: unknown) => {
              console.warn('Przeglądarka odmówiła pełnego ekranu.', error);
            });
          }),
        ),
      );
    }
    const back = button('glass accent', 'settings.back', () => {
      this.back();
    });
    panel.append(
      setText(create('p', 'muted note for-mouse'), 'settings.runHint'),
      create('div', 'panel-actions', back),
    );
    return panel;
  }

  #link(key: TextKey, page: Page): HTMLButtonElement {
    return button('glass', key, () => {
      this.#show(page);
    });
  }
}

function setting(key: TextKey, options: HTMLElement[]): HTMLElement {
  const group = create('div', 'segments', ...options);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t(key));
  return create('div', 'setting', setText(create('span'), key), group);
}

function option(label: string, isChosen: boolean, onClick: () => void): HTMLButtonElement {
  const element = button('segment', undefined, onClick);
  element.textContent = label;
  element.setAttribute('aria-pressed', String(isChosen));
  return element;
}

function onOff(isOn: boolean, onChange: (isOn: boolean) => void): HTMLButtonElement[] {
  return [true, false].map((value) =>
    option(t(value ? 'settings.on' : 'settings.off'), value === isOn, () => {
      onChange(value);
    }),
  );
}
