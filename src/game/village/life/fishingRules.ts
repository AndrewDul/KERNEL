import type { ItemId } from '../../items/defs.js';

export type RodId = 'rodBasic' | 'rodFast' | 'rodStrong';
export type BaitId = 'baitWorm' | 'baitSpoon' | 'baitGlow';
export type Water = 'pier' | 'shore' | 'boat';

/** Charakter wędek: zasięg w metrach, wytrzymałość żyłki i szybkość zwijania. Wartości robocze. */
export const RODS: Readonly<Record<RodId, { reach: number; strength: number; reel: number }>> = {
  rodBasic: { reach: 6, strength: 1, reel: 0.17 },
  rodFast: { reach: 9, strength: 0.85, reel: 0.25 },
  rodStrong: { reach: 7.5, strength: 1.5, reel: 0.19 },
};
export const ROD_IDS = Object.keys(RODS) as RodId[];
export const BAIT_IDS: readonly BaitId[] = ['baitWorm', 'baitSpoon', 'baitGlow'];

interface Loot {
  item: ItemId;
  /** Waga podstawowa i siła ciągnięcia od 0 do 1. */
  weight: number;
  pull: number;
  bait?: Partial<Record<BaitId, number>>;
  water?: Partial<Record<Water, number>>;
  /** Mnożnik nocą. */
  night?: number;
}

const LOOT: readonly Loot[] = [
  { item: 'fishRoach', weight: 30, pull: 0.25, bait: { baitWorm: 1.6, baitSpoon: 0.4 } },
  { item: 'fishCarp', weight: 14, pull: 0.55, bait: { baitWorm: 1.5, baitSpoon: 0.3 }, water: { pier: 1.3 } },
  { item: 'fishPike', weight: 8, pull: 0.8, bait: { baitSpoon: 2.6, baitWorm: 0.4 }, water: { boat: 1.8 } },
  { item: 'fishEel', weight: 4, pull: 0.7, bait: { baitGlow: 2.5 }, night: 4 },
  { item: 'phone', weight: 7, pull: 0.3, water: { pier: 1.5 } },
  { item: 'hdd', weight: 6, pull: 0.35, bait: { baitSpoon: 1.8 } },
  { item: 'ssd', weight: 4, pull: 0.2 },
  { item: 'sealedDisk', weight: 3, pull: 0.25, bait: { baitGlow: 2 } },
  { item: 'robotLimb', weight: 5, pull: 0.6, water: { boat: 1.6 } },
  { item: 'servo', weight: 5, pull: 0.3 },
  { item: 'cables', weight: 8, pull: 0.3, water: { shore: 1.6 } },
  { item: 'oldDisc', weight: 4, pull: 0.15 },
  { item: 'stabilizer', weight: 1.5, pull: 0.5, bait: { baitGlow: 3 }, water: { boat: 2 } },
];

/** Co weźmie w tym miejscu. Zależy od wody, przynęty i pory. */
export function catchFor(water: Water, bait: BaitId, night: number, random: number): { item: ItemId; pull: number } {
  const weights = LOOT.map(({ weight, bait: likes, water: places, night: dark = 1 }) =>
    weight * (likes?.[bait] ?? 1) * (places?.[water] ?? 1) * (1 + (dark - 1) * night));
  let left = random * weights.reduce((sum, weight) => sum + weight, 0);
  for (const [index, weight] of weights.entries()) {
    left -= weight;
    if (left <= 0) {
      const loot = LOOT[index];
      if (loot !== undefined) {
        return { item: loot.item, pull: loot.pull };
      }
    }
  }
  return { item: 'fishRoach', pull: 0.25 };
}

export interface Fight {
  /** Napięcie żyłki: bezpieczne od `SAFE[0]` do `SAFE[1]`, od 1 żyłka pęka. */
  tension: number;
  /** Droga zdobyczy od 0 (daleko) do 1 (przy Pixie). */
  progress: number;
  slack: number;
  strain: number;
  time: number;
}

export const SAFE = [0.22, 0.8] as const;
export const newFight = (): Fight => ({ tension: 0.45, progress: 0, slack: 0, strain: 0, time: 0 });

/** Jeden krok zwijania. Zbyt mocno: żyłka pęka. Zbyt słabo: zdobycz ucieka. */
export function pull(fight: Fight, isReeling: boolean, power: number, rod: RodId, dt: number): 'landed' | 'snapped' | 'lost' | undefined {
  const { strength, reel } = RODS[rod];
  fight.time += dt;
  const tug = power * (0.5 + 0.5 * Math.sin(fight.time * 2.6) + 0.3 * Math.sin(fight.time * 5.7));
  const goal = isReeling ? (0.55 + tug * 0.95) / strength : 0.08 + tug * 0.3;
  fight.tension += (goal - fight.tension) * (1 - Math.exp(-(isReeling ? 1.7 : 2.6) * dt));
  if (isReeling && fight.tension < 1) {
    fight.progress += reel * (1.15 - power * 0.5) * dt;
  } else if (!isReeling) {
    fight.progress = Math.max(0, fight.progress - power * 0.05 * dt);
  }
  fight.strain = fight.tension > 0.98 ? fight.strain + dt : Math.max(0, fight.strain - dt);
  fight.slack = fight.tension < 0.13 ? fight.slack + dt : 0;
  if (fight.strain > 0.35) {
    return 'snapped';
  }
  if (fight.slack > 1.6) {
    return 'lost';
  }
  return fight.progress >= 1 ? 'landed' : undefined;
}
