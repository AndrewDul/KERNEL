import type { BinState } from '../items/binState.js';
import type { ArcState } from '../story/arc.js';
import type { ItemId } from '../items/defs.js';
import { missingParts, pickJunk } from '../salvage/loot.js';
import { CRATE } from '../salvage/spots.js';
import { between, type Random, type Range } from '../random.js';
import type { Vec2 } from '../movement.js';

/** Zrzuty śmieci. Czasy w sekundach gry, odległości w metrach. Wartości robocze. */
export const DROPS = {
  every: [150, 260] as Range,
  /** Tyle leżących rzeczy ze zrzutów wstrzymuje następny. */
  mostLying: 9,
  /** Liczba rzeczy w jednym zrzucie. */
  items: [2, 4] as Range,
  /** Odległość od Pixa: dość blisko, żeby zrzut zobaczyć, i dość daleko, żeby nie spadł na głowę. */
  near: 5,
  far: 13,
  /** Wolna przestrzeń wokół środka zrzutu i odstęp od wejść, urządzeń i miejsc zadań. */
  room: 2.4,
  exits: 8,
  places: 3.6,
  /** Zapowiedź, upadek i powrót obrazu do normy. */
  warning: 3.4,
  fall: 1.5,
  settle: 1.8,
  /** Hałas uderzenia i szansa, że Medusy polecą go sprawdzić. */
  noise: 26,
  curiosity: 0.7,
} as const;

/** Co spadnie: najpierw części, których gracz nie ma skąd wziąć, a potem zwykły złom. */
export function dropContents(bin: BinState, random: Random, arc?: ArcState): ItemId[] {
  const count = Math.round(between(random, DROPS.items));
  const wanted = missingParts(bin, arc).slice(0, 2);
  const contents: ItemId[] = [...wanted];
  if (random() < CRATE.chance) {
    contents.push('crate');
  }
  while (contents.length < Math.max(count, wanted.length)) {
    const next = pickJunk(random);
    // Dwa takie same wielkie sprzęty naraz wyglądałyby jak powielony model.
    if (!contents.includes(next)) {
      contents.push(next);
    }
  }
  return contents;
}

export const lyingFromDrops = ({ store }: BinState): [string, number][] =>
  Object.entries(store.all).flatMap(([uid, { at }]) =>
    at.in === 'world' && at.drop !== undefined ? [[uid, at.drop] as [string, number]] : [],
  );

/** Rzeczy z najstarszego zrzutu. Znikają poza kadrem, gdy zalega ich za dużo. */
export function oldestDrop(bin: BinState): string[] {
  const lying = lyingFromDrops(bin);
  const oldest = Math.min(...lying.map(([, number]) => number));
  return lying.length < DROPS.mostLying
    ? []
    : lying.filter(([, number]) => number === oldest).map(([uid]) => uid);
}

/** Czy nadszedł czas i czy poprzednie zrzuty nie zalegają. */
export function isDropDue(bin: BinState): boolean {
  return bin.clock >= bin.drops.at && lyingFromDrops(bin).length < DROPS.mostLying;
}

export interface DropPlaces {
  clearance: (x: number, z: number) => number;
  isIndoors: (x: number, z: number) => boolean;
  exits: readonly Vec2[];
  /** Urządzenia, cele misji i rzeczy odłożone przez gracza. */
  busy: readonly Vec2[];
}

/** Losuje środek zrzutu. Undefined, gdy w okolicy nie ma bezpiecznego miejsca. */
export function chooseDropPlace(pix: Vec2, places: DropPlaces, random: Random): Vec2 | undefined {
  for (let i = 0; i < 60; i++) {
    const angle = random() * 2 * Math.PI;
    const distance = between(random, [DROPS.near, DROPS.far]);
    const x = pix.x + Math.sin(angle) * distance;
    const z = pix.z + Math.cos(angle) * distance;
    if (isDropPlace({ x, z }, places)) {
      return { x, z };
    }
  }
  return undefined;
}

export function isDropPlace({ x, z }: Vec2, { clearance, isIndoors, exits, busy }: DropPlaces): boolean {
  const isClear = (points: readonly Vec2[], gap: number): boolean =>
    points.every((point) => Math.hypot(point.x - x, point.z - z) >= gap);
  return (
    clearance(x, z) >= DROPS.room &&
    !isIndoors(x, z) &&
    isClear(exits, DROPS.exits) &&
    isClear(busy, DROPS.places)
  );
}

/** Rozkłada rzeczy wokół środka tak, żeby na siebie nie spadły i dało się podejść do każdej. */
export function spreadAround(center: Vec2, sizes: readonly number[], random: Random): (Vec2 & { yaw: number })[] {
  const start = random() * 2 * Math.PI;
  return sizes.map((_, index) => {
    const angle = start + (index / sizes.length) * 2 * Math.PI;
    const reach = sizes.length === 1 ? 0 : 1.25 + random() * 0.35;
    return {
      x: center.x + Math.sin(angle) * reach,
      z: center.z + Math.cos(angle) * reach,
      yaw: random() * 2 * Math.PI,
    };
  });
}
