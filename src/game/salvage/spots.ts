import type { ItemId } from '../items/defs.js';
import type { PackKind } from './graphs.js';
import type { Vec2 } from '../movement.js';

/** Małe miejsce w stercie: kawałek złomu, przy którym Pix kuca i szuka. */
export interface SearchSpot extends Vec2 {
  /** Trafia do zapisu, więc nie wolno go zmieniać. */
  id: string;
  /** Miejsce Pixa. Sprawdzone na siatce ruchu, z zapasem na szeroki sprzęt w rękach. */
  approach: Vec2;
  /** Co leży tu za pierwszym razem. Tych rzeczy nie da się przegapić przez pech. */
  first: readonly ItemId[];
  /** Podpowiedź w świecie: wystający narożnik, dioda albo ruszający się kabel. */
  sign: 'corner' | 'diode' | 'cable';
}

const spot = (
  id: string,
  [ax, az]: readonly [number, number],
  [x, z]: readonly [number, number],
  first: readonly ItemId[],
  sign: SearchSpot['sign'],
): SearchSpot => ({ id, x, z, approach: { x: ax, z: az }, first, sign });

/** Miejsca wybrane z siatki ruchu: dojście jest wolne, a Pix stoi bokiem do kamery, więc widać jego dłonie. */
export const SEARCH_SPOTS: readonly SearchSpot[] = [
  spot('z02-a', [-27.01, -30.4], [-28.01, -29.82], ['pc'], 'corner'),
  spot('z02-b', [-22.32, -38.68], [-22.02, -39.79], ['legAdapter', 'servo', 'tv'], 'corner'),
  spot('z06-a', [-9.85, -26.11], [-9.28, -27.1], ['schemBattery', 'phone'], 'diode'),
  spot('z07-a', [-24.1, -14.07], [-23.53, -15.06], ['owlBody'], 'cable'),
  spot('z04-a', [6.63, -29.74], [5.52, -29.45], ['schemPowerbankA', 'radio'], 'diode'),
  spot('z04-b', [11.1, -26.82], [9.99, -26.53], ['laptop'], 'corner'),
  spot('z09-a', [2.95, -9.35], [1.95, -8.78], ['multimeter', 'legAdapter', 'keyboard'], 'diode'),
  spot('z11-a', [-10.07, 7.9], [-11.06, 8.47], ['owlWingL'], 'corner'),
  spot('z12-a', [-29.95, 16.01], [-29.65, 14.9], ['pulseCore', 'droneWreck'], 'cable'),
  spot('z13-a', [12.19, 11.28], [12.49, 10.17], ['schemPowerbankB', 'oldPowerbank', 'printer'], 'corner'),
  spot('z14-a', [37.41, 30.64], [37.71, 29.52], ['schemBody', 'molLegR', 'servo', 'robotWreck'], 'cable'),
  spot('z14-b', [32.92, 15.45], [31.92, 16.02], ['pulseStabilizer', 'monitor'], 'corner'),
  spot('z15-a', [-11.94, 19.7], [-12.94, 20.28], ['oldDisc', 'focusBracket', 'camera'], 'diode'),
  spot('z16-a', [-26.25, 35.58], [-25.68, 34.59], ['molLegL', 'cables', 'upsPack', 'server'], 'diode'),
  spot('z05-a', [47.18, -22.98], [47.48, -24.09], ['empCasing', 'cables', 'psu'], 'cable'),
  spot('z17-a', [-3.19, 34.1], [-4.19, 34.67], ['ghostProgram', 'focusRing', 'motherboard'], 'cable'),
  spot('z10-a', [29.05, 0.05], [29.62, -0.95], ['sealedDisk', 'focusMatrix', 'cables', 'hdd'], 'diode'),
];

/** Znaleziska poza stertami, w jaskiniach. Każde jest jedno i nie znika bez zabrania. */
export interface FixedFind extends Vec2 {
  id: string;
  item: ItemId;
  approach: Vec2;
}

export const FIXED_FINDS: readonly FixedFind[] = [
  // Trop z diagnostyki sowy prowadzi do południowego pokoju jaskini C02.
  { id: 'wing-r', item: 'owlWingR', x: 55.6, z: 7.75, approach: { x: 55.6, z: 6.7 } },
  // Ciężki pakiet ogniw w najgłębszym pokoju jaskini C03.
  { id: 'c03-pack', item: 'industrialPack', x: 51.2, z: 28.9, approach: { x: 51.2, z: 27.9 } },
];

/** Po tylu sekundach gry przeszukane miejsce znów ma w sobie zwykły złom. */
export const REFILL = 420;

/** Zwykły złom z odnawianych miejsc i zrzutów. Liczba to waga losowania. */
export const JUNK: readonly (readonly [ItemId, number])[] = [
  ['pc', 7],
  ['tv', 6],
  ['laptop', 6],
  ['phone', 8],
  ['server', 3],
  ['monitor', 6],
  ['camera', 5],
  ['radio', 7],
  ['hdd', 6],
  ['robotWreck', 3],
  ['droneWreck', 4],
  ['printer', 6],
  ['psu', 6],
  ['keyboard', 7],
  ['motherboard', 5],
  ['cables', 5],
  ['capacitors', 5],
  ['servo', 2],
  ['robotSensor', 1],
  ['stabilizer', 1],
  ['ssd', 2],
  ['sealedDisk', 2],
  ['ghostProgram', 2],
  ['oldDisc', 2],
  ['oldPowerbank', 3],
  ['industrialPack', 2],
  ['upsPack', 2],
];

/** Ile sprawnych ogniw bywa w pakiecie. Reszta jest martwa i pokazuje to dopiero miernik. */
export const PACK_YIELD: Readonly<Record<PackKind, readonly [number, number]>> = {
  laptopBattery: [1, 2],
  robotPack: [2, 3],
  dronePack: [1, 2],
  oldPowerbank: [1, 2],
  industrialPack: [2, 4],
  upsPack: [2, 4],
};

/** Szansa na skrzynię w zrzucie i to, co może w niej być. W środku leżą tylko części elektroniczne. */
export const CRATE = {
  chance: 0.35,
  items: [2, 4],
  contents: ['ram', 'cpu', 'gpu', 'controllerCard', 'controlBoard', 'chips', 'capacitors', 'connectors', 'cables', 'cameraModule', 'receiver', 'powerModule', 'ssd'],
} as const satisfies { chance: number; items: readonly [number, number]; contents: readonly ItemId[] };

/** Szansa, że wylosowany sprzęt jest zniszczony do końca, i że pojedyncza część nie działa. */
export const ODDS = { wreck: 0.05, wornPart: 0.3, brokenPart: 0.16 } as const;
