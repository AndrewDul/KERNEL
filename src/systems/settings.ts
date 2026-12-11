import { SETTINGS_KEY } from '../config';
import type { Lang } from '../i18n';

export interface Settings {
  lang: Lang;
  sound: boolean;
  /** Show the on-screen joystick and buttons. null = decide by device (touch: on, PC: off). */
  pad: boolean | null;
  /** Minimap in the bottom-right corner. */
  minimap: boolean;
}

function load(): Settings {
  const fallback: Settings = { lang: 'en', sound: true, pad: null, minimap: false };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage may be unavailable (private mode) */
  }
}
