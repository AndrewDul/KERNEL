import { arriveInVillage } from './village/save.js';

/** Rozdziały gry w kolejności. */
export const CHAPTERS = ['the-bin', 'pierwszy-oddech'] as const;
export type WorldId = (typeof CHAPTERS)[number];

/** Osobny klucz, więc zapis rozdziału 1 nie zmienia swojej postaci. */
const STORAGE_KEY = 'kernel-3d-chapter';

/** Rozdział, w którym gracz jest teraz. Bez zapisu to The Bin. */
export function parseChapter(text: string | null): WorldId {
  return CHAPTERS.find((id) => id === text) ?? 'the-bin';
}

export function loadChapter(): WorldId {
  try {
    return parseChapter(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'the-bin';
  }
}

export function clearChapter(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Bez dostępu do pamięci gra i tak zaczyna się od The Bin.
  }
}

/** Zapisuje przejście z The Bin do wsi. Następne wczytanie strony otwiera już wieś. */
export function enterVillage(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, 'pierwszy-oddech');
  } catch {
    // Bez zapisu gra wróci do The Bin.
  }
  arriveInVillage();
}
