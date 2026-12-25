export const PAD_KEYS = ['left', 'right', 'up', 'down', 'a', 'b', 'start'] as const;
export type PadKey = (typeof PAD_KEYS)[number];

/** Stan sterowników automatu. Klawiatura i ekran dotykowy trzymają te same przyciski niezależnie. */
export class Pad {
  readonly #holders = new Map<PadKey, Set<string>>();
  readonly #pressed = new Set<PadKey>();

  /** `source` to klawisz albo palec, więc puszczenie jednego nie zwalnia drugiego. */
  hold(key: PadKey, source: string, isHeld: boolean): void {
    const holders = this.#holders.get(key) ?? new Set<string>();
    this.#holders.set(key, holders);
    if (isHeld) {
      if (holders.size === 0) {
        this.#pressed.add(key);
      }
      holders.add(source);
    } else {
      holders.delete(source);
    }
  }

  isHeld(key: PadKey): boolean {
    return (this.#holders.get(key)?.size ?? 0) > 0;
  }

  /** Przycisk wciśnięty od poprzedniego kroku. Krótkie dotknięcie między krokami też się liczy. */
  wasPressed(key: PadKey): boolean {
    return this.#pressed.has(key);
  }

  get x(): number {
    return Number(this.isHeld('right')) - Number(this.isHeld('left'));
  }

  get y(): number {
    return Number(this.isHeld('down')) - Number(this.isHeld('up'));
  }

  /** Koniec kroku gry: nowe wciśnięcia zostały już odczytane. */
  settle(): void {
    this.#pressed.clear();
  }

  /** Utrata fokusu, obrót telefonu albo odejście od automatu puszcza wszystko. */
  release(): void {
    this.#holders.clear();
    this.#pressed.clear();
  }
}
