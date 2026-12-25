import { learnItem } from './knowledge.js';
import type { BinState } from './binState.js';

/** Zaszyfrowany dysk, który Pix ma przy sobie albo w schowku. Tylko taki da się podpiąć do komputera. */
export const sealedDisk = ({ store }: BinState): string | undefined =>
  (['bag', 'stash'] as const).flatMap((place) =>
    Object.entries(store.all).flatMap(([uid, { def, at }]) =>
      def === 'sealedDisk' && at.in === place ? [uid] : [],
    ),
  )[0];

/**
 * Odszyfrowuje dysk. To ten sam egzemplarz w tym samym miejscu, tylko od teraz zwykły i pusty:
 * da się na niego wgrać oprogramowanie i włożyć go do robota.
 */
export function decryptDisk(bin: BinState, uid: string): boolean {
  const item = bin.store.all[uid];
  if (item?.def !== 'sealedDisk') {
    return false;
  }
  item.def = 'openDisk';
  item.isKnown = true;
  learnItem(bin, 'sealedDisk', 2);
  learnItem(bin, 'openDisk', 2);
  return true;
}
