import type { AfterDeath } from '../game/health.js';
import { button, create, moveFocus } from './dom.js';
import { holoPane } from './holoPane.js';

/** Holograficzne okno po śmierci Pixa: powrót do gry albo menu główne. */
export class DeathWindow {
  readonly element = create('div', 'backdrop death');
  readonly #resume: HTMLButtonElement;
  #finish: ((choice: AfterDeath) => void) | undefined;

  constructor() {
    this.element.hidden = true;
    this.#resume = button('glass accent', 'death.resume', () => {
      this.choose('resume');
    });
    const menu = button('glass danger', 'death.menu', () => {
      this.choose('menu');
    });
    this.element.append(
      holoPane('', 'death.title', create('div', 'pane-actions', this.#resume, menu)),
    );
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
