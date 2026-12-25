import type { DocId } from '../game/story/arc.js';
import { drawDoc, SHEET } from '../game/story/docPicture.js';
import { t } from '../i18n/index.js';
import { button, create } from './dom.js';

/** Wydruk z bliska, na cały ekran. Zamyka go przycisk, Escape albo dotknięcie obok kartki. */
export class DocPanel {
  readonly element = create('div', 'backdrop doc');
  readonly #canvas = create('canvas', 'doc-sheet');
  #finish: (() => void) | undefined;

  constructor() {
    this.element.hidden = true;
    this.element.append(
      this.#canvas,
      button('glass accent doc-close', 'doc.take', () => {
        this.close();
      }),
    );
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element) {
        this.close();
      }
    });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  show(doc: DocId): Promise<void> {
    const scale = Math.min(3, Math.max(1.5, window.devicePixelRatio * 1.5));
    this.#canvas.width = Math.round(SHEET.width * scale);
    this.#canvas.height = Math.round(SHEET.height * scale);
    this.#canvas.setAttribute('role', 'img');
    this.#canvas.setAttribute('aria-label', t(`inv.${doc}`));
    const paint = this.#canvas.getContext('2d');
    if (paint !== null) {
      paint.setTransform(scale, 0, 0, scale, 0, 0);
      drawDoc(paint, doc);
    }
    this.element.hidden = false;
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }

  close(): void {
    const finish = this.#finish;
    this.#finish = undefined;
    this.element.hidden = true;
    finish?.();
  }
}
