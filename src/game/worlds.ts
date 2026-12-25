import type { createGame } from './game.js';
import type { WorldId } from './chapter.js';
import { clearStory, loadStory, type StoryState } from './story/state.js';
import { clearVillage, loadVillage } from './village/save.js';

/** Rozdział gry: własny świat i własny zapis. W pamięci jest zawsze tylko jeden świat. */
export interface World {
  id: WorldId;
  /** Kod i zasoby świata pobierają się dopiero przy jego otwarciu. */
  load: () => Promise<typeof createGame>;
  /** Zapisany postęp albo undefined, gdy gracz jeszcze tu nie był. */
  loadState: () => StoryState | undefined;
  clearState: () => void;
}

const WORLDS: Readonly<Record<WorldId, World>> = {
  'the-bin': {
    id: 'the-bin',
    load: async () => (await import('./game.js')).createGame,
    loadState: loadStory,
    clearState: clearStory,
  },
  // Prowadzi tu szafa w domu Patcha. Na komputerze dewelopera także adres ?start=pierwszy-oddech.
  'pierwszy-oddech': {
    id: 'pierwszy-oddech',
    load: async () => (await import('./village/village.js')).createVillage,
    loadState: loadVillage,
    clearState: clearVillage,
  },
};

/**
 * Komputer dewelopera: serwer `npm run dev` albo podgląd wersji produkcyjnej. Wersja pomiarowa
 * otwiera się też na telefonie, spod adresu komputera w sieci domowej.
 */
function isLocal(host: string): boolean {
  return import.meta.env.MODE === 'bench' || host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

/** Adres dewelopera otwiera wieś wprost, z pominięciem menu i bez zmiany zapisanego rozdziału. */
export function isDirectStart(search: string, host: string): boolean {
  return new URLSearchParams(search).get('start') === 'pierwszy-oddech' && isLocal(host);
}

export function chooseWorld(search: string, host: string, chapter: WorldId): World {
  return WORLDS[isDirectStart(search, host) ? 'pierwszy-oddech' : chapter];
}
