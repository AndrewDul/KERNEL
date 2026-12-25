import { before, facing, reach, release, type Actor, type Grip } from '../home/gestures.js';
import type { PixParts } from './pixParts.js';
import { during, type Script } from './script.js';

export type Weather = 'rain' | 'gust' | 'glare';

/** Pix wystawia dłoń na krople, patrzy na nie i zerka w górę. Nad głowę jego krótka ręka nie sięga. */
function* rainReflex(actor: Actor, parts: PixParts | undefined): Script {
  const { puppet } = actor;
  const { pose } = puppet;
  const palm = (): Grip => ({
    point: before(puppet, -0.5, 0.98, 0.52),
    fingers: facing(puppet, -0.3, 0.12, 1),
    thumb: facing(puppet, -1, 0.1, -0.3),
    curl: 0.12,
  });
  yield* reach(actor, 'right', 0.5, palm, { isHeadFree: true });
  yield* during(1.1, (share) => {
    const ease = Math.min(1, share * 4);
    pose.headPitch = 0.16 * ease;
    pose.headYaw = -0.24 * ease;
  });
  if (parts !== undefined) {
    parts.eyes = 0.45;
  }
  yield* during(1.2, (share) => {
    const ease = Math.min(1, share * 3);
    pose.headPitch = 0.16 - 0.4 * ease;
    pose.headYaw = -0.24 + 0.2 * ease + 0.06 * Math.sin(share * 7);
  });
  if (parts !== undefined) {
    parts.eyes = 1;
  }
  yield* release(actor, 0.5);
}

/** Reakcja stojącego Pixa na pogodę: dłoń na krople albo nad oczy, zmrużone oczy i oparcie się wiatrowi. */
export function* weatherReflex(actor: Actor, parts: PixParts | undefined, kind: Weather): Script {
  if (kind === 'rain') {
    yield* rainReflex(actor, parts);
    return;
  }
  const { puppet } = actor;
  const { pose } = puppet;
  const cover = (): Grip => ({
    point: before(puppet, -0.36, 1.26, 0.56),
    fingers: facing(puppet, 0.75, 0.75, 0.1),
    thumb: facing(puppet, 0.3, -0.3, -1),
    curl: 0.15,
  });
  const lean = kind === 'gust' ? 0.2 : -0.05;
  const squint = (value: number): void => {
    if (parts !== undefined) {
      parts.eyes = value;
    }
  };
  squint(0.45);
  yield* reach(actor, 'right', 0.45, cover, {
    stance: { tilt: kind === 'gust' ? -0.12 : 0, push: 0, crouch: kind === 'glare' ? 0 : 0.03, lean, twist: kind === 'glare' ? 0.12 : 0 },
    isHeadFree: true,
  });
  yield* during(1.5, (share) => {
    pose.headPitch = 0.1 + 0.03 * Math.sin(share * 12);
    pose.headYaw = kind === 'glare' ? -0.3 : 0.12 * Math.sin(share * 6);
    if (kind === 'gust') {
      pose.tilt = -0.12 + 0.03 * Math.sin(share * 14);
    }
  });
  squint(1);
  yield* release(actor, 0.5);
}

/**
 * Odruchy nakładają się na stojącego Pixa i nie zabierają sterowania. Krok albo dowolna czynność
 * gracza od razu kończy odruch, a dłoń opada w ułamku sekundy.
 */
export class Reflexes {
  readonly #actor: Actor;
  readonly #parts: () => PixParts | undefined;
  #script: Script | undefined;
  #isEnding = false;
  /** Trwający odruch albo pusty napis. */
  name = '';

  constructor(actor: Actor, parts: () => PixParts | undefined) {
    this.#actor = actor;
    this.#parts = parts;
  }

  get isActive(): boolean {
    return this.#script !== undefined;
  }

  start(name: string, script: Script): void {
    if (this.#script === undefined) {
      this.#script = script;
      this.#isEnding = false;
      this.name = name;
    }
  }

  react(kind: Weather): void {
    this.start(kind, weatherReflex(this.#actor, this.#parts(), kind));
  }

  /** `isTaken` oznacza, że pozą zajęła się już inna scenka, więc odruch znika od razu. */
  update(dt: number, isMoving: boolean, isTaken: boolean): void {
    if (this.#script === undefined) {
      return;
    }
    const { puppet } = this.#actor;
    if ((isMoving || isTaken) && !this.#isEnding) {
      this.#isEnding = true;
      const parts = this.#parts();
      if (parts !== undefined) {
        parts.eyes = 1;
      }
      if (!isTaken) {
        puppet.lift = 0;
      }
      this.#script = release(this.#actor, 0.18);
    }
    if (isTaken) {
      // Ostatnia klatka opuszczania dłoni od razu, żeby nowa scenka zaczęła z czystej pozy.
      while (this.#script.next(1).done !== true) {
        // Skrypt opuszczania ma stały, krótki czas.
      }
      this.#script = undefined;
    } else if (this.#script.next(dt).done === true) {
      this.#script = undefined;
      puppet.lift = 0;
    }
    if (this.#script === undefined) {
      this.name = '';
    }
  }
}
