import type { TextKey, TextValues } from '../../i18n/index.js';
import { isEmpWhole } from '../story/arc.js';
import { inventory } from '../story/quests.js';
import type { StoryState } from '../story/state.js';
import { graphItemsFor, hasGraph } from '../salvage/graphs.js';
import { diagnose } from '../salvage/work.js';
import { type Category, ITEM_DEFS, type ItemId } from './defs.js';
import { learnItem } from './knowledge.js';
import {
  consume,
  countOf,
  hasBagRoom,
  itemInSlot,
  itemsIn,
  moveItem,
  removeItem,
  WEAR,
  type Item,
  type ItemStore,
} from './store.js';

export const ACTIONS = ['use', 'mount', 'dismantle', 'repair', 'examine', 'stash', 'sell', 'drop'] as const;
export type BagAction = (typeof ACTIONS)[number] | 'take' | 'unmount';

/** Gdzie stoi Pix. Od tego zależy, które czynności są teraz możliwe. */
export interface BagContext {
  isAtBench: boolean;
  isAtStash: boolean;
  isAtTrader: boolean;
  /** Miejsce na podłodze, na którym da się coś położyć. We wsi go nie ma. */
  canDrop: boolean;
}

export const NOWHERE: BagContext = {
  isAtBench: false,
  isAtStash: false,
  isAtTrader: false,
  canDrop: false,
};

/** Pole plecaka: rzecz z odzysku (`uid`) albo przedmiot z dotychczasowej fabuły. */
export interface BagEntry {
  key: string;
  uid?: string;
  def?: ItemId;
  category: Category;
  name: TextKey;
  description: TextKey;
  values?: TextValues;
  icon?: string;
  count: number;
  wear?: Item['wear'];
  isQuest: boolean;
  /** Pix ma tę rzecz na sobie. */
  isWorn?: true;
}

export interface ActionState {
  id: BagAction;
  /** Dlaczego czynność jest teraz niedostępna. */
  reason?: TextKey;
  /** Wartość do napisu, na przykład cena. */
  value?: number;
}

const OLD_CATEGORIES: Readonly<Record<string, Category>> = {
  mountainMap: 'story',
  empPlan: 'schematics',
  focusPlan: 'schematics',
  battery: 'energy',
  book: 'collectibles',
  cursor: 'collectibles',
  pendrive: 'media',
  ssd: 'media',
};

export const itemIcon = (def: ItemId): string => `items/${def}.webp`;

/** Rzeczy z plecaka albo ze schowka, razem z dotychczasowymi przedmiotami fabuły. */
export function bagEntries(state: StoryState, place: 'bag' | 'stash'): BagEntry[] {
  const old: BagEntry[] =
    place === 'stash'
      ? []
      : inventory(state).map((item) => ({
          key: item.id,
          category: OLD_CATEGORIES[item.id] ?? 'story',
          name: item.key,
          description: item.description,
          count: item.count,
          isQuest: item.isQuest === true,
          ...(item.values === undefined ? {} : { values: item.values }),
          ...(item.icon === undefined ? {} : { icon: item.icon }),
        }));
  const { store } = state.bin;
  const worn = place === 'bag' ? itemsIn(store, 'pix') : [];
  const found = [...worn, ...itemsIn(store, place)].map(
    ([uid, { def, n, wear, at }]): BagEntry => ({
      key: uid,
      uid,
      def,
      category: ITEM_DEFS[def].category,
      name: `item.${def}`,
      description: `item.${def}.d`,
      icon: itemIcon(def),
      count: n,
      wear,
      isQuest: false,
      ...(at.in === 'pix' ? { isWorn: true } : {}),
    }),
  );
  return [...old, ...found];
}

/** Części, bez których nie da się dokończyć sowy. Ostatniej sprawnej sztuki nie wolno się pozbyć. */
function isNeededForOwl(state: StoryState, item: Item): boolean {
  const { store, owl } = state.bin;
  if (['complete', 'flashed', 'awake'].includes(owl.stage)) {
    return false;
  }
  const slot = graphItemsFor('owlBody').find(({ accepts }) => accepts.includes(item.def));
  if (slot === undefined || owl.stage === 'none') {
    return false;
  }
  const body = Object.entries(store.all).find(([, { def }]) => def === 'owlBody')?.[0];
  if (body !== undefined && itemInSlot(store, body, slot.id) !== undefined) {
    return false;
  }
  const bag = countOf(store, slot.accepts, 'bag');
  const stash = countOf(store, slot.accepts, 'stash');
  return item.wear !== WEAR.broken && bag.ready + stash.ready <= 1;
}

/** Powód, dla którego rzeczy nie wolno sprzedać ani wyrzucić. */
export function protection(state: StoryState, uid: string): TextKey | undefined {
  const item = state.bin.store.all[uid];
  if (item === undefined) {
    return 'act.gone';
  }
  if (ITEM_DEFS[item.def].isUnique === true) {
    return 'act.unique';
  }
  return isNeededForOwl(state, item) ? 'act.needed' : undefined;
}

const SHARE = [1, 0.6, 0.2] as const;

/** Cena jednej sztuki. Niekompletne urządzenie jest warte połowę tego, co w nim zostało. */
export function priceOf(store: ItemStore, uid: string): number {
  const item = store.all[uid];
  if (item === undefined || item.isWreck === true) {
    return item === undefined ? 0 : 1;
  }
  const base = ITEM_DEFS[item.def].price * SHARE[item.wear];
  if (!hasGraph(item.def)) {
    return Math.max(1, Math.round(base));
  }
  if (diagnose(store, uid).works) {
    return Math.max(1, Math.round(base));
  }
  const inside = Object.entries(store.all)
    .filter(([, { at }]) => at.in === 'device' && at.owner === uid)
    .reduce((sum, [inner]) => sum + priceOf(store, inner), 0);
  return Math.max(1, Math.min(Math.round(base * 0.8), Math.floor(inside / 2)));
}

/** Co można zrobić z rzeczą. Niedostępna czynność ma podany powód. */
export function actionsFor(
  state: StoryState,
  entry: BagEntry,
  context: BagContext,
  place: 'bag' | 'stash',
): ActionState[] {
  const { bin } = state;
  const deny = (id: BagAction, reason: TextKey | undefined, value?: number): ActionState => ({
    id,
    ...(reason === undefined ? {} : { reason }),
    ...(value === undefined ? {} : { value }),
  });
  if (entry.uid === undefined || entry.def === undefined) {
    if (entry.isQuest) {
      return [deny('use', 'act.quest'), deny('sell', 'act.quest'), deny('drop', 'act.quest')];
    }
    return entry.key === 'battery'
      ? [deny('use', state.health >= 100 && !canCharge(state) ? 'toast.lifeFull' : undefined)]
      : [deny('use', 'act.noUse'), deny('sell', 'act.keepsake'), deny('drop', 'act.keepsake')];
  }
  const { uid, def } = entry;
  const item = bin.store.all[uid];
  if (item === undefined) {
    return [];
  }
  const { repair } = ITEM_DEFS[def];
  const guarded = protection(state, uid);
  if (place === 'stash') {
    return [
      deny(
        'take',
        !context.isAtStash
          ? 'act.needStash'
          : ITEM_DEFS[def].isBig === true
            ? handsBusy(state)
              ? 'act.handsFull'
              : undefined
            : hasBagRoom(bin.store, uid)
              ? undefined
              : 'act.bagFull',
      ),
      deny('examine', undefined),
    ];
  }
  const atBench: TextKey | undefined = context.isAtBench ? undefined : 'act.needBench';
  if (def === 'empFocus' && !Object.values(bin.store.all).some((other) => other.def === 'emp')) {
    return [deny('mount', 'act.needEmp'), deny('examine', undefined), deny('stash', context.isAtStash ? undefined : 'act.needStash')];
  }
  if (entry.isWorn === true && def === 'powerbank') {
    return [deny('unmount', atBench), deny('examine', undefined)];
  }
  const list: ActionState[] = [deny('use', useReason(state, uid, def, context))];
  if (canMount(state, def)) {
    list.push(deny('mount', atBench));
  }
  if (hasGraph(def)) {
    list.push(deny('dismantle', item.isWreck === true ? 'act.wreck' : atBench));
  }
  if (item.wear > WEAR.good) {
    const isMissing =
      repair !== undefined &&
      countOf(bin.store, [repair], 'bag').ready + countOf(bin.store, [repair], 'stash').ready === 0;
    list.push(
      deny(
        'repair',
        repair === undefined ? 'act.noRepair' : (atBench ?? (isMissing ? `act.repair.${repair}` : undefined)),
      ),
    );
  }
  list.push(
    deny('examine', undefined),
    deny('stash', context.isAtStash ? undefined : 'act.needStash'),
    deny('sell', guarded ?? (context.isAtTrader ? undefined : 'act.needTrader'), priceOf(bin.store, uid)),
    deny('drop', guarded ?? (context.canDrop ? undefined : 'act.noFloor')),
  );
  return list;
}

export function handsBusy({ bin }: StoryState): boolean {
  return itemsIn(bin.store, 'hands').length > 0;
}

/** Bateria ładuje też powerbank, gdy Pix jest zdrowy. */
export function canCharge({ bin }: StoryState): boolean {
  return bin.powerbank.isOn && bin.powerbank.charge < 100;
}

function canMount({ bin }: StoryState, def: ItemId): boolean {
  if (def === 'powerbank' || def === 'empFocus') {
    return true;
  }
  const bench = itemsIn(bin.store, 'bench')[0]?.[1];
  return (
    bench !== undefined &&
    hasGraph(bench.def) &&
    graphItemsFor(bench.def).some(
      ({ id, accepts }) => accepts.includes(def) && bench.off?.includes(id) === true,
    )
  );
}

function useReason({ bin }: StoryState, uid: string, def: ItemId, { canDrop }: BagContext): TextKey | undefined {
  if (def.startsWith('schem')) {
    return undefined;
  }
  switch (def) {
    case 'emp':
      if (!isEmpWhole(bin.store, uid)) {
        return 'act.emp.unbuilt';
      }
      return !bin.emp.isFlashed ? 'act.emp.program' : canDrop ? undefined : 'act.noFloor';
    case 'radio':
      return !diagnose(bin.store, uid).works ? 'radio.broken' : canDrop ? undefined : 'act.noFloor';
    case 'cell':
      return 'act.measure';
    case 'sealedDisk':
      return 'act.sealed';
    case 'openDisk':
      return 'act.openDisk';
    case 'multimeter':
      return 'act.multimeter';
    case 'owlFirmware':
      return 'act.firmware';
    case 'powerbank':
      return 'act.mountFirst';
    case 'ghostProgram':
      return undefined;
    default:
      return 'act.noUse';
  }
}

/** Sprzedaje jedną sztukę. Bits i zniknięcie rzeczy to jeden krok, więc zapis ich nie rozdzieli. */
export function sell(state: StoryState, uid: string): number {
  const { store } = state.bin;
  if (protection(state, uid) !== undefined) {
    return 0;
  }
  const price = priceOf(store, uid);
  removeItem(store, uid, 1);
  state.bits += price;
  state.bin.traded += price;
  return price;
}

/** Naprawia jedną sztukę i zużywa część. Zwraca numer naprawionej rzeczy. */
export function repairItem(state: StoryState, uid: string): string | undefined {
  const { bin } = state;
  const item = bin.store.all[uid];
  const repair = item === undefined ? undefined : ITEM_DEFS[item.def].repair;
  if (item === undefined || repair === undefined || item.wear === WEAR.good) {
    return undefined;
  }
  // Naprawiana sztuka sama nie może posłużyć za część zamienną.
  const { at } = item;
  const one = moveItem(bin.store, uid, { in: 'tray' }, 1);
  const fixed = bin.store.all[one];
  if (fixed === undefined || !consume(bin.store, [repair], 1)) {
    moveItem(bin.store, one, at);
    return undefined;
  }
  fixed.wear = WEAR.good;
  fixed.isKnown = true;
  learnItem(bin, repair, 2, 'repair');
  learnItem(bin, item.def, 3);
  return moveItem(bin.store, one, at.in === 'device' ? at : { in: at.in === 'stash' ? 'stash' : 'bag' });
}
