import { t } from '../../i18n/index.js';
import type { StoryState } from '../story/state.js';
import type { StoryUi } from '../story/storyUi.js';
import { repairItem, sell } from './bag.js';
import type { ItemId } from './defs.js';
import { completeRecipes, learnItem, learnRecipe } from './knowledge.js';
import { RECIPE_IDS, RECIPES } from './recipes.js';

type Ui = Pick<StoryUi, 'say' | 'toast'>;

/** Czynności z plecaka, które działają tak samo w Koszu i we wsi. */
export function sellItem(state: StoryState, ui: Ui, uid: string, name: string): void {
  const price = sell(state, uid);
  if (price > 0) {
    ui.toast('toast.sold', 'reward', { x: name, n: price });
  }
}

export function fixItem(state: StoryState, ui: Ui, uid: string, name: string): void {
  if (repairItem(state, uid) !== undefined) {
    ui.toast('toast.repaired', 'reward', { x: name });
  }
}

export function examineItem({ bin }: StoryState, ui: Ui, uid: string, def: ItemId): void {
  const item = bin.store.all[uid];
  if (item !== undefined) {
    item.isKnown = true;
  }
  const isNew = learnItem(bin, def, 2);
  ui.toast(isNew ? 'toast.examined' : 'toast.nothingNew', isNew ? 'quest' : 'info', {
    x: t(`item.${def}`),
  });
}

/** Czytanie schematu: cały przepis albo liczba brakujących fragmentów. */
export async function readSchematic({ bin }: StoryState, ui: Ui, def: ItemId): Promise<void> {
  learnItem(bin, def, 2);
  if (def === 'schemBody') {
    bin.knowsBody = true;
    await ui.say([{ speaker: 'pix', key: 'pix.body' }]);
    return;
  }
  const recipe = RECIPE_IDS.map((id) => RECIPES[id]).find(({ schematics }) => schematics.includes(def));
  if (recipe === undefined) {
    return;
  }
  if (bin.recipes.includes(recipe.id)) {
    ui.toast('toast.knownRecipe');
  } else if (completeRecipes(bin).includes(recipe.id)) {
    learnRecipe(bin, recipe.id);
    ui.toast('toast.recipe', 'quest', { x: t(`use.${recipe.id}`) });
  } else {
    const owned = new Set(Object.values(bin.store.all).map((item) => item.def));
    ui.toast('toast.fragment', 'info', {
      n: recipe.schematics.filter((part) => !owned.has(part)).length,
    });
  }
}
