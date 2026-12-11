import { bus } from './bus';

export type Speaker = 'mol' | 'pix' | 'warden' | 'system' | 'printer' | 'calc';
export interface Line {
  sp: Speaker;
  key: string;
  vars?: Record<string, string | number>;
}
export interface Choice {
  id: string;
  key: string;
  /** Shown greyed out and cannot be picked. */
  disabled?: boolean;
}

export interface DialogRequest {
  lines: Line[];
  choices?: Choice[];
  resolve: (choice: string) => void;
}

/** Show lines one after another. Resolves when the player has read them all. */
export function say(lines: Line[]): Promise<void> {
  return new Promise((resolve) => bus.emit('dialog', { lines, resolve: () => resolve() } as DialogRequest));
}

/** Show lines and then a list of choices. Resolves with the chosen id. */
export function ask(lines: Line[], choices: Choice[]): Promise<string> {
  return new Promise((resolve) => bus.emit('dialog', { lines, choices, resolve } as DialogRequest));
}

export function toast(text: string, color = '#ffffff'): void {
  bus.emit('toast', text, color);
}

export interface KeypadRequest {
  title: string;
  /** Text above the display, e.g. the task. */
  prompt: string;
  /** Keys the player can press, e.g. ['0', '1']. */
  keys: string[];
  maxLen: number;
  color: string;
  resolve: (value: string | null) => void;
}

/** Ask the player to type an answer on an on-screen keypad. Resolves with the text, or null when closed. */
export function keypad(opts: Omit<KeypadRequest, 'resolve'>): Promise<string | null> {
  return new Promise((resolve) => bus.emit('keypad', { ...opts, resolve } as KeypadRequest));
}
