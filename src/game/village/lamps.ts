import { Constants } from '@babylonjs/core/Engines/constants.js';
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { smoothstep } from '../daytime/curve.js';
import type { Rgb, SkyState } from '../daytime/skyState.js';
import { WATER_LEVEL } from './climate.js';
import { VILLAGE_SIZE } from './villageGrid.js';
import type { Point, Spot, VillageWorld } from './world.js';

/** Bok pola listy lamp w metrach. Shader w każdym polu sprawdza najwyżej osiem lamp. */
export const LAMP_CELL = 2;
export const LAMPS_PER_CELL = 8;
/** Numer lampy mieści się w bajcie, a zero znaczy brak lampy. */
const MOST_LAMPS = 255;
const ROWS = 3;
const HALF = VILLAGE_SIZE / 2;
const CELLS = VILLAGE_SIZE / LAMP_CELL;

/** Jak rozchodzi się światło: na wszystkie strony, od ściany w jedną stronę albo w pokoju. */
export const LampShape = { Open: 0, Wall: 1, Room: 2 } as const;
type Shape = (typeof LampShape)[keyof typeof LampShape];

export interface Lamp {
  at: Spot;
  range: number;
  /** Liniowa barwa razem z siłą. */
  colour: Rgb;
  shape: Shape;
  /** Kierunek od ściany (x, z) albo prostokąt pokoju. */
  side: [number, number, number, number];
  /** Bieżąca jasność od 0 do 1 dla pory dnia. */
  glow: (sky: SkyState) => number;
  /** Dzienne światło z okien, które odbija się od ścian pokoju. */
  day?: Rgb;
  /** Oświetla tylko otoczenie. Postacie dostają to światło inną drogą. */
  isGroundOnly?: boolean;
  /** Lampa na łódce. Jej miejsce wpisuje się do pól osobno, przy każdym ruchu. */
  isMobile?: boolean;
}

const AMBER: Rgb = [1, 0.47, 0.15];
const WARM: Rgb = [1, 0.42, 0.11];
const DAYLIGHT: Rgb = [1, 0.9, 0.76];
const TEAL: Rgb = [0.05, 0.75, 0.72];

/** Lampy zapalają się po kolei: próg jasności zależy od losu lampy. */
export function lampGlow(seed: number, dusk: number): number {
  const from = 0.22 + 0.5 * seed;
  return smoothstep(from, from + 0.14, dusk);
}

/** Losy okna z tools/village/kit.py: zapalenie, zgaszenie i rodzaj domu. */
export type WindowSeed = readonly [number, number, number];

/**
 * Jasność okna. W gospodzie świeci się do rana, w domach światła gasną między 22 a 1:30,
 * a część okien zostaje ciemna. Ten sam wzór ma `vWindowGlow` w shaderze.
 */
export function windowGlow(
  [on, off, kind]: WindowSeed,
  {
    artificialLightFactor,
    lateHours,
  }: Pick<SkyState, 'artificialLightFactor' | 'lateHours'>,
): number {
  const isInn = kind > 0.75;
  if (!isInn && (kind > 0.25 || on > 0.74)) {
    return 0;
  }
  const end = isInn ? 30 : 4 + 3.5 * off;
  return (
    lampGlow(on, artificialLightFactor) * (1 - smoothstep(end, end + 0.04, lateHours))
  );
}

/** Stały los z położenia, żeby każda lampa miała zawsze tę samą porę. */
function seedOf([x, , z]: Spot): number {
  const value = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function scaled(colour: Rgb, strength: number): Rgb {
  return [colour[0] * strength, colour[1] * strength, colour[2] * strength];
}

interface Aimed extends Point {
  yaw?: number;
  seed?: WindowSeed;
  size?: [number, number];
}

/** Zbiera światła całej wsi ze spisu świata. */
export function collectLamps({ budynki, lampy }: VillageWorld): Lamp[] {
  const lamps: Lamp[] = [];
  const add = (
    { at, yaw }: Aimed,
    range: number,
    colour: Rgb,
    strength: number,
    glow: Lamp['glow'],
    out = 0,
  ): void => {
    const angle = ((yaw ?? 0) * Math.PI) / 180;
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    lamps.push({
      at: [at[0] + dx * out, at[1], at[2] + dz * out],
      range,
      colour: scaled(colour, strength),
      shape: yaw === undefined ? LampShape.Open : LampShape.Wall,
      side: [dx, dz, 0, 0],
      glow,
    });
  };
  const addLamp = (point: Aimed, range = 7, strength = 7): void => {
    const seed = seedOf(point.at);
    add(point, range, AMBER, strength, (sky) =>
      lampGlow(seed, sky.artificialLightFactor),
    );
  };
  const addPanel = (point: Aimed): void => {
    add(point, 1.8, TEAL, 0.42, (sky) => 0.15 + 0.85 * sky.nightFactor, 0.12);
  };
  for (const { points, interior } of budynki) {
    const [minX, minZ, maxX, maxZ] = interior;
    for (const point of points as Aimed[]) {
      const { kind, at, seed, size } = point;
      if (kind === 'lamp') {
        addLamp(point);
      } else if (kind === 'glow') {
        addPanel(point);
      } else if (kind === 'window' && seed !== undefined) {
        add(
          point,
          4.6,
          WARM,
          seed[2] > 0.75 ? 3.2 : 2.3,
          (sky) => windowGlow(seed, sky),
          0.3,
        );
      } else if (kind === 'room') {
        const wide = Math.max(size?.[0] ?? 4, size?.[1] ?? 4);
        lamps.push({
          // W dużej sali światło wisi wyżej. Tuż nad głową wypalałoby Pixa przy środkowym stole.
          at: [at[0], at[1] + 2.15 + Math.max(0, wide - 8) * 0.11, at[2]],
          range: Math.min(11, 4.5 + wide * 0.75),
          colour: scaled(AMBER, 4.6 + wide),
          shape: LampShape.Room,
          side: [minX, minZ, maxX, maxZ],
          glow: ({ artificialLightFactor }) =>
            smoothstep(0.05, 0.6, artificialLightFactor),
          day: scaled(DAYLIGHT, 3.2 + wide * 0.85),
        });
      }
    }
  }
  for (const point of lampy) {
    if (point.kind === 'lamp') {
      addLamp({ kind: point.kind, at: point.at }, 8, 8);
    } else if (point.kind === 'spot') {
      addLamp({ kind: point.kind, at: point.at }, 2.6, 1.3);
    } else {
      addPanel(point);
    }
  }
  return lamps.slice(0, MOST_LAMPS);
}

/** Latarnia łódki i jej reflektor. Oba płyną razem z kadłubem. */
export function boatLamps({ lodka }: VillageWorld): { lantern: Lamp; beam: Lamp & { power: number } } {
  const at = lodka.points.find(({ kind }) => kind === 'lamp')?.at ?? [lodka.x, WATER_LEVEL + 1, lodka.z];
  const seed = seedOf(at);
  const base = { shape: LampShape.Open, side: [0, 0, 0, 0] as Lamp['side'], isMobile: true };
  const beam = {
    ...base,
    at: [lodka.x, WATER_LEVEL + 1.4, lodka.z] as Spot,
    range: 8,
    colour: scaled([1, 0.86, 0.62], 11),
    power: 0,
    glow: () => beam.power,
  };
  return {
    lantern: { ...base, at: [...at], range: 4.5, colour: scaled(AMBER, 3), glow: (sky) => lampGlow(seed, sky.artificialLightFactor) },
    beam,
  };
}

/** Jak mocno lampa działa w polu o środku (x, z): światłem albo odbiciem w wodzie. */
function weightOf(
  { at, range, colour, shape, side }: Lamp,
  x: number,
  z: number,
): number {
  const slack = LAMP_CELL * 0.71;
  if (shape === LampShape.Room) {
    const [minX, minZ, maxX, maxZ] = side;
    if (x < minX - 1 || x > maxX + 1 || z < minZ - 1 || z > maxZ + 1) {
      return 0;
    }
  } else if (shape === LampShape.Wall) {
    if ((x - at[0]) * side[0] + (z - at[2]) * side[1] < -0.55 - slack) {
      return 0;
    }
  }
  const strength = Math.max(...colour);
  const flat = Math.max(0, Math.hypot(x - at[0], z - at[2]) - slack);
  const edge = Math.max(0, 1 - (flat * flat) / (range * range));
  // Odbicie lampy widać w wodzie przed nią: kamera patrzy z góry wzdłuż (−1, −1, −1).
  const lift = at[1] - WATER_LEVEL;
  const mirrored = Math.hypot(x - at[0] - lift, z - at[2] - lift);
  const reflected = lift > 0 && mirrored < 2.2 + slack ? 0.4 : 0;
  return strength * Math.max((edge * edge) / (flat * flat + 2), reflected);
}

/** Lista najwyżej ośmiu najsilniejszych lamp dla każdego pola wsi. */
export function sortLamps(lamps: readonly Lamp[]): Uint8Array {
  const cells = new Uint8Array(CELLS * CELLS * LAMPS_PER_CELL);
  for (let row = 0; row < CELLS; row++) {
    for (let column = 0; column < CELLS; column++) {
      const x = (column + 0.5) * LAMP_CELL - HALF;
      const z = (row + 0.5) * LAMP_CELL - HALF;
      const near = lamps
        .map((lamp, index) => ({ index, weight: lamp.isMobile === true ? 0 : weightOf(lamp, x, z) }))
        .filter(({ weight }) => weight > 0.002)
        .sort((a, b) => b.weight - a.weight)
        .slice(0, LAMPS_PER_CELL);
      for (const [slot, { index }] of near.entries()) {
        cells[(row * CELLS + column) * LAMPS_PER_CELL + slot] = index + 1;
      }
    }
  }
  return cells;
}

/**
 * Światła wsi bez świateł silnika: shader czyta z tekstury lampy swojego pola. Liczba lamp
 * w całej wsi nie wpływa więc na koszt, a żadna nie znika przy ruchu kamery.
 */
export class Lamps {
  readonly lamps: readonly Lamp[];
  readonly cells: RawTexture;
  readonly data: RawTexture;
  readonly #values: Float32Array;
  readonly #glows: Float32Array;
  /** Jasność dnia w pokojach, barwa po barwie. */
  readonly #day: Rgb = [-1, -1, -1];

  /** Pola bez lamp ruchomych i pola, w których lampy ruchome są teraz. */
  readonly #still: Uint8Array;
  readonly #shown: Uint8Array;
  #placed = '';

  constructor(scene: Scene, world: VillageWorld, extra: readonly Lamp[] = []) {
    this.lamps = [...extra, ...collectLamps(world)].slice(0, MOST_LAMPS);
    this.#glows = new Float32Array(this.lamps.length).fill(-1);
    const width = MOST_LAMPS + 1;
    this.#values = new Float32Array(width * ROWS * 4);
    for (const [index, { at, range, side }] of this.lamps.entries()) {
      this.#values.set([...at, range], (index + 1) * 4);
      this.#values.set(side, (width * 2 + index + 1) * 4);
    }
    this.#still = sortLamps(this.lamps);
    this.#shown = this.#still.slice();
    this.cells = RawTexture.CreateRGBATexture(
      this.#shown,
      (CELLS * LAMPS_PER_CELL) / 4,
      CELLS,
      scene,
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    );
    this.data = RawTexture.CreateRGBATexture(
      this.#values,
      width,
      ROWS,
      scene,
      false,
      false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
      Constants.TEXTURETYPE_FLOAT,
    );
  }

  /** Wpisuje lampy ruchome do pól wokół ich nowych miejsc. Drobne ruchy pomija. */
  follow(): void {
    const mobile = [...this.lamps.entries()].filter(([, { isMobile }]) => isMobile === true);
    const placed = mobile.map(([, { at }]) => `${(at[0] * 4).toFixed(0)},${(at[2] * 4).toFixed(0)}`).join(';');
    if (placed === this.#placed) {
      return;
    }
    this.#placed = placed;
    this.#shown.set(this.#still);
    for (const [index, lamp] of mobile) {
      const { at, range } = lamp;
      const cell = (value: number): number => Math.max(0, Math.min(CELLS - 1, Math.floor((value + HALF) / LAMP_CELL)));
      for (let row = cell(at[2] - range); row <= cell(at[2] + range); row++) {
        for (let column = cell(at[0] - range); column <= cell(at[0] + range); column++) {
          const from = (row * CELLS + column) * LAMPS_PER_CELL;
          const free = this.#shown.subarray(from, from + LAMPS_PER_CELL).indexOf(0);
          this.#shown[from + (free < 0 ? LAMPS_PER_CELL - 1 : free)] = index + 1;
        }
      }
      this.#values.set([...at, range], (index + 1) * 4);
    }
    this.cells.update(this.#shown);
    this.data.update(this.#values);
  }

  /** Liczba lamp, które teraz świecą. */
  get lit(): number {
    return this.#glows.reduce((count, glow) => count + (glow > 0.02 ? 1 : 0), 0);
  }

  /** Wysyła jasność lamp na kartę tylko wtedy, gdy coś się zmieniło. */
  update(sky: SkyState): void {
    let isChanged = false;
    const row = (MOST_LAMPS + 1) * 4;
    const isNewDay = sky.level.some(
      (part, i) => Math.abs(part - (this.#day[i] ?? 0)) > 0.004,
    );
    if (isNewDay) {
      for (const i of [0, 1, 2] as const) {
        this.#day[i] = sky.level[i];
      }
    }
    for (const [index, { colour, shape, glow, day }] of this.lamps.entries()) {
      const value = glow(sky);
      const before = this.#glows[index] ?? -1;
      const isSame =
        before === value ||
        (Math.abs(before - value) < 0.004 && value !== 0 && value !== 1);
      if (isSame && !(isNewDay && day !== undefined)) {
        continue;
      }
      this.#glows[index] = value;
      isChanged = true;
      const to = row + (index + 1) * 4;
      for (const i of [0, 1, 2] as const) {
        this.#values[to + i] = colour[i] * value + (day?.[i] ?? 0) * this.#day[i];
      }
      // Rodzaj lampy w części całkowitej, a jasność klosza w ułamku.
      this.#values[to + 3] = shape + Math.min(0.99, value);
    }
    if (isChanged) {
      this.data.update(this.#values);
    }
  }

  /** Najsilniejsze lampy przy punkcie, dla materiałów postaci. Wolne miejsca zostają zerami. */
  gather(
    { x, y, z }: { x: number; y: number; z: number },
    positions: Float32Array,
    colours: Float32Array,
    count: number,
  ): void {
    positions.fill(0, 0, count * 4);
    colours.fill(0, 0, count * 4);
    this.#near.length = 0;
    for (const [index, lamp] of this.lamps.entries()) {
      const glow = this.#glows[index] ?? 0;
      const { at, range, colour, shape, side, day } = lamp;
      if (
        lamp.isGroundOnly === true ||
        (glow <= 0.01 && day === undefined) ||
        Math.abs(at[0] - x) > range ||
        Math.abs(at[2] - z) > range
      ) {
        continue;
      }
      let mask = 1;
      if (shape === LampShape.Room) {
        const [minX, minZ, maxX, maxZ] = side;
        mask = x > minX && x < maxX && z > minZ && z < maxZ ? 1 : 0;
      } else if (shape === LampShape.Wall) {
        mask = smoothstep(-0.5, 0.1, (x - at[0]) * side[0] + (z - at[2]) * side[1]);
      }
      const distance = (at[0] - x) ** 2 + (at[1] - y) ** 2 + (at[2] - z) ** 2;
      const edge = Math.max(0, 1 - distance / (range * range));
      const power = glow * colour[0] + (day?.[0] ?? 0) * this.#day[0];
      const weight = (mask * power * edge * edge) / (distance + 0.5);
      if (weight > 0.001) {
        this.#near.push({ index, weight, mask });
      }
    }
    this.#near.sort((a, b) => b.weight - a.weight);
    for (let slot = 0; slot < Math.min(count, this.#near.length); slot++) {
      const { index = 0, mask = 0 } = this.#near[slot] ?? {};
      const lamp = this.lamps[index];
      if (lamp !== undefined) {
        positions.set(lamp.at, slot * 4);
        positions[slot * 4 + 3] = lamp.range;
        // W teksturze leży już gotowa barwa z bieżącą jasnością.
        const from = (MOST_LAMPS + 1 + index + 1) * 4;
        for (const i of [0, 1, 2] as const) {
          colours[slot * 4 + i] = (this.#values[from + i] ?? 0) * mask;
        }
      }
    }
  }

  readonly #near: { index: number; weight: number; mask: number }[] = [];
}
