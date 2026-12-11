import { settings } from './settings';

/**
 * Quiet background music. One looping track, faded in and out.
 * The volume is a step from 0 (off) to 10; the default step 3 is barely audible on purpose.
 */
const BASE = import.meta.env.BASE_URL;
const TRACK = `${BASE}music/bg_lvl_bin/sub_clair-soft-ambient-634887.mp3`;
export const MUSIC_STEPS = 10;

let el: HTMLAudioElement | null = null;
let timer: number | null = null;
let duck = 1;

/** Volume for a step. The curve is steep at the bottom so low steps stay soft. */
export function musicVolume(step: number): number {
  if (step <= 0) return 0;
  return 0.5 * Math.pow(Math.min(step, MUSIC_STEPS) / MUSIC_STEPS, 2);
}

function fadeTo(target: number, ms: number): void {
  if (!el) return;
  if (timer !== null) window.clearInterval(timer);
  const a = el;
  const from = a.volume;
  const t0 = performance.now();
  timer = window.setInterval(() => {
    const u = Math.min(1, (performance.now() - t0) / ms);
    a.volume = Math.max(0, Math.min(1, from + (target - from) * u));
    if (u >= 1) {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      if (target === 0) a.pause();
    }
  }, 50);
}

export const music = {
  /** Start (or resume) the music. Browsers allow it only after the first tap or key press. */
  start(): void {
    const vol = musicVolume(settings.music) * duck;
    if (vol <= 0) {
      this.apply();
      return;
    }
    if (!el) {
      el = new Audio(TRACK);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
    }
    if (el.paused) {
      el.play().catch(() => {
        /* not allowed yet: the next tap tries again */
      });
    }
    fadeTo(vol, 4000);
  },
  /** Apply a changed volume setting. */
  apply(): void {
    const vol = musicVolume(settings.music) * duck;
    if (!el) {
      if (vol > 0) this.start();
      return;
    }
    if (vol > 0 && el.paused) {
      this.start();
      return;
    }
    fadeTo(vol, 600);
  },
  /** Softer while something else needs attention (1 = normal). */
  setDuck(v: number): void {
    duck = v;
    if (el && !el.paused) fadeTo(musicVolume(settings.music) * duck, 800);
  },
};

/** Hook the first user gesture, then keep the music going. */
export function initMusic(): void {
  const kick = (): void => {
    if (el && !el.paused) return;
    if (document.hidden) return;
    music.start();
  };
  window.addEventListener('pointerdown', kick);
  window.addEventListener('keydown', kick);
  // Pause when the tab is hidden, resume when it comes back.
  document.addEventListener('visibilitychange', () => {
    if (!el) return;
    if (document.hidden) el.pause();
    else if (musicVolume(settings.music) > 0) el.play().catch(() => undefined);
  });
}
