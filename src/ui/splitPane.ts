import type { TextKey } from '../i18n/index.js';
import { create, setText } from './dom.js';
import { stageLight } from './projector.js';

/** Dwa hologramy obok siebie: lista po lewej i treść wybranego wiersza po prawej. */
export class SplitPane {
  readonly element: HTMLElement;
  readonly #list = create('div', 'kernel-list');
  readonly #details = create('div', 'kernel-details');

  /** `foot` to przyciski, które zostają pod przewijaną treścią. */
  constructor(title: TextKey, name: string, ...foot: HTMLElement[]) {
    const heading = setText(create('h2', 'pane-title'), title);
    this.element = create(
      'section',
      `kernel-split ${name}`,
      create('div', 'kernel-pane', heading, create('span', 'pane-line'), this.#list),
      create('div', 'kernel-pane', this.#details, ...foot),
      stageLight(),
      stageLight(),
    );
  }

  /** Podmienia wiersze i treść. Przewinięcie i zaznaczony wiersz zostają na miejscu. */
  update(rows: readonly HTMLElement[], details: readonly HTMLElement[]): void {
    const scroll = [this.#list.scrollTop, this.#details.scrollTop] as const;
    const focused = document.activeElement?.getAttribute('data-row');
    this.#list.replaceChildren(...rows);
    this.#details.replaceChildren(...details);
    [this.#list.scrollTop, this.#details.scrollTop] = scroll;
    if (focused !== undefined && focused !== null) {
      this.#list
        .querySelector<HTMLElement>(`[data-row="${focused}"]`)
        ?.focus({ preventScroll: true });
    }
  }

  /** Nowo wybrana treść zaczyna się od góry. */
  showTop(): void {
    this.#details.scrollTop = 0;
  }
}

export function row(id: string, key: TextKey, onClick: () => void): HTMLButtonElement {
  const element = create('button', '', setText(create('span'), key));
  element.type = 'button';
  element.dataset['row'] = id;
  element.addEventListener('click', onClick);
  return element;
}

/** Nagłówek działu, który rozwija i zwija wiersze pod sobą. */
export function groupRow(
  id: string,
  key: TextKey,
  isOpen: boolean,
  onToggle: () => void,
): HTMLButtonElement {
  const element = row(id, key, onToggle);
  element.className = 'kernel-group';
  element.setAttribute('aria-expanded', String(isOpen));
  return element;
}
