import { MAX_ENERGY, SAVE_KEY, SAVE_VERSION } from '../config';

/** Everything that must survive a page reload. IDs here must never be renamed. */
export interface GameState {
  version: number;
  chapter: string;
  flags: Record<string, boolean>;
  wardenBlocks: number;
  carryingBlock: string | null;
  placedBlocks: string[];
  bits: number;
  collected: string[];
  /** Inventory items by kind (drink, battery). */
  items: Record<string, number>;
  energy: number;
  pos: { i: number; j: number };
  checkpoint: { i: number; j: number };
  code: number;
  /** Four-digit code of the chest in the Old Server Room (written on the note in the secret cave). */
  chestCode: number;
  /** Mól's cats walking behind Pix, and the ones already back home. */
  catsFollow: string[];
  catsHome: string[];
  introSeen: boolean;
}

/** Side quest progress survives a level restart (rewards can be earned only once). */
const SIDE_FLAGS = [
  'vending', 'printerAsked', 'hasPaper', 'gotMap', 'secretOpen', 'chestCode', 'chestOpen',
  'calcMet', 'calcTaken', 'calcBin', 'calcHex', 'catQuest', 'catsDone', 'officeSeen', 'fileFound', 'fileFixed',
];

export const SPAWN = { i: 10.6, j: 4.6 };
export const CAVE_DOOR_CHECKPOINT = { i: 11.5, j: 10.6 };

export function newState(): GameState {
  return {
    version: SAVE_VERSION,
    chapter: 'ch1',
    flags: {},
    wardenBlocks: 0,
    carryingBlock: null,
    placedBlocks: [],
    bits: 0,
    collected: [],
    items: {},
    energy: MAX_ENERGY,
    pos: { ...SPAWN },
    checkpoint: { ...CAVE_DOOR_CHECKPOINT },
    // The container code is a random number from 10 to 15 (binary 1010 to 1111).
    code: 10 + Math.floor(Math.random() * 6),
    chestCode: 1000 + Math.floor(Math.random() * 9000),
    catsFollow: [],
    catsHome: [],
    introSeen: false,
  };
}

/** Upgrade old saves step by step so players never lose progress. */
function migrate(data: Record<string, unknown>): GameState {
  const base = newState();
  const merged = { ...base, ...data } as GameState;
  // Future: if (merged.version < 2) { ...convert...; merged.version = 2; }
  merged.version = SAVE_VERSION;
  return merged;
}

export let state: GameState = newState();

export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

export function loadGame(): boolean {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return false;
    state = migrate(JSON.parse(raw));
    return true;
  } catch {
    return false;
  }
}

export function startNewGame(): void {
  state = newState();
  saveGame();
}

/**
 * Start the level again after Pix was deleted. Quest progress resets, but bits and items
 * already collected stay collected (they can be picked up only once per game).
 */
export function restartLevel(): void {
  const old = state;
  state = newState();
  state.bits = old.bits;
  state.collected = [...old.collected];
  state.items = { ...old.items };
  state.chestCode = old.chestCode;
  state.catsHome = [...old.catsHome];
  state.introSeen = true;
  for (const f of SIDE_FLAGS) if (old.flags[f]) state.flags[f] = true;
  saveGame();
}

export function saveGame(): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

export function flag(name: string): boolean {
  return !!state.flags[name];
}

export function setFlag(name: string, value = true): void {
  state.flags[name] = value;
}

/** The code digit the Warden reveals (second digit of the code). */
export function codeDigit(): number {
  return state.code - 10;
}
