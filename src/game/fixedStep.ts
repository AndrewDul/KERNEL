/** Symulacja o stałym kroku, niezależna od liczby klatek na sekundę. */
export class FixedStep {
  #accumulator = 0;

  constructor(
    readonly step: number,
    private readonly maxFrame = 0.1,
  ) {}

  /** Wykonuje należne kroki i zwraca ułamek kroku do interpolacji obrazu. */
  advance(elapsed: number, run: (dt: number) => void): number {
    // Po przerwie (np. ukryta karta) gra nie nadrabia zaległości.
    this.#accumulator += Math.min(elapsed, this.maxFrame);
    while (this.#accumulator >= this.step) {
      this.#accumulator -= this.step;
      run(this.step);
    }
    return this.#accumulator / this.step;
  }
}
