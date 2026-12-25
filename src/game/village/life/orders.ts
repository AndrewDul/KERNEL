/** Zamówienia w gospodzie. Same dane i reguły: jedna zapłata, jedna porcja, jedno sprzątnięcie. */
export const DISHES = ['beer', 'coffee', 'food'] as const;
export type Dish = (typeof DISHES)[number];

/** Wartości robocze: cena w Bits i liczba łyków albo kęsów. */
export const MENU: Readonly<Record<Dish, { price: number; bites: number }>> = {
  beer: { price: 4, bites: 5 },
  coffee: { price: 3, bites: 4 },
  food: { price: 6, bites: 5 },
};

/**
 * `waiting` przyjęte i opłacone, `making` w przygotowaniu, `ready` na tacy, `served` stoi przed gościem,
 * `empty` czeka na sprzątnięcie. Po sprzątnięciu zamówienie znika z listy.
 */
export type OrderStage = 'waiting' | 'making' | 'ready' | 'served' | 'empty';
const STAGES: readonly OrderStage[] = ['waiting', 'making', 'ready', 'served', 'empty'];

export interface Order {
  id: number;
  guest: string;
  dish: Dish;
  /** Miejsce przy stole, na przykład `okno/0`, albo `lada`. */
  seat: string;
  /** Pole przed gościem: 0, 1 albo 2. */
  slot: number;
  stage: OrderStage;
  /** Pozostałe łyki albo kęsy. */
  left: number;
  /** Sekundy od ostatniej zmiany etapu. */
  age: number;
}

export interface OrderBook {
  next: number;
  all: Order[];
}

export const SLOTS = 3;
/** Tyle sekund Host daje gościowi, zanim zabierze puste naczynie, i tyle czeka przy opuszczonym stole. */
export const CLEAR = { empty: 7, abandoned: 45 } as const;

export const newBook = (): OrderBook => ({ next: 1, all: [] });

export const seatOrders = (book: OrderBook, seat: string): Order[] => book.all.filter((order) => order.seat === seat);

export function freeSlot(book: OrderBook, seat: string): number | undefined {
  const taken = new Set(seatOrders(book, seat).map(({ slot }) => slot));
  return [0, 1, 2].find((slot) => slot < SLOTS && !taken.has(slot));
}

export type Refusal = 'bits' | 'full';

/** Przyjmuje zamówienie i od razu pobiera zapłatę. Przy odmowie nic się nie zmienia. */
export function place(book: OrderBook, purse: { bits: number }, guest: string, seat: string, dish: Dish): Order | Refusal {
  const { price, bites } = MENU[dish];
  const slot = freeSlot(book, seat);
  if (slot === undefined) {
    return 'full';
  }
  if (purse.bits < price) {
    return 'bits';
  }
  purse.bits -= price;
  const order: Order = { id: book.next++, guest, dish, seat, slot, stage: 'waiting', left: bites, age: 0 };
  book.all.push(order);
  return order;
}

/** Rezygnacja zwraca zapłatę tylko wtedy, gdy Host nie zaczął jeszcze przygotowywać. */
export function cancel(book: OrderBook, purse: { bits: number }, id: number): boolean {
  const index = book.all.findIndex((order) => order.id === id);
  const order = book.all[index];
  if (order?.stage !== 'waiting') {
    return false;
  }
  purse.bits += MENU[order.dish].price;
  book.all.splice(index, 1);
  return true;
}

export function advance(order: Order, stage: OrderStage): void {
  order.stage = stage;
  order.age = 0;
}

/** Jeden łyk albo kęs. Zwraca false, gdy nic już nie zostało. */
export function bite(order: Order): boolean {
  if (order.stage !== 'served' || order.left <= 0) {
    return false;
  }
  order.left--;
  if (order.left === 0) {
    advance(order, 'empty');
  }
  return true;
}

/** Gość zmienił miejsce: niedostarczone zamówienia idą za nim, a to, co już stoi, zostaje. */
export function follow(book: OrderBook, guest: string, seat: string): void {
  for (const order of book.all) {
    if (order.guest === guest && order.seat !== seat && (order.stage === 'waiting' || order.stage === 'making')) {
      const slot = freeSlot(book, seat);
      if (slot !== undefined) {
        order.seat = seat;
        order.slot = slot;
      }
    }
  }
}

/** Podane naczynia, od których gość się przesiadł. Host przenosi je do niego, jedno miejsce na raz. */
export function nextMove(book: OrderBook, guest: string, seat: string | undefined): Order[] {
  if (seat === undefined) {
    return [];
  }
  const left = (order: Order): boolean => order.guest === guest && order.stage === 'served' && order.left > 0 && order.seat !== seat;
  const first = book.all.find(left);
  const room = SLOTS - seatOrders(book, seat).length;
  return first === undefined || room <= 0 ? [] : book.all.filter((order) => left(order) && tableOf(order.seat) === tableOf(first.seat)).slice(0, room);
}

/** Następna partia: do trzech zamówień do jednego miejsca, najstarsze najpierw. */
export function nextBatch(book: OrderBook): Order[] {
  const first = book.all.find(({ stage }) => stage === 'waiting');
  return first === undefined ? [] : book.all.filter(({ stage, seat }) => stage === 'waiting' && tableOf(seat) === tableOf(first.seat)).slice(0, 3);
}

export const tableOf = (seat: string): string => seat.split('/')[0] ?? seat;

/** Naczynia do zabrania. Pełnego kubka Host nie rusza, dopóki gość siedzi na miejscu. */
export function nextClear(book: OrderBook, isPresent: (seat: string) => boolean): Order[] {
  const isDue = ({ stage, seat, age }: Order): boolean =>
    (stage === 'empty' && age > CLEAR.empty) || ((stage === 'served' || stage === 'empty') && !isPresent(seat) && age > CLEAR.abandoned);
  const first = book.all.find(isDue);
  if (first === undefined) {
    return [];
  }
  const table = tableOf(first.seat);
  return book.all
    .filter((order) => tableOf(order.seat) === table && (order.stage === 'empty' || isDue(order)))
    .slice(0, 3);
}

export function remove(book: OrderBook, id: number): void {
  book.all = book.all.filter((order) => order.id !== id);
}

/** Zapis w połowie pracy: opłacone zamówienie wraca na początek kolejki, a podane zostaje na stole. */
export function parseBook(value: unknown): OrderBook {
  const book = newBook();
  const { all } = (typeof value === 'object' && value !== null ? value : {}) as { all?: unknown };
  for (const raw of Array.isArray(all) ? (all as unknown[]) : []) {
    const { guest, dish, seat, slot, stage, left } = (raw ?? {}) as Partial<Record<keyof Order, unknown>>;
    if (
      typeof guest !== 'string' || typeof seat !== 'string' || !DISHES.includes(dish as Dish) || !STAGES.includes(stage as OrderStage) ||
      (slot !== 0 && slot !== 1 && slot !== 2) || seatOrders(book, seat).some((other) => other.slot === slot)
    ) {
      continue;
    }
    const { bites } = MENU[dish as Dish];
    const rest = typeof left === 'number' && Number.isFinite(left) ? Math.max(0, Math.min(bites, Math.floor(left))) : bites;
    const isDone = stage === 'empty' || (stage === 'served' && rest === 0);
    book.all.push({
      id: book.next++, guest, dish: dish as Dish, seat, slot, age: 0,
      left: isDone ? 0 : rest,
      stage: isDone ? 'empty' : stage === 'served' ? 'served' : 'waiting',
    });
  }
  return book;
}
