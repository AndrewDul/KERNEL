import { isItemId, ITEM_DEFS, type ItemId } from '../../items/defs.js';
import { priceOf, protection } from '../../items/bag.js';
import { createItem, hasBagRoom, moveItem, removeItem, WEAR, type ItemStore, type Wear } from '../../items/store.js';
import type { StoryState } from '../../story/state.js';

/** Handel Hex. Ceny, czasy i skład półek to wartości robocze. */
export interface ShopState {
  /** Ziarno losowania półek. Stałe w całej grze, więc odświeżenie niczego nie zmienia. */
  seed: number;
  /** Numer okresu, w którym liczą się sprzedane sztuki. */
  period: number;
  sold: Record<string, number>;
  /** Zamówiony i opłacony towar z terminem dostawy w milisekundach. */
  orders: { id: number; def: ItemId; price: number; readyAt: number }[];
  next: number;
  /** Rzeczy sprzedane przez Pixa, do odkupienia. Egzemplarz leży w magazynie w miejscu `shop`. */
  buyback: { uid: string; price: number }[];
}

export interface Offer {
  id: string;
  def: ItemId;
  wear: Wear;
  price: number;
  stock: number;
  /** Zawsze na półce. */
  isBasic: boolean;
  isRare: boolean;
}

/** Półki zmieniają się co osiem godzin zegara świata. */
export const PERIOD = 8 * 3600_000;
export const DELIVERY = 3 * 60_000;
export const ORDER_FEE = 1.25;
const BUYBACK_LIMIT = 8;
/** Marża: Hex sprzedaje drożej, niż skupuje, więc na samym obrocie nie da się zarobić. */
const MARKUP = 2.2;

/** Zawsze dostępne: podstawowa wędka, przynęty i części do pakietu Strażnika. */
const BASIC: readonly (readonly [ItemId, number])[] = [
  ['rodBasic', 1], ['baitWorm', 20], ['baitSpoon', 6], ['cables', 8], ['capacitors', 8], ['bms', 2], ['cell', 12], ['screws', 20], ['powerModule', 2], ['printResin', 8], ['servo', 2],
];
const ROTATING: readonly ItemId[] = [
  'rodFast', 'baitGlow', 'cpu', 'ram', 'gpu', 'controlBoard', 'robotSensor', 'lens', 'fan', 'speaker', 'stepper', 'receiver',
  'bodyArmGrip', 'bodyLegTrail', 'boatLight', 'boatChest',
];
const RARE: readonly ItemId[] = ['rodStrong', 'bodyHeadScout', 'bodyTorsoCargo', 'boatSonar', 'boatMotor', 'stabilizer'];
/** Towar, który da się zamówić z dostawą. */
export const ORDERABLE: readonly ItemId[] = [...new Set([...ROTATING, ...RARE, 'boatBattery', 'boatWinch', 'boatHull'] as ItemId[])];

export const newShop = (): ShopState => ({ seed: 1 + Math.floor(Math.random() * 1e9), period: 0, sold: {}, orders: [], next: 1, buyback: [] });

/** Liczba od 0 do 1, zawsze ta sama dla tych samych danych. */
function stable(...parts: (number | string)[]): number {
  let hash = 2166136261;
  for (const letter of parts.join('|')) {
    hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

export const periodAt = (now: number): number => Math.floor(now / PERIOD);

const WEAR_PRICE = [1, 0.62, 0.3] as const;
export const buyPrice = (def: ItemId, wear: Wear = WEAR.good): number => Math.max(1, Math.ceil(ITEM_DEFS[def].price * MARKUP * WEAR_PRICE[wear]));

/** Półki w danej chwili. Zależą tylko od ziarna i okresu, a sprzedane sztuki z nich znikają. */
export function offers(shop: ShopState, now: number): Offer[] {
  const period = periodAt(now);
  const sold = shop.period === period ? shop.sold : {};
  const list: Offer[] = BASIC.map(([def, stock]) => ({ id: def, def, wear: WEAR.good, price: buyPrice(def), stock, isBasic: true, isRare: false }));
  for (const def of ROTATING) {
    if (stable(shop.seed, period, def) < 0.5) {
      const wear = stable(shop.seed, period, def, 'stan') < 0.35 ? WEAR.worn : WEAR.good;
      list.push({ id: `${def}/${String(wear)}`, def, wear, price: buyPrice(def, wear), stock: 1 + Math.floor(stable(shop.seed, period, def, 'n') * 2), isBasic: false, isRare: false });
    }
  }
  const rare = RARE[Math.floor(stable(shop.seed, period, 'rzadkie') * RARE.length)];
  if (rare !== undefined) {
    list.push({ id: `rzadkie/${rare}`, def: rare, wear: WEAR.good, price: buyPrice(rare), stock: 1, isBasic: false, isRare: true });
  }
  return list.map((offer) => ({ ...offer, stock: Math.max(0, offer.stock - (sold[offer.id] ?? 0)) }));
}

export type TradeRefusal = 'bits' | 'room' | 'stock' | 'gone' | 'worn' | 'wait';

/** Kupno jednej sztuki: zapłata, towar i zapis sprzedaży to jeden krok. */
export function buy(state: StoryState, shop: ShopState, offerId: string, now: number): { uid: string } | { refusal: TradeRefusal } {
  const offer = offers(shop, now).find(({ id }) => id === offerId);
  const { store } = state.bin;
  if (offer === undefined || offer.stock <= 0) {
    return { refusal: 'stock' };
  }
  if (state.bits < offer.price) {
    return { refusal: 'bits' };
  }
  if (!hasRoomFor(store, offer.def, offer.wear)) {
    return { refusal: 'room' };
  }
  const period = periodAt(now);
  if (shop.period !== period) {
    shop.period = period;
    shop.sold = {};
  }
  shop.sold[offer.id] = (shop.sold[offer.id] ?? 0) + 1;
  state.bits -= offer.price;
  return { uid: give(store, offer.def, offer.wear) };
}

/** Koszyk: numer oferty i liczba sztuk. Zapłata następuje dopiero przy kasie. */
export type Cart = Map<string, number>;

/** Dokłada sztukę, o ile jest jeszcze na półce. */
export function addToCart(cart: Cart, offer: Pick<Offer, 'id' | 'stock'>): boolean {
  const n = cart.get(offer.id) ?? 0;
  if (n >= offer.stock) {
    return false;
  }
  cart.set(offer.id, n + 1);
  return true;
}

export function dropFromCart(cart: Cart, id: string): void {
  const n = (cart.get(id) ?? 0) - 1;
  if (n > 0) {
    cart.set(id, n);
  } else {
    cart.delete(id);
  }
}

export const cartTotal = (cart: Cart, shelf: readonly Offer[]): number =>
  shelf.reduce((sum, { id, price }) => sum + price * (cart.get(id) ?? 0), 0);

/** Kupuje cały koszyk. Gdy nie starcza na wszystko, nie kupuje nic, a gdy brakuje miejsca, reszta zostaje w koszyku. */
export function checkout(state: StoryState, shop: ShopState, cart: Cart, now: number): { bought: ItemId[]; refusal?: TradeRefusal } {
  const shelf = offers(shop, now);
  const bought: ItemId[] = [];
  if (cartTotal(cart, shelf) > state.bits) {
    return { bought, refusal: 'bits' };
  }
  for (const [id, n] of [...cart]) {
    const offer = shelf.find((other) => other.id === id);
    for (let i = 0; i < n; i++) {
      const result = buy(state, shop, id, now);
      if (offer === undefined || 'refusal' in result) {
        return { bought, refusal: 'refusal' in result ? result.refusal : 'stock' };
      }
      bought.push(offer.def);
      dropFromCart(cart, id);
    }
  }
  return { bought };
}

function give(store: ItemStore, def: ItemId, wear: Wear = WEAR.good): string {
  const uid = createItem(store, def, { in: 'hands' }, { wear });
  const item = store.all[uid];
  if (item !== undefined) {
    item.isKnown = true;
  }
  return moveItem(store, uid, { in: 'bag' });
}

/** Miejsce w plecaku liczy się dla konkretnej rzeczy, bo może wejść do istniejącego stosu. */
export function hasRoomFor(store: ItemStore, def: ItemId, wear: Wear = WEAR.good): boolean {
  if (hasBagRoom(store)) {
    return true;
  }
  return ITEM_DEFS[def].isWhole !== true &&
    Object.values(store.all).some((item) => item.at.in === 'bag' && item.def === def && item.wear === wear && item.isKnown === true);
}

/** Sprzedaje jedną sztukę i odkłada ten sam egzemplarz do odkupienia. */
export function sellTo(state: StoryState, shop: ShopState, uid: string): number {
  const { store } = state.bin;
  const item = store.all[uid];
  if (item === undefined || item.at.in !== 'bag' || protection(state, uid) !== undefined) {
    return 0;
  }
  const price = priceOf(store, uid);
  const moved = moveItem(store, uid, { in: 'shop' }, 1);
  state.bits += price;
  state.bin.traded += price;
  shop.buyback.unshift({ uid: moved, price });
  for (const old of shop.buyback.splice(BUYBACK_LIMIT)) {
    removeItem(store, old.uid);
  }
  return price;
}

/** Odkup kosztuje tyle, ile Hex zapłaciła, i oddaje dokładnie tę samą rzecz razem z częściami w środku. */
export function buyBack(state: StoryState, shop: ShopState, uid: string): TradeRefusal | undefined {
  const { store } = state.bin;
  const index = shop.buyback.findIndex((entry) => entry.uid === uid);
  const entry = shop.buyback[index];
  const item = store.all[uid];
  if (entry === undefined || item === undefined) {
    return 'gone';
  }
  if (state.bits < entry.price) {
    return 'bits';
  }
  if (!hasBagRoom(store, uid)) {
    return 'room';
  }
  state.bits -= entry.price;
  state.bin.traded -= entry.price;
  shop.buyback.splice(index, 1);
  moveItem(store, uid, { in: 'bag' });
  return undefined;
}

export const orderPrice = (def: ItemId): number => Math.ceil(buyPrice(def) * ORDER_FEE);

export function orderItem(state: StoryState, shop: ShopState, def: ItemId, now: number): TradeRefusal | undefined {
  const price = orderPrice(def);
  if (!ORDERABLE.includes(def)) {
    return 'stock';
  }
  if (state.bits < price) {
    return 'bits';
  }
  state.bits -= price;
  shop.orders.push({ id: shop.next++, def, price, readyAt: now + DELIVERY });
  return undefined;
}

export function collect(state: StoryState, shop: ShopState, id: number, now: number): TradeRefusal | undefined {
  const index = shop.orders.findIndex((order) => order.id === id);
  const order = shop.orders[index];
  if (order === undefined) {
    return 'gone';
  }
  if (now < order.readyAt) {
    return 'wait';
  }
  if (!hasRoomFor(state.bin.store, order.def)) {
    return 'room';
  }
  shop.orders.splice(index, 1);
  give(state.bin.store, order.def);
  return undefined;
}

const count = (value: unknown, highest: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(highest, Math.floor(value))) : 0;

export function parseShop(value: unknown): ShopState {
  const shop = newShop();
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof ShopState, unknown>>;
  shop.seed = count(saved.seed, 1e9) || shop.seed;
  shop.period = count(saved.period, 1e9);
  for (const [id, n] of Object.entries((saved.sold ?? {}) as Record<string, unknown>)) {
    shop.sold[id] = count(n, 99);
  }
  for (const raw of Array.isArray(saved.orders) ? (saved.orders as unknown[]) : []) {
    const { def, price, readyAt } = (raw ?? {}) as Record<string, unknown>;
    if (isItemId(def) && typeof readyAt === 'number' && Number.isFinite(readyAt)) {
      shop.orders.push({ id: shop.next++, def, price: count(price, 9999), readyAt });
    }
  }
  for (const raw of Array.isArray(saved.buyback) ? (saved.buyback as unknown[]) : []) {
    const { uid, price } = (raw ?? {}) as Record<string, unknown>;
    if (typeof uid === 'string' && shop.buyback.length < BUYBACK_LIMIT && !shop.buyback.some((entry) => entry.uid === uid)) {
      shop.buyback.push({ uid, price: count(price, 9999) });
    }
  }
  return shop;
}

/** Zgodność z magazynem po wczytaniu: rzecz bez wpisu wraca do schowka, a wpis bez rzeczy znika. */
export function matchShop(store: ItemStore, shop: ShopState): void {
  shop.buyback = shop.buyback.filter(({ uid }) => store.all[uid]?.at.in === 'shop');
  const known = new Set(shop.buyback.map(({ uid }) => uid));
  for (const [uid, item] of Object.entries(store.all)) {
    if (item.at.in === 'shop' && !known.has(uid)) {
      item.at = { in: 'stash' };
    }
  }
}
