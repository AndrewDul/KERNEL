import { onLanguageChange, t } from '../i18n/index.js';
import type { Choice, Line, Speaker } from '../game/story/storyUi.js';
import { button, create, setText } from './dom.js';
import { stageLight } from './projector.js';

const LETTERS_PER_SECOND = 55;
const NAMES = { mol: 'sp.mol', pix: 'sp.pix', warden: 'sp.warden', printer: 'sp.printer', calculator: 'sp.calculator', merchant: 'sp.merchant', host: 'sp.host' } as const;

/** Okno rozmowy. Tekst pojawia się litera po literze, a na końcu odpowiedzi do wyboru. */
export class Dialog {
  readonly element: HTMLElement;
  readonly #box: HTMLElement;
  readonly #name = create('p', 'dialog-name');
  readonly #text = create('p', 'dialog-text');
  readonly #choices = create('div', 'dialog-choices');
  readonly #next: HTMLButtonElement;
  #line: Line | undefined;
  #offered: readonly Choice[] = [];
  #shown = 0;
  #timer = 0;
  #advance: (() => void) | undefined;
  #choose: ((id: string) => void) | undefined;

  constructor() {
    this.#next = button('glass dialog-next', 'hud.next', () => {
      this.next();
    });
    this.#box = create('section', 'glass dialog-box', this.#name, this.#text, this.#next);
    this.element = create(
      'div',
      'dialog',
      create('div', 'dialog-stage', this.#box, this.#choices, stageLight()),
    );
    this.element.hidden = true;
    // Dotknięcie w dowolnym miejscu ekranu przewija rozmowę.
    this.element.addEventListener('click', () => {
      this.next();
    });
    onLanguageChange(() => {
      this.#render();
    });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  async say(lines: readonly Line[]): Promise<void> {
    await this.#read(lines, false);
    this.#close();
  }

  async ask(lines: readonly Line[], choices: readonly Choice[]): Promise<string> {
    await this.#read(lines, true);
    const pick = await new Promise<string>((resolve) => {
      this.#choose = resolve;
      this.#offered = choices;
      this.#renderChoices();
    });
    this.#choose = undefined;
    this.#offered = [];
    this.#renderChoices();
    this.#close();
    return pick;
  }

  /** Dokańcza pisanie bieżącej kwestii albo przechodzi do następnej. */
  next(): void {
    if (this.#shown < this.#content.length) {
      this.#shown = this.#content.length;
      this.#render();
    } else {
      this.#advance?.();
    }
  }

  /** Wybiera odpowiedź o podanym numerze od 1. */
  pick(number: number): void {
    const choice = this.#offered[number - 1];
    if (choice !== undefined) {
      this.#choose?.(choice.id);
    }
  }

  /** Zamyka pytanie bez wyboru gracza. */
  withdraw(): void {
    this.#choose?.('');
  }

  /** Po ostatniej kwestii z odpowiedziami nie trzeba klikać, bo odpowiedzi widać od razu. */
  async #read(lines: readonly Line[], hasChoices: boolean): Promise<void> {
    this.element.hidden = false;
    for (const [index, line] of lines.entries()) {
      this.#line = line;
      this.#shown = 0;
      this.#type();
      if (hasChoices && index === lines.length - 1) {
        this.#render();
        return;
      }
      await new Promise<void>((resolve) => {
        this.#advance = resolve;
        this.#render();
      });
      this.#advance = undefined;
    }
  }

  get #content(): string {
    return this.#line === undefined ? '' : t(this.#line.key, this.#line.values);
  }

  #type(): void {
    window.clearInterval(this.#timer);
    const start = performance.now();
    this.#timer = window.setInterval(() => {
      const length = this.#content.length;
      if (this.#shown >= length) {
        window.clearInterval(this.#timer);
        return;
      }
      const letters = ((performance.now() - start) / 1000) * LETTERS_PER_SECOND;
      this.#shown = Math.min(length, Math.floor(letters));
      this.#render();
    }, 30);
  }

  #render(): void {
    const speaker: Speaker = this.#line?.speaker ?? 'system';
    this.element.dataset['speaker'] = speaker;
    this.#name.hidden = speaker === 'system';
    this.#name.textContent = speaker === 'system' ? '' : t(NAMES[speaker]);
    const content = this.#content;
    this.#text.hidden = content === '';
    // Przy samych odpowiedziach bez tekstu puste okno byłoby zbędne.
    this.#box.hidden = content === '';
    // Niewidoczna reszta zdania trzyma wysokość okna, więc nie skacze ono podczas pisania.
    const rest = create('span', 'dialog-rest', content.slice(this.#shown));
    this.#text.replaceChildren(content.slice(0, this.#shown), rest);
    this.#next.hidden = this.#advance === undefined;
  }

  #renderChoices(): void {
    this.#choices.replaceChildren(
      ...this.#offered.map(({ key, values }, index) => {
        const choice = button('glass dialog-choice', undefined, () => {
          this.pick(index + 1);
        });
        choice.append(
          create('kbd', 'for-mouse', String(index + 1)),
          setText(create('span'), key, values),
        );
        return choice;
      }),
    );
    this.#choices.hidden = this.#offered.length === 0;
    this.#next.hidden = this.#advance === undefined;
  }

  /** Zamyka okno, chyba że zaraz zaczyna się następna część rozmowy. */
  #close(): void {
    window.setTimeout(() => {
      if (this.#advance === undefined && this.#choose === undefined) {
        this.element.hidden = true;
        this.#line = undefined;
      }
    });
  }
}
