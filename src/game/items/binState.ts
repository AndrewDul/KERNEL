import { isItemId, type ItemId } from './defs.js';
import { RECIPE_IDS, type RecipeId } from './recipes.js';
import { cleanStore, newStore, type ItemStore } from './store.js';

/** Ile Pix wie o rzeczy: widział ją, zbadał albo rozebrał lub naprawił. */
export type KnowledgeLevel = 1 | 2 | 3;

export interface Knowledge {
  level: KnowledgeLevel;
  /** Dodatkowe wpisy od postaci, z odzyskanej pamięci i z przyszłych rozdziałów. */
  notes: string[];
}

/** Etapy zadania z sową w kolejności. */
export const OWL_STAGES = ['none', 'found', 'diagnosed', 'complete', 'flashed', 'awake'] as const;
export type OwlStage = (typeof OWL_STAGES)[number];

/** Stan Kosza dodany z odzyskiem sprzętu. Osobne pole zapisu, więc starsze pola się nie zmieniły. */
export interface BinState {
  /** Sekundy spędzone w grze w Koszu. Odmierzają odnawianie złomu, a nie zegar ścienny. */
  clock: number;
  store: ItemStore;
  known: Partial<Record<ItemId, Knowledge>>;
  recipes: RecipeId[];
  /** Miejsca przeszukiwania i chwila, w której Pix je opróżnił. */
  searched: Record<string, number>;
  /** Jednorazowe znaleziska, które Pix już dostał. */
  loot: string[];
  /** Numer następnego zrzutu i chwila, w której spadnie. */
  drops: { next: number; at: number };
  /** Bits zarobione na handlu. Nie wchodzą do jednorazowych nagród Kosza. */
  traded: number;
  powerbank: { isOn: boolean; charge: number };
  emp: {
    isHeld: boolean;
    readyAt: number;
    /** Pix poraził już sam siebie i to skomentował. */
    hasLearned: boolean;
    /** Program wgrany z komputera Patcha. EMP zbudowany przed tą zmianą już go ma. */
    isFlashed: boolean;
    /** Z założonym modułem Pix i tak wybrał impuls obszarowy. */
    isWide: boolean;
  };
  owl: { stage: OwlStage; isActive: boolean; hasHint: boolean };
  /** Pix wie, że kiedyś przebuduje swoje ciało. */
  knowsBody: boolean;
  /** Bity już policzone w starych zapisach, wersja pola. */
  version: 1;
}

/** Pierwszy zrzut spada po kilku minutach, gdy gracz zna już okolicę. */
export const FIRST_DROP = 150;

export function newBin(): BinState {
  return {
    clock: 0,
    store: newStore(),
    known: {},
    recipes: [],
    searched: {},
    loot: [],
    drops: { next: 1, at: FIRST_DROP },
    traded: 0,
    powerbank: { isOn: false, charge: 0 },
    emp: { isHeld: false, readyAt: 0, hasLearned: false, isFlashed: false, isWide: false },
    owl: { stage: 'none', isActive: false, hasHint: false },
    knowsBody: false,
    version: 1,
  };
}

const number = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : fallback;
const texts = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};

/**
 * Składa pole z zapisu. Brakujące i uszkodzone części dostają wartości nowej gry, więc jeden
 * błędny wpis nie kasuje całego postępu.
 */
export function parseBin(value: unknown): BinState {
  const fresh = newBin();
  if (typeof value !== 'object' || value === null) {
    return fresh;
  }
  const saved = value as Record<string, unknown>;
  const known: BinState['known'] = {};
  for (const [id, entry] of Object.entries(record(saved['known']))) {
    const { level, notes } = record(entry);
    if (isItemId(id) && (level === 1 || level === 2 || level === 3)) {
      known[id] = { level, notes: texts(notes) };
    }
  }
  const drops = record(saved['drops']);
  const powerbank = record(saved['powerbank']);
  const emp = record(saved['emp']);
  const owl = record(saved['owl']);
  const store = cleanStore(saved['store']);
  const hasEmp = Object.values(store.all).some(({ def }) => def === 'emp');
  return {
    clock: number(saved['clock'], 0),
    store,
    known,
    recipes: RECIPE_IDS.filter((id) => texts(saved['recipes']).includes(id)),
    searched: Object.fromEntries(
      Object.entries(record(saved['searched'])).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    ),
    loot: [...new Set(texts(saved['loot']))],
    drops: { next: Math.max(1, number(drops['next'], 1)), at: number(drops['at'], FIRST_DROP) },
    traded: number(saved['traded'], 0),
    powerbank: {
      isOn: powerbank['isOn'] === true,
      charge: Math.min(100, number(powerbank['charge'], 0)),
    },
    emp: {
      isHeld: emp['isHeld'] === true,
      readyAt: number(emp['readyAt'], 0),
      hasLearned: emp['hasLearned'] === true,
      isFlashed: emp['isFlashed'] === true || (emp['isFlashed'] === undefined && hasEmp),
      isWide: emp['isWide'] === true,
    },
    owl: {
      stage: OWL_STAGES.find((stage) => stage === owl['stage']) ?? 'none',
      isActive: owl['isActive'] === true,
      hasHint: owl['hasHint'] === true,
    },
    knowsBody: saved['knowsBody'] === true,
    version: 1,
  };
}
