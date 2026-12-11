import { bus } from './bus';

export type Speaker = 'mol' | 'pix' | 'warden' | 'system';
export interface Line {
  sp: Speaker;
  key: string;
  vars?: Record<string, string | number>;
}
export interface Choice {
  id: string;
  key: string;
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
