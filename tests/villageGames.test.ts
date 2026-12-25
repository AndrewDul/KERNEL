import { describe, expect, it } from 'vitest';
import {
  endingOf,
  fromFen,
  isCheck,
  keyOf,
  legalMoves,
  newPosition,
  play,
  squareName,
  takenAt,
  Thinker,
  toFen,
  type Move,
  type Position,
} from '../src/game/village/games/chess.js';
import { BALL, isMoving, judge, left, newGame, newShot, planShot, PoolPhysics, rack, TABLE, type Ball } from '../src/game/village/games/billiards.js';
import { DART_SCALE, hitAt, isTurnOver, newDarts, nextTurn, throwDart } from '../src/game/village/games/darts.js';

const at = (name: string): number => 'abcdefgh'.indexOf(name[0] ?? '') + (Number(name[1]) - 1) * 8;
const fen = (text: string): Position => {
  const position = fromFen(text);
  if (position === undefined) {
    throw new Error(text);
  }
  return position;
};
const count = (position: Position, depth: number): number =>
  depth === 0 ? 1 : legalMoves(position).reduce((sum, move) => sum + count(play(position, move), depth - 1), 0);
const find = (position: Position, from: string, to: string): Move | undefined =>
  legalMoves(position).find((move) => move.from === at(from) && move.to === at(to));

describe('szachy', () => {
  it('liczy tyle samo ruchów co wzorcowe tabele perft', () => {
    expect(count(newPosition(), 3)).toBe(8902);
    // Pozycja ze wszystkimi ruchami specjalnymi naraz.
    const kiwi = fen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0');
    expect([1, 2].map((depth) => count(kiwi, depth))).toEqual([48, 2039]);
    expect(count(fen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0'), 3)).toBe(2812);
    expect(count(fen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0'), 2)).toBe(264);
  });

  it('zna roszadę, bicie w przelocie i promocję', () => {
    const castle = fen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0');
    const short = find(castle, 'e1', 'g1');
    expect(short).toBeDefined();
    if (short !== undefined) {
      expect(toFen(play(castle, short)).startsWith('4k3/8/8/8/8/8/8/R4RK1')).toBe(true);
    }
    expect(find(fen('4k3/8/8/8/8/5r2/8/R3K2R w KQ - 0'), 'e1', 'g1')).toBeUndefined();
    const passant = fen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0');
    const take = find(passant, 'e5', 'd6');
    expect(take && squareName(takenAt(passant, take))).toBe('d5');
    expect(legalMoves(fen('8/P3k3/8/8/8/8/8/4K3 w - - 0')).filter(({ promote }) => promote !== undefined)).toHaveLength(4);
  });

  it('rozpoznaje mata, pata i remisy', () => {
    const mate = fen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1');
    expect(isCheck(mate)).toBe(true);
    expect(endingOf(mate)).toBe('mate');
    expect(endingOf(fen('7k/5Q2/6K1/8/8/8/8/8 b - - 0'))).toBe('stalemate');
    expect(endingOf(fen('7k/8/6K1/8/8/8/8/6B1 b - - 0'))).toBe('material');
    expect(endingOf(fen('7k/8/6K1/8/8/8/8/6R1 b - - 100'))).toBe('fifty');
    const start = newPosition();
    expect(endingOf(start, [keyOf(start), keyOf(start), keyOf(start)])).toBe('repetition');
  });

  it('przeciwnik gra legalnie, widzi mata w jednym ruchu i mieści się w czasie', () => {
    const position = fen('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0');
    const thinker = new Thinker(position, 2, () => 0);
    const started = performance.now();
    while (!thinker.isDone) {
      thinker.update(4);
    }
    expect(performance.now() - started).toBeLessThan(4000);
    expect(thinker.best && squareName(thinker.best.to)).toBe('d8');
    const open = new Thinker(newPosition(), 3);
    open.update(3);
    expect(legalMoves(newPosition())).toContainEqual(open.best);
  });

  it('odrzuca uszkodzony zapis', () => {
    expect(fromFen('8/8/8/8/8/8/8/8 w - - 0')).toBeUndefined();
    expect(fromFen('śmieci')).toBeUndefined();
    expect(toFen(fen(toFen(newPosition())))).toBe(toFen(newPosition()));
  });
});

const lone = (...balls: Partial<Ball>[]): Ball[] =>
  balls.map((ball, id) => ({ id, x: 0, z: 0, vx: 0, vz: 0, isDown: false, ...ball }));

describe('bilard', () => {
  it('daje ten sam wynik przy 30, 60 i 144 klatkach', () => {
    const ends = [30, 60, 144].map((rate) => {
      const pool = new PoolPhysics(rack());
      pool.strike(0.02, 0.9);
      const shot = newShot();
      for (let time = 0; time < 14; time += 1 / rate) {
        pool.update(1 / rate, shot);
      }
      expect(isMoving(pool.balls)).toBe(false);
      return pool.balls.map(({ x, z }) => [x.toFixed(3), z.toFixed(3)]).join(' ');
    });
    expect(ends[1]).toBe(ends[0]);
    expect(ends[2]).toBe(ends[0]);
  });

  it('nie przepuszcza bil przez bandy ani przez siebie nawet przy najsilniejszym uderzeniu', () => {
    let farthest = 0;
    let closest = Infinity;
    for (let k = 0; k < 24; k++) {
      const pool = new PoolPhysics(rack());
      pool.strike((k / 24) * 2 * Math.PI, 1);
      const shot = newShot();
      while (isMoving(pool.balls)) {
        pool.update(1 / 60, shot);
        const live = pool.balls.filter(({ isDown }) => !isDown);
        for (const [i, a] of live.entries()) {
          farthest = Math.max(farthest, Math.abs(a.x) - TABLE.halfX, Math.abs(a.z) - TABLE.halfZ);
          for (const b of live.slice(i + 1)) {
            closest = Math.min(closest, (a.x - b.x) ** 2 + (a.z - b.z) ** 2);
          }
        }
      }
    }
    expect(farthest).toBeLessThan(0.06);
    expect(Math.sqrt(closest)).toBeGreaterThan(1.7 * BALL);
  });

  it('odbija od bandy i wpuszcza do łuz narożnych i środkowych', () => {
    const bank = new PoolPhysics(lone({ x: 0.5 }));
    bank.strike(0, 0.4);
    bank.settle(newShot());
    expect(bank.balls[0]?.isDown).toBe(false);
    expect(bank.balls[0]?.x).toBeLessThan(TABLE.halfX - BALL);
    for (const [x, z] of [[TABLE.halfX, TABLE.halfZ], [-TABLE.halfX, TABLE.halfZ], [0, -TABLE.halfZ]] as const) {
      const pool = new PoolPhysics(lone({ x: x * 0.5, z: z * 0.5 * (x === 0 ? 0 : 1) }));
      const cue = pool.balls[0];
      pool.strike(Math.atan2(z - (cue?.z ?? 0), x - (cue?.x ?? 0)), 0.4);
      const shot = newShot();
      pool.settle(shot);
      expect(shot.downs).toEqual([0]);
    }
  });

  it('sądzi faul, grupy, dodatkową turę i czarną bilę', () => {
    const balls = rack();
    const game = newGame();
    judge(game, balls, { first: 3, downs: [3], hasRail: true }, 7);
    expect(game).toMatchObject({ turn: 0, groups: ['full', 'half'], last: 'again' });
    judge(game, balls, { first: 9, downs: [], hasRail: true }, 6);
    expect(game).toMatchObject({ turn: 1, last: 'foul', isBallInHand: true });
    const cue = balls[0];
    Object.assign(cue ?? {}, { isDown: true });
    judge(game, balls, { first: 9, downs: [9, 0], hasRail: true }, 7);
    expect(game).toMatchObject({ turn: 0, last: 'foul' });
    expect(cue?.isDown).toBe(false);
    judge(game, balls, { first: 8, downs: [8], hasRail: true }, 0);
    expect(game.winner).toBe(0);
    const early = newGame();
    judge(early, rack(), { first: 1, downs: [8], hasRail: true }, 7);
    expect(early.winner).toBe(1);
  });

  it('przeciwnik kończy partię sam ze sobą', () => {
    let seed = 7;
    const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pool = new PoolPhysics(rack());
    const game = newGame();
    let shots = 0;
    while (game.winner === undefined && shots < 260) {
      const before = left(pool.balls, game.groups[game.turn]);
      const { angle, power } = shots === 0 ? { angle: 0.01, power: 1 } : planShot(game, pool.balls, random);
      pool.strike(angle, power);
      const shot = newShot();
      pool.settle(shot);
      judge(game, pool.balls, shot, before);
      shots++;
    }
    expect(game.winner).toBeDefined();
  });
});

describe('rzutki', () => {
  const k = DART_SCALE;
  it('punktuje środek, krawędzie pól i pudło', () => {
    expect(hitAt(0, 0).points).toBe(50);
    expect(hitAt(0, 0.015 * k).points).toBe(25);
    expect(hitAt(0, 0.136 * k).points).toBe(60);
    expect(hitAt(0, 0.22 * k).points).toBe(40);
    expect(hitAt(0, 0.1 * k).points).toBe(20);
    expect(hitAt(0, -0.1 * k).points).toBe(3);
    expect(hitAt(0.1 * k, 0).points).toBe(6);
    expect(hitAt(-0.1 * k, 0).points).toBe(11);
    expect(hitAt(0, 0.225 * k + 1e-6).points).toBe(0);
    const edge = Math.PI / 20;
    expect(hitAt(Math.sin(edge - 0.001) * 0.1 * k, Math.cos(edge - 0.001) * 0.1 * k).points).toBe(20);
    expect(hitAt(Math.sin(edge + 0.001) * 0.1 * k, Math.cos(edge + 0.001) * 0.1 * k).points).toBe(1);
  });

  it('prowadzi turę, cofa przerzucenie i kończy na zerze', () => {
    const game = newDarts();
    const triple = hitAt(0, 0.136 * k);
    for (let i = 0; i < 3; i++) {
      throwDart(game, triple);
    }
    expect(game.left[0]).toBe(121);
    expect(isTurnOver(game)).toBe(true);
    throwDart(game, triple);
    expect(game.left[0]).toBe(121);
    nextTurn(game);
    expect(game.turn).toBe(1);
    nextTurn(game);
    throwDart(game, triple);
    throwDart(game, triple);
    throwDart(game, triple);
    expect(game).toMatchObject({ last: 'bust', left: [121, 301] });
    nextTurn(game);
    nextTurn(game);
    throwDart(game, triple);
    throwDart(game, triple);
    throwDart(game, hitAt(Math.sin(Math.PI / 10) * 0.1 * k, Math.cos(Math.PI / 10) * 0.1 * k));
    expect(game).toMatchObject({ winner: 0, last: 'won' });
  });
});
