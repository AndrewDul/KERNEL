export interface TileSpace {
  /** Szerokość miejsca na kafelki i odstęp między nimi w pikselach. */
  width: number;
  gap: number;
  /** Najwięcej rzędów widocznych naraz. */
  lines: number;
  /** Szerokość kafelka z trzema kropkami. */
  more: number;
}

/**
 * Dzieli kafelki o podanych szerokościach na strony. Gdy wszystkie się mieszczą, strona jest
 * jedna. W przeciwnym razie każda zostawia miejsce na trzy kropki po obu stronach.
 */
export function tilePages(widths: readonly number[], space: TileSpace): number[][] {
  if (fits(widths, space)) {
    return [widths.map((_, index) => index)];
  }
  const pages: number[][] = [];
  let page: number[] = [];
  for (const [index, width] of widths.entries()) {
    const taken = page.map((item) => widths[item] ?? 0);
    if (page.length > 0 && !fits([space.more, ...taken, width, space.more], space)) {
      pages.push(page);
      page = [];
    }
    page.push(index);
  }
  pages.push(page);
  return pages;
}

/** Układa kafelki tak jak przeglądarka: następny rząd zaczyna się, gdy brakuje szerokości. */
function fits(widths: readonly number[], { width, gap, lines }: TileSpace): boolean {
  let line = 1;
  let used = 0;
  for (const tile of widths) {
    if (used > 0 && used + gap + tile > width) {
      line++;
      used = 0;
    }
    used += (used > 0 ? gap : 0) + tile;
  }
  return line <= lines;
}
