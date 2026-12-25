import type { Payout, VendingId } from '../devices/ledger.js';
import type { Vec2 } from '../movement.js';
import type { StoryState } from '../story/state.js';

/** Tyle bitów da się zebrać w całym The Bin: znaleziska, automaty i zadania razem. */
export const BITS_TOTAL = 255;

/** Nagroda Patcha za przyprowadzenie wszystkich kotów. */
export const CAT_BITS = 15;

/** Bity ze sterty, którą pokazuje mapa z drukarki, i z walizki w jaskini C03. */
export const HEAP_BITS = 50;
export const CASE_BITS = 15;

/** Ile bitów wypada z każdego automatu. Oddaje je tylko raz. */
export const VENDING_BITS: Readonly<Record<VendingId, number>> = {
  VENDING_01: 0,
  VENDING_02: 1,
  VENDING_03: 20,
};

/** Garść chipów na podłodze. Jeden chip to jeden bit, więc od razu widać, ile ich jest. */
export interface BitFind extends Vec2 {
  /** Trafia do zapisu gry, więc nie wolno go zmieniać ani użyć drugi raz. */
  id: string;
  amount: number;
}

/** Wszystkie garście na mapie. Razem mają 154 bity. */
export const BIT_FINDS: readonly BitFind[] = [
  // Platforma strażnika i podjazd na nią.
  { id: 'guardian-1', x: 41.5, z: -49.2, amount: 5 },
  { id: 'guardian-2', x: 52.8, z: -51.9, amount: 5 },
  { id: 'guardian-3', x: 54.8, z: -46.7, amount: 4 },
  { id: 'guardian-4', x: 36, z: -46, amount: 3 },
  { id: 'guardian-5', x: 47, z: -43.6, amount: 4 },
  { id: 'guardian-6', x: 33, z: -34, amount: 3 },
  { id: 'guardian-7', x: 50, z: -36, amount: 3 },
  { id: 'ramp', x: 36, z: -18, amount: 3 },
  // Jaskinia C02.
  { id: 'c02-1', x: 48, z: -7, amount: 4 },
  { id: 'c02-2', x: 48.5, z: 6, amount: 3 },
  { id: 'c02-3', x: 55.9, z: -7.4, amount: 5 },
  { id: 'c02-4', x: 56, z: 3, amount: 5 },
  // Jaskinia C03.
  { id: 'c03-1', x: 50, z: 12, amount: 3 },
  { id: 'c03-2', x: 57, z: 16, amount: 5 },
  { id: 'c03-3', x: 50, z: 23, amount: 4 },
  { id: 'c03-4', x: 56, z: 22, amount: 5 },
  { id: 'c03-5', x: 55.5, z: 28, amount: 6 },
  // Wokół kontenera RESTORE.
  { id: 'container-1', x: 26, z: 29, amount: 3 },
  { id: 'container-2', x: 35, z: 30, amount: 4 },
  { id: 'container-3', x: 30, z: 33.2, amount: 3 },
  { id: 'container-4', x: 33.4, z: 23.6, amount: 3 },
  // Północ, od domu Patcha na wschód.
  { id: 'north-1', x: -40, z: -40.6, amount: 2 },
  { id: 'north-2', x: -30, z: -43, amount: 2 },
  { id: 'north-3', x: -12, z: -42, amount: 3 },
  { id: 'north-4', x: -1.5, z: -46, amount: 3 },
  { id: 'north-5', x: 16.4, z: -40.5, amount: 3 },
  { id: 'north-6', x: -22, z: -34, amount: 3 },
  { id: 'north-7', x: -34.3, z: -29.7, amount: 3 },
  { id: 'north-8', x: 9, z: -31, amount: 3 },
  // Zachód i środek.
  { id: 'middle-1', x: -32.2, z: -14.8, amount: 3 },
  { id: 'middle-2', x: -12, z: -6, amount: 3 },
  { id: 'middle-3', x: -34, z: 10.5, amount: 4 },
  { id: 'middle-4', x: -9, z: 5, amount: 3 },
  { id: 'middle-5', x: 10, z: 11, amount: 4 },
  { id: 'middle-6', x: 0, z: -20, amount: 3 },
  { id: 'middle-7', x: 14, z: -8, amount: 3 },
  { id: 'middle-8', x: 24, z: 6, amount: 2 },
  { id: 'middle-9', x: 5, z: 20, amount: 3 },
  // Południe.
  { id: 'south-1', x: -29.8, z: 25.7, amount: 3 },
  { id: 'south-2', x: -32, z: 38, amount: 3 },
  { id: 'south-3', x: -10, z: 40, amount: 3 },
  { id: 'south-4', x: 5, z: 39.5, amount: 3 },
  { id: 'south-5', x: 18.5, z: 40.5, amount: 3 },
  { id: 'south-6', x: 33.5, z: 41, amount: 3 },
  { id: 'south-7', x: -5, z: 30, amount: 3 },
];

/** Dawne ilości w garściach, które od tamtej pory zmalały. */
const EARLY_AMOUNTS: Readonly<Record<string, number>> = {
  'guardian-1': 8, 'guardian-2': 8, 'guardian-3': 6, 'guardian-4': 5, 'guardian-5': 6,
  'guardian-6': 4, 'guardian-7': 4, 'c02-1': 6, 'c02-2': 5, 'c02-3': 8, 'c02-4': 7, 'c03-1': 5,
  'c03-2': 8, 'c03-3': 6, 'c03-4': 7, 'c03-5': 8, 'container-1': 5, 'container-2': 6,
  'container-3': 4, 'container-4': 5, 'north-3': 4, 'north-4': 5, 'north-5': 4, 'north-6': 5,
  'north-8': 5, 'middle-3': 6, 'middle-4': 5, 'middle-5': 6, 'south-1': 4, 'south-2': 5,
  'south-3': 5, 'south-4': 5, 'south-5': 4, 'south-6': 5,
};

/**
 * Garście miały kiedyś więcej bitów. Z nich pochodzi nagroda misji drukarki, więc zapis sprzed
 * tej misji oddaje nadwyżkę. Inaczej gracz uzbierałby więcej, niż jest w całym The Bin.
 */
export function trimEarlyBits(saved: Record<string, unknown>): void {
  const { printerQuest, bits, bitsFound } = saved;
  if (printerQuest !== undefined || typeof bits !== 'number' || !Array.isArray(bitsFound)) {
    return;
  }
  const extra = BIT_FINDS.filter(({ id }) => bitsFound.includes(id)).reduce(
    (sum, { id, amount }) => sum + (EARLY_AMOUNTS[id] ?? amount) - amount,
    0,
  );
  saved['bits'] = Math.max(0, bits - extra);
}

/** Dopisuje garść do stanu gry. Drugie podniesienie tej samej nic nie daje. */
export function collectFind(state: StoryState, { id, amount }: BitFind): boolean {
  if (state.bitsFound.includes(id)) {
    return false;
  }
  state.bitsFound.push(id);
  state.bits += amount;
  return true;
}

/** Wypłata automatu. Stały numer sprawia, że każdy automat płaci raz. Undefined to zero bitów. */
export function vendingPayout(machine: VendingId): Payout | undefined {
  const amount = VENDING_BITS[machine];
  return amount === 0 ? undefined : { id: `bits ${machine}`, amount };
}
