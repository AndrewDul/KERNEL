import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Pathfinder, WALK_CLEARANCE } from '../src/game/pathfinder.js';
import { InteriorPlan, type InteriorFile } from '../src/game/village/interiors.js';
import { VillageGrid, WALK_ORIGIN, WALK_SIZE } from '../src/game/village/villageGrid.js';
import type { VillageWorld } from '../src/game/village/world.js';
import { WorldFile } from '../src/game/village/worldFile.js';

const ROOT = 'public/assets/village/';
const read = (name: string): ArrayBuffer => {
  const bytes = readFileSync(ROOT + name);
  return new Uint8Array(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).buffer;
};
const json = (name: string): unknown => JSON.parse(new TextDecoder().decode(read(name)));
const world = json('swiat.json') as VillageWorld;
const rooms = json('wnetrza.json') as InteriorFile;
const plans = world.budynki.filter(({ id }) => id in rooms).map((plan) => new InteriorPlan(plan, rooms));
const grid = new VillageGrid(
  VillageGrid.files.map((name) => new WorldFile<{ step: number }>(read(name))),
);
for (const { solids } of plans) {
  grid.carve(solids);
}
const pathfinder = new Pathfinder(grid, WALK_SIZE, WALK_CLEARANCE, WALK_ORIGIN);
/** Droga przed gospodą, z której gracz przychodzi. */
const OUTSIDE = { x: -46, z: -14 };
/** Tak blisko punktu Pix dosuwa się sam. Zgodne z `isBeside` w village.ts. */
const BESIDE = 0.95;

const missed = (x: number, z: number): number => {
  const end = pathfinder.find(OUTSIDE, { x, z })?.points.at(-1);
  return end === undefined ? Infinity : Math.hypot(end.x - x, end.z - z);
};

describe('dojścia we wnętrzach', () => {
  // Miejsca za ladą są tylko dla obsługi, a przeciwnik w szachach siedzi po drugiej stronie stołu.
  const staff = /^(lada|ekspres|zlew|polka|beczka|piec|lodowka|skrzynie|odpoczynek|szuflady|terminal|zaplecze)$/;
  const spots = plans.flatMap((plan) => plan.all('use').filter(({ id = '' }) => !staff.test(id)).map(({ id = '' }) => ({ name: `${plan.house} ${id}`, ...plan.use(id) })));

  it.each(spots)('$name: Pix dochodzi z ulicy', ({ x, z }) => {
    expect(missed(x, z)).toBeLessThan(BESIDE);
  });

  const seats = plans.flatMap((plan) =>
    plan.all('seat').map(({ id = '', at, yaw }) => {
      const spot = plan.place(at, (yaw * Math.PI) / 180);
      // Pix zaczyna siadać 1,32 m za miejscem dosuniętym, tak jak w inn.ts.
      return { name: `${plan.house} ${id}`, x: spot.x - Math.sin(spot.yaw) * 1.32, z: spot.z - Math.cos(spot.yaw) * 1.32 };
    }));

  it.each(seats)('krzesło $name jest osiągalne', ({ x, z }) => {
    expect(missed(x, z)).toBeLessThan(BESIDE);
  });
});
