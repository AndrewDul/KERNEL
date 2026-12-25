import type { BaseTexture } from '@babylonjs/core/Materials/Textures/baseTexture.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import { computeSky, createSky, type Rgb, type SkyState } from '../daytime/skyState.js';

export const WATER_LEVEL = -0.6;

/** Budynek z odsłoniętym wnętrzem. */
export interface OpenHouse {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
  floor: number;
  /** Od 0 (dach na miejscu) do 1 (wnętrze odsłonięte). */
  open: number;
}

/** Dwa domy naraz wystarczą: jeden się odsłania, a poprzedni zamyka. */
export const OPEN_HOUSES = 2;

/** Metry na piksel, od których obraz się uspokaja i przy których jest całkiem spokojny. */
const CALM_FROM = 0.004;
const CALM_TO = 0.029;
/** Metry na piksel i udział kęp liści, który przy nich zostaje. Progi modeli ma trees.py. */
const LEAF_SHARES = [
  [0.0095, 1],
  [0.0175, 0.66],
  [0.042, 0.4],
] as const;

/** Udział rysowanych kęp liści. Maleje płynnie, więc zmiana wariantu drzewa jest niewidoczna. */
export function leafShare(pixelSize: number): number {
  const [near, middle, far] = LEAF_SHARES;
  const [from, to] = pixelSize < middle[0] ? [near, middle] : [middle, far];
  const t = Math.min(1, Math.max(0, (pixelSize - from[0]) / (to[0] - from[0])));
  return from[1] + (to[1] - from[1]) * t;
}

/** Mnożniki ze studia graficznego. W grze mają zawsze wartości początkowe. */
export interface Tuning {
  sun: number;
  ambient: number;
  /** Siła światła prześwitującego przez liście. */
  foliage: number;
  /** Udział kęp liści względem profilu. */
  leaves: number;
}

export const NO_TUNING: Readonly<Tuning> = { sun: 1, ambient: 1, foliage: 0.55, leaves: 1 };

/** Stan wspólny dla materiałów wsi, aktualizowany raz na klatkę. */
export class Climate {
  time = 0;
  /** O ile przesuwa się cień na metr wysokości, żeby zebrać też to, co stoi poza kadrem. */
  readonly shade = { x: 0, z: 0 };
  /** Pora dnia: światło, niebo, mgła i lampy. */
  readonly sky: SkyState = computeSky(15, createSky());
  /** Lampy według pól wsi, ich dane oraz wysokość i wilgotność ziemi. */
  maps: { cells: BaseTexture; lamps: BaseTexture; ground: BaseTexture } | undefined;
  /** Siła wiatru od 0 do 1. */
  wind = 0.55;
  viewWidth = 20;
  /** Ile metrów świata mieści się w jednym pikselu obrazu. */
  pixelSize = 0.012;
  /** Od 0 (blisko) do 1 (daleko): jak mocno uspokajają się drobne szczegóły. */
  calm = 0;
  /** Próbki na piksel. Od dwóch brzegi liści wygładza krycie próbek. */
  samples = 1;
  /** Udział rysowanych kęp i ich powiększenie. */
  plants = { share: 1, grow: 1 };
  /** Udział kęp liści na drzewach i krzewach. */
  leaves = 1;
  /** Patch: położenie stóp. Ma cień kontaktowy tak jak Pix. */
  readonly friend = new Vector3(1e4, 0, 1e4);
  /** Najbliższy mieszkaniec wsi. Korony nie zasłaniają go, gdy Pix stoi obok. */
  readonly guest = new Vector3(1e4, 0, 1e4);
  readonly tuning: Tuning = { ...NO_TUNING };
  readonly focus = new Vector3();
  /** Tułów Pixa. Wokół niego przejrzyścieją korony, a trawa się ugina. */
  readonly hero = new Vector3();
  heroRadius = 2.4;
  /** Stopy Pixa. */
  heroFloor = 0;
  /** Łódka: środek x, z oraz cosinus i sinus obrotu. W jej kadłubie nie ma wody. */
  readonly boat: [number, number, number, number] = [1e4, 1e4, 1, 0];
  readonly houseAreas = new Float32Array(OPEN_HOUSES * 4);
  readonly houseLevels = new Float32Array(OPEN_HOUSES * 4);

  /** Przelicza porę dnia. */
  setHour(hour: number): void {
    computeSky(hour, this.sky);
    const [x, y, z] = this.sky.lightDirection;
    this.shade.x = -x / y;
    this.shade.z = -z / y;
    const { sun, ambient } = this.tuning;
    if (sun !== 1 || ambient !== 1) {
      this.sky.sunIntensity *= sun;
      this.sky.moonIntensity *= sun;
      this.sky.sunshine = this.sky.sunshine.map((part) => part * sun) as Rgb;
      this.sky.ambientIntensity *= ambient;
    }
  }

  /** Szczegóły zależą od wielkości piksela, więc duży ekran pokazuje ich więcej niż mały. */
  setPixelSize(size: number): void {
    this.pixelSize = size;
    const t = Math.min(1, Math.max(0, (size - CALM_FROM) / (CALM_TO - CALM_FROM)));
    this.calm = t * t * (3 - 2 * t);
    this.leaves = Math.min(1, leafShare(size) * this.tuning.leaves);
  }

  setHouse(slot: number, house: OpenHouse | undefined): void {
    if (house === undefined) {
      this.houseLevels[slot * 4 + 1] = 0;
      return;
    }
    this.houseAreas.set([house.minX, house.minZ, house.maxX, house.maxZ], slot * 4);
    this.houseLevels.set([house.floor, house.open, 0, 0], slot * 4);
  }
}
