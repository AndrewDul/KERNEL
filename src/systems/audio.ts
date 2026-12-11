import { settings } from './settings';

// Tiny synthesized sound effects (no audio files needed).
let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (!settings.sound) return null;
  if (!ctx) {
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType, vol = 0.08, slideTo?: number, delay = 0): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

export const sfx = {
  unlock(): void { ac(); },
  pickup(): void { tone(880, 0.08, 'square', 0.05); tone(1320, 0.1, 'square', 0.05, undefined, 0.06); },
  blip(): void { tone(520 + Math.random() * 80, 0.03, 'square', 0.025); },
  click(): void { tone(660, 0.05, 'triangle', 0.06); },
  buzz(): void { tone(120, 0.35, 'sawtooth', 0.08, 90); },
  alarm(): void { tone(700, 0.18, 'square', 0.06, 900); tone(700, 0.18, 'square', 0.06, 900, 0.22); },
  caught(): void { tone(400, 0.5, 'sawtooth', 0.08, 60); },
  dash(): void { tone(300, 0.12, 'triangle', 0.05, 900); },
  success(): void { [523, 659, 784, 1046].forEach((f, k) => tone(f, 0.18, 'triangle', 0.07, undefined, k * 0.1)); },
  plug(): void { tone(200, 0.15, 'square', 0.06, 1200); },
  jingle(): void { [392, 523, 659, 587, 784].forEach((f, k) => tone(f, 0.22, 'sine', 0.07, undefined, k * 0.16)); },
  print(): void { for (let k = 0; k < 6; k++) tone(180 + (k % 2) * 60, 0.06, 'square', 0.03, undefined, k * 0.08); },
  meow(): void { tone(700, 0.25, 'triangle', 0.06, 1100); tone(1100, 0.2, 'triangle', 0.05, 600, 0.22); },
  laser(): void { tone(1400, 0.14, 'sawtooth', 0.035, 300); },
  whoosh(): void { tone(80, 1.2, 'sawtooth', 0.06, 2000); },
};

// Rain: filtered noise that fades in and out with the weather (no audio file needed).
let rainGain: GainNode | null = null;
let rainFilter: BiquadFilterNode | null = null;

function ensureRain(a: AudioContext): void {
  if (rainGain) return;
  const len = a.sampleRate * 2;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let k = 0; k < len; k++) {
    // Slightly brown noise sounds softer than plain white noise.
    last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
    data[k] = last;
  }
  const src = a.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  rainFilter = a.createBiquadFilter();
  rainFilter.type = 'lowpass';
  rainFilter.frequency.value = 2200;
  rainGain = a.createGain();
  rainGain.gain.value = 0;
  src.connect(rainFilter).connect(rainGain).connect(a.destination);
  src.start();
}

/** level 0..1; muffled = Pix is under a roof. */
export function setRain(level: number, muffled: boolean): void {
  const a = settings.sound ? ac() : ctx;
  if (!a) return;
  if (!settings.sound) level = 0;
  if (level <= 0 && !rainGain) return;
  ensureRain(a);
  const now = a.currentTime;
  const target = level * (muffled ? 0.05 : 0.11);
  rainGain!.gain.cancelScheduledValues(now);
  rainGain!.gain.setTargetAtTime(target, now, 0.8);
  rainFilter!.frequency.setTargetAtTime(muffled ? 600 : 2200, now, 0.4);
}
