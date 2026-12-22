import type { TextKey } from '../i18n/index.js';
import { create, setText } from './dom.js';
import { stageLight } from './projector.js';

let panes = 0;

/** Okno jako hologram nad projektorem: tytuł, świetlna kreska i zawartość. */
export function holoPane(name: string, title: TextKey, ...content: HTMLElement[]): HTMLElement {
  const heading = setText(create('h2', 'pane-title'), title);
  heading.id = `pane-title-${String(panes++)}`;
  const pane = create(
    'section',
    'glass pane',
    create('span', 'pane-shine'),
    heading,
    create('span', 'pane-line'),
    ...content,
  );
  pane.setAttribute('role', 'dialog');
  pane.setAttribute('aria-modal', 'true');
  pane.setAttribute('aria-labelledby', heading.id);
  return create('div', `pane-stage ${name}`, pane, stageLight());
}
