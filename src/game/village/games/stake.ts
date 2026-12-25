import type { LifeState, ChessState } from '../life/state.js';
import { newPosition, toFen } from './chess.js';

/** Stawki do wyboru. Wkład rywala dokłada gospoda, więc pula to dwa razy stawka. */
export const STAKES = [0, 5, 10, 20] as const;
export type Outcome = 'won' | 'lost' | 'draw';

/** Pobiera wkład i zaczyna partię w jednym kroku. Trwająca partia blokuje następną. */
export function openGame(life: Pick<LifeState, 'chess'>, purse: { bits: number }, stake: number, rival: ChessState['rival']): boolean {
  if (life.chess !== undefined || !STAKES.includes(stake as (typeof STAKES)[number]) || purse.bits < stake) {
    return false;
  }
  purse.bits -= stake;
  life.chess = { fen: toFen(newPosition()), history: [], stake, rival };
  return true;
}

/** Rozlicza partię i od razu ją usuwa, więc drugie rozliczenie niczego nie wypłaci. */
export function settle(life: Pick<LifeState, 'chess'>, purse: { bits: number }, outcome: Outcome): number {
  const { chess } = life;
  if (chess === undefined) {
    return 0;
  }
  life.chess = undefined;
  const paid = outcome === 'won' ? chess.stake * 2 : outcome === 'draw' ? chess.stake : 0;
  purse.bits += paid;
  return paid;
}
