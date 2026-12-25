/** Rzutki 301: tarcza w metrach modelu razy `DART_SCALE`, środek w (0, 0), x w prawo, y w górę. */
export const DART_SCALE = 1.35;
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** Zewnętrzne promienie: środek, zewnętrzny środek, przed potrójnym, potrójne, przed podwójnym, podwójne. */
const RADII = [0.0085, 0.021, 0.13, 0.142, 0.213, 0.225].map((radius) => radius * DART_SCALE);
export const START = 301;

export interface Hit {
  points: number;
  /** 0 to pudło. */
  factor: 0 | 1 | 2 | 3;
  field: number;
}

/** Granica pola należy do pola bliższego środka. */
export function hitAt(x: number, y: number): Hit {
  const radius = Math.hypot(x, y);
  const [inner = 0, outer = 0, low = 0, triple = 0, high = 0, double = 0] = RADII;
  if (radius <= inner) {
    return { points: 50, factor: 2, field: 25 };
  }
  if (radius <= outer) {
    return { points: 25, factor: 1, field: 25 };
  }
  if (radius > double) {
    return { points: 0, factor: 0, field: 0 };
  }
  const turn = Math.atan2(x, y) / (Math.PI / 10);
  const field = ORDER[((Math.round(turn) % 20) + 20) % 20] ?? 0;
  const factor = radius > low && radius <= triple ? 3 : radius > high ? 2 : 1;
  return { points: field * factor, factor, field };
}

export interface DartsGame {
  left: [number, number];
  turn: 0 | 1;
  /** Rzuty bieżącej kolejki. */
  throws: Hit[];
  /** Wynik na początku kolejki. Wraca po przerzuceniu. */
  before: number;
  winner: 0 | 1 | undefined;
  last: 'hit' | 'miss' | 'bust' | 'won' | 'next';
}

export const newDarts = (): DartsGame => ({ left: [START, START], turn: 0, throws: [], before: START, winner: undefined, last: 'next' });

/** Dolicza rzut. Kończy się dokładnie na zerze, bez obowiązkowego podwójnego pola. */
export function throwDart(game: DartsGame, hit: Hit): void {
  if (game.winner !== undefined || game.throws.length >= 3) {
    return;
  }
  game.throws.push(hit);
  const rest = game.left[game.turn] - hit.points;
  if (rest < 0) {
    game.left[game.turn] = game.before;
    game.last = 'bust';
    while (game.throws.length < 3) {
      game.throws.push({ points: 0, factor: 0, field: 0 });
    }
    return;
  }
  game.left[game.turn] = rest;
  game.last = hit.factor === 0 ? 'miss' : 'hit';
  if (rest === 0) {
    game.winner = game.turn;
    game.last = 'won';
  }
}

export const isTurnOver = ({ throws, winner }: DartsGame): boolean => winner === undefined && throws.length >= 3;

export function nextTurn(game: DartsGame): void {
  game.turn = game.turn === 0 ? 1 : 0;
  game.before = game.left[game.turn];
  game.throws = [];
  game.last = 'next';
}

/** Miejsce pola na tarczy, w które celuje przeciwnik. */
export function aimFor(rest: number): { x: number; y: number } {
  const want = rest >= 60 ? { field: 20, radius: 0.136 } : rest > 20 ? { field: rest >= 40 ? 20 : rest - 20, radius: 0.175 } : { field: rest, radius: 0.175 };
  const index = Math.max(0, ORDER.indexOf(want.field));
  const angle = (index * Math.PI) / 10;
  return { x: Math.sin(angle) * want.radius * DART_SCALE, y: Math.cos(angle) * want.radius * DART_SCALE };
}

/** Rozrzut z rozkładu zbliżonego do normalnego. */
export function scatter(random: () => number, size: number): { x: number; y: number } {
  const angle = random() * 2 * Math.PI;
  const radius = size * Math.sqrt(-2 * Math.log(Math.max(1e-6, random())));
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}
