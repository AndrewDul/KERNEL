import type { DeviceId } from './devices.config.js';

export type VendingId = Extract<DeviceId, `VENDING_${string}`>;

/** Wypłata zlecona przez grę. `id` jest niepowtarzalne, więc chip da się odebrać tylko raz. */
export interface Payout {
  id: string;
  amount: number;
}

/** Zapisywany stan urządzeń. Trafia do zapisu gry, zanim ruszy animacja. */
export interface DeviceLedger {
  /** Wypłaty czekające w automatach, osobno dla każdego automatu. */
  waiting: Partial<Record<VendingId, Payout>>;
  redeemed: string[];
  /** Wydruk wystający z drukarki. */
  print: string | null;
  printed: string[];
}

export type PayoutPhase = 'motor' | 'fall' | 'tray';
export type PrintPhase = 'feed' | 'ready' | 'cut';

/** Czasy z klipów: chip spada z podajnika i staje na tacy, a papier się wysuwa i odcina. */
export const DEVICE_TIMES = {
  fall: 0.45,
  tray: 1.2,
  feed: 2.4,
  cut: 0.55,
  reject: 0.6,
};

export function newLedger(): DeviceLedger {
  return { waiting: {}, redeemed: [], print: null, printed: [] };
}

export function isLedger(value: unknown): value is DeviceLedger {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { waiting, redeemed, print, printed } = value as Record<string, unknown>;
  const isPayout = (item: unknown): boolean => {
    const { id, amount } = (item ?? {}) as Record<string, unknown>;
    return typeof id === 'string' && Number.isSafeInteger(amount);
  };
  return (
    typeof waiting === 'object' &&
    waiting !== null &&
    Object.values(waiting).every(isPayout) &&
    Array.isArray(redeemed) &&
    Array.isArray(printed) &&
    (print === null || typeof print === 'string')
  );
}

/**
 * Zasady wydawania chipów i wydruków bez grafiki. Nie decyduje, kto i za co dostaje chip:
 * kwoty automatów są w pliku bits.ts, a tu pilnowana jest ich jednorazowość.
 */
export class DeviceDesk {
  readonly #ledger: DeviceLedger;
  readonly #save: () => void;
  /** Początek animacji. Po wczytaniu zapisu go nie ma, więc chip od razu leży na tacy. */
  readonly #startedAt = new Map<VendingId, number>();
  readonly #rejectedAt = new Map<VendingId, number>();
  #fedAt = -Infinity;
  #cutAt: number | undefined;

  constructor(ledger: DeviceLedger, save: () => void) {
    this.#ledger = ledger;
    this.#save = save;
  }

  /** Zleca automatowi wydanie chipu. Odrzuca zajęty automat i numer użyty wcześniej. */
  dispense(machine: VendingId, { id, amount }: Payout, now: number): boolean {
    const { waiting, redeemed } = this.#ledger;
    const isUsed =
      redeemed.includes(id) || Object.values(waiting).some((payout) => payout.id === id);
    if (
      id === '' ||
      isUsed ||
      waiting[machine] !== undefined ||
      !Number.isSafeInteger(amount) ||
      amount < 1
    ) {
      this.reject(machine, now);
      return false;
    }
    waiting[machine] = { id, amount };
    this.#startedAt.set(machine, now);
    this.#save();
    return true;
  }

  /** Czas od początku wydawania. Undefined oznacza pusty automat. */
  payoutTime(machine: VendingId, now: number): number | undefined {
    return this.#ledger.waiting[machine] === undefined
      ? undefined
      : now - (this.#startedAt.get(machine) ?? -Infinity);
  }

  payoutPhase(machine: VendingId, now: number): PayoutPhase | undefined {
    const time = this.payoutTime(machine, now);
    if (time === undefined) {
      return undefined;
    }
    return time >= DEVICE_TIMES.tray ? 'tray' : time >= DEVICE_TIMES.fall ? 'fall' : 'motor';
  }

  /** Odbiera chip z tacy. Drugi odbiór tej samej wypłaty nic nie daje. */
  take(machine: VendingId, now: number): Payout | undefined {
    const { waiting, redeemed } = this.#ledger;
    const payout = waiting[machine];
    if (payout === undefined || this.payoutPhase(machine, now) !== 'tray') {
      this.reject(machine, now);
      return undefined;
    }
    redeemed.push(payout.id);
    Reflect.deleteProperty(waiting, machine);
    this.#save();
    return payout;
  }

  /** Jednorazowa nagroda bez automatu. Drugie wywołanie nic nie daje. */
  redeem(id: string): boolean {
    if (this.isRedeemed(id)) {
      return false;
    }
    this.#ledger.redeemed.push(id);
    this.#save();
    return true;
  }

  isRedeemed(id: string): boolean {
    return this.#ledger.redeemed.includes(id);
  }

  /** Odmowa: bursztynowa dioda świeci przez 0,6 s. */
  reject(machine: VendingId, now: number): void {
    this.#rejectedAt.set(machine, now);
  }

  isRejecting(machine: VendingId, now: number): boolean {
    return now - (this.#rejectedAt.get(machine) ?? -Infinity) < DEVICE_TIMES.reject;
  }

  /** Zleca drukarce wydruk o niepowtarzalnym numerze. `done` to sekundy już wykonanej pracy. */
  feed(id: string, now: number, done = 0): boolean {
    const ledger = this.#ledger;
    if (id === '' || ledger.print !== null || ledger.printed.includes(id)) {
      return false;
    }
    ledger.print = id;
    this.#fedAt = now - done;
    this.#cutAt = undefined;
    this.#save();
    return true;
  }

  /** Odcina gotowy wydruk i zwraca jego numer. */
  tear(now: number): string | undefined {
    const { print } = this.#ledger;
    if (print === null || this.printing(now)?.phase !== 'ready') {
      return undefined;
    }
    this.#cutAt = now;
    return print;
  }

  printing(now: number): { phase: PrintPhase; time: number } | undefined {
    if (this.#ledger.print === null) {
      return undefined;
    }
    if (this.#cutAt !== undefined) {
      return { phase: 'cut', time: now - this.#cutAt };
    }
    const time = now - this.#fedAt;
    return { phase: time >= DEVICE_TIMES.feed ? 'ready' : 'feed', time };
  }

  /** Kończy odcinanie wydruku. */
  update(now: number): void {
    const { print, printed } = this.#ledger;
    if (print !== null && this.#cutAt !== undefined && now - this.#cutAt >= DEVICE_TIMES.cut) {
      printed.push(print);
      this.#ledger.print = null;
      this.#cutAt = undefined;
      this.#save();
    }
  }
}

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Lot chipu z podajnika na tacę: spadek, jedno odbicie i spoczynek. */
export function chipDrop(time: number, spawn: Point, exit: Point): Point {
  const t = Math.max(0, time - DEVICE_TIMES.fall);
  const height = spawn.y - exit.y;
  const hit = Math.sqrt((2 * height) / 9.81);
  const after = t - hit;
  const share = Math.min(1, t / 0.36);
  const along = share * share * (3 - 2 * share);
  // Nieskończony czas po wczytaniu zapisu oznacza chip leżący na tacy.
  const bounce = after > 1 ? 0 : Math.max(0, 0.69 * after - 4.905 * after * after);
  return {
    x: spawn.x + along * (exit.x - spawn.x),
    y: exit.y + (t < hit ? height - 4.905 * t * t : bounce),
    z: spawn.z + along * (exit.z - spawn.z),
  };
}
