import { WHOLE_SCREEN, type FreeArea } from '../game/framing.js';
import type { Pad, PadKey } from '../game/arcade/pad.js';
import { button, create, icon, setText } from './dom.js';

const KEYS: Readonly<Record<string, PadKey>> = {
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  Space: 'a', KeyX: 'b', Enter: 'start', NumpadEnter: 'start',
};
/** Bliżej środka krzyżaka palec niczego nie wybiera. */
const DEAD = 0.22;

/** Sterowanie automatem: klawiatura, a na telefonie duże przyciski poza obrazem gry. */
export class ArcadePanel {
  readonly element = create('div', 'arcade-pad');
  #pad: Pad | undefined;
  #actions: { back: () => void; pause: () => void } | undefined;
  readonly #cross = create('div', 'arcade-cross');
  #listeners: AbortController | undefined;

  constructor() {
    for (const side of ['up', 'left', 'right', 'down'] as const) {
      this.#cross.append(create('i', `arcade-arrow ${side}`, icon('arrow')));
    }
    const back = button('arcade-back', undefined, () => {
      this.#actions?.back();
    });
    back.append(setText(create('span'), 'arcade.exit'), create('kbd', 'for-mouse', 'Esc'));
    this.element.append(
      back,
      this.#cross,
      create('div', 'arcade-buttons', this.#key('b', 'B'), this.#key('a', 'A')),
      this.#key('start', 'START', 'arcade-start'),
      setText(create('p', 'arcade-keys for-mouse'), 'arcade.keys'),
    );
    this.element.hidden = true;
  }

  /** Ekran bez przycisków dotykowych: w pionie nad nimi, a w poziomie między nimi. */
  get area(): FreeArea {
    const { innerWidth: width, innerHeight: height } = window;
    const cross = this.#cross.getBoundingClientRect();
    if (cross.width === 0) {
      return { ...WHOLE_SCREEN, top: 0.98, bottom: -0.98 };
    }
    if (width <= height) {
      return { left: -1, right: 1, bottom: 1 - (2 * cross.top) / height + 0.06, top: 0.82 };
    }
    const side = (2 * cross.right) / width;
    return { left: -1 + side, right: 1 - side, bottom: -0.98, top: 0.98 };
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  show(pad: Pad, actions: { back: () => void; pause: () => void }): void {
    this.hide();
    this.#pad = pad;
    this.#actions = actions;
    this.element.hidden = false;
    const { signal } = (this.#listeners = new AbortController());
    // Przechwycenie na oknie działa przed skrótami gry, więc świat nie dostaje tych klawiszy.
    const onKey = (event: KeyboardEvent): void => {
      if (event.metaKey || event.altKey || event.ctrlKey) {
        return;
      }
      event.stopImmediatePropagation();
      if (event.code === 'Escape') {
        event.preventDefault();
        if (event.type === 'keydown' && !event.repeat) {
          actions.back();
        }
        return;
      }
      const key = KEYS[event.code];
      if (key !== undefined) {
        event.preventDefault();
        if (!event.repeat) {
          pad.hold(key, event.code, event.type === 'keydown');
        }
      }
    };
    window.addEventListener('keydown', onKey, { capture: true, signal });
    window.addEventListener('keyup', onKey, { capture: true, signal });
    this.#cross.addEventListener('pointerdown', this.#steer, { signal });
    this.#cross.addEventListener('pointermove', this.#steer, { signal });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      this.#cross.addEventListener(end, this.#letGo, { signal });
    }
  }

  hide(): void {
    this.#listeners?.abort();
    this.#listeners = undefined;
    this.#pad?.release();
    this.#pad = undefined;
    this.#actions = undefined;
    this.element.hidden = true;
  }

  /** Krzyżak czyta położenie palca, więc można przesuwać kciuk bez odrywania. */
  readonly #steer = (event: PointerEvent): void => {
    if (event.type === 'pointerdown') {
      event.preventDefault();
      this.#cross.setPointerCapture(event.pointerId);
    } else if (!this.#cross.hasPointerCapture(event.pointerId)) {
      return;
    }
    const { left, top, width, height } = this.#cross.getBoundingClientRect();
    const x = ((event.clientX - left) / width) * 2 - 1;
    const y = ((event.clientY - top) / height) * 2 - 1;
    const source = `palec ${String(event.pointerId)}`;
    const isWide = Math.abs(x) > Math.abs(y) * 0.6;
    const isHigh = Math.abs(y) > Math.abs(x) * 0.6;
    this.#set('left', source, x < -DEAD && isWide);
    this.#set('right', source, x > DEAD && isWide);
    this.#set('up', source, y < -DEAD && isHigh);
    this.#set('down', source, y > DEAD && isHigh);
  };

  readonly #letGo = ({ pointerId }: PointerEvent): void => {
    for (const key of ['left', 'right', 'up', 'down'] as const) {
      this.#set(key, `palec ${String(pointerId)}`, false);
    }
  };

  #set(key: PadKey, source: string, isHeld: boolean): void {
    this.#pad?.hold(key, source, isHeld);
    this.#cross.classList.toggle(key, this.#pad?.isHeld(key) === true);
  }

  #key(key: PadKey, label: string, look = 'arcade-key'): HTMLButtonElement {
    const element = button(`${look} ${key}`, undefined, () => undefined);
    element.textContent = label;
    element.tabIndex = -1;
    const hold = (event: PointerEvent, isHeld: boolean): void => {
      this.#pad?.hold(key, `palec ${String(event.pointerId)}`, isHeld);
      element.classList.toggle('held', isHeld);
    };
    element.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      element.setPointerCapture(event.pointerId);
      hold(event, true);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      element.addEventListener(end, (event) => {
        hold(event, false);
      });
    }
    return element;
  }
}
