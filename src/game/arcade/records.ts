import { DIFFICULTIES, GAME_IDS, type Difficulty, type GameId } from './arcadeGame.js';

/** Osobny zapis: punkty z automatu nie mają nic wspólnego z Bits i nie kasuje ich nowa gra. */
export const RECORDS_KEY = 'kernel-3d-arcade';

export type Records = Partial<Record<`${GameId} ${Difficulty}`, number>>;

export function parseRecords(text: string | null): Records {
  const records: Records = {};
  try {
    const saved: unknown = JSON.parse(text ?? 'null');
    if (typeof saved !== 'object' || saved === null) {
      return records;
    }
    for (const game of GAME_IDS) {
      for (const difficulty of DIFFICULTIES) {
        const value = (saved as Record<string, unknown>)[`${game} ${difficulty}`];
        if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
          records[`${game} ${difficulty}`] = Math.floor(value);
        }
      }
    }
  } catch {
    // Uszkodzony zapis oznacza tylko brak rekordów.
  }
  return records;
}

export interface RecordStore {
  get: (game: GameId, difficulty: Difficulty) => number;
  /** Zapisuje lepszy wynik. Zwraca true, gdy padł rekord. */
  submit: (game: GameId, difficulty: Difficulty, score: number) => boolean;
}

export function loadRecords(storage: () => Pick<Storage, 'getItem' | 'setItem'>): RecordStore {
  const read = (): Records => {
    try {
      return parseRecords(storage().getItem(RECORDS_KEY));
    } catch {
      return {};
    }
  };
  const records = read();
  return {
    get: (game, difficulty) => records[`${game} ${difficulty}`] ?? 0,
    submit: (game, difficulty, score) => {
      if (score <= (records[`${game} ${difficulty}`] ?? 0)) {
        return false;
      }
      records[`${game} ${difficulty}`] = score;
      try {
        storage().setItem(RECORDS_KEY, JSON.stringify(records));
      } catch {
        // Bez dostępu do pamięci rekord zostaje do zamknięcia strony.
      }
      return true;
    },
  };
}
