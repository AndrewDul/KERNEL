import type { FreeArea } from '../game/framing.js';
import type { CardView } from '../game/story/storyUi.js';
import { t } from '../i18n/index.js';
import { button, create, moveFocus } from './dom.js';

const SVG = 'http://www.w3.org/2000/svg';

/** Sylwetka Patcha. `legL` i `legR` to jedyne miejsca, które da się teraz zmienić. */
const MOL_ZONES = {
  head: 'M36 26 Q36 4 60 4 Q84 4 84 26 V38 H36 Z',
  torso: 'M32 42 H88 Q94 42 94 52 V88 H26 V52 Q26 42 32 42 Z',
  armR: 'M22 48 L12 54 L8 92 L18 94 Z',
  armL: 'M98 48 L108 54 L112 92 L102 94 Z',
  power: 'M52 58 h16 v16 h-16 Z',
  legR: 'M34 92 H54 V130 H58 V142 H26 V132 L34 128 Z',
  legL: 'M66 92 H86 V128 L94 132 V142 H62 V130 H66 Z',
} as const;

function molFigure(marks: NonNullable<CardView['marks']>): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 146');
  svg.setAttribute('class', 'card-figure');
  svg.setAttribute('aria-hidden', 'true');
  for (const [zone, shape] of Object.entries(MOL_ZONES)) {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', shape);
    path.dataset['tone'] = marks[zone] ?? 'off';
    svg.append(path);
  }
  return svg;
}

/** Ładunek akumulatora jako słupek z pięcioma polami, po jednym na zwykłą baterię. */
function levelFigure(level: number): HTMLElement {
  const fill = create('i', '');
  fill.style.width = `${String(Math.max(0, Math.min(100, level)))}%`;
  return create('div', 'card-level', fill, ...[1, 2, 3, 4].map(() => create('span', '')));
}

/** Mały panel przy krawędzi: ładowarka i modyfikacja Patcha. Scena obok zostaje widoczna. */
export class CardPanel {
  readonly element = create('section', 'scan card');
  readonly #pane = create('div', 'glass scan-pane card-pane');
  #finish: ((id: string) => void) | undefined;
  #last = '';

  constructor() {
    this.element.append(this.#pane);
    this.element.hidden = true;
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  get area(): FreeArea {
    const { innerWidth: width, innerHeight: height } = window;
    return width <= height
      ? { left: -0.96, right: 0.96, bottom: 0.08, top: 0.86 }
      : { left: -0.96, right: 1 - (2 * (this.#pane.offsetWidth + width * 0.025)) / width, bottom: -0.9, top: 0.92 };
  }

  /** Pokazuje treść i czeka na przycisk. Panel zostaje otwarty aż do `close`. */
  show({ title, status, level, marks, rows, note, buttons }: CardView): Promise<string> {
    const list = create(
      'ul',
      'card-rows',
      ...rows.map(({ icon, label, value, tone }) => {
        const row = create('li', '');
        if (icon !== undefined) {
          const image = create('img', '');
          image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
          image.alt = '';
          row.append(image);
        }
        row.append(create('span', '', label), create('b', '', value));
        row.dataset['tone'] = tone;
        return row;
      }),
    );
    const actions = buttons.map(({ id, key, values, isOff = false, tone }) => {
      const element = button(`glass${tone === 'good' ? ' accent' : ''}`, undefined, () => {
        this.#press(id);
      });
      element.textContent = t(key, values);
      element.disabled = isOff;
      return element;
    });
    this.#pane.replaceChildren(
      create('h2', 'pane-title', title),
      ...(status === undefined ? [] : [create('p', 'card-status', status)]),
      ...(level === undefined ? [] : [levelFigure(level)]),
      create('div', 'scan-body', ...(marks === undefined ? [] : [molFigure(marks)]), create('div', 'scan-text', list)),
      ...(note === undefined ? [] : [create('p', 'card-note', note)]),
      create('div', 'pane-actions card-actions', ...actions),
    );
    this.#last = buttons.at(-1)?.id ?? '';
    this.element.hidden = false;
    moveFocus(actions.find((element) => !element.disabled));
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }

  #press(id: string): void {
    const finish = this.#finish;
    this.#finish = undefined;
    // Podczas ruchu Pixa przyciski czekają, więc drugie kliknięcie niczego nie powtarza.
    for (const element of this.#pane.querySelectorAll('button')) {
      element.disabled = true;
    }
    finish?.(id);
  }

  /** Klawisz Escape wybiera ostatni przycisk, czyli wyjście. */
  leave(): void {
    if (this.#finish !== undefined) {
      this.#press(this.#last);
    }
  }

  close(): void {
    this.element.hidden = true;
  }
}
