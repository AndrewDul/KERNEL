/** Rozkład czasów klatek w milisekundach. */
export interface Spread {
  median: number;
  p95: number;
  p99: number;
  longest: number;
}

export interface FrameStatistics extends Spread {
  frames: number;
  fps: number;
  /** Klatki dłuższe niż 33,3, 50 i 100 ms. */
  over33: number;
  over50: number;
  over100: number;
}

const round = (value: number): number => Math.round(value * 100) / 100;

export function spreadOf(samples: readonly number[]): Spread | undefined {
  if (samples.length === 0) {
    return undefined;
  }
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (part: number): number =>
    round(sorted[Math.min(sorted.length - 1, Math.floor(part * sorted.length))] ?? 0);
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), longest: at(1) };
}

export function statisticsOf(frames: readonly number[]): FrameStatistics | undefined {
  const spread = spreadOf(frames);
  if (spread === undefined) {
    return undefined;
  }
  // Ekran 30 Hz pokazuje klatkę co 33,3 ms, a przeglądarki zaokrąglają czas do 1 ms.
  const over = (limit: number): number => frames.filter((time) => time > limit).length;
  const total = frames.reduce((sum, time) => sum + time, 0);
  return {
    ...spread,
    frames: frames.length,
    fps: round((frames.length * 1000) / total),
    over33: over(34.4),
    over50: over(50),
    over100: over(100),
  };
}

/** Środkowy z kilku przebiegów, żeby jednorazowe zakłócenie nie zmieniało wyniku. */
export function middleRun<T extends { frame: FrameStatistics | undefined }>(
  runs: readonly T[],
): T | undefined {
  const sorted = [...runs].sort(
    (a, b) => (a.frame?.median ?? Infinity) - (b.frame?.median ?? Infinity),
  );
  return sorted[Math.floor((sorted.length - 1) / 2)];
}
