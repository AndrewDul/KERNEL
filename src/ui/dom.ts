import { onLanguageChange, t, type TextKey, type TextValues } from '../i18n/index.js';

/** Tworzy element z klasami CSS i zawartością. Tekst nigdy nie trafia do strony jako HTML. */
export function create<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  element.className = className;
  element.append(...children);
  return element;
}

let usesKeyboard = false;
window.addEventListener('keydown', () => (usesKeyboard = true), true);
window.addEventListener('pointerdown', () => (usesKeyboard = false), true);

/** Przenosi zaznaczenie po zmianie widoku. Bez klawiatury nic nie jest zaznaczone na zapas. */
export function moveFocus(element: HTMLElement | null | undefined): void {
  if (usesKeyboard) {
    element?.focus({ preventScroll: true });
  } else if (document.activeElement instanceof HTMLElement) {
    document.activeElement.blur();
  }
}

const labels = new Map<HTMLElement, () => void>();
onLanguageChange(() => {
  for (const [element, render] of labels) {
    if (element.isConnected) {
      render();
    } else {
      labels.delete(element);
    }
  }
});

/** Wywołuje `render` teraz i po każdej zmianie języka, dopóki element jest na stronie. */
export function translate(element: HTMLElement, render: () => void): void {
  render();
  labels.set(element, render);
}

/** Wpisuje tekst i odświeża go po zmianie języka, dopóki element jest na stronie. */
/** Chowa albo pokazuje element. Bez zmiany nie dotyka strony, bo każdy zapis liczy style od nowa. */
export function setHidden(element: HTMLElement, isHidden: boolean): void {
  if (element.hidden !== isHidden) {
    element.hidden = isHidden;
  }
}

export function setText<Target extends HTMLElement>(
  element: Target,
  key: TextKey,
  values?: TextValues,
): Target {
  translate(element, () => {
    element.textContent = t(key, values);
  });
  return element;
}

export function button(
  className: string,
  key: TextKey | undefined,
  onClick: () => void,
): HTMLButtonElement {
  const element = create('button', className);
  element.type = 'button';
  if (key !== undefined) {
    setText(element, key);
  }
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    // Klawisze gry nie mogą potem wciskać przycisku, który został zaznaczony.
    element.blur();
    onClick();
  });
  return element;
}

const ICONS = {
  arrow: 'M12 3v17M5 13l7 7 7-7',
} as const;

export function icon(name: keyof typeof ICONS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
