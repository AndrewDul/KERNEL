import { NO_DAWN, type DawnState } from '../daytime/worldClock.js';
import { parseLife, type LifeState } from './life/state.js';
import { loadStory, newStory, saveStory, type StoryState } from '../story/state.js';

/** Zapis rozdziału 2. Zapis rozdziału 1 ma inny klucz i nic go tu nie zmienia. */
export const VILLAGE_SAVE = 'kernel-3d-chapter2';

/** Łąka przy szafie na południowym zachodzie. Tu Pix i Patch wychodzą z przejścia. */
export const START = { x: -73, z: 53.6, yaw: 0.6 } as const;

export interface VillageSave {
  pix: { x: number; z: number; yaw: number };
  /** Furtki przestawione przez gracza, według stałych identyfikatorów. */
  furtki: Record<string, boolean>;
  /** Gospoda, sklep, łódka i ciało Pixa. */
  zycie?: LifeState;
}

/** Druga wersja zapisu pamięta pierwszy wschód słońca, a trzecia życie we wsi. Starsze pola się nie zmieniły. */
const VERSION = 3;

function read(): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(
      window.localStorage.getItem(VILLAGE_SAVE) ?? 'null',
    );
    return typeof saved === 'object' && saved !== null ? { ...saved } : {};
  } catch {
    return {};
  }
}

/**
 * Położenie Pixa z zapisu albo undefined, gdy gracz jeszcze tu nie był. Ekwipunek, misje
 * i dziennik pochodzą z rozdziału 1, więc Pix przychodzi do wsi ze swoimi rzeczami.
 */
export function loadVillage(): StoryState | undefined {
  const { x, z, yaw } = (read()['pix'] ?? {}) as Record<string, unknown>;
  if (typeof x !== 'number' || typeof z !== 'number' || typeof yaw !== 'number') {
    return undefined;
  }
  return { ...(loadStory() ?? newStory()), pix: { x, z, yaw } };
}

/**
 * Zapisuje wspólny stan gry po zmianach we wsi: rzeczy, Bity, życie i wiedzę. Miejsce Pixa w Koszu
 * zostaje z zapisu Kosza, więc jedna mapa nie nadpisuje położenia z drugiej.
 */
export function shareStory(state: StoryState): void {
  const bin = loadStory();
  // Adres dewelopera otwiera wieś bez rozdziału 1. Wtedy nie ma do czego dopisać.
  if (bin !== undefined) {
    saveStory({ ...state, pix: bin.pix });
  }
}

/** Życie we wsi. Zapis sprzed tej wersji zaczyna z pustym sklepem i oryginalnym ciałem. */
export function loadLife(): LifeState {
  return parseLife(read()['zycie']);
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

/**
 * Stan pierwszego wschodu. Kto był we wsi przed tą zmianą, ma już zwykły czas. Uszkodzony
 * albo niepełny zapis też nie włącza opowieści od nowa.
 */
export function loadDawn(): DawnState {
  const {
    introDawnStarted: isStarted,
    introDawnCompleted: isCompleted,
    introDawnElapsed: elapsed,
  } = read();
  if (isStarted !== true || isCompleted !== false) {
    return { ...NO_DAWN, isStarted: isStarted === true };
  }
  const isValid = typeof elapsed === 'number' && Number.isFinite(elapsed);
  return { isStarted, isCompleted, elapsed: isValid ? Math.max(0, elapsed) : 0 };
}

/** Zapis położenia i furtek nie rusza wschodu, chyba że dostanie jego nowy stan. */
export function saveVillage(state: VillageSave, dawn: DawnState = loadDawn()): void {
  const saved = {
    ...read(),
    ...state,
    version: VERSION,
    introDawnStarted: dawn.isStarted,
    introDawnCompleted: dawn.isCompleted,
    introDawnElapsed: Math.round(dawn.elapsed * 100) / 100,
  };
  try {
    window.localStorage.setItem(VILLAGE_SAVE, JSON.stringify(saved));
  } catch {
    // Bez dostępu do pamięci przeglądarki gra działa dalej, tylko bez zapisu.
  }
}

/**
 * Stawia Pixa przy szafie. Furtki zostają takie, jakie były. Pierwsze w tej grze wejście do
 * wsi zaczyna opowiedziany wschód słońca, a każde następne zostawia czas bez zmian.
 */
export function arriveInVillage(): void {
  const isFirst = loadVillage() === undefined;
  const dawn = isFirst ? { isStarted: true, isCompleted: false, elapsed: 0 } : loadDawn();
  saveVillage({ pix: { ...START }, furtki: loadGates() }, dawn);
}

export function clearVillage(): void {
  try {
    window.localStorage.removeItem(VILLAGE_SAVE);
  } catch {
    // Bez dostępu do pamięci nie ma też czego kasować.
  }
}
