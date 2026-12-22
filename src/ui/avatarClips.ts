/** Rozmiar jednej klatki hologramu Pixa w pikselach. */
export const AVATAR_FRAME = { width: 252, height: 256 } as const;

export interface ClipShape {
  frames: number;
  fps: number;
  /** Bez pętli ruch zatrzymuje się na ostatniej klatce. */
  loops: boolean;
}

/** Ruchy hologramu. Każdy ma własny pasek klatek w public/assets/ui/avatar. */
export const AVATAR_CLIPS = {
  idle: { frames: 24, fps: 8, loops: true },
  wave: { frames: 30, fps: 15, loops: false },
  walk: { frames: 16, fps: 24, loops: true },
  run: { frames: 14, fps: 30, loops: true },
  interact: { frames: 24, fps: 12, loops: true },
  sad: { frames: 20, fps: 6, loops: true },
  rain: { frames: 16, fps: 6, loops: true },
  menu: { frames: 8, fps: 24, loops: false },
  moves: { frames: 8, fps: 24, loops: false },
} as const satisfies Record<string, ClipShape>;

export type AvatarClip = keyof typeof AVATAR_CLIPS;

/** Co Pix robi w świecie. Podaje to gra w każdej klatce. */
export interface PixActivity {
  motion: 'stand' | 'walk' | 'run';
  /** Trwa rozmowa albo czynność przy przedmiocie. */
  isBusy: boolean;
  /** Pix stoi pod gołym niebem i pada na niego deszcz. */
  isInRain: boolean;
}

/** Miejsce na ekranie, w które Pix może spojrzeć. */
export type AvatarGaze = 'menu' | 'moves';

export interface AvatarState extends PixActivity {
  gaze: AvatarGaze | undefined;
  /** Pix właśnie stracił życie albo zostało mu go mało. */
  isHurt: boolean;
  isWaving: boolean;
}

/** Wybiera ruch hologramu. Najpierw reakcje na gracza, potem to, co Pix robi w świecie. */
export function chooseClip(state: AvatarState): AvatarClip {
  if (state.gaze !== undefined) {
    return state.gaze;
  }
  if (state.isBusy) {
    return 'interact';
  }
  if (state.motion !== 'stand') {
    return state.motion;
  }
  if (state.isHurt) {
    return 'sad';
  }
  if (state.isWaving) {
    return 'wave';
  }
  return state.isInRain ? 'rain' : 'idle';
}

/** Numer klatki po podanym czasie. Ruch bez pętli zostaje na ostatniej. */
export function frameAt(clip: AvatarClip, seconds: number): number {
  const { frames, fps, loops } = AVATAR_CLIPS[clip];
  const frame = Math.floor(seconds * fps);
  return loops ? frame % frames : Math.min(frames - 1, frame);
}
