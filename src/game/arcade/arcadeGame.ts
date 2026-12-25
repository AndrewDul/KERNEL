import type { SoundCue } from '../audioEvents.js';
import type { Random } from '../random.js';
import type { Pad } from './pad.js';
import type { Raster } from './raster.js';

export const GAME_IDS = ['byteJumper', 'cacheRunner', 'cosmicShip'] as const;
export type GameId = (typeof GAME_IDS)[number];

export const DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Krok gier jest stały, więc szybkość komputera nie zmienia trudności. */
export const STEP = 1 / 60;

export type Outcome = 'playing' | 'won' | 'lost';

export interface ArcadeGame {
  readonly score: number;
  readonly outcome: Outcome;
  step: (pad: Pad) => void;
  draw: (raster: Raster) => void;
}

export interface GameOptions {
  difficulty: Difficulty;
  random: Random;
  sound: (name: SoundCue) => void;
}

export type CreateGame = (options: GameOptions) => ArcadeGame;

/** Kolory wspólne dla ekranów automatu. */
export const INK = {
  night: '#070a18', deep: '#101a3a', line: '#26407a', white: '#f4fbff', cyan: '#3df0e0', blue: '#4a8cff', pink: '#ff4fa8', amber: '#ffb52e',
  red: '#ff4a3a', green: '#5be36a', violet: '#9a6bff', grey: '#a9bbdc', shade: '#6a7aa6',
} as const;
