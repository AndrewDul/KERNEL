import type { CatId } from '../population.config.js';

/** Liczba kotów Móla i bloków danych potrzebnych robotowi. */
export const CAT_COUNT = 6;
export const BLOCK_COUNT = 3;

/** Postęp gry. Same dane, bez obiektów sceny, więc da się go zapisać i sprawdzić w testach. */
export interface StoryState {
  version: 1;
  /** Kod kontenera od 10 do 15. Pierwszą cyfrę podaje kartka, a drugą robot. */
  code: number;
  talkedMol: boolean;
  frag1: boolean;
  frag2: boolean;
  /** Numery bloków danych, które leżą na płycie robota. */
  blocksPlaced: number[];
  carriedBlock: number | null;
  containerOpen: boolean;
  hasModule: boolean;
  returned: boolean;
  catQuest: boolean;
  catsFollow: CatId[];
  catsHome: CatId[];
  catsDone: boolean;
  fileFound: boolean;
  fileFixed: boolean;
  /** Zajrzenie do notatek Móla albo pomyłka przy zamku odblokowuje dokładniejszą podpowiedź. */
  knowsLock: boolean;
  readNotes: boolean;
  hasCursor: boolean;
  batteries: number;
  tookBattery: boolean;
  bits: number;
  isLampOn: boolean;
  pix: { x: number; z: number; yaw: number } | null;
}

export function newStory(random: () => number = Math.random): StoryState {
  return {
    version: 1,
    code: 10 + Math.floor(random() * 6),
    talkedMol: false,
    frag1: false,
    frag2: false,
    blocksPlaced: [],
    carriedBlock: null,
    containerOpen: false,
    hasModule: false,
    returned: false,
    catQuest: false,
    catsFollow: [],
    catsHome: [],
    catsDone: false,
    fileFound: false,
    fileFixed: false,
    knowsLock: false,
    readNotes: false,
    hasCursor: false,
    batteries: 0,
    tookBattery: false,
    bits: 0,
    isLampOn: true,
    pix: null,
  };
}

const STORAGE_KEY = 'kernel-3d-save';

/** Odczytuje zapis. Uszkodzony albo obcy zapis jest pomijany, jakby go nie było. */
export function parseStory(text: string | null): StoryState | undefined {
  if (text === null) {
    return undefined;
  }
  try {
    const saved: unknown = JSON.parse(text);
    if (typeof saved !== 'object' || saved === null) {
      return undefined;
    }
    const fresh = newStory();
    const story = saved as Record<string, unknown>;
    const isValid = Object.entries(fresh).every(([key, value]) => {
      const other = story[key];
      if (key === 'pix') {
        return other === null || isPlace(other);
      }
      if (key === 'carriedBlock') {
        return other === null || typeof other === 'number';
      }
      return Array.isArray(value) ? Array.isArray(other) : typeof other === typeof value;
    });
    const { version, code } = story as { version: unknown; code: number };
    return isValid && version === 1 && code >= 10 && code <= 15
      ? (saved as StoryState)
      : undefined;
  } catch {
    return undefined;
  }
}

function isPlace(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    ['x', 'z', 'yaw'].every((key) => Number.isFinite((value as Record<string, unknown>)[key]))
  );
}

export function loadStory(): StoryState | undefined {
  try {
    return parseStory(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return undefined;
  }
}

export function saveStory(story: StoryState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(story));
  } catch {
    // Bez zapisu gra działa dalej, tylko postęp zniknie po zamknięciu strony.
  }
}

export function clearStory(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nie było czego kasować.
  }
}
