/**
 * Tor słońca i księżyca na niebie polskiego lata. Świat gry ma wschód po stronie +X, a północ
 * po stronie −Z, więc kamera patrzy na północny zachód, tam gdzie latem zachodzi słońce.
 */
export type Direction = [number, number, number];

const RADIANS = Math.PI / 180;
/** Szerokość geograficzna środka Polski. */
const LATITUDE = 52 * RADIANS;

interface Path {
  /** Odchylenie od równika nieba w stopniach: im większe, tym dłużej ciało jest nad horyzontem. */
  declination: number;
  /** Godzina, o której ciało stoi najwyżej, nad południem. */
  noon: number;
}

/** Wschód o 4:45, zachód o 20:45 czasu letniego. */
const SUN: Path = { declination: 21.3, noon: 12.75 };
/** Księżyc przed pełnią: wieczorem jest już wysoko, a przed świtem schodzi na północny zachód. */
const MOON: Path = { declination: 19.5, noon: 21.2 };

function follow({ declination, noon }: Path, hour: number, out: Direction): Direction {
  const angle = (hour - noon) * 15 * RADIANS;
  const tilt = declination * RADIANS;
  const east = -Math.cos(tilt) * Math.sin(angle);
  const north =
    Math.cos(LATITUDE) * Math.sin(tilt) -
    Math.sin(LATITUDE) * Math.cos(tilt) * Math.cos(angle);
  const up =
    Math.sin(LATITUDE) * Math.sin(tilt) +
    Math.cos(LATITUDE) * Math.cos(tilt) * Math.cos(angle);
  out[0] = east;
  out[1] = up;
  out[2] = -north;
  return out;
}

/** Kierunek od ziemi do słońca. */
export function sunAt(hour: number, out: Direction = [0, 0, 0]): Direction {
  return follow(SUN, hour, out);
}

export function moonAt(hour: number, out: Direction = [0, 0, 0]): Direction {
  return follow(MOON, hour, out);
}

/** Wysokość nad horyzontem w stopniach. */
export function elevationOf(direction: Readonly<Direction>): number {
  return Math.asin(Math.min(1, Math.max(-1, direction[1]))) / RADIANS;
}

/** Kierunek geograficzny w stopniach: 0 to północ, 90 wschód. */
export function azimuthOf([x, , z]: Readonly<Direction>): number {
  return (Math.atan2(x, -z) / RADIANS + 360) % 360;
}
