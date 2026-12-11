import { settings } from './settings';

/**
 * Spoken dialog lines. The mp3 files are made by tools/make_voices.py and listed in
 * public/voice/manifest.json; lines without a file are simply not spoken.
 */
let manifest: Record<string, Record<string, string>> | null = null;
let current: HTMLAudioElement | null = null;
const BASE = import.meta.env.BASE_URL;

export async function loadVoices(): Promise<void> {
  try {
    const r = await fetch(`${BASE}voice/manifest.json`, { cache: 'no-cache' });
    if (r.ok) manifest = await r.json();
  } catch {
    manifest = null;
  }
}

/** File name for a line: lines with a code digit have one file per digit. */
function fileKey(key: string, vars?: Record<string, string | number>): string {
  return vars && 'd' in vars ? `${key}_${vars.d}` : key;
}

export const voice = {
  play(key: string, vars?: Record<string, string | number>): void {
    this.stop();
    if (!manifest || settings.voice <= 0) return;
    const f = fileKey(key, vars);
    const lang = settings.lang;
    const version = manifest[lang]?.[f];
    if (!version) return;
    const a = new Audio(`${BASE}voice/${lang}/${f}.mp3?v=${version}`);
    a.volume = Math.min(1, settings.voice);
    a.play().catch(() => {
      /* autoplay blocked or file missing: stay silent */
    });
    current = a;
  },
  stop(): void {
    if (current) {
      current.pause();
      current = null;
    }
  },
};
