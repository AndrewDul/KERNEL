import type { FreeArea } from '../game/framing.js';
import { SCAN_ROWS, SOCKETS, type ScanRow } from '../game/story/scan.js';
import { t } from '../i18n/index.js';
import { button, create, setText } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Obrys Pixa z obszarami, które raport podświetla po kolei. */
const ZONES: Readonly<Record<ScanRow['zone'], string>> = {
  head: 'M30 18 Q30 4 60 4 Q90 4 90 18 V44 Q90 58 60 58 Q30 58 30 44 Z M22 24 L30 22 V40 L22 38 Z M98 24 L90 22 V40 L98 38 Z',
  chest: 'M42 64 H78 Q84 64 84 72 V88 H36 V72 Q36 64 42 64 Z',
  core: 'M37 91 H83 V108 Q83 116 74 116 H46 Q37 116 37 108 Z',
  legs: 'M44 119 H57 V152 H40 V146 H44 Z M63 119 H76 V146 H80 V152 H63 Z M24 68 L33 70 L31 104 L22 104 Z M96 68 L87 70 L89 104 L98 104 Z',
  tail: 'M84 104 C104 112 112 128 106 146 L99 144 C104 130 98 118 82 111 Z M96 146 H112 V156 H96 Z',
  memory: 'M50 68 h8 v5 h-8 Z M62 68 h8 v5 h-8 Z M50 75 h8 v5 h-8 Z M62 75 h8 v5 h-8 Z M50 82 h8 v5 h-8 Z M62 82 h8 v5 h-8 Z',
};

/** Sylwetka z podświetlonym obszarem badanego układu. */
export function scanFigure(): { element: SVGSVGElement; light: (zone: ScanRow['zone'] | undefined, tone?: string) => void } {
  const element = document.createElementNS(SVG, 'svg');
  element.setAttribute('viewBox', '14 0 106 160');
  element.setAttribute('class', 'scan-figure');
  element.setAttribute('aria-hidden', 'true');
  const paths = new Map(
    Object.entries(ZONES).map(([zone, shape]) => {
      const path = document.createElementNS(SVG, 'path');
      path.setAttribute('d', shape);
      element.append(path);
      return [zone, path] as const;
    }),
  );
  return {
    element,
    light: (zone, tone = 'good') => {
      for (const [id, path] of paths) {
        const isLit = id === zone;
        path.classList.toggle('lit', isLit);
        if (isLit) {
          path.dataset['tone'] = tone;
        }
      }
    },
  };
}

function reportRow({ name, state, tone }: ScanRow): HTMLElement {
  const element = create(
    'li',
    '',
    create('i', '', tone === 'good' ? '✓' : tone === 'odd' ? '?' : '–'),
    setText(create('span'), name),
    setText(create('b'), state),
  );
  element.dataset['tone'] = tone;
  return element;
}

function socket(number: string): HTMLElement {
  return create('span', '', create('i', ''), `${t('scan.slot', { n: number })}: `, create('b', '', t('scan.empty')));
}

/** Cały raport naraz, do ponownego czytania w dzienniku. */
export function scanReport(): HTMLElement[] {
  return [
    create('ul', 'scan-rows', ...SCAN_ROWS.map(reportRow)),
    create('div', 'kernel-sockets', ...SOCKETS.map(socket)),
    setText(create('p', 'scan-last'), 'scan.last'),
  ];
}

/** Panel skanera przy fotelu: sylwetka, kolejne układy, na końcu sześć pustych gniazd. */
export class ScanPanel {
  readonly element = create('section', 'scan');
  readonly #pane: HTMLElement;
  readonly #figure = scanFigure();
  readonly #title = setText(create('h2', 'pane-title'), 'scan.title');
  readonly #bar = create('i', '');
  readonly #rows = create('ul', 'scan-rows');
  readonly #sockets = create('div', 'kernel-sockets');
  readonly #last = create('p', 'scan-last');
  readonly #close: HTMLButtonElement;
  #finish: (() => void) | undefined;

  constructor() {
    this.#close = button('glass accent', 'scan.close', () => {
      this.leave();
    });
    this.#pane = create(
      'div',
      'glass scan-pane',
      this.#title,
      create('div', 'scan-bar', this.#bar),
      create('div', 'scan-body', this.#figure.element, create('div', 'scan-text', this.#rows, this.#sockets, this.#last)),
      create('div', 'pane-actions', this.#close),
    );
    this.element.append(this.#pane);
    this.element.hidden = true;
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  /** Część ekranu, której panel nie zasłania. */
  get area(): FreeArea {
    const { innerWidth: width, innerHeight: height } = window;
    if (width <= height) {
      return { left: -1, right: 1, bottom: 0.08, top: 0.74 };
    }
    return { left: -0.98, right: 1 - (2 * (this.#pane.offsetWidth + width * 0.025)) / width, bottom: -0.94, top: 0.96 };
  }

  open(): void {
    this.element.hidden = false;
    this.#rows.replaceChildren();
    this.#sockets.replaceChildren();
    this.#last.textContent = '';
    this.#figure.light(undefined);
    this.#close.hidden = true;
    this.progress(0);
  }

  progress(share: number): void {
    this.#bar.style.width = `${String(Math.round(share * 100))}%`;
  }

  /** Pokazuje następny wiersz raportu. Po układach idą gniazda, a na końcu ostatnie zdanie. */
  reveal(step: number): void {
    const row = SCAN_ROWS[step];
    if (row !== undefined) {
      this.#figure.light(row.zone, row.tone);
      this.#rows.append(reportRow(row));
      return;
    }
    const number = SOCKETS[step - SCAN_ROWS.length];
    if (number !== undefined) {
      this.#figure.light('memory', 'empty');
      this.#sockets.append(socket(number));
      this.#sockets.lastElementChild?.scrollIntoView({ block: 'nearest' });
      return;
    }
    setText(this.#last, 'scan.last');
    this.#last.scrollIntoView({ block: 'nearest' });
  }

  /** Czeka, aż gracz przeczyta raport. */
  read(): Promise<void> {
    this.#close.hidden = false;
    this.#last.scrollIntoView({ block: 'nearest' });
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }

  leave(): void {
    const finish = this.#finish;
    if (finish !== undefined) {
      this.#finish = undefined;
      this.element.hidden = true;
      finish();
    }
  }
}

/** Liczba kroków raportu razem z ostatnim zdaniem. */
export const SCAN_STEPS = SCAN_ROWS.length + SOCKETS.length + 1;
