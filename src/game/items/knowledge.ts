import type { BinState, KnowledgeLevel } from './binState.js';
import type { ItemId } from './defs.js';
import { RECIPE_IDS, RECIPES, recipesUsing, type RecipeId } from './recipes.js';

/** Zastosowania, które Pix odkrywa z czasem. */
export type UseId = RecipeId | 'owl' | 'repair';

const OWL_PARTS: ReadonlySet<ItemId> = new Set<ItemId>(['ram', 'sodimm', 'ssd', 'hdd', 'openDisk', 'owlWingL', 'owlWingR', 'owlFirmware']);
const REPAIR_PARTS: ReadonlySet<ItemId> = new Set<ItemId>(['capacitors', 'cables', 'servo']);

/**
 * Pix dowiaduje się czegoś o rzeczy. Wiedza tylko rośnie i nie zależy od tego, czy rzecz ma
 * w plecaku, więc zostaje po sprzedaży. Zwraca true, gdy doszło coś nowego.
 */
export function learnItem(
  { known }: BinState,
  id: ItemId,
  level: KnowledgeLevel,
  note?: string,
): boolean {
  const entry = known[id];
  if (entry === undefined) {
    known[id] = { level, notes: note === undefined ? [] : [note] };
    return true;
  }
  const isNewNote = note !== undefined && !entry.notes.includes(note);
  if (isNewNote) {
    entry.notes.push(note);
  }
  if (entry.level < level) {
    entry.level = level;
    return true;
  }
  return isNewNote;
}

/** Pix poznał cały schemat. Zwraca false, gdy znał go wcześniej. */
export function learnRecipe(bin: BinState, id: RecipeId): boolean {
  if (bin.recipes.includes(id)) {
    return false;
  }
  bin.recipes.push(id);
  return true;
}

/** Przepisy, których wszystkie fragmenty są już w kolekcji. */
export function completeRecipes(bin: BinState): RecipeId[] {
  const owned = new Set(Object.values(bin.store.all).map(({ def }) => def));
  return RECIPE_IDS.filter(
    // Plany bez fragmentów, czyli wydruki drukarki, poznaje się tylko po odebraniu kartki.
    (id) =>
      !bin.recipes.includes(id) &&
      RECIPES[id].schematics.length > 0 &&
      RECIPES[id].schematics.every((part) => owned.has(part)),
  );
}

/**
 * Zastosowania, o których Pix wie. Wynikają z poznanych schematów i wydarzeń, więc nie zdradzają
 * przepisu, zanim gracz go znajdzie, i nie mogą się powtórzyć.
 */
export function knownUses(bin: BinState, id: ItemId): UseId[] {
  const entry = bin.known[id];
  if (entry === undefined) {
    return [];
  }
  const uses: UseId[] = recipesUsing(id)
    .map((recipe) => recipe.id)
    .filter((recipe) => bin.recipes.includes(recipe));
  if (OWL_PARTS.has(id) && !['none', 'found'].includes(bin.owl.stage)) {
    uses.push('owl');
  }
  if (REPAIR_PARTS.has(id) && entry.notes.includes('repair')) {
    uses.push('repair');
  }
  return uses;
}
