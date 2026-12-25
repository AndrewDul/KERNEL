import { newBook, parseBook, type OrderBook } from './orders.js';
import { newBoat, parseBoat, type BoatState } from './boatState.js';
import { newBody, parseBody, type BodyState } from './bodyState.js';
import { newShop, parseShop, type ShopState } from './shopState.js';
import { isItemId, type ItemId } from '../../items/defs.js';
import { fromFen } from '../games/chess.js';

/** Nierozliczona partia o Bits. Stawka obu stron jest już pobrana z portfela Pixa i z puli gospody. */
export interface ChessState {
  fen: string;
  /** Klucze pozycji do liczenia powtórzeń. */
  history: string[];
  stake: number;
  rival: 'mol' | 'echo';
}

/** Życie we wsi: gospoda, sklep, łódka i ciało Pixa. Leży w zapisie rozdziału 2 obok położenia i furtek. */
export interface LifeState {
  version: 1;
  orders: OrderBook;
  isTvOn: boolean;
  isRadioOn: boolean;
  chess: ChessState | undefined;
  shop: ShopState;
  boat: BoatState;
  body: BodyState;
  /** Rozmowa z Szóstką o słabym pakiecie VAULT-07. */
  knowsPack: boolean;
  /** Wydruk w drukarce pracowni i chwila, gdy będzie gotowy. */
  print: { item: ItemId; readyAt: number } | undefined;
}

export const newLife = (): LifeState => ({
  version: 1,
  orders: newBook(),
  isTvOn: true,
  isRadioOn: false,
  chess: undefined,
  shop: newShop(),
  boat: newBoat(),
  body: newBody(),
  knowsPack: false,
  print: undefined,
});

function parseChess(value: unknown): ChessState | undefined {
  const { fen, history, stake, rival } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof fen !== 'string' || fromFen(fen) === undefined || typeof stake !== 'number' || !Number.isInteger(stake) || stake < 0 || stake > 1000) {
    return undefined;
  }
  return {
    fen,
    stake,
    history: Array.isArray(history) ? (history as unknown[]).filter((key) => typeof key === 'string').slice(-200) : [],
    rival: rival === 'echo' ? 'echo' : 'mol',
  };
}

function parsePrint(value: unknown): LifeState['print'] {
  const { item, readyAt } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return isItemId(item) && typeof readyAt === 'number' && Number.isFinite(readyAt) ? { item, readyAt } : undefined;
}

/** Uszkodzone pole dostaje wartość początkową, a reszta zostaje. Starszy zapis wsi nie ma żadnego z tych pól. */
export function parseLife(value: unknown): LifeState {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return {
    version: 1,
    orders: parseBook(saved['orders']),
    isTvOn: saved['isTvOn'] !== false,
    isRadioOn: saved['isRadioOn'] === true,
    chess: parseChess(saved['chess']),
    shop: parseShop(saved['shop']),
    boat: parseBoat(saved['boat']),
    body: parseBody(saved['body']),
    knowsPack: saved['knowsPack'] === true,
    print: parsePrint(saved['print']),
  };
}
