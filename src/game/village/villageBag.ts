import { t } from '../../i18n/index.js';
import type { BagActions } from '../../ui/inventoryView.js';
import type { BagAction, BagContext, BagEntry } from '../items/bag.js';
import { examineItem, readSchematic } from '../items/bagActions.js';
import type { StoryState } from '../story/state.js';
import { sellTo, type ShopState } from './life/shopState.js';
import type { StoryUi } from '../story/storyUi.js';

interface VillageBagWorld {
  state: StoryState;
  ui: Pick<StoryUi, 'say' | 'toast' | 'refresh'> & { closePanels(): void; useBattery(): void };
  save: () => void;
  isAtTrader: () => boolean;
  shop: ShopState;
}

/** Plecak we wsi: sprzedaż u handlarki, oglądanie rzeczy i czytanie schematów. */
export class VillageBag implements BagActions {
  readonly #world: VillageBagWorld;

  constructor(world: VillageBagWorld) {
    this.#world = world;
  }

  context(): BagContext {
    return {
      isAtBench: false,
      isAtStash: false,
      isAtTrader: this.#world.isAtTrader(),
      canDrop: false,
    };
  }

  perform(action: BagAction, { uid, def, key, name }: BagEntry): void {
    const { state, ui, save } = this.#world;
    if (key === 'battery' && action === 'use') {
      ui.useBattery();
      return;
    }
    if (uid === undefined || def === undefined) {
      return;
    }
    if (action === 'sell') {
      if (this.#world.isAtTrader()) {
        // Ta sama droga co przy ladzie: sprzedaną rzecz można potem odkupić.
        const price = sellTo(state, this.#world.shop, uid);
        if (price > 0) {
          ui.toast('toast.sold', 'reward', { x: t(name), n: price });
        }
      }
    } else if (action === 'examine') {
      examineItem(state, ui, uid, def);
    } else if (action === 'use' && def.startsWith('schem')) {
      if (def === 'schemBody') {
        ui.closePanels();
      }
      void readSchematic(state, ui, def).then(save);
    }
    ui.refresh();
    save();
  }
}
