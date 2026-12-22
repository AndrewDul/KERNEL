import { inventory, mainTasks, sideTasks, type Task } from '../game/story/quests.js';
import type { StoryState } from '../game/story/state.js';
import { button, create, setText } from './dom.js';

/** Panel z zadaniami głównymi, pobocznymi i ekwipunkiem. */
export class MissionsPanel {
  readonly element = create('div', 'backdrop');
  readonly #main = create('ul', 'tasks');
  readonly #side = create('ul', 'tasks');
  readonly #items = create('ul', 'items');
  readonly #state: StoryState;

  constructor(state: StoryState) {
    this.#state = state;
    this.element.hidden = true;
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) {
        this.toggle(false);
      }
    });
    const close = button('glass', 'hud.close', () => {
      this.toggle(false);
    });
    this.element.append(
      create(
        'section',
        'glass panel missions',
        setText(create('h2'), 'missions.title'),
        setText(create('p', 'muted'), 'missions.chapter'),
        setText(create('h3'), 'missions.main'),
        this.#main,
        setText(create('h3'), 'missions.side'),
        this.#side,
        setText(create('h3'), 'inv.title'),
        this.#items,
        create('div', 'panel-actions', close),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  toggle(isOpen = !this.isOpen): void {
    this.element.hidden = !isOpen;
    this.refresh();
  }

  refresh(): void {
    if (!this.isOpen) {
      return;
    }
    this.#main.replaceChildren(...mainTasks(this.#state).map(createRow));
    const side = sideTasks(this.#state).map(createRow);
    this.#side.replaceChildren(
      ...(side.length > 0 ? side : [setText(create('li', 'muted'), 'missions.none')]),
    );
    const items = inventory(this.#state).map(({ key, description, values, count, icon }) => {
      const name = create('strong', '', setText(create('span'), key));
      if (count > 1) {
        name.append(` × ${String(count)}`);
      }
      const row = create('li', '', name, setText(create('span', 'muted'), description, values));
      if (icon !== undefined) {
        const image = create('img', 'item-icon');
        image.src = `${import.meta.env.BASE_URL}assets/icons/${icon}`;
        image.alt = '';
        row.classList.add('has-icon');
        row.prepend(image);
      }
      return row;
    });
    this.#items.replaceChildren(
      ...(items.length > 0 ? items : [setText(create('li', 'muted'), 'inv.empty')]),
    );
  }
}

function createRow({ key, values, isDone }: Task): HTMLElement {
  return setText(create('li', isDone ? 'done' : ''), key, values);
}
