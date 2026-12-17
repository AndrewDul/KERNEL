import { en } from './en.js';
import { pl } from './pl.js';

export type TextKey = keyof typeof en;
export type Language = 'pl' | 'en';
export type TextValues = Readonly<Record<string, string | number>>;

const TEXTS: Readonly<Record<Language, Readonly<Record<TextKey, string>>>> = { pl, en };
const STORAGE_KEY = 'kernel-3d-language';

let current: Language = 'pl';
const listeners = new Set<() => void>();

/** Wybór gracza ma pierwszeństwo przed językiem przeglądarki. */
export function chooseLanguage(saved: string | null, browser: string): Language {
  if (saved === 'pl' || saved === 'en') {
    return saved;
  }
  return browser.toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

export function loadLanguage(): void {
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    // Tryb prywatny może blokować zapis. Zostaje język przeglądarki.
  }
  apply(chooseLanguage(saved, window.navigator.language));
}

export function language(): Language {
  return current;
}

export function setLanguage(next: Language): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Bez zapisu wybór działa do zamknięcia strony.
  }
  apply(next);
}

/** Wywołuje funkcję po każdej zmianie języka. */
export function onLanguageChange(listener: () => void): void {
  listeners.add(listener);
}

/** Tekst w bieżącym języku. `{nazwa}` zastępuje podana wartość. */
export function t(key: TextKey, values: TextValues = {}): string {
  return TEXTS[current][key].replace(/\{(\w+)\}/g, (whole, name: string) =>
    String(values[name] ?? whole),
  );
}

function apply(next: Language): void {
  current = next;
  document.documentElement.lang = next;
  for (const listener of listeners) {
    listener();
  }
}
