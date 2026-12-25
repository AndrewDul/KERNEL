import type { TextKey } from '../../i18n/index.js';
import type { WorldId } from '../../game/chapter.js';
import type { Vec2 } from '../../game/movement.js';
import { ELEVATION_SIN } from '../../game/view.js';
import type { PlaceId } from './mapState.js';

/**
 * Obraz mapy to jeden kadr kamery gry obejmujący cały świat rozdziału. Kamera gry nigdy się
 * nie obraca, więc ten sam obraz wygląda jak model 3D na dużej mapie i na mini mapce.
 * Zapisują go narzędzia z src/dev, które korzystają z tych samych liczb.
 */
export interface MapSheet {
  /** Katalog obrazów w assets/map, z ukośnikiem na końcu. */
  folder: string;
  /** Wymiary kadru w metrach. */
  width: number;
  height: number;
  /** Punkt w środku kadru leży nad środkiem mapy na tej wysokości. */
  focusY: number;
  /** Środek makiety: to samo x i z. */
  middle: number;
  /** Makieta jest odcięta na tych liniach, żeby bliższe ściany nie zasłaniały środka. */
  near: number;
  far: number;
  bottom: number;
  title: TextKey;
  /** Miejsca w kolejności z listy. */
  places: readonly PlaceId[];
  hasMedusas: boolean;
  /** Jasność podłogi mini mapki w miejscu wyciętych bliższych modeli. */
  cutShade: number;
}

const BIN: MapSheet = {
  folder: '',
  width: 190,
  height: 128,
  focusY: 6,
  middle: 0,
  near: 62,
  far: -66,
  bottom: -5,
  title: 'map.bin',
  places: ['home', 'edge', 'corner', 'container'],
  hasMedusas: true,
  cutShade: 0.22,
};

const VILLAGE: MapSheet = {
  folder: 'pierwszy-oddech/',
  width: 342,
  height: 228,
  focusY: 3,
  // Jezioro sięga dalej na wschód i południe niż sama wieś.
  middle: 22.1,
  near: 140,
  far: -95.8,
  bottom: -5,
  title: 'map.village',
  places: [
    'cabinet',
    'linden',
    'well',
    'inn',
    'shop',
    'workshop',
    'bakery',
    'mill',
    'bridge',
    'echo',
    'farm',
    'pier',
    'boat',
    'island',
  ],
  hasMedusas: false,
  // Pod wyciętym drzewem jest zwykła łąka.
  cutShade: 1,
};

export const MAP_SHEETS: Readonly<Record<WorldId, MapSheet>> = {
  'the-bin': BIN,
  'pierwszy-oddech': VILLAGE,
};

/** Wysokości zapisane w obrazie wysokości od 1 do 255. Zero oznacza puste miejsce. */
export const MAP_HEIGHTS = { lowest: -6, span: 32 } as const;

/** Ile metrów w górę kadru daje metr wysokości w świecie. */
export const RISE = Math.sqrt(1 - ELEVATION_SIN * ELEVATION_SIN);

/** Przesunięcie na ekranie w metrach kadru: `x` w prawo, `y` w dół. */
export interface ScreenPoint {
  x: number;
  y: number;
}

/** Położenie punktu świata względem punktu (0, 0, 0). */
export function toScreen(x: number, y: number, z: number): ScreenPoint {
  return {
    x: (x - z) * Math.SQRT1_2,
    y: (x + z) * Math.SQRT1_2 * ELEVATION_SIN - y * RISE,
  };
}

/** Położenie punktu świata na obrazie mapy: od 0 do 1 w prawo i w dół. */
export function toMap(sheet: MapSheet, x: number, y: number, z: number): ScreenPoint {
  const at = toScreen(x - sheet.middle, y - sheet.focusY, z - sheet.middle);
  return { x: 0.5 + at.x / sheet.width, y: 0.5 + at.y / sheet.height };
}

/**
 * Miejsce świata pod wskazanym punktem obrazu, od 0 do 1. Undefined poza makietą. Podłoga jest nierówna,
 * więc jej wysokość dobiera się w kilku krokach.
 */
export function fromMap(sheet: MapSheet, { x, y }: ScreenPoint, floor: (x: number, z: number) => number): Vec2 & { y: number } | undefined {
  const right = (x - 0.5) * sheet.width * Math.SQRT2;
  let height = 0;
  let at = { x: 0, z: 0 };
  for (let step = 0; step < 6; step++) {
    const down = (((y - 0.5) * sheet.height + (height - sheet.focusY) * RISE) / ELEVATION_SIN) * Math.SQRT2;
    at = { x: sheet.middle + (down + right) / 2, z: sheet.middle + (down - right) / 2 };
    height = floor(at.x, at.z);
  }
  const isInside = [at.x, at.z].every((value) => value > sheet.far && value < sheet.near);
  return isInside ? { ...at, y: height } : undefined;
}

/** Kierunek po podłodze jako kąt na ekranie: 0 w prawo, dodatni w dół. */
export function screenAngle({ x, z }: Vec2): number {
  const at = toScreen(x, 0, z);
  return Math.atan2(at.y, at.x);
}
