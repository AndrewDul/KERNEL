import type { TextKey } from '../../i18n/index.js';
import type { BinState } from '../items/binState.js';
import type { ItemId } from '../items/defs.js';
import { createItem, itemInSlot, type ItemStore } from '../items/store.js';
import type { Vec2 } from '../movement.js';
import { graphItemsFor } from '../salvage/graphs.js';
import { FIXED_FINDS, SEARCH_SPOTS } from '../salvage/spots.js';
import { diagnose } from '../salvage/work.js';

/** Części, których brakuje znalezionej sowie, w kolejności z diagnostyki. */
export const OWL_PARTS = ['ram', 'disk', 'wingL', 'wingR'] as const;
export type OwlPart = (typeof OWL_PARTS)[number];

export const owlBody = (store: ItemStore): string | undefined =>
  Object.entries(store.all).find(([, { def }]) => def === 'owlBody')?.[0];

/** Która część siedzi już w sowie. */
export function owlParts({ store, owl }: BinState): Record<OwlPart, boolean> {
  const body = owlBody(store);
  // Obudzona sowa nie jest już rzeczą, więc ma wszystko.
  const isFitted = (part: OwlPart): boolean =>
    owl.stage === 'awake' || (body !== undefined && itemInSlot(store, body, part) !== undefined);
  return { ram: isFitted('ram'), disk: isFitted('disk'), wingL: isFitted('wingL'), wingR: isFitted('wingR') };
}

export function isOwlComplete({ store }: BinState): boolean {
  const body = owlBody(store);
  return body !== undefined && diagnose(store, body).works;
}

/** Pix ma część w plecaku, schowku albo rękach, więc wskazówka już jej nie szuka. */
function isOwned(store: ItemStore, accepts: readonly ItemId[]): boolean {
  return Object.values(store.all).some(
    ({ def, at }) => accepts.includes(def) && at.in !== 'world' && at.in !== 'device',
  );
}

export interface OwlHint extends Vec2 {
  part: OwlPart;
  text: TextKey;
}

/** Pewne źródła: sterta z pierwszym łupem albo znalezisko w jaskini. Jaskinia ma pierwszeństwo. */
const SOURCES: readonly { part: OwlPart; spot: string; text: TextKey }[] = [
  { part: 'wingR', spot: 'wing-r', text: 'owl.hint.wingR' },
  { part: 'wingL', spot: 'z11-a', text: 'owl.hint.wingL' },
  { part: 'disk', spot: 'z10-a', text: 'owl.hint.disk' },
  { part: 'ram', spot: 'z02-a', text: 'owl.hint.ram' },
];

/** Trop do jednej z brakujących części, której Pix jeszcze nie ma. */
export function owlHint(bin: BinState): OwlHint | undefined {
  if (bin.owl.stage !== 'diagnosed') {
    return undefined;
  }
  const fitted = owlParts(bin);
  const accepts = new Map(graphItemsFor('owlBody').map((slot) => [slot.id, slot.accepts]));
  for (const { part, spot, text } of SOURCES) {
    const items = accepts.get(part) ?? [];
    if (fitted[part] || isOwned(bin.store, items)) {
      continue;
    }
    // Skrzydło mogło zostać przeniesione, więc liczy się jego prawdziwe miejsce.
    const lying = Object.values(bin.store.all).find(({ def, at }) => items.includes(def) && at.in === 'world');
    if (lying?.at.in === 'world') {
      return { part, text, x: lying.at.x, z: lying.at.z };
    }
    const heap = SEARCH_SPOTS.find(({ id }) => id === spot);
    if (heap !== undefined && !bin.loot.includes(spot)) {
      return { part, text, x: heap.x, z: heap.z };
    }
    const fixed = FIXED_FINDS.find(({ id }) => id === spot);
    if (fixed !== undefined && !bin.loot.includes(spot)) {
      return { part, text, x: fixed.x, z: fixed.z };
    }
  }
  return undefined;
}

/** Diagnostyka: Pix wie, czego brakuje, i dostaje gotowy program z archiwum Patcha. */
export function completeDiagnosis(bin: BinState): boolean {
  if (bin.owl.stage !== 'found' && bin.owl.stage !== 'none') {
    return false;
  }
  bin.owl.stage = 'diagnosed';
  bin.owl.hasHint = true;
  if (!Object.values(bin.store.all).some(({ def }) => def === 'owlFirmware')) {
    createItem(bin.store, 'owlFirmware', { in: 'bag' });
  }
  return true;
}

/** Etap po każdej zmianie części. Wyjęcie czegoś cofa sowę do naprawy, także po wgraniu programu. */
export function refreshOwlStage(bin: BinState): 'completed' | 'broken' | undefined {
  const { owl } = bin;
  if (owl.stage === 'diagnosed' && isOwlComplete(bin)) {
    owl.stage = 'complete';
    return 'completed';
  }
  if ((owl.stage === 'complete' || owl.stage === 'flashed') && !isOwlComplete(bin)) {
    owl.stage = 'diagnosed';
    return 'broken';
  }
  return undefined;
}
