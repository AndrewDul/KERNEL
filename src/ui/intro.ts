import { create, setText } from './dom.js';

const LINES = ['intro.1', 'intro.2', 'intro.3', 'intro.4', 'intro.5', 'intro.6'] as const;
const LINE_TIME = 750;
const END_TIME = 1500;
const FADE_TIME = 600;

/** Dziennik systemu przed pierwszą sceną. Dotknięcie albo klawisz go pomija. */
export async function playIntro(root: HTMLElement): Promise<void> {
  const lines = LINES.map((key, index) => {
    const line = setText(create('p'), key);
    line.style.animationDelay = `${String(index * LINE_TIME)}ms`;
    return line;
  });
  const screen = create(
    'div',
    'intro',
    create('div', 'intro-log', ...lines),
    setText(create('p', 'muted intro-skip'), 'intro.skip'),
  );
  root.append(screen);
  await new Promise<void>((resolve) => {
    const listeners = new AbortController();
    const { signal } = listeners;
    const end = (event?: Event): void => {
      event?.stopImmediatePropagation();
      listeners.abort();
      resolve();
    };
    screen.addEventListener('click', end, { signal });
    window.addEventListener('keydown', end, { signal, capture: true });
    window.setTimeout(end, LINES.length * LINE_TIME + END_TIME);
  });
  screen.classList.add('leaving');
  window.setTimeout(() => {
    screen.remove();
  }, FADE_TIME);
}
