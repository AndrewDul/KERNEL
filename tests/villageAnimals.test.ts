import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Creature, Surroundings } from '../src/game/village/animals/creature.js';
import { DUCK_LOOP, FROG_SPOTS, KENNEL, PADDOCK, PASTURE, PERCH, SIZES, YARD, type Species } from '../src/game/village/animals/habitats.js';
import { Route } from '../src/game/village/animals/poultry.js';
import { footAt, GALLOP, Leg, Skeleton, WALK4, type Tree } from '../src/game/village/animals/skeleton.js';
import { School } from '../src/game/village/animals/fish.js';
import { PONDS } from '../src/game/village/animals/habitats.js';
import { createCast, type Habitats } from '../src/game/village/animals/zoo.js';
import { parseModel } from '../src/game/village/modelFile.js';
import { VillageGrid } from '../src/game/village/villageGrid.js';
import { WorldFile } from '../src/game/village/worldFile.js';
import { WATER_LEVEL } from '../src/game/village/climate.js';

const ROOT = 'public/assets/village/';
const read = (name: string): ArrayBuffer => {
  const bytes = readFileSync(ROOT + name);
  return new Uint8Array(bytes[0] === 0x1f ? gunzipSync(bytes) : bytes).buffer;
};
const json = (name: string): unknown => JSON.parse(new TextDecoder().decode(read(name)));
const tree = json('zwierzeta.json') as Record<Species, Tree>;
const habitats = json('siedliska.json') as Habitats;
const grid = new VillageGrid(
  VillageGrid.files.map((name) => new WorldFile<{ step: number }>(read(name))),
);

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

const surroundings = (values: Partial<Surroundings> = {}): Surroundings => ({
  floor: (x, z) => grid.floorHeight(x, z) ?? 0,
  clearance: (x, z) => grid.clearance(x, z),
  water: WATER_LEVEL,
  hour: 12,
  night: 0,
  time: 0,
  pix: { x: 500, y: 0, z: 500, speed: 0 },
  boat: { x: 500, z: 500, speed: 0 },
  bait: undefined,
  ripple: () => undefined,
  random: seeded(7),
  ...values,
});

function cast(around: Surroundings): { all: Map<Species, Creature[]>; step: (dt: number) => void } {
  const route = new Route(DUCK_LOOP, 0.85);
  const schools = PONDS.map((pond, index) => new School(pond, index * 3));
  const made = createCast(tree, habitats, around, route, schools);
  const all = new Map([...made].map(([species, { creatures }]) => [species, creatures]));
  return {
    all,
    step: (dt) => {
      around.time += dt;
      route.update(dt, around.time, false);
      for (const school of schools) {
        school.update(around);
      }
      for (const creatures of all.values()) {
        for (const creature of creatures) {
          creature.update(dt, around);
        }
      }
    },
  };
}

describe('zwierzęta wsi', () => {
  it('jest piętnaście gatunków i każdy ma model w obu wariantach', () => {
    const species = Object.keys(SIZES) as Species[];
    expect(species).toHaveLength(15);
    for (const level of [0, 1]) {
      const { parts } = parseModel(read(`modele/zwierzeta_LOD${String(level)}.glb.gz`));
      const names = new Set(parts.map(({ name }) => name));
      for (const kind of species) {
        for (const part of Object.keys(tree[kind])) {
          expect(names.has(`${kind}.${part}`), `${kind}.${part}`).toBe(true);
        }
      }
    }
  });

  it('obsada jest stała i każdy gatunek ma mieszkańców', () => {
    const first = cast(surroundings()).all;
    const second = cast(surroundings()).all;
    for (const [species, creatures] of first) {
      expect(creatures.length, species).toBeGreaterThan(0);
      expect(second.get(species)?.map(({ x, z, size }) => [x, z, size]), species).toEqual(creatures.map(({ x, z, size }) => [x, z, size]));
    }
  });

  it('przez trzy minuty nikt nie wchodzi w przeszkodę, nie ucieka z siedliska i nie gubi liczb', () => {
    const around = surroundings();
    const { all, step } = cast(around);
    const far = (creature: Creature | undefined, home: { x: number; z: number }): number => (creature === undefined ? Infinity : creature.distanceTo(home));
    for (let time = 0; time < 180; time += 0.05) {
      step(0.05);
      for (const [species, creatures] of all) {
        for (const { x, y, z, yaw, pose } of creatures) {
          expect(Number.isFinite(x + y + z + yaw) && pose.every((turn) => Number.isFinite(turn.x + turn.y + turn.z + turn.size)), species).toBe(true);
        }
      }
      for (const { x, z } of all.get('ryba') ?? []) {
        expect(around.floor(x, z)).toBeLessThan(WATER_LEVEL - 0.3);
      }
      for (const { x, z } of [...(all.get('kon') ?? []), ...(all.get('krowa') ?? []), ...(all.get('pies') ?? [])]) {
        expect(around.clearance(x, z)).toBeGreaterThan(0.2);
      }
      const [horse] = all.get('kon') ?? [];
      expect((horse?.x ?? 0) > PADDOCK.x0 && (horse?.x ?? 0) < PADDOCK.x1 && (horse?.z ?? 0) > PADDOCK.z0 && (horse?.z ?? 0) < PADDOCK.z1).toBe(true);
    }
    expect(Math.max(...(all.get('kura') ?? []).map((hen) => far(hen, YARD)))).toBeLessThan(YARD.r + 2);
    expect(Math.max(...(all.get('krowa') ?? []).map((cow) => far(cow, PASTURE)))).toBeLessThan(PASTURE.r + 2);
    expect(far(all.get('pies')?.[0], KENNEL)).toBeLessThan(KENNEL.r + 4);
  }, 60_000);

  it('koń galopuje, bocian lata po gałązkę i wraca, a kogut wskakuje na płot', () => {
    const around = surroundings();
    const { all, step } = cast(around);
    const moods = new Map<Species, Set<string>>([['kon', new Set()], ['bocian', new Set()], ['kogut', new Set()], ['pszczola', new Set()], ['kaczka', new Set()]]);
    let top = 0;
    let perched = 0;
    for (let time = 0; time < 240; time += 0.05) {
      step(0.05);
      for (const [species, seen] of moods) {
        for (const { mood } of all.get(species) ?? []) {
          seen.add(mood);
        }
      }
      top = Math.max(top, all.get('kon')?.[0]?.speed ?? 0);
      const [rooster] = all.get('kogut') ?? [];
      if (rooster?.mood === 'na płocie') {
        perched = rooster.y - around.floor(PERCH.x, PERCH.z);
      }
    }
    expect(top).toBeGreaterThan(4);
    expect(perched).toBeCloseTo(PERCH.above, 3);
    expect([...(moods.get('bocian') ?? [])]).toEqual(expect.arrayContaining(['leci na łąkę', 'kroczy', 'szuka gałązki', 'wraca do gniazda', 'odkłada gałązkę', 'w gnieździe']));
    expect([...(moods.get('pszczola') ?? [])]).toEqual(expect.arrayContaining(['w ulu', 'leci', 'zbiera']));
    expect([...(moods.get('kaczka') ?? [])]).toEqual(expect.arrayContaining(['płynie', 'idzie brzegiem']));
  }, 60_000);

  it('reagują na Pixa: kura ucieka, jeż zwija się w kulę, żaba skacze do wody, pies wita', () => {
    const near = (species: Species, night = false, index = 0): Set<string> => {
      const around = surroundings(night ? { hour: 23, night: 1 } : {});
      const { all, step } = cast(around);
      const creature = all.get(species)?.[index];
      const seen = new Set<string>();
      Object.assign(around.pix, { x: (creature?.x ?? 0) - 1.2, z: creature?.z ?? 0, speed: 0 });
      for (let time = 0; time < 5; time += 0.05) {
        step(0.05);
        seen.add(creature?.mood ?? '');
      }
      return seen;
    };
    expect(near('kura')).toContain('ucieka');
    expect(near('jez', true)).toContain('kula');
    for (const index of FROG_SPOTS.keys()) {
      expect(near('zaba', false, index), `żaba ${String(index)}`).toContain('skacze do wody');
    }
    expect(near('pies')).toContain('wita');
    expect(near('krowa')).toContain('patrzy');
  });

  it('pory są zgodne z zegarem', () => {
    const active = (species: Species, hour: number, night: number): boolean => {
      const around = surroundings({ hour, night });
      return cast(around).all.get(species)?.[0]?.isActive(around) === true;
    };
    expect([active('swietlik', 12, 0), active('swietlik', 23, 1)]).toEqual([false, true]);
    expect([active('jez', 12, 0), active('jez', 23, 1)]).toEqual([false, true]);
    expect([active('jaskolka', 12, 0), active('jaskolka', 23, 1)]).toEqual([true, false]);
    expect([active('pszczola', 12, 0), active('pszczola', 23, 1)]).toEqual([true, false]);
  });
});

describe('nogi zwierząt', () => {
  it('stopa w podporze stoi na ziemi i nie ślizga się w chodzie ani w galopie', () => {
    for (const [stride, { duty }] of [[1.5, WALK4], [3.4, GALLOP]] as const) {
      for (let phase = 0.01; phase < duty - 0.02; phase += 0.02) {
        const a = footAt(phase, duty, stride, 0.2);
        const b = footAt(phase + 0.01, duty, stride, 0.2);
        // Ciało przesuwa się o tyle samo, o ile cofa się stopa.
        expect(a.ahead - b.ahead).toBeCloseTo(0.01 * stride, 6);
        expect(a.up).toBe(0);
      }
    }
  });

  it.each(['krowa', 'kon', 'pies', 'kura', 'bocian'] as const)('%s: staw stopy trafia w cel także przy pochylonym tułowiu', (species) => {
    const skeleton = new Skeleton(tree[species]);
    const tag = skeleton.has('udo_pL') ? 'pL' : 'L';
    const leg = new Leg(skeleton, tag);
    const out = new Float32Array(skeleton.names.length * 16);
    const [, y, z] = skeleton.pivot(`stopa_${tag}`);
    for (const [up, ahead, lean] of [[0, 0, 0], [0.02, 0.06, 0], [0.02, -0.08, 0.04], [0.05, 0.03, -0.06]] as const) {
      const pose = skeleton.newPose();
      const body = pose[0];
      if (body !== undefined) {
        body.x = lean;
      }
      const scale = leg.length;
      leg.reach(pose, up * scale, ahead * scale, 0, lean);
      skeleton.solve(pose, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, size: 1 }, out);
      const at = skeleton.indexOf(`stopa_${tag}`) * 16;
      expect(out[at + 13]).toBeCloseTo(y + up * scale, 1);
      expect(Math.hypot((out[at + 13] ?? 0) - y - up * scale, (out[at + 14] ?? 0) - z - ahead * scale)).toBeLessThan(scale * 0.03);
    }
  });
});
