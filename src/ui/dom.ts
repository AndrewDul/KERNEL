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
  run: 'M14 5.2a1.8 1.8 0 1 0 0-3.6 1.800 1.800 0 0 0 0 3.600M12.800 7.600 9.800 13l3.800 2.800-1 5.200M9.800 13 8 16.600 3.800 17.200M12.800 7.600 8.600 7.800 6.600 11M12.800 7.600 15 11l3.600.4',
  menu: 'M4 7h16M4 12h16M4 17h16',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01',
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
