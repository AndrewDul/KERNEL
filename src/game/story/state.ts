import { isLedger, newLedger, type DeviceLedger } from '../devices/ledger.js';
import { trimEarlyBits } from '../bits/bits.js';
import { HEALTH } from '../health.js';
import type { CatId } from '../population.config.js';
import { pastJournal, syncJournal, type JournalId } from './journal.js';

/** Liczba kotów Móla i bloków danych potrzebnych robotowi. */
export const CAT_COUNT = 6;
export const BLOCK_COUNT = 3;
/** Tyle kartek potrzebuje drukarka. */
export const SHEET_COUNT = 3;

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
  /** Pix i Mól przeszli przez szafę do rozdziału 2. */
  escaped: boolean;
  catQuest: boolean;
  catsFollow: CatId[];
  catsHome: CatId[];
  catsDone: boolean;
  fileFound: boolean;
  fileFixed: boolean;
  /** Wpisy w dzienniku w kolejności, w jakiej Pix je zapisał. */
  journal: JournalId[];
  /** Zajrzenie do notatek Móla albo pomyłka przy zamku odblokowuje dokładniejszą podpowiedź. */
  knowsLock: boolean;
  readNotes: boolean;
  hasCursor: boolean;
  /** Życie Pixa od 0 do 100. */
  health: number;
  batteries: number;
  /** Numery baterii zabranych z jaskiń. */
  batteriesTaken: number[];
  tookBattery: boolean;
  bits: number;
  /** Garście bitów zebrane z mapy. Nazwy pochodzą z pliku bits.ts. */
  bitsFound: string[];
  /** Drukarka poprosiła Pixa o papier. */
  printerQuest: boolean;
  /** Numery kartek podniesionych z mapy. */
  sheetsTaken: number[];
  sheetsGiven: boolean;
  /** Wydruk z mapą. Dopiero z nim Pix może przeszukać stertę przy strażniku. */
  hasMap: boolean;
  /** Pix wyjął ze sterty bity, baterię i pendrive. */
  heapSearched: boolean;
  /** Pix obejrzał zamkniętą walizkę w jaskini C03. */
  caseSeen: boolean;
  caseOpen: boolean;
  /** Pix zabrał z walizki bity, baterię i dysk SSD. */
  caseEmptied: boolean;
  isLampOn: boolean;
  /** Zgaszone lampy i radio w domu Móla poza lampką na biurku. */
  homeLightsOff: string[];
  /** Książka „Symulakry i symulacja” leży w ekwipunku, a nie na regale. */
  hasBook: boolean;
  /** Pix wie już, którą stroną wpiąć wtyczkę do szafy połączeniowej. */
  knowsPanel: boolean;
  /** Wypłaty z automatów i wydruki, które czekają na odbiór albo są już odebrane. */
  devices: DeviceLedger;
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
    escaped: false,
    catQuest: false,
    catsFollow: [],
    catsHome: [],
    catsDone: false,
    fileFound: false,
    fileFixed: false,
    journal: [],
    knowsLock: false,
    readNotes: false,
    hasCursor: false,
    health: HEALTH.max,
    batteries: 0,
    batteriesTaken: [],
    tookBattery: false,
    bits: 0,
    bitsFound: [],
    printerQuest: false,
    sheetsTaken: [],
    sheetsGiven: false,
    hasMap: false,
    heapSearched: false,
    caseSeen: false,
    caseOpen: false,
    caseEmptied: false,
    isLampOn: true,
    homeLightsOff: [],
    hasBook: false,
    knowsPanel: false,
    devices: newLedger(),
    pix: null,
  };
}

/** Pola dodane później. Starszy zapis ich nie ma, więc dostaje wartości z nowej gry. */
const ADDED = [
  'escaped',
  'homeLightsOff',
  'hasBook',
  'knowsPanel',
  'devices',
  'health',
  'batteriesTaken',
  'bitsFound',
  'printerQuest',
  'sheetsTaken',
  'sheetsGiven',
  'hasMap',
  'heapSearched',
  'caseSeen',
  'caseOpen',
  'caseEmptied',
] as const;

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
    trimEarlyBits(story);
    for (const key of ADDED) {
      story[key] ??= fresh[key];
    }
    const hasJournal = story.journal !== undefined;
    story.journal ??= fresh.journal;
    const isValid = Object.entries(fresh).every(([key, value]) => {
      const other = story[key];
      if (key === 'pix') {
        return other === null || isPlace(other);
      }
      if (key === 'devices') {
        return isLedger(other);
      }
      if (key === 'carriedBlock') {
        return other === null || typeof other === 'number';
      }
      return Array.isArray(value) ? Array.isArray(other) : typeof other === typeof value;
    });
    const { version, code } = story as { version: unknown; code: number };
    if (!isValid || version !== 1 || code < 10 || code > 15) {
      return undefined;
    }
    const state = saved as StoryState;
    if (!hasJournal) {
      state.journal = pastJournal(state);
    }
    // Zapis mógł powstać, zanim dziennik poznał część wpisów.
    syncJournal(state);
    return state;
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
