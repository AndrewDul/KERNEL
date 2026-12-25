import type { TextKey, TextValues } from '../../i18n/index.js';
import type { FreeArea } from '../framing.js';

export type Speaker = 'mol' | 'pix' | 'warden' | 'printer' | 'calculator' | 'merchant' | 'host' | 'system';

export interface Line {
  speaker: Speaker;
  key: TextKey;
  values?: TextValues;
}

export interface Choice {
  id: string;
  key: TextKey;
  values?: TextValues;
}

/** Mały panel z listą i przyciskami: ładowarka i modyfikacja Patcha. */
export interface CardView {
  title: string;
  status?: string;
  /** Słupek ładunku od 0 do 100. */
  level?: number;
  /** Sylwetka Patcha: stan jego części według nazwy miejsca. */
  marks?: Readonly<Record<string, 'good' | 'bad' | 'off'>>;
  rows: readonly { icon?: string; label: string; value: string; tone: 'good' | 'bad' | 'off' }[];
  note?: string;
  /** Ostatni przycisk zamyka panel także klawiszem Escape. */
  buttons: readonly { id: string; key: TextKey; values?: TextValues; isOff?: boolean; tone?: 'good' }[];
}

/** Panel zostaje na ekranie między wyborami, aż do `close`. */
export interface CardScreen {
  show: (view: CardView) => Promise<string>;
  close: () => void;
  readonly area: FreeArea;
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
