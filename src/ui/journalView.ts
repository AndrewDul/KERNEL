import { journal } from '../game/story/journal.js';
import type { StoryState } from '../game/story/state.js';
import { create, setText } from './dom.js';

/** Dziennik Pixa: najnowszy wpis jest na górze. */
export class JournalView {
  readonly element = create('div', 'kernel-window kernel-journal');
  readonly #state: StoryState;

  constructor(state: StoryState) {
    this.#state = state;
  }

  refresh(): void {
    const entries = journal(this.#state).reverse();
    const page = create('section', 'kernel-modal');
    for (const { title, text } of entries) {
      page.append(
        create('article', '', setText(create('h2'), title), setText(create('p'), text)),
      );
    }
    if (entries.length === 0) {
      page.append(setText(create('p'), 'journal.empty'));
    }
    this.element.replaceChildren(page);
  }
}
