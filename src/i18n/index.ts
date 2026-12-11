import { en } from './en';
import { pl } from './pl';
import { settings } from '../systems/settings';

export type Lang = 'en' | 'pl';
const tables: Record<Lang, Record<string, string>> = { en, pl };

/** Translate a key into the current language, replacing {name} placeholders. */
export function t(key: string, vars: Record<string, string | number> = {}): string {
  const table = tables[settings.lang] ?? en;
  let s = table[key] ?? en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}
