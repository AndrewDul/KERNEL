import {
  AVATAR_CLIPS,
  AVATAR_FRAME,
  chooseClip,
  frameAt,
  type AvatarClip,
  type AvatarGaze,
  type PixActivity,
} from './avatarClips.js';
import { create } from './dom.js';

/** Od tylu odcinków życia w dół Pix jest smutny przez cały czas. */
export const LOW_LIFE = 40;
/** Sekundy: smutek po stracie życia, spojrzenie na bieg lub zryw, przerwa między machaniem. */
const HURT_TIME = 4;
const GAZE_TIME = 1.1;
const WAVE_EVERY = 24;
const FIRST_WAVE = 1.2;
const WAVE_TIME = AVATAR_CLIPS.wave.frames / AVATAR_CLIPS.wave.fps;
/** Czas przenikania dwóch ruchów i odstęp między rysowaniami. */
const FADE = 0.16;
const DRAW_EVERY = 1 / 30;

interface Layer {
  clip: AvatarClip;
  age: number;
}

const isStill = (): boolean => document.documentElement.dataset['motion'] === 'reduced';

/**
 * Ruchomy hologram Pixa. Klatki są przygotowane wcześniej z prawdziwego modelu
 * (src/dev/avatarBaker.ts), więc w czasie gry nie dokładają pracy karcie graficznej.
 */
export class Avatar {
  readonly element = create('canvas', 'hud-pix');
  readonly #picture = this.element.getContext('2d');
  readonly #sheets = new Map<AvatarClip, ImageBitmap>();
  #layer: Layer = { clip: 'idle', age: 0 };
  #last: Layer | undefined;
  #sinceDraw = Infinity;
  #drawn = '';
  #life = Infinity;
  #hurtLeft = 0;
  #gaze: { at: AvatarGaze; left: number } | undefined;
  #untilWave = FIRST_WAVE;
  #waveLeft = 0;

  constructor() {
    this.element.width = AVATAR_FRAME.width;
    this.element.height = AVATAR_FRAME.height;
    this.element.setAttribute('aria-hidden', 'true');
    void this.#load();
  }

  /** Życie od 0 do 100. Po jego utracie Pix przez chwilę jest smutny, a przy niskim stanie stale. */
  set life(life: number) {
    if (life < this.#life && this.#life !== Infinity) {
      this.#hurtLeft = HURT_TIME;
    }
    this.#life = life;
  }

  /** Pix patrzy w podaną stronę: przez chwilę albo, przy `isHeld`, aż do `lookAway`. */
  look(at: AvatarGaze, isHeld = false): void {
    this.#gaze = { at, left: isHeld ? Infinity : GAZE_TIME };
  }

  lookAway(from: AvatarGaze): void {
    if (this.#gaze?.at === from) {
      this.#gaze = undefined;
    }
  }

  update(activity: PixActivity, elapsed: number): void {
    const dt = Math.min(0.1, elapsed);
    this.#hurtLeft = Math.max(0, this.#hurtLeft - dt);
    if (this.#gaze !== undefined && (this.#gaze.left -= dt) <= 0) {
      this.#gaze = undefined;
    }
    this.#countWave(activity, dt);
    // Rozwinięte menu nie zatrzymuje hologramu, gdy Pix biegnie albo z kimś rozmawia.
    const isHeldBack =
      this.#gaze?.left === Infinity && (activity.isBusy || activity.motion !== 'stand');
    const clip = chooseClip({
      ...activity,
      gaze: isHeldBack ? undefined : this.#gaze?.at,
      isHurt: this.#hurtLeft > 0 || this.#life <= LOW_LIFE,
      isWaving: this.#waveLeft > 0,
    });
    this.#layer.age += dt;
    if (this.#last !== undefined) {
      this.#last.age += dt;
    }
    if (clip !== this.#layer.clip && this.#sheets.has(clip)) {
      this.#last = this.#layer;
      this.#layer = { clip, age: 0 };
    }
    this.#sinceDraw += dt;
    if (this.#sinceDraw >= DRAW_EVERY) {
      this.#sinceDraw = 0;
      this.#draw();
    }
  }

  #countWave({ isBusy, motion }: PixActivity, dt: number): void {
    this.#waveLeft = Math.max(0, this.#waveLeft - dt);
    if (isBusy || motion !== 'stand' || isStill()) {
      this.#waveLeft = 0;
      return;
    }
    this.#untilWave -= dt;
    if (this.#untilWave <= 0) {
      this.#untilWave = WAVE_EVERY;
      this.#waveLeft = WAVE_TIME;
    }
  }

  #draw(): void {
    const { clip, age } = this.#layer;
    const isFading = this.#last !== undefined && age < FADE && !isStill();
    if (!isFading) {
      this.#last = undefined;
    }
    const time = isStill() ? (AVATAR_CLIPS[clip].loops ? 0 : Infinity) : age;
    const frame = frameAt(clip, time);
    const key = `${clip} ${String(frame)}`;
    if (this.#picture === null || (key === this.#drawn && !isFading)) {
      return;
    }
    this.#drawn = isFading ? '' : key;
    this.#picture.clearRect(0, 0, AVATAR_FRAME.width, AVATAR_FRAME.height);
    if (isFading && this.#last !== undefined) {
      const share = age / FADE;
      this.#paint(this.#last.clip, frameAt(this.#last.clip, this.#last.age), 1 - share);
      this.#paint(clip, frame, share);
    } else {
      this.#paint(clip, frame, 1);
    }
  }

  #paint(clip: AvatarClip, frame: number, alpha: number): void {
    const sheet = this.#sheets.get(clip);
    if (sheet === undefined || this.#picture === null) {
      return;
    }
    const { width, height } = AVATAR_FRAME;
    this.#picture.globalAlpha = alpha;
    this.#picture.drawImage(sheet, frame * width, 0, width, height, 0, 0, width, height);
  }

  /** Najpierw spoczynek, żeby Pix był od razu widoczny, a potem reszta ruchów. */
  async #load(): Promise<void> {
    for (const clip of Object.keys(AVATAR_CLIPS) as AvatarClip[]) {
      try {
        const response = await fetch(`${import.meta.env.BASE_URL}assets/ui/avatar/${clip}.webp`);
        if (!response.ok) {
          throw new Error(`HTTP ${String(response.status)}`);
        }
        this.#sheets.set(clip, await createImageBitmap(await response.blob()));
      } catch (error) {
        // Bez jednego ruchu hologram zostaje przy poprzednim.
        console.warn(`Nie można wczytać ruchu hologramu ${clip}.`, error);
      }
    }
  }
}
