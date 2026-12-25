import type { ItemId } from '../../items/defs.js';

/** Siedem ulepszeń łódki. Każde ma swoje miejsce montażu i widoczny model. */
export const UPGRADES = ['motor', 'battery', 'light', 'sonar', 'chest', 'winch', 'hull'] as const;
export type Upgrade = (typeof UPGRADES)[number];
export const UPGRADE_ITEM: Readonly<Record<Upgrade, ItemId>> = {
  motor: 'boatMotor', battery: 'boatBattery', light: 'boatLight', sonar: 'boatSonar', chest: 'boatChest', winch: 'boatWinch', hull: 'boatHull',
};
/** Wciągarka i sonar biorą prąd z większego akumulatora. */
export const NEEDS: Readonly<Partial<Record<Upgrade, Upgrade>>> = { winch: 'battery', sonar: 'battery' };

export interface BoatState {
  x: number;
  z: number;
  yaw: number;
  /** Zacumowana przy pomoście albo zakotwiczona przy brzegu. */
  mooring: 'pier' | 'shore' | 'none';
  /** Pix jest na pokładzie. */
  isAboard: boolean;
  /** Kto płynie z Pixem. */
  crew: ('mol' | 'owl')[];
  charge: number;
  /** Napęd wybrany przez gracza. Bez prądu i tak zostają wiosła. */
  drive: 'motor' | 'oars';
  upgrades: Upgrade[];
  /** Numery ciężkich rzeczy wyciągniętych już z wody. */
  raised: number[];
  /** Ładunek w skrzyni: numery rzeczy z magazynu w miejscu `boat`. */
}

/** Miejsce przy pomoście zna swiat.json. Zera oznaczają, że łódka jeszcze nigdzie nie popłynęła. */
export const newBoat = (): BoatState => ({ x: 0, z: 0, yaw: 0, mooring: 'pier', isAboard: false, crew: [], charge: 100, drive: 'motor', upgrades: [], raised: [] });

const number = (value: unknown, low: number, high: number, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(low, Math.min(high, value)) : fallback;

export function parseBoat(value: unknown): BoatState {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  const list = (key: string): unknown[] => (Array.isArray(saved[key]) ? (saved[key] as unknown[]) : []);
  const mooring = saved['mooring'];
  return {
    x: number(saved['x'], -96, 150, 0),
    z: number(saved['z'], -96, 150, 0),
    yaw: number(saved['yaw'], -100, 100, 0),
    mooring: mooring === 'shore' || mooring === 'none' ? mooring : 'pier',
    isAboard: saved['isAboard'] === true && (mooring === 'shore' || mooring === 'none'),
    crew: (['mol', 'owl'] as const).filter((name) => list('crew').includes(name)),
    charge: number(saved['charge'], 0, 100, 100),
    drive: saved['drive'] === 'oars' ? 'oars' : 'motor',
    upgrades: UPGRADES.filter((name) => list('upgrades').includes(name)),
    raised: [...new Set(list('raised').filter((id): id is number => typeof id === 'number' && id >= 0 && id < 50))],
  };
}

/** Osiągi wynikają tylko z zamontowanych dodatków. Wartości robocze. */
export const speedOf = ({ upgrades }: BoatState): number => (upgrades.includes('motor') ? 7 : 5);
/** Czy łódkę napędzają teraz wiosła: z wyboru albo dlatego, że skończył się prąd. */
export const isRowed = ({ drive, charge }: BoatState): boolean => drive === 'oars' || charge <= 0;
/** Tempo wioślarza. Patch jest silniejszy od Pixa. */
export const rowingOf = ({ crew }: BoatState): number => (crew.includes('mol') ? 3.4 : 2.8);
/** Ile sekund pełnej mocy starcza akumulator. */
export const rangeOf = ({ upgrades }: BoatState): number => (upgrades.includes('battery') ? 420 : 170);
export const cargoOf = ({ upgrades }: BoatState): number => (upgrades.includes('chest') ? 10 : 3);
/** Część prędkości, która zostaje po uderzeniu, i utrata ładunku akumulatora. */
export const bumpOf = ({ upgrades }: BoatState): { keeps: number; costs: number } =>
  upgrades.includes('hull') ? { keeps: 0.55, costs: 0.5 } : { keeps: 0.2, costs: 3 };
