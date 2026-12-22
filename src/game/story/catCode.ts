import type { CatId } from '../population.config.js';

/** Litera, którą miauczy każdy kot. W tej kolejności wszystkie razem dają słowo RANDOM. */
export const CAT_LETTERS: Readonly<Record<CatId, string>> = {
  /** Rudy. */
  CAT_03: 'R',
  /** Biały. */
  CAT_01: 'A',
  /** Niebieski. */
  CAT_05: 'N',
  /** Trójkolorowy. */
  CAT_04: 'D',
  /** Fioletowy. */
  CAT_06: 'O',
  /** Czarny. */
  CAT_02: 'M',
};

/** Miauczenie, czyli litera zapisana ośmioma bitami kodu ASCII. */
export function meow(letter: string): string {
  return letter.charCodeAt(0).toString(2).padStart(8, '0');
}

/** Słowo wszystkich kotów i ich miauczenie po kolei. */
const LETTERS = Object.values(CAT_LETTERS);
export const CAT_WORD = LETTERS.join('');
export const CAT_CHORUS = LETTERS.map(meow).join(' ');
