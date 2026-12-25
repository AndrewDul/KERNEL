import { describe, expect, it } from 'vitest';
import {
  chooseHelpers,
  isInSight,
  keepExitsClear,
  MedusaBrain,
  PURSUIT,
  type MedusaMode,
  type Order,
  type Sighting,
} from '../src/game/npc/medusaBrain.js';
import { createRandom } from '../src/game/random.js';

const DT = 1 / 30;
const pixAt = (x: number, z: number, vx = 0, vz = 0): Sighting => ({ x, z, vx, vz, distance: 6 });

/** Uproszczony lot: jednostka leci prosto do celu rozkazu. */
class Flyer {
  x = 0;
  z = 0;
  readonly brain = new MedusaBrain(createRandom(5));
  order: Order | undefined;
  readonly events: string[] = [];

  run(seconds: number, seen: (time: number) => Sighting | undefined): void {
    for (let time = 0; time < seconds; time += DT) {
      const { order } = this;
      const gap = order === undefined ? 0 : Math.hypot(order.x - this.x, order.z - this.z);
      const hasArrived = order !== undefined && gap < 0.3;
      if (order !== undefined && !hasArrived) {
        const step = Math.min(gap, order.speed * DT);
        this.x += ((order.x - this.x) / gap) * step;
        this.z += ((order.z - this.z) / gap) * step;
      }
      this.order = this.brain.update(DT, { x: this.x, z: this.z, seen: seen(time), hasArrived });
      this.events.push(...this.brain.takeEvents());
    }
  }
}

describe('decyzje MEDUSY', () => {
  it('krótkie mignięcie Pixa nie zaczyna pościgu, a dłuższy widok tak', () => {
    const unit = new Flyer();
    unit.run(PURSUIT.noticeTime * 0.6, () => pixAt(0, 6));
    expect(unit.brain.mode).toBe('patrol');
    unit.run(PURSUIT.noticeTime, () => pixAt(0, 6));
    expect(unit.brain.mode).toBe('chase');
    expect(unit.events).toContain('notice');
  });

  it('po utracie widoku leci do ostatniego potwierdzonego miejsca, a nie do Pixa za ścianą', () => {
    const unit = new Flyer();
    unit.run(2, () => pixAt(0, 12, 2, 0));
    unit.run(1, () => undefined);
    expect(unit.brain.mode).toBe('chase');
    expect(unit.order).toMatchObject({ x: 0, z: 12 });
    expect(unit.brain.clue).toMatchObject({ x: 0, z: 12, vx: 2 });
  });

  it('gubi trop, szuka w kierunku ucieczki, a przeczekanie kończy alarm', () => {
    const unit = new Flyer();
    unit.run(2, () => pixAt(0, 12, 2, 0));
    unit.run(PURSUIT.loseTime + 0.2, () => undefined);
    expect(unit.brain.mode).toBe('search');
    expect(unit.events).toContain('lost');
    // Pierwsze miejsce leży dalej w stronę, w którą Pix biegł.
    expect(unit.order?.x).toBeGreaterThan(3);
    unit.run(PURSUIT.searchTime + 1, () => undefined);
    expect(unit.brain.mode).toBe('return');
    expect(unit.brain.clue).toBeUndefined();
    unit.brain.settle();
    expect(unit.brain.mode).toBe('patrol');
  });

  it('hałas odciąga patrol, ale nie przerywa pościgu', () => {
    const unit = new Flyer();
    expect(unit.brain.hear({ x: 20, z: 0 })).toBe(true);
    unit.run(6, () => undefined);
    expect(unit.x).toBeGreaterThan(8);
    unit.run(1.5, () => pixAt(unit.x, unit.z + 6));
    expect(unit.brain.mode).toBe('chase');
    expect(unit.brain.hear({ x: -30, z: 0 })).toBe(false);
  });

  it('ogłuszona nie widzi, nie słyszy i nie przyjmuje alarmu, a potem wraca na trasę', () => {
    const unit = new Flyer();
    unit.run(2, () => pixAt(0, 6));
    unit.brain.stun(3);
    expect(unit.brain.hear({ x: 5, z: 5 })).toBe(false);
    expect(unit.brain.tell({ x: 1, z: 1, vx: 0, vz: 0, age: 0 }, 1)).toBe(false);
    unit.run(2.5, () => pixAt(0, 6));
    expect(unit.brain.isStunned).toBe(true);
    expect(unit.order).toBeUndefined();
    unit.run(1, () => undefined);
    expect(unit.events).toContain('recovered');
    expect(unit.brain.mode).toBe('return');
  });

  it('trzyma dystans strzału, zamiast wlatywać na Pixa', () => {
    const unit = new Flyer();
    unit.run(12, () => ({ ...pixAt(0, 20), distance: Math.hypot(unit.x, 20 - unit.z) }));
    expect(20 - unit.z).toBeGreaterThan(PURSUIT.standOff - 0.6);
    expect(20 - unit.z).toBeLessThan(PURSUIT.standOff + 0.6);
  });
});

describe('zasady grupy', () => {
  const unit = (x: number, z: number, mode: MedusaMode = 'patrol') => ({ x, z, mode });

  it('alarm woła najbliższych, nigdy wszystkich, i rozsyła ich na boki', () => {
    const units = [unit(0, 0, 'chase'), unit(10, 0), unit(15, 0), unit(20, 0), unit(25, 0), unit(80, 0)];
    const helpers = chooseHelpers(units, 0, { x: 2, z: 0 }, false);
    expect(helpers.map(({ index }) => index)).toEqual([1, 2]);
    expect(new Set(helpers.map(({ flank }) => Math.sign(flank)))).toEqual(new Set([1, -1]));
    // Długi pościg ściąga jeszcze jedną jednostkę, ale trzy patrole zostają na miejscu.
    expect(chooseHelpers(units, 0, { x: 2, z: 0 }, true)).toHaveLength(3);
  });

  it('ogłuszeni i zajęci nie są wzywani', () => {
    const units = [unit(0, 0, 'chase'), unit(5, 0, 'stunned'), unit(8, 0, 'search'), unit(70, 0)];
    expect(chooseHelpers(units, 0, { x: 0, z: 0 }, false)).toEqual([]);
  });

  it('nie zawisa nad wejściem do jaskini', () => {
    const exits = [{ x: 0, z: 0 }];
    const target = keepExitsClear({ x: 1, z: 1 }, exits);
    expect(Math.hypot(target.x, target.z)).toBeCloseTo(PURSUIT.exitClear);
    expect(keepExitsClear({ x: 20, z: 0 }, exits)).toEqual({ x: 20, z: 0 });
  });

  it('wzrok patrolu to stożek, a skan i pościg widzą dookoła', () => {
    const self = { x: 0, z: 0, yaw: 0 };
    expect(isInSight(self, { x: 0, z: 8 }, 'patrol', false, 6.5)).toBe(true);
    expect(isInSight(self, { x: 0, z: -5 }, 'patrol', false, 6.5)).toBe(false);
    expect(isInSight(self, { x: 0, z: -5 }, 'patrol', true, 6.5)).toBe(true);
    expect(isInSight(self, { x: 0, z: -12 }, 'chase', false, 6.5)).toBe(true);
    expect(isInSight(self, { x: 0, z: 3 }, 'stunned', true, 6.5)).toBe(false);
  });
});
