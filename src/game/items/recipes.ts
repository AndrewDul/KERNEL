import type { Tool } from '../salvage/graphs.js';
import type { ItemId } from './defs.js';
import { consume, countOf, type ItemStore } from './store.js';

export const RECIPE_IDS = ['battery', 'powerbank', 'emp', 'focus'] as const;
export type RecipeId = (typeof RECIPE_IDS)[number];

export interface Ingredient {
  /** Dowolna z tych rzeczy. Pierwsza daje nazwę i ikonę. */
  any: readonly ItemId[];
  n: number;
}

export interface Recipe {
  id: RecipeId;
  /** Fragmenty, które razem dają cały schemat. */
  schematics: readonly ItemId[];
  needs: readonly Ingredient[];
  /** Narzędzia ze stołu Patcha w kolejności pracy. */
  tools: readonly Exclude<Tool, 'hand'>[];
  /**
   * Konstrukcja składana część po części na stole. Bez niej prostą rzecz Pix łączy za jednym razem.
   * Części przechodzą do niej z plecaka pojedynczo, więc żadna nie zużywa się dwa razy.
   */
  frame?: 'emp' | 'empFocus';
  /** Gotowa rzecz, która musi już być, ale się nie zużywa. */
  base?: ItemId;
}

/** Jawne przepisy. Składniki znikają dopiero wtedy, gdy Pix skończy montaż. */
export const RECIPES: Readonly<Record<RecipeId, Recipe>> = {
  battery: {
    id: 'battery',
    schematics: ['schemBattery'],
    needs: [
      { any: ['phoneBattery', 'laptopBattery'], n: 1 },
      { any: ['cables', 'harness'], n: 1 },
    ],
    tools: ['iron'],
  },
  powerbank: {
    id: 'powerbank',
    schematics: ['schemPowerbankA', 'schemPowerbankB'],
    needs: [
      { any: ['laptopBattery'], n: 1 },
      { any: ['controlBoard', 'controllerCard'], n: 1 },
      { any: ['capacitors'], n: 1 },
      { any: ['cables', 'harness'], n: 1 },
    ],
    tools: ['iron', 'screwdriver'],
  },
  // Wydruk drukarki. Te same dane zasilają schemat, dziennik i stół.
  emp: {
    id: 'emp',
    schematics: [],
    needs: [
      { any: ['pulseCore'], n: 1 },
      { any: ['powerModule'], n: 1 },
      { any: ['pulseStabilizer'], n: 1 },
      { any: ['controlBoard', 'controllerCard'], n: 1 },
      { any: ['cables', 'harness'], n: 2 },
      { any: ['empCasing'], n: 1 },
      { any: ['cell'], n: 1 },
    ],
    tools: ['screwdriver'],
    frame: 'emp',
  },
  focus: {
    id: 'focus',
    schematics: [],
    needs: [
      { any: ['focusMatrix'], n: 1 },
      { any: ['focusRing'], n: 1 },
      { any: ['keyController'], n: 1 },
      { any: ['focusBracket'], n: 1 },
    ],
    tools: ['screwdriver'],
    frame: 'empFocus',
    base: 'emp',
  },
};

export interface Stock {
  ingredient: Ingredient;
  bag: number;
  stash: number;
  /** Uszkodzone sztuki, które trzeba najpierw naprawić. */
  broken: number;
  isEnough: boolean;
}

/** Osobno to, co jest w plecaku, i to, co leży w schowku. */
export function stockFor(store: ItemStore, { needs }: Recipe): Stock[] {
  return needs.map((ingredient) => {
    const bag = countOf(store, ingredient.any, 'bag');
    const stash = countOf(store, ingredient.any, 'stash');
    return {
      ingredient,
      bag: bag.ready,
      stash: stash.ready,
      broken: bag.broken + stash.broken,
      isEnough: bag.ready + stash.ready >= ingredient.n,
    };
  });
}

/** Zużywa wszystkie składniki naraz. Gdy czegokolwiek brakuje, nie rusza niczego. */
export function spend(store: ItemStore, recipe: Recipe): boolean {
  if (!stockFor(store, recipe).every(({ isEnough }) => isEnough)) {
    return false;
  }
  for (const { any, n } of recipe.needs) {
    consume(store, any, n);
  }
  return true;
}

export const recipesUsing = (def: ItemId): Recipe[] =>
  RECIPE_IDS.map((id) => RECIPES[id]).filter(({ needs }) => needs.some(({ any }) => any.includes(def)));
