import { t, type TextKey } from '../i18n/index.js';
import { create, translate } from './dom.js';

/** Kolory napisów z wzorca. */
export const INK = {
  continue: '#8af9cf',
  newGame: '#82cfff',
  settings: '#ffb17a',
  credits: '#ffeb90',
  exit: '#ff898a',
  active: '#83daff',
  idle: '#d6b7fa',
} as const;

/** Zmienia tekst hologramu. Kontury za literami rysuje CSS na podstawie `data-text`. */
export function setHoloText(element: HTMLElement, key: TextKey): void {
  const label = element.querySelector('span');
  if (label !== null) {
    translate(label, () => {
      const text = t(key);
      label.textContent = text;
      label.dataset['text'] = text;
    });
  }
}

export function setInk(element: HTMLElement, ink: string): void {
  element.dataset['ink'] = ink;
  element.style.setProperty('--ink', ink);
}

/** Napis wyświetlany przez projektor. Projektor i wiązkę rysuje pod nim UiStage. */
export function holoButton(
  key: TextKey,
  ink: string,
  isBig: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const element = create('button', isBig ? 'holo holo-big' : 'holo', create('span'));
  element.type = 'button';
  setInk(element, ink);
  setHoloText(element, key);
  element.addEventListener('click', onClick);
  return element;
}

/** Strzałki przenoszą zaznaczenie między napisami w jednym rzędzie. */
export function addArrowKeys(row: HTMLElement): void {
  window.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.code];
    const { activeElement } = document;
    const isFree = activeElement === null || activeElement === document.body;
    if (step === undefined || !row.checkVisibility() || !(isFree || row.contains(activeElement))) {
      return;
    }
    const buttons = [...row.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const index = buttons.findIndex((element) => element === document.activeElement);
    const next = index < 0 ? (step > 0 ? 0 : buttons.length - 1) : index + step;
    buttons[(next + buttons.length) % buttons.length]?.focus();
    event.preventDefault();
  });
}
