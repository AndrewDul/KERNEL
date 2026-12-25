import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { Pathfinder, WALK_CLEARANCE } from '../src/game/pathfinder.js';
import { WATER_LEVEL } from '../src/game/village/climate.js';
import { isAfloat, isOnIsland, ISLAND, LAKE, sail, turnBack, type Motion } from '../src/game/village/life/boatRules.js';
import { newBoat } from '../src/game/village/life/boatState.js';
import { VillageGrid, WALK_ORIGIN, WALK_SIZE } from '../src/game/village/villageGrid.js';
import type { VillageWorld } from '../src/game/village/world.js';
import { WorldFile } from '../src/game/village/worldFile.js';

const ROOT = 'public/assets/village/';
const read = (name: string): ArrayBuffer => {
  const bytes = readFileSync(ROOT + name);
  return new Uint8Array(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).buffer;
};
const grid = new VillageGrid(VillageGrid.files.map((name) => new WorldFile<{ step: number }>(read(name))));
const world = JSON.parse(readFileSync(`${ROOT}swiat.json`, 'utf8')) as VillageWorld;
const pathfinder = new Pathfinder(grid, WALK_SIZE, WALK_CLEARANCE, WALK_ORIGIN);
const bottom = (x: number, z: number): number | undefined => grid.floorHeight(x, z);
const still = (x: number, z: number, yaw = 0): Motion => ({ x, z, yaw, speed: 0, drift: 0, spin: 0 });

describe('jezioro', () => {
  it('daje swobodę aż do granicy żeglugi z obu stron wyspy', () => {
    for (let z: number = LAKE.minZ; z <= LAKE.maxZ; z += 4) {
      expect(isAfloat(still(LAKE.maxX - 1, z), bottom)).toBe(true);
    }
    for (let x = 96; x <= LAKE.maxX; x += 4) {
      expect(isAfloat(still(x, LAKE.maxZ - 1), bottom)).toBe(true);
    }
  });

  it('prąd zawraca łódkę na skraju, zamiast wypuścić ją poza mapę', () => {
    const boat = newBoat();
    const motion = still(LAKE.maxX - 4, 100, Math.PI / 2);
    let farthest = 0;
    for (let i = 0; i < 60 * 40; i++) {
      boat.charge = 100;
      sail(motion, boat, 1, 0, 1 / 60, bottom);
      turnBack(motion, 1 / 60);
      farthest = Math.max(farthest, motion.x);
    }
    expect(farthest).toBeLessThan(LAKE.maxX + 4);
  });

  it('łódka oparta dziobem o wyspę odpływa samym skrętem i gazem', () => {
    const boat = newBoat();
    const motion = still(ISLAND.x - 22, ISLAND.z, Math.PI / 2);
    for (let i = 0; i < 60 * 12; i++) {
      sail(motion, boat, 1, 0, 1 / 60, bottom);
    }
    const stuck = { x: motion.x, z: motion.z };
    for (let i = 0; i < 60 * 25; i++) {
      sail(motion, boat, 1, 1, 1 / 60, bottom);
    }
    expect(Math.hypot(motion.x - stuck.x, motion.z - stuck.z)).toBeGreaterThan(3);
    expect(isAfloat(motion, bottom)).toBe(true);
  });
});

describe('wyspa', () => {
  it('jest sucha, da się po niej chodzić i nie łączy się z lądem', () => {
    const middle = { x: ISLAND.x, z: ISLAND.z };
    const beach = { x: ISLAND.x + 1, z: ISLAND.z + 7 };
    expect(grid.floorHeight(middle.x, middle.z) ?? 0).toBeGreaterThan(WATER_LEVEL + 0.6);
    expect(pathfinder.find(middle, beach)?.exact).toBe(true);
    expect(pathfinder.connects(middle, { x: 76, z: -8 })).toBe(false);
    expect(isOnIsland(beach)).toBe(true);
  });

  it('ma dwie palmy i skałę, które zagradzają drogę', () => {
    expect(world.miejsca.some(({ id }) => id === 'miejsce-wyspa')).toBe(true);
    for (const [x, z] of [[-5.6, 0.4], [0.4, -4], [5, -1.2]] as const) {
      expect(grid.clearance(ISLAND.x + x, ISLAND.z + z)).toBe(0);
    }
  });
});
