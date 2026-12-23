/**
 * Gładka krzywa przez podane punkty: kubiczny Hermite z nachyleniami, które nie wychodzą poza
 * sąsiednie wartości. Wartość i tempo zmian są ciągłe, także na styku końca z początkiem.
 */
export class Curve {
  readonly #times: readonly number[];
  readonly #rows: readonly (readonly number[])[];
  readonly #slopes: readonly (readonly number[])[];
  readonly #period: number | undefined;

  /** `points`: chwila i wartości. Z `period` krzywa się zapętla, a bez niego na końcach staje. */
  constructor(
    points: readonly (readonly [number, readonly number[]])[],
    period?: number,
  ) {
    this.#times = points.map(([time]) => time);
    this.#rows = points.map(([, row]) => row);
    this.#period = period;
    this.#slopes = this.#rows.map((row, index) =>
      row.map((_, column) => this.#slope(index, column)),
    );
  }

  get width(): number {
    return this.#rows[0]?.length ?? 0;
  }

  #wrap(index: number): number {
    const count = this.#rows.length;
    return ((index % count) + count) % count;
  }

  /** Odstęp i przyrost od punktu `index` do następnego. */
  #step(index: number, column: number): { span: number; rise: number } {
    const [from, to] = [this.#wrap(index), this.#wrap(index + 1)];
    let span = (this.#times[to] ?? 0) - (this.#times[from] ?? 0);
    if (span <= 0) {
      span += this.#period ?? 1;
    }
    return {
      span,
      rise: (this.#rows[to]?.[column] ?? 0) - (this.#rows[from]?.[column] ?? 0),
    };
  }

  #slope(index: number, column: number): number {
    if (this.#period === undefined && (index === 0 || index === this.#rows.length - 1)) {
      return 0;
    }
    const before = this.#step(index - 1, column);
    const after = this.#step(index, column);
    const a = before.rise / before.span;
    const b = after.rise / after.span;
    if (a * b <= 0) {
      return 0;
    }
    // Ważona średnia harmoniczna Fritscha i Butlanda: bez przestrzeleń między punktami.
    const w1 = 2 * after.span + before.span;
    const w2 = after.span + 2 * before.span;
    return (w1 + w2) / (w1 / a + w2 / b);
  }

  /** Wpisuje wartości z chwili `time` do `out`. */
  read(time: number, out: number[] | Float64Array): void {
    const times = this.#times;
    const last = times.length - 1;
    const first = times[0] ?? 0;
    let at: number;
    if (this.#period !== undefined) {
      at = first + ((((time - first) % this.#period) + this.#period) % this.#period);
    } else {
      at = Math.min(times[last] ?? 0, Math.max(first, time));
    }
    let index = last;
    while (index > 0 && (times[index] ?? 0) > at) {
      index--;
    }
    if (this.#period === undefined && index === last) {
      index = Math.max(0, last - 1);
    }
    const next = this.#wrap(index + 1);
    const { span } = this.#step(index, 0);
    const t = (at - (times[index] ?? 0)) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    for (let column = 0; column < this.width; column++) {
      const from = this.#rows[index]?.[column] ?? 0;
      const to = this.#rows[next]?.[column] ?? 0;
      out[column] =
        (2 * t3 - 3 * t2 + 1) * from +
        (t3 - 2 * t2 + t) * span * (this.#slopes[index]?.[column] ?? 0) +
        (3 * t2 - 2 * t3) * to +
        (t3 - t2) * span * (this.#slopes[next]?.[column] ?? 0);
    }
  }
}

export function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
