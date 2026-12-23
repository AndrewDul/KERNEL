import type { createGame } from './game.js';
import { clearStory, loadStory, type StoryState } from './story/state.js';
import { clearVillage, loadVillage } from './village/save.js';

export type WorldId = 'the-bin' | 'pierwszy-oddech';

/** Rozdział gry: własny świat i własny zapis. W pamięci jest zawsze tylko jeden świat. */
export interface World {
  id: WorldId;
  /** Kod i zasoby świata pobierają się dopiero przy jego otwarciu. */
  load: () => Promise<typeof createGame>;
  /** Zapisany postęp albo undefined, gdy gracz jeszcze tu nie był. */
  loadState: () => StoryState | undefined;
  clearState: () => void;
  /** Świat uruchamiany wprost, z pominięciem menu głównego. */
  skipsMenu: boolean;
}

const WORLDS: Readonly<Record<WorldId, World>> = {
  'the-bin': {
    id: 'the-bin',
    load: async () => (await import('./game.js')).createGame,
    loadState: loadStory,
    clearState: clearStory,
    skipsMenu: false,
  },
  // Fabuła jeszcze tu nie prowadzi. Rozdział otwiera się tylko adresem ?start=pierwszy-oddech
  // na komputerze dewelopera i nie dotyka zapisu rozdziału 1.
  'pierwszy-oddech': {
    id: 'pierwszy-oddech',
    load: async () => (await import('./village/village.js')).createVillage,
    loadState: loadVillage,
    clearState: clearVillage,
    skipsMenu: true,
  },
};

/** Komputer dewelopera: serwer `npm run dev` albo podgląd wersji produkcyjnej. */
function isLocal(host: string): boolean {
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

export function chooseWorld(search: string, host: string): World {
  const start = new URLSearchParams(search).get('start');
  return WORLDS[start === 'pierwszy-oddech' && isLocal(host) ? start : 'the-bin'];
}
