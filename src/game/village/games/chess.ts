/**
 * Zasady szachów i przeciwnik. Pole to liczba 0–63: kolumna + 8 × rząd, a1 to 0. Same dane, więc
 * partia trafia do zapisu gry, a liczenie ruchu może iść małymi porcjami między klatkami.
 */
export type Colour = 'b' | 'c';
export type Kind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export interface Piece {
  colour: Colour;
  kind: Kind;
}

export interface Position {
  board: (Piece | undefined)[];
  turn: Colour;
  /** Roszady, które są jeszcze możliwe: K i Q białych, k i q czarnych. */
  castle: string;
  /** Pole za pionem, który właśnie ruszył o dwa. */
  passant: number;
  /** Półruchy bez bicia i ruchu piona. */
  quiet: number;
}

export interface Move {
  from: number;
  to: number;
  promote?: 'q' | 'r' | 'b' | 'n';
}

const BACK: Kind[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const;
const STRAIGHT = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
const ALL = [...STRAIGHT, ...DIAGONAL] as const;

export const other = (colour: Colour): Colour => (colour === 'b' ? 'c' : 'b');
export const squareName = (square: number): string => `${'abcdefgh'[square % 8] ?? ''}${String(Math.floor(square / 8) + 1)}`;

export function newPosition(): Position {
  const board: (Piece | undefined)[] = Array.from({ length: 64 });
  for (let file = 0; file < 8; file++) {
    const kind = BACK[file] ?? 'p';
    board[file] = { colour: 'b', kind };
    board[8 + file] = { colour: 'b', kind: 'p' };
    board[48 + file] = { colour: 'c', kind: 'p' };
    board[56 + file] = { colour: 'c', kind };
  }
  return { board, turn: 'b', castle: 'KQkq', passant: -1, quiet: 0 };
}

/** Czyta zapis FEN. Służy zapisowi gry i pozycjom kontrolnym w testach. */
export function fromFen(fen: string): Position | undefined {
  const [rows = '', turn, castle = '-', passant = '-', quiet = '0'] = fen.split(' ');
  const board: (Piece | undefined)[] = Array.from({ length: 64 });
  const lines = rows.split('/');
  if (lines.length !== 8) {
    return undefined;
  }
  for (const [index, line] of lines.entries()) {
    let file = 0;
    for (const sign of line) {
      if (sign >= '1' && sign <= '8') {
        file += Number(sign);
      } else if ('pnbrqk'.includes(sign.toLowerCase()) && file < 8) {
        board[(7 - index) * 8 + file++] = {
          colour: sign === sign.toUpperCase() ? 'b' : 'c',
          kind: sign.toLowerCase() as Kind,
        };
      } else {
        return undefined;
      }
    }
    if (file !== 8) {
      return undefined;
    }
  }
  const kings = board.filter((piece) => piece?.kind === 'k');
  if (kings.length !== 2 || kings[0]?.colour === kings[1]?.colour || (turn !== 'w' && turn !== 'b')) {
    return undefined;
  }
  return {
    board,
    turn: turn === 'w' ? 'b' : 'c',
    castle: castle.replace(/[^KQkq]/g, ''),
    passant: /^[a-h][36]$/.test(passant) ? 'abcdefgh'.indexOf(passant[0] ?? '') + (Number(passant[1]) - 1) * 8 : -1,
    quiet: Math.max(0, Math.floor(Number(quiet)) || 0),
  };
}

export function toFen({ board, turn, castle, passant, quiet }: Position): string {
  const rows: string[] = [];
  for (let rank = 7; rank >= 0; rank--) {
    let row = '';
    let empty = 0;
    for (let file = 0; file < 8; file++) {
      const piece = board[rank * 8 + file];
      if (piece === undefined) {
        empty++;
        continue;
      }
      row += (empty > 0 ? String(empty) : '') + (piece.colour === 'b' ? piece.kind.toUpperCase() : piece.kind);
      empty = 0;
    }
    rows.push(row + (empty > 0 ? String(empty) : ''));
  }
  return `${rows.join('/')} ${turn === 'b' ? 'w' : 'b'} ${castle === '' ? '-' : castle} ${passant < 0 ? '-' : squareName(passant)} ${String(quiet)}`;
}

const step = (square: number, dx: number, dy: number): number => {
  const file = (square % 8) + dx;
  const rank = Math.floor(square / 8) + dy;
  return file < 0 || file > 7 || rank < 0 || rank > 7 ? -1 : rank * 8 + file;
};

/** Czy pole jest atakowane przez bierki podanego koloru. */
export function isAttacked(board: Position['board'], square: number, by: Colour): boolean {
  const is = (at: number, ...kinds: Kind[]): boolean => {
    const piece = at < 0 ? undefined : board[at];
    return piece?.colour === by && kinds.includes(piece.kind);
  };
  const back = by === 'b' ? -1 : 1;
  if (is(step(square, -1, back), 'p') || is(step(square, 1, back), 'p')) {
    return true;
  }
  if (KNIGHT.some(([dx, dy]) => is(step(square, dx, dy), 'n')) || ALL.some(([dx, dy]) => is(step(square, dx, dy), 'k'))) {
    return true;
  }
  const slides = (rays: readonly (readonly [number, number])[], kind: Kind): boolean =>
    rays.some(([dx, dy]) => {
      let at = step(square, dx, dy);
      while (at >= 0 && board[at] === undefined) {
        at = step(at, dx, dy);
      }
      return is(at, kind, 'q');
    });
  return slides(STRAIGHT, 'r') || slides(DIAGONAL, 'b');
}

export function kingOf(board: Position['board'], colour: Colour): number {
  return board.findIndex((piece) => piece?.kind === 'k' && piece.colour === colour);
}

export const isCheck = ({ board, turn }: Position): boolean =>
  isAttacked(board, kingOf(board, turn), other(turn));

/** Ruchy bez sprawdzania, czy własny król zostaje pod szachem. */
function rawMoves(position: Position, onlyTakes = false): Move[] {
  const { board, turn, castle, passant } = position;
  const moves: Move[] = [];
  for (let from = 0; from < 64; from++) {
    const piece = board[from];
    if (piece?.colour !== turn) {
      continue;
    }
    const add = (to: number): boolean => {
      const target = to < 0 ? piece : board[to];
      if (target?.colour === turn) {
        return false;
      }
      if (target !== undefined || !onlyTakes) {
        moves.push({ from, to });
      }
      return target === undefined;
    };
    if (piece.kind === 'p') {
      const up = turn === 'b' ? 1 : -1;
      const last = turn === 'b' ? 7 : 0;
      const push = (to: number): void => {
        if (Math.floor(to / 8) === last) {
          moves.push({ from, to, promote: 'q' }, { from, to, promote: 'r' }, { from, to, promote: 'b' }, { from, to, promote: 'n' });
        } else {
          moves.push({ from, to });
        }
      };
      const ahead = step(from, 0, up);
      if (ahead >= 0 && board[ahead] === undefined && (!onlyTakes || Math.floor(ahead / 8) === last)) {
        push(ahead);
        const twice = step(from, 0, 2 * up);
        if (!onlyTakes && Math.floor(from / 8) === (turn === 'b' ? 1 : 6) && board[twice] === undefined) {
          push(twice);
        }
      }
      for (const side of [-1, 1]) {
        const to = step(from, side, up);
        if (to >= 0 && (board[to]?.colour === other(turn) || to === passant)) {
          push(to);
        }
      }
    } else if (piece.kind === 'n' || piece.kind === 'k') {
      for (const [dx, dy] of piece.kind === 'n' ? KNIGHT : ALL) {
        add(step(from, dx, dy));
      }
      if (piece.kind === 'k' && !onlyTakes) {
        for (const [sign, side, empty] of [['k', 1, [1, 2]], ['q', -1, [-1, -2, -3]]] as const) {
          const right = turn === 'b' ? sign.toUpperCase() : sign;
          if (
            castle.includes(right) &&
            empty.every((shift) => board[from + shift] === undefined) &&
            [0, side, 2 * side].every((shift) => !isAttacked(board, from + shift, other(turn)))
          ) {
            moves.push({ from, to: from + 2 * side });
          }
        }
      }
    } else {
      for (const [dx, dy] of piece.kind === 'r' ? STRAIGHT : piece.kind === 'b' ? DIAGONAL : ALL) {
        let to = step(from, dx, dy);
        while (to >= 0 && add(to)) {
          to = step(to, dx, dy);
        }
      }
    }
  }
  return moves;
}

/** Pole zbitej bierki. Przy biciu w przelocie jest inne niż pole ruchu. */
export function takenAt({ board, passant }: Position, { from, to }: Move): number {
  if (board[to] !== undefined) {
    return to;
  }
  return board[from]?.kind === 'p' && to === passant ? (from - (from % 8)) + (to % 8) : -1;
}

/** Ruch wieży przy roszadzie. */
export function rookMove({ board }: Position, { from, to }: Move): Move | undefined {
  if (board[from]?.kind !== 'k' || Math.abs(to - from) !== 2) {
    return undefined;
  }
  return to > from ? { from: from + 3, to: from + 1 } : { from: from - 4, to: from - 1 };
}

const RIGHTS: Readonly<Record<number, string>> = { 0: 'Q', 7: 'K', 4: 'KQ', 56: 'q', 63: 'k', 60: 'kq' };

export function play(position: Position, move: Move): Position {
  const { from, to, promote } = move;
  const board = position.board.slice();
  const piece = board[from];
  const taken = takenAt(position, move);
  const rook = rookMove(position, move);
  if (taken >= 0) {
    board[taken] = undefined;
  }
  board[to] = promote !== undefined && piece !== undefined ? { colour: piece.colour, kind: promote } : piece;
  board[from] = undefined;
  if (rook !== undefined) {
    board[rook.to] = board[rook.from];
    board[rook.from] = undefined;
  }
  const lost = (RIGHTS[from] ?? '') + (RIGHTS[to] ?? '');
  const isPawn = piece?.kind === 'p';
  return {
    board,
    turn: other(position.turn),
    castle: position.castle.replace(/[KQkq]/g, (right) => (lost.includes(right) ? '' : right)),
    passant: isPawn && Math.abs(to - from) === 16 ? (from + to) / 2 : -1,
    quiet: isPawn || taken >= 0 ? 0 : position.quiet + 1,
  };
}

const isSafe = (position: Position, move: Move): boolean => {
  const { board } = play(position, move);
  return !isAttacked(board, kingOf(board, position.turn), other(position.turn));
};

export const legalMoves = (position: Position): Move[] =>
  rawMoves(position).filter((move) => isSafe(position, move));

export type Ending = 'mate' | 'stalemate' | 'material' | 'fifty' | 'repetition';

/** Za mało bierek do mata: same króle albo król z jedną lekką figurą, albo gońce na polach jednej barwy. */
function isBare(board: Position['board']): boolean {
  const rest = board.flatMap((piece, square) => (piece === undefined || piece.kind === 'k' ? [] : [{ ...piece, square }]));
  if (rest.length <= 1) {
    return rest.every(({ kind }) => kind === 'b' || kind === 'n');
  }
  const shade = ({ square }: { square: number }): number => ((square % 8) + Math.floor(square / 8)) % 2;
  const [first] = rest;
  return first !== undefined && rest.every((piece) => piece.kind === 'b' && shade(piece) === shade(first));
}

/** Klucz pozycji do liczenia powtórzeń: bez licznika półruchów. */
export const keyOf = (position: Position): string => toFen(position).replace(/ \d+$/, '');

export function endingOf(position: Position, history: readonly string[] = []): Ending | undefined {
  if (legalMoves(position).length === 0) {
    return isCheck(position) ? 'mate' : 'stalemate';
  }
  if (isBare(position.board)) {
    return 'material';
  }
  if (position.quiet >= 100) {
    return 'fifty';
  }
  const key = keyOf(position);
  return history.filter((other) => other === key).length >= 3 ? 'repetition' : undefined;
}

// --- przeciwnik ---
const WORTH: Readonly<Record<Kind, number>> = { p: 100, n: 310, b: 325, r: 500, q: 900, k: 0 };

/** Ocena dla strony na ruchu: materiał, środek, rozwój i pochód pionów. */
function score({ board, turn }: Position): number {
  let sum = 0;
  let heavy = 0;
  for (const piece of board) {
    if (piece !== undefined && 'qr'.includes(piece.kind)) {
      heavy++;
    }
  }
  for (let square = 0; square < 64; square++) {
    const piece = board[square];
    if (piece === undefined) {
      continue;
    }
    const file = square % 8;
    const rank = piece.colour === 'b' ? Math.floor(square / 8) : 7 - Math.floor(square / 8);
    const middle = 3.5 - Math.max(Math.abs(file - 3.5), Math.abs(rank - 3.5));
    let worth = WORTH[piece.kind];
    if (piece.kind === 'p') {
      worth += rank * rank * 1.6 + (file > 1 && file < 6 ? rank * 4 : 0);
    } else if (piece.kind === 'k') {
      worth += heavy > 3 ? (rank === 0 ? 24 : -20 * rank) - middle * 6 : middle * 12;
    } else if (piece.kind === 'n' || piece.kind === 'b') {
      worth += middle * 11 - (rank === 0 ? 14 : 0);
    } else {
      worth += middle * 2;
    }
    sum += piece.colour === turn ? worth : -worth;
  }
  return sum;
}

const order = ({ board }: Position, moves: Move[]): Move[] => {
  const gain = ({ from, to, promote }: Move): number => {
    const target = board[to];
    return (target === undefined ? 0 : 10 * WORTH[target.kind] - WORTH[board[from]?.kind ?? 'p']) + (promote === 'q' ? 900 : 0);
  };
  return moves
    .map((move) => ({ move, gain: gain(move) }))
    .sort((a, b) => b.gain - a.gain)
    .map(({ move }) => move);
};

/** Liczenie ruchu z oddawaniem sterowania co `BATCH` pozycji. */
type Thought<T> = Generator<undefined, T>;
const BATCH = 60;
let visited = 0;

function* calm(position: Position, alpha: number, beta: number, depth: number): Thought<number> {
  if (++visited % BATCH === 0) {
    yield;
  }
  const stand = score(position);
  if (stand >= beta || depth === 0) {
    return stand;
  }
  let best = Math.max(alpha, stand);
  for (const move of order(position, rawMoves(position, true))) {
    if (!isSafe(position, move)) {
      continue;
    }
    const value = -(yield* calm(play(position, move), -beta, -best, depth - 1));
    if (value >= beta) {
      return value;
    }
    best = Math.max(best, value);
  }
  return best;
}

function* search(position: Position, depth: number, alpha: number, beta: number): Thought<number> {
  if (depth === 0) {
    return yield* calm(position, alpha, beta, 4);
  }
  if (++visited % BATCH === 0) {
    yield;
  }
  let best = -Infinity;
  let low = alpha;
  for (const move of order(position, rawMoves(position))) {
    if (!isSafe(position, move)) {
      continue;
    }
    const value = -(yield* search(play(position, move), depth - 1, -beta, -low));
    best = Math.max(best, value);
    low = Math.max(low, value);
    if (low >= beta) {
      break;
    }
  }
  if (best === -Infinity) {
    // Szybszy mat jest lepszy od późniejszego.
    return isCheck(position) ? -100_000 - depth : 0;
  }
  return best;
}

/** Zastanawia się nad ruchem. `done` zwraca najlepszy ruch znaleziony do tej chwili. */
export class Thinker {
  readonly #work: Thought<void>;
  #best: Move | undefined;
  isDone = false;

  constructor(position: Position, depth = 3, random: () => number = Math.random) {
    this.#best = legalMoves(position)[0];
    this.#work = this.#think(position, depth, random);
  }

  *#think(position: Position, depth: number, random: () => number): Thought<void> {
    let moves = order(position, legalMoves(position));
    for (let level = 1; level <= depth; level++) {
      const rated: { move: Move; value: number }[] = [];
      let low = -Infinity;
      for (const move of moves) {
        // Zapas 12 punktów zostawia kilka równie dobrych ruchów, więc partie się nie powtarzają.
        const value = -(yield* search(play(position, move), level - 1, -Infinity, -low + 12));
        rated.push({ move, value });
        low = Math.max(low, value);
      }
      rated.sort((a, b) => b.value - a.value);
      const top = rated.filter(({ value }) => value > low - 10);
      this.#best = top[Math.floor(random() * top.length)]?.move ?? this.#best;
      moves = rated.map(({ move }) => move);
    }
  }

  /** Liczy najwyżej `budget` milisekund. */
  update(budget: number, now: () => number = () => performance.now()): void {
    const until = now() + budget;
    while (!this.isDone && now() < until) {
      this.isDone = this.#work.next().done === true;
    }
  }

  get best(): Move | undefined {
    return this.#best;
  }
}
