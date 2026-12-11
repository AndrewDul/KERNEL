import { SETTINGS_KEY } from '../config';
import type { Lang } from '../i18n';

export interface Settings {
  lang: Lang;
  sound: boolean;
  /** Show the on-screen joystick and buttons. null = decide by device (touch: on, PC: off). */
  pad: boolean | null;
  /** Minimap in the bottom-right corner. */
  minimap: boolean;
  /** Volume of spoken dialog, 0 = off. */
  voice: number;
  /** Background music volume step, 0 (off) to 10. Default 3: barely audible. */
  music: number;
}

function load(): Settings {
  const fallback: Settings = { lang: 'en', sound: true, pad: null, minimap: false, voice: 1, music: 3 };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return fallback;
  }
}

export const settings: Settings = load();

/** Cycle the voice volume: 100% → 50% → off → 100%. */
export function nextVoiceLevel(): void {
  settings.voice = settings.voice >= 1 ? 0.5 : settings.voice > 0 ? 0 : 1;
}

export function voiceLabel(off: string): string {
  return settings.voice <= 0 ? off : `${Math.round(settings.voice * 100)}%`;
}

/** Text for the music volume: OFF or "3 / 10". */
export function musicLabel(off: string): string {
  return settings.music <= 0 ? off : `${settings.music} / 10`;
}

export function changeMusic(delta: number): void {
  settings.music = Math.max(0, Math.min(10, settings.music + delta));
}

export function saveSettings(): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    /* storage may be unavailable (private mode) */
  }
}
