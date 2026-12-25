import type { BinState } from '../items/binState.js';
import { isDeviceKind, type ItemId } from '../items/defs.js';
import { RECIPE_IDS, RECIPES } from '../items/recipes.js';
import { createItem, itemInSlot, WEAR, type Item, type ItemStore, type Place, type Wear } from '../items/store.js';
import type { Random } from '../random.js';
import { findItem, isEmpWhole, wantedByArc, type ArcState } from '../story/arc.js';
import { graphItemsFor, GRAPHS, hasGraph, isPack, type PackKind } from './graphs.js';
import { between } from '../random.js';
import { CRATE, JUNK, ODDS, PACK_YIELD, REFILL, SEARCH_SPOTS, type SearchSpot } from './spots.js';

/** Co teraz jest w miejscu przeszukiwania. Pusta lista to tylko pył. */
export function contentsOf(
  { clock, searched, loot }: BinState,
  spot: SearchSpot,
  random: Random,
): readonly ItemId[] {
  if (!loot.includes(spot.id)) {
    return spot.first;
  }
  return clock - (searched[spot.id] ?? -Infinity) >= REFILL ? [pickJunk(random)] : [];
}

/** Czy w tym miejscu coś widać. Znak w świecie gaśnie razem z zawartością. */
export function hasContents({ clock, searched, loot }: BinState, spot: SearchSpot): boolean {
  return !loot.includes(spot.id) || clock - (searched[spot.id] ?? -Infinity) >= REFILL;
}

/** Tych rzeczy nie da się naprawić, więc nie trafiają się zepsute. */
const INTACT: ReadonlySet<ItemId> = new Set<ItemId>(['sealedDisk', 'crate']);

export function pickJunk(random: Random): ItemId {
  const total = JUNK.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = random() * total;
  for (const [id, weight] of JUNK) {
    roll -= weight;
    if (roll < 0) {
      return id;
    }
  }
  return 'cables';
}

/** Zawartość skrzyni: kilka różnych części elektronicznych. */
export function crateContents(random: Random): ItemId[] {
  const count = Math.round(between(random, CRATE.items));
  const left: ItemId[] = [...CRATE.contents];
  return Array.from({ length: count }, () => left.splice(Math.floor(random() * left.length), 1)[0] ?? 'cables');
}

/** Rzecz ze sterty: część elementów bywa zużyta, a całkiem zniszczony sprzęt trafia się rzadko. */
export function spawnJunk(bin: BinState, id: ItemId, at: Place, random: Random, isSafe = false): string {
  const wearOf = (): Wear => {
    const roll = random();
    if (roll < ODDS.brokenPart) {
      return WEAR.broken;
    }
    return roll < ODDS.brokenPart + ODDS.wornPart ? WEAR.worn : WEAR.good;
  };
  const isWreck = !isSafe && isDeviceKind(id) && random() < ODDS.wreck;
  const uid = createItem(bin.store, id, at, {
    isWreck,
    wear: isDeviceKind(id) || isSafe || INTACT.has(id) ? WEAR.good : wearOf(),
    partWear: isSafe ? () => WEAR.good : wearOf,
    ...(id === 'owlBody' ? { missing: ['ram', 'disk', 'wingL', 'wingR'] } : {}),
  });
  for (const [pack, { def, at: place }] of Object.entries(bin.store.all)) {
    if (isPack(def) && (pack === uid || (place.in === 'device' && place.owner === uid))) {
      drainCells(bin.store, pack, def, random, isSafe);
    }
  }
  return uid;
}

/** Losuje raz, które ogniwa pakietu jeszcze działają. Wynik jest w zapisie, więc odświeżenie go nie zmienia. */
function drainCells(store: ItemStore, pack: string, kind: PackKind, random: Random, isSafe: boolean): void {
  const cells = Object.values(store.all).filter(
    ({ def, at }) => def === 'cell' && at.in === 'device' && at.owner === pack,
  );
  const [low, high] = PACK_YIELD[kind];
  let good = isSafe ? high : low + Math.floor(random() * (high - low + 1));
  for (const [index, cell] of cells.entries()) {
    const isGood = random() < good / (cells.length - index);
    good -= Number(isGood);
    cell.wear = isGood ? WEAR.good : WEAR.broken;
  }
}

/**
 * Części, których gracz potrzebuje do poznanych planów, a nie ma ich nigdzie w świecie. Następny
 * zrzut na pewno je zawiera, więc postęp nie zależy od szczęścia.
 */
export function missingParts({ store, recipes, loot, owl }: BinState, arc?: ArcState): ItemId[] {
  const isAnywhere = (accepts: readonly ItemId[]): boolean =>
    Object.values(store.all).some(({ def, wear }) => accepts.includes(def) && wear !== WEAR.broken);
  /** Nieopróżnione miejsca z pierwszym łupem też liczą się jako dostępne źródło. */
  const waiting = SEARCH_SPOTS.filter(({ id }) => !loot.includes(id)).flatMap(({ first }) => [
    ...first,
    ...first.flatMap(partsOf),
  ]);
  const isLacking = (accepts: readonly ItemId[]): boolean =>
    !isAnywhere(accepts) && !accepts.some((id) => waiting.includes(id));
  const wanted: ItemId[] = [];
  for (const id of RECIPE_IDS) {
    const { frame } = RECIPES[id];
    const built = frame === undefined ? undefined : findItem(store, frame);
    // Złożonej konstrukcji nie trzeba już niczego dosyłać.
    const isBuilt = built !== undefined && isEmpWhole(store, built);
    if (recipes.includes(id) && !isBuilt) {
      for (const { any } of RECIPES[id].needs) {
        const [first] = any;
        if (first !== undefined && isLacking(any)) {
          wanted.push(first);
        }
      }
    }
  }
  const body = Object.entries(store.all).find(([, { def }]) => def === 'owlBody')?.[0];
  if (body !== undefined && (owl.stage === 'found' || owl.stage === 'diagnosed')) {
    for (const { id, accepts } of graphItemsFor('owlBody')) {
      const [first] = accepts;
      if (first !== undefined && itemInSlot(store, body, id) === undefined && isLacking(accepts) && !first.startsWith('owl')) {
        wanted.push(first);
      }
    }
  }
  for (const { any, n, send } of arc === undefined ? [] : wantedByArc(arc, store)) {
    if (reachable(store, any) + waiting.filter((id) => any.includes(id)).length < n) {
      wanted.push(send);
    }
  }
  return [...new Set(wanted)];
}

/** Tyle sprawnych sztuk da się jeszcze zdobyć. Części wmontowane w konstrukcje gracza się nie liczą. */
function reachable(store: ItemStore, accepts: readonly ItemId[]): number {
  const isBuiltIn = ({ at }: Item): boolean => {
    if (at.in === 'site') {
      return true;
    }
    const owner = at.in === 'device' ? store.all[at.owner] : undefined;
    return owner !== undefined && (owner.def === 'emp' || owner.def === 'vaultPack' || isBuiltIn(owner));
  };
  return Object.values(store.all)
    .filter((item) => accepts.includes(item.def) && item.wear !== WEAR.broken && !isBuiltIn(item))
    .reduce((sum, { n }) => sum + n, 0);
}

/** Wszystkie części urządzenia razem z zawartością części zagnieżdżonych. */
export function partsOf(id: ItemId): ItemId[] {
  return hasGraph(id)
    ? GRAPHS[id].flatMap(({ item }) => (item === undefined ? [] : [item, ...partsOf(item)]))
    : [];
}

