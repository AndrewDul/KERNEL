import { button, create, setText } from './dom.js';

const VALUES = [8, 4, 2, 1] as const;
const SUCCESS_TIME = 750;

/** Zamek kontenera: cztery przełączniki, których zapalone wartości sumują się do kodu. */
export class LockPanel {
  readonly element = create('div', 'backdrop');
  readonly #status = create('p', 'lock-status');
  readonly #switches: HTMLButtonElement[];
  #attempt: (() => void) | undefined;
  #finish: ((isOpen: boolean) => void) | undefined;

  constructor() {
    this.#switches = VALUES.map((value, index) => {
      const element = button('lock-switch', undefined, () => {
        this.toggle(index);
      });
      element.append(
        create('span', 'lock-bulb'),
        create('span', 'lock-lever'),
        create('span', 'lock-value', String(value)),
      );
      return element;
    });
    this.element.hidden = true;
    this.#status.setAttribute('role', 'status');
    const close = button('glass', 'hud.close', () => {
      this.close();
    });
    const open = button('glass accent', 'lock.open', () => {
      this.confirm();
    });
    this.element.append(
      create(
        'section',
        'glass panel lock',
        setText(create('h2'), 'lock.title'),
        setText(create('p', 'muted'), 'lock.hint'),
        create('div', 'lock-row', ...this.#switches),
        this.#status,
        create('div', 'panel-actions', close, open),
      ),
    );
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  async unlock(code: number, onWrong: () => void): Promise<boolean> {
    for (const element of this.#switches) {
      element.setAttribute('aria-pressed', 'false');
    }
    this.#report('', undefined);
    this.element.hidden = false;
    const isOpen = await new Promise<boolean>((resolve) => {
      this.#finish = resolve;
      this.#attempt = () => {
        if (this.#sum !== code) {
          this.#report('wrong', 'lock.wrong');
          onWrong();
          return;
        }
        this.#attempt = undefined;
        this.#report('right', 'lock.right');
        window.setTimeout(() => {
          resolve(true);
        }, SUCCESS_TIME);
      };
    });
    this.element.hidden = true;
    this.#attempt = undefined;
    return isOpen;
  }

  toggle(index: number): void {
    const element = this.#switches[index];
    if (element !== undefined && this.#attempt !== undefined) {
      const isOn = element.getAttribute('aria-pressed') === 'true';
      element.setAttribute('aria-pressed', String(!isOn));
      this.#report('', undefined);
    }
  }

  confirm(): void {
    this.#attempt?.();
  }

  close(): void {
    // Po podaniu właściwego kodu nie da się już wycofać.
    if (this.#attempt !== undefined) {
      this.#finish?.(false);
    }
  }

  #report(state: string, key: 'lock.wrong' | 'lock.right' | undefined): void {
    this.#status.dataset['state'] = state;
    const text = create('span');
    this.#status.replaceChildren(key === undefined ? text : setText(text, key));
  }

  get #sum(): number {
    return VALUES.reduce<number>((sum, value, index) => {
      const isOn = this.#switches[index]?.getAttribute('aria-pressed') === 'true';
      return isOn ? sum + value : sum;
    }, 0);
  }
}
