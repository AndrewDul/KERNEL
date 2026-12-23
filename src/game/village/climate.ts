import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';

/** Kierunek promieni słońca: letnie popołudnie, słońce na południowym zachodzie. */
export const SUN_DIRECTION: readonly [number, number, number] = [0.5, -0.74, -0.45];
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

/** Stan wspólny dla materiałów wsi, aktualizowany raz na klatkę. */
export class Climate {
  time = 0;
  /** Siła wiatru od 0 do 1. */
  wind = 0.55;
  viewWidth = 20;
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

  setHouse(slot: number, house: OpenHouse | undefined): void {
    if (house === undefined) {
      this.houseLevels[slot * 4 + 1] = 0;
      return;
    }
    this.houseAreas.set([house.minX, house.minZ, house.maxX, house.maxZ], slot * 4);
    this.houseLevels.set([house.floor, house.open, 0, 0], slot * 4);
  }
}
