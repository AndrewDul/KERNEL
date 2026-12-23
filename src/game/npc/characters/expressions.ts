/** Emocje wspólne dla wszystkich postaci. Każda postać pokazuje je po swojemu. */
export const EMOTIONS = [
  'Neutral',
  'Happy',
  'Sad',
  'Curious',
  'Surprised',
  'Thinking',
  'Suspicious',
  'Annoyed',
  'Excited',
  'Talking',
  'Listening',
  'Sleeping',
] as const;
export type Emotion = (typeof EMOTIONS)[number];

/** Chwilowe miny z klipów, które nie są stanem postaci. */
export type Look = Emotion | 'Wink' | 'Laughing';

/**
 * Twarz na wyświetlaczu. Układ ekranu: x w prawo patrzącego, y w górę, 1 to połowa szerokości.
 * Ten sam wzór ma tools/characters/faces.py, z którego powstają rendery kontrolne.
 */
export interface FaceShape {
  /** Odległość oka od środka i jego wysokość. */
  eyeX: number;
  eyeY: number;
  eyeWidth: number;
  eyeHeight: number;
  /** Pochylenie oka w stopniach. */
  tilt: number;
  /** Wysokość górnej powieki: 1 to oko całe otwarte, 0 przecięte w połowie. */
  lid: number;
  /** Nachylenie powieki w stopniach. Dodatnie daje spojrzenie zadziorne, ujemne smutne. */
  slant: number;
  /** Od 0 do 1: oko uśmiechnięte, czyli łuk wycięty od dołu. */
  squint: number;
  /** Uniesienie rzęs. */
  raise: number;
  /** Kształt oka: 0 owal, 1 pigułka. */
  round: number;
  mouthX: number;
  mouthY: number;
  mouthWidth: number;
  smile: number;
  mouthOpen: number;
  /** Otwarcie każdego oka od 0 do 1, bez mrugania. */
  openLeft: number;
  openRight: number;
  /** Przesunięcie wzroku na ekranie. */
  gazeX: number;
  gazeY: number;
  glow: number;
}

export const FACE_KEYS = [
  'eyeX',
  'eyeY',
  'eyeWidth',
  'eyeHeight',
  'tilt',
  'lid',
  'slant',
  'squint',
  'raise',
  'round',
  'mouthX',
  'mouthY',
  'mouthWidth',
  'smile',
  'mouthOpen',
  'openLeft',
  'openRight',
  'gazeX',
  'gazeY',
  'glow',
] as const satisfies readonly (keyof FaceShape)[];

const MERCHANT: FaceShape = {
  eyeX: 0.4,
  eyeY: 0.1,
  eyeWidth: 0.114,
  eyeHeight: 0.25,
  tilt: 17,
  lid: 0.52,
  slant: 14,
  squint: 0,
  raise: 0,
  round: 0,
  mouthX: 0.1,
  mouthY: -0.46,
  mouthWidth: 0.17,
  smile: 0.5,
  mouthOpen: 0,
  openLeft: 1,
  openRight: 1,
  gazeX: 0,
  gazeY: 0,
  glow: 1,
};

const INNKEEPER: FaceShape = {
  ...MERCHANT,
  eyeY: 0,
  eyeWidth: 0.105,
  eyeHeight: 0.185,
  tilt: 0,
  lid: 1.4,
  slant: 0,
  round: 1,
  mouthY: -9,
  mouthWidth: 0,
  smile: 0,
};

type FaceSet = Readonly<Record<Look, Partial<FaceShape>>>;

const MERCHANT_LOOKS: FaceSet = {
  Neutral: {},
  Happy: { squint: 0.72, lid: 1.4, smile: 0.95, mouthWidth: 0.2, raise: 0.02 },
  Sad: { lid: 0.3, slant: -24, smile: -0.55, raise: -0.02, gazeY: -0.05, glow: 0.75 },
  Curious: { lid: 0.95, slant: 6, eyeHeight: 0.25, raise: 0.045, smile: 0.35 },
  Surprised: {
    lid: 1.4,
    eyeWidth: 0.125,
    eyeHeight: 0.25,
    raise: 0.09,
    smile: 0,
    mouthWidth: 0.075,
    mouthOpen: 0.075,
    mouthX: 0,
    glow: 1.15,
  },
  Thinking: { lid: 0.4, slant: 4, gazeX: -0.09, gazeY: 0.07, smile: 0.1, mouthWidth: 0.11 },
  Suspicious: { lid: -0.05, slant: 6, smile: 0.12, mouthWidth: 0.13, raise: -0.05 },
  Annoyed: { lid: 0.12, slant: 27, smile: -0.5, mouthWidth: 0.15, raise: -0.06 },
  Excited: {
    lid: 1.4,
    eyeWidth: 0.12,
    eyeHeight: 0.245,
    smile: 0.85,
    mouthWidth: 0.2,
    mouthOpen: 0.06,
    raise: 0.05,
    glow: 1.15,
  },
  Talking: { lid: 0.66 },
  Listening: { lid: 0.8, slant: 9, raise: 0.03, smile: 0.4 },
  Sleeping: { openLeft: 0.07, openRight: 0.07, smile: 0.25, mouthWidth: 0.1, glow: 0.45 },
  Wink: { openLeft: 0.07, lid: 0.8, smile: 0.95, mouthWidth: 0.2, raise: 0.02 },
  Laughing: { squint: 0.95, lid: 1.4, smile: 0.8, mouthWidth: 0.2, mouthOpen: 0.12 },
};

const INNKEEPER_LOOKS: FaceSet = {
  Neutral: {},
  Happy: { squint: 0.7, eyeWidth: 0.125 },
  Sad: { lid: 0.45, slant: -20, gazeY: -0.07, glow: 0.7 },
  Curious: { eyeHeight: 0.2, gazeY: 0.03 },
  Surprised: { eyeWidth: 0.135, eyeHeight: 0.215, glow: 1.15 },
  Thinking: { lid: 0.7, gazeX: -0.12, gazeY: 0.06 },
  Suspicious: { lid: 0.05, slant: 4 },
  Annoyed: { lid: 0.35, slant: 22 },
  Excited: { squint: 0.8, eyeWidth: 0.14, eyeHeight: 0.21, glow: 1.15 },
  Talking: {},
  Listening: { eyeHeight: 0.195 },
  Sleeping: { openLeft: 0.09, openRight: 0.09, glow: 0.4 },
  Wink: { openLeft: 0.09, squint: 0.5 },
  Laughing: { squint: 0.95, eyeWidth: 0.14 },
};

export const FACES = {
  merchant: { neutral: MERCHANT, looks: MERCHANT_LOOKS, hasLashes: true },
  innkeeper: { neutral: INNKEEPER, looks: INNKEEPER_LOOKS, hasLashes: false },
} as const;
export type FaceKind = keyof typeof FACES;

export function faceOf(kind: FaceKind, look: Look): FaceShape {
  return { ...FACES[kind].neutral, ...FACES[kind].looks[look] };
}

/** Oczy obiektywowe Echo: zmiany nakładane na ruch powiek i przesłony z klipu. */
export interface LensShape {
  /** Dodatkowe domknięcie górnej i dolnej powieki w stopniach. */
  upper: number;
  lower: number;
  /** Nachylenie powiek w stopniach. Ujemne unosi wewnętrzne końce, czyli smuci. */
  slant: number;
  /** Mnożnik wielkości bursztynowego pierścienia. */
  iris: number;
  /** Obrót pierścienia ostrości w stopniach. */
  focus: number;
  glow: number;
  gazeX: number;
  gazeY: number;
}

export const LENS_KEYS = [
  'upper',
  'lower',
  'slant',
  'iris',
  'focus',
  'glow',
  'gazeX',
  'gazeY',
] as const satisfies readonly (keyof LensShape)[];

const LENS: LensShape = {
  upper: 0,
  lower: 0,
  slant: 0,
  iris: 1,
  focus: 0,
  glow: 1,
  gazeX: 0,
  gazeY: 0,
};

const LENS_LOOKS: FaceLooks = {
  Neutral: {},
  Happy: { upper: -12, lower: 30, iris: 1.12, glow: 1.1 },
  Sad: { upper: 20, slant: -14, iris: 1.12, glow: 0.72, gazeY: -5 },
  Curious: { upper: -12, iris: 0.92, focus: 10 },
  Surprised: { upper: -36, lower: -16, iris: 0.68, focus: 16, glow: 1.15 },
  Thinking: { upper: 6, iris: 0.88, focus: 8, gazeX: 9, gazeY: 7 },
  Suspicious: { upper: 26, lower: 22, iris: 0.86 },
  Annoyed: { upper: 24, lower: 10, slant: 14, iris: 0.86 },
  Excited: { upper: -22, lower: 16, iris: 1.14, glow: 1.15 },
  Talking: { upper: -4 },
  Listening: { upper: -8, iris: 1.06 },
  Sleeping: { upper: 52, lower: 60, iris: 0.8, glow: 0.35 },
  Wink: { lower: 30 },
  Laughing: { upper: -6, lower: 44, iris: 1.14, glow: 1.1 },
};
type FaceLooks = Readonly<Record<Look, Partial<LensShape>>>;

export function lensOf(look: Look): LensShape {
  return { ...LENS, ...LENS_LOOKS[look] };
}

/** Zbliża kształt do celu. `rate` to szybkość na sekundę; małe wartości dają leniwą zmianę. */
export function approach<Key extends string>(
  shape: Record<Key, number>,
  goal: Readonly<Record<Key, number>>,
  keys: readonly Key[],
  rate: number,
  dt: number,
): void {
  const share = 1 - Math.exp(-rate * dt);
  for (const key of keys) {
    shape[key] += (goal[key] - shape[key]) * share;
  }
}
