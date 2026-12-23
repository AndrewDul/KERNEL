import { newStory, type StoryState } from '../story/state.js';

/** Zapis rozdziału 2. Zapis rozdziału 1 ma inny klucz i nic go tu nie zmienia. */
export const VILLAGE_SAVE = 'kernel-3d-chapter2';

export interface VillageSave {
  pix: { x: number; z: number; yaw: number };
  /** Furtki przestawione przez gracza, według stałych identyfikatorów. */
  furtki: Record<string, boolean>;
}

function read(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(VILLAGE_SAVE) ?? 'null');
    return typeof saved === 'object' && saved !== null ? { ...saved } : {};
  } catch {
    return {};
  }
}

/** Położenie Pixa z zapisu albo undefined, gdy gracz jeszcze tu nie był. */
export function loadVillage(): StoryState | undefined {
  const { x, z, yaw } = (read()['pix'] ?? {}) as Record<string, unknown>;
  if (typeof x !== 'number' || typeof z !== 'number' || typeof yaw !== 'number') {
    return undefined;
  }
  return { ...newStory(), pix: { x, z, yaw } };
}

export function loadGates(): Record<string, boolean> {
  const saved = read()['furtki'];
  if (typeof saved !== 'object' || saved === null) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(saved).filter((entry): entry is [string, boolean] => {
      return typeof entry[1] === 'boolean';
    }),
  );
}

export function saveVillage(state: VillageSave): void {
  try {
    window.localStorage.setItem(VILLAGE_SAVE, JSON.stringify({ version: 1, ...state }));
  } catch {
    // Bez dostępu do pamięci przeglądarki gra działa dalej, tylko bez zapisu.
  }
}

export function clearVillage(): void {
  try {
    window.localStorage.removeItem(VILLAGE_SAVE);
  } catch {
    // Bez dostępu do pamięci nie ma też czego kasować.
  }
}
