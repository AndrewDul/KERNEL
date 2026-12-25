import { hasGraph, GRAPHS, ALSO_FITS, type GraphOwner } from '../salvage/graphs.js';
import { isItemId, ITEM_DEFS, type ItemDef, type ItemId } from './defs.js';

/** Stan rzeczy: sprawna, zużyta albo uszkodzona. */
export const WEAR = { good: 0, worn: 1, broken: 2 } as const;
export type Wear = 0 | 1 | 2;

/**
 * Jedyne miejsce, w którym rzecz teraz jest. Ponieważ egzemplarz ma tylko jedno takie pole,
 * nie może jednocześnie leżeć na stole, w plecaku i w urządzeniu.
 */
export type Place =
  | { in: 'bag' }
  | { in: 'stash' }
  /** Pix niesie ją oburącz. */
  | { in: 'hands' }
  /** Stoi na stole warsztatowym. */
  | { in: 'bench' }
  /** Leży na tacce obok rozbieranego urządzenia. */
  | { in: 'tray' }
  /** Zamontowana w innej rzeczy. */
  | { in: 'device'; owner: string; slot: string }
  | { in: 'world'; x: number; z: number; yaw: number; /** Zrzut, z którego pochodzi. */ drop?: number }
  /** Stałe miejsce napraw: terminal w gabinecie, wnęka VAULT-07 albo biodra Móla. */
  | { in: 'site'; id: SiteId }
  /** Założona przez Pixa: powerbank, EMP w dłoni albo wymieniona część ciała. */
  | { in: 'pix' }
  /** U Szóstki, do odkupienia. */
  | { in: 'shop' }
  /** W skrzyni łódki albo zamontowana na niej. */
  | { in: 'boat'; slot?: string };

export type SiteId = 'terminal' | 'vaultBay' | 'molHips';
export const SITES: readonly SiteId[] = ['terminal', 'vaultBay', 'molHips'];

export interface Item {
  def: ItemId;
  wear: Wear;
  /** Sztuki w stosie. Egzemplarze z własną historią zawsze mają 1. */
  n: number;
  at: Place;
  /** Zdjęte elementy grafu, tylko w rzeczach z częściami. */
  off?: string[];
  /** Pix już to zbadał, więc zna dokładny stan. */
  isKnown?: true;
  /** Urządzenie całkiem zniszczone: nic się z niego nie odzyska. */
  isWreck?: true;
  /** Rozbudowa radia. */
  mods?: string[];
  /** Trafienia, które radio już przyjęło. */
  hits?: number;
  /** Skrzynia bez wieka, z której Pix już wszystko zabrał. */
  isOpen?: true;
}

export interface ItemStore {
  next: number;
  all: Record<string, Item>;
}

export const newStore = (): ItemStore => ({ next: 1, all: {} });

/** Tyle różnych rzeczy z odzysku mieści plecak. Reszta trafia do schowka w domu Móla. */
export const BAG_SLOTS = 60;

export const defOf = (item: Item): ItemDef => ITEM_DEFS[item.def];
export const isWhole = (def: ItemId): boolean => ITEM_DEFS[def].isWhole === true;

export function itemsIn(store: ItemStore, place: Place['in']): [string, Item][] {
  return Object.entries(store.all).filter(([, { at }]) => at.in === place);
}

export function itemInSlot(store: ItemStore, owner: string, slot: string): string | undefined {
  return Object.entries(store.all).find(
    ([, { at }]) => at.in === 'device' && at.owner === owner && at.slot === slot,
  )?.[0];
}

function insert(store: ItemStore, item: Item): string {
  const uid = `i${String(store.next++)}`;
  store.all[uid] = item;
  return uid;
}

export interface NewItem {
  wear?: Wear;
  n?: number;
  /** Zużycie kolejnych części w środku. Domyślnie wszystkie są sprawne. */
  partWear?: (slot: string) => Wear;
  /** Miejsca bez części, na przykład w uszkodzonej sowie. */
  missing?: readonly string[];
  isWreck?: boolean;
}

/** Tworzy rzecz razem ze wszystkimi częściami, które siedzą w środku. */
export function createItem(store: ItemStore, def: ItemId, at: Place, options: NewItem = {}): string {
  const { wear = WEAR.good, n = 1, partWear = () => WEAR.good, missing = [], isWreck = false } = options;
  const item: Item = { def, wear, n: isWhole(def) ? 1 : n, at };
  if (isWreck) {
    item.isWreck = true;
  }
  const uid = insert(store, item);
  if (hasGraph(def)) {
    item.off = [];
    for (const { id, item: inside } of GRAPHS[def]) {
      // Brakować może też samych śrubek, a nie tylko części.
      if (missing.includes(id)) {
        item.off.push(id, ...heldBy(def, id));
      } else if (inside !== undefined && !isWreck) {
        createItem(store, inside, { in: 'device', owner: uid, slot: id }, {
          wear: partWear(id),
          partWear,
        });
      }
    }
    item.off = [...new Set(item.off)];
  }
  return uid;
}

/** Mocowania, które bez części wiszą luźno. */
function heldBy(def: GraphOwner, id: string): readonly string[] {
  const step = GRAPHS[def].find((other) => other.id === id);
  return (step?.held ?? []).filter((held) =>
    GRAPHS[def].some((other) => other.id === held && other.item === undefined && other.kind !== 'cover'),
  );
}

const isStorage = (at: Place): boolean => at.in === 'bag' || at.in === 'stash';

/** Stos, do którego można dołożyć taką samą rzecz. */
function findStack(store: ItemStore, item: Item, at: Place, except: string): string | undefined {
  if (!isStorage(at) || isWhole(item.def)) {
    return undefined;
  }
  return Object.entries(store.all).find(
    ([uid, other]) =>
      uid !== except &&
      other.at.in === at.in &&
      other.def === item.def &&
      other.wear === item.wear &&
      (other.isKnown === true) === (item.isKnown === true),
  )?.[0];
}

/** Czy w plecaku jest miejsce na tę rzecz. Równoważna sztuka mieści się zawsze. */
export function hasBagRoom(store: ItemStore, uid?: string): boolean {
  const item = uid === undefined ? undefined : store.all[uid];
  return (
    itemsIn(store, 'bag').length < BAG_SLOTS ||
    (item !== undefined && uid !== undefined && findStack(store, item, { in: 'bag' }, uid) !== undefined)
  );
}

/**
 * Przenosi rzecz albo jedną sztukę ze stosu. Zwraca numer, pod którym jest teraz: stos, do
 * którego trafiła, albo nowy egzemplarz odłączony od stosu.
 */
export function moveItem(store: ItemStore, uid: string, at: Place, n?: number): string {
  const item = store.all[uid];
  if (item === undefined) {
    throw new Error(`Nie ma rzeczy ${uid}.`);
  }
  const amount = Math.min(item.n, n ?? (isStorage(at) ? item.n : 1));
  let moved = uid;
  if (amount < item.n) {
    item.n -= amount;
    moved = insert(store, { ...item, n: amount, at });
  } else {
    item.at = at;
  }
  const stack = findStack(store, { ...item, n: amount }, at, moved);
  const target = stack === undefined ? undefined : store.all[stack];
  if (stack !== undefined && target !== undefined) {
    target.n += amount;
    Reflect.deleteProperty(store.all, moved);
    return stack;
  }
  return moved;
}

/** Usuwa rzecz albo część stosu razem z tym, co jest w środku. */
export function removeItem(store: ItemStore, uid: string, n = Infinity): void {
  const item = store.all[uid];
  if (item === undefined) {
    return;
  }
  if (n < item.n) {
    item.n -= n;
    return;
  }
  Reflect.deleteProperty(store.all, uid);
  for (const [inner, { at }] of Object.entries(store.all)) {
    if (at.in === 'device' && at.owner === uid) {
      removeItem(store, inner);
    }
  }
}

/** Czy rzecz pasuje w miejsce urządzenia. */
export function fits(owner: GraphOwner, slot: string, def: ItemId): boolean {
  const step = GRAPHS[owner].find(({ id }) => id === slot);
  return step?.item === def || ALSO_FITS[`${owner} ${slot}`]?.includes(def) === true;
}

/** Suma sztuk, które Pix ma pod ręką. Uszkodzone się nie liczą. */
export function countOf(
  store: ItemStore,
  accepts: readonly ItemId[],
  place: 'bag' | 'stash',
): { ready: number; broken: number } {
  const counts = { ready: 0, broken: 0 };
  for (const [, item] of itemsIn(store, place)) {
    if (accepts.includes(item.def)) {
      counts[item.wear === WEAR.broken ? 'broken' : 'ready'] += item.n;
    }
  }
  return counts;
}

/** Zużywa podaną liczbę sztuk: najpierw z plecaka, najpierw najbardziej zużyte. */
export function consume(store: ItemStore, accepts: readonly ItemId[], n: number): boolean {
  const ready = [...itemsIn(store, 'bag'), ...itemsIn(store, 'stash')].filter(
    ([, item]) => accepts.includes(item.def) && item.wear !== WEAR.broken,
  );
  if (ready.reduce((sum, [, item]) => sum + item.n, 0) < n) {
    return false;
  }
  ready.sort(
    ([, a], [, b]) =>
      Number(a.at.in === 'stash') - Number(b.at.in === 'stash') || b.wear - a.wear,
  );
  let left = n;
  for (const [uid, item] of ready) {
    const taken = Math.min(left, item.n);
    removeItem(store, uid, taken);
    left -= taken;
    if (left === 0) {
      break;
    }
  }
  return true;
}

const PLACES = new Set(['site', 'bag', 'stash', 'hands', 'bench', 'tray', 'device', 'world', 'pix', 'shop', 'boat']);

/**
 * Naprawia magazyn wczytany z zapisu: pomija nieznane rzeczy, a części bez właściciela i rzeczy
 * w zdublowanych miejscach odkłada do schowka, żeby nic nie zginęło.
 */
export function cleanStore(value: unknown): ItemStore {
  const store = newStore();
  const source = (value ?? {}) as Partial<ItemStore>;
  let extra = 0;
  for (const [uid, raw] of Object.entries(source.all ?? {})) {
    const item: unknown = raw;
    const [whole, ...others] = asWholes(item);
    // Dawny stos baterii laptopa to dziś kilka pakietów, każdy z własnymi ogniwami.
    for (const other of others) {
      store.all[`x${String(++extra)}`] = other;
    }
    if (whole !== undefined) {
      store.all[uid] = whole;
    }
  }
  for (const [uid, item] of Object.entries(store.all)) {
    if (!isValid(item)) {
      Reflect.deleteProperty(store.all, uid);
    }
  }
  for (const [uid, item] of Object.entries(store.all)) {
    if (isValid(item)) {
      store.all[uid] = item;
    }
  }
  const used = new Set<string>();
  let hands = false;
  let bench = false;
  for (const item of Object.values(store.all)) {
    const { at } = item;
    if (at.in === 'device') {
      const owner = store.all[at.owner];
      const key = `${at.owner} ${at.slot}`;
      const isRight =
        owner !== undefined && hasGraph(owner.def) && fits(owner.def, at.slot, item.def) && !used.has(key);
      used.add(key);
      if (!isRight) {
        item.at = { in: 'stash' };
      }
    } else if (at.in === 'hands') {
      item.at = hands ? { in: 'stash' } : at;
      hands = true;
    } else if (at.in === 'bench') {
      item.at = bench ? { in: 'stash' } : at;
      bench = true;
    } else if (at.in === 'tray') {
      // Zapis w połowie pracy: to, co leżało na tacce, Pix ma już w plecaku.
      item.at = { in: 'bag' };
    }
  }
  // Część zdjęta w zapisie nie może jednocześnie siedzieć w gnieździe.
  for (const item of Object.values(store.all)) {
    const { at } = item;
    if (at.in === 'device' && store.all[at.owner]?.off?.includes(at.slot) === true) {
      item.at = { in: 'stash' };
    }
  }
  const highest = Math.max(0, ...Object.keys(store.all).map((uid) => Number(uid.slice(1)) || 0));
  store.next = Math.max(typeof source.next === 'number' ? source.next : 1, highest + 1);
  for (const uid of Object.keys(store.all)) {
    completeItem(store, uid);
  }
  return store;
}

/** Rzecz, która dopiero teraz ma części w środku, dostaje listę zdjętych elementów i własny egzemplarz. */
function asWholes(value: unknown): Item[] {
  if (typeof value !== 'object' || value === null) {
    return [];
  }
  const item = value as Item;
  if (!isItemId(item.def) || !hasGraph(item.def) || Array.isArray(item.off)) {
    return [item];
  }
  const count = Math.min(60, Math.max(1, Math.floor(item.n) || 1));
  return Array.from({ length: count }, () => ({ ...item, n: 1, off: [] }));
}

/**
 * Dokłada części, których graf dawniej nie miał: zapis sprzed zmiany nie wie, że w pakiecie są
 * ogniwa, a w EMP rdzeń. Miejsca oznaczone jako zdjęte zostają puste.
 */
function completeItem(store: ItemStore, uid: string): void {
  const item = store.all[uid];
  if (item === undefined || !hasGraph(item.def) || item.isWreck === true) {
    return;
  }
  for (const { id, item: inside } of GRAPHS[item.def]) {
    if (inside !== undefined && item.off?.includes(id) !== true && itemInSlot(store, uid, id) === undefined) {
      createItem(store, inside, { in: 'device', owner: uid, slot: id });
    }
  }
}

function isValid(value: unknown): value is Item {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { def, wear, n, at, off, mods, hits } = value as Record<string, unknown>;
  if (!isItemId(def) || typeof at !== 'object' || at === null) {
    return false;
  }
  const place = at as Record<string, unknown>;
  const isPlaced =
    PLACES.has(String(place['in'])) &&
    (place['in'] !== 'world' || (Number.isFinite(place['x']) && Number.isFinite(place['z'])));
  return (
    isPlaced &&
    (wear === 0 || wear === 1 || wear === 2) &&
    typeof n === 'number' &&
    n >= 1 &&
    (mods === undefined || Array.isArray(mods)) &&
    (hits === undefined || typeof hits === 'number') &&
    (hasGraph(def) ? Array.isArray(off) : true)
  );
}
