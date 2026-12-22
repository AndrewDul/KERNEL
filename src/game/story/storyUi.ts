import type { TextKey, TextValues } from '../../i18n/index.js';

export type Speaker = 'mol' | 'pix' | 'warden' | 'printer' | 'system';

export interface Line {
  speaker: Speaker;
  key: TextKey;
  values?: TextValues;
}

export interface Choice {
  id: string;
  key: TextKey;
}

export type ToastTone = 'info' | 'reward' | 'quest';

/** Część interfejsu, której używa fabuła. Testy podstawiają tu własną wersję bez strony. */
export interface StoryUi {
  /** Pokazuje kolejne wypowiedzi i czeka, aż gracz przejdzie przez wszystkie. */
  say(lines: readonly Line[]): Promise<void>;
  /** Pokazuje wypowiedzi, a po ostatniej odpowiedzi do wyboru. Zwraca jej `id`. */
  ask(lines: readonly Line[], choices: readonly Choice[]): Promise<string>;
  /** Zamyka otwarte pytanie, gdy scenka skończyła się sama. `ask` zwraca wtedy pusty tekst. */
  withdraw(): void;
  toast(key: TextKey, tone?: ToastTone, values?: TextValues): void;
  /** Panel z czterema przełącznikami. Zwraca true po podaniu właściwego kodu. */
  unlock(code: number, onWrong: () => void): Promise<boolean>;
  /** Stan misji się zmienił, więc lista zadań i ekwipunek wymagają odświeżenia. */
  refresh(): void;
}
