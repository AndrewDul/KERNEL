import type { QualityName } from '../game/quality.js';
import { language, onLanguageChange, setLanguage, t, type TextKey } from '../i18n/index.js';
import { create, moveFocus, setText } from './dom.js';
import { addArrowKeys, holoButton, INK, setHoloText } from './holo.js';
import type { MotionSetting } from './motion.js';

export interface MenuActions {
  /** Wczytuje zapis albo wraca do wstrzymanej gry. */
  play: () => void;
  newGame: () => void;
  setQuality: (name: QualityName) => void;
  setArrow: (isOn: boolean) => void;
  /** Widok albo zestaw napisów się zmienił. */
  onChange: () => void;
}

export interface MenuState {
  quality: QualityName;
  motion: MotionSetting;
  isArrowOn: () => boolean;
  /** Pod menu czeka wstrzymana gra. */
  isPaused: () => boolean;
  /** Jest zapis albo wstrzymana gra, do której można wrócić. */
  canContinue: () => boolean;
}

type Page = 'main' | 'settings' | 'credits' | 'exit' | 'confirm';
const QUALITIES: readonly QualityName[] = ['high', 'medium', 'low'];

const AUTHOR = 'Andrzej Dul';
const ROLES = [
  'credits.ceo',
  'credits.gameDirector',
  'credits.creativeDirector',
  'credits.leadDeveloper',
  'credits.gameDesigner',
  'credits.aiDeveloper',
  'credits.artDirector',
  'credits.artist',
  'credits.animation',
  'credits.ui',
  'credits.narrative',
  'credits.story',
  'credits.sound',
  'credits.producer',
] as const satisfies readonly TextKey[];

/** Menu główne z hologramami oraz okna ustawień, twórców, wyjścia i nowej gry. */
export class Menu {
  readonly element = create('div', 'kernel kernel-menu');
  readonly #actions: MenuActions;
  readonly #state: MenuState;
  readonly #main: HTMLElement;
  readonly #window = create('div', 'kernel-window');
  readonly #continue: HTMLButtonElement;
  readonly #buttons: ReadonlyMap<Page | 'play', HTMLButtonElement>;
  #page: Page | undefined;

  constructor(actions: MenuActions, state: MenuState) {
    this.#actions = actions;
    this.#state = state;
    const link = (key: TextKey, ink: string, page: Page): HTMLButtonElement =>
      holoButton(key, ink, true, () => {
        this.#show(page);
      });
    this.#continue = holoButton('menu.continue', INK.continue, true, actions.play);
    this.#buttons = new Map<Page | 'play', HTMLButtonElement>([
      ['play', this.#continue],
      [
        'confirm',
        holoButton('menu.newGame', INK.newGame, true, () => {
          if (state.canContinue()) {
            this.#show('confirm');
          } else {
            actions.newGame();
          }
        }),
      ],
      ['settings', link('menu.settings', INK.settings, 'settings')],
      ['credits', link('menu.credits', INK.credits, 'credits')],
      ['exit', link('menu.exit', INK.exit, 'exit')],
    ]);
    const logo = create('img', 'kernel-logo');
    logo.src = `${import.meta.env.BASE_URL}assets/ui/kernel.svg`;
    logo.alt = 'KERNEL';
    const nav = create('nav', 'kernel-nav kernel-mainnav', ...this.#buttons.values());
    addArrowKeys(nav);
    this.#main = create('div', 'kernel-main', create('h1', '', logo), nav);
    this.element.append(this.#main, this.#window);
    this.element.hidden = true;
    const refresh = (): void => {
      if (this.#page !== undefined && this.#page !== 'main') {
        this.#renderWindow(this.#page);
      }
    };
    onLanguageChange(refresh);
    document.addEventListener('fullscreenchange', refresh);
  }

  get isOpen(): boolean {
    return this.#page !== undefined;
  }

  /** Napisy, pod którymi stoją projektory. W oknach nie ma żadnego. */
  get holograms(): HTMLElement[] {
    return this.#page === 'main' ? [...this.#buttons.values()] : [];
  }

  open(): void {
    this.#continue.disabled = !this.#state.canContinue();
    setHoloText(this.#continue, this.#state.isPaused() ? 'nav.return' : 'menu.continue');
    this.#show('main');
  }

  close(): void {
    this.#show(undefined);
  }

  /** Klawisz Esc: zamyka okno, a z menu wraca do wstrzymanej gry. */
  back(isPaused: boolean): void {
    if (this.#page !== 'main') {
      this.#show('main');
    } else if (isPaused) {
      this.#actions.play();
    }
  }

  #show(page: Page | undefined): void {
    const last = this.#page;
    this.#page = page;
    this.element.hidden = page === undefined;
    this.#main.hidden = page !== 'main';
    this.#window.hidden = page === undefined || page === 'main';
    if (page === undefined || page === 'main') {
      this.#window.replaceChildren();
    } else {
      this.#window.scrollTop = 0;
      this.#renderWindow(page);
    }
    if (page === 'main') {
      const origin = last === undefined || last === 'main' ? undefined : this.#buttons.get(last);
      const first = this.#continue.disabled ? this.#buttons.get('confirm') : this.#continue;
      moveFocus(origin ?? first);
    } else if (page !== undefined) {
      moveFocus(this.#window.querySelector('button'));
    }
    this.#actions.onChange();
  }

  /** Rysuje okno od nowa i oddaje zaznaczenie temu samemu przyciskowi. */
  #renderWindow(page: Exclude<Page, 'main'>): void {
    const buttons = (): HTMLButtonElement[] => [...this.#window.querySelectorAll('button')];
    const focused = buttons().findIndex((element) => element === document.activeElement);
    const pages = {
      settings: () => this.#settings(),
      credits: () => this.#credits(),
      exit: () => this.#exit(),
      confirm: () => this.#confirm(),
    };
    this.#window.replaceChildren(pages[page]());
    buttons()[focused]?.focus({ preventScroll: true });
  }

  #credits(): HTMLElement {
    const list = ROLES.map((role) =>
      create('div', '', setText(create('dt'), role), create('dd', '', AUTHOR)),
    );
    return this.#dialog(
      'menu.credits',
      create('dl', 'kernel-credits', ...list),
      create('p', '', 'DevDul'),
    );
  }

  #exit(): HTMLElement {
    return this.#dialog('menu.exit', setText(create('p'), 'menu.exitNote'));
  }

  #confirm(): HTMLElement {
    const no = action('menu.no', () => {
      this.#show('main');
    });
    return create(
      'section',
      'kernel-modal',
      setText(create('h2'), 'menu.newGame'),
      setText(create('p'), 'menu.confirmNew'),
      create('div', 'kernel-actions', no, action('menu.yes', this.#actions.newGame)),
    );
  }

  #settings(): HTMLElement {
    const { quality, motion } = this.#state;
    const redraw = (): void => {
      this.#renderWindow('settings');
    };
    const content = [
      // Nazwy języków są zawsze we własnym języku, żeby dało się wrócić po pomyłce.
      setting('settings.language', [
        option('Polski', language() === 'pl', () => {
          setLanguage('pl');
        }),
        option('English', language() === 'en', () => {
          setLanguage('en');
        }),
      ]),
      setting(
        'settings.quality',
        QUALITIES.map((name) =>
          option(t(`quality.${name}`), name === quality, () => {
            if (name !== quality) {
              this.#actions.setQuality(name);
            }
          }),
        ),
      ),
      setText(create('p', 'kernel-note'), 'settings.qualityNote'),
      setting(
        'settings.motion',
        onOff(motion.isReduced, (isOn) => {
          motion.isReduced = isOn;
          redraw();
        }),
      ),
      setting(
        'settings.arrow',
        onOff(this.#state.isArrowOn(), (isOn) => {
          this.#actions.setArrow(isOn);
          redraw();
        }),
      ),
    ];
    // Safari na iPhonie nie ma pełnego ekranu dla stron.
    if (document.fullscreenEnabled) {
      content.push(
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
    content.push(setText(create('p', 'kernel-note for-mouse'), 'settings.runHint'));
    return this.#dialog('settings.title', ...content);
  }

  #dialog(title: TextKey, ...content: HTMLElement[]): HTMLElement {
    const back = action('menu.back', () => {
      this.#show('main');
    });
    return create(
      'section',
      'kernel-modal',
      setText(create('h2'), title),
      ...content,
      create('div', 'kernel-actions', back),
    );
  }
}

function plainButton(className: string, onClick: () => void): HTMLButtonElement {
  const element = create('button', className);
  element.type = 'button';
  element.addEventListener('click', onClick);
  return element;
}

function action(key: TextKey, onClick: () => void): HTMLButtonElement {
  return setText(plainButton('kernel-action', onClick), key);
}

function setting(key: TextKey, options: HTMLElement[]): HTMLElement {
  const group = create('div', 'kernel-options', ...options);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', t(key));
  return create('div', 'kernel-setting', setText(create('span'), key), group);
}

function option(label: string, isChosen: boolean, onClick: () => void): HTMLButtonElement {
  const element = plainButton('kernel-option', onClick);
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
