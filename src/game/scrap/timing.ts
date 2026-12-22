/** Wygładzone przejście od 0 do 1. */
export function smooth(value: number): number {
  const share = Math.max(0, Math.min(1, value));
  return share * share * (3 - 2 * share);
}

/**
 * Powtarzalne zdarzenia w nierównych odstępach od `low` do `high` sekund, zależne od fazy.
 * Ten sam wzór ma shader w scrapPlugin.ts.
 */
export function eventAt(
  time: number,
  phase: number,
  low: number,
  high: number,
): { elapsed: number; index: number } {
  const mean = (low + high) / 2;
  const start = (index: number): number =>
    index * mean + (high - low) * 0.25 * Math.sin(index * 5.12 + phase * 19.31);
  const local = time + phase * mean;
  let index = Math.floor(local / mean);
  if (start(index) > local) {
    index--;
  } else if (start(index + 1) <= local) {
    index++;
  }
  return { elapsed: local - start(index), index };
}

export function sinceEvent(time: number, phase: number, low: number, high: number): number {
  return eventAt(time, phase, low, high).elapsed;
}
