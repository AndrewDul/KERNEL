import type { AfterDeath } from '../game/health.js';
import { button, create, moveFocus, setText } from './dom.js';

/** Szklane okno po śmierci Pixa: powrót do gry albo menu główne. */
export class DeathWindow {
  readonly element = create('div', 'backdrop death');
  readonly #resume: HTMLButtonElement;
  #finish: ((choice: AfterDeath) => void) | undefined;

  constructor() {
    this.element.hidden = true;
    this.#resume = button('glass accent', 'death.resume', () => {
      this.choose('resume');
    });
    const menu = button('glass', 'death.menu', () => {
      this.choose('menu');
    });
    const title = setText(create('h2', 'death-title'), 'death.title');
    title.id = 'death-title';
    const pane = create(
      'section',
      'death-glass',
      create('span', 'death-shine'),
      title,
      create('div', 'death-actions', this.#resume, menu),
    );
    pane.setAttribute('role', 'dialog');
    pane.setAttribute('aria-modal', 'true');
    pane.setAttribute('aria-labelledby', title.id);
    this.element.append(pane);
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  ask(): Promise<AfterDeath> {
    this.element.hidden = false;
    moveFocus(this.#resume);
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }

  choose(choice: AfterDeath): void {
    this.element.hidden = true;
    const finish = this.#finish;
    this.#finish = undefined;
    finish?.(choice);
  }
}
