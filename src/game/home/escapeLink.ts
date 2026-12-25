import type { Vector3 } from '@babylonjs/core/Maths/math.vector.js';

/** Dokładność wpięcia z dokumentacji paczki: 2 mm i 2 stopnie. */
export const PIN_TOLERANCE = 0.002;
export const PIN_ANGLE = (2 * Math.PI) / 180;
/** Chwila klipu Startup (klatka 64 z 75), w której szafa jest gotowa. */
export const READY_AT = 64 / 30;

/** Położenie dwóch bolców wtyczki albo dwóch gniazd i kierunek wkładania. */
export interface Pins {
  a: Vector3;
  b: Vector3;
  /** Kierunek, w którym wchodzą bolce. */
  into: Vector3;
}

/** Oba bolce siedzą we właściwych gniazdach i wchodzą prosto. */
export function isSeated(plug: Pins, socket: Pins): boolean {
  const angle = Math.acos(
    Math.max(-1, Math.min(1, plug.into.normalizeToNew().dot(socket.into.normalizeToNew()))),
  );
  return (
    plug.a.subtract(socket.a).length() <= PIN_TOLERANCE &&
    plug.b.subtract(socket.b).length() <= PIN_TOLERANCE &&
    angle <= PIN_ANGLE
  );
}

/** Bolce tkwią w gniazdach, ale odwrotnie: styk A trafił w gniazdo B. */
export function isCrossed(plug: Pins, socket: Pins): boolean {
  return isSeated({ ...plug, a: plug.b, b: plug.a }, socket);
}

export type LinkState = 'off' | 'starting' | 'ready';

/**
 * Stan szafy połączeniowej. Rozruch trwa tylko wtedy, gdy w tej samej chwili oba bolce Pixa
 * tkwią w gnieździe, a Patch trzyma opuszczoną dźwignię. Zgłasza gotowość raz na podłączenie.
 */
export class EscapeLink {
  #state: LinkState = 'off';
  #time = 0;
  /** W tym podłączeniu gotowość została już zgłoszona. */
  #hasReported = false;
  readonly #onChange: (state: LinkState) => void;
  readonly #onReady: () => void;

  constructor(onChange: (state: LinkState) => void, onReady: () => void) {
    this.#onChange = onChange;
    this.#onReady = onReady;
  }

  get state(): LinkState {
    return this.#state;
  }

  update(dt: number, hasPins: boolean, hasLever: boolean): void {
    if (!hasPins && !hasLever) {
      this.#hasReported = false;
    }
    if (!hasPins || !hasLever) {
      this.#time = 0;
      this.#set('off');
      return;
    }
    this.#time += dt;
    if (this.#time < READY_AT) {
      this.#set('starting');
      return;
    }
    this.#set('ready');
    if (!this.#hasReported) {
      this.#hasReported = true;
      this.#onReady();
    }
  }

  #set(state: LinkState): void {
    if (state !== this.#state) {
      this.#state = state;
      this.#onChange(state);
    }
  }
}
